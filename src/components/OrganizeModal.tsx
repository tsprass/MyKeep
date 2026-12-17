import React, { useState } from 'react';
import { Check, Loader2, Wand2, X } from 'lucide-react';
import type { Note, OrganizeResponse, TagRule } from '../types';
import { requestAiOrganization } from '../lib/apiClient';
import { useI18n } from '../lib/i18n';

interface OrganizeModalProps {
  open: boolean;
  notes: Note[];
  tagRules: TagRule[];
  onClose: () => void;
  onApply: (plan: OrganizeResponse, selectedIds: Set<string>) => Promise<void>;
}

export function OrganizeModal({
  open,
  notes,
  tagRules,
  onClose,
  onApply,
}: OrganizeModalProps) {
  const { t, colorLabel } = useI18n();
  const [instruction, setInstruction] = useState('');
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<OrganizeResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  if (!open) return null;

  const activeCount = notes.filter((n) => !n.trashed && !n.archived).length;

  const handleAnalyze = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await requestAiOrganization(notes, tagRules, instruction.trim() || undefined);
      setPlan(result);
      setSelectedIds(new Set(result.proposals.map((p) => p.noteId)));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('Erro ao analisar notas.', 'Failed to analyze notes.')
      );
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmApply = async () => {
    if (!plan) return;
    setApplying(true);
    try {
      await onApply(plan, selectedIds);
      setPlan(null);
      setInstruction('');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('Falha ao aplicar alterações.', 'Failed to apply changes.')
      );
    } finally {
      setApplying(false);
    }
  };

  const toggleSelect = (noteId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t('Organização automática por tags', 'Auto-organize by tags')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {activeCount} {t('notas ativas', 'active notes')} · {tagRules.length}{' '}
              {t('regras de tags configuradas', 'tag rules configured')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="org-instruction"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              {t('Instrução adicional (opcional)', 'Additional instruction (optional)')}
            </label>
            <div className="flex gap-2">
              <input
                id="org-instruction"
                type="text"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAnalyze();
                }}
                placeholder={t(
                  'Ex: Fixe notas com prazos, classifique compras em #pessoal...',
                  'e.g. Pin notes with deadlines, tag shopping under #personal...'
                )}
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={loading || activeCount === 0}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Wand2 className="w-4 h-4" />
                )}
                {loading ? t('Analisando...', 'Analyzing...') : t('Analisar notas', 'Analyze notes')}
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {plan && (
            <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="text-sm text-slate-700 dark:text-slate-300">{plan.summary}</p>

              {plan.newTagRules.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    {t('Novas regras de tags sugeridas', 'Suggested new tag rules')}
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {plan.newTagRules.map((r) => (
                      <div key={r.name} className="px-3 py-2 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            #{r.name}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 ml-2">
                            {r.description}
                          </span>
                        </div>
                        <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {t('Cor', 'Color')}: {colorLabel(r.autoColor)}
                          {r.autoPin ? ` · ${t('Auto-fixar', 'Auto-pin')}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {plan.proposals.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  {t(
                    'Nenhuma alteração pendente — todas as notas ativas já seguem suas regras de tags.',
                    'No pending changes — all active notes already match your tag rules.'
                  )}
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {t('Alterações propostas', 'Proposed changes')} ({selectedIds.size}/
                      {plan.proposals.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          selectedIds.size === plan.proposals.length
                            ? new Set()
                            : new Set(plan.proposals.map((p) => p.noteId))
                        )
                      }
                      className="text-amber-700 dark:text-amber-400 hover:underline"
                    >
                      {selectedIds.size === plan.proposals.length
                        ? t('Desmarcar tudo', 'Deselect all')
                        : t('Selecionar tudo', 'Select all')}
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {plan.proposals.map((p) => {
                      const checked = selectedIds.has(p.noteId);
                      return (
                        <label
                          key={p.noteId}
                          className="flex items-start gap-3 p-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.02]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelect(p.noteId)}
                            className="mt-1 w-4 h-4 rounded accent-amber-600"
                          />
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {p.suggestedTitle || p.originalTitle}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                                {colorLabel(p.suggestedColor)}
                                {p.suggestedPinned ? ` · ${t('Fixada', 'Pinned')}` : ''}
                              </span>
                            </div>
                            <div className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                              {p.finalTags.map((tg) => `#${tg}`).join(' · ') ||
                                t('Sem tags', 'No tags')}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{p.reason}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1116]/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg whitespace-nowrap shrink-0"
          >
            {t('Fechar', 'Close')}
          </button>
          {plan && (selectedIds.size > 0 || plan.newTagRules.length > 0) && (
            <button
              type="button"
              onClick={handleConfirmApply}
              disabled={applying}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {applying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              {applying
                ? t('Aplicando...', 'Applying...')
                : t('Aplicar organização', 'Apply organization')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
