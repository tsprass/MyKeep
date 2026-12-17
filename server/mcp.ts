import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import type {
  AgentLog,
  AgentSource,
  BridgeMutationEvent,
  ChecklistItem,
  Note,
  NoteColor,
  TagRule,
} from '../src/types.ts';
import {
  applyRulesToNoteData,
  isValidNoteColor,
  normalizeTagSlug,
  sanitizeKeywords,
  sanitizeTags,
} from '../src/types.ts';
import { organizeNotesWithAI } from './ai.ts';
import { DEFAULT_WORKSPACE_ID } from './auth.ts';

export interface WorkspaceFileData {
  version: 1;
  updatedAt: number;
  notes: Note[];
  tagRules: TagRule[];
  agentLogs: AgentLog[];
}

interface UserWorkspaceState {
  notes: Note[];
  tagRules: TagRule[];
  agentLogs: AgentLog[];
  pendingMutations: BridgeMutationEvent[];
  sseClients: Set<Response>;
  lastSyncedAt: number;
  lastDiskMtimeMs: number;
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.mykeep-data');
const LEGACY_WORKSPACES_FILE = path.join(DEFAULT_DATA_DIR, 'bridge-workspaces.json');

export function getWorkspaceStoragePath(): string {
  const customDir = process.env.MYKEEP_DATA_DIR?.trim();
  const dir = customDir ? path.resolve(customDir) : DEFAULT_DATA_DIR;
  return path.join(dir, 'mykeep-workspace.json');
}

function readWorkspaceFileFromDisk(): {
  data: WorkspaceFileData;
  mtimeMs: number;
} | null {
  const filePath = getWorkspaceStoragePath();
  try {
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<WorkspaceFileData>;
      return {
        data: {
          version: 1,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : stat.mtimeMs,
          notes: Array.isArray(parsed.notes) ? (parsed.notes as Note[]).slice(0, 500) : [],
          tagRules: Array.isArray(parsed.tagRules)
            ? (parsed.tagRules as TagRule[]).slice(0, 100)
            : [],
          agentLogs: Array.isArray(parsed.agentLogs)
            ? (parsed.agentLogs as AgentLog[]).slice(0, 100)
            : [],
        },
        mtimeMs: stat.mtimeMs,
      };
    }

    // One-time migration fallback from legacy bridge-workspaces.json
    if (fs.existsSync(LEGACY_WORKSPACES_FILE)) {
      const raw = fs.readFileSync(LEGACY_WORKSPACES_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Record<
        string,
        { notes?: Note[]; tagRules?: TagRule[]; lastSyncedAt?: number }
      >;
      const firstEntry = parsed && typeof parsed === 'object' ? Object.values(parsed)[0] : null;
      if (firstEntry) {
        return {
          data: {
            version: 1,
            updatedAt:
              typeof firstEntry.lastSyncedAt === 'number' ? firstEntry.lastSyncedAt : Date.now(),
            notes: Array.isArray(firstEntry.notes) ? firstEntry.notes.slice(0, 500) : [],
            tagRules: Array.isArray(firstEntry.tagRules) ? firstEntry.tagRules.slice(0, 100) : [],
            agentLogs: [],
          },
          mtimeMs: 0,
        };
      }
    }
  } catch (err) {
    console.warn('Could not read mykeep-workspace.json:', err);
  }
  return null;
}

function writeWorkspaceFileToDisk(ws: UserWorkspaceState): void {
  const filePath = getWorkspaceStoragePath();
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const payload: WorkspaceFileData = {
      version: 1,
      updatedAt: ws.lastSyncedAt,
      notes: ws.notes,
      tagRules: ws.tagRules,
      agentLogs: ws.agentLogs,
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
    ws.lastDiskMtimeMs = fs.statSync(filePath).mtimeMs;
  } catch (err) {
    console.warn('Could not persist mykeep-workspace.json:', err);
  }
}

const workspaces = new Map<string, UserWorkspaceState>();

function getOrCreateWorkspace(uid: string = DEFAULT_WORKSPACE_ID): UserWorkspaceState {
  const key = DEFAULT_WORKSPACE_ID;
  void uid;
  let ws = workspaces.get(key);
  const filePath = getWorkspaceStoragePath();

  if (!ws) {
    const loaded = readWorkspaceFileFromDisk();
    ws = {
      notes: loaded?.data.notes ?? [],
      tagRules: loaded?.data.tagRules ?? [],
      agentLogs: loaded?.data.agentLogs ?? [],
      pendingMutations: [],
      sseClients: new Set(),
      lastSyncedAt: loaded?.data.updatedAt ?? Date.now(),
      lastDiskMtimeMs: loaded?.mtimeMs ?? 0,
    };
    workspaces.set(key, ws);
    return ws;
  }

  // Reload if file on disk was modified externally (e.g. Google Drive for Desktop sync)
  try {
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      if (stat.mtimeMs > ws.lastDiskMtimeMs + 50) {
        const loaded = readWorkspaceFileFromDisk();
        if (loaded) {
          ws.notes = loaded.data.notes;
          ws.tagRules = loaded.data.tagRules;
          ws.agentLogs = loaded.data.agentLogs;
          ws.lastSyncedAt = loaded.data.updatedAt;
          ws.lastDiskMtimeMs = loaded.mtimeMs;
        }
      }
    }
  } catch {
    // Ignore transient stat error during external sync
  }

  return ws;
}

export function getFullWorkspaceData(uid: string = DEFAULT_WORKSPACE_ID): {
  data: WorkspaceFileData;
  storagePath: string;
} {
  const ws = getOrCreateWorkspace(uid);
  return {
    data: {
      version: 1,
      updatedAt: ws.lastSyncedAt,
      notes: ws.notes,
      tagRules: ws.tagRules,
      agentLogs: ws.agentLogs,
    },
    storagePath: getWorkspaceStoragePath(),
  };
}

export function syncUserWorkspace(
  uid: string,
  notes: Note[],
  tagRules: TagRule[],
  agentLogs?: AgentLog[]
): { savedAt: number; pendingMutations: BridgeMutationEvent[] } {
  const ws = getOrCreateWorkspace(uid);
  // Preserve notes created by unacknowledged MCP mutations so a browser save
  // never clobbers notes that Claude just created seconds ago.
  const mergedNotes = new Map<string, Note>();
  for (const n of notes.slice(0, 500)) {
    mergedNotes.set(n.id, n);
  }
  for (const mut of ws.pendingMutations) {
    if ((mut.type === 'create_note' || mut.type === 'update_note') && mut.payload.note) {
      const pendingNote = mut.payload.note as Note;
      if (pendingNote && typeof pendingNote.id === 'string') {
        mergedNotes.set(pendingNote.id, pendingNote);
      }
    }
  }
  ws.notes = Array.from(mergedNotes.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 500);
  ws.tagRules = tagRules.slice(0, 100);
  if (Array.isArray(agentLogs)) {
    ws.agentLogs = agentLogs.slice(0, 100);
  }
  ws.lastSyncedAt = Date.now();
  writeWorkspaceFileToDisk(ws);
  return {
    savedAt: ws.lastSyncedAt,
    pendingMutations: [...ws.pendingMutations],
  };
}

export function registerSseClient(uid: string, res: Response): () => void {
  const ws = getOrCreateWorkspace(uid);
  ws.sseClients.add(res);
  return () => {
    ws.sseClients.delete(res);
  };
}

export function pullPendingMutations(uid: string): BridgeMutationEvent[] {
  const ws = getOrCreateWorkspace(uid);
  return [...ws.pendingMutations];
}

export function acknowledgeMutations(uid: string, mutationIds: string[]): void {
  const ws = getOrCreateWorkspace(uid);
  const idSet = new Set(mutationIds);
  ws.pendingMutations = ws.pendingMutations.filter((m) => !idSet.has(m.mutationId));
}

function emitMutation(uid: string, event: BridgeMutationEvent): void {
  const ws = getOrCreateWorkspace(uid);
  ws.pendingMutations.push(event);
  if (ws.pendingMutations.length > 100) {
    ws.pendingMutations.shift();
  }
  const logEntry: AgentLog = {
    id: makeSafeId('log'),
    ownerId: DEFAULT_WORKSPACE_ID,
    agent: event.agent,
    action: event.type,
    summary: event.summary,
    affectedCount: 1,
    createdAt: event.createdAt || Date.now(),
  };
  ws.agentLogs = [logEntry, ...ws.agentLogs].slice(0, 100);
  ws.lastSyncedAt = Date.now();
  writeWorkspaceFileToDisk(ws);

  const payload = `event: mutation\ndata: ${JSON.stringify(event)}\n\n`;
  for (const client of ws.sseClients) {
    try {
      client.write(payload);
    } catch {
      ws.sseClients.delete(client);
    }
  }
}

export function getWorkspaceSnapshot(uid: string): {
  notes: Note[];
  tagRules: TagRule[];
  connectedClients: number;
  lastSyncedAt: number;
  storagePath: string;
} {
  const ws = getOrCreateWorkspace(uid);
  return {
    notes: ws.notes,
    tagRules: ws.tagRules,
    connectedClients: ws.sseClients.size,
    lastSyncedAt: ws.lastSyncedAt,
    storagePath: getWorkspaceStoragePath(),
  };
}

function resolveAgentSource(
  explicit?: unknown,
  fallback: 'claude' | 'antigravity' | 'custom' = 'claude'
): AgentSource {
  if (explicit === 'claude' || explicit === 'antigravity' || explicit === 'ai-organizer') {
    return explicit;
  }
  if (fallback === 'antigravity') return 'antigravity';
  return 'claude';
}

function makeSafeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
}

function sanitizeChecklistInput(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ChecklistItem[] = [];
  for (const item of raw.slice(0, 50)) {
    if (typeof item === 'string' && item.trim()) {
      items.push({
        id: makeSafeId('chk'),
        text: item.trim().slice(0, 300),
        done: false,
      });
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 300) : '';
      if (text) {
        items.push({
          id:
            typeof obj.id === 'string' && /^[a-zA-Z0-9_\-]{1,64}$/.test(obj.id)
              ? obj.id
              : makeSafeId('chk'),
          text,
          done: Boolean(obj.done),
        });
      }
    }
  }
  return items;
}

function parseReminderInput(raw: unknown): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

export function agentListNotes(
  uid: string,
  filters: {
    tag?: string;
    query?: string;
    onlyReminders?: boolean;
    includeArchived?: boolean;
    includeTrashed?: boolean;
  }
): Note[] {
  const ws = getOrCreateWorkspace(uid);
  const tagSlug = filters.tag ? normalizeTagSlug(filters.tag) : '';
  const q = (filters.query || '').trim().toLowerCase();

  return ws.notes.filter((note) => {
    if (!filters.includeTrashed && note.trashed) return false;
    if (!filters.includeArchived && note.archived) return false;
    if (filters.onlyReminders && !note.reminderAt) return false;
    if (tagSlug && !note.tags.includes(tagSlug)) return false;
    if (q) {
      const inTitle = note.title.toLowerCase().includes(q);
      const inContent = note.content.toLowerCase().includes(q);
      const inTags = note.tags.some((t) => t.includes(q));
      const inChecklist = note.checklist.some((c) => c.text.toLowerCase().includes(q));
      if (!inTitle && !inContent && !inTags && !inChecklist) return false;
    }
    return true;
  });
}

export function agentCreateNote(
  uid: string,
  input: Record<string, unknown>,
  defaultAgent: 'claude' | 'antigravity' | 'custom'
): Note {
  const ws = getOrCreateWorkspace(uid);
  const agent = resolveAgentSource(input.agent, defaultAgent);
  const initialTags = sanitizeTags(Array.isArray(input.tags) ? input.tags.map(String) : []);
  const checklist = sanitizeChecklistInput(input.checklist);
  const isChecklist = Boolean(input.isChecklist) || checklist.length > 0;
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 200) : '';
  const content = typeof input.content === 'string' ? input.content.slice(0, 15000) : '';
  const explicitColor = isValidNoteColor(input.color) ? input.color : 'default';
  const explicitPinned = Boolean(input.pinned);

  const matched = applyRulesToNoteData(
    {
      title,
      content,
      isChecklist,
      checklist,
      tags: initialTags,
      color: explicitColor,
      pinned: explicitPinned,
    },
    ws.tagRules
  );

  const color: NoteColor = isValidNoteColor(input.color) ? input.color : matched.color;
  const pinned = input.pinned !== undefined ? Boolean(input.pinned) : matched.pinned;
  const reminderAt = parseReminderInput(input.reminderAt) ?? null;

  const now = Date.now();
  const note: Note = {
    id: makeSafeId('note'),
    ownerId: uid,
    title,
    content,
    isChecklist,
    checklist,
    tags: matched.tags,
    color,
    pinned,
    archived: false,
    trashed: false,
    reminderAt,
    lastEditedBy: agent,
    createdAt: now,
    updatedAt: now,
  };

  ws.notes = [note, ...ws.notes];
  emitMutation(uid, {
    mutationId: makeSafeId('mut'),
    type: 'create_note',
    agent,
    summary: `Nota "${note.title || 'Sem título'}" criada por ${agent === 'antigravity' ? 'Antigravity' : 'Claude'}`,
    payload: { note },
    createdAt: now,
  });

  return note;
}

export function agentUpdateNote(
  uid: string,
  noteId: string,
  patch: Record<string, unknown>,
  defaultAgent: 'claude' | 'antigravity' | 'custom'
): Note | null {
  const ws = getOrCreateWorkspace(uid);
  const idx = ws.notes.findIndex((n) => n.id === noteId);
  if (idx === -1) return null;

  const current = ws.notes[idx];
  const agent = resolveAgentSource(patch.agent, defaultAgent);
  const now = Date.now();

  const updated: Note = {
    ...current,
    title:
      typeof patch.title === 'string' ? patch.title.trim().slice(0, 200) : current.title,
    content:
      typeof patch.content === 'string' ? patch.content.slice(0, 15000) : current.content,
    isChecklist:
      typeof patch.isChecklist === 'boolean' ? patch.isChecklist : current.isChecklist,
    checklist:
      patch.checklist !== undefined ? sanitizeChecklistInput(patch.checklist) : current.checklist,
    tags:
      Array.isArray(patch.tags) ? sanitizeTags(patch.tags.map(String)) : current.tags,
    color: isValidNoteColor(patch.color) ? patch.color : current.color,
    pinned: typeof patch.pinned === 'boolean' ? patch.pinned : current.pinned,
    archived: typeof patch.archived === 'boolean' ? patch.archived : current.archived,
    trashed: typeof patch.trashed === 'boolean' ? patch.trashed : current.trashed,
    reminderAt:
      patch.reminderAt !== undefined
        ? parseReminderInput(patch.reminderAt) ?? null
        : current.reminderAt ?? null,
    lastEditedBy: agent,
    updatedAt: now,
  };

  ws.notes[idx] = updated;
  emitMutation(uid, {
    mutationId: makeSafeId('mut'),
    type: 'update_note',
    agent,
    summary: `Nota "${updated.title || 'Sem título'}" atualizada por ${agent === 'antigravity' ? 'Antigravity' : 'Claude'}`,
    payload: { note: updated },
    createdAt: now,
  });

  return updated;
}

export function agentDeleteNote(
  uid: string,
  noteId: string,
  permanent: boolean,
  defaultAgent: 'claude' | 'antigravity' | 'custom'
): boolean {
  const ws = getOrCreateWorkspace(uid);
  const idx = ws.notes.findIndex((n) => n.id === noteId);
  if (idx === -1) return false;

  const target = ws.notes[idx];
  const agent = resolveAgentSource(undefined, defaultAgent);
  const now = Date.now();

  if (permanent) {
    ws.notes.splice(idx, 1);
  } else {
    ws.notes[idx] = { ...target, trashed: true, pinned: false, lastEditedBy: agent, updatedAt: now };
  }

  emitMutation(uid, {
    mutationId: makeSafeId('mut'),
    type: 'delete_note',
    agent,
    summary: permanent
      ? `Nota "${target.title || 'Sem título'}" excluída permanentemente`
      : `Nota "${target.title || 'Sem título'}" movida para a lixeira`,
    payload: { noteId, permanent },
    createdAt: now,
  });

  return true;
}

export function agentUpsertTagRule(
  uid: string,
  input: Record<string, unknown>,
  defaultAgent: 'claude' | 'antigravity' | 'custom'
): TagRule | null {
  const ws = getOrCreateWorkspace(uid);
  const name = normalizeTagSlug(typeof input.name === 'string' ? input.name : '');
  if (!name) return null;

  const agent = resolveAgentSource(input.agent, defaultAgent);
  const now = Date.now();
  const existing = ws.tagRules.find((r) => r.name === name);
  const rule: TagRule = {
    id: existing?.id || makeSafeId('tag'),
    ownerId: uid,
    name,
    description:
      typeof input.description === 'string'
        ? input.description.trim().slice(0, 240)
        : existing?.description || `Regra automática para #${name}`,
    keywords:
      Array.isArray(input.keywords)
        ? sanitizeKeywords(input.keywords.map(String))
        : typeof input.keywords === 'string'
        ? sanitizeKeywords(input.keywords)
        : existing?.keywords || [],
    autoColor: isValidNoteColor(input.autoColor)
      ? input.autoColor
      : existing?.autoColor || 'default',
    autoPin: typeof input.autoPin === 'boolean' ? input.autoPin : existing?.autoPin || false,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (existing) {
    ws.tagRules = ws.tagRules.map((r) => (r.id === existing.id ? rule : r));
  } else {
    ws.tagRules = [...ws.tagRules, rule];
  }

  emitMutation(uid, {
    mutationId: makeSafeId('mut'),
    type: 'upsert_tag_rule',
    agent,
    summary: `Regra da tag #${rule.name} atualizada`,
    payload: { tagRule: rule },
    createdAt: now,
  });

  return rule;
}

export async function agentOrganizeNotesByTags(
  uid: string,
  instruction: string | undefined,
  defaultAgent: 'claude' | 'antigravity' | 'custom'
) {
  const ws = getOrCreateWorkspace(uid);
  const agent = resolveAgentSource(undefined, defaultAgent);
  const plan = await organizeNotesWithAI(ws.notes, ws.tagRules, instruction);
  const now = Date.now();

  const updatedNotes: Note[] = [];
  for (const proposal of plan.proposals) {
    const idx = ws.notes.findIndex((n) => n.id === proposal.noteId);
    if (idx === -1) continue;
    const updated: Note = {
      ...ws.notes[idx],
      title: proposal.suggestedTitle || ws.notes[idx].title,
      tags: proposal.finalTags,
      color: proposal.suggestedColor,
      pinned: proposal.suggestedPinned,
      lastEditedBy: agent,
      updatedAt: now,
    };
    ws.notes[idx] = updated;
    updatedNotes.push(updated);
  }

  const createdRules: TagRule[] = [];
  for (const newRule of plan.newTagRules) {
    const rule: TagRule = {
      id: makeSafeId('tag'),
      ownerId: uid,
      name: newRule.name,
      description: newRule.description,
      keywords: [],
      autoColor: newRule.autoColor,
      autoPin: newRule.autoPin,
      createdAt: now,
      updatedAt: now,
    };
    ws.tagRules.push(rule);
    createdRules.push(rule);
  }

  if (updatedNotes.length > 0 || createdRules.length > 0) {
    emitMutation(uid, {
      mutationId: makeSafeId('mut'),
      type: 'batch_organize',
      agent,
      summary: plan.summary,
      payload: {
        notes: updatedNotes,
        tagRules: createdRules,
      },
      createdAt: now,
    });
  }

  return {
    summary: plan.summary,
    updatedCount: updatedNotes.length,
    createdRulesCount: createdRules.length,
    proposals: plan.proposals,
    newTagRules: createdRules,
  };
}

// --- MCP JSON-RPC 2.0 Streamable HTTP Protocol ---
const MCP_TOOLS = [
  {
    name: 'list_notes',
    description:
      'Lista notas do usuário no MyKeep, com filtro opcional por tag, busca textual, arquivadas ou lixeira.',
    inputSchema: {
      type: 'object',
      properties: {
        tag: { type: 'string', description: 'Filtrar por slug de tag (ex: trabalho, urgente).' },
        query: { type: 'string', description: 'Termo de busca no título, conteúdo ou checklist.' },
        onlyReminders: { type: 'boolean', description: 'Retornar apenas notas com lembrete agendado.' },
        includeArchived: { type: 'boolean', description: 'Incluir notas arquivadas.' },
        includeTrashed: { type: 'boolean', description: 'Incluir notas na lixeira.' },
      },
    },
  },
  {
    name: 'get_note',
    description: 'Obtém os detalhes completos de uma nota pelo seu ID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID da nota.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'create_note',
    description:
      'Cria uma nova nota ou checklist no MyKeep aplicando automaticamente regras de cor/fixação das tags informadas.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        isChecklist: { type: 'boolean' },
        checklist: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              done: { type: 'boolean' },
            },
            required: ['text'],
          },
        },
        tags: { type: 'array', items: { type: 'string' } },
        color: {
          type: 'string',
          enum: ['default', 'butter', 'sage', 'sky', 'blush', 'lavender', 'sand'],
        },
        pinned: { type: 'boolean' },
        reminderAt: {
          type: 'string',
          description: 'Data/hora ISO-8601 ou timestamp ms para lembrete (ex: 2026-12-20T09:00:00Z).',
        },
        agent: { type: 'string', enum: ['claude', 'antigravity'] },
      },
    },
  },
  {
    name: 'update_note',
    description: 'Edita título, conteúdo, checklist, tags, cor, fixação ou arquivo de uma nota.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        isChecklist: { type: 'boolean' },
        checklist: { type: 'array' },
        tags: { type: 'array', items: { type: 'string' } },
        color: {
          type: 'string',
          enum: ['default', 'butter', 'sage', 'sky', 'blush', 'lavender', 'sand'],
        },
        pinned: { type: 'boolean' },
        archived: { type: 'boolean' },
        trashed: { type: 'boolean' },
        reminderAt: {
          type: ['string', 'null'],
          description: 'Data/hora ISO-8601 para lembrete ou null para remover.',
        },
        agent: { type: 'string', enum: ['claude', 'antigravity'] },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_note',
    description: 'Move uma nota para a lixeira ou exclui permanentemente.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        permanent: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'batch_create_notes',
    description:
      'Cria várias notas de uma única vez no MyKeep (ideal para importar ou adicionar várias notas sem múltiplos comandos). Opcionalmente ignora títulos já existentes.',
    inputSchema: {
      type: 'object',
      properties: {
        notes: {
          type: 'array',
          description: 'Lista de notas a criar (até 50 por chamada).',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              content: { type: 'string' },
              isChecklist: { type: 'boolean' },
              checklist: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    text: { type: 'string' },
                    done: { type: 'boolean' },
                  },
                },
              },
              tags: { type: 'array', items: { type: 'string' } },
              color: {
                type: 'string',
                enum: ['default', 'butter', 'sage', 'sky', 'blush', 'lavender', 'sand'],
              },
              pinned: { type: 'boolean' },
              reminderAt: { type: ['string', 'number', 'null'] },
            },
          },
        },
        skipExistingTitles: {
          type: 'boolean',
          description: 'Se true, pula notas cujo título (case-insensitive) já existe.',
        },
      },
      required: ['notes'],
    },
  },
  {
    name: 'list_tags',
    description: 'Lista todas as tags configuradas com contagem de notas e regras de automação.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'upsert_tag_rule',
    description: 'Cria ou atualiza uma regra de organização automática para uma tag.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nome da tag (ex: urgente, trabalho).' },
        description: { type: 'string', description: 'Critério de quando aplicar esta tag.' },
        keywords: {
          type: 'array',
          items: { type: 'string' },
          description: 'Palavras-chave que ativam esta tag automaticamente.',
        },
        autoColor: {
          type: 'string',
          enum: ['default', 'butter', 'sage', 'sky', 'blush', 'lavender', 'sand'],
        },
        autoPin: { type: 'boolean' },
        agent: { type: 'string', enum: ['claude', 'antigravity'] },
      },
      required: ['name'],
    },
  },
  {
    name: 'organize_notes_by_tags',
    description:
      'Executa organização automática inteligente em todas as notas ativas com base nas tags e regras definidas.',
    inputSchema: {
      type: 'object',
      properties: {
        instruction: {
          type: 'string',
          description: 'Instrução adicional opcional para guiar a organização.',
        },
      },
    },
  },
];

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export async function handleMcpRequest(
  uid: string,
  agentType: 'claude' | 'antigravity' | 'custom',
  rpc: JsonRpcRequest
): Promise<Record<string, unknown>> {
  const id = rpc.id ?? null;

  if (rpc.method === 'initialize') {
    const requestedVersion =
      typeof rpc.params?.protocolVersion === 'string' && rpc.params.protocolVersion.trim()
        ? rpc.params.protocolVersion.trim()
        : '2025-03-26';
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: requestedVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: {
          name: 'mykeep-mcp-server',
          version: '1.0.0',
        },
      },
    };
  }

  if (rpc.method === 'notifications/initialized' || rpc.method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (rpc.method === 'prompts/list') {
    return { jsonrpc: '2.0', id, result: { prompts: [] } };
  }

  if (rpc.method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
  }

  if (rpc.method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: 'mykeep://notes',
            name: 'Notas Ativas do MyKeep',
            mimeType: 'application/json',
          },
          {
            uri: 'mykeep://tags',
            name: 'Regras de Tags do MyKeep',
            mimeType: 'application/json',
          },
        ],
      },
    };
  }

  if (rpc.method === 'resources/read') {
    const uri = String(rpc.params?.uri || '');
    const ws = getOrCreateWorkspace(uid);
    if (uri === 'mykeep://notes') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(ws.notes.filter((n) => !n.trashed), null, 2),
            },
          ],
        },
      };
    }
    if (uri === 'mykeep://tags') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(ws.tagRules, null, 2),
            },
          ],
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32602, message: `Recurso desconhecido: ${uri}` },
    };
  }

  if (rpc.method === 'tools/call') {
    const toolName = String(rpc.params?.name || '');
    const args = (rpc.params?.arguments || {}) as Record<string, unknown>;

    try {
      let data: unknown;
      switch (toolName) {
        case 'list_notes':
          data = agentListNotes(uid, {
            tag: typeof args.tag === 'string' ? args.tag : undefined,
            query: typeof args.query === 'string' ? args.query : undefined,
            onlyReminders: Boolean(args.onlyReminders),
            includeArchived: Boolean(args.includeArchived),
            includeTrashed: Boolean(args.includeTrashed),
          });
          break;
        case 'get_note': {
          const noteId = String(args.id || '');
          const note = getOrCreateWorkspace(uid).notes.find((n) => n.id === noteId);
          if (!note) throw new Error(`Nota não encontrada: ${noteId}`);
          data = note;
          break;
        }
        case 'create_note':
          data = agentCreateNote(uid, args, agentType);
          break;
        case 'batch_create_notes': {
          const items = Array.isArray(args.notes)
            ? (args.notes as Array<Record<string, unknown>>).slice(0, 50)
            : [];
          const skipExisting = Boolean(args.skipExistingTitles);
          const existingTitles = new Set(
            getOrCreateWorkspace(uid)
              .notes.filter((n) => !n.trashed)
              .map((n) => n.title.trim().toLowerCase())
              .filter(Boolean)
          );
          const created: Note[] = [];
          const skipped: string[] = [];
          for (const item of items) {
            const titleKey =
              typeof item?.title === 'string' ? item.title.trim().toLowerCase() : '';
            if (skipExisting && titleKey && existingTitles.has(titleKey)) {
              skipped.push(String(item.title));
              continue;
            }
            const note = agentCreateNote(uid, item || {}, agentType);
            created.push(note);
            if (titleKey) existingTitles.add(titleKey);
          }
          data = {
            createdCount: created.length,
            skippedCount: skipped.length,
            skippedTitles: skipped,
            notes: created,
          };
          break;
        }
        case 'update_note': {
          const noteId = String(args.id || '');
          const updated = agentUpdateNote(uid, noteId, args, agentType);
          if (!updated) throw new Error(`Nota não encontrada: ${noteId}`);
          data = updated;
          break;
        }
        case 'delete_note': {
          const noteId = String(args.id || '');
          const deleted = agentDeleteNote(uid, noteId, Boolean(args.permanent), agentType);
          if (!deleted) throw new Error(`Nota não encontrada: ${noteId}`);
          data = { deleted: true, id: noteId, permanent: Boolean(args.permanent) };
          break;
        }
        case 'list_tags': {
          const ws = getOrCreateWorkspace(uid);
          const counts: Record<string, number> = {};
          for (const n of ws.notes) {
            if (n.trashed) continue;
            for (const t of n.tags) {
              counts[t] = (counts[t] || 0) + 1;
            }
          }
          data = {
            tagRules: ws.tagRules.map((r) => ({ ...r, count: counts[r.name] || 0 })),
            allTagCounts: counts,
          };
          break;
        }
        case 'upsert_tag_rule': {
          const rule = agentUpsertTagRule(uid, args, agentType);
          if (!rule) throw new Error('Nome de tag inválido.');
          data = rule;
          break;
        }
        case 'organize_notes_by_tags': {
          const instruction =
            typeof args.instruction === 'string' ? args.instruction : undefined;
          data = await agentOrganizeNotesByTags(uid, instruction, agentType);
          break;
        }
        default:
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Ferramenta MCP desconhecida: ${toolName}` },
          };
      }

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          isError: false,
        },
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao executar ferramenta MCP';
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: msg }],
          isError: true,
        },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Método MCP não suportado: ${rpc.method}` },
  };
}
