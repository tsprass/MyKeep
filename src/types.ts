export type NoteColor =
  | 'default'
  | 'butter'
  | 'sage'
  | 'sky'
  | 'blush'
  | 'lavender'
  | 'sand';

export type EditorSource = 'user' | 'claude' | 'antigravity' | 'ai-organizer';
export type AgentSource = 'claude' | 'antigravity' | 'ai-organizer';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Note {
  id: string;
  ownerId: string;
  title: string;
  content: string;
  isChecklist: boolean;
  checklist: ChecklistItem[];
  tags: string[];
  color: NoteColor;
  pinned: boolean;
  archived: boolean;
  trashed: boolean;
  reminderAt?: number | null;
  lastEditedBy: EditorSource;
  createdAt: number; // ms epoch for UI/bridge
  updatedAt: number; // ms epoch for UI/bridge
}

export interface TagRule {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  keywords: string[];
  autoColor: NoteColor;
  autoPin: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AgentLog {
  id: string;
  ownerId: string;
  agent: AgentSource;
  action: string;
  summary: string;
  affectedCount: number;
  createdAt: number;
}

export type SidebarView = 'notes' | 'reminders' | 'archive' | 'trash' | 'agents' | 'tag';

export interface OrganizeProposalItem {
  noteId: string;
  originalTitle: string;
  suggestedTitle?: string;
  addedTags: string[];
  finalTags: string[];
  suggestedColor: NoteColor;
  suggestedPinned: boolean;
  reason: string;
}

export interface OrganizeResponse {
  summary: string;
  proposals: OrganizeProposalItem[];
  newTagRules: Array<{
    name: string;
    description: string;
    autoColor: NoteColor;
    autoPin: boolean;
  }>;
}

export interface BridgeMutationEvent {
  mutationId: string;
  type: 'create_note' | 'update_note' | 'delete_note' | 'upsert_tag_rule' | 'batch_organize';
  agent: AgentSource;
  summary: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

export const NOTE_COLORS: Array<{
  id: NoteColor;
  label: string;
  swatch: string;
  cardClass: string;
}> = [
  {
    id: 'default',
    label: 'Papel',
    swatch: 'bg-white dark:bg-[#161B22] border-slate-300 dark:border-slate-600',
    cardClass:
      'bg-white dark:bg-[#161B22] border-slate-200/90 dark:border-slate-800',
  },
  {
    id: 'butter',
    label: 'Âmbar',
    swatch: 'bg-[#FEF7DC] dark:bg-[#2C2614] border-amber-300 dark:border-amber-700',
    cardClass:
      'bg-[#FEF9E7] dark:bg-[#241F11] border-amber-200/90 dark:border-amber-900/60',
  },
  {
    id: 'sage',
    label: 'Sálvia',
    swatch: 'bg-[#E9F5EC] dark:bg-[#14261C] border-emerald-300 dark:border-emerald-700',
    cardClass:
      'bg-[#EEF7F0] dark:bg-[#132219] border-emerald-200/90 dark:border-emerald-900/60',
  },
  {
    id: 'sky',
    label: 'Céu',
    swatch: 'bg-[#EBF4FD] dark:bg-[#142230] border-sky-300 dark:border-sky-700',
    cardClass:
      'bg-[#EFF6FE] dark:bg-[#131F2C] border-sky-200/90 dark:border-sky-900/60',
  },
  {
    id: 'blush',
    label: 'Coral',
    swatch: 'bg-[#FDEEEF] dark:bg-[#2D181B] border-rose-300 dark:border-rose-700',
    cardClass:
      'bg-[#FEF1F2] dark:bg-[#271518] border-rose-200/90 dark:border-rose-900/60',
  },
  {
    id: 'lavender',
    label: 'Lavanda',
    swatch: 'bg-[#F3EEFD] dark:bg-[#211930] border-violet-300 dark:border-violet-700',
    cardClass:
      'bg-[#F5F1FE] dark:bg-[#1E172B] border-violet-200/90 dark:border-violet-900/60',
  },
  {
    id: 'sand',
    label: 'Areia',
    swatch: 'bg-[#F5EFE6] dark:bg-[#26201A] border-stone-300 dark:border-stone-600',
    cardClass:
      'bg-[#F7F3EC] dark:bg-[#221D17] border-stone-200/90 dark:border-stone-800',
  },
];

export function normalizeTagSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9\-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function sanitizeTags(tags: string[]): string[] {
  const unique = new Set<string>();
  for (const t of tags) {
    const slug = normalizeTagSlug(t);
    if (slug && slug.length >= 1) {
      unique.add(slug);
    }
    if (unique.size >= 15) break;
  }
  return Array.from(unique);
}

export function sanitizeKeywords(raw: string[] | string): string[] {
  const list = Array.isArray(raw) ? raw : raw.split(/[,;\n]+/);
  const unique = new Set<string>();
  for (const item of list) {
    const clean = item.trim().toLowerCase().slice(0, 40);
    if (clean.length >= 1) unique.add(clean);
    if (unique.size >= 20) break;
  }
  return Array.from(unique);
}

export function applyRulesToNoteData(
  note: Pick<Note, 'title' | 'content' | 'isChecklist' | 'checklist' | 'tags' | 'color' | 'pinned'>,
  tagRules: TagRule[]
): { tags: string[]; color: NoteColor; pinned: boolean; matchedRules: string[] } {
  const haystack = [
    note.title,
    note.content,
    ...note.checklist.map((c) => c.text),
  ]
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const nextTags = new Set(note.tags);
  let nextColor: NoteColor = note.color;
  let nextPinned = note.pinned;
  const matchedRules: string[] = [];

  for (const rule of tagRules) {
    const hasTagAlready = nextTags.has(rule.name);
    const matchesKeyword = (rule.keywords || []).some((kw) => {
      const normalizedKw = kw
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return normalizedKw.length >= 2 && haystack.includes(normalizedKw);
    });

    if (hasTagAlready || matchesKeyword) {
      if (matchesKeyword && !hasTagAlready && nextTags.size < 15) {
        nextTags.add(rule.name);
        matchedRules.push(rule.name);
      }
      if (nextColor === 'default' && rule.autoColor !== 'default') {
        nextColor = rule.autoColor;
      }
      if (rule.autoPin && !nextPinned) {
        nextPinned = true;
      }
    }
  }

  return {
    tags: Array.from(nextTags),
    color: nextColor,
    pinned: nextPinned,
    matchedRules,
  };
}

export function isValidNoteColor(value: unknown): value is NoteColor {
  return (
    typeof value === 'string' &&
    ['default', 'butter', 'sage', 'sky', 'blush', 'lavender', 'sand'].includes(value)
  );
}

export function getNoteColorClass(color: NoteColor): string {
  return NOTE_COLORS.find((c) => c.id === color)?.cardClass ?? NOTE_COLORS[0].cardClass;
}

export function getEditorLabel(source: EditorSource): string {
  switch (source) {
    case 'claude':
      return 'Claude';
    case 'antigravity':
      return 'Antigravity';
    case 'ai-organizer':
      return 'Auto-organizador';
    default:
      return 'Você';
  }
}
