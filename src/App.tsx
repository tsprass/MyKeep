import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  Filter,
  HardDrive,
  Hash,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  StickyNote,
  Sun,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { AgentsHub } from './components/AgentsHub';
import { DriveSyncModal } from './components/DriveSyncModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NoteCard } from './components/NoteCard';
import { NoteComposer } from './components/NoteComposer';
import { NoteModal } from './components/NoteModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OrganizeModal } from './components/OrganizeModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  ackBridgeMutations,
  fetchRuntimeConfig,
  fetchWorkspaceFromServer,
  saveWorkspaceToServer,
  subscribeBridgeStream,
} from './lib/apiClient';
import {
  clearDriveSession,
  connectGoogleDrive,
  DriveAuthExpiredError,
  getRememberedDriveEmail,
  mergeWorkspaces,
  preloadGoogleIdentity,
  pullWorkspaceFromDrive,
  saveWorkspaceToDrive,
  type DriveAccountInfo,
} from './lib/googleDrive';
import { LanguageProvider, useI18n } from './lib/i18n';
import { downloadMarkdownFile, notesBundleToMarkdown } from './lib/markdownExport';
import {
  applyNotePatch,
  buildAgentLog,
  buildNewNote,
  downloadWorkspaceJson,
  loadLocalCache,
  normalizeWorkspaceData,
  saveLocalCache,
  upsertTagRuleInList,
  WORKSPACE_FILENAME,
  type WorkspaceData,
} from './lib/workspaceStore';
import {
  applyRulesToNoteData,
  NOTE_COLORS,
  normalizeTagSlug,
  type AgentLog,
  type BridgeMutationEvent,
  type ChecklistItem,
  type EditorSource,
  type Note,
  type NoteColor,
  type OrganizeResponse,
  type SidebarView,
  type TagRule,
} from './types';

function MyKeepWorkspace() {
  const { lang, locale, setLang, t, colorLabel } = useI18n();

  const initialCache = useMemo(() => loadLocalCache(), []);

  const [notes, setNotes] = useState<Note[]>(() => initialCache?.data.notes ?? []);
  const [tagRules, setTagRules] = useState<TagRule[]>(() => initialCache?.data.tagRules ?? []);
  const [agentLogs, setAgentLogs] = useState<AgentLog[]>(() => initialCache?.data.agentLogs ?? []);
  const [dataLoading, setDataLoading] = useState(!initialCache);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [storagePath, setStoragePath] = useState<string>('');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(
    () => initialCache?.lastSyncedAt ?? null
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [hasPendingLocal, setHasPendingLocal] = useState<boolean>(
    () => initialCache?.hasUnsavedLocalChanges ?? false
  );

  const [activeView, setActiveView] = useState<SidebarView>('notes');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filterColor, setFilterColor] = useState<NoteColor | 'all'>('all');
  const [filterType, setFilterType] = useState<'all' | 'text' | 'checklist' | 'reminder'>('all');
  const [filterAuthor, setFilterAuthor] = useState<EditorSource | 'all'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title'>('newest');
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return (
        localStorage.getItem('mykeep_theme') === 'dark' ||
        localStorage.getItem('kipra_theme') === 'dark'
      );
    } catch {
      return false;
    }
  });

  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [quickTagInput, setQuickTagInput] = useState('');
  const [addingQuickTag, setAddingQuickTag] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Direct Google Drive sync state (pure GIS, zero Firebase)
  const [hasLocalBackend, setHasLocalBackend] = useState<boolean>(true);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [googleDriveScope, setGoogleDriveScope] = useState<string | null>(null);
  const [driveAccount, setDriveAccount] = useState<DriveAccountInfo | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveHasRemoteFile, setDriveHasRemoteFile] = useState(false);
  const [driveLastSyncedAt, setDriveLastSyncedAt] = useState<number | null>(null);
  const [driveHasUnsyncedChanges, setDriveHasUnsyncedChanges] = useState(false);
  const [driveModalMode, setDriveModalMode] = useState<'confirm-save' | 'setup-guide' | null>(null);
  const driveUnsyncedRef = useRef(false);
  driveUnsyncedRef.current = driveHasUnsyncedChanges;
  const driveBaseSnapshotRef = useRef<WorkspaceData | null>(null);

  const { isOnline, justReconnected } = useOnlineStatus();
  const processedMutationsRef = useRef<Set<string>>(new Set());
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stateRef = useRef({
    notes,
    tagRules,
    agentLogs,
    lastSyncedAt,
    hasPendingLocal,
  });
  stateRef.current = {
    notes,
    tagRules,
    agentLogs,
    lastSyncedAt,
    hasPendingLocal,
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3600);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('mykeep_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors
    }
  }, [darkMode]);

  const persistLocalSnapshot = useCallback(
    (next: {
      notes: Note[];
      tagRules: TagRule[];
      agentLogs: AgentLog[];
      lastSyncedAt: number | null;
      hasUnsavedLocalChanges: boolean;
    }) => {
      saveLocalCache({
        data: {
          version: 1,
          updatedAt: Date.now(),
          notes: next.notes,
          tagRules: next.tagRules,
          agentLogs: next.agentLogs,
        },
        lastSyncedAt: next.lastSyncedAt,
        hasUnsavedLocalChanges: next.hasUnsavedLocalChanges,
      });
    },
    []
  );

  const flushToServer = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const curr = stateRef.current;
    setIsSyncing(true);
    setSyncError(null);
    try {
      const res = await saveWorkspaceToServer(curr.notes, curr.tagRules, curr.agentLogs);
      stateRef.current.lastSyncedAt = res.savedAt;
      stateRef.current.hasPendingLocal = false;
      setLastSyncedAt(res.savedAt);
      setHasPendingLocal(false);
      persistLocalSnapshot({
        notes: stateRef.current.notes,
        tagRules: stateRef.current.tagRules,
        agentLogs: stateRef.current.agentLogs,
        lastSyncedAt: res.savedAt,
        hasUnsavedLocalChanges: false,
      });
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : t('Falha ao salvar alterações no servidor.', 'Failed to save changes to server.')
      );
    } finally {
      setIsSyncing(false);
    }
  }, [persistLocalSnapshot, t]);

  const scheduleServerSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void flushToServer();
    }, 250);
  }, [flushToServer]);

  const applyLocalMutation = useCallback(
    (
      updater: (curr: {
        notes: Note[];
        tagRules: TagRule[];
        agentLogs: AgentLog[];
      }) => {
        notes?: Note[];
        tagRules?: TagRule[];
        agentLogs?: AgentLog[];
      },
      opts?: { skipServerSave?: boolean }
    ) => {
      const curr = stateRef.current;
      const next = updater({
        notes: curr.notes,
        tagRules: curr.tagRules,
        agentLogs: curr.agentLogs,
      });
      const finalNotes = next.notes ?? curr.notes;
      const finalRules = next.tagRules ?? curr.tagRules;
      const finalLogs = next.agentLogs ?? curr.agentLogs;
      const pending = opts?.skipServerSave ? curr.hasPendingLocal : true;

      // Update ref synchronously so rapid/batch MCP mutations never overwrite each other
      stateRef.current = {
        ...curr,
        notes: finalNotes,
        tagRules: finalRules,
        agentLogs: finalLogs,
        hasPendingLocal: pending,
      };

      setNotes(finalNotes);
      setTagRules(finalRules);
      setAgentLogs(finalLogs);
      setHasPendingLocal(pending);

      persistLocalSnapshot({
        notes: finalNotes,
        tagRules: finalRules,
        agentLogs: finalLogs,
        lastSyncedAt: curr.lastSyncedAt,
        hasUnsavedLocalChanges: pending,
      });

      if (!opts?.skipServerSave) {
        scheduleServerSave();
      }
      setDriveHasUnsyncedChanges(true);
    },
    [persistLocalSnapshot, scheduleServerSave]
  );

  // Load workspace directly from server (mykeep-workspace.json)
  const loadFromServer = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setDataLoading(false);
        return;
      }
      if (!opts?.silent) setDataLoading(true);
      setSyncError(null);
      try {
        const res = await fetchWorkspaceFromServer();
        if (!res.backendAvailable) {
          setHasLocalBackend(false);
          stateRef.current.hasPendingLocal = false;
          setHasPendingLocal(false);
          setDataLoading(false);
          return;
        }
        setHasLocalBackend(true);
        setStoragePath(res.storagePath);

        const curr = stateRef.current;
        // If browser has offline local edits not yet saved, push them up instead of overwriting
        if (curr.hasPendingLocal && curr.notes.length > 0 && res.data.notes.length === 0) {
          await flushToServer();
          setDataLoading(false);
          return;
        }

        const syncedAt = res.data.updatedAt || Date.now();
        stateRef.current = {
          notes: res.data.notes,
          tagRules: res.data.tagRules,
          agentLogs: res.data.agentLogs,
          lastSyncedAt: syncedAt,
          hasPendingLocal: false,
        };
        setNotes(res.data.notes);
        setTagRules(res.data.tagRules);
        setAgentLogs(res.data.agentLogs);
        setLastSyncedAt(syncedAt);
        setHasPendingLocal(false);
        persistLocalSnapshot({
          notes: res.data.notes,
          tagRules: res.data.tagRules,
          agentLogs: res.data.agentLogs,
          lastSyncedAt: syncedAt,
          hasUnsavedLocalChanges: false,
        });
      } catch (err) {
        setSyncError(
          err instanceof Error
            ? err.message
            : t('Não foi possível carregar suas notas.', 'Could not load your notes.')
        );
      } finally {
        setDataLoading(false);
      }
    },
    [flushToServer, persistLocalSnapshot, t]
  );

  useEffect(() => {
    void loadFromServer();
  }, [loadFromServer]);

  // Load runtime public config for direct Google Drive sync (zero Firebase)
  useEffect(() => {
    let active = true;
    void fetchRuntimeConfig().then((cfg) => {
      if (!active) return;
      setGoogleClientId(cfg.googleClientId);
      setGoogleDriveScope(cfg.googleDriveScope);
      if (cfg.googleClientId) {
        preloadGoogleIdentity();
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const applyPulledDriveWorkspace = useCallback(
    (
      remote: ReturnType<typeof normalizeWorkspaceData>,
      opts?: { preferRemoteExact?: boolean }
    ) => {
      const curr = stateRef.current;
      // When this device has no unsaved edits since last sync, trust Google Drive verbatim
      // (picks up edits, deletions, and avoids clock-skew conflicts across devices).
      // Otherwise run a 3-way merge against the last synced Drive baseline.
      const finalData =
        opts?.preferRemoteExact && !driveUnsyncedRef.current
          ? remote
          : mergeWorkspaces(
              {
                version: 1,
                updatedAt: curr.lastSyncedAt ?? 0,
                notes: curr.notes,
                tagRules: curr.tagRules,
                agentLogs: curr.agentLogs,
              },
              remote,
              driveBaseSnapshotRef.current
            );
      driveBaseSnapshotRef.current = remote;
      const now = Date.now();
      stateRef.current = {
        notes: finalData.notes,
        tagRules: finalData.tagRules,
        agentLogs: finalData.agentLogs,
        lastSyncedAt: now,
        hasPendingLocal: hasLocalBackend,
      };
      setNotes(finalData.notes);
      setTagRules(finalData.tagRules);
      setAgentLogs(finalData.agentLogs);
      setLastSyncedAt(now);
      setHasPendingLocal(hasLocalBackend);
      persistLocalSnapshot({
        notes: finalData.notes,
        tagRules: finalData.tagRules,
        agentLogs: finalData.agentLogs,
        lastSyncedAt: now,
        hasUnsavedLocalChanges: false,
      });
      if (hasLocalBackend) {
        scheduleServerSave();
      }
      return finalData.notes.length;
    },
    [hasLocalBackend, persistLocalSnapshot, scheduleServerSave]
  );

  const handleConnectDrive = useCallback(async () => {
    if (!googleClientId) {
      setDriveModalMode('setup-guide');
      return;
    }
    if (!isOnline) {
      showToast(
        t(
          'Conecte-se à internet para sincronizar com o Google Drive.',
          'Go online to sync with Google Drive.'
        )
      );
      return;
    }
    setDriveBusy(true);
    setSyncError(null);
    try {
      const account = await connectGoogleDrive(googleClientId, googleDriveScope);
      setDriveAccount(account);

      // Safe read-only pull from Google Drive upon connecting
      const pulled = await pullWorkspaceFromDrive();
      if (pulled.found) {
        setDriveHasRemoteFile(true);
        const totalNotes = applyPulledDriveWorkspace(pulled.data, { preferRemoteExact: true });
        setDriveLastSyncedAt(Date.now());
        setDriveHasUnsyncedChanges(false);
        showToast(
          t(
            `Google Drive conectado · ${totalNotes} nota(s) carregada(s).`,
            `Google Drive connected · ${totalNotes} note(s) loaded.`
          )
        );
      } else {
        setDriveHasRemoteFile(false);
        setDriveHasUnsyncedChanges(stateRef.current.notes.length > 0);
        showToast(
          t(
            'Google Drive conectado. Clique em "Salvar" para enviar suas notas.',
            'Google Drive connected. Click "Save" to upload your notes.'
          )
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : t('Não foi possível conectar ao Google Drive.', 'Could not connect to Google Drive.')
      );
    } finally {
      setDriveBusy(false);
    }
  }, [applyPulledDriveWorkspace, googleClientId, googleDriveScope, isOnline, showToast, t]);

  const handlePullFromDrive = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!driveAccount) return;
      if (!opts?.silent) setDriveBusy(true);
      try {
        const pulled = await pullWorkspaceFromDrive();
        if (!pulled.found) {
          setDriveHasRemoteFile(false);
          if (!opts?.silent) {
            showToast(
              t(
                'Nenhum arquivo mykeep-workspace.json encontrado no Drive ainda.',
                'No mykeep-workspace.json file found in Google Drive yet.'
              )
            );
          }
          return;
        }
        setDriveHasRemoteFile(true);
        const hadUnsyncedLocal = driveUnsyncedRef.current;
        const totalNotes = applyPulledDriveWorkspace(pulled.data, { preferRemoteExact: true });
        setDriveLastSyncedAt(Date.now());
        if (!hadUnsyncedLocal) {
          setDriveHasUnsyncedChanges(false);
        }
        if (!opts?.silent) {
          showToast(
            t(
              `Notas atualizadas do Google Drive (${totalNotes}).`,
              `Notes refreshed from Google Drive (${totalNotes}).`
            )
          );
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearDriveSession();
          setDriveAccount(null);
        }
        if (!opts?.silent) {
          showToast(
            err instanceof Error
              ? err.message
              : t(
                  'Falha ao puxar notas do Google Drive.',
                  'Failed to pull notes from Google Drive.'
                )
          );
        }
      } finally {
        if (!opts?.silent) setDriveBusy(false);
      }
    },
    [applyPulledDriveWorkspace, driveAccount, showToast, t]
  );

  const handleConfirmSaveToDrive = useCallback(async () => {
    if (!driveAccount) return;
    setDriveBusy(true);
    try {
      const curr = stateRef.current;
      let payloadToSave = {
        version: 1 as const,
        updatedAt: Date.now(),
        notes: curr.notes,
        tagRules: curr.tagRules,
        agentLogs: curr.agentLogs,
      };

      // Pull & 3-way merge latest Drive changes right before saving so edits/deletions
      // on this device always win without overwriting PC/Claude/phone changes
      const latestRemote = await pullWorkspaceFromDrive();
      if (latestRemote.found) {
        payloadToSave = mergeWorkspaces(
          payloadToSave,
          latestRemote.data,
          driveBaseSnapshotRef.current
        );
        stateRef.current = {
          notes: payloadToSave.notes,
          tagRules: payloadToSave.tagRules,
          agentLogs: payloadToSave.agentLogs,
          lastSyncedAt: payloadToSave.updatedAt,
          hasPendingLocal: false,
        };
        setNotes(payloadToSave.notes);
        setTagRules(payloadToSave.tagRules);
        setAgentLogs(payloadToSave.agentLogs);
        persistLocalSnapshot({
          notes: payloadToSave.notes,
          tagRules: payloadToSave.tagRules,
          agentLogs: payloadToSave.agentLogs,
          lastSyncedAt: payloadToSave.updatedAt,
          hasUnsavedLocalChanges: false,
        });
      }

      const result = await saveWorkspaceToDrive(payloadToSave);
      driveBaseSnapshotRef.current = payloadToSave;
      setDriveHasRemoteFile(true);
      setDriveLastSyncedAt(result.savedAt);
      setDriveHasUnsyncedChanges(false);
      setDriveModalMode(null);
      showToast(
        result.created
          ? t(
              'Arquivo MyKeep/mykeep-workspace.json criado no Google Drive.',
              'Created MyKeep/mykeep-workspace.json in Google Drive.'
            )
          : t('Notas mescladas e salvas no Google Drive.', 'Notes merged and saved to Google Drive.')
      );
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveSession();
        driveBaseSnapshotRef.current = null;
        setDriveAccount(null);
        setDriveModalMode(null);
      }
      showToast(
        err instanceof Error
          ? err.message
          : t('Falha ao salvar no Google Drive.', 'Failed to save to Google Drive.')
      );
    } finally {
      setDriveBusy(false);
    }
  }, [driveAccount, persistLocalSnapshot, showToast, t]);

  const handleDisconnectDrive = useCallback(() => {
    clearDriveSession({ forgetHint: true });
    driveBaseSnapshotRef.current = null;
    setDriveAccount(null);
    setDriveHasUnsyncedChanges(false);
    showToast(t('Desconectado do Google Drive.', 'Disconnected from Google Drive.'));
  }, [showToast, t]);

  // Auto-flush unsaved offline edits when connection returns
  useEffect(() => {
    if (isOnline && stateRef.current.hasPendingLocal) {
      void flushToServer();
    }
  }, [isOnline, flushToServer]);

  // Reload on tab focus so external edits (PC, phone, Claude, or Drive) appear immediately
  useEffect(() => {
    const handleFocus = () => {
      if (document.visibilityState !== 'visible' || !isOnline) return;
      if (hasLocalBackend && !stateRef.current.hasPendingLocal) {
        void loadFromServer({ silent: true });
      } else if (driveAccount && !driveUnsyncedRef.current) {
        void handlePullFromDrive({ silent: true });
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [driveAccount, handlePullFromDrive, hasLocalBackend, isOnline, loadFromServer]);

  // Process live Claude / Antigravity MCP mutations directly (already persisted on server!)
  const commitBridgeMutation = useCallback(
    async (event: BridgeMutationEvent) => {
      if (processedMutationsRef.current.has(event.mutationId)) return;
      processedMutationsRef.current.add(event.mutationId);

      try {
        if (event.type === 'create_note' && event.payload.note) {
          const n = event.payload.note as Note;
          const created = buildNewNote({
            id: n.id,
            title: n.title,
            content: n.content,
            isChecklist: n.isChecklist,
            checklist: n.checklist,
            tags: n.tags,
            color: n.color,
            pinned: n.pinned,
            reminderAt: n.reminderAt ?? null,
            lastEditedBy: event.agent,
          });
          const log = buildAgentLog({
            agent: event.agent,
            action: 'create_note',
            summary: event.summary,
            affectedCount: 1,
          });
          applyLocalMutation(
            (curr) => ({
              notes: [created, ...curr.notes.filter((x) => x.id !== created.id)],
              agentLogs: [log, ...curr.agentLogs].slice(0, 100),
            }),
            { skipServerSave: true }
          );
        } else if (event.type === 'update_note' && event.payload.note) {
          const n = event.payload.note as Note;
          const log = buildAgentLog({
            agent: event.agent,
            action: 'update_note',
            summary: event.summary,
            affectedCount: 1,
          });
          applyLocalMutation(
            (curr) => ({
              notes: curr.notes
                .map((existing) =>
                  existing.id === n.id
                    ? applyNotePatch(existing, {
                        title: n.title,
                        content: n.content,
                        isChecklist: n.isChecklist,
                        checklist: n.checklist,
                        tags: n.tags,
                        color: n.color,
                        pinned: n.pinned,
                        archived: n.archived,
                        trashed: n.trashed,
                        reminderAt: n.reminderAt ?? null,
                        lastEditedBy: event.agent,
                      })
                    : existing
                )
                .sort((a, b) => b.updatedAt - a.updatedAt),
              agentLogs: [log, ...curr.agentLogs].slice(0, 100),
            }),
            { skipServerSave: true }
          );
        } else if (event.type === 'delete_note' && typeof event.payload.noteId === 'string') {
          const targetId = event.payload.noteId;
          const permanent = Boolean(event.payload.permanent);
          const log = buildAgentLog({
            agent: event.agent,
            action: 'delete_note',
            summary: event.summary,
            affectedCount: 1,
          });
          applyLocalMutation(
            (curr) => ({
              notes: permanent
                ? curr.notes.filter((x) => x.id !== targetId)
                : curr.notes.map((x) =>
                    x.id === targetId
                      ? applyNotePatch(x, { trashed: true, pinned: false, lastEditedBy: event.agent })
                      : x
                  ),
              agentLogs: [log, ...curr.agentLogs].slice(0, 100),
            }),
            { skipServerSave: true }
          );
        } else if (event.type === 'upsert_tag_rule' && event.payload.tagRule) {
          const r = event.payload.tagRule as TagRule;
          const log = buildAgentLog({
            agent: event.agent,
            action: 'upsert_tag_rule',
            summary: event.summary,
            affectedCount: 1,
          });
          applyLocalMutation(
            (curr) => ({
              tagRules: upsertTagRuleInList(curr.tagRules, {
                name: r.name,
                description: r.description,
                keywords: r.keywords || [],
                autoColor: r.autoColor,
                autoPin: r.autoPin,
              }).rules,
              agentLogs: [log, ...curr.agentLogs].slice(0, 100),
            }),
            { skipServerSave: true }
          );
        } else if (event.type === 'batch_organize') {
          const updatedNotes = (event.payload.notes as Note[]) || [];
          const newRules = (event.payload.tagRules as TagRule[]) || [];
          const updatedMap = new Map(updatedNotes.map((n) => [n.id, n]));
          const log = buildAgentLog({
            agent: event.agent,
            action: 'organize_notes_by_tags',
            summary: event.summary,
            affectedCount: updatedNotes.length + newRules.length,
          });
          applyLocalMutation(
            (curr) => {
              let nextRules = curr.tagRules;
              for (const r of newRules) {
                nextRules = upsertTagRuleInList(nextRules, {
                  name: r.name,
                  description: r.description,
                  keywords: r.keywords || [],
                  autoColor: r.autoColor,
                  autoPin: r.autoPin,
                }).rules;
              }
              const nextNotes = curr.notes.map((existing) => {
                const patched = updatedMap.get(existing.id);
                if (!patched) return existing;
                return applyNotePatch(existing, {
                  title: patched.title,
                  tags: patched.tags,
                  color: patched.color,
                  pinned: patched.pinned,
                  lastEditedBy: event.agent,
                });
              });
              return {
                notes: nextNotes,
                tagRules: nextRules,
                agentLogs: [log, ...curr.agentLogs].slice(0, 100),
              };
            },
            { skipServerSave: true }
          );
        }

        const now = Date.now();
        stateRef.current.lastSyncedAt = now;
        setLastSyncedAt(now);
        await ackBridgeMutations([event.mutationId]);
        showToast(event.summary);
      } catch (err) {
        console.error('Failed to process bridge mutation:', err);
      }
    },
    [applyLocalMutation, showToast]
  );

  // Subscribe to Claude & Antigravity live stream immediately on load
  useEffect(() => {
    const unsubStream = subscribeBridgeStream((mutation) => {
      void commitBridgeMutation(mutation);
    });
    return () => {
      unsubStream();
    };
  }, [commitBridgeMutation]);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const rule of tagRules) {
      map.set(rule.name, 0);
    }
    for (const note of notes) {
      if (note.trashed) continue;
      for (const tg of note.tags) {
        map.set(tg, (map.get(tg) || 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [notes, tagRules]);

  const activeFilterCount =
    (filterColor !== 'all' ? 1 : 0) +
    (filterType !== 'all' ? 1 : 0) +
    (filterAuthor !== 'all' ? 1 : 0) +
    (sortBy !== 'newest' ? 1 : 0);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = notes.filter((note) => {
      if (activeView === 'trash') {
        if (!note.trashed) return false;
      } else if (activeView === 'archive') {
        if (note.trashed || !note.archived) return false;
      } else if (activeView === 'reminders') {
        if (note.trashed || !note.reminderAt) return false;
      } else if (activeView === 'tag' && selectedTag) {
        if (note.trashed || !note.tags.includes(selectedTag)) return false;
      } else {
        if (note.trashed || note.archived) return false;
      }

      if (filterColor !== 'all' && note.color !== filterColor) return false;
      if (filterType === 'text' && note.isChecklist) return false;
      if (filterType === 'checklist' && !note.isChecklist) return false;
      if (filterType === 'reminder' && !note.reminderAt) return false;
      if (filterAuthor !== 'all' && note.lastEditedBy !== filterAuthor) return false;

      if (q) {
        const cleanQ = q.replace(/^#/, '');
        const matchTitle = note.title.toLowerCase().includes(q);
        const matchContent = note.content.toLowerCase().includes(q);
        const matchTag = note.tags.some((tg) => tg.includes(cleanQ));
        const matchCheck = note.checklist.some((c) => c.text.toLowerCase().includes(q));
        if (!matchTitle && !matchContent && !matchTag && !matchCheck) return false;
      }
      return true;
    });

    if (activeView === 'reminders') {
      return [...list].sort(
        (a, b) =>
          (a.reminderAt ?? Number.MAX_SAFE_INTEGER) - (b.reminderAt ?? Number.MAX_SAFE_INTEGER)
      );
    }

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return a.updatedAt - b.updatedAt;
      if (sortBy === 'title') return (a.title || 'zzz').localeCompare(b.title || 'zzz');
      return b.updatedAt - a.updatedAt;
    });
  }, [notes, activeView, selectedTag, searchQuery, filterColor, filterType, filterAuthor, sortBy]);

  const pinnedNotes = useMemo(
    () => (activeView === 'notes' ? filteredNotes.filter((n) => n.pinned) : []),
    [filteredNotes, activeView]
  );
  const otherNotes = useMemo(
    () => (activeView === 'notes' ? filteredNotes.filter((n) => !n.pinned) : filteredNotes),
    [filteredNotes, activeView]
  );

  const handleCreateNote = async (input: {
    title: string;
    content: string;
    isChecklist: boolean;
    checklist: ChecklistItem[];
    tags: string[];
    color: NoteColor;
    pinned: boolean;
    reminderAt: number | null;
  }) => {
    const created = buildNewNote({ ...input, lastEditedBy: 'user' });
    applyLocalMutation((curr) => ({ notes: [created, ...curr.notes] }));
  };

  const handleUpdateNote = (noteId: string, patch: Parameters<typeof applyNotePatch>[1]) => {
    applyLocalMutation((curr) => ({
      notes: curr.notes
        .map((n) => (n.id === noteId ? applyNotePatch(n, { ...patch, lastEditedBy: 'user' }) : n))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    }));
  };

  const handleDeleteNoteForever = (note: Note) => {
    applyLocalMutation((curr) => ({
      notes: curr.notes.filter((n) => n.id !== note.id),
    }));
    showToast(t('Nota excluída permanentemente.', 'Note permanently deleted.'));
  };

  const handleDeleteTagRule = async (ruleId: string) => {
    const rule = tagRules.find((r) => r.id === ruleId);
    const label = rule ? `#${rule.name}` : t('regra', 'rule');
    applyLocalMutation((curr) => ({
      tagRules: curr.tagRules.filter((r) => r.id !== ruleId),
    }));
    showToast(t(`Regra ${label} removida.`, `Rule ${label} removed.`));
  };

  const handleApplyRulesNow = async (): Promise<number> => {
    const curr = stateRef.current;
    let updated = 0;
    const nextNotes = curr.notes.map((note) => {
      if (note.trashed || note.archived) return note;
      const matched = applyRulesToNoteData(note, curr.tagRules);
      const changed =
        matched.tags.join(',') !== note.tags.join(',') ||
        matched.color !== note.color ||
        matched.pinned !== note.pinned;
      if (!changed) return note;
      updated += 1;
      return applyNotePatch(note, {
        tags: matched.tags,
        color: matched.color,
        pinned: matched.pinned,
        lastEditedBy: 'ai-organizer',
      });
    });

    if (updated > 0) {
      const log = buildAgentLog({
        agent: 'ai-organizer',
        action: 'apply_keyword_rules',
        summary: t(
          `Regras de palavras-chave aplicadas em ${updated} nota(s).`,
          `Keyword rules applied to ${updated} note(s).`
        ),
        affectedCount: updated,
      });
      applyLocalMutation((c) => ({
        notes: nextNotes,
        agentLogs: [log, ...c.agentLogs].slice(0, 100),
      }));
      showToast(t(`${updated} nota(s) atualizada(s).`, `${updated} note(s) updated.`));
    } else {
      showToast(
        t(
          'Todas as notas já estão em conformidade com as regras.',
          'All notes already match your rules.'
        )
      );
    }
    return updated;
  };

  const handleApplyOrganization = async (plan: OrganizeResponse, selectedIds: Set<string>) => {
    const curr = stateRef.current;
    let nextRules = curr.tagRules;
    for (const rule of plan.newTagRules) {
      nextRules = upsertTagRuleInList(nextRules, rule).rules;
    }

    const proposalMap = new Map(
      plan.proposals.filter((p) => selectedIds.has(p.noteId)).map((p) => [p.noteId, p])
    );

    let updatedCount = 0;
    const nextNotes = curr.notes.map((note) => {
      const prop = proposalMap.get(note.id);
      if (!prop) return note;
      updatedCount += 1;
      return applyNotePatch(note, {
        ...(prop.suggestedTitle ? { title: prop.suggestedTitle } : {}),
        tags: prop.finalTags,
        color: prop.suggestedColor,
        pinned: prop.suggestedPinned,
        lastEditedBy: 'ai-organizer',
      });
    });

    if (updatedCount > 0 || plan.newTagRules.length > 0) {
      const log = buildAgentLog({
        agent: 'ai-organizer',
        action: 'organize_notes_by_tags',
        summary: plan.summary,
        affectedCount: updatedCount + plan.newTagRules.length,
      });
      applyLocalMutation((c) => ({
        notes: nextNotes,
        tagRules: nextRules,
        agentLogs: [log, ...c.agentLogs].slice(0, 100),
      }));
      showToast(t(`${updatedCount} nota(s) organizada(s).`, `${updatedCount} note(s) organized.`));
    }
  };

  const handleAddQuickTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const slug = normalizeTagSlug(quickTagInput);
    if (!slug) return;
    applyLocalMutation((curr) => ({
      tagRules: upsertTagRuleInList(curr.tagRules, {
        name: slug,
        description: t(`Notas classificadas sob #${slug}`, `Notes filed under #${slug}`),
        keywords: [],
        autoColor: 'default',
        autoPin: false,
      }).rules,
    }));
    setQuickTagInput('');
    setAddingQuickTag(false);
    setActiveView('tag');
    setSelectedTag(slug);
    showToast(t(`Tag #${slug} criada.`, `Tag #${slug} created.`));
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const imported = normalizeWorkspaceData(parsed);
      if (imported.notes.length === 0 && imported.tagRules.length === 0) {
        showToast(t('Nenhuma nota encontrada neste arquivo.', 'No notes found in this file.'));
        return;
      }
      applyLocalMutation((curr) => {
        const noteMap = new Map(curr.notes.map((n) => [n.id, n]));
        for (const n of imported.notes) {
          noteMap.set(n.id, n);
        }
        let nextRules = curr.tagRules;
        for (const r of imported.tagRules) {
          nextRules = upsertTagRuleInList(nextRules, r).rules;
        }
        return {
          notes: Array.from(noteMap.values()).sort((a, b) => b.updatedAt - a.updatedAt),
          tagRules: nextRules,
          agentLogs: [...imported.agentLogs, ...curr.agentLogs].slice(0, 100),
        };
      });
      showToast(
        t(
          `${imported.notes.length} nota(s) importada(s) e salva(s).`,
          `${imported.notes.length} note(s) imported and saved.`
        )
      );
    } catch {
      showToast(
        t(
          'Arquivo JSON inválido. Use um arquivo mykeep-workspace.json válido.',
          'Invalid JSON file. Please pick a valid mykeep-workspace.json file.'
        )
      );
    }
  };

  const activeNotesCount = notes.filter((n) => !n.trashed && !n.archived).length;
  const remindersCount = notes.filter((n) => !n.trashed && Boolean(n.reminderAt)).length;
  const overdueRemindersCount = notes.filter(
    (n) => !n.trashed && typeof n.reminderAt === 'number' && n.reminderAt < Date.now()
  ).length;
  const viewTitle =
    activeView === 'notes'
      ? t('Notas', 'Notes')
      : activeView === 'reminders'
      ? t('Lembretes', 'Reminders')
      : activeView === 'archive'
      ? t('Arquivo', 'Archive')
      : activeView === 'trash'
      ? t('Lixeira', 'Trash')
      : activeView === 'agents'
      ? 'Claude & Antigravity'
      : `#${selectedTag}`;

  const languageSwitcher = (
    <div
      role="group"
      aria-label={t('Selecionar idioma', 'Select language')}
      className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0E1116] p-0.5 text-[11px] font-semibold shrink-0"
    >
      <button
        type="button"
        onClick={() => setLang('pt')}
        aria-pressed={lang === 'pt'}
        className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
          lang === 'pt'
            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        PT
      </button>
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
          lang === 'en'
            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        EN
      </button>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] dark:bg-[#0E1116] text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#161B22]/95 backdrop-blur-sm flex items-center justify-between gap-3">
        {/* Left: Menu + Brand + Breadcrumb */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={t('Abrir menu lateral', 'Open sidebar menu')}
            className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveView('notes');
              setSelectedTag(null);
            }}
            className="text-lg font-bold tracking-tight font-display text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            MyKeep
          </button>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
          <span className="hidden sm:inline text-sm font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap truncate max-w-[140px]">
            {viewTitle}
          </span>
        </div>

        {/* Center: Search + Advanced Filter Toggle */}
        <div className="flex-1 max-w-lg flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeView === 'agents') setActiveView('notes');
              }}
              placeholder={t('Buscar notas ou #tags...', 'Search notes or #tags...')}
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0E1116] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setShowFilters((v) => !v);
              if (activeView === 'agents') setActiveView('notes');
            }}
            title={t('Busca avançada e filtros', 'Advanced search and filters')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showFilters || activeFilterCount > 0
                ? 'border-amber-500/60 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t('Filtros', 'Filters')}</span>
            {activeFilterCount > 0 && (
              <span className="tabular-nums font-semibold">({activeFilterCount})</span>
            )}
          </button>
        </div>

        {/* Right: Organize + Utilities */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setOrganizeOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{t('Organizar por tags', 'Organize by tags')}</span>
            <span className="xl:hidden">{t('Organizar', 'Organize')}</span>
          </button>

          <button
            type="button"
            onClick={() => setLayoutMode((m) => (m === 'grid' ? 'list' : 'grid'))}
            title={
              layoutMode === 'grid'
                ? t('Visualização em lista', 'List view')
                : t('Visualização em grade', 'Grid view')
            }
            className="hidden md:inline-flex p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            {layoutMode === 'grid' ? (
              <List className="w-4 h-4" />
            ) : (
              <LayoutGrid className="w-4 h-4" />
            )}
          </button>

          {languageSwitcher}

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            title={t('Alternar tema claro/escuro', 'Toggle light/dark theme')}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <OfflineIndicator
        isOnline={isOnline}
        isSyncing={isSyncing}
        hasPendingLocal={hasPendingLocal}
        justReconnected={justReconnected}
      />

      {syncError && (
        <div className="border-b border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 sm:px-6 py-2 text-xs text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-center gap-3">
          <span>{syncError}</span>
          <button
            type="button"
            onClick={() => void loadFromServer()}
            className="underline font-semibold hover:opacity-80"
          >
            {t('Tentar novamente', 'Try again')}
          </button>
        </div>
      )}

      {/* Body: Sidebar + Main Viewport */}
      <div className="flex-1 flex relative">
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          />
        )}

        {/* Sidebar */}
        <aside
          className={`fixed lg:sticky top-16 left-0 z-40 h-[calc(100vh-4rem)] w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] p-3 flex flex-col justify-between overflow-y-auto transition-transform duration-150 lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setActiveView('notes');
                setSelectedTag(null);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeView === 'notes'
                  ? 'bg-amber-500/12 text-amber-900 dark:text-amber-300'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              <span className="inline-flex items-center gap-3">
                <StickyNote className="w-4 h-4" />
                {t('Notas', 'Notes')}
              </span>
              <span className="text-xs text-slate-400 tabular-nums">{activeNotesCount}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveView('reminders');
                setSelectedTag(null);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeView === 'reminders'
                  ? 'bg-amber-500/12 text-amber-900 dark:text-amber-300'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              <span className="inline-flex items-center gap-3">
                <Bell className="w-4 h-4" />
                {t('Lembretes', 'Reminders')}
              </span>
              <span
                className={`text-xs tabular-nums ${
                  overdueRemindersCount > 0
                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                    : 'text-slate-400'
                }`}
              >
                {remindersCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveView('agents');
                setSelectedTag(null);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeView === 'agents'
                  ? 'bg-amber-500/12 text-amber-900 dark:text-amber-300'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              <span className="inline-flex items-center gap-3">
                <SlidersHorizontal className="w-4 h-4" />
                Claude & Antigravity
              </span>
            </button>

            {/* Tags section */}
            <div className="pt-4 pb-1 px-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
                Tags
              </span>
              <button
                type="button"
                onClick={() => setAddingQuickTag((v) => !v)}
                title={t('Criar nova tag', 'Create new tag')}
                className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
              >
                {addingQuickTag ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              </button>
            </div>

            {addingQuickTag && (
              <form onSubmit={handleAddQuickTag} className="px-2 pb-2 flex gap-1.5">
                <input
                  type="text"
                  value={quickTagInput}
                  onChange={(e) => setQuickTagInput(e.target.value)}
                  placeholder={t('nova-tag', 'new-tag')}
                  autoFocus
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-900 dark:text-slate-100 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                >
                  {t('Criar', 'Add')}
                </button>
              </form>
            )}

            <div className="space-y-0.5">
              {tagCounts.map((tagItem) => (
                <button
                  key={tagItem.name}
                  type="button"
                  onClick={() => {
                    setActiveView('tag');
                    setSelectedTag(tagItem.name);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                    activeView === 'tag' && selectedTag === tagItem.name
                      ? 'bg-amber-500/12 text-amber-900 dark:text-amber-300 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 truncate">
                    <Hash className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{tagItem.name}</span>
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums shrink-0">
                    {tagItem.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveView('archive');
                  setSelectedTag(null);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  activeView === 'archive'
                    ? 'bg-amber-500/12 text-amber-900 dark:text-amber-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <Archive className="w-4 h-4" />
                {t('Arquivo', 'Archive')}
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveView('trash');
                  setSelectedTag(null);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  activeView === 'trash'
                    ? 'bg-amber-500/12 text-amber-900 dark:text-amber-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <Trash2 className="w-4 h-4" />
                {t('Lixeira', 'Trash')}
              </button>
            </div>
          </nav>

          {/* Direct Google Drive Sync + Local Auto-Save + Import/Export + PWA Install */}
          <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            {/* Direct Google Drive Sync (Zero Firebase) */}
            <div className="px-1">
              {driveAccount ? (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#0E1116] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                      <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate" title={driveAccount.email}>
                        {driveAccount.email}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleDisconnectDrive}
                      disabled={driveBusy}
                      title={t('Desconectar Google Drive', 'Disconnect Google Drive')}
                      className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
                    >
                      <LogOut className="w-3 h-3" />
                    </button>
                  </div>
                  {driveLastSyncedAt && (
                    <p className="text-[10px] text-slate-400 dark:text-slate-500">
                      {t('Drive sincronizado às', 'Drive synced at')}{' '}
                      {new Date(driveLastSyncedAt).toLocaleTimeString(locale, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={driveBusy || !isOnline}
                      onClick={() => void handlePullFromDrive()}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 disabled:opacity-50"
                    >
                      {driveBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <CloudDownload className="w-3 h-3" />
                      )}
                      {t('Puxar', 'Pull')}
                    </button>
                    <button
                      type="button"
                      disabled={driveBusy || !isOnline}
                      onClick={() => setDriveModalMode('confirm-save')}
                      className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                        driveHasUnsyncedChanges
                          ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                          : 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90'
                      }`}
                    >
                      <CloudUpload className="w-3 h-3" />
                      {t('Salvar', 'Save')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={driveBusy}
                  onClick={() => void handleConnectDrive()}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1116] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors shadow-2xs disabled:opacity-60"
                >
                  {driveBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <svg viewBox="0 0 48 48" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  )}
                  <span className="truncate" title={getRememberedDriveEmail() || undefined}>
                    {getRememberedDriveEmail()
                      ? t('Sincronizar Google Drive', 'Sync Google Drive')
                      : t('Conectar Google Drive', 'Connect Google Drive')}
                  </span>
                </button>
              )}
            </div>

            <div className="px-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                  <HardDrive className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  {hasLocalBackend
                    ? t('Salvamento automático', 'Auto-save')
                    : t('Cache local', 'Local cache')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (hasLocalBackend) {
                      void loadFromServer();
                      showToast(t('Notas recarregadas.', 'Notes refreshed.'));
                    } else if (driveAccount) {
                      void handlePullFromDrive();
                    } else {
                      void handleConnectDrive();
                    }
                  }}
                  disabled={dataLoading || driveBusy || !isOnline}
                  title={
                    hasLocalBackend
                      ? t('Recarregar notas do arquivo', 'Reload notes from file')
                      : t('Puxar notas do Google Drive', 'Pull notes from Google Drive')
                  }
                  className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-40"
                >
                  <RefreshCw className={`w-3 h-3 ${dataLoading || driveBusy ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <p
                className="text-[11px] text-slate-400 dark:text-slate-500 leading-snug truncate"
                title={storagePath || WORKSPACE_FILENAME}
              >
                {lastSyncedAt
                  ? `${t('Salvo às', 'Saved at')} ${new Date(lastSyncedAt).toLocaleTimeString(
                      locale,
                      {
                        hour: '2-digit',
                        minute: '2-digit',
                      }
                    )}`
                  : WORKSPACE_FILENAME}
              </p>

              <div className="flex items-center gap-3 pt-1">
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleImportJsonFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  <Upload className="w-3 h-3" />
                  {t('Importar JSON', 'Import JSON')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadWorkspaceJson({
                      version: 1,
                      updatedAt: Date.now(),
                      notes,
                      tagRules,
                      agentLogs,
                    });
                    showToast(t('Backup JSON baixado.', 'JSON backup downloaded.'));
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  <Download className="w-3 h-3" />
                  {t('Backup JSON', 'Backup JSON')}
                </button>
              </div>
            </div>

            <PWAInstallButton
              variant="sidebar"
              onInstalled={() =>
                showToast(
                  t('MyKeep instalado neste dispositivo!', 'MyKeep installed on this device!')
                )
              }
            />
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 p-5 sm:p-8">
          {activeView === 'agents' ? (
            <AgentsHub
              tagRules={tagRules}
              agentLogs={agentLogs}
              notesCount={activeNotesCount}
              onSaveTagRule={async (rule) => {
                const slug = normalizeTagSlug(rule.name);
                applyLocalMutation((curr) => ({
                  tagRules: upsertTagRuleInList(curr.tagRules, rule).rules,
                }));
                showToast(t(`Regra #${slug} salva.`, `Rule #${slug} saved.`));
              }}
              onDeleteTagRule={handleDeleteTagRule}
              onApplyRulesNow={handleApplyRulesNow}
            />
          ) : (
            <div className="max-w-6xl mx-auto space-y-6">
              {/* Advanced Search & Export Bar */}
              {(showFilters || activeFilterCount > 0 || filteredNotes.length > 0) && (
                <div className="flex flex-col gap-3">
                  {showFilters && (
                    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] flex flex-wrap items-center gap-3 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t('Tipo:', 'Type:')}
                        </span>
                        <select
                          value={filterType}
                          onChange={(e) =>
                            setFilterType(
                              e.target.value as 'all' | 'text' | 'checklist' | 'reminder'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-800 dark:text-slate-200"
                        >
                          <option value="all">{t('Todas', 'All')}</option>
                          <option value="text">{t('Texto', 'Text')}</option>
                          <option value="checklist">Checklists</option>
                          <option value="reminder">{t('Com lembrete', 'With reminder')}</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t('Autor:', 'Author:')}
                        </span>
                        <select
                          value={filterAuthor}
                          onChange={(e) =>
                            setFilterAuthor(e.target.value as EditorSource | 'all')
                          }
                          className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-800 dark:text-slate-200"
                        >
                          <option value="all">{t('Todos', 'All')}</option>
                          <option value="user">{t('Você', 'You')}</option>
                          <option value="claude">Claude</option>
                          <option value="antigravity">Antigravity</option>
                          <option value="ai-organizer">
                            {t('Auto-organizador', 'Auto-organizer')}
                          </option>
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t('Cor:', 'Color:')}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setFilterColor('all')}
                            className={`px-2 py-1 rounded text-[11px] font-medium ${
                              filterColor === 'all'
                                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            {t('Todas', 'All')}
                          </button>
                          {NOTE_COLORS.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setFilterColor(c.id)}
                              title={colorLabel(c.id)}
                              className={`w-4 h-4 rounded-full border ${c.swatch} ${
                                filterColor === c.id ? 'ring-2 ring-amber-500 scale-110' : ''
                              }`}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t('Ordenar:', 'Sort:')}
                        </span>
                        <select
                          value={sortBy}
                          onChange={(e) =>
                            setSortBy(e.target.value as 'newest' | 'oldest' | 'title')
                          }
                          className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1116] text-slate-800 dark:text-slate-200"
                        >
                          <option value="newest">{t('Mais recentes', 'Newest')}</option>
                          <option value="oldest">{t('Mais antigas', 'Oldest')}</option>
                          <option value="title">{t('Título (A–Z)', 'Title (A–Z)')}</option>
                        </select>
                      </div>

                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setFilterColor('all');
                            setFilterType('all');
                            setFilterAuthor('all');
                            setSortBy('newest');
                          }}
                          className="ml-auto text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap"
                        >
                          {t('Limpar filtros', 'Clear filters')}
                        </button>
                      )}
                    </div>
                  )}

                  {filteredNotes.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                      <span className="tabular-nums">
                        {filteredNotes.length}{' '}
                        {filteredNotes.length === 1
                          ? t('nota exibida', 'note shown')
                          : t('notas exibidas', 'notes shown')}
                        {activeView === 'reminders' && overdueRemindersCount > 0
                          ? t(
                              ` · ${overdueRemindersCount} atrasado(s)`,
                              ` · ${overdueRemindersCount} overdue`
                            )
                          : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const md = notesBundleToMarkdown(filteredNotes, viewTitle, lang);
                          downloadMarkdownFile(`mykeep-${viewTitle}`, md);
                          showToast(
                            t(
                              `${filteredNotes.length} nota(s) exportada(s) em Markdown.`,
                              `${filteredNotes.length} note(s) exported as Markdown.`
                            )
                          );
                        }}
                        className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 font-medium whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {t('Baixar .md', 'Download .md')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {(activeView === 'notes' || activeView === 'tag' || activeView === 'reminders') && (
                <NoteComposer
                  defaultTag={activeView === 'tag' && selectedTag ? selectedTag : undefined}
                  tagRules={tagRules}
                  onCreate={handleCreateNote}
                />
              )}

              {dataLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div
                      key={i}
                      className="h-36 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredNotes.length === 0 ? (
                <div className="max-w-md mx-auto text-center py-16 space-y-3">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    {searchQuery || activeFilterCount > 0
                      ? t(
                          'Nenhuma nota encontrada com os filtros atuais.',
                          'No notes match your current filters.'
                        )
                      : activeView === 'trash'
                      ? t('A lixeira está vazia.', 'Trash is empty.')
                      : activeView === 'archive'
                      ? t('Nenhuma nota arquivada.', 'No archived notes.')
                      : activeView === 'reminders'
                      ? t('Nenhum lembrete agendado.', 'No scheduled reminders.')
                      : activeView === 'tag' && selectedTag
                      ? t(
                          `Nenhuma nota com a tag #${selectedTag} ainda.`,
                          `No notes with #${selectedTag} yet.`
                        )
                      : t('Nenhuma nota criada ainda.', 'No notes created yet.')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t(
                      'Crie sua primeira nota acima ou importe um arquivo JSON na barra lateral — tudo é salvo automaticamente.',
                      'Create your first note above or import a JSON file from the sidebar — everything saves automatically.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-8">
                  {pinnedNotes.length > 0 && (
                    <section className="space-y-3">
                      <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 pl-1">
                        {t('Fixadas', 'Pinned')}
                      </h2>
                      <div
                        className={
                          layoutMode === 'grid'
                            ? 'notes-masonry'
                            : 'max-w-2xl mx-auto space-y-3'
                        }
                      >
                        {pinnedNotes.map((note) => (
                          <div
                            key={note.id}
                            className={layoutMode === 'grid' ? 'notes-masonry-item' : ''}
                          >
                            <NoteCard
                              note={note}
                              onOpen={setEditingNote}
                              onTagClick={(tag) => {
                                setActiveView('tag');
                                setSelectedTag(tag);
                              }}
                              onTogglePin={(n) => handleUpdateNote(n.id, { pinned: !n.pinned })}
                              onChangeColor={(n, c) => handleUpdateNote(n.id, { color: c })}
                              onToggleArchive={(n) =>
                                handleUpdateNote(n.id, { archived: !n.archived, pinned: false })
                              }
                              onTrash={(n) =>
                                handleUpdateNote(n.id, { trashed: true, pinned: false })
                              }
                              onRestore={(n) => handleUpdateNote(n.id, { trashed: false })}
                              onDeleteForever={handleDeleteNoteForever}
                              onToggleCheckItem={(n, itemId) =>
                                handleUpdateNote(n.id, {
                                  checklist: n.checklist.map((c) =>
                                    c.id === itemId ? { ...c, done: !c.done } : c
                                  ),
                                })
                              }
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {otherNotes.length > 0 && (
                    <section className="space-y-3">
                      {pinnedNotes.length > 0 && (
                        <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 pl-1">
                          {t('Outras', 'Others')}
                        </h2>
                      )}
                      <div
                        className={
                          layoutMode === 'grid'
                            ? 'notes-masonry'
                            : 'max-w-2xl mx-auto space-y-3'
                        }
                      >
                        {otherNotes.map((note) => (
                          <div
                            key={note.id}
                            className={layoutMode === 'grid' ? 'notes-masonry-item' : ''}
                          >
                            <NoteCard
                              note={note}
                              onOpen={setEditingNote}
                              onTagClick={(tag) => {
                                setActiveView('tag');
                                setSelectedTag(tag);
                              }}
                              onTogglePin={(n) => handleUpdateNote(n.id, { pinned: !n.pinned })}
                              onChangeColor={(n, c) => handleUpdateNote(n.id, { color: c })}
                              onToggleArchive={(n) =>
                                handleUpdateNote(n.id, { archived: !n.archived, pinned: false })
                              }
                              onTrash={(n) =>
                                handleUpdateNote(n.id, { trashed: true, pinned: false })
                              }
                              onRestore={(n) => handleUpdateNote(n.id, { trashed: false })}
                              onDeleteForever={handleDeleteNoteForever}
                              onToggleCheckItem={(n, itemId) =>
                                handleUpdateNote(n.id, {
                                  checklist: n.checklist.map((c) =>
                                    c.id === itemId ? { ...c, done: !c.done } : c
                                  ),
                                })
                              }
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      <NoteModal
        note={editingNote}
        tagRules={tagRules}
        onClose={() => setEditingNote(null)}
        onSave={async (noteId, patch) => {
          handleUpdateNote(noteId, patch);
        }}
        onTrash={async (note) => {
          handleUpdateNote(note.id, { trashed: true, pinned: false });
          showToast(t('Nota movida para a lixeira.', 'Note moved to trash.'));
        }}
      />

      <OrganizeModal
        open={organizeOpen}
        notes={notes}
        tagRules={tagRules}
        onClose={() => setOrganizeOpen(false)}
        onApply={handleApplyOrganization}
      />

      <DriveSyncModal
        mode={driveModalMode}
        accountEmail={driveAccount?.email}
        notesCount={notes.length}
        tagRulesCount={tagRules.length}
        willCreateNewFile={!driveHasRemoteFile}
        isBusy={driveBusy}
        onConfirmSave={handleConfirmSaveToDrive}
        onClose={() => setDriveModalMode(null)}
      />

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <MyKeepWorkspace />
      </LanguageProvider>
    </ErrorBoundary>
  );
}
