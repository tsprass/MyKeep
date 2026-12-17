import { getEditorLabel, type Note } from '../types';

function escapeYaml(value: string): string {
  return value.replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

export function noteToMarkdown(note: Note, lang: 'pt' | 'en' = 'pt'): string {
  const lines: string[] = ['---'];
  lines.push(`title: "${escapeYaml(note.title || (lang === 'en' ? 'Untitled' : 'Sem título'))}"`);
  lines.push(`tags: [${note.tags.map((t) => `"${t}"`).join(', ')}]`);
  lines.push(`color: "${note.color}"`);
  lines.push(`pinned: ${note.pinned ? 'true' : 'false'}`);
  if (note.reminderAt) {
    lines.push(`reminder: "${new Date(note.reminderAt).toISOString()}"`);
  }
  lines.push(`lastEditedBy: "${getEditorLabel(note.lastEditedBy)}"`);
  lines.push(`updatedAt: "${new Date(note.updatedAt).toISOString()}"`);
  lines.push('---', '');

  if (note.title) {
    lines.push(`# ${note.title}`, '');
  }

  if (note.isChecklist && note.checklist.length > 0) {
    for (const item of note.checklist) {
      lines.push(`- [${item.done ? 'x' : ' '}] ${item.text}`);
    }
    lines.push('');
  } else if (note.content) {
    lines.push(note.content, '');
  }

  if (note.tags.length > 0) {
    lines.push(note.tags.map((t) => `#${t}`).join(' '), '');
  }

  return lines.join('\n');
}

export function notesBundleToMarkdown(
  notes: Note[],
  heading: string,
  lang: 'pt' | 'en' = 'pt'
): string {
  const locale = lang === 'en' ? 'en-US' : 'pt-BR';
  const exportedLabel =
    lang === 'en'
      ? `Exported on ${new Intl.DateTimeFormat(locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date())} (${notes.length} ${notes.length === 1 ? 'note' : 'notes'})`
      : `Exportado em ${new Intl.DateTimeFormat(locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date())} (${notes.length} ${notes.length === 1 ? 'nota' : 'notas'})`;

  const header = [`# MyKeep — ${heading}`, '', exportedLabel, '', '---', ''].join('\n');

  const body = notes
    .map((note) => {
      const parts: string[] = [];
      parts.push(`## ${note.title || (lang === 'en' ? 'Untitled note' : 'Nota sem título')}`);
      const meta: string[] = [];
      if (note.tags.length > 0) meta.push(note.tags.map((t) => `#${t}`).join(' '));
      if (note.pinned) meta.push(lang === 'en' ? 'Pinned' : 'Fixada');
      if (note.reminderAt) {
        meta.push(
          `${lang === 'en' ? 'Reminder' : 'Lembrete'}: ${new Intl.DateTimeFormat(locale, {
            dateStyle: 'short',
            timeStyle: 'short',
          }).format(new Date(note.reminderAt))}`
        );
      }
      meta.push(
        `${lang === 'en' ? 'Edited by' : 'Editado por'} ${getEditorLabel(note.lastEditedBy)}`
      );
      parts.push(`*${meta.join(' · ')}*`, '');

      if (note.isChecklist && note.checklist.length > 0) {
        for (const item of note.checklist) {
          parts.push(`- [${item.done ? 'x' : ' '}] ${item.text}`);
        }
      } else if (note.content) {
        parts.push(note.content);
      }
      return parts.join('\n');
    })
    .join('\n\n---\n\n');

  return `${header}${body}\n`;
}

export function downloadMarkdownFile(filename: string, content: string): void {
  const safeName =
    filename
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'nota-mykeep';

  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeName}.md`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatReminderLabel(
  ms: number,
  lang: 'pt' | 'en' = 'pt'
): { text: string; overdue: boolean } {
  const now = Date.now();
  const overdue = ms < now;
  const formatted = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
  return {
    text: overdue ? `${lang === 'en' ? 'Overdue' : 'Atrasado'} · ${formatted}` : formatted,
    overdue,
  };
}

export function toDatetimeLocalValue(ms: number | null | undefined): string {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}
