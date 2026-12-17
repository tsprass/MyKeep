import React from 'react';
import { CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface OfflineIndicatorProps {
  isOnline: boolean;
  isSyncing: boolean;
  hasPendingLocal: boolean;
  justReconnected: boolean;
}

export function OfflineIndicator({
  isOnline,
  isSyncing,
  hasPendingLocal,
  justReconnected,
}: OfflineIndicatorProps) {
  const { t } = useI18n();

  if (isOnline && !hasPendingLocal && !isSyncing && !justReconnected) {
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
            'Modo offline — suas alterações ficam salvas neste dispositivo e serão sincronizadas ao reconectar.',
            'Offline mode — your changes are saved on this device and will sync when back online.'
          )}
        </span>
      </div>
    );
  }

  if (isSyncing) {
    return (
      <div
        role="status"
        className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161B22] px-4 sm:px-6 py-2 text-xs text-slate-700 dark:text-slate-300 flex items-center justify-center gap-2"
      >
        <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin text-amber-600 dark:text-amber-400" />
        <span>{t('Salvando alterações...', 'Saving changes...')}</span>
      </div>
    );
  }

  if (justReconnected) {
    return (
      <div
        role="status"
        className="border-b border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 sm:px-6 py-2 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-center gap-2"
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>
          {t(
            'Conexão restaurada — tudo salvo automaticamente.',
            'Back online — everything is saved automatically.'
          )}
        </span>
      </div>
    );
  }

  return null;
}
