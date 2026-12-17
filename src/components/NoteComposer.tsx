import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckSquare,
  Hash,
  Loader2,
  Palette,
  Pin,
  Plus,
  Wand2,
  X,
} from 'lucide-react';
import {
  applyRulesToNoteData,
  getNoteColorClass,
  NOTE_COLORS,
  normalizeTagSlug,
  type ChecklistItem,
  type NoteColor,
  type TagRule,
} from '../types';
import { requestSingleNoteAutoTag } from '../lib/apiClient';
import { useI18n } from '../lib/i18n';
import { formatReminderLabel, toDatetimeLocalValue } from '../lib/markdownExport';

interface NoteComposerProps {
  defaultTag?: string;
  tagRules: TagRule[];
  onCreate: (note: {
    title: string;
    content: string;
    isChecklist: boolean;
    checklist: ChecklistItem[];
    tags: string[];
    color: NoteColor;
    pinned: boolean;
    reminderAt: number | null;
  }) => Promise<void>;
}

export function NoteComposer({ defaultTag, tagRules, onCreate }: NoteComposerProps) {
  const { lang, t, colorLabel } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isChecklist, setIsChecklist] = useState(false);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [newCheckText, setNewCheckText] = useState('');
  const [tags, setTags] = useState<string[]>(defaultTag ? [defaultTag] : []);
  const [tagInput, setTagInput] = useState('');
  const [showTagInput, setShowTagInput] = useState(false);
  const [showColors, setShowColors] = useState(false);
  const [showReminder, setShowReminder] = useState(false);
  const [reminderAt, setReminderAt] = useState<number | null>(null);
  const [color, setColor] = useState<NoteColor>('default');
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoTagging, setAutoTagging] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!expanded) {
      setTags(defaultTag ? [defaultTag] : []);
    }
  }, [defaultTag, expanded]);

  const reset = () => {
    setTitle('');
    setContent('');
    setIsChecklist(false);
    setChecklist([]);
    setNewCheckText('');
    setTags(defaultTag ? [defaultTag] : []);
    setTagInput('');
    setShowTagInput(false);
    setShowColors(false);
    setShowReminder(false);
    setReminderAt(null);
    setColor('default');
    setPinned(false);
    setHint(null);
    setExpanded(false);
  };

  const setReminderPreset = (hoursFromNow: number, targetHour?: number) => {
    const d = new Date();
    if (targetHour !== undefined) {
      d.setDate(d.getDate() + (hoursFromNow >= 24 ? 1 : 0));
      d.setHours(targetHour, 0, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    } else {
      d.setTime(d.getTime() + hoursFromNow * 3600 * 1000);
    }
    setReminderAt(d.getTime());
    setShowReminder(false);
  };

  const applyRuleIfMatching = (tagSlug: string) => {
    const rule = tagRules.find((r) => r.name === tagSlug);
    if (rule) {
      if (color === 'default' && rule.autoColor !== 'default') {
        setColor(rule.autoColor);
      }
      if (rule.autoPin) {
        setPinned(true);
      }
    }
  };

  const handleAddTag = (raw: string) => {
    const slug = normalizeTagSlug(raw);
    if (!slug) return;
    if (!tags.includes(slug) && tags.length < 15) {
      setTags((prev) => [...prev, slug]);
      applyRuleIfMatching(slug);
    }
    setTagInput('');
  };

  const handleAddChecklistItem = () => {
    const trimmed = newCheckText.trim();
    if (!trimmed) return;
    setChecklist((prev) => [
      ...prev,
      { id: `chk_${Date.now().toString(36)}_${prev.length}`, text: trimmed, done: false },
    ]);
    setNewCheckText('');
  };

  const handleAutoTag = async () => {
    const bodyText = isChecklist
      ? checklist.map((c) => c.text).join('\n')
      : content;
    if (!title.trim() && !bodyText.trim()) return;
    setAutoTagging(true);
    setHint(null);
    try {
      const suggestion = await requestSingleNoteAutoTag(title, bodyText, tags, tagRules);
      setTags(suggestion.tags);
      if (suggestion.color !== 'default') setColor(suggestion.color);
      if (suggestion.pinned) setPinned(true);
      setHint(suggestion.reason);
    } catch (error) {
      setHint(
        error instanceof Error
          ? error.message
          : t('Não foi possível sugerir tags.', 'Could not suggest tags.')
      );
    } finally {
      setAutoTagging(false);
    }
  };

  const handleSave = async () => {
    const finalChecklist = newCheckText.trim()
      ? [
          ...checklist,
          { id: `chk_${Date.now().toString(36)}_end`, text: newCheckText.trim(), done: false },
        ]
      : checklist;

    const hasContent =
      title.trim().length > 0 ||
      content.trim().length > 0 ||
      finalChecklist.length > 0;

    if (!hasContent) {
      reset();
      return;
    }

    const matched = applyRulesToNoteData(
      {
        title,
        content,
        isChecklist,
        checklist: finalChecklist,
        tags,
        color,
        pinned,
      },
      tagRules
    );

    setSaving(true);
    try {
      await onCreate({
        title,
        content,
        isChecklist,
        checklist: finalChecklist,
        tags: matched.tags,
        color: color === 'default' ? matched.color : color,
        pinned: pinned || matched.pinned,
        reminderAt,
      });
      reset();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={containerRef} className="w-full max-w-2xl mx-auto">
      <div
        className={`rounded-xl border transition-shadow duration-150 ${getNoteColorClass(
          color
        )} ${expanded ? 'shadow-md' : 'shadow-xs hover:shadow-sm'}`}
      >
        {!expanded ? (
          <div className="flex items-center justify-between px-4 py-3 gap-3">
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="flex-1 text-left text-sm text-slate-500 dark:text-slate-400 font-medium cursor-text"
            >
              {t('Criar uma nota...', 'Take a note...')}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsChecklist(true);
                setExpanded(true);
              }}
              title={t('Nova lista de verificação', 'New checklist')}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <CheckSquare className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('Título', 'Title')}
                maxLength={200}
                className="flex-1 bg-transparent text-base font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPinned((p) => !p)}
                title={pinned ? t('Desafixar nota', 'Unpin note') : t('Fixar nota', 'Pin note')}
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
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 accent-amber-600"
                    />
                    <input
                      type="text"
                      value={item.text}
                      onChange={(e) =>
                        setChecklist((prev) =>
                          prev.map((c) =>
                            c.id === item.id ? { ...c, text: e.target.value } : c
                          )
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
                      onClick={() =>
                        setChecklist((prev) => prev.filter((c) => c.id !== item.id))
                      }
                      className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-2 pt-1">
                  <Plus className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={newCheckText}
                    onChange={(e) => setNewCheckText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddChecklistItem();
                      }
                    }}
                    placeholder={t('Adicionar item à lista (Enter)', 'Add checklist item (Enter)')}
                    className="flex-1 bg-transparent text-sm text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={t('Escreva uma nota...', 'Write a note...')}
                rows={3}
                autoFocus
                className="w-full bg-transparent text-sm text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none leading-relaxed"
              />
            )}

            {/* Tags & reminder line (clean unboxed metadata) */}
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
                      aria-label={`${t('Remover tag', 'Remove tag')} ${tag}`}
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
                  onClick={() => setReminderPreset(2)}
                  className="px-2.5 py-1 rounded-md bg-black/5 dark:bg-white/5 text-slate-700 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  {t('Em 2 horas', 'In 2 hours')}
                </button>
                <button
                  type="button"
                  onClick={() => setReminderPreset(0, 18)}
                  className="px-2.5 py-1 rounded-md bg-black/5 dark:bg-white/5 text-slate-700 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  {t('Hoje 18:00', 'Today 6:00 PM')}
                </button>
                <button
                  type="button"
                  onClick={() => setReminderPreset(24, 9)}
                  className="px-2.5 py-1 rounded-md bg-black/5 dark:bg-white/5 text-slate-700 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10"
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

            {showTagInput && (
              <div className="pt-1 space-y-2 border-t border-black/5 dark:border-white/5">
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
                    placeholder={t(
                      'Digite uma tag e pressione Enter...',
                      'Type a tag and press Enter...'
                    )}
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
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {tagRules
                      .filter((r) => !tags.includes(r.name))
                      .slice(0, 8)
                      .map((rule) => (
                        <button
                          key={rule.id}
                          type="button"
                          onClick={() => handleAddTag(rule.name)}
                          className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                        >
                          +#{rule.name}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            {showColors && (
              <div className="flex items-center gap-2 pt-1 border-t border-black/5 dark:border-white/5">
                {NOTE_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setColor(c.id)}
                    title={colorLabel(c.id)}
                    className={`w-6 h-6 rounded-full border transition-transform ${c.swatch} ${
                      color === c.id ? 'ring-2 ring-amber-500 scale-110' : 'hover:scale-105'
                    }`}
                  />
                ))}
              </div>
            )}

            {hint && (
              <p className="text-xs text-amber-700 dark:text-amber-400">{hint}</p>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-black/5 dark:border-white/5 gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setIsChecklist((v) => !v)}
                  title={
                    isChecklist
                      ? t('Converter para texto', 'Switch to text note')
                      : t('Lista de verificação', 'Checklist')
                  }
                  className={`p-2 rounded-lg transition-colors ${
                    isChecklist
                      ? 'bg-black/10 dark:bg-white/10 text-slate-900 dark:text-slate-100'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <CheckSquare className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowReminder((v) => !v);
                    setShowColors(false);
                    setShowTagInput(false);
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
                    setShowTagInput(false);
                    setShowReminder(false);
                  }}
                  title={t('Cor da nota', 'Note color')}
                  className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <Palette className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowTagInput((v) => !v);
                    setShowColors(false);
                    setShowReminder(false);
                  }}
                  title={t('Adicionar tags', 'Add tags')}
                  className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <Hash className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleAutoTag}
                  disabled={autoTagging}
                  title={t(
                    'Sugerir tags e cor automaticamente com IA',
                    'Auto-suggest tags and color with AI'
                  )}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {autoTagging ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  Auto-tag
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={reset}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {t('Cancelar', 'Cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {saving ? t('Salvando...', 'Saving...') : t('Salvar', 'Save')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
