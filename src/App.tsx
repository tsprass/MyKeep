import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  Bell,
  CloudUpload,
  Download,
  ExternalLink,
  Filter,
  FolderOpen,
  HardDrive,
  Hash,
  LayoutGrid,
  List,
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
  Wand2,
  X,
} from 'lucide-react';
import { AgentsHub } from './components/AgentsHub';
import { DriveConfirmModal, type DriveConfirmRequest } from './components/DriveConfirmModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { NoteCard } from './components/NoteCard';
import { NoteComposer } from './components/NoteComposer';
import { NoteModal } from './components/NoteModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OrganizeModal } from './components/OrganizeModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  ackBridgeMutations,
  subscribeBridgeStream,
  syncWorkspaceToBridge,
} from './lib/apiClient';
import {
  applyNotePatch,
  buildAgentLog,
  buildNewNote,
  createEmptyWorkspace,
  DRIVE_FOLDER_NAME,
  DRIVE_WORKSPACE_FILENAME,
  DriveAuthExpiredError,
  loadLocalCache,
  loadWorkspaceFromDrive,
  saveLocalCache,
  saveMarkdownBackupToDrive,
  saveWorkspaceToDrive,
  upsertTagRuleInList,
  type DriveWorkspaceData,
} from './lib/driveStore';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './lib/firebase';
import { downloadMarkdownFile, notesBundleToMarkdown } from './lib/markdownExport';
import { LanguageProvider, useI18n } from './lib/i18n';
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
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [notes, setNotes] = useState<Note[]>([]);
  const [tagRules, setTagRules] = useState<TagRule[]>([]);
  const [agentLogs, setAgentLogs] = useState<AgentLog[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  const [driveFolderId, setDriveFolderId] = useState<string | null>(null);
  const [driveFileId, setDriveFileId] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [pendingSummaries, setPendingSummaries] = useState<string[]>([]);
  const [isSavingDrive, setIsSavingDrive] = useState(false);

  const [confirmRequest, setConfirmRequest] = useState<DriveConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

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
    return localStorage.getItem('kipra_theme') === 'dark';
  });

  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [quickTagInput, setQuickTagInput] = useState('');
  const [addingQuickTag, setAddingQuickTag] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const { isOnline, justReconnected } = useOnlineStatus();
  const processedMutationsRef = useRef<Set<string>>(new Set());

  // Latest state refs so async callbacks & confirmations always operate on fresh state
  const stateRef = useRef({
    notes,
    tagRules,
    agentLogs,
    driveFolderId,
    driveFileId,
    lastSyncedAt,
    pendingSummaries,
  });
  stateRef.current = {
    notes,
    tagRules,
    agentLogs,
    driveFolderId,
    driveFileId,
    lastSyncedAt,
    pendingSummaries,
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3800);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('kipra_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const uid = user?.uid ?? null;

  const handleDriveAuthExpired = useCallback(() => {
    clearAccessToken();
    setAccessToken(null);
    if (uid && loadLocalCache(uid)) {
      showToast(
        t(
          'Sessão do Google Drive expirada. Clique em "Salvar no Drive" para reconectar.',
          'Google Drive session expired. Click "Save to Drive" to reconnect.'
        )
      );
    } else {
      setNeedsAuth(true);
      setAuthNotice(
        t(
          'Sua sessão com o Google Drive expirou. Entre novamente com o Google para continuar.',
          'Your Google Drive session expired. Sign in with Google again to continue.'
        )
      );
    }
  }, [uid, showToast, t]);

  const persistLocalSnapshot = useCallback(
    (
      targetUid: string,
      next: {
        notes: Note[];
        tagRules: TagRule[];
        agentLogs: AgentLog[];
        folderId: string | null;
        fileId: string | null;
        lastSyncedAt: number | null;
        pendingSummaries: string[];
      }
    ) => {
      saveLocalCache(targetUid, {
        data: {
          version: 1,
          updatedAt: Date.now(),
          notes: next.notes,
          tagRules: next.tagRules,
          agentLogs: next.agentLogs,
        },
        folderId: next.folderId,
        fileId: next.fileId,
        lastSyncedAt: next.lastSyncedAt,
        pendingSummaries: next.pendingSummaries,
      });
    },
    []
  );

  // Purely read-only load from Google Drive (falls back to local offline cache when offline)
  const fetchFromDrive = useCallback(
    async (targetUid: string, token: string, opts?: { forceOverwriteLocal?: boolean }) => {
      setDataLoading(true);
      setDriveError(null);

      const local = loadLocalCache(targetUid);
      if (local && local.pendingSummaries.length > 0 && !opts?.forceOverwriteLocal) {
        setNotes(local.data.notes);
        setTagRules(local.data.tagRules);
        setAgentLogs(local.data.agentLogs);
        setDriveFolderId(local.folderId);
        setDriveFileId(local.fileId);
        setLastSyncedAt(local.lastSyncedAt);
        setPendingSummaries(local.pendingSummaries);
        setDataLoading(false);
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (local) {
          setNotes(local.data.notes);
          setTagRules(local.data.tagRules);
          setAgentLogs(local.data.agentLogs);
          setDriveFolderId(local.folderId);
          setDriveFileId(local.fileId);
          setLastSyncedAt(local.lastSyncedAt);
          setPendingSummaries(local.pendingSummaries);
        } else {
          const empty = createEmptyWorkspace();
          setNotes(empty.notes);
          setTagRules(empty.tagRules);
          setAgentLogs(empty.agentLogs);
        }
        setDataLoading(false);
        return;
      }

      try {
        const res = await loadWorkspaceFromDrive(token, targetUid);
        setNotes(res.data.notes);
        setTagRules(res.data.tagRules);
        setAgentLogs(res.data.agentLogs);
        setDriveFolderId(res.folderId);
        setDriveFileId(res.fileId);
        const syncedTime = res.exists ? res.data.updatedAt || Date.now() : null;
        setLastSyncedAt(syncedTime);
        setPendingSummaries([]);
        persistLocalSnapshot(targetUid, {
          notes: res.data.notes,
          tagRules: res.data.tagRules,
          agentLogs: res.data.agentLogs,
          folderId: res.folderId,
          fileId: res.fileId,
          lastSyncedAt: syncedTime,
          pendingSummaries: [],
        });
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          handleDriveAuthExpired();
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : t(
                'Não foi possível carregar suas notas do Google Drive.',
                'Could not load your notes from Google Drive.'
              );
        setDriveError(message);
        if (local) {
          setNotes(local.data.notes);
          setTagRules(local.data.tagRules);
          setAgentLogs(local.data.agentLogs);
          setDriveFolderId(local.folderId);
          setDriveFileId(local.fileId);
          setLastSyncedAt(local.lastSyncedAt);
          setPendingSummaries(local.pendingSummaries);
        }
      } finally {
        setDataLoading(false);
      }
    },
    [handleDriveAuthExpired, persistLocalSnapshot, t]
  );

  // Initialize Google Auth listener (in-memory OAuth access token; returning users open local cache immediately)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        const existingLocal = loadLocalCache(signedInUser.uid);
        if (token) {
          setNeedsAuth(false);
        } else if (existingLocal) {
          // Returning user with saved offline workspace: open immediately without forcing login screen
          setNotes(existingLocal.data.notes);
          setTagRules(existingLocal.data.tagRules);
          setAgentLogs(existingLocal.data.agentLogs);
          setDriveFolderId(existingLocal.folderId);
          setDriveFileId(existingLocal.fileId);
          setLastSyncedAt(existingLocal.lastSyncedAt);
          setPendingSummaries(existingLocal.pendingSummaries);
          setNeedsAuth(false);
        } else {
          setNeedsAuth(true);
        }
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  // Load workspace from Google Drive whenever authenticated with a live token
  useEffect(() => {
    if (isCheckingAuth || needsAuth || !uid || !accessToken) return;
    void fetchFromDrive(uid, accessToken);
  }, [isCheckingAuth, needsAuth, uid, accessToken, fetchFromDrive]);

  // Reconnects Google Drive in 1 click when user wants to sync after reopening the app
  const ensureDriveToken = useCallback(async (): Promise<string | null> => {
    const existing = accessToken || getAccessToken();
    if (existing) return existing;
    try {
      const res = await googleSignIn(user?.email);
      setUser(res.user);
      setAccessToken(res.accessToken);
      setNeedsAuth(false);
      return res.accessToken;
    } catch {
      showToast(
        t(
          'Conexão com o Google Drive cancelada. Suas notas continuam salvas localmente.',
          'Google Drive connection canceled. Your notes are still saved locally.'
        )
      );
      return null;
    }
  }, [accessToken, user?.email, showToast, t]);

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
      summary: string
    ) => {
      if (!uid) return;
      const curr = stateRef.current;
      const nextNotes = updater({
        notes: curr.notes,
        tagRules: curr.tagRules,
        agentLogs: curr.agentLogs,
      });
      const finalNotes = nextNotes.notes ?? curr.notes;
      const finalRules = nextNotes.tagRules ?? curr.tagRules;
      const finalLogs = nextNotes.agentLogs ?? curr.agentLogs;
      const nextPending = [summary, ...curr.pendingSummaries].slice(0, 50);

      setNotes(finalNotes);
      setTagRules(finalRules);
      setAgentLogs(finalLogs);
      setPendingSummaries(nextPending);

      persistLocalSnapshot(uid, {
        notes: finalNotes,
        tagRules: finalRules,
        agentLogs: finalLogs,
        folderId: curr.driveFolderId,
        fileId: curr.driveFileId,
        lastSyncedAt: curr.lastSyncedAt,
        pendingSummaries: nextPending,
      });
    },
    [uid, persistLocalSnapshot]
  );

  // Executes the actual Google Drive write ONLY after user clicks Confirm in DriveConfirmModal
  const executeDriveSave = useCallback(
    async (overrideData?: DriveWorkspaceData) => {
      if (!uid) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        showToast(
          t(
            'Você está offline. Suas alterações já estão salvas localmente neste aparelho.',
            'You are offline. Your changes are safely saved locally on this device.'
          )
        );
        return;
      }
      const token = await ensureDriveToken();
      if (!token) return;

      const curr = stateRef.current;
      const payload: DriveWorkspaceData = overrideData ?? {
        version: 1,
        updatedAt: Date.now(),
        notes: curr.notes,
        tagRules: curr.tagRules,
        agentLogs: curr.agentLogs,
      };

      setIsSavingDrive(true);
      setDriveError(null);
      try {
        const saved = await saveWorkspaceToDrive(
          token,
          payload,
          curr.driveFolderId,
          curr.driveFileId
        );
        setDriveFolderId(saved.folderId);
        setDriveFileId(saved.fileId);
        setLastSyncedAt(saved.savedAt);
        setPendingSummaries([]);
        persistLocalSnapshot(uid, {
          notes: payload.notes,
          tagRules: payload.tagRules,
          agentLogs: payload.agentLogs,
          folderId: saved.folderId,
          fileId: saved.fileId,
          lastSyncedAt: saved.savedAt,
          pendingSummaries: [],
        });
        showToast(
          t(
            'Notas salvas em MyKeep no seu Google Drive.',
            'Notes saved to MyKeep in your Google Drive.'
          )
        );
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          handleDriveAuthExpired();
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : t('Falha ao salvar no Google Drive.', 'Failed to save to Google Drive.');
        setDriveError(msg);
        showToast(msg);
      } finally {
        setIsSavingDrive(false);
      }
    },
    [uid, ensureDriveToken, handleDriveAuthExpired, persistLocalSnapshot, showToast, t]
  );

  const requestSaveToDrive = useCallback(() => {
    const curr = stateRef.current;
    const isFirstCreation = !curr.driveFileId;
    const items =
      curr.pendingSummaries.length > 0
        ? curr.pendingSummaries
        : [
            t(
              `Salvar snapshot completo (${curr.notes.length} nota(s) e ${curr.tagRules.length} regra(s))`,
              `Save full snapshot (${curr.notes.length} note(s) and ${curr.tagRules.length} rule(s))`
            ),
          ];

    setConfirmRequest({
      title: isFirstCreation
        ? t('Criar arquivo de notas no Google Drive?', 'Create notes file in Google Drive?')
        : t('Atualizar notas no Google Drive?', 'Update notes in Google Drive?'),
      description: isFirstCreation
        ? t(
            'Isso criará a pasta MyKeep e o arquivo de notas no seu Google Drive com os dados atuais.',
            'This will create the MyKeep folder and notes file in your Google Drive with your current data.'
          )
        : t(
            'O arquivo existente no seu Google Drive será atualizado com as alterações listadas abaixo.',
            'The existing file in your Google Drive will be updated with the changes listed below.'
          ),
      targetFile: `${DRIVE_FOLDER_NAME}/${DRIVE_WORKSPACE_FILENAME}`,
      items,
      confirmLabel: isFirstCreation
        ? t('Criar e salvar no Drive', 'Create and save to Drive')
        : t('Confirmar e salvar no Drive', 'Confirm and save to Drive'),
      destructive: false,
      onConfirm: async () => {
        await executeDriveSave();
      },
    });
  }, [executeDriveSave, t]);

  const commitBridgeMutation = useCallback(
    async (event: BridgeMutationEvent) => {
      if (!uid || processedMutationsRef.current.has(event.mutationId)) return;
      processedMutationsRef.current.add(event.mutationId);

      try {
        if (event.type === 'create_note' && event.payload.note) {
          const n = event.payload.note as Note;
          const created = buildNewNote(uid, {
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
          const log = buildAgentLog(uid, {
            agent: event.agent,
            action: 'create_note',
            summary: event.summary,
            affectedCount: 1,
          });
          applyLocalMutation(
            (curr) => ({
              notes: [created, ...curr.notes.filter((x) => x.id !== created.id)],
              agentLogs: [log, ...curr.agentLogs].slice(0, 50),
            }),
            `[${event.agent}] ${event.summary}`
          );
        } else if (event.type === 'update_note' && event.payload.note) {
          const n = event.payload.note as Note;
          const log = buildAgentLog(uid, {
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
              agentLogs: [log, ...curr.agentLogs].slice(0, 50),
            }),
            `[${event.agent}] ${event.summary}`
          );
        } else if (event.type === 'delete_note' && typeof event.payload.noteId === 'string') {
          const targetId = event.payload.noteId;
          const permanent = Boolean(event.payload.permanent);
          const log = buildAgentLog(uid, {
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
              agentLogs: [log, ...curr.agentLogs].slice(0, 50),
            }),
            `[${event.agent}] ${event.summary}`
          );
        } else if (event.type === 'upsert_tag_rule' && event.payload.tagRule) {
          const r = event.payload.tagRule as TagRule;
          const log = buildAgentLog(uid, {
            agent: event.agent,
            action: 'upsert_tag_rule',
            summary: event.summary,
            affectedCount: 1,
          });
          applyLocalMutation(
            (curr) => ({
              tagRules: upsertTagRuleInList(curr.tagRules, uid, {
                name: r.name,
                description: r.description,
                keywords: r.keywords || [],
                autoColor: r.autoColor,
                autoPin: r.autoPin,
              }).rules,
              agentLogs: [log, ...curr.agentLogs].slice(0, 50),
            }),
            `[${event.agent}] ${event.summary}`
          );
        } else if (event.type === 'batch_organize') {
          const updatedNotes = (event.payload.notes as Note[]) || [];
          const newRules = (event.payload.tagRules as TagRule[]) || [];
          const updatedMap = new Map(updatedNotes.map((n) => [n.id, n]));
          const log = buildAgentLog(uid, {
            agent: event.agent,
            action: 'organize_notes_by_tags',
            summary: event.summary,
            affectedCount: updatedNotes.length + newRules.length,
          });
          applyLocalMutation(
            (curr) => {
              let nextRules = curr.tagRules;
              for (const r of newRules) {
                nextRules = upsertTagRuleInList(nextRules, uid, {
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
                agentLogs: [log, ...curr.agentLogs].slice(0, 50),
              };
            },
            `[${event.agent}] ${event.summary}`
          );
        }

        await ackBridgeMutations([event.mutationId]);
        showToast(
          t(
            `${event.summary} — clique em "Salvar no Drive" para confirmar no Drive.`,
            `${event.summary} — click "Save to Drive" to confirm in Drive.`
          )
        );
      } catch (err) {
        console.error('Failed to process bridge mutation:', err);
      }
    },
    [uid, applyLocalMutation, showToast, t]
  );

  // Subscribe to Claude & Antigravity MCP live stream when authenticated
  useEffect(() => {
    if (isCheckingAuth || needsAuth || !uid) return;
    const unsubStream = subscribeBridgeStream((mutation) => {
      void commitBridgeMutation(mutation);
    });
    return () => {
      unsubStream();
    };
  }, [isCheckingAuth, needsAuth, uid, commitBridgeMutation]);

  // Keep server MCP/REST bridge synchronized with latest workspace snapshot (debounced)
  useEffect(() => {
    if (isCheckingAuth || needsAuth || !uid || dataLoading || !isOnline) return;
    const timer = setTimeout(() => {
      void syncWorkspaceToBridge(notes, tagRules)
        .then(({ pendingMutations }) => {
          for (const mut of pendingMutations) {
            void commitBridgeMutation(mut);
          }
        })
        .catch(() => {
          // Silent retry on next state update
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [isCheckingAuth, needsAuth, uid, dataLoading, isOnline, notes, tagRules, commitBridgeMutation]);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const rule of tagRules) {
      map.set(rule.name, 0);
    }
    for (const note of notes) {
      if (note.trashed) continue;
      for (const t of note.tags) {
        map.set(t, (map.get(t) || 0) + 1);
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
        const matchTag = note.tags.some((t) => t.includes(cleanQ));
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

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
    } catch (err) {
      console.error('Login failed:', err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setAuthNotice(
          t(
            `Domínio "${host}" não autorizado no Firebase Auth. Tente abrir em http://localhost:3000 ou adicione "${host}" em Firebase Console → Authentication → Settings → Authorized domains.`,
            `Domain "${host}" is not authorized in Firebase Auth. Try opening http://localhost:3000 or add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`
          )
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthNotice(
          t(
            'O navegador bloqueou a janela de login. Permita pop-ups para este endereço e tente novamente.',
            'Your browser blocked the sign-in window. Allow pop-ups for this address and try again.'
          )
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthNotice(
          t(
            'A janela de login foi fechada antes de concluir. Tente novamente.',
            'The sign-in window was closed before finishing. Please try again.'
          )
        );
      } else {
        setAuthNotice(
          t(
            `Não foi possível concluir o login${code ? ` (${code})` : ''}. Verifique se está acessando por http://localhost:3000 e permita pop-ups.`,
            `Could not complete sign-in${code ? ` (${code})` : ''}. Make sure you open http://localhost:3000 and allow pop-ups.`
          )
        );
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setNotes([]);
    setTagRules([]);
    setAgentLogs([]);
    setDriveFolderId(null);
    setDriveFileId(null);
    setPendingSummaries([]);
  };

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
    if (!uid) return;
    const created = buildNewNote(uid, { ...input, lastEditedBy: 'user' });
    applyLocalMutation(
      (curr) => ({ notes: [created, ...curr.notes] }),
      t(
        `Nova nota: "${created.title || 'Sem título'}"`,
        `New note: "${created.title || 'Untitled'}"`
      )
    );
  };

  const handleUpdateNote = (
    noteId: string,
    patch: Parameters<typeof applyNotePatch>[1],
    summary: string
  ) => {
    applyLocalMutation(
      (curr) => ({
        notes: curr.notes
          .map((n) => (n.id === noteId ? applyNotePatch(n, { ...patch, lastEditedBy: 'user' }) : n))
          .sort((a, b) => b.updatedAt - a.updatedAt),
      }),
      summary
    );
  };

  const handleDeleteNoteForever = (note: Note) => {
    if (!uid) return;
    const title = note.title || t('Sem título', 'Untitled');
    setConfirmRequest({
      title: t('Excluir nota permanentemente?', 'Delete note permanently?'),
      description: t(
        'A nota será removida definitivamente e o arquivo no seu Google Drive será atualizado.',
        'The note will be permanently removed and your Google Drive file will be updated.'
      ),
      targetFile: `${DRIVE_FOLDER_NAME}/${DRIVE_WORKSPACE_FILENAME}`,
      items: [t(`Excluir permanentemente: "${title}"`, `Permanently delete: "${title}"`)],
      confirmLabel: t('Excluir e atualizar Drive', 'Delete and update Drive'),
      destructive: true,
      onConfirm: async () => {
        const curr = stateRef.current;
        const nextNotes = curr.notes.filter((n) => n.id !== note.id);
        setNotes(nextNotes);
        if (isOnline && (accessToken || getAccessToken())) {
          await executeDriveSave({
            version: 1,
            updatedAt: Date.now(),
            notes: nextNotes,
            tagRules: curr.tagRules,
            agentLogs: curr.agentLogs,
          });
        } else {
          const nextPending = [
            t(`Nota excluída: "${title}"`, `Deleted note: "${title}"`),
            ...curr.pendingSummaries,
          ].slice(0, 50);
          setPendingSummaries(nextPending);
          persistLocalSnapshot(uid, {
            notes: nextNotes,
            tagRules: curr.tagRules,
            agentLogs: curr.agentLogs,
            folderId: curr.driveFolderId,
            fileId: curr.driveFileId,
            lastSyncedAt: curr.lastSyncedAt,
            pendingSummaries: nextPending,
          });
          showToast(
            t(
              'Nota removida localmente. Sincronize com o Google Drive ao reconectar.',
              'Note removed locally. Sync with Google Drive when back online.'
            )
          );
        }
      },
    });
  };

  const handleDeleteTagRule = async (ruleId: string) => {
    if (!uid) return;
    const rule = tagRules.find((r) => r.id === ruleId);
    const label = rule ? `#${rule.name}` : t('regra de tag', 'tag rule');

    setConfirmRequest({
      title: t(`Remover regra ${label}?`, `Remove rule ${label}?`),
      description: t(
        'A regra será removida e o arquivo do MyKeep no Google Drive será atualizado.',
        'The rule will be removed and your MyKeep file in Google Drive will be updated.'
      ),
      targetFile: `${DRIVE_FOLDER_NAME}/${DRIVE_WORKSPACE_FILENAME}`,
      items: [t(`Remover regra automática: ${label}`, `Remove auto-rule: ${label}`)],
      confirmLabel: t('Remover e atualizar Drive', 'Remove and update Drive'),
      destructive: true,
      onConfirm: async () => {
        const curr = stateRef.current;
        const nextRules = curr.tagRules.filter((r) => r.id !== ruleId);
        setTagRules(nextRules);
        if (isOnline && (accessToken || getAccessToken())) {
          await executeDriveSave({
            version: 1,
            updatedAt: Date.now(),
            notes: curr.notes,
            tagRules: nextRules,
            agentLogs: curr.agentLogs,
          });
        } else {
          const nextPending = [
            t(`Regra removida: ${label}`, `Removed rule: ${label}`),
            ...curr.pendingSummaries,
          ].slice(0, 50);
          setPendingSummaries(nextPending);
          persistLocalSnapshot(uid, {
            notes: curr.notes,
            tagRules: nextRules,
            agentLogs: curr.agentLogs,
            folderId: curr.driveFolderId,
            fileId: curr.driveFileId,
            lastSyncedAt: curr.lastSyncedAt,
            pendingSummaries: nextPending,
          });
        }
        showToast(t(`Regra ${label} removida.`, `Rule ${label} removed.`));
      },
    });
  };

  const handleApplyRulesNow = async (): Promise<number> => {
    if (!uid) return 0;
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
      const log = buildAgentLog(uid, {
        agent: 'ai-organizer',
        action: 'apply_keyword_rules',
        summary: t(
          `Regras de palavras-chave aplicadas em ${updated} nota(s).`,
          `Keyword rules applied to ${updated} note(s).`
        ),
        affectedCount: updated,
      });
      applyLocalMutation(
        (c) => ({
          notes: nextNotes,
          agentLogs: [log, ...c.agentLogs].slice(0, 50),
        }),
        t(`Regras aplicadas em ${updated} nota(s)`, `Rules applied to ${updated} note(s)`)
      );
      showToast(
        t(`${updated} nota(s) atualizada(s) localmente.`, `${updated} note(s) updated locally.`)
      );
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

  const handleApplyOrganization = async (
    plan: OrganizeResponse,
    selectedIds: Set<string>
  ) => {
    if (!uid) return;
    const curr = stateRef.current;
    let nextRules = curr.tagRules;
    for (const rule of plan.newTagRules) {
      nextRules = upsertTagRuleInList(nextRules, uid, rule).rules;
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
      const log = buildAgentLog(uid, {
        agent: 'ai-organizer',
        action: 'organize_notes_by_tags',
        summary: plan.summary,
        affectedCount: updatedCount + plan.newTagRules.length,
      });
      applyLocalMutation(
        (c) => ({
          notes: nextNotes,
          tagRules: nextRules,
          agentLogs: [log, ...c.agentLogs].slice(0, 50),
        }),
        t(
          `Auto-organização: ${updatedCount} nota(s) e ${plan.newTagRules.length} regra(s)`,
          `Auto-organize: ${updatedCount} note(s) and ${plan.newTagRules.length} rule(s)`
        )
      );
      showToast(
        t(
          `${updatedCount} nota(s) organizada(s). Salve no Google Drive para confirmar.`,
          `${updatedCount} note(s) organized. Save to Google Drive to confirm.`
        )
      );
    }
  };

  const handleAddQuickTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    const slug = normalizeTagSlug(quickTagInput);
    if (!slug) return;
    applyLocalMutation(
      (curr) => ({
        tagRules: upsertTagRuleInList(curr.tagRules, uid, {
          name: slug,
          description: t(`Notas classificadas sob #${slug}`, `Notes filed under #${slug}`),
          keywords: [],
          autoColor: 'default',
          autoPin: false,
        }).rules,
      }),
      t(`Nova tag #${slug}`, `New tag #${slug}`)
    );
    setQuickTagInput('');
    setAddingQuickTag(false);
    setActiveView('tag');
    setSelectedTag(slug);
    showToast(t(`Tag #${slug} criada.`, `Tag #${slug} created.`));
  };

  const handleRequestRefreshDrive = async () => {
    if (!uid) return;
    const token = await ensureDriveToken();
    if (!token) return;
    if (pendingSummaries.length > 0) {
      setConfirmRequest({
        title: t('Recarregar do Google Drive?', 'Reload from Google Drive?'),
        description: t(
          'Você tem alterações locais ainda não salvas no Google Drive. Recarregar agora substituirá essas alterações pela versão salva no Drive.',
          'You have local changes not yet saved to Google Drive. Reloading now will replace them with the version stored in Drive.'
        ),
        targetFile: `${DRIVE_FOLDER_NAME}/${DRIVE_WORKSPACE_FILENAME}`,
        items: pendingSummaries,
        confirmLabel: t('Descartar locais e recarregar', 'Discard local changes and reload'),
        destructive: true,
        onConfirm: async () => {
          await fetchFromDrive(uid, token, { forceOverwriteLocal: true });
          showToast(t('Notas recarregadas do Google Drive.', 'Notes reloaded from Google Drive.'));
        },
      });
    } else {
      await fetchFromDrive(uid, token, { forceOverwriteLocal: true });
      showToast(t('Notas atualizadas do Google Drive.', 'Notes refreshed from Google Drive.'));
    }
  };

  const handleSaveMarkdownToDrive = (titleLabel: string, notesList: Note[]) => {
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename = `mykeep-${titleLabel.toLowerCase().replace(/^#/, '')}-${dateSlug}`;
    setConfirmRequest({
      title: t('Salvar cópia Markdown no Google Drive?', 'Save Markdown copy to Google Drive?'),
      description: t(
        'Um novo arquivo Markdown legível será salvo na pasta MyKeep do seu Google Drive.',
        'A readable Markdown file will be saved inside the MyKeep folder in your Google Drive.'
      ),
      targetFile: `${DRIVE_FOLDER_NAME}/${filename}.md`,
      items: [
        t(
          `Incluir ${notesList.length} nota(s) de "${titleLabel}"`,
          `Include ${notesList.length} note(s) from "${titleLabel}"`
        ),
      ],
      confirmLabel: t('Salvar .md no Drive', 'Save .md to Drive'),
      destructive: false,
      onConfirm: async () => {
        const token = await ensureDriveToken();
        if (!token) return;
        try {
          const md = notesBundleToMarkdown(notesList, titleLabel, lang);
          const res = await saveMarkdownBackupToDrive(token, driveFolderId, filename, md);
          if (!driveFolderId) setDriveFolderId(res.folderId);
          showToast(
            t(
              `Arquivo ${filename}.md salvo na pasta MyKeep do Drive.`,
              `File ${filename}.md saved in your MyKeep Drive folder.`
            )
          );
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) {
            handleDriveAuthExpired();
            return;
          }
          showToast(
            err instanceof Error
              ? err.message
              : t(
                  'Erro ao salvar Markdown no Google Drive.',
                  'Failed to save Markdown to Google Drive.'
                )
          );
        }
      },
    });
  };

  const handleConfirmModalProceed = async () => {
    if (!confirmRequest) return;
    setConfirmBusy(true);
    try {
      await confirmRequest.onConfirm();
      setConfirmRequest(null);
    } finally {
      setConfirmBusy(false);
    }
  };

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

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] dark:bg-[#0E1116]">
        <div className="text-sm text-slate-500 dark:text-slate-400">
          {t('Carregando MyKeep...', 'Loading MyKeep...')}
        </div>
      </div>
    );
  }

  if (needsAuth || !user) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] dark:bg-[#0E1116] flex flex-col">
        <header className="flex items-center justify-between gap-6 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22]">
          <span className="text-lg font-bold tracking-tight font-display text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            MyKeep
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton variant="header" />
            {languageSwitcher}
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              title={t('Alternar tema', 'Toggle theme')}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] p-7 sm:p-9 space-y-6">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                <HardDrive className="w-4 h-4" />
                <span>
                  {t(
                    'Armazenamento direto no seu Google Drive',
                    'Stored directly in your Google Drive'
                  )}
                </span>
              </div>
              <h1
                className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-tight"
                style={{ textWrap: 'balance' }}
              >
                {t(
                  'Suas notas no estilo Keep, salvas no seu próprio Google Drive.',
                  'Your Keep-style notes, saved in your own Google Drive.'
                )}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t(
                  'Conecte sua conta Google para criar e editar notas, checklists e lembretes com cópia offline local, organização automática por tags e integração MCP para Claude e Antigravity.',
                  'Connect your Google account to create and edit notes, checklists, and reminders with local offline storage, automatic tag organization, and MCP integration for Claude and Antigravity.'
                )}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1116] p-4 space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {t('O que o acesso ao Google Drive faz:', 'What Google Drive access does:')}
              </p>
              <p>
                •{' '}
                {t('Acessa somente a pasta ', 'Accesses only the ')}
                <span className="font-mono text-slate-800 dark:text-slate-200">MyKeep</span>
                {t(
                  ' criada por este aplicativo no seu Drive.',
                  ' folder created by this app in your Drive.'
                )}
              </p>
              <p>
                •{' '}
                {t(
                  'Não lê nem altera nenhum outro arquivo pessoal do seu Google Drive.',
                  'Never reads or modifies any other personal files in your Google Drive.'
                )}
              </p>
              <p>
                •{' '}
                {t(
                  'Sempre pede confirmação antes de atualizar ou excluir arquivos no Drive.',
                  'Always asks for confirmation before updating or deleting files in Drive.'
                )}
              </p>
            </div>

            {authNotice && (
              <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                {authNotice}
              </p>
            )}

            <div className="pt-1">
              <GoogleSignInButton
                onClick={() => void handleLogin()}
                disabled={isLoggingIn}
                label={
                  isLoggingIn
                    ? t('Conectando ao Google Drive...', 'Connecting to Google Drive...')
                    : t('Entrar com Google', 'Sign in with Google')
                }
              />
            </div>
          </div>
        </main>
      </div>
    );
  }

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

  const untitledLabel = t('Sem título', 'Untitled');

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

        {/* Right: Drive Save + Organize + Utilities */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={requestSaveToDrive}
            disabled={isSavingDrive || !isOnline}
            title={t('Salvar alterações no Google Drive', 'Save changes to Google Drive')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              pendingSummaries.length > 0
                ? 'border-amber-500 bg-amber-500 text-slate-950 hover:bg-amber-400'
                : 'border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t('Salvar no Drive', 'Save to Drive')}</span>
            {pendingSummaries.length > 0 && (
              <span className="tabular-nums">({pendingSummaries.length})</span>
            )}
          </button>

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

          <button
            type="button"
            onClick={() => void handleLogout()}
            title={`${t('Sair', 'Sign out')} (${
              user.email || user.displayName || t('Conta', 'Account')
            })`}
            className="p-2 rounded-lg text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <OfflineIndicator
        isOnline={isOnline}
        pendingCount={pendingSummaries.length}
        isSavingDrive={isSavingDrive}
        justReconnected={justReconnected}
        onRequestSaveDrive={requestSaveToDrive}
      />

      {driveError && (
        <div className="border-b border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 sm:px-6 py-2 text-xs text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-center gap-3">
          <span>{driveError}</span>
          <button
            type="button"
            onClick={handleRequestRefreshDrive}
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

          {/* Google Drive Info + PWA Install + User Footer */}
          <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="px-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                  <HardDrive className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Google Drive
                </span>
                <button
                  type="button"
                  onClick={handleRequestRefreshDrive}
                  disabled={dataLoading || !isOnline}
                  title={t('Recarregar do Google Drive', 'Reload from Google Drive')}
                  className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-40"
                >
                  <RefreshCw className={`w-3 h-3 ${dataLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-snug">
                {lastSyncedAt
                  ? `${t('Último envio:', 'Last saved:')} ${new Date(
                      lastSyncedAt
                    ).toLocaleTimeString(locale, {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : t('Pasta MyKeep ainda não criada', 'MyKeep folder not created yet')}
              </p>
              {driveFolderId && (
                <a
                  href={`https://drive.google.com/drive/folders/${encodeURIComponent(driveFolderId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:underline"
                >
                  <FolderOpen className="w-3 h-3" />
                  {t('Abrir pasta MyKeep', 'Open MyKeep folder')}
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
            </div>

            <PWAInstallButton
              variant="sidebar"
              onInstalled={() =>
                showToast(
                  t('MyKeep instalado neste dispositivo!', 'MyKeep installed on this device!')
                )
              }
            />

            <div className="px-2 pt-1">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                {user.displayName || t('Usuário', 'User')}
              </p>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                {user.email}
              </p>
            </div>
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
                if (!uid) return;
                const slug = normalizeTagSlug(rule.name);
                applyLocalMutation(
                  (curr) => ({
                    tagRules: upsertTagRuleInList(curr.tagRules, uid, rule).rules,
                  }),
                  t(`Regra #${slug} atualizada`, `Rule #${slug} updated`)
                );
                showToast(t(`Regra #${slug} salva localmente.`, `Rule #${slug} saved locally.`));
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
                      <div className="flex items-center gap-4">
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => handleSaveMarkdownToDrive(viewTitle, filteredNotes)}
                          className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 font-medium whitespace-nowrap disabled:opacity-40"
                        >
                          <HardDrive className="w-3.5 h-3.5" />
                          {t('Salvar .md no Drive', 'Save .md to Drive')}
                        </button>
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
                      : t(
                          'Nenhuma nota salva na sua pasta MyKeep do Google Drive ainda.',
                          'No notes saved in your Google Drive MyKeep folder yet.'
                        )}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t(
                      'Crie sua primeira nota acima e depois clique em "Salvar no Drive" para gravar na pasta MyKeep do seu Google Drive.',
                      'Create your first note above and click "Save to Drive" to store it in your Google Drive MyKeep folder.'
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
                              onTogglePin={(n) =>
                                handleUpdateNote(
                                  n.id,
                                  { pinned: !n.pinned },
                                  !n.pinned
                                    ? t(
                                        `Fixou: "${n.title || untitledLabel}"`,
                                        `Pinned: "${n.title || untitledLabel}"`
                                      )
                                    : t(
                                        `Desfixou: "${n.title || untitledLabel}"`,
                                        `Unpinned: "${n.title || untitledLabel}"`
                                      )
                                )
                              }
                              onChangeColor={(n, c) =>
                                handleUpdateNote(
                                  n.id,
                                  { color: c },
                                  t(
                                    `Cor alterada em "${n.title || untitledLabel}"`,
                                    `Color updated on "${n.title || untitledLabel}"`
                                  )
                                )
                              }
                              onToggleArchive={(n) =>
                                handleUpdateNote(
                                  n.id,
                                  { archived: !n.archived, pinned: false },
                                  !n.archived
                                    ? t(
                                        `Arquivou: "${n.title || untitledLabel}"`,
                                        `Archived: "${n.title || untitledLabel}"`
                                      )
                                    : t(
                                        `Desarquivou: "${n.title || untitledLabel}"`,
                                        `Unarchived: "${n.title || untitledLabel}"`
                                      )
                                )
                              }
                              onTrash={(n) =>
                                handleUpdateNote(
                                  n.id,
                                  { trashed: true, pinned: false },
                                  t(
                                    `Moveu para a lixeira: "${n.title || untitledLabel}"`,
                                    `Moved to trash: "${n.title || untitledLabel}"`
                                  )
                                )
                              }
                              onRestore={(n) =>
                                handleUpdateNote(
                                  n.id,
                                  { trashed: false },
                                  t(
                                    `Restaurou: "${n.title || untitledLabel}"`,
                                    `Restored: "${n.title || untitledLabel}"`
                                  )
                                )
                              }
                              onDeleteForever={handleDeleteNoteForever}
                              onToggleCheckItem={(n, itemId) =>
                                handleUpdateNote(
                                  n.id,
                                  {
                                    checklist: n.checklist.map((c) =>
                                      c.id === itemId ? { ...c, done: !c.done } : c
                                    ),
                                  },
                                  t(
                                    `Checklist atualizado em "${n.title || untitledLabel}"`,
                                    `Checklist updated on "${n.title || untitledLabel}"`
                                  )
                                )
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
                              onTogglePin={(n) =>
                                handleUpdateNote(
                                  n.id,
                                  { pinned: !n.pinned },
                                  !n.pinned
                                    ? t(
                                        `Fixou: "${n.title || untitledLabel}"`,
                                        `Pinned: "${n.title || untitledLabel}"`
                                      )
                                    : t(
                                        `Desfixou: "${n.title || untitledLabel}"`,
                                        `Unpinned: "${n.title || untitledLabel}"`
                                      )
                                )
                              }
                              onChangeColor={(n, c) =>
                                handleUpdateNote(
                                  n.id,
                                  { color: c },
                                  t(
                                    `Cor alterada em "${n.title || untitledLabel}"`,
                                    `Color updated on "${n.title || untitledLabel}"`
                                  )
                                )
                              }
                              onToggleArchive={(n) =>
                                handleUpdateNote(
                                  n.id,
                                  { archived: !n.archived, pinned: false },
                                  !n.archived
                                    ? t(
                                        `Arquivou: "${n.title || untitledLabel}"`,
                                        `Archived: "${n.title || untitledLabel}"`
                                      )
                                    : t(
                                        `Desarquivou: "${n.title || untitledLabel}"`,
                                        `Unarchived: "${n.title || untitledLabel}"`
                                      )
                                )
                              }
                              onTrash={(n) =>
                                handleUpdateNote(
                                  n.id,
                                  { trashed: true, pinned: false },
                                  t(
                                    `Moveu para a lixeira: "${n.title || untitledLabel}"`,
                                    `Moved to trash: "${n.title || untitledLabel}"`
                                  )
                                )
                              }
                              onRestore={(n) =>
                                handleUpdateNote(
                                  n.id,
                                  { trashed: false },
                                  t(
                                    `Restaurou: "${n.title || untitledLabel}"`,
                                    `Restored: "${n.title || untitledLabel}"`
                                  )
                                )
                              }
                              onDeleteForever={handleDeleteNoteForever}
                              onToggleCheckItem={(n, itemId) =>
                                handleUpdateNote(
                                  n.id,
                                  {
                                    checklist: n.checklist.map((c) =>
                                      c.id === itemId ? { ...c, done: !c.done } : c
                                    ),
                                  },
                                  t(
                                    `Checklist atualizado em "${n.title || untitledLabel}"`,
                                    `Checklist updated on "${n.title || untitledLabel}"`
                                  )
                                )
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
          handleUpdateNote(
            noteId,
            patch,
            t(
              `Editou nota: "${patch.title || editingNote?.title || untitledLabel}"`,
              `Edited note: "${patch.title || editingNote?.title || untitledLabel}"`
            )
          );
        }}
        onTrash={async (note) => {
          handleUpdateNote(
            note.id,
            { trashed: true, pinned: false },
            t(
              `Moveu para a lixeira: "${note.title || untitledLabel}"`,
              `Moved to trash: "${note.title || untitledLabel}"`
            )
          );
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

      <DriveConfirmModal
        request={confirmRequest}
        busy={confirmBusy}
        onCancel={() => setConfirmRequest(null)}
        onConfirm={() => void handleConfirmModalProceed()}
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
