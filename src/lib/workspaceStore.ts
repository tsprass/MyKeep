import {
  isValidNoteColor,
  normalizeTagSlug,
  sanitizeKeywords,
  sanitizeTags,
  type AgentLog,
  type ChecklistItem,
  type EditorSource,
  type Note,
  type NoteColor,
  type TagRule,
} from '../types';

export const WORKSPACE_OWNER_ID = 'mykeep_local';
export const WORKSPACE_FILENAME = 'mykeep-workspace.json';
const LOCAL_CACHE_KEY = 'mykeep_workspace_cache_v2';

export interface WorkspaceData {
  version: 1;
  updatedAt: number;
  notes: Note[];
  tagRules: TagRule[];
  agentLogs: AgentLog[];
}

export interface LocalWorkspaceCache {
  data: WorkspaceData;
  lastSyncedAt: number | null;
  hasUnsavedLocalChanges: boolean;
}

export function generateDocId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${randomPart}`;
}

export function createEmptyWorkspace(): WorkspaceData {
  return {
    version: 1,
    updatedAt: Date.now(),
    notes: [],
    tagRules: [],
    agentLogs: [],
  };
}

function normalizeNote(raw: unknown): Note | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const now = Date.now();
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : generateDocId('note');

  const checklist: ChecklistItem[] = Array.isArray(r.checklist)
    ? r.checklist
        .slice(0, 80)
        .map((item, idx) => {
          const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          return {
            id: typeof obj.id === 'string' && obj.id ? obj.id : `chk_${idx}_${now}`,
            text: typeof obj.text === 'string' ? obj.text.slice(0, 400) : '',
            done: Boolean(obj.done),
          };
        })
        .filter((c) => c.text.trim().length > 0)
    : [];

  const color: NoteColor = isValidNoteColor(r.color) ? r.color : 'default';
  const lastEditedBy: EditorSource =
    r.lastEditedBy === 'claude' ||
    r.lastEditedBy === 'antigravity' ||
    r.lastEditedBy === 'ai-organizer'
      ? r.lastEditedBy
      : 'user';

  const reminderAt =
    typeof r.reminderAt === 'number' && Number.isFinite(r.reminderAt) ? r.reminderAt : null;

  return {
    id,
    ownerId: WORKSPACE_OWNER_ID,
    title: typeof r.title === 'string' ? r.title.slice(0, 200) : '',
    content: typeof r.content === 'string' ? r.content.slice(0, 15000) : '',
    isChecklist: Boolean(r.isChecklist),
    checklist,
    tags: sanitizeTags(Array.isArray(r.tags) ? r.tags.map(String) : []),
    color,
    pinned: Boolean(r.pinned),
    archived: Boolean(r.archived),
    trashed: Boolean(r.trashed),
    reminderAt,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : now,
    lastEditedBy,
  };
}

function normalizeTagRule(raw: unknown): TagRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = normalizeTagSlug(typeof r.name === 'string' ? r.name : '');
  if (!name) return null;
  const now = Date.now();
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `tag_${name}`,
    ownerId: WORKSPACE_OWNER_ID,
    name,
    description: typeof r.description === 'string' ? r.description.slice(0, 400) : '',
    keywords: sanitizeKeywords(Array.isArray(r.keywords) ? r.keywords.map(String) : []),
    autoColor: isValidNoteColor(r.autoColor) ? r.autoColor : 'default',
    autoPin: Boolean(r.autoPin),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : now,
  };
}

function normalizeAgentLog(raw: unknown): AgentLog | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const agent =
    r.agent === 'claude' || r.agent === 'antigravity' || r.agent === 'ai-organizer'
      ? r.agent
      : 'claude';
  return {
    id: typeof r.id === 'string' && r.id ? r.id : generateDocId('log'),
    ownerId: WORKSPACE_OWNER_ID,
    agent,
    action: typeof r.action === 'string' ? r.action.slice(0, 80) : 'update',
    summary: typeof r.summary === 'string' ? r.summary.slice(0, 500) : '',
    affectedCount: typeof r.affectedCount === 'number' ? r.affectedCount : 0,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
  };
}

export function normalizeWorkspaceData(raw: unknown): WorkspaceData {
  // Support both { notes: [...], tagRules: [...] } and plain array of notes (e.g. notas-mykeep.json)
  if (Array.isArray(raw)) {
    const notes = raw
      .map(normalizeNote)
      .filter((n): n is Note => n !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return {
      version: 1,
      updatedAt: Date.now(),
      notes,
      tagRules: [],
      agentLogs: [],
    };
  }
  if (!raw || typeof raw !== 'object') return createEmptyWorkspace();
  const obj = raw as Record<string, unknown>;
  const notes = Array.isArray(obj.notes)
    ? obj.notes
        .map(normalizeNote)
        .filter((n): n is Note => n !== null)
        .sort((a, b) => b.updatedAt - a.updatedAt)
    : [];
  const tagRules = Array.isArray(obj.tagRules)
    ? obj.tagRules
        .map(normalizeTagRule)
        .filter((r): r is TagRule => r !== null)
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  const agentLogs = Array.isArray(obj.agentLogs)
    ? obj.agentLogs
        .map(normalizeAgentLog)
        .filter((l): l is AgentLog => l !== null)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 100)
    : [];
  return {
    version: 1,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    notes,
    tagRules,
    agentLogs,
  };
}

export function loadLocalCache(): LocalWorkspaceCache | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalWorkspaceCache;
      if (parsed && parsed.data) {
        return {
          data: normalizeWorkspaceData(parsed.data),
          lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
          hasUnsavedLocalChanges: Boolean(parsed.hasUnsavedLocalChanges),
        };
      }
    }
    // Migrate seamlessly from any previous Drive offline cache key in localStorage
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('mykeep_drive_cache_v1_')) {
        const legacyRaw = localStorage.getItem(key);
        if (!legacyRaw) continue;
        const parsed = JSON.parse(legacyRaw) as { data?: unknown; lastSyncedAt?: number | null };
        if (parsed?.data) {
          const migrated: LocalWorkspaceCache = {
            data: normalizeWorkspaceData(parsed.data),
            lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
            hasUnsavedLocalChanges: true,
          };
          saveLocalCache(migrated);
          return migrated;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLocalCache(cache: LocalWorkspaceCache): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

export function downloadWorkspaceJson(data: WorkspaceData): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = WORKSPACE_FILENAME;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildNewNote(input: {
  id?: string;
  title?: string;
  content?: string;
  isChecklist?: boolean;
  checklist?: ChecklistItem[];
  tags?: string[];
  color?: NoteColor;
  pinned?: boolean;
  reminderAt?: number | null;
  lastEditedBy?: EditorSource;
}): Note {
  const now = Date.now();
  return {
    id: input.id || generateDocId('note'),
    ownerId: WORKSPACE_OWNER_ID,
    title: (input.title || '').trim().slice(0, 200),
    content: (input.content || '').slice(0, 15000),
    isChecklist: Boolean(input.isChecklist),
    checklist: Array.isArray(input.checklist) ? input.checklist.slice(0, 80) : [],
    tags: sanitizeTags(input.tags || []),
    color: input.color && isValidNoteColor(input.color) ? input.color : 'default',
    pinned: Boolean(input.pinned),
    archived: false,
    trashed: false,
    reminderAt:
      typeof input.reminderAt === 'number' && Number.isFinite(input.reminderAt)
        ? input.reminderAt
        : null,
    createdAt: now,
    updatedAt: now,
    lastEditedBy: input.lastEditedBy || 'user',
  };
}

export function applyNotePatch(
  existing: Note,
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
  const next: Note = {
    ...existing,
    updatedAt: Date.now(),
    lastEditedBy: patch.lastEditedBy || 'user',
  };
  if (patch.title !== undefined) next.title = patch.title.trim().slice(0, 200);
  if (patch.content !== undefined) next.content = patch.content.slice(0, 15000);
  if (patch.isChecklist !== undefined) next.isChecklist = patch.isChecklist;
  if (patch.checklist !== undefined) next.checklist = patch.checklist.slice(0, 80);
  if (patch.tags !== undefined) next.tags = sanitizeTags(patch.tags);
  if (patch.color !== undefined && isValidNoteColor(patch.color)) next.color = patch.color;
  if (patch.pinned !== undefined) next.pinned = patch.pinned;
  if (patch.archived !== undefined) next.archived = patch.archived;
  if (patch.trashed !== undefined) next.trashed = patch.trashed;
  if (patch.reminderAt !== undefined) {
    next.reminderAt =
      typeof patch.reminderAt === 'number' && Number.isFinite(patch.reminderAt)
        ? patch.reminderAt
        : null;
  }
  return next;
}

export function upsertTagRuleInList(
  existingRules: TagRule[],
  input: {
    id?: string;
    name: string;
    description?: string;
    keywords?: string[];
    autoColor?: NoteColor;
    autoPin?: boolean;
  }
): { rules: TagRule[]; saved: TagRule } {
  const slug = normalizeTagSlug(input.name);
  const now = Date.now();
  const id = input.id || `tag_${slug}`;
  const prev = existingRules.find((r) => r.id === id || r.name === slug);
  const saved: TagRule = {
    id: prev?.id || id,
    ownerId: WORKSPACE_OWNER_ID,
    name: slug,
    description: (input.description ?? prev?.description ?? '').trim().slice(0, 400),
    keywords: sanitizeKeywords(input.keywords ?? prev?.keywords ?? []),
    autoColor:
      input.autoColor && isValidNoteColor(input.autoColor)
        ? input.autoColor
        : prev?.autoColor ?? 'default',
    autoPin: input.autoPin ?? prev?.autoPin ?? false,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
  const next = existingRules
    .filter((r) => r.id !== saved.id && r.name !== saved.name)
    .concat(saved)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { rules: next, saved };
}

export function buildAgentLog(input: {
  agent: 'claude' | 'antigravity' | 'ai-organizer';
  action: string;
  summary: string;
  affectedCount: number;
}): AgentLog {
  return {
    id: generateDocId('log'),
    ownerId: WORKSPACE_OWNER_ID,
    agent: input.agent,
    action: input.action.slice(0, 80),
    summary: input.summary.slice(0, 500),
    affectedCount: input.affectedCount,
    createdAt: Date.now(),
  };
}
