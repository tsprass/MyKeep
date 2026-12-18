import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Bell,
  CheckSquare,
  Download,
  Hash,
  Loader2,
  Palette,
  Pin,
  Plus,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  getNoteColorClass,
  NOTE_COLORS,
  normalizeTagSlug,
  type ChecklistItem,
  type Note,
  type NoteColor,
  type TagRule,
} from '../types';
import { requestSingleNoteAutoTag } from '../lib/apiClient';
import { useI18n } from '../lib/i18n';
import {
  downloadMarkdownFile,
  formatReminderLabel,
  noteToMarkdown,
  toDatetimeLocalValue,
} from '../lib/markdownExport';

interface NoteModalProps {
  note: Note | null;
  tagRules: TagRule[];
  onClose: () => void;
  onSave: (
    noteId: string,
    patch: {
      title: string;
      content: string;
      isChecklist: boolean;
      checklist: ChecklistItem[];
      tags: string[];
      color: NoteColor;
      pinned: boolean;
      archived: boolean;
      reminderAt: number | null;
    }
  ) => Promise<void>;
  onTrash: (note: Note) => Promise<void>;
}

export function NoteModal({
  note,
  tagRules,
  onClose,
  onSave,
  onTrash,
}: NoteModalProps) {
  const { lang, t, colorLabel, editorLabel } = useI18n();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isChecklist, setIsChecklist] = useState(false);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [newItemText, setNewItemText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [showColors, setShowColors] = useState(false);
  const [showReminder, setShowReminder] = useState(false);
  const [reminderAt, setReminderAt] = useState<number | null>(null);
  const [color, setColor] = useState<NoteColor>('default');
  const [pinned, setPinned] = useState(false);
  const [archived, setArchived] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoTagging, setAutoTagging] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  useEffect(() => {
    if (!note) return;
    setTitle(note.title);
    setContent(note.content);
    setIsChecklist(note.isChecklist);
    setChecklist(note.checklist);
    setTags(note.tags);
    setColor(note.color);
    setPinned(note.pinned);
    setArchived(note.archived);
    setReminderAt(note.reminderAt ?? null);
    setNewItemText('');
    setTagInput('');
    setShowTagPicker(false);
    setShowColors(false);
    setShowReminder(false);
    setAiNote(null);
  }, [note]);

  if (!note) return null;

  const handleAddTag = (raw: string) => {
    const slug = normalizeTagSlug(raw);
    if (!slug) return;
    if (!tags.includes(slug) && tags.length < 15) {
      setTags((prev) => [...prev, slug]);
      const rule = tagRules.find((r) => r.name === slug);
      if (rule) {
        if (color === 'default' && rule.autoColor !== 'default') setColor(rule.autoColor);
        if (rule.autoPin) setPinned(true);
      }
    }
    setTagInput('');
  };

  const handleConvertChecklist = () => {
    if (!isChecklist) {
      const lines = content
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      setChecklist(
        lines.map((line, i) => ({
          id: `chk_${Date.now().toString(36)}_${i}`,
          text: line.replace(/^[-*[\]\sxX]+\s*/, ''),
          done: false,
        }))
      );
      setIsChecklist(true);
    } else {
      setContent(checklist.map((c) => c.text).join('\n'));
      setIsChecklist(false);
    }
  };

  const handleAddCheckItem = () => {
    const t = newItemText.trim();
    if (!t) return;
    setChecklist((prev) => [
      ...prev,
      { id: `chk_${Date.now().toString(36)}_${prev.length}`, text: t, done: false },
    ]);
    setNewItemText('');
  };

  const handleAutoTag = async () => {
    setAutoTagging(true);
    setAiNote(null);
    try {
      const body = isChecklist ? checklist.map((c) => c.text).join('\n') : content;
      const suggestion = await requestSingleNoteAutoTag(title, body, tags, tagRules);
      setTags(suggestion.tags);
      if (suggestion.color !== 'default') setColor(suggestion.color);
      if (suggestion.pinned) setPinned(true);
      setAiNote(suggestion.reason);
    } catch (error) {
      setAiNote(
        error instanceof Error
          ? error.message
          : t('Erro ao sugerir tags.', 'Failed to suggest tags.')
      );
    } finally {
      setAutoTagging(false);
    }
  };

  const handleSave = async () => {
    const finalChecklist = newItemText.trim()
      ? [
          ...checklist,
          { id: `chk_${Date.now().toString(36)}_end`, text: newItemText.trim(), done: false },
        ]
      : checklist;
    setSaving(true);
    try {
      await onSave(note.id, {
        title,
        content,
        isChecklist,
        checklist: finalChecklist,
        tags,
        color,
        pinned,
        archived,
        reminderAt,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const isDirty =
    title !== note.title ||
    content !== note.content ||
    isChecklist !== note.isChecklist ||
    newItemText.trim().length > 0 ||
    JSON.stringify(checklist) !== JSON.stringify(note.checklist) ||
    JSON.stringify(tags) !== JSON.stringify(note.tags) ||
    color !== note.color ||
    pinned !== note.pinned ||
    archived !== note.archived ||
    (reminderAt ?? null) !== (note.reminderAt ?? null);

  const handleDismiss = async () => {
    if (saving) return;
    if (isDirty) {
      await handleSave();
    } else {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      onClick={() => void handleDismiss()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl rounded-xl border shadow-xl overflow-hidden ${getNoteColorClass(
          color
        )}`}
      >
        <div className="p-5 max-h-[78vh] overflow-y-auto space-y-4">
          <div className="flex items-start justify-between gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('Título', 'Title')}
              maxLength={200}
              className="flex-1 bg-transparent text-lg font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setPinned((p) => !p)}
              title={pinned ? t('Desafixar', 'Unpin') : t('Fixar nota', 'Pin note')}
              className={`p-2 rounded-lg transition-colors ${
                pinned
                  ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <Pin className="w-4 h-4" />
            </button>
          </div>

          {isChecklist ? (
            <div className="space-y-2">
              {checklist.map((item) => (
                <div key={item.id} className="flex items-center gap-2.5 group">
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() =>
                      setChecklist((prev) =>
                        prev.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c))
                      )
                    }
                    className="w-4 h-4 rounded accent-amber-600"
                  />
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) =>
                      setChecklist((prev) =>
                        prev.map((c) => (c.id === item.id ? { ...c, text: e.target.value } : c))
                      )
                    }
                    className={`flex-1 bg-transparent text-sm focus:outline-none ${
                      item.done
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setChecklist((prev) => prev.filter((c) => c.id !== item.id))}
                    className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2 pt-1">
                <Plus className="w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={newItemText}
                  onChange={(e) => setNewItemText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCheckItem();
                    }
                  }}
                  placeholder={t('Novo item...', 'New item...')}
                  className="flex-1 bg-transparent text-sm text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t('Escreva sua nota...', 'Write your note...')}
              rows={7}
              className="w-full bg-transparent text-sm text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none resize-y leading-relaxed"
            />
          )}

          {/* Reminder & unboxed typographic tags */}
          {(tags.length > 0 || reminderAt) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 pt-1">
              {reminderAt && (
                <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                  <Bell className="w-3 h-3" />
                  <span>{formatReminderLabel(reminderAt, lang).text}</span>
                  <button
                    type="button"
                    onClick={() => setReminderAt(null)}
                    aria-label={t('Remover lembrete', 'Remove reminder')}
                    className="text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1 font-medium">
                  <span>#{tag}</span>
                  <button
                    type="button"
                    onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                    className="text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {showReminder && (
            <div className="pt-2 border-t border-black/5 dark:border-white/5 flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  d.setHours(18, 0, 0, 0);
                  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
                  setReminderAt(d.getTime());
                  setShowReminder(false);
                }}
                className="px-2.5 py-1 rounded-md bg-black/5 dark:bg-white/5 text-slate-700 dark:text-slate-300"
              >
                {t('Hoje 18:00', 'Today 6:00 PM')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  d.setDate(d.getDate() + 1);
                  d.setHours(9, 0, 0, 0);
                  setReminderAt(d.getTime());
                  setShowReminder(false);
                }}
                className="px-2.5 py-1 rounded-md bg-black/5 dark:bg-white/5 text-slate-700 dark:text-slate-300"
              >
                {t('Amanhã 09:00', 'Tomorrow 9:00 AM')}
              </button>
              <input
                type="datetime-local"
                value={toDatetimeLocalValue(reminderAt)}
                onChange={(e) => {
                  const val = e.target.value ? Date.parse(e.target.value) : null;
                  setReminderAt(val && !Number.isNaN(val) ? val : null);
                }}
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-transparent text-xs text-slate-800 dark:text-slate-200"
              />
            </div>
          )}

          {showTagPicker && (
            <div className="pt-2 border-t border-black/5 dark:border-white/5 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      handleAddTag(tagInput);
                    }
                  }}
                  placeholder={t('Adicionar tag (Enter)', 'Add tag (Enter)')}
                  className="flex-1 bg-transparent text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none py-1"
                />
                <button
                  type="button"
                  onClick={() => handleAddTag(tagInput)}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
                >
                  {t('Adicionar', 'Add')}
                </button>
              </div>
              {tagRules.length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {tagRules
                    .filter((r) => !tags.includes(r.name))
                    .map((rule) => (
                      <button
                        key={rule.id}
                        type="button"
                        onClick={() => handleAddTag(rule.name)}
                        className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        +#{rule.name}
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {showColors && (
            <div className="flex items-center gap-2 pt-2 border-t border-black/5 dark:border-white/5">
              {NOTE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColor(c.id)}
                  title={colorLabel(c.id)}
                  className={`w-6 h-6 rounded-full border ${c.swatch} ${
                    color === c.id ? 'ring-2 ring-amber-500 scale-110' : ''
                  }`}
                />
              ))}
            </div>
          )}

          {aiNote && <p className="text-xs text-amber-700 dark:text-amber-400">{aiNote}</p>}

          <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
            {t('Última edição por', 'Last edited by')} {editorLabel(note.lastEditedBy)} · ID:{' '}
            <span className="font-mono">{note.id}</span>
          </p>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t border-black/5 dark:border-white/5 gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleConvertChecklist}
              title={
                isChecklist
                  ? t('Converter para texto', 'Convert to text')
                  : t('Converter para lista', 'Convert to checklist')
              }
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <CheckSquare className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowReminder((v) => !v);
                setShowColors(false);
                setShowTagPicker(false);
              }}
              title={t('Definir lembrete', 'Set reminder')}
              className={`p-2 rounded-lg transition-colors ${
                reminderAt
                  ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <Bell className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowColors((v) => !v);
                setShowTagPicker(false);
                setShowReminder(false);
              }}
              title={t('Alterar cor', 'Change color')}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Palette className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowTagPicker((v) => !v);
                setShowColors(false);
                setShowReminder(false);
              }}
              title={t('Gerenciar tags', 'Manage tags')}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Hash className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const draft: Note = {
                  ...note,
                  title,
                  content,
                  isChecklist,
                  checklist,
                  tags,
                  color,
                  pinned,
                  archived,
                  reminderAt,
                };
                downloadMarkdownFile(title || note.id, noteToMarkdown(draft, lang));
              }}
              title={t('Exportar nota em Markdown (.md)', 'Export note as Markdown (.md)')}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleAutoTag}
              disabled={autoTagging}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {autoTagging ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wand2 className="w-3.5 h-3.5" />
              )}
              Auto-tag
            </button>
            <button
              type="button"
              onClick={() => setArchived((a) => !a)}
              title={archived ? t('Desarquivar', 'Unarchive') : t('Arquivar', 'Archive')}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5"
            >
              {archived ? (
                <ArchiveRestore className="w-4 h-4" />
              ) : (
                <Archive className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={async () => {
                await onTrash(note);
                onClose();
              }}
              title={t('Mover para lixeira', 'Move to trash')}
              className="p-2 rounded-lg text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDismiss()}
              disabled={saving}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {t('Fechar', 'Close')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {saving ? t('Salvando...', 'Saving...') : t('Salvar alterações', 'Save changes')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
