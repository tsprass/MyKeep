import type {
  AgentLog,
  BridgeMutationEvent,
  Note,
  NoteColor,
  OrganizeResponse,
  TagRule,
} from '../types';
import { createEmptyWorkspace, normalizeWorkspaceData, type WorkspaceData } from './workspaceStore';

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
};

let backendCheckPromise: Promise<boolean> | null = null;

export function checkBackendAvailable(): Promise<boolean> {
  if (backendCheckPromise) return backendCheckPromise;
  backendCheckPromise = (async () => {
    try {
      const resp = await fetch('/api/health', { cache: 'no-store' });
      if (!resp.ok) return false;
      const ct = resp.headers.get('content-type') || '';
      if (!ct.includes('application/json')) return false;
      const json = (await resp.json()) as {
        ok?: boolean;
        service?: string;
        workspaceMode?: string;
      };
      return (
        json?.ok === true &&
        json?.service === 'mykeep' &&
        json?.workspaceMode === 'local-server'
      );
    } catch {
      return false;
    }
  })();
  return backendCheckPromise;
}

export async function fetchRuntimeConfig(): Promise<{
  googleClientId: string | null;
  googleDriveScope: string | null;
}> {
  const envClientId =
    typeof import.meta !== 'undefined'
      ? (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || ''
      : '';
  const envScope =
    typeof import.meta !== 'undefined'
      ? (import.meta.env?.VITE_GOOGLE_DRIVE_SCOPE as string | undefined)?.trim() || ''
      : '';

  if (envClientId) {
    return {
      googleClientId: envClientId,
      googleDriveScope: envScope || null,
    };
  }

  try {
    const resp = await fetch('/api/config', { cache: 'no-store' });
    if (!resp.ok) return { googleClientId: null, googleDriveScope: null };
    const ct = resp.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return { googleClientId: null, googleDriveScope: null };
    const json = (await resp.json()) as {
      googleClientId?: string | null;
      googleDriveScope?: string | null;
    };
    return {
      googleClientId:
        typeof json.googleClientId === 'string' && json.googleClientId ? json.googleClientId : null,
      googleDriveScope:
        typeof json.googleDriveScope === 'string' && json.googleDriveScope
          ? json.googleDriveScope
          : null,
    };
  } catch {
    return { googleClientId: null, googleDriveScope: null };
  }
}

export async function fetchWorkspaceFromServer(): Promise<{
  data: WorkspaceData;
  storagePath: string;
  backendAvailable: boolean;
}> {
  const hasBackend = await checkBackendAvailable();
  if (!hasBackend) {
    return {
      data: createEmptyWorkspace(),
      storagePath: '',
      backendAvailable: false,
    };
  }
  const resp = await fetch('/api/workspace', { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error('Falha ao carregar notas do servidor local.');
  }
  const json = (await resp.json()) as { data?: unknown; storagePath?: string };
  return {
    data: normalizeWorkspaceData(json.data),
    storagePath: typeof json.storagePath === 'string' ? json.storagePath : '',
    backendAvailable: true,
  };
}

export async function saveWorkspaceToServer(
  notes: Note[],
  tagRules: TagRule[],
  agentLogs: AgentLog[]
): Promise<{ savedAt: number; pendingMutations: BridgeMutationEvent[]; backendAvailable: boolean }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { savedAt: Date.now(), pendingMutations: [], backendAvailable: false };
  }
  const hasBackend = await checkBackendAvailable();
  if (!hasBackend) {
    return { savedAt: Date.now(), pendingMutations: [], backendAvailable: false };
  }
  const resp = await fetch('/api/workspace', {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify({ notes, tagRules, agentLogs }),
  });
  if (!resp.ok) {
    throw new Error('Falha ao salvar notas no servidor.');
  }
  const json = (await resp.json()) as { savedAt: number; pendingMutations: BridgeMutationEvent[] };
  return { ...json, backendAvailable: true };
}

export async function ackBridgeMutations(mutationIds: string[]): Promise<void> {
  if (mutationIds.length === 0) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const hasBackend = await checkBackendAvailable();
  if (!hasBackend) return;
  await fetch('/api/bridge/ack', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ mutationIds }),
  });
}

export interface AgentTokenInfo {
  id: string;
  label: string;
  agentType: 'claude' | 'antigravity' | 'custom';
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export async function fetchBridgeTokens(): Promise<{
  tokens: AgentTokenInfo[];
  syncedNotesCount: number;
  syncedTagRulesCount: number;
  storagePath?: string;
  appUrl: string;
}> {
  const resp = await fetch('/api/bridge/tokens');
  if (!resp.ok) throw new Error('Falha ao carregar tokens de acesso.');
  return resp.json();
}

export async function createBridgeToken(
  label: string,
  agentType: 'claude' | 'antigravity' | 'custom'
): Promise<{ token: string; record: AgentTokenInfo }> {
  const resp = await fetch('/api/bridge/tokens', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ label, agentType }),
  });
  if (!resp.ok) throw new Error('Falha ao criar token.');
  return resp.json();
}

export async function revokeBridgeToken(tokenId: string): Promise<void> {
  const resp = await fetch(`/api/bridge/tokens/${encodeURIComponent(tokenId)}`, {
    method: 'DELETE',
  });
  if (!resp.ok) throw new Error('Falha ao revogar token.');
}

export async function runMcpTestCommand(
  agentType: 'claude' | 'antigravity',
  rpc: { jsonrpc: '2.0'; id: number; method: string; params?: Record<string, unknown> }
): Promise<Record<string, unknown>> {
  const resp = await fetch('/api/bridge/mcp-test', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ agentType, rpc }),
  });
  const data = (await resp.json()) as Record<string, unknown>;
  if (!resp.ok) {
    throw new Error(String(data.error || 'Falha ao executar comando MCP.'));
  }
  return data;
}

export async function requestAiOrganization(
  notes: Note[],
  tagRules: TagRule[],
  instruction?: string
): Promise<OrganizeResponse> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'A organização automática por IA precisa de conexão com a internet. Suas notas e regras por palavras-chave continuam funcionando offline.'
    );
  }
  const resp = await fetch('/api/ai/organize', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ notes, tagRules, instruction }),
  });
  const data = (await resp.json()) as OrganizeResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Erro ao organizar notas com IA.');
  }
  return data;
}

export async function requestSingleNoteAutoTag(
  title: string,
  content: string,
  tags: string[],
  tagRules: TagRule[]
): Promise<{ tags: string[]; color: NoteColor; pinned: boolean; reason: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Auto-tag com IA precisa de conexão com a internet.');
  }
  const resp = await fetch('/api/ai/auto-tag', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ title, content, tags, tagRules }),
  });
  const data = (await resp.json()) as {
    tags: string[];
    color: NoteColor;
    pinned: boolean;
    reason: string;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || 'Erro ao sugerir tags.');
  }
  return data;
}

function waitForOnline(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || (typeof navigator !== 'undefined' && navigator.onLine)) {
      resolve();
      return;
    }
    const onOnline = () => {
      window.removeEventListener('online', onOnline);
      signal.removeEventListener('abort', onAbort);
      resolve();
    };
    const onAbort = () => {
      window.removeEventListener('online', onOnline);
      resolve();
    };
    window.addEventListener('online', onOnline, { once: true });
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function subscribeBridgeStream(
  onMutation: (event: BridgeMutationEvent) => void
): () => void {
  const controller = new AbortController();

  async function connect() {
    const hasBackend = await checkBackendAvailable();
    if (!hasBackend) return;
    while (!controller.signal.aborted) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await waitForOnline(controller.signal);
        if (controller.signal.aborted) break;
      }
      try {
        const resp = await fetch('/api/bridge/stream', {
          signal: controller.signal,
        });
        if (!resp.ok || !resp.body) {
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const lines = frame.split('\n');
            let eventType = '';
            let dataLine = '';
            for (const line of lines) {
              if (line.startsWith('event:')) eventType = line.slice(6).trim();
              if (line.startsWith('data:')) dataLine += line.slice(5).trim();
            }
            if (eventType === 'mutation' && dataLine) {
              try {
                const parsed = JSON.parse(dataLine) as BridgeMutationEvent;
                onMutation(parsed);
              } catch {
                // Ignore malformed frame
              }
            }
          }
        }
      } catch {
        if (controller.signal.aborted) break;
        await new Promise((r) => setTimeout(r, 3500));
      }
    }
  }

  void connect();
  return () => controller.abort();
}
