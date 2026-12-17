import type {
  BridgeMutationEvent,
  Note,
  NoteColor,
  OrganizeResponse,
  TagRule,
} from '../types';
import { auth } from './firebase';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const idToken = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  };
}

export async function syncWorkspaceToBridge(
  notes: Note[],
  tagRules: TagRule[]
): Promise<{ pendingMutations: BridgeMutationEvent[] }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pendingMutations: [] };
  }
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/bridge/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ notes, tagRules }),
  });
  if (!resp.ok) {
    throw new Error('Falha ao sincronizar workspace com o servidor MCP.');
  }
  return (await resp.json()) as { pendingMutations: BridgeMutationEvent[] };
}

export async function ackBridgeMutations(mutationIds: string[]): Promise<void> {
  if (mutationIds.length === 0) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const headers = await getAuthHeaders();
  await fetch('/api/bridge/ack', {
    method: 'POST',
    headers,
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
  appUrl: string;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/bridge/tokens', { headers });
  if (!resp.ok) throw new Error('Falha ao carregar tokens de acesso.');
  return resp.json();
}

export async function createBridgeToken(
  label: string,
  agentType: 'claude' | 'antigravity' | 'custom'
): Promise<{ token: string; record: AgentTokenInfo }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/bridge/tokens', {
    method: 'POST',
    headers,
    body: JSON.stringify({ label, agentType }),
  });
  if (!resp.ok) throw new Error('Falha ao criar token.');
  return resp.json();
}

export async function revokeBridgeToken(tokenId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch(`/api/bridge/tokens/${encodeURIComponent(tokenId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!resp.ok) throw new Error('Falha ao revogar token.');
}

export async function runMcpTestCommand(
  agentType: 'claude' | 'antigravity',
  rpc: { jsonrpc: '2.0'; id: number; method: string; params?: Record<string, unknown> }
): Promise<Record<string, unknown>> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/bridge/mcp-test', {
    method: 'POST',
    headers,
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
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/ai/organize', {
    method: 'POST',
    headers,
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
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/ai/auto-tag', {
    method: 'POST',
    headers,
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
    while (!controller.signal.aborted) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await waitForOnline(controller.signal);
        if (controller.signal.aborted) break;
      }
      try {
        const user = auth.currentUser;
        if (!user) return;
        const idToken = await user.getIdToken();
        const resp = await fetch('/api/bridge/stream', {
          headers: { Authorization: `Bearer ${idToken}` },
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
