import React, { useState } from 'react';
import { MonitorDown, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'header';
  onInstalled?: () => void;
}

export function PWAInstallButton({ variant = 'sidebar', onInstalled }: PWAInstallButtonProps) {
  const { isInstalled, canInstallNatively, isIOS, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  // In compact header, only show when native install prompt or iOS is available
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
          <span>Instalar app</span>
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
              {canInstallNatively ? 'Instalar MyKeep' : 'Usar como app offline'}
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
                  Instalar MyKeep no dispositivo
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Abra o MyKeep em janela própria e acesse suas notas mesmo sem internet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Fechar"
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
                    No Safari, toque no botão{' '}
                    <span className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
                      <Share className="w-3.5 h-3.5 inline" /> Compartilhar
                    </span>{' '}
                    na barra inferior.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    2.
                  </span>
                  <span>
                    Role as opções e toque em{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      Adicionar à Tela de Início
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    3.
                  </span>
                  <span>
                    Confirme em <strong className="text-slate-900 dark:text-slate-100">Adicionar</strong>.
                    O MyKeep aparecerá como um aplicativo no seu iPhone ou iPad.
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
                    Abra o endereço publicado do MyKeep diretamente no Chrome, Edge ou Safari (fora de
                    abas embutidas).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    2.
                  </span>
                  <span>
                    No computador, clique no ícone de instalação na barra de endereços. No Android,
                    toque no menu do navegador e escolha{' '}
                    <strong className="text-slate-900 dark:text-slate-100">Instalar app</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    3.
                  </span>
                  <span>
                    Mesmo sem instalar, suas notas já ficam salvas localmente neste navegador para
                    edição offline com sincronização automática.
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
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
