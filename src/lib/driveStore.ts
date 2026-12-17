import {
  isValidNoteColor,
  normalizeTagSlug,
  sanitizeKeywords,
  sanitizeTags,
  type AgentLog,
  type AgentSource,
  type ChecklistItem,
  type EditorSource,
  type Note,
  type NoteColor,
  type TagRule,
} from '../types';
import { generateDocId } from './firebase';

export const DRIVE_FOLDER_NAME = 'MyKeep';
export const DRIVE_WORKSPACE_FILENAME = 'mykeep-workspace.json';

export interface DriveWorkspaceData {
  version: 1;
  updatedAt: number;
  notes: Note[];
  tagRules: TagRule[];
  agentLogs: AgentLog[];
}

export interface LocalWorkspaceCache {
  data: DriveWorkspaceData;
  folderId: string | null;
  fileId: string | null;
  lastSyncedAt: number | null;
  pendingSummaries: string[];
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Sua sessão com o Google Drive expirou. Entre novamente para continuar.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export function createEmptyWorkspace(): DriveWorkspaceData {
  return {
    version: 1,
    updatedAt: 0,
    notes: [],
    tagRules: [],
    agentLogs: [],
  };
}

function cacheKey(uid: string): string {
  return `mykeep_drive_cache_v1_${uid}`;
}

function clampChecklist(items: ChecklistItem[]): ChecklistItem[] {
  return items.slice(0, 50).map((item, idx) => ({
    id:
      typeof item.id === 'string' && /^[a-zA-Z0-9_\-]{1,64}$/.test(item.id)
        ? item.id
        : `chk_${idx}_${Date.now().toString(36)}`,
    text: String(item.text || '').slice(0, 300),
    done: Boolean(item.done),
  }));
}

function sanitizeWorkspace(raw: unknown, uid: string): DriveWorkspaceData {
  if (!raw || typeof raw !== 'object') return createEmptyWorkspace();
  const obj = raw as Record<string, unknown>;

  const notes: Note[] = Array.isArray(obj.notes)
    ? obj.notes
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 500)
        .map((n) => ({
          id: typeof n.id === 'string' && n.id.trim() ? n.id.slice(0, 128) : generateDocId('note'),
          ownerId: uid,
          title: String(n.title || '').slice(0, 200),
          content: String(n.content || '').slice(0, 15000),
          isChecklist: Boolean(n.isChecklist),
          checklist: Array.isArray(n.checklist)
            ? clampChecklist(n.checklist as ChecklistItem[])
            : [],
          tags: sanitizeTags(Array.isArray(n.tags) ? n.tags.map(String) : []),
          color: isValidNoteColor(n.color) ? n.color : 'default',
          pinned: Boolean(n.pinned),
          archived: Boolean(n.archived),
          trashed: Boolean(n.trashed),
          reminderAt: typeof n.reminderAt === 'number' ? n.reminderAt : null,
          lastEditedBy: (n.lastEditedBy as EditorSource) || 'user',
          createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
          updatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : Date.now(),
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    : [];

  const tagRules: TagRule[] = Array.isArray(obj.tagRules)
    ? obj.tagRules
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 100)
        .map((r) => ({
          id: typeof r.id === 'string' && r.id.trim() ? r.id.slice(0, 128) : generateDocId('tag'),
          ownerId: uid,
          name: normalizeTagSlug(String(r.name || '')),
          description: String(r.description || '').slice(0, 240),
          keywords: sanitizeKeywords(Array.isArray(r.keywords) ? r.keywords.map(String) : []),
          autoColor: isValidNoteColor(r.autoColor) ? r.autoColor : 'default',
          autoPin: Boolean(r.autoPin),
          createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
          updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
        }))
        .filter((r) => Boolean(r.name))
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];

  const agentLogs: AgentLog[] = Array.isArray(obj.agentLogs)
    ? obj.agentLogs
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 50)
        .map((l) => ({
          id: typeof l.id === 'string' && l.id.trim() ? l.id.slice(0, 128) : generateDocId('log'),
          ownerId: uid,
          agent: (l.agent as AgentSource) || 'ai-organizer',
          action: String(l.action || 'organize').slice(0, 80),
          summary: String(l.summary || '').slice(0, 400),
          affectedCount: Math.max(0, Math.min(500, Number(l.affectedCount || 0))),
          createdAt: typeof l.createdAt === 'number' ? l.createdAt : Date.now(),
        }))
        .sort((a, b) => b.createdAt - a.createdAt)
    : [];

  return {
    version: 1,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    notes,
    tagRules,
    agentLogs,
  };
}

export function loadLocalCache(uid: string): LocalWorkspaceCache | null {
  try {
    const raw = localStorage.getItem(cacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceCache>;
    return {
      data: sanitizeWorkspace(parsed.data, uid),
      folderId: typeof parsed.folderId === 'string' ? parsed.folderId : null,
      fileId: typeof parsed.fileId === 'string' ? parsed.fileId : null,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
      pendingSummaries: Array.isArray(parsed.pendingSummaries)
        ? parsed.pendingSummaries.map(String).slice(0, 50)
        : [],
    };
  } catch {
    return null;
  }
}

export function saveLocalCache(uid: string, cache: LocalWorkspaceCache): void {
  try {
    localStorage.setItem(cacheKey(uid), JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const resp = await fetch(url, { ...init, headers });
  if (resp.status === 401) {
    throw new DriveAuthExpiredError();
  }
  return resp;
}

/**
 * Pure read-only load from Google Drive (never creates or modifies files).
 */
export async function loadWorkspaceFromDrive(
  accessToken: string,
  uid: string
): Promise<{
  exists: boolean;
  folderId: string | null;
  fileId: string | null;
  data: DriveWorkspaceData;
}> {
  const folderQuery = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const folderResp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${folderQuery}&fields=files(id,name)&orderBy=modifiedTime%20desc&pageSize=1`,
    accessToken
  );
  if (!folderResp.ok) {
    throw new Error('Não foi possível consultar a pasta MyKeep no Google Drive.');
  }
  const folderJson = (await folderResp.json()) as { files?: Array<{ id: string }> };
  const folderId = folderJson.files?.[0]?.id ?? null;

  if (!folderId) {
    return {
      exists: false,
      folderId: null,
      fileId: null,
      data: createEmptyWorkspace(),
    };
  }

  const fileQuery = encodeURIComponent(
    `name='${DRIVE_WORKSPACE_FILENAME}' and '${folderId}' in parents and trashed=false`
  );
  const fileListResp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${fileQuery}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=1`,
    accessToken
  );
  if (!fileListResp.ok) {
    throw new Error('Não foi possível consultar o arquivo de notas no Google Drive.');
  }
  const fileListJson = (await fileListResp.json()) as { files?: Array<{ id: string }> };
  const fileId = fileListJson.files?.[0]?.id ?? null;

  if (!fileId) {
    return {
      exists: false,
      folderId,
      fileId: null,
      data: createEmptyWorkspace(),
    };
  }

  const contentResp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  if (!contentResp.ok) {
    throw new Error('Não foi possível baixar suas notas do Google Drive.');
  }

  let parsed: unknown = null;
  try {
    parsed = await contentResp.json();
  } catch {
    parsed = null;
  }

  return {
    exists: true,
    folderId,
    fileId,
    data: sanitizeWorkspace(parsed, uid),
  };
}

async function ensureFolderForSave(
  accessToken: string,
  existingFolderId: string | null
): Promise<string> {
  if (existingFolderId) return existingFolderId;

  // Check once more before creating to avoid duplicates
  const folderQuery = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const checkResp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${folderQuery}&fields=files(id)&pageSize=1`,
    accessToken
  );
  if (checkResp.ok) {
    const checkJson = (await checkResp.json()) as { files?: Array<{ id: string }> };
    if (checkJson.files?.[0]?.id) {
      return checkJson.files[0].id;
    }
  }

  const createResp = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  if (!createResp.ok) {
    throw new Error('Não foi possível criar a pasta MyKeep no Google Drive.');
  }
  const created = (await createResp.json()) as { id: string };
  return created.id;
}

/**
 * Writes the workspace JSON into MyKeep/mykeep-workspace.json on Google Drive.
 * MUST ONLY be called after explicit user confirmation.
 */
export async function saveWorkspaceToDrive(
  accessToken: string,
  data: DriveWorkspaceData,
  existingFolderId: string | null,
  existingFileId: string | null
): Promise<{ folderId: string; fileId: string; savedAt: number }> {
  const folderId = await ensureFolderForSave(accessToken, existingFolderId);
  const savedAt = Date.now();
  const payload: DriveWorkspaceData = {
    ...data,
    version: 1,
    updatedAt: savedAt,
  };

  const boundary = `mykeep_boundary_${Date.now().toString(36)}`;
  const metadata = existingFileId
    ? { name: DRIVE_WORKSPACE_FILENAME, mimeType: 'application/json' }
    : {
        name: DRIVE_WORKSPACE_FILENAME,
        mimeType: 'application/json',
        parents: [folderId],
      };

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(payload, null, 2)}\r\n` +
    `--${boundary}--`;

  const uploadUrl = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';

  const resp = await driveFetch(uploadUrl, accessToken, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!resp.ok) {
    throw new Error('Falha ao salvar suas notas no Google Drive. Tente novamente.');
  }

  const saved = (await resp.json()) as { id: string };
  return {
    folderId,
    fileId: saved.id || existingFileId || '',
    savedAt,
  };
}

/**
 * Saves a readable Markdown backup inside the MyKeep folder in Google Drive.
 * MUST ONLY be called after explicit user confirmation.
 */
export async function saveMarkdownBackupToDrive(
  accessToken: string,
  existingFolderId: string | null,
  filename: string,
  markdownContent: string
): Promise<{ folderId: string; fileId: string }> {
  const folderId = await ensureFolderForSave(accessToken, existingFolderId);
  const safeName = `${filename.replace(/[^a-zA-Z0-9\-_ ]+/g, '').trim() || 'mykeep-notas'}.md`;
  const boundary = `mykeep_md_${Date.now().toString(36)}`;

  const metadata = {
    name: safeName,
    mimeType: 'text/markdown',
    parents: [folderId],
  };

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/markdown; charset=UTF-8\r\n\r\n` +
    `${markdownContent}\r\n` +
    `--${boundary}--`;

  const resp = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  if (!resp.ok) {
    throw new Error('Falha ao salvar o arquivo Markdown no Google Drive.');
  }
  const created = (await resp.json()) as { id: string };
  return { folderId, fileId: created.id };
}

// --- Pure Domain Record Builders ---

export function buildNewNote(
  uid: string,
  input: {
    id?: string;
    title: string;
    content: string;
    isChecklist: boolean;
    checklist: ChecklistItem[];
    tags: string[];
    color: NoteColor;
    pinned: boolean;
    reminderAt?: number | null;
    lastEditedBy?: EditorSource;
  }
): Note {
  const now = Date.now();
  return {
    id:
      input.id && /^[a-zA-Z0-9_\-]{1,128}$/.test(input.id)
        ? input.id
        : generateDocId('note'),
    ownerId: uid,
    title: input.title.trim().slice(0, 200),
    content: input.content.slice(0, 15000),
    isChecklist: Boolean(input.isChecklist),
    checklist: clampChecklist(input.checklist),
    tags: sanitizeTags(input.tags),
    color: isValidNoteColor(input.color) ? input.color : 'default',
    pinned: Boolean(input.pinned),
    archived: false,
    trashed: false,
    reminderAt: typeof input.reminderAt === 'number' ? input.reminderAt : null,
    lastEditedBy: input.lastEditedBy || 'user',
    createdAt: now,
    updatedAt: now,
  };
}

export function applyNotePatch(
  note: Note,
  patch: Partial<{
    title: string;
    content: string;
    isChecklist: boolean;
    checklist: ChecklistItem[];
    tags: string[];
    color: NoteColor;
    pinned: boolean;
    archived: boolean;
    trashed: boolean;
    reminderAt: number | null;
    lastEditedBy: EditorSource;
  }>
): Note {
  return {
    ...note,
    title: patch.title !== undefined ? patch.title.trim().slice(0, 200) : note.title,
    content: patch.content !== undefined ? patch.content.slice(0, 15000) : note.content,
    isChecklist: patch.isChecklist !== undefined ? Boolean(patch.isChecklist) : note.isChecklist,
    checklist: patch.checklist !== undefined ? clampChecklist(patch.checklist) : note.checklist,
    tags: patch.tags !== undefined ? sanitizeTags(patch.tags) : note.tags,
    color:
      patch.color !== undefined && isValidNoteColor(patch.color) ? patch.color : note.color,
    pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : note.pinned,
    archived: patch.archived !== undefined ? Boolean(patch.archived) : note.archived,
    trashed: patch.trashed !== undefined ? Boolean(patch.trashed) : note.trashed,
    reminderAt:
      patch.reminderAt !== undefined
        ? typeof patch.reminderAt === 'number'
          ? patch.reminderAt
          : null
        : note.reminderAt,
    lastEditedBy: patch.lastEditedBy ?? note.lastEditedBy,
    updatedAt: Date.now(),
  };
}

export function upsertTagRuleInList(
  rules: TagRule[],
  uid: string,
  input: {
    id?: string;
    name: string;
    description: string;
    keywords?: string[];
    autoColor: NoteColor;
    autoPin: boolean;
  }
): { rules: TagRule[]; savedRule: TagRule } {
  const slug = normalizeTagSlug(input.name);
  if (!slug) throw new Error('Nome de tag inválido.');
  const now = Date.now();
  const keywords = sanitizeKeywords(input.keywords ?? []);
  const autoColor = isValidNoteColor(input.autoColor) ? input.autoColor : 'default';

  const existingIndex = rules.findIndex(
    (r) => (input.id && r.id === input.id) || r.name === slug
  );

  if (existingIndex >= 0) {
    const updated: TagRule = {
      ...rules[existingIndex],
      name: slug,
      description: input.description.trim().slice(0, 240),
      keywords,
      autoColor,
      autoPin: Boolean(input.autoPin),
      updatedAt: now,
    };
    const next = [...rules];
    next[existingIndex] = updated;
    next.sort((a, b) => a.name.localeCompare(b.name));
    return { rules: next, savedRule: updated };
  }

  const created: TagRule = {
    id: generateDocId('tag'),
    ownerId: uid,
    name: slug,
    description: input.description.trim().slice(0, 240),
    keywords,
    autoColor,
    autoPin: Boolean(input.autoPin),
    createdAt: now,
    updatedAt: now,
  };
  const next = [...rules, created].sort((a, b) => a.name.localeCompare(b.name));
  return { rules: next, savedRule: created };
}

export function buildAgentLog(
  uid: string,
  input: {
    agent: AgentSource;
    action: string;
    summary: string;
    affectedCount: number;
  }
): AgentLog {
  return {
    id: generateDocId('log'),
    ownerId: uid,
    agent: input.agent,
    action: input.action.slice(0, 80) || 'organize',
    summary: input.summary.slice(0, 400) || 'Ação concluída.',
    affectedCount: Math.max(0, Math.min(500, Math.round(input.affectedCount))),
    createdAt: Date.now(),
  };
}
