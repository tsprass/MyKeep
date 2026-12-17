import React, { useState } from 'react';
import { MonitorDown, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useI18n } from '../lib/i18n';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'header';
  onInstalled?: () => void;
}

export function PWAInstallButton({ variant = 'sidebar', onInstalled }: PWAInstallButtonProps) {
  const { t } = useI18n();
  const { isInstalled, canInstallNatively, isIOS, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (variant === 'header' && !canInstallNatively && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (canInstallNatively) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        onInstalled?.();
      }
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0"
        >
          <MonitorDown className="w-3.5 h-3.5" />
          <span>{t('Instalar app', 'Install app')}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0E1116] hover:bg-slate-100 dark:hover:bg-white/5 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
        >
          <span className="inline-flex items-center gap-2 truncate">
            {isIOS ? (
              <Smartphone className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <MonitorDown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <span className="truncate">
              {canInstallNatively
                ? t('Instalar MyKeep', 'Install MyKeep')
                : t('Usar como app offline', 'Use as desktop/offline app')}
            </span>
          </span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t('Instalar MyKeep no dispositivo', 'Install MyKeep on your device')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {t(
                    'Abra o MyKeep em janela própria e acesse suas notas mesmo sem internet.',
                    'Open MyKeep in its own window and access your notes even offline.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={t('Fechar', 'Close')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    1.
                  </span>
                  <span>
                    {t('No Safari, toque no botão ', 'In Safari, tap the ')}
                    <span className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
                      <Share className="w-3.5 h-3.5 inline" /> {t('Compartilhar', 'Share')}
                    </span>
                    {t(' na barra inferior.', ' button in the bottom bar.')}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    2.
                  </span>
                  <span>
                    {t('Role as opções e toque em ', 'Scroll down and tap ')}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {t('Adicionar à Tela de Início', 'Add to Home Screen')}
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    3.
                  </span>
                  <span>
                    {t('Confirme em ', 'Confirm by tapping ')}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {t('Adicionar', 'Add')}
                    </strong>
                    {t(
                      '. O MyKeep aparecerá como um aplicativo no seu iPhone ou iPad.',
                      '. MyKeep will appear as an app on your iPhone or iPad.'
                    )}
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    1.
                  </span>
                  <span>
                    {t(
                      'Abra o MyKeep em uma guia normal do Chrome, Edge ou Safari.',
                      'Open MyKeep in a regular Chrome, Edge, or Safari tab.'
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    2.
                  </span>
                  <span>
                    {t(
                      'No computador, clique no ícone de instalação na barra de endereços ou em ',
                      'On desktop, click the install icon in the address bar or choose '
                    )}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {t('Adicionar à barra de tarefas / Instalar app', 'Add to taskbar / Install app')}
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    3.
                  </span>
                  <span>
                    {t(
                      'Mesmo sem instalar, suas notas ficam salvas localmente neste navegador para edição offline.',
                      'Even without installing, your notes are cached locally in this browser for offline editing.'
                    )}
                  </span>
                </li>
              </ol>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90"
              >
                {t('Entendi', 'Got it')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
