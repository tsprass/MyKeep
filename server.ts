import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { organizeNotesWithAI, suggestTagsForSingleNote } from './server/ai.ts';
import {
  createAgentToken,
  extractBearerToken,
  listUserAgentTokens,
  revokeAgentToken,
  verifyAgentToken,
  verifyFirebaseIdToken,
  type VerifiedFirebaseUser,
} from './server/auth.ts';
import {
  acknowledgeMutations,
  agentCreateNote,
  agentDeleteNote,
  agentListNotes,
  agentOrganizeNotesByTags,
  agentUpdateNote,
  agentUpsertTagRule,
  getWorkspaceSnapshot,
  handleMcpRequest,
  pullPendingMutations,
  registerSseClient,
  syncUserWorkspace,
  type JsonRpcRequest,
} from './server/mcp.ts';
import type { Note, TagRule } from './src/types.ts';

interface AuthedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
  agentAuth?: {
    uid: string;
    agentType: 'claude' | 'antigravity' | 'custom';
    tokenId: string;
  };
}

async function requireFirebaseUser(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }
  const user = await verifyFirebaseIdToken(token);
  if (!user) {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    return;
  }
  req.firebaseUser = user;
  next();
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'mykeep' });
  });

  // --- Authenticated User Bridge Routes (Firebase ID Token) ---
  app.post('/api/bridge/sync', requireFirebaseUser, (req: AuthedRequest, res: Response) => {
    const uid = req.firebaseUser!.uid;
    const notes = Array.isArray(req.body?.notes) ? (req.body.notes as Note[]) : [];
    const tagRules = Array.isArray(req.body?.tagRules) ? (req.body.tagRules as TagRule[]) : [];
    syncUserWorkspace(uid, notes, tagRules);
    const pending = pullPendingMutations(uid);
    res.json({ synced: true, pendingMutations: pending });
  });

  app.post('/api/bridge/ack', requireFirebaseUser, (req: AuthedRequest, res: Response) => {
    const uid = req.firebaseUser!.uid;
    const ids = Array.isArray(req.body?.mutationIds)
      ? req.body.mutationIds.map(String)
      : [];
    acknowledgeMutations(uid, ids);
    res.json({ ok: true });
  });

  app.get('/api/bridge/stream', requireFirebaseUser, (req: AuthedRequest, res: Response) => {
    const uid = req.firebaseUser!.uid;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    const unregister = registerSseClient(uid, res);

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

  app.get('/api/bridge/tokens', requireFirebaseUser, (req: AuthedRequest, res: Response) => {
    const uid = req.firebaseUser!.uid;
    const snapshot = getWorkspaceSnapshot(uid);
    res.json({
      tokens: listUserAgentTokens(uid),
      syncedNotesCount: snapshot.notes.length,
      syncedTagRulesCount: snapshot.tagRules.length,
      appUrl: process.env.APP_URL || `${req.protocol}://${req.get('host')}`,
    });
  });

  app.post('/api/bridge/tokens', requireFirebaseUser, (req: AuthedRequest, res: Response) => {
    const uid = req.firebaseUser!.uid;
    const label = typeof req.body?.label === 'string' ? req.body.label : 'Claude / Antigravity';
    const rawType = req.body?.agentType;
    const agentType =
      rawType === 'claude' || rawType === 'antigravity' || rawType === 'custom'
        ? rawType
        : 'claude';
    const created = createAgentToken(uid, label, agentType);
    res.status(201).json(created);
  });

  app.delete(
    '/api/bridge/tokens/:tokenId',
    requireFirebaseUser,
    (req: AuthedRequest, res: Response) => {
      const uid = req.firebaseUser!.uid;
      const ok = revokeAgentToken(uid, String(req.params.tokenId));
      if (!ok) {
        res.status(404).json({ error: 'Token não encontrado.' });
        return;
      }
      res.json({ revoked: true });
    }
  );

  // Live MCP playground runner for the authenticated user to test Claude / Antigravity commands in-app
  app.post('/api/bridge/mcp-test', requireFirebaseUser, async (req: AuthedRequest, res: Response) => {
    try {
      const uid = req.firebaseUser!.uid;
      const agentType =
        req.body?.agentType === 'antigravity' ? 'antigravity' : 'claude';
      const rpc = req.body?.rpc as JsonRpcRequest;
      if (!rpc || typeof rpc.method !== 'string') {
        res.status(400).json({ error: 'Payload JSON-RPC inválido.' });
        return;
      }
      const result = await handleMcpRequest(uid, agentType, rpc);
      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao executar comando MCP.',
      });
    }
  });

  // --- Built-in AI Auto-Organization Endpoints (Gemini 4 Hydrogen) ---
  app.post('/api/ai/organize', requireFirebaseUser, async (req: AuthedRequest, res: Response) => {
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

  app.post('/api/ai/auto-tag', requireFirebaseUser, async (req: AuthedRequest, res: Response) => {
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
  app.post('/mcp', requireAgentToken, async (req: AuthedRequest, res: Response) => {
    const auth = req.agentAuth!;
    const rpc = req.body as JsonRpcRequest;
    if (!rpc || typeof rpc.method !== 'string') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Requisição JSON-RPC inválida.' },
      });
      return;
    }
    const response = await handleMcpRequest(auth.uid, auth.agentType, rpc);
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
        error: error instanceof Error ? error.message : 'Erro ao organizar notas.',
      });
    }
  });

  // --- Vite dev middleware or Production Static Build ---
  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) {
  return url;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`MyKeep server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
