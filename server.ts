import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { organizeNotesWithAI, suggestTagsForSingleNote } from './server/ai.ts';
import {
  createAgentToken,
  DEFAULT_WORKSPACE_ID,
  extractBearerToken,
  listAgentTokens,
  revokeAgentToken,
  verifyAgentToken,
} from './server/auth.ts';
import {
  acknowledgeMutations,
  agentCreateNote,
  agentDeleteNote,
  agentListNotes,
  agentOrganizeNotesByTags,
  agentUpdateNote,
  agentUpsertTagRule,
  getFullWorkspaceData,
  getWorkspaceSnapshot,
  handleMcpRequest,
  registerSseClient,
  syncUserWorkspace,
  type JsonRpcRequest,
} from './server/mcp.ts';
import type { AgentLog, Note, TagRule } from './src/types.ts';

interface AuthedRequest extends Request {
  agentAuth?: {
    uid: string;
    agentType: 'claude' | 'antigravity' | 'custom';
    tokenId: string;
  };
}

function requireAgentToken(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      error: 'Informe o token de agente no cabeçalho Authorization: Bearer kpr_...',
    });
    return;
  }
  const verified = verifyAgentToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Token de acesso inválido ou revogado.' });
    return;
  }
  req.agentAuth = verified;
  next();
}

function isLocalhostRequest(req: Request): boolean {
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').toLowerCase();
  const host = String(req.headers.host || '').toLowerCase();
  const effectiveHost = (forwardedHost || host).split(',')[0].trim();
  const hostname = effectiveHost.replace(/:\d+$/, '');
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1'
  );
}

function requireLocalServer(req: Request, res: Response, next: NextFunction) {
  if (!isLocalhostRequest(req)) {
    res.status(403).json({
      error:
        'Armazenamento direto no servidor disponível apenas em localhost. No acesso pela nuvem, suas notas ficam privadas no seu navegador e no seu Google Drive.',
      localOnly: true,
    });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      service: 'mykeep',
      workspaceMode: isLocalhostRequest(req) ? 'local-server' : 'browser-drive',
    });
  });

  app.get('/api/config', (_req, res) => {
    const googleClientId = (
      process.env.VITE_GOOGLE_CLIENT_ID ||
      process.env.GOOGLE_CLIENT_ID ||
      ''
    ).trim();
    const googleDriveScope = (
      process.env.VITE_GOOGLE_DRIVE_SCOPE ||
      process.env.GOOGLE_DRIVE_SCOPE ||
      ''
    ).trim();
    res.json({
      googleClientId: googleClientId || null,
      googleDriveScope: googleDriveScope || null,
    });
  });

  // --- Direct Workspace Persistence Routes (Localhost PC only — never shared on public URLs) ---
  app.get('/api/workspace', requireLocalServer, (_req: Request, res: Response) => {
    const result = getFullWorkspaceData(DEFAULT_WORKSPACE_ID);
    res.json(result);
  });

  app.put('/api/workspace', requireLocalServer, (req: Request, res: Response) => {
    const notes = Array.isArray(req.body?.notes) ? (req.body.notes as Note[]) : [];
    const tagRules = Array.isArray(req.body?.tagRules) ? (req.body.tagRules as TagRule[]) : [];
    const agentLogs = Array.isArray(req.body?.agentLogs)
      ? (req.body.agentLogs as AgentLog[])
      : undefined;
    const { savedAt, pendingMutations } = syncUserWorkspace(
      DEFAULT_WORKSPACE_ID,
      notes,
      tagRules,
      agentLogs
    );
    res.json({ saved: true, savedAt, pendingMutations });
  });

  app.post('/api/bridge/sync', requireLocalServer, (req: Request, res: Response) => {
    const notes = Array.isArray(req.body?.notes) ? (req.body.notes as Note[]) : [];
    const tagRules = Array.isArray(req.body?.tagRules) ? (req.body.tagRules as TagRule[]) : [];
    const agentLogs = Array.isArray(req.body?.agentLogs)
      ? (req.body.agentLogs as AgentLog[])
      : undefined;
    const { savedAt, pendingMutations } = syncUserWorkspace(
      DEFAULT_WORKSPACE_ID,
      notes,
      tagRules,
      agentLogs
    );
    res.json({ synced: true, savedAt, pendingMutations });
  });

  app.post('/api/bridge/ack', requireLocalServer, (req: Request, res: Response) => {
    const ids = Array.isArray(req.body?.mutationIds)
      ? req.body.mutationIds.map(String)
      : [];
    acknowledgeMutations(DEFAULT_WORKSPACE_ID, ids);
    res.json({ ok: true });
  });

  app.get('/api/bridge/stream', requireLocalServer, (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    const unregister = registerSseClient(DEFAULT_WORKSPACE_ID, res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unregister();
    });
  });

  app.get('/api/bridge/tokens', requireLocalServer, (req: Request, res: Response) => {
    const snapshot = getWorkspaceSnapshot(DEFAULT_WORKSPACE_ID);
    res.json({
      tokens: listAgentTokens(),
      syncedNotesCount: snapshot.notes.length,
      syncedTagRulesCount: snapshot.tagRules.length,
      storagePath: snapshot.storagePath,
      appUrl: process.env.APP_URL || `${req.protocol}://${req.get('host')}`,
    });
  });

  app.post('/api/bridge/tokens', requireLocalServer, (req: Request, res: Response) => {
    const label = typeof req.body?.label === 'string' ? req.body.label : 'Claude / Antigravity';
    const rawType = req.body?.agentType;
    const agentType =
      rawType === 'claude' || rawType === 'antigravity' || rawType === 'custom'
        ? rawType
        : 'claude';
    const created = createAgentToken(label, agentType);
    res.status(201).json(created);
  });

  app.delete('/api/bridge/tokens/:tokenId', requireLocalServer, (req: Request, res: Response) => {
    const ok = revokeAgentToken(String(req.params.tokenId));
    if (!ok) {
      res.status(404).json({ error: 'Token não encontrado.' });
      return;
    }
    res.json({ revoked: true });
  });

  // Live MCP playground runner
  app.post('/api/bridge/mcp-test', requireLocalServer, async (req: Request, res: Response) => {
    try {
      const agentType = req.body?.agentType === 'antigravity' ? 'antigravity' : 'claude';
      const rpc = req.body?.rpc as JsonRpcRequest;
      if (!rpc || typeof rpc.method !== 'string') {
        res.status(400).json({ error: 'Payload JSON-RPC inválido.' });
        return;
      }
      const result = await handleMcpRequest(DEFAULT_WORKSPACE_ID, agentType, rpc);
      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao executar comando MCP.',
      });
    }
  });

  // --- Built-in AI Auto-Organization Endpoints ---
  app.post('/api/ai/organize', async (req: Request, res: Response) => {
    try {
      const notes = Array.isArray(req.body?.notes) ? (req.body.notes as Note[]) : [];
      const tagRules = Array.isArray(req.body?.tagRules)
        ? (req.body.tagRules as TagRule[])
        : [];
      const instruction =
        typeof req.body?.instruction === 'string' ? req.body.instruction : undefined;
      const result = await organizeNotesWithAI(notes, tagRules, instruction);
      res.json(result);
    } catch (error) {
      console.error('AI organize error:', error);
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : 'Falha ao organizar notas automaticamente.',
      });
    }
  });

  app.post('/api/ai/auto-tag', async (req: Request, res: Response) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title : '';
      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      const existingTags = Array.isArray(req.body?.tags) ? req.body.tags.map(String) : [];
      const tagRules = Array.isArray(req.body?.tagRules)
        ? (req.body.tagRules as TagRule[])
        : [];
      const result = await suggestTagsForSingleNote(title, content, existingTags, tagRules);
      res.json(result);
    } catch (error) {
      console.error('AI auto-tag error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Falha ao sugerir tags.',
      });
    }
  });

  // --- External Agent MCP Streamable HTTP Endpoint (Claude & Antigravity) ---
  app.use('/mcp', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/mcp', (_req: Request, res: Response) => {
    res.status(405).json({ error: 'Use POST /mcp com JSON-RPC 2.0.' });
  });

  app.delete('/mcp', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  app.post('/mcp', requireAgentToken, async (req: AuthedRequest, res: Response) => {
    const auth = req.agentAuth!;
    const body = req.body;

    if (Array.isArray(body)) {
      const results = [];
      for (const item of body as JsonRpcRequest[]) {
        if (!item || typeof item.method !== 'string') continue;
        const isNotif = item.id === undefined || item.id === null;
        const result = await handleMcpRequest(auth.uid, auth.agentType, item);
        if (!isNotif) results.push(result);
      }
      if (results.length === 0) {
        res.status(202).end();
        return;
      }
      res.json(results);
      return;
    }

    const rpc = body as JsonRpcRequest;
    if (!rpc || typeof rpc.method !== 'string') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Requisição JSON-RPC inválida.' },
      });
      return;
    }
    const isNotification = rpc.id === undefined || rpc.id === null;
    const response = await handleMcpRequest(auth.uid, auth.agentType, rpc);
    if (isNotification) {
      res.status(202).end();
      return;
    }
    res.json(response);
  });

  // --- External Agent REST API v1 (Claude / Antigravity / Automations) ---
  app.get('/api/v1/notes', requireAgentToken, (req: AuthedRequest, res: Response) => {
    const auth = req.agentAuth!;
    const notes = agentListNotes(auth.uid, {
      tag: typeof req.query.tag === 'string' ? req.query.tag : undefined,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      includeArchived: req.query.archived === 'true',
      includeTrashed: req.query.trashed === 'true',
    });
    res.json({ notes, count: notes.length });
  });

  app.post('/api/v1/notes', requireAgentToken, (req: AuthedRequest, res: Response) => {
    const auth = req.agentAuth!;
    const note = agentCreateNote(auth.uid, req.body || {}, auth.agentType);
    res.status(201).json({ note });
  });

  app.patch('/api/v1/notes/:id', requireAgentToken, (req: AuthedRequest, res: Response) => {
    const auth = req.agentAuth!;
    const updated = agentUpdateNote(
      auth.uid,
      String(req.params.id),
      req.body || {},
      auth.agentType
    );
    if (!updated) {
      res.status(404).json({ error: 'Nota não encontrada.' });
      return;
    }
    res.json({ note: updated });
  });

  app.delete('/api/v1/notes/:id', requireAgentToken, (req: AuthedRequest, res: Response) => {
    const auth = req.agentAuth!;
    const ok = agentDeleteNote(
      auth.uid,
      String(req.params.id),
      req.query.permanent === 'true',
      auth.agentType
    );
    if (!ok) {
      res.status(404).json({ error: 'Nota não encontrada.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.get('/api/v1/tags', requireAgentToken, (req: AuthedRequest, res: Response) => {
    const auth = req.agentAuth!;
    const snapshot = getWorkspaceSnapshot(auth.uid);
    res.json({ tagRules: snapshot.tagRules });
  });

  app.post('/api/v1/tags', requireAgentToken, (req: AuthedRequest, res: Response) => {
    const auth = req.agentAuth!;
    const rule = agentUpsertTagRule(auth.uid, req.body || {}, auth.agentType);
    if (!rule) {
      res.status(400).json({ error: 'Nome da tag inválido.' });
      return;
    }
    res.status(201).json({ tagRule: rule });
  });

  app.post('/api/v1/organize', requireAgentToken, async (req: AuthedRequest, res: Response) => {
    try {
      const auth = req.agentAuth!;
      const instruction =
        typeof req.body?.instruction === 'string' ? req.body.instruction : undefined;
      const result = await agentOrganizeNotesByTags(auth.uid, instruction, auth.agentType);
      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Falha na organização automática.',
      });
    }
  });

  // --- Vite Middleware (dev) or Static Dist (prod) ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    // Clean up any previously registered VitePWA dev-sw.js in user browsers
    app.get('/dev-sw.js', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.type('application/javascript').send(`
        self.addEventListener('install', () => self.skipWaiting());
        self.addEventListener('activate', (event) => {
          event.waitUntil((async () => {
            try {
              const keys = await caches.keys();
              await Promise.all(keys.map((k) => caches.delete(k)));
            } catch {}
            await self.registration.unregister();
            const clients = await self.clients.matchAll({ type: 'window' });
            for (const client of clients) {
              client.navigate(client.url);
            }
          })());
        });
      `);
    });

    // When HMR is disabled in AI Studio, serve a WebSocket-free /@vite/client shim
    // so the browser never opens a ws:// connection that fails behind the proxy.
    if (process.env.DISABLE_HMR === 'true') {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
          export function createHotContext() {
            return {
              accept() {},
              dispose() {},
              prune() {},
              invalidate() {},
              on() {},
              off() {},
              send() {},
              data: {},
            };
          }
          export function updateStyle(id, content) {
            let style = document.querySelector('style[data-vite-dev-id="' + id + '"]');
            if (!style) {
              style = document.createElement('style');
              style.setAttribute('data-vite-dev-id', id);
              document.head.appendChild(style);
            }
            style.textContent = content;
          }
          export function removeStyle(id) {
            const style = document.querySelector('style[data-vite-dev-id="' + id + '"]');
            if (style) style.remove();
          }
          export function injectQuery(url) { return url; }
        `);
      });
    }

    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MyKeep server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MyKeep server:', err);
  process.exit(1);
});
