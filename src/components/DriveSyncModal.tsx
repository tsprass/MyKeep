import React, { useState } from 'react';
import { Check, CloudUpload, Copy, ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import { DRIVE_FOLDER_NAME } from '../lib/googleDrive';
import { useI18n } from '../lib/i18n';
import { WORKSPACE_FILENAME } from '../lib/workspaceStore';

interface DriveSyncModalProps {
  mode: 'confirm-save' | 'setup-guide' | null;
  accountEmail?: string | null;
  notesCount: number;
  tagRulesCount: number;
  willCreateNewFile: boolean;
  isBusy: boolean;
  onConfirmSave: () => Promise<void>;
  onClose: () => void;
}

export const DriveSyncModal: React.FC<DriveSyncModalProps> = ({
  mode,
  accountEmail,
  notesCount,
  tagRulesCount,
  willCreateNewFile,
  isBusy,
  onConfirmSave,
  onClose,
}) => {
  const { t } = useI18n();
  const [copiedOrigin, setCopiedOrigin] = useState(false);

  if (!mode) return null;

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const handleCopyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(currentOrigin);
      setCopiedOrigin(true);
      setTimeout(() => setCopiedOrigin(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (mode === 'setup-guide') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 font-display">
              {t('Ativar conexão direta com o Google Drive', 'Enable direct Google Drive sync')}
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Fechar', 'Close')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4 text-sm text-slate-600 dark:text-slate-300">
            <p className="leading-relaxed">
              {t(
                'Para sincronizar notas direto com seu Google Drive sem Firebase, adicione seu Client ID OAuth do Google Cloud na variável de ambiente GOOGLE_CLIENT_ID (no .env local ou nas variáveis do Cloud Run).',
                'To sync notes directly with your Google Drive without Firebase, set your Google Cloud OAuth Client ID in the GOOGLE_CLIENT_ID environment variable (in local .env or Cloud Run variables).'
              )}
            </p>

            <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-400 list-decimal pl-4">
              <li>
                {t(
                  'No Google Cloud Console, ative a Google Drive API e crie um ID de cliente OAuth do tipo "Aplicativo da Web".',
                  'In Google Cloud Console, enable the Google Drive API and create a "Web application" OAuth Client ID.'
                )}
              </li>
              <li>
                {t(
                  'Em "Origens JavaScript autorizadas", adicione o endereço atual do app:',
                  'Under "Authorized JavaScript origins", add this app URL:'
                )}
                <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] px-2.5 py-1.5">
                  <code className="flex-1 text-[11px] font-mono text-slate-800 dark:text-slate-200 truncate">
                    {currentOrigin}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyOrigin()}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10 shrink-0"
                  >
                    {copiedOrigin ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        {t('Copiado', 'Copied')}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        {t('Copiar', 'Copy')}
                      </>
                    )}
                  </button>
                </div>
              </li>
              <li>
                {t(
                  'Defina GOOGLE_CLIENT_ID="seu-id.apps.googleusercontent.com" no arquivo .env (PC) ou nas variáveis do serviço publicado (celular) e reinicie.',
                  'Set GOOGLE_CLIENT_ID="your-id.apps.googleusercontent.com" in your .env file (PC) or published service environment variables (mobile) and restart.'
                )}
              </li>
            </ol>

            <div className="pt-1 flex items-center justify-between gap-3">
              <a
                href="https://console.cloud.google.com/apis/credentials"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
              >
                {t('Abrir Google Cloud Console', 'Open Google Cloud Console')}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90"
              >
                {t('Entendi', 'Got it')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <CloudUpload className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 font-display">
              {t('Salvar alterações no Google Drive?', 'Save changes to Google Drive?')}
            </h3>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label={t('Fechar', 'Close')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm text-slate-600 dark:text-slate-300">
          <p className="leading-relaxed">
            {willCreateNewFile
              ? t(
                  `Isso vai criar o arquivo ${DRIVE_FOLDER_NAME}/${WORKSPACE_FILENAME} no seu Google Drive com suas notas atuais.`,
                  `This will create ${DRIVE_FOLDER_NAME}/${WORKSPACE_FILENAME} in your Google Drive with your current notes.`
                )
              : t(
                  `Isso vai atualizar o arquivo ${DRIVE_FOLDER_NAME}/${WORKSPACE_FILENAME} no seu Google Drive com suas alterações atuais.`,
                  `This will update ${DRIVE_FOLDER_NAME}/${WORKSPACE_FILENAME} in your Google Drive with your current changes.`
                )}
          </p>

          <div className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0E1116] p-3.5 space-y-1.5 text-xs">
            {accountEmail && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Conta', 'Account')}</span>
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                  {accountEmail}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">{t('Arquivo', 'File')}</span>
              <span className="font-mono text-slate-800 dark:text-slate-200">
                {DRIVE_FOLDER_NAME}/{WORKSPACE_FILENAME}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">{t('Conteúdo', 'Contents')}</span>
              <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                {notesCount} {t('nota(s)', 'note(s)')} · {tagRulesCount}{' '}
                {t('regra(s) de tag', 'tag rule(s)')}
              </span>
            </div>
          </div>

          <p className="flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>
              {t(
                'O MyKeep só acessa o próprio arquivo de notas na pasta MyKeep e mantém sua autorização apenas em memória.',
                'MyKeep only accesses its own notes file inside the MyKeep folder and keeps your session token in memory only.'
              )}
            </span>
          </p>

          <div className="pt-1 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 disabled:opacity-40"
            >
              {t('Cancelar', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onConfirmSave()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 disabled:opacity-60"
            >
              {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {t('Confirmar e salvar no Drive', 'Confirm & save to Drive')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
