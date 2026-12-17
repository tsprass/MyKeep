import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface FirebaseConfig {
  projectId: string;
}

let cachedProjectId: string | null = null;
function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf-8');
  const parsed = JSON.parse(raw) as FirebaseConfig;
  cachedProjectId = parsed.projectId;
  return cachedProjectId;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase public verification certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await resp.json()) as Record<string, string>;
  certCache = {
    certs,
    expiresAt: now + Math.max(60, maxAgeSec) * 1000,
  };
  return certs;
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf-8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf-8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    const projectId = getFirebaseProjectId();
    const nowSec = Math.floor(Date.now() / 1000);

    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 300) return null;

    const certs = await getGooglePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const signedData = Buffer.from(`${headerB64}.${payloadB64}`, 'utf-8');
    const signature = base64UrlDecode(sigB64);
    const isValid = crypto.verify('RSA-SHA256', signedData, cert, signature);
    if (!isValid) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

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

const DATA_DIR = path.resolve(process.cwd(), '.mykeep-data');
const TOKENS_FILE = path.join(DATA_DIR, 'agent-tokens.json');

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
          typeof item.uid === 'string' &&
          typeof item.tokenHashHex === 'string' &&
          item.tokenHashHex.length === 64
      )
      .map((item) => ({
        id: item.id,
        uid: item.uid,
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
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const serialized: PersistedAgentTokenRecord[] = records.map((r) => ({
      id: r.id,
      uid: r.uid,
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
  uid: string,
  label: string,
  agentType: 'claude' | 'antigravity' | 'custom'
): { token: string; record: Omit<AgentTokenRecord, 'tokenHash'> } {
  const cleanLabel = label.trim().slice(0, 60) || 'Agente MCP';
  const rawToken = `kpr_${crypto.randomBytes(24).toString('hex')}`;
  const record: AgentTokenRecord = {
    id: `tok_${crypto.randomBytes(8).toString('hex')}`,
    uid,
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

export function listUserAgentTokens(uid: string): Array<Omit<AgentTokenRecord, 'tokenHash'>> {
  return agentTokens
    .filter((t) => t.uid === uid)
    .map(({ tokenHash: _omit, ...safe }) => {
      void _omit;
      return safe;
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function revokeAgentToken(uid: string, tokenId: string): boolean {
  const idx = agentTokens.findIndex((t) => t.uid === uid && t.id === tokenId);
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
        uid: record.uid,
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
