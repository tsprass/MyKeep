import React from 'react';
import { CheckCircle2, CloudUpload, WifiOff } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface OfflineIndicatorProps {
  isOnline: boolean;
  pendingCount: number;
  isSavingDrive: boolean;
  justReconnected: boolean;
  onRequestSaveDrive: () => void;
}

export function OfflineIndicator({
  isOnline,
  pendingCount,
  isSavingDrive,
  justReconnected,
  onRequestSaveDrive,
}: OfflineIndicatorProps) {
  const { t } = useI18n();

  if (isOnline && pendingCount === 0 && !isSavingDrive && !justReconnected) {
    return null;
  }

  if (!isOnline) {
    return (
      <div
        role="status"
        className="border-b border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-4 sm:px-6 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-center gap-2"
      >
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span>
          {t(
            'Modo offline — suas alterações ficam salvas localmente neste dispositivo',
            'Offline mode — your changes are saved locally on this device'
          )}
          {pendingCount > 0
            ? ` (${pendingCount} ${t('pendente(s) para o Google Drive', 'pending for Google Drive')})`
            : ''}
          .
        </span>
      </div>
    );
  }

  if (isSavingDrive) {
    return (
      <div
        role="status"
        className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161B22] px-4 sm:px-6 py-2 text-xs text-slate-700 dark:text-slate-300 flex items-center justify-center gap-2"
      >
        <CloudUpload className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          {t(
            'Salvando alterações em MyKeep/mykeep-workspace.json no Google Drive...',
            'Saving changes to MyKeep/mykeep-workspace.json in Google Drive...'
          )}
        </span>
      </div>
    );
  }

  if (pendingCount > 0) {
    return (
      <div
        role="status"
        className="border-b border-amber-200/80 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 px-4 sm:px-6 py-2 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-center gap-3"
      >
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <CloudUpload className="w-3.5 h-3.5 shrink-0" />
          {pendingCount === 1
            ? t(
                '1 alteração salva localmente aguardando envio ao Google Drive.',
                '1 local change waiting to be saved to Google Drive.'
              )
            : t(
                `${pendingCount} alterações salvas localmente aguardando envio ao Google Drive.`,
                `${pendingCount} local changes waiting to be saved to Google Drive.`
              )}
        </span>
        <button
          type="button"
          onClick={onRequestSaveDrive}
          className="px-2.5 py-1 rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold hover:opacity-90 whitespace-nowrap"
        >
          {t('Salvar no Google Drive', 'Save to Google Drive')}
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="border-b border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 sm:px-6 py-2 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-center gap-2"
    >
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      <span>
        {t(
          'Conexão restaurada — tudo sincronizado com o Google Drive.',
          'Back online — everything is synced with Google Drive.'
        )}
      </span>
    </div>
  );
}
