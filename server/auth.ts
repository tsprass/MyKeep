import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_WORKSPACE_ID = 'mykeep_local';

export interface AgentTokenRecord {
  id: string;
  uid: string;
  label: string;
  agentType: 'claude' | 'antigravity' | 'custom';
  tokenHash: Buffer;
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
}

interface PersistedAgentTokenRecord {
  id: string;
  uid: string;
  label: string;
  agentType: 'claude' | 'antigravity' | 'custom';
  tokenHashHex: string;
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
}

// Always keep hashed MCP tokens strictly in local gitignored .mykeep-data/ (never synced to Drive)
const LOCAL_SECRETS_DIR = path.resolve(process.cwd(), '.mykeep-data');
const TOKENS_FILE = path.join(LOCAL_SECRETS_DIR, 'agent-tokens.json');

function loadPersistedTokens(): AgentTokenRecord[] {
  try {
    if (!fs.existsSync(TOKENS_FILE)) return [];
    const raw = fs.readFileSync(TOKENS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as PersistedAgentTokenRecord[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          typeof item.tokenHashHex === 'string' &&
          item.tokenHashHex.length === 64
      )
      .map((item) => ({
        id: item.id,
        uid: DEFAULT_WORKSPACE_ID,
        label: item.label || 'Agente MCP',
        agentType: item.agentType || 'claude',
        tokenHash: Buffer.from(item.tokenHashHex, 'hex'),
        prefix: item.prefix || 'kpr_...',
        createdAt: Number(item.createdAt) || Date.now(),
        lastUsedAt: typeof item.lastUsedAt === 'number' ? item.lastUsedAt : null,
      }));
  } catch {
    return [];
  }
}

function savePersistedTokens(records: AgentTokenRecord[]): void {
  try {
    fs.mkdirSync(LOCAL_SECRETS_DIR, { recursive: true });
    const serialized: PersistedAgentTokenRecord[] = records.map((r) => ({
      id: r.id,
      uid: DEFAULT_WORKSPACE_ID,
      label: r.label,
      agentType: r.agentType,
      tokenHashHex: r.tokenHash.toString('hex'),
      prefix: r.prefix,
      createdAt: r.createdAt,
      lastUsedAt: r.lastUsedAt,
    }));
    fs.writeFileSync(TOKENS_FILE, JSON.stringify(serialized, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch (err) {
    console.warn('Could not persist MCP agent tokens:', err);
  }
}

const agentTokens: AgentTokenRecord[] = loadPersistedTokens();

function hashToken(rawToken: string): Buffer {
  return crypto.createHash('sha256').update(rawToken, 'utf-8').digest();
}

export function createAgentToken(
  label: string,
  agentType: 'claude' | 'antigravity' | 'custom'
): { token: string; record: Omit<AgentTokenRecord, 'tokenHash'> } {
  const cleanLabel = label.trim().slice(0, 60) || 'Agente MCP';
  const rawToken = `kpr_${crypto.randomBytes(24).toString('hex')}`;
  const record: AgentTokenRecord = {
    id: `tok_${crypto.randomBytes(8).toString('hex')}`,
    uid: DEFAULT_WORKSPACE_ID,
    label: cleanLabel,
    agentType,
    tokenHash: hashToken(rawToken),
    prefix: `${rawToken.slice(0, 10)}...${rawToken.slice(-4)}`,
    createdAt: Date.now(),
    lastUsedAt: null,
  };
  agentTokens.push(record);
  savePersistedTokens(agentTokens);
  const { tokenHash: _omit, ...safeRecord } = record;
  void _omit;
  return { token: rawToken, record: safeRecord };
}

export function listAgentTokens(): Array<Omit<AgentTokenRecord, 'tokenHash'>> {
  return agentTokens
    .map(({ tokenHash: _omit, ...safe }) => {
      void _omit;
      return safe;
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function revokeAgentToken(tokenId: string): boolean {
  const idx = agentTokens.findIndex((t) => t.id === tokenId);
  if (idx === -1) return false;
  agentTokens.splice(idx, 1);
  savePersistedTokens(agentTokens);
  return true;
}

export function verifyAgentToken(
  rawToken: string
): { uid: string; agentType: 'claude' | 'antigravity' | 'custom'; tokenId: string } | null {
  if (!rawToken || !rawToken.startsWith('kpr_') || rawToken.length < 32 || rawToken.length > 128) {
    return null;
  }
  const incomingHash = hashToken(rawToken);
  for (const record of agentTokens) {
    if (
      record.tokenHash.length === incomingHash.length &&
      crypto.timingSafeEqual(record.tokenHash, incomingHash)
    ) {
      record.lastUsedAt = Date.now();
      savePersistedTokens(agentTokens);
      return {
        uid: DEFAULT_WORKSPACE_ID,
        agentType: record.agentType,
        tokenId: record.id,
      };
    }
  }
  return null;
}

export function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
