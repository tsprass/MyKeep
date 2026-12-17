import React from 'react';
import { AlertTriangle, CloudUpload, Loader2, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

export interface DriveConfirmRequest {
  title: string;
  description: string;
  targetFile: string;
  items: string[];
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

interface DriveConfirmModalProps {
  request: DriveConfirmRequest | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DriveConfirmModal({
  request,
  busy,
  onCancel,
  onConfirm,
}: DriveConfirmModalProps) {
  const { t } = useI18n();
  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 shadow-xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            {request.destructive ? (
              <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <CloudUpload className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {request.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {request.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={t('Fechar', 'Close')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1116] p-3 space-y-2">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {t('Arquivo no Google Drive:', 'Google Drive file:')}{' '}
            <span className="font-mono text-slate-800 dark:text-slate-200">
              {request.targetFile}
            </span>
          </p>
          {request.items.length > 0 && (
            <ul className="space-y-1 max-h-40 overflow-y-auto text-xs text-slate-700 dark:text-slate-300">
              {request.items.slice(0, 12).map((item, idx) => (
                <li key={idx} className="truncate">
                  • {item}
                </li>
              ))}
              {request.items.length > 12 && (
                <li className="text-slate-500 dark:text-slate-400">
                  + {request.items.length - 12}{' '}
                  {t('outra(s) alteração(ões)', 'more change(s)')}
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 disabled:opacity-50"
          >
            {t('Cancelar', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg text-white hover:opacity-90 disabled:opacity-50 ${
              request.destructive
                ? 'bg-rose-600 dark:bg-rose-600'
                : 'bg-slate-900 dark:bg-slate-100 dark:text-slate-900'
            }`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
