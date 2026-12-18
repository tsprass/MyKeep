import {
  createEmptyWorkspace,
  normalizeWorkspaceData,
  WORKSPACE_FILENAME,
  type WorkspaceData,
} from './workspaceStore';

export const DRIVE_FOLDER_NAME = 'MyKeep';
export const DEFAULT_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

const DRIVE_HINT_EMAIL_KEY = 'mykeep_drive_hint_email';

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GoogleIdentityGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        hint?: string;
        callback: (resp: GisTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => GisTokenClient;
      revoke: (accessToken: string, done?: () => void) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityGlobal;
  }
}

export interface DriveAccountInfo {
  email: string;
  displayName: string;
}

export interface DriveFileMeta {
  fileId: string;
  folderId: string | null;
  modifiedTime: string | null;
}

export class DriveAuthExpiredError extends Error {
  constructor() {
    super('Sessão do Google Drive expirada. Conecte novamente.');
    this.name = 'DriveAuthExpiredError';
  }
}

// Strict in-memory token storage (never stored in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;
let cachedFileId: string | null = null;
let cachedFolderId: string | null = null;
let gisLoadPromise: Promise<void> | null = null;

export function preloadGoogleIdentity(): void {
  if (typeof window === 'undefined') return;
  if (window.google?.accounts?.oauth2) return;
  void ensureGisScriptLoaded().catch(() => {
    // Ignore background preload errors (e.g. offline)
  });
}

function ensureGisScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Drive disponível apenas no navegador.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`
    );
    if (existing) {
      if (window.google?.accounts?.oauth2) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(new Error('Não foi possível carregar o login do Google.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Não foi possível carregar o login do Google.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export function getInMemoryDriveToken(): string | null {
  if (!cachedAccessToken) return null;
  if (Date.now() >= tokenExpiresAt - 30_000) {
    cachedAccessToken = null;
    tokenExpiresAt = 0;
    return null;
  }
  return cachedAccessToken;
}

export function getRememberedDriveEmail(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = localStorage.getItem(DRIVE_HINT_EMAIL_KEY)?.trim();
    return val || null;
  } catch {
    return null;
  }
}

function saveRememberedDriveEmail(email: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (email && email.includes('@')) {
      localStorage.setItem(DRIVE_HINT_EMAIL_KEY, email.trim());
    } else {
      localStorage.removeItem(DRIVE_HINT_EMAIL_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearDriveSession(opts?: { forgetHint?: boolean }): void {
  const token = cachedAccessToken;
  cachedAccessToken = null;
  tokenExpiresAt = 0;
  cachedFileId = null;
  cachedFolderId = null;
  if (opts?.forgetHint) {
    saveRememberedDriveEmail(null);
  }
  if (token && typeof window !== 'undefined' && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(token, () => {
        // Revoked cleanly
      });
    } catch {
      // Ignore revoke errors
    }
  }
}

function requestTokenSync(
  trimmedId: string,
  scope: string,
  savedHint: string | null
): Promise<GisTokenResponse> {
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    return Promise.reject(new Error('Login do Google ainda carregando. Toque novamente.'));
  }

  return new Promise<GisTokenResponse>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      fn();
    };

    // Guard against mobile browsers silently blocking/dropping the OAuth popup
    const timeoutId = setTimeout(() => {
      finish(() => {
        saveRememberedDriveEmail(null);
        reject(
          new Error(
            'A janela do Google não respondeu. Permita pop-ups e toque novamente para conectar.'
          )
        );
      });
    }, 35_000);

    try {
      const client = oauth2.initTokenClient({
        client_id: trimmedId,
        scope,
        ...(savedHint ? { hint: savedHint } : {}),
        callback: (resp) => {
          finish(() => {
            if (resp.error || !resp.access_token) {
              if (savedHint) saveRememberedDriveEmail(null);
              reject(
                new Error(
                  resp.error_description ||
                    resp.error ||
                    'Autorização com o Google Drive cancelada.'
                )
              );
              return;
            }
            resolve(resp);
          });
        },
        error_callback: (err) => {
          finish(() => {
            if (savedHint && err?.type !== 'popup_closed') {
              saveRememberedDriveEmail(null);
            }
            reject(
              new Error(
                err?.type === 'popup_closed'
                  ? 'Janela de login do Google fechada antes de concluir.'
                  : err?.type === 'popup_failed_to_open'
                  ? 'O navegador bloqueou a janela do Google. Permita pop-ups e tente de novo.'
                  : err?.message || 'Não foi possível abrir o login do Google.'
              )
            );
          });
        },
      });
      client.requestAccessToken({
        prompt: savedHint || cachedAccessToken ? '' : 'select_account',
      });
    } catch (err) {
      finish(() => {
        reject(
          err instanceof Error ? err : new Error('Não foi possível abrir o login do Google.')
        );
      });
    }
  });
}

export async function connectGoogleDrive(
  clientId: string,
  scopeOverride?: string | null
): Promise<DriveAccountInfo> {
  const trimmedId = clientId.trim();
  if (!trimmedId) {
    throw new Error('Google OAuth Client ID não configurado.');
  }

  const scope = (scopeOverride || '').trim() || DEFAULT_DRIVE_SCOPE;
  const savedHint = getRememberedDriveEmail();

  // Execute synchronously inside click gesture when GIS is already preloaded (critical for mobile PWAs)
  let tokenResp: GisTokenResponse;
  if (window.google?.accounts?.oauth2) {
    tokenResp = await requestTokenSync(trimmedId, scope, savedHint);
  } else {
    await ensureGisScriptLoaded();
    tokenResp = await requestTokenSync(trimmedId, scope, savedHint);
  }

  cachedAccessToken = tokenResp.access_token || null;
  const expiresSec = typeof tokenResp.expires_in === 'number' ? tokenResp.expires_in : 3500;
  tokenExpiresAt = Date.now() + expiresSec * 1000;

  if (!cachedAccessToken) {
    throw new Error('Token do Google Drive não recebido.');
  }

  // Fetch account displayName & email using Drive's /about endpoint (works with drive.file)
  const aboutResp = await driveFetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)'
  );
  const aboutJson = (await aboutResp.json()) as {
    user?: { displayName?: string; emailAddress?: string };
  };
  const email = aboutJson.user?.emailAddress || 'Google Drive';
  if (aboutJson.user?.emailAddress) {
    saveRememberedDriveEmail(aboutJson.user.emailAddress);
  }
  return {
    email,
    displayName: aboutJson.user?.displayName || email,
  };
}

async function driveFetch(url: string, init?: RequestInit): Promise<Response> {
  const token = getInMemoryDriveToken();
  if (!token) {
    throw new DriveAuthExpiredError();
  }
  const headers = new Headers(init?.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 18_000);

  let resp: Response;
  try {
    resp = await fetch(url, {
      ...init,
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo esgotado ao comunicar com o Google Drive. Tente novamente.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  if (resp.status === 401) {
    cachedAccessToken = null;
    tokenExpiresAt = 0;
    throw new DriveAuthExpiredError();
  }

  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const errBody = (await resp.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) detail = errBody.error.message;
    } catch {
      // Ignore parse errors
    }
    throw new Error(`Google Drive: ${detail}`);
  }

  return resp;
}

async function findFolderId(): Promise<string | null> {
  if (cachedFolderId) return cachedFolderId;
  const q = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const resp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&spaces=drive&pageSize=5&_t=${Date.now()}`
  );
  const json = (await resp.json()) as { files?: Array<{ id?: string }> };
  const id = json.files?.[0]?.id || null;
  cachedFolderId = id;
  return id;
}

async function ensureFolderId(): Promise<string> {
  const existing = await findFolderId();
  if (existing) return existing;

  const resp = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const json = (await resp.json()) as { id?: string };
  if (!json.id) {
    throw new Error('Não foi possível criar a pasta MyKeep no Google Drive.');
  }
  cachedFolderId = json.id;
  return json.id;
}

export async function findWorkspaceFileInDrive(): Promise<DriveFileMeta | null> {
  const folderId = await findFolderId();

  // First look inside MyKeep/mykeep-workspace.json
  if (folderId) {
    const qInFolder = encodeURIComponent(
      `name = '${WORKSPACE_FILENAME}' and '${folderId}' in parents and trashed = false`
    );
    const resp = await driveFetch(
      `https://www.googleapis.com/drive/v3/files?q=${qInFolder}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&spaces=drive&pageSize=5&_t=${Date.now()}`
    );
    const json = (await resp.json()) as {
      files?: Array<{ id?: string; modifiedTime?: string }>;
    };
    const file = json.files?.[0];
    if (file?.id) {
      cachedFileId = file.id;
      return {
        fileId: file.id,
        folderId,
        modifiedTime: file.modifiedTime || null,
      };
    }
  }

  // Fallback: look anywhere in Drive for mykeep-workspace.json
  const qAny = encodeURIComponent(`name = '${WORKSPACE_FILENAME}' and trashed = false`);
  const resp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${qAny}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&spaces=drive&pageSize=5&_t=${Date.now()}`
  );
  const json = (await resp.json()) as {
    files?: Array<{ id?: string; modifiedTime?: string }>;
  };
  const file = json.files?.[0];
  if (file?.id) {
    cachedFileId = file.id;
    return {
      fileId: file.id,
      folderId,
      modifiedTime: file.modifiedTime || null,
    };
  }

  cachedFileId = null;
  return null;
}

export async function pullWorkspaceFromDrive(): Promise<{
  found: boolean;
  fileMeta: DriveFileMeta | null;
  data: WorkspaceData;
}> {
  const meta = await findWorkspaceFileInDrive();
  if (!meta) {
    return {
      found: false,
      fileMeta: null,
      data: createEmptyWorkspace(),
    };
  }

  const resp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      meta.fileId
    )}?alt=media&_t=${Date.now()}`
  );
  const text = await resp.text();
  if (!text.trim()) {
    return {
      found: true,
      fileMeta: meta,
      data: createEmptyWorkspace(),
    };
  }
  const parsed = JSON.parse(text) as unknown;
  return {
    found: true,
    fileMeta: meta,
    data: normalizeWorkspaceData(parsed),
  };
}

export async function saveWorkspaceToDrive(data: WorkspaceData): Promise<{
  fileId: string;
  created: boolean;
  savedAt: number;
}> {
  const payload = JSON.stringify(
    {
      version: 1,
      updatedAt: Date.now(),
      notes: data.notes,
      tagRules: data.tagRules,
      agentLogs: data.agentLogs,
    },
    null,
    2
  );

  // Verify existing file id if we haven't looked it up yet
  let targetFileId = cachedFileId;
  if (!targetFileId) {
    const existing = await findWorkspaceFileInDrive();
    targetFileId = existing?.fileId ?? null;
  }

  if (targetFileId) {
    try {
      await driveFetch(
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
          targetFileId
        )}?uploadType=media`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: payload,
        }
      );
      return { fileId: targetFileId, created: false, savedAt: Date.now() };
    } catch (err) {
      // If file was deleted externally, clear cache and recreate cleanly
      if (err instanceof Error && err.message.includes('404')) {
        cachedFileId = null;
      } else {
        throw err;
      }
    }
  }

  const folderId = await ensureFolderId();
  const boundary = `mykeep_boundary_${Date.now().toString(36)}`;
  const metadata = JSON.stringify({
    name: WORKSPACE_FILENAME,
    mimeType: 'application/json',
    parents: [folderId],
  });

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    payload,
    `--${boundary}--`,
  ].join('\r\n');

  const resp = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  const json = (await resp.json()) as { id?: string };
  if (!json.id) {
    throw new Error('Não foi possível criar mykeep-workspace.json no Google Drive.');
  }
  cachedFileId = json.id;
  return { fileId: json.id, created: true, savedAt: Date.now() };
}

function noteFingerprint(n: WorkspaceData['notes'][number]): string {
  return JSON.stringify({
    title: n.title,
    content: n.content,
    isChecklist: n.isChecklist,
    checklist: n.checklist,
    tags: n.tags,
    color: n.color,
    pinned: n.pinned,
    archived: n.archived,
    trashed: n.trashed,
    reminderAt: n.reminderAt ?? null,
  });
}

function tagRuleFingerprint(r: WorkspaceData['tagRules'][number]): string {
  return JSON.stringify({
    name: r.name,
    description: r.description,
    keywords: r.keywords,
    autoColor: r.autoColor,
    autoPin: r.autoPin,
  });
}

export function mergeWorkspaces(
  local: WorkspaceData,
  remote: WorkspaceData,
  base?: WorkspaceData | null
): WorkspaceData {
  // Merge notes: use true 3-way merge when a last-synced baseline is available so edits
  // and deletions on either device survive regardless of device clock differences.
  const localNoteMap = new Map(local.notes.map((n) => [n.id, n]));
  const remoteNoteMap = new Map(remote.notes.map((n) => [n.id, n]));
  const mergedNotes: WorkspaceData['notes'] = [];

  if (base) {
    const baseNoteMap = new Map(base.notes.map((n) => [n.id, n]));
    const allNoteIds = new Set<string>([
      ...baseNoteMap.keys(),
      ...localNoteMap.keys(),
      ...remoteNoteMap.keys(),
    ]);

    for (const id of allNoteIds) {
      const b = baseNoteMap.get(id);
      const l = localNoteMap.get(id);
      const r = remoteNoteMap.get(id);

      const localChanged =
        Boolean(l) !== Boolean(b) || (l != null && b != null && noteFingerprint(l) !== noteFingerprint(b));
      const remoteChanged =
        Boolean(r) !== Boolean(b) || (r != null && b != null && noteFingerprint(r) !== noteFingerprint(b));

      if (localChanged && !remoteChanged) {
        if (l) {
          // Bump updatedAt strictly above remote/base so other devices always accept this edit
          const safeUpdatedAt = Math.max(l.updatedAt, (r?.updatedAt ?? 0) + 1, (b?.updatedAt ?? 0) + 1);
          mergedNotes.push(safeUpdatedAt === l.updatedAt ? l : { ...l, updatedAt: safeUpdatedAt });
        }
        // If !l, it was deleted locally while unchanged remotely -> keep deleted
      } else if (!localChanged && remoteChanged) {
        if (r) {
          mergedNotes.push(r);
        }
        // If !r, it was deleted remotely while unchanged locally -> accept deletion
      } else if (!localChanged && !remoteChanged) {
        if (r) mergedNotes.push(r);
        else if (l) mergedNotes.push(l);
      } else {
        // Both local and remote changed since base
        if (l && r) {
          if (l.updatedAt > r.updatedAt) {
            mergedNotes.push(l);
          } else {
            mergedNotes.push(r);
          }
        } else if (l) {
          mergedNotes.push(l);
        } else if (r) {
          mergedNotes.push(r);
        }
      }
    }
  } else {
    const noteMap = new Map(local.notes.map((n) => [n.id, n]));
    for (const rNote of remote.notes) {
      const existing = noteMap.get(rNote.id);
      if (!existing || rNote.updatedAt >= existing.updatedAt) {
        noteMap.set(rNote.id, rNote);
      }
    }
    mergedNotes.push(...noteMap.values());
  }

  // Merge tag rules with 3-way logic when base exists
  const localRuleMap = new Map(local.tagRules.map((r) => [r.name, r]));
  const remoteRuleMap = new Map(remote.tagRules.map((r) => [r.name, r]));
  const mergedRules: WorkspaceData['tagRules'] = [];

  if (base) {
    const baseRuleMap = new Map(base.tagRules.map((r) => [r.name, r]));
    const allRuleNames = new Set<string>([
      ...baseRuleMap.keys(),
      ...localRuleMap.keys(),
      ...remoteRuleMap.keys(),
    ]);

    for (const name of allRuleNames) {
      const b = baseRuleMap.get(name);
      const l = localRuleMap.get(name);
      const r = remoteRuleMap.get(name);

      const localChanged =
        Boolean(l) !== Boolean(b) || (l != null && b != null && tagRuleFingerprint(l) !== tagRuleFingerprint(b));
      const remoteChanged =
        Boolean(r) !== Boolean(b) || (r != null && b != null && tagRuleFingerprint(r) !== tagRuleFingerprint(b));

      if (localChanged && !remoteChanged) {
        if (l) {
          const safeUpdatedAt = Math.max(l.updatedAt, (r?.updatedAt ?? 0) + 1, (b?.updatedAt ?? 0) + 1);
          mergedRules.push(safeUpdatedAt === l.updatedAt ? l : { ...l, updatedAt: safeUpdatedAt });
        }
      } else if (!localChanged && remoteChanged) {
        if (r) mergedRules.push(r);
      } else if (!localChanged && !remoteChanged) {
        if (r) mergedRules.push(r);
        else if (l) mergedRules.push(l);
      } else {
        if (l && r) {
          mergedRules.push(l.updatedAt > r.updatedAt ? l : r);
        } else if (l) {
          mergedRules.push(l);
        } else if (r) {
          mergedRules.push(r);
        }
      }
    }
  } else {
    const ruleMap = new Map(local.tagRules.map((r) => [r.name, r]));
    for (const rRule of remote.tagRules) {
      const existing = ruleMap.get(rRule.name);
      if (!existing || rRule.updatedAt >= existing.updatedAt) {
        ruleMap.set(rRule.name, rRule);
      }
    }
    mergedRules.push(...ruleMap.values());
  }

  // Merge agent logs by id
  const logMap = new Map(local.agentLogs.map((l) => [l.id, l]));
  for (const rLog of remote.agentLogs) {
    if (!logMap.has(rLog.id)) {
      logMap.set(rLog.id, rLog);
    }
  }

  return {
    version: 1,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt, Date.now()),
    notes: mergedNotes.sort((a, b) => b.updatedAt - a.updatedAt),
    tagRules: mergedRules.sort((a, b) => a.name.localeCompare(b.name)),
    agentLogs: Array.from(logMap.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 100),
  };
}
