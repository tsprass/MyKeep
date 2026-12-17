import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  NOTE_COLORS,
  normalizeTagSlug,
  sanitizeKeywords,
  type AgentLog,
  type NoteColor,
  type TagRule,
} from '../types';
import {
  createBridgeToken,
  fetchBridgeTokens,
  revokeBridgeToken,
  runMcpTestCommand,
  type AgentTokenInfo,
} from '../lib/apiClient';
import { useI18n } from '../lib/i18n';

interface AgentsHubProps {
  tagRules: TagRule[];
  agentLogs: AgentLog[];
  notesCount: number;
  onSaveTagRule: (rule: {
    id?: string;
    name: string;
    description: string;
    keywords: string[];
    autoColor: NoteColor;
    autoPin: boolean;
  }) => Promise<void>;
  onDeleteTagRule: (ruleId: string) => Promise<void>;
  onApplyRulesNow: () => Promise<number>;
}

export function AgentsHub({
  tagRules,
  agentLogs,
  notesCount,
  onSaveTagRule,
  onDeleteTagRule,
  onApplyRulesNow,
}: AgentsHubProps) {
  const { locale, t, colorLabel, editorLabel } = useI18n();
  const [tokens, setTokens] = useState<AgentTokenInfo[]>([]);
  const [appUrl, setAppUrl] = useState<string>(window.location.origin);
  const [newTokenLabel, setNewTokenLabel] = useState('');
  const [newTokenAgent, setNewTokenAgent] = useState<'claude' | 'antigravity'>('claude');
  const [justCreatedToken, setJustCreatedToken] = useState<string | null>(null);
  const [creatingToken, setCreatingToken] = useState(false);
  const [configTab, setConfigTab] = useState<'claude' | 'antigravity' | 'rest'>('claude');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Tag rule form
  const [ruleName, setRuleName] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [ruleKeywords, setRuleKeywords] = useState('');
  const [ruleColor, setRuleColor] = useState<NoteColor>('sky');
  const [rulePin, setRulePin] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [applyingRules, setApplyingRules] = useState(false);

  // Live MCP playground
  const [testAgent, setTestAgent] = useState<'claude' | 'antigravity'>('claude');
  const [testAction, setTestAction] = useState<
    'tools/list' | 'list_notes' | 'create_note' | 'organize_notes_by_tags'
  >('organize_notes_by_tags');
  const [testRunning, setTestRunning] = useState(false);
  const [testOutput, setTestOutput] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const data = await fetchBridgeTokens();
        setTokens(data.tokens);
        if (data.appUrl) setAppUrl(data.appUrl.replace(/\/$/, ''));
      } catch {
        // Handled quietly on initial mount
      }
    })();
  }, []);

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  const handleGenerateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingToken(true);
    try {
      const label =
        newTokenLabel.trim() ||
        (newTokenAgent === 'claude' ? 'Claude Desktop / Code' : 'Antigravity IDE');
      const created = await createBridgeToken(label, newTokenAgent);
      setJustCreatedToken(created.token);
      setTokens((prev) => [created.record, ...prev]);
      setNewTokenLabel('');
    } finally {
      setCreatingToken(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    await revokeBridgeToken(tokenId);
    setTokens((prev) => prev.filter((t) => t.id !== tokenId));
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const slug = normalizeTagSlug(ruleName);
    if (!slug) return;
    setSavingRule(true);
    try {
      await onSaveTagRule({
        name: slug,
        description:
          ruleDesc.trim() ||
          t(`Organizar notas relacionadas a #${slug}`, `Organize notes related to #${slug}`),
        keywords: sanitizeKeywords(ruleKeywords),
        autoColor: ruleColor,
        autoPin: rulePin,
      });
      setRuleName('');
      setRuleDesc('');
      setRuleKeywords('');
      setRuleColor('sky');
      setRulePin(false);
    } finally {
      setSavingRule(false);
    }
  };

  const handleRunKeywordRules = async () => {
    setApplyingRules(true);
    try {
      await onApplyRulesNow();
    } finally {
      setApplyingRules(false);
    }
  };

  const handleRunMcpTest = async () => {
    setTestRunning(true);
    setTestOutput(null);
    try {
      let rpc: { jsonrpc: '2.0'; id: number; method: string; params?: Record<string, unknown> };
      if (testAction === 'tools/list') {
        rpc = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
      } else if (testAction === 'list_notes') {
        rpc = {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'list_notes', arguments: {} },
        };
      } else if (testAction === 'create_note') {
        rpc = {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'create_note',
            arguments: {
              title:
                testAgent === 'antigravity'
                  ? t('Checklist criado pelo Antigravity', 'Checklist created by Antigravity')
                  : t('Resumo criado pelo Claude', 'Summary created by Claude'),
              isChecklist: true,
              checklist: [
                {
                  text: t('Revisar notas sem tags', 'Review untagged notes'),
                  done: false,
                },
                {
                  text: t('Confirmar envio ao Google Drive', 'Confirm sync to Google Drive'),
                  done: true,
                },
              ],
              tags: ['trabalho'],
              agent: testAgent,
            },
          },
        };
      } else {
        rpc = {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: {
            name: 'organize_notes_by_tags',
            arguments: {
              instruction: t(
                'Garanta que todas as notas ativas recebam tags coerentes e cores das regras.',
                'Ensure all active notes receive matching tags and rule colors.'
              ),
            },
          },
        };
      }

      const result = await runMcpTestCommand(testAgent, rpc);
      setTestOutput(JSON.stringify(result, null, 2));
    } catch (error) {
      setTestOutput(
        JSON.stringify(
          {
            error:
              error instanceof Error
                ? error.message
                : t('Erro ao executar teste MCP', 'Failed to run MCP test'),
          },
          null,
          2
        )
      );
    } finally {
      setTestRunning(false);
    }
  };

  const displayToken = justCreatedToken || t('SEU_TOKEN_KPR_AQUI', 'YOUR_KPR_TOKEN_HERE');

  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        mykeep: {
          type: 'http',
          url: `${appUrl}/mcp`,
          headers: {
            Authorization: `Bearer ${displayToken}`,
          },
        },
      },
    },
    null,
    2
  );

  const antigravityConfig = JSON.stringify(
    {
      mcpServers: {
        'mykeep-notes': {
          serverUrl: `${appUrl}/mcp`,
          headers: {
            Authorization: `Bearer ${displayToken}`,
          },
        },
      },
    },
    null,
    2
  );

  const restExample = `# Listar notas por tag
curl -H "Authorization: Bearer ${displayToken}" \\
  "${appUrl}/api/v1/notes?tag=trabalho"

# Criar uma nota (aplica regras de cor/fixação da tag automaticamente)
curl -X POST "${appUrl}/api/v1/notes" \\
  -H "Authorization: Bearer ${displayToken}" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"Sprint Review","content":"Fechar tarefas pendentes","tags":["trabalho","urgente"],"agent":"antigravity"}'

# Organizar todas as notas automaticamente por tags
curl -X POST "${appUrl}/api/v1/organize" \\
  -H "Authorization: Bearer ${displayToken}" \\
  -H "Content-Type: application/json" \\
  -d '{"instruction":"Classifique notas sem tags e fixe prioridades"}'`;

  const currentSnippet =
    configTab === 'claude'
      ? claudeConfig
      : configTab === 'antigravity'
      ? antigravityConfig
      : restExample;

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Claude & Antigravity
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {t(
              'Conecte seus agentes via protocolo MCP ou REST API para ler, editar e organizar suas',
              'Connect your agents via MCP or REST API to read, edit, and organize your'
            )}{' '}
            <span className="tabular-nums font-medium text-slate-800 dark:text-slate-200">
              {notesCount}
            </span>{' '}
            {t('notas em tempo real.', 'notes in real time.')}
          </p>
        </div>
        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
          {t('Endpoint MCP:', 'MCP Endpoint:')} {appUrl}/mcp
        </div>
      </div>

      {/* Section 1: Access Tokens & Connection Config */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('Tokens de acesso para agentes', 'Agent access tokens')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t(
                'Cada token autoriza leitura, edição e auto-organização na sua conta.',
                'Each token authorizes reading, editing, and auto-organizing in your workspace.'
              )}
            </p>
          </div>

          <form onSubmit={handleGenerateToken} className="space-y-3">
            <div className="flex gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0E1116]">
              <button
                type="button"
                onClick={() => setNewTokenAgent('claude')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  newTokenAgent === 'claude'
                    ? 'bg-white dark:bg-[#1C2128] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Claude
              </button>
              <button
                type="button"
                onClick={() => setNewTokenAgent('antigravity')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  newTokenAgent === 'antigravity'
                    ? 'bg-white dark:bg-[#1C2128] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Antigravity
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newTokenLabel}
                onChange={(e) => setNewTokenLabel(e.target.value)}
                placeholder={
                  newTokenAgent === 'claude'
                    ? t('Ex: Claude Desktop', 'e.g. Claude Desktop')
                    : t('Ex: Antigravity IDE', 'e.g. Antigravity IDE')
                }
                maxLength={60}
                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
              <button
                type="submit"
                disabled={creatingToken}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {t('Gerar token', 'Generate token')}
              </button>
            </div>
          </form>

          {justCreatedToken && (
            <div className="p-3 rounded-lg border border-amber-300/80 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                  {t(
                    'Copie seu novo token agora (exibido apenas uma vez)',
                    'Copy your new token now (shown only once)'
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => copyText('token', justCreatedToken)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0"
                >
                  {copiedId === 'token' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === 'token' ? t('Copiado', 'Copied') : t('Copiar', 'Copy')}
                </button>
              </div>
              <code className="block text-[11px] font-mono break-all text-slate-800 dark:text-slate-200 bg-white/80 dark:bg-black/30 p-2 rounded">
                {justCreatedToken}
              </code>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t('Tokens ativos', 'Active tokens')} ({tokens.length})
            </h3>
            {tokens.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                {t(
                  'Nenhum token criado ainda. Gere um acima para conectar Claude ou Antigravity.',
                  'No tokens created yet. Generate one above to connect Claude or Antigravity.'
                )}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {tokens.map((tok) => (
                  <li key={tok.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {tok.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        {tok.agentType} · {tok.prefix}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevoke(tok.id)}
                      title={t('Revogar token', 'Revoke token')}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Config Snippet Panel */}
        <div className="lg:col-span-7 bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0E1116]">
              {(
                [
                  { id: 'claude', label: 'Claude (MCP)' },
                  { id: 'antigravity', label: 'Antigravity (MCP)' },
                  { id: 'rest', label: 'REST API' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setConfigTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    configTab === tab.id
                      ? 'bg-white dark:bg-[#1C2128] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => copyText('snippet', currentSnippet)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5 whitespace-nowrap shrink-0"
            >
              {copiedId === 'snippet' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedId === 'snippet'
                ? t('Copiado', 'Copied')
                : t('Copiar configuração', 'Copy config')}
            </button>
          </div>

          <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
            <code>{currentSnippet}</code>
          </pre>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {t('Ferramentas MCP expostas:', 'Exposed MCP tools:')}{' '}
            <span className="font-mono text-slate-700 dark:text-slate-300">
              list_notes · get_note · create_note · update_note · delete_note · list_tags ·
              upsert_tag_rule · organize_notes_by_tags
            </span>
          </p>
        </div>
      </section>

      {/* Section 2: Live MCP Tester */}
      <section className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('Testar comando MCP ao vivo', 'Test live MCP command')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t(
                'Execute chamadas JSON-RPC reais como Claude ou Antigravity e veja as notas atualizarem no workspace imediatamente.',
                'Run real JSON-RPC calls as Claude or Antigravity and see your notes update immediately.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={testAgent}
              onChange={(e) => setTestAgent(e.target.value as 'claude' | 'antigravity')}
              aria-label={t('Selecionar agente', 'Select agent')}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-800 dark:text-slate-200"
            >
              <option value="claude">{t('Como Claude', 'As Claude')}</option>
              <option value="antigravity">{t('Como Antigravity', 'As Antigravity')}</option>
            </select>

            <select
              value={testAction}
              onChange={(e) =>
                setTestAction(
                  e.target.value as
                    | 'tools/list'
                    | 'list_notes'
                    | 'create_note'
                    | 'organize_notes_by_tags'
                )
              }
              aria-label={t('Selecionar ferramenta MCP', 'Select MCP tool')}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-800 dark:text-slate-200"
            >
              <option value="organize_notes_by_tags">organize_notes_by_tags</option>
              <option value="create_note">
                create_note ({t('criar checklist', 'create checklist')})
              </option>
              <option value="list_notes">list_notes</option>
              <option value="tools/list">
                tools/list ({t('inspecionar schema', 'inspect schema')})
              </option>
            </select>

            <button
              type="button"
              onClick={handleRunMcpTest}
              disabled={testRunning}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {testRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {t('Executar MCP', 'Run MCP')}
            </button>
          </div>
        </div>

        {testOutput && (
          <pre className="p-4 rounded-lg bg-slate-950 text-emerald-300 text-xs font-mono max-h-64 overflow-auto leading-relaxed">
            <code>{testOutput}</code>
          </pre>
        )}
      </section>

      {/* Section 3: Tag Auto-Organization Rules */}
      <section className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('Regras de organização automática por tags', 'Automatic tag organization rules')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t(
                'Defina palavras-chave, cor e fixação. Aplicadas automaticamente ao criar notas, pelo Claude, pelo Antigravity e pelo Auto-organizador.',
                'Set keywords, color, and pinning. Automatically applied when creating notes or via Claude, Antigravity, and Auto-organizer.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunKeywordRules}
            disabled={applyingRules || tagRules.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {applyingRules ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            {t('Aplicar regras agora', 'Apply rules now')}
          </button>
        </div>

        <form onSubmit={handleCreateRule} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-2 space-y-1">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Tag</label>
            <input
              type="text"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder={t('ex: financas', 'e.g. finance')}
              maxLength={40}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              {t('Palavras-chave (separadas por vírgula)', 'Keywords (comma-separated)')}
            </label>
            <input
              type="text"
              value={ruleKeywords}
              onChange={(e) => setRuleKeywords(e.target.value)}
              placeholder={t('fatura, boleto, pix, conta', 'invoice, bill, budget, tax')}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              {t('Critério para IA / agentes', 'Criteria for AI / agents')}
            </label>
            <input
              type="text"
              value={ruleDesc}
              onChange={(e) => setRuleDesc(e.target.value)}
              placeholder={t(
                'Contas, faturas e orçamento mensal',
                'Bills, invoices, and monthly budget'
              )}
              maxLength={240}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              {t('Cor automática', 'Auto color')}
            </label>
            <select
              value={ruleColor}
              onChange={(e) => setRuleColor(e.target.value as NoteColor)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-900 dark:text-slate-100"
            >
              {NOTE_COLORS.map((c) => (
                <option key={c.id} value={c.id}>
                  {colorLabel(c.id)}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={rulePin}
                onChange={(e) => setRulePin(e.target.checked)}
                className="w-4 h-4 rounded accent-amber-600"
              />
              {t('Fixar', 'Pin')}
            </label>
            <button
              type="submit"
              disabled={savingRule || !ruleName.trim()}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('Salvar', 'Save')}
            </button>
          </div>
        </form>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1116] text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 font-medium">Tag</th>
                <th className="py-2.5 px-3 font-medium">{t('Palavras-chave', 'Keywords')}</th>
                <th className="py-2.5 px-3 font-medium">{t('Critério', 'Criteria')}</th>
                <th className="py-2.5 px-3 font-medium">{t('Cor', 'Color')}</th>
                <th className="py-2.5 px-3 font-medium">{t('Fixar', 'Pin')}</th>
                <th className="py-2.5 px-3 font-medium text-right">{t('Ação', 'Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {tagRules.map((rule) => {
                const colorMeta = NOTE_COLORS.find((c) => c.id === rule.autoColor);
                return (
                  <tr key={rule.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      #{rule.name}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      {rule.keywords && rule.keywords.length > 0
                        ? rule.keywords.join(', ')
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                      {rule.description}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <span
                          className={`w-3 h-3 rounded-full border inline-block ${
                            colorMeta?.swatch || ''
                          }`}
                        />
                        {colorLabel(rule.autoColor)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                      {rule.autoPin ? t('Sim', 'Yes') : t('Não', 'No')}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteTagRule(rule.id)}
                        title={t('Remover regra', 'Remove rule')}
                        className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {tagRules.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    {t(
                      'Nenhuma regra de tag configurada ainda.',
                      'No tag rules configured yet.'
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4: Agent Activity Log */}
      <section className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t('Histórico recente de ações dos agentes', 'Recent agent activity')}
        </h2>
        {agentLogs.length === 0 ? (
          <p className="text-xs text-slate-400 dark:text-slate-500">
            {t(
              'Quando Claude, Antigravity ou o Auto-organizador modificarem notas, cada ação aparecerá aqui.',
              'Whenever Claude, Antigravity, or the Auto-organizer modifies notes, each action will appear here.'
            )}
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {agentLogs.slice(0, 12).map((log) => (
              <div
                key={log.id}
                className="py-2.5 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {editorLabel(log.agent)}
                  </span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-slate-600 dark:text-slate-400">{log.summary}</span>
                </div>
                <div className="text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                  {log.affectedCount}{' '}
                  {log.affectedCount === 1 ? 'item' : t('itens', 'items')} ·{' '}
                  {new Intl.DateTimeFormat(locale, {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(log.createdAt))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
