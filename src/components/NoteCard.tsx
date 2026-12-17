import React, { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Bell,
  Palette,
  Pin,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  getNoteColorClass,
  NOTE_COLORS,
  type Note,
  type NoteColor,
} from '../types';
import { useI18n } from '../lib/i18n';
import { formatReminderLabel } from '../lib/markdownExport';

interface NoteCardProps {
  note: Note;
  onOpen: (note: Note) => void;
  onTagClick: (tag: string) => void;
  onTogglePin: (note: Note) => void;
  onChangeColor: (note: Note, color: NoteColor) => void;
  onToggleArchive: (note: Note) => void;
  onTrash: (note: Note) => void;
  onRestore: (note: Note) => void;
  onDeleteForever: (note: Note) => void;
  onToggleCheckItem: (note: Note, itemId: string) => void;
}

function formatShortTime(ms: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export function NoteCard({
  note,
  onOpen,
  onTagClick,
  onTogglePin,
  onChangeColor,
  onToggleArchive,
  onTrash,
  onRestore,
  onDeleteForever,
  onToggleCheckItem,
}: NoteCardProps) {
  const { lang, locale, t, colorLabel, editorLabel } = useI18n();
  const [showColors, setShowColors] = useState(false);

  return (
    <article
      onClick={() => onOpen(note)}
      className={`group relative rounded-xl border p-4 transition-all duration-150 cursor-pointer hover:shadow-sm ${getNoteColorClass(
        note.color
      )}`}
    >
      {/* Pin button */}
      {!note.trashed && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin(note);
          }}
          title={note.pinned ? t('Desafixar', 'Unpin') : t('Fixar nota', 'Pin note')}
          className={`absolute top-3 right-3 p-1.5 rounded-lg transition-opacity ${
            note.pinned
              ? 'opacity-100 text-amber-600 dark:text-amber-400'
              : 'opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/5'
          }`}
        >
          <Pin className="w-4 h-4" />
        </button>
      )}

      {note.title && (
        <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 pr-7 mb-2 leading-snug break-words">
          {note.title}
        </h3>
      )}

      {note.isChecklist ? (
        <ul className="space-y-1.5 mb-3">
          {note.checklist.slice(0, 8).map((item) => (
            <li
              key={item.id}
              onClick={(e) => e.stopPropagation()}
              className="flex items-start gap-2 text-sm"
            >
              <input
                type="checkbox"
                checked={item.done}
                onChange={() => onToggleCheckItem(note, item.id)}
                className="mt-0.5 w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 accent-amber-600 shrink-0"
              />
              <span
                className={`leading-snug break-words ${
                  item.done
                    ? 'line-through text-slate-400 dark:text-slate-500'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {item.text}
              </span>
            </li>
          ))}
          {note.checklist.length > 8 && (
            <li className="text-xs text-slate-400 dark:text-slate-500 pl-5 tabular-nums">
              +{note.checklist.length - 8} {t('itens', 'more')}
            </li>
          )}
        </ul>
      ) : (
        note.content && (
          <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words leading-relaxed line-clamp-10 mb-3">
            {note.content}
          </p>
        )
      )}

      {/* Reminder indicator (clean text with icon, never hue-only) */}
      {note.reminderAt && (() => {
        const rem = formatReminderLabel(note.reminderAt, lang);
        return (
          <div
            className={`flex items-center gap-1.5 text-xs mb-2 tabular-nums font-medium ${
              rem.overdue
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>{rem.text}</span>
          </div>
        );
      })()}

      {/* Clean unboxed typographic tags (zero-pill discipline) */}
      {note.tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mb-3">
          {note.tags.map((tag, index) => (
            <React.Fragment key={tag}>
              {index > 0 && <span aria-hidden="true">·</span>}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTagClick(tag);
                }}
                className="font-medium hover:text-amber-700 dark:hover:text-amber-400 transition-colors"
              >
                #{tag}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Quiet metadata footer + hover actions */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/5 dark:border-white/5">
        <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate tabular-nums">
          <span>{editorLabel(note.lastEditedBy)}</span>
          <span aria-hidden="true" className="mx-1.5">
            ·
          </span>
          <span>{formatShortTime(note.updatedAt, locale)}</span>
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
        >
          {note.trashed ? (
            <>
              <button
                type="button"
                onClick={() => onRestore(note)}
                title={t('Restaurar nota', 'Restore note')}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-black/5 dark:hover:bg-white/5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteForever(note)}
                title={t('Excluir permanentemente', 'Delete permanently')}
                className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowColors((v) => !v)}
                  title={t('Alterar cor', 'Change color')}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Palette className="w-3.5 h-3.5" />
                </button>
                {showColors && (
                  <div className="absolute right-0 bottom-8 z-20 flex items-center gap-1.5 p-2 rounded-lg bg-white dark:bg-[#1C2128] border border-slate-200 dark:border-slate-700 shadow-lg">
                    {NOTE_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          onChangeColor(note, c.id);
                          setShowColors(false);
                        }}
                        title={colorLabel(c.id)}
                        className={`w-5 h-5 rounded-full border ${c.swatch} ${
                          note.color === c.id ? 'ring-2 ring-amber-500' : ''
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => onToggleArchive(note)}
                title={note.archived ? t('Desarquivar', 'Unarchive') : t('Arquivar', 'Archive')}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-black/5 dark:hover:bg-white/5"
              >
                {note.archived ? (
                  <ArchiveRestore className="w-3.5 h-3.5" />
                ) : (
                  <Archive className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onTrash(note)}
                title={t('Mover para a lixeira', 'Move to trash')}
                className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-black/5 dark:hover:bg-white/5"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
