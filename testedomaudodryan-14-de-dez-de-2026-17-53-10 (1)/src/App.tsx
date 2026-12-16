import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Camera,
  Check,
  Clock,
  Cloud,
  Copy,
  Globe,
  HelpCircle,
  Inbox,
  KeyRound,
  Layers,
  LayoutGrid,
  Link2,
  Lock,
  LogOut,
  Mail,
  Menu,
  Monitor,
  RefreshCw,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  KANBAN_COLUMNS,
  getStatusLabel,
} from './constants';
import {
  AuthBootstrapStatus,
  CreatePiecePayload,
  Piece,
  PieceStatus,
  PublicFormConfig,
  PublicRequestRecord,
  TeamMember,
  UpdatePieceDetailsPayload,
  WorkspaceSettings,
} from './types';
import { applyAppearanceToDocument } from './utils/appearance';
import {
  getPendingCompletionPieces,
  getPendingConfirmationPieces,
  hasEmailLogType,
} from './utils/email';
import {
  AppSection,
  canAccessClientFormFromApp,
  canAccessSection,
  canCreateInternalRequests,
  canManageGmailDispatches,
  canSubmitAgencyPiece,
  formatFullPtBrDate,
  formatTimeShort,
  getDefaultSectionForMember,
  getShareableOrigin,
  isAdminMember,
  isMemberInvolved,
  isPieceOverdue,
  isTurnOfMember,
  sanitizeExternalUrl,
} from './utils/workflow';
import {
  authFetch,
  clearAuthToken,
  getAuthToken,
  setAuthToken,
} from './services/authSession';
import {
  clearGmailAccessToken,
  getCurrentFirebaseIdToken,
  getCurrentGmailSession,
  getGmailAccessToken,
  logoutGmail,
  signInWithGmail,
  signInWithGoogleCloud,
  subscribeGmailAuthState,
  type GmailSession,
} from './services/gmailAuth';
import { testFirestoreConnection } from './services/firebaseClient';
import {
  fetchCloudPublicFormConfig,
  fetchPendingPublicRequests,
  loadCloudWorkspaceSnapshot,
  markPublicRequestImported,
  saveCloudWorkspaceSnapshot,
  submitPublicRequestToCloud,
  subscribePendingPublicRequests,
  type CloudWorkspaceSnapshot,
} from './services/cloudSync';
import { PieceCard } from './components/PieceCard';
import { PieceDetailModal } from './components/PieceDetailModal';
import { NewPieceModal } from './components/NewPieceModal';
import { AgencyPortalView } from './components/AgencyPortalView';
import { DesignQueueView } from './components/DesignQueueView';
import { ControlDashboard } from './components/ControlDashboard';
import { HelpModal } from './components/HelpModal';
import { SettingsView } from './components/SettingsView';
import { ClientRequestForm } from './components/ClientRequestForm';
import { MemberAvatar } from './components/MemberAvatar';
import { AvatarEditModal } from './components/AvatarEditModal';
import { HeroBanner } from './components/HeroBanner';
import { HeroBannerEditorModal } from './components/HeroBannerEditorModal';
import { GmailModuleView } from './components/GmailModuleView';
import {
  GmailConfirmSendModal,
  type GmailSendQueueItem,
} from './components/GmailConfirmSendModal';
import { LoginView } from './components/LoginView';
import { ChangePasswordModal } from './components/ChangePasswordModal';

type OriginFilter = 'todos' | 'marketing' | 'agencia';

function isFormRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return (
    params.get('form') === 'solicitar' ||
    window.location.pathname === '/solicitar'
  );
}

function getInitialPortalMode(): 'agencia' | 'design' | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const p = params.get('portal');
  if (p === 'agencia' || p === 'design') return p;
  return null;
}

const WORKSPACE_SETTINGS_BACKUP_KEY = 'zaaz_saved_workspace_settings_v1';

function readSavedSettingsBackup(): WorkspaceSettings | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(WORKSPACE_SETTINGS_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspaceSettings;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.members)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSavedSettingsBackup(next: WorkspaceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      WORKSPACE_SETTINGS_BACKUP_KEY,
      JSON.stringify(next)
    );
  } catch {
    // Fallback if large base64 banners/avatars exceed localStorage quota
    try {
      const compact: WorkspaceSettings = {
        ...next,
        logoDataUrl:
          next.logoDataUrl && next.logoDataUrl.length <= 250_000
            ? next.logoDataUrl
            : undefined,
        heroBanners: (next.heroBanners || [])
          .map((b) =>
            b.imageDataUrl.length <= 250_000
              ? b
              : { ...b, imageDataUrl: '' }
          )
          .filter((b) => b.imageDataUrl),
        members: (next.members || []).map((m) =>
          m.avatarUrl && m.avatarUrl.length <= 150_000
            ? m
            : { ...m, avatarUrl: undefined }
        ),
      };
      window.localStorage.setItem(
        WORKSPACE_SETTINGS_BACKUP_KEY,
        JSON.stringify(compact)
      );
    } catch {
      // Ignore if storage is disabled/full
    }
  }
}

export default function App() {
  const [authUser, setAuthUser] = useState<TeamMember | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthBootstrapStatus | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [publicFormConfig, setPublicFormConfig] =
    useState<PublicFormConfig | null>(null);
  const [sseConnected, setSseConnected] = useState(false);

  const [pieces, setPieces] = useState<Piece[]>([]);
  const [settings, setSettings] = useState<WorkspaceSettings>(
    DEFAULT_WORKSPACE_SETTINGS
  );
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(new Date().toISOString());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasRestoredBackupRef = useRef(false);
  const hasBootCloudRestoredRef = useRef(false);
  const autoSendingKeysRef = useRef<Set<string>>(new Set());
  const ingestingRequestsRef = useRef(false);

  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'error'
  >('idle');
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | undefined>(
    undefined
  );
  const [cloudSyncError, setCloudSyncError] = useState<string | undefined>(
    undefined
  );
  const [cloudLoginBusy, setCloudLoginBusy] = useState(false);

  const [isExternalFormRoute] = useState<boolean>(() => isFormRoute());
  const [portalParam] = useState<'agencia' | 'design' | null>(() => getInitialPortalMode());
  const [previewingForm, setPreviewingForm] = useState(false);
  const [copiedFormLink, setCopiedFormLink] = useState(false);

  const [section, setSection] = useState<AppSection>(() => {
    if (portalParam === 'agencia') return 'agencia';
    if (portalParam === 'design') return 'design';
    return 'painel';
  });
  const [originFilter, setOriginFilter] = useState<OriginFilter>('marketing');
  const [memberFilter, setMemberFilter] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCanceled, setShowCanceled] = useState(false);
  const [onlyMyPending, setOnlyMyPending] = useState(false);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [mobileColumnKey, setMobileColumnKey] = useState<PieceStatus>('aguardando_aprovacao');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [newModalMode, setNewModalMode] = useState<
    'request_design' | 'standalone_approval' | 'agency_submission' | null
  >(null);
  const [showHelp, setShowHelp] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [showBannerEditor, setShowBannerEditor] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [gmailSession, setGmailSession] = useState<GmailSession>(() =>
    getCurrentGmailSession()
  );
  const [gmailConfirmItems, setGmailConfirmItems] = useState<
    GmailSendQueueItem[] | null
  >(null);

  const appUrl = useMemo(() => {
    return getShareableOrigin();
  }, []);

  const formUrl = useMemo(() => {
    const origin = getShareableOrigin();
    return origin ? `${origin}/?form=solicitar` : '/?form=solicitar';
  }, []);

  const agencyPortalUrl = useMemo(() => {
    const origin = getShareableOrigin();
    return origin ? `${origin}/?portal=agencia` : '/?portal=agencia';
  }, []);

  const designPortalUrl = useMemo(() => {
    const origin = getShareableOrigin();
    return origin ? `${origin}/?portal=design` : '/?portal=design';
  }, []);

  const teamMembers = settings.members;
  const internalApprovers = useMemo(
    () => teamMembers.filter((m) => m.role === 'aprovador'),
    [teamMembers]
  );

  const activeUser: TeamMember = useMemo(() => {
    if (authUser) {
      return teamMembers.find((m) => m.id === authUser.id) ?? authUser;
    }
    return teamMembers[0] ?? DEFAULT_WORKSPACE_SETTINGS.members[0];
  }, [authUser, teamMembers]);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as AuthBootstrapStatus;
        const backup = readSavedSettingsBackup();
        const hasManualBackup = Boolean(backup && (backup.configRevision ?? 0) > 0);
        const backupAdmin = hasManualBackup
          ? backup?.members?.find((m) => Boolean(m.isAdmin))
          : undefined;

        setAuthStatus(
          hasManualBackup && backup
            ? {
                ...data,
                suggestedAdminName: backupAdmin?.name || data.suggestedAdminName,
                suggestedAdminUsername:
                  backupAdmin?.username || data.suggestedAdminUsername,
                companyName: backup.companyName || data.companyName,
                brandWordmark: backup.brandWordmark || data.brandWordmark,
                panelTitle: backup.panelTitle || data.panelTitle,
                internalSectorName:
                  backup.internalSectorName || data.internalSectorName,
                websiteUrl: backup.websiteUrl ?? data.websiteUrl,
                brandPrimaryColor:
                  backup.brandPrimaryColor || data.brandPrimaryColor,
                brandAccentColor:
                  backup.brandAccentColor || data.brandAccentColor,
                logoDataUrl: backup.logoDataUrl ?? data.logoDataUrl,
                heroBanners: backup.heroBanners ?? data.heroBanners,
                heroBannerIntervalSec:
                  backup.heroBannerIntervalSec ?? data.heroBannerIntervalSec,
                appearance: backup.appearance ?? data.appearance,
              }
            : data
        );
        if (!getAuthToken()) {
          const sourceBrand = hasManualBackup && backup ? backup : data;
          setSettings((prev) => ({
            ...prev,
            companyName: sourceBrand.companyName,
            brandWordmark: sourceBrand.brandWordmark,
            panelTitle: sourceBrand.panelTitle,
            internalSectorName: sourceBrand.internalSectorName,
            websiteUrl: sourceBrand.websiteUrl,
            brandPrimaryColor: sourceBrand.brandPrimaryColor,
            brandAccentColor: sourceBrand.brandAccentColor,
            logoDataUrl: sourceBrand.logoDataUrl,
            heroBanners: sourceBrand.heroBanners,
            heroBannerIntervalSec: sourceBrand.heroBannerIntervalSec,
            appearance: sourceBrand.appearance ?? prev.appearance,
          }));
        }
      }
    } catch {
      // Keep error state if offline
    } finally {
      setAuthChecking(false);
    }
  }, []);

  const handleSessionExpired = useCallback(() => {
    clearAuthToken();
    setAuthUser(null);
    setPieces([]);
    setSseConnected(false);
    setSelectedPieceId(null);
    setShowChangePasswordModal(false);
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  useEffect(() => {
    void testFirestoreConnection();

    if (isExternalFormRoute) {
      let active = true;
      Promise.all([
        fetch('/api/public/form-config')
          .then((res) => (res.ok ? res.json() : null))
          .catch(() => null),
        fetchCloudPublicFormConfig().catch(() => null),
      ])
        .then(
          ([serverData, cloudConfig]: [
            { config?: PublicFormConfig; configRevision?: number } | null,
            PublicFormConfig | null,
          ]) => {
            if (!active) return;
            if (cloudConfig) {
              setPublicFormConfig(cloudConfig);
            } else if (serverData?.config) {
              setPublicFormConfig(serverData.config);
            }
          }
        )
        .finally(() => {
          if (active) setAuthChecking(false);
        });
      return () => {
        active = false;
      };
    }

    void fetchAuthStatus();
  }, [isExternalFormRoute, fetchAuthStatus]);

  useEffect(() => {
    if (!authUser) return;
    if (!canAccessSection(activeUser, section, settings)) {
      const fallback = getDefaultSectionForMember(activeUser, settings);
      if (fallback !== section) {
        setSection(fallback);
      }
    }
  }, [authUser, activeUser, section, settings]);

  useEffect(() => {
    if (isExternalFormRoute && publicFormConfig) {
      document.title = `${publicFormConfig.companyName} · ${publicFormConfig.formTitle}`;
      return;
    }
    document.title =
      isExternalFormRoute || previewingForm
        ? `${settings.companyName} · ${settings.formTitle}`
        : `${settings.companyName} · ${settings.panelTitle}`;
  }, [
    settings.companyName,
    settings.panelTitle,
    settings.formTitle,
    isExternalFormRoute,
    previewingForm,
    publicFormConfig,
  ]);

  useEffect(() => {
    const activeAppearance = isExternalFormRoute
      ? publicFormConfig?.appearance ?? settings.appearance
      : !authUser
        ? authStatus?.appearance ?? settings.appearance
        : settings.appearance;
    const primary = isExternalFormRoute
      ? publicFormConfig?.brandPrimaryColor ?? settings.brandPrimaryColor
      : !authUser
        ? authStatus?.brandPrimaryColor ?? settings.brandPrimaryColor
        : settings.brandPrimaryColor;
    const accent = isExternalFormRoute
      ? publicFormConfig?.brandAccentColor ?? settings.brandAccentColor
      : !authUser
        ? authStatus?.brandAccentColor ?? settings.brandAccentColor
        : settings.brandAccentColor;

    applyAppearanceToDocument(activeAppearance, primary, accent);
  }, [
    isExternalFormRoute,
    publicFormConfig,
    authUser,
    authStatus,
    settings.appearance,
    settings.brandPrimaryColor,
    settings.brandAccentColor,
  ]);

  const fetchPieces = useCallback(
    async (silent = false) => {
      if (!getAuthToken()) return;
      if (!silent) setIsRefreshing(true);
      try {
        const res = await authFetch('/api/pieces');
        if (res.status === 401) {
          handleSessionExpired();
          return;
        }
        if (!res.ok) throw new Error('Falha ao carregar peças do servidor.');
        const data = (await res.json()) as {
          pieces: Piece[];
          settings?: WorkspaceSettings;
          syncedAt: string;
        };
        setPieces(data.pieces);
        if (data.settings) {
          const matchedSelf = authUser
            ? data.settings.members.find((m) => m.id === authUser.id)
            : undefined;
          if (matchedSelf) {
            setAuthUser((prev) =>
              prev
                ? {
                    ...matchedSelf,
                    mustChangePassword: Boolean(
                      matchedSelf.mustChangePassword ?? prev.mustChangePassword
                    ),
                  }
                : matchedSelf
            );
          }

          const backup = readSavedSettingsBackup();
          const serverRev = data.settings.configRevision ?? 0;
          const backupRev = backup?.configRevision ?? 0;
          const backupIsNewer =
            Boolean(matchedSelf?.isAdmin) &&
            Boolean(backup) &&
            (backupRev > serverRev ||
              (backupRev === serverRev &&
                Boolean(backup?.settingsUpdatedAt) &&
                (!data.settings.settingsUpdatedAt ||
                  backup!.settingsUpdatedAt! > data.settings.settingsUpdatedAt)));

          if (!hasRestoredBackupRef.current && backupIsNewer && backup && matchedSelf) {
            let reconciledMembers = backup.members || [];
            let reconciledApprovers = backup.defaultExternalApproverIds;

            if (!reconciledMembers.some((m) => m.id === matchedSelf.id)) {
              const oldAdminIdx = reconciledMembers.findIndex((m) => Boolean(m.isAdmin));
              if (oldAdminIdx !== -1) {
                const oldAdminId = reconciledMembers[oldAdminIdx].id;
                reconciledMembers = reconciledMembers.map((m, idx) =>
                  idx === oldAdminIdx ? { ...m, id: matchedSelf.id } : m
                );
                if (Array.isArray(reconciledApprovers)) {
                  reconciledApprovers = reconciledApprovers.map((id) =>
                    id === oldAdminId ? matchedSelf.id : id
                  );
                }
              }
            }

            const restored: WorkspaceSettings = {
              ...data.settings,
              ...backup,
              members: reconciledMembers,
              defaultExternalApproverIds:
                reconciledApprovers ?? data.settings.defaultExternalApproverIds,
              statusLabels: {
                ...data.settings.statusLabels,
                ...(backup.statusLabels || {}),
              },
              gmailAutomation: backup.gmailAutomation ?? data.settings.gmailAutomation,
              corporateEmailDomains:
                backup.corporateEmailDomains ?? data.settings.corporateEmailDomains,
              heroBanners: backup.heroBanners ?? data.settings.heroBanners,
              heroBannerIntervalSec:
                backup.heroBannerIntervalSec ?? data.settings.heroBannerIntervalSec,
              appearance: backup.appearance ?? data.settings.appearance,
            };

            setSettings(restored);

            try {
              const syncRes = await authFetch('/api/settings', {
                method: 'PUT',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(restored),
              });
              if (syncRes.ok) {
                hasRestoredBackupRef.current = true;
                const syncData = (await syncRes.json()) as {
                  settings?: WorkspaceSettings;
                  pieces?: Piece[];
                };
                if (syncData.settings) {
                  setSettings(syncData.settings);
                  writeSavedSettingsBackup(syncData.settings);
                }
                if (syncData.pieces) {
                  setPieces(syncData.pieces);
                }
              }
            } catch {
              // Keep restored client settings even if server sync fails transiently
            }
          } else {
            setSettings(data.settings);
            const serverMatchesOrNewer =
              serverRev > 0 &&
              (backupRev === 0 ||
                serverRev > backupRev ||
                (serverRev === backupRev &&
                  (!backup?.settingsUpdatedAt ||
                    (data.settings.settingsUpdatedAt || '') >=
                      backup.settingsUpdatedAt)));
            if (serverMatchesOrNewer) {
              writeSavedSettingsBackup(data.settings);
            }
          }
        }
        setLastSyncedAt(data.syncedAt || new Date().toISOString());
        setLoadError('');
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'Erro de conexão com o servidor.'
        );
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [authUser, handleSessionExpired]
  );

  useEffect(() => {
    if (!authUser || isExternalFormRoute || !getAuthToken()) {
      setSseConnected(false);
      return;
    }

    let cancelled = false;
    let es: EventSource | null = null;

    const connectSse = async () => {
      try {
        const res = await authFetch('/api/auth/sse-ticket');
        if (!res.ok || cancelled) return;
        const { ticket } = (await res.json()) as { ticket?: string };
        if (!ticket || cancelled) return;

        es = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}`);
        es.addEventListener('connected', () => {
          if (!cancelled) setSseConnected(true);
        });
        es.addEventListener('pieces-updated', () => {
          if (!cancelled) void fetchPieces(true);
        });
        es.onerror = () => {
          if (!cancelled) setSseConnected(false);
        };
      } catch {
        if (!cancelled) setSseConnected(false);
      }
    };

    void connectSse();
    return () => {
      cancelled = true;
      setSseConnected(false);
      if (es) es.close();
    };
  }, [authUser?.id, isExternalFormRoute, fetchPieces]);

  useEffect(() => {
    return subscribeGmailAuthState((session, rawUser) => {
      setGmailSession(session);
      if (!rawUser) {
        hasBootCloudRestoredRef.current = false;
        return;
      }
      if (
        !rawUser.emailVerified ||
        isExternalFormRoute ||
        hasBootCloudRestoredRef.current
      ) {
        return;
      }
      hasBootCloudRestoredRef.current = true;
      void (async () => {
        try {
          const [idToken, snapshot] = await Promise.all([
            rawUser.getIdToken(),
            loadCloudWorkspaceSnapshot({ includePrivateVault: true }),
          ]);
          if (!idToken || !snapshot) return;
          const res = await fetch('/api/cloud/restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              firebaseIdToken: idToken,
              snapshot,
              issueSession: false,
              force: false,
            }),
          });
          if (!res.ok) return;
          const data = (await res.json()) as {
            restored?: boolean;
            settings?: WorkspaceSettings;
          };
          if (data.settings) {
            writeSavedSettingsBackup(data.settings);
          }
          setCloudSyncStatus('synced');
          setCloudLastSyncedAt(new Date().toISOString());
          if (data.restored) {
            if (getAuthToken()) {
              await fetchPieces(true);
            } else {
              await fetchAuthStatus();
            }
          }
        } catch {
          // Keep local flow usable if cloud hydration is unavailable
        }
      })();
    });
  }, [fetchAuthStatus, fetchPieces, isExternalFormRoute]);

  const ingestPublicRequestsBatch = useCallback(
    async (items: PublicRequestRecord[], pushAfter = true) => {
      if (!items.length || !getAuthToken() || ingestingRequestsRef.current) return;
      ingestingRequestsRef.current = true;
      try {
        const res = await authFetch('/api/cloud/ingest-public-requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requests: items }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          importedCount?: number;
          importedMap?: Record<string, string>;
        };
        const importedMap = data.importedMap || {};
        for (const [reqId, pieceId] of Object.entries(importedMap)) {
          await markPublicRequestImported(reqId, pieceId).catch(() => {});
        }
        if ((data.importedCount || 0) > 0) {
          await fetchPieces(true);
          if (pushAfter && getCurrentGmailSession().user?.email) {
            const actorEmail = getCurrentGmailSession().user?.email || '';
            const exportRes = await authFetch('/api/cloud/export').catch(() => null);
            if (exportRes?.ok && actorEmail) {
              const snapshot = (await exportRes.json()) as CloudWorkspaceSnapshot;
              await saveCloudWorkspaceSnapshot({
                actorEmail,
                isAdmin: isAdminMember(activeUser),
                snapshot,
                syncSettingsAndAssets: false,
                syncPieces: true,
              }).catch(() => {});
            }
          }
        }
      } finally {
        ingestingRequestsRef.current = false;
      }
    },
    [activeUser, fetchPieces]
  );

  useEffect(() => {
    const gmailEmail = gmailSession.user?.email;
    const authUid = authUser?.id;
    if (!authUid || !gmailEmail || isExternalFormRoute) return;

    return subscribePendingPublicRequests(
      (items) => {
        if (items.length > 0) {
          void ingestPublicRequestsBatch(items, true);
        }
      },
      () => {
        // Ignore transient permission errors before workspace finishes initializing
      }
    );
  }, [authUser?.id, gmailSession.user?.email, isExternalFormRoute, ingestPublicRequestsBatch]);

  const selectedPiece = useMemo(
    () => pieces.find((p) => p.id === selectedPieceId) ?? null,
    [pieces, selectedPieceId]
  );

  const myPendingCount = useMemo(
    () => pieces.filter((p) => isTurnOfMember(p, activeUser)).length,
    [pieces, activeUser]
  );

  const agencyActionCount = useMemo(
    () =>
      pieces.filter(
        (p) =>
          p.status === 'aguardando_agencia' ||
          (p.origin === 'agencia' && p.status !== 'concluido' && p.status !== 'cancelado')
      ).length,
    [pieces]
  );

  const designQueueCount = useMemo(
    () =>
      pieces.filter(
        (p) =>
          (p.status === 'pedido_design' || p.status === 'ajustes_pedidos') &&
          p.origin === 'marketing'
      ).length,
    [pieces]
  );

  const pendingConfirmations = useMemo(
    () => getPendingConfirmationPieces(pieces),
    [pieces]
  );

  const pendingCompletions = useMemo(
    () => getPendingCompletionPieces(pieces),
    [pieces]
  );

  const pendingEmailCount =
    pendingConfirmations.length + pendingCompletions.length;

  const accessiblePiecesForSearch = useMemo(() => {
    if (activeUser.role === 'agencia' && !activeUser.isAdmin) {
      return pieces.filter(
        (p) =>
          p.origin === 'agencia' ||
          p.status === 'aguardando_agencia' ||
          p.requiresAgencyApproval
      );
    }
    if (activeUser.role === 'design' && !activeUser.isAdmin) {
      return pieces.filter((p) => p.origin === 'marketing');
    }
    return pieces;
  }, [pieces, activeUser]);

  const filteredPieces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return pieces.filter((p) => {
      if (!showCanceled && p.status === 'cancelado') return false;

      if (originFilter === 'marketing' && p.origin !== 'marketing') return false;
      if (originFilter === 'agencia' && p.origin !== 'agencia') return false;

      if (memberFilter !== 'todos' && originFilter !== 'agencia') {
        if (!isMemberInvolved(p, memberFilter)) return false;
      }

      if (onlyMyPending && !isTurnOfMember(p, activeUser)) return false;
      if (onlyOverdue && !isPieceOverdue(p, settings.warningDaysThreshold)) return false;

      if (q) {
        const hay = `${p.title} ${p.protocol} #${p.number} ${p.requesterName} ${
          p.clientDepartment || ''
        } ${p.channel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    pieces,
    showCanceled,
    originFilter,
    memberFilter,
    onlyMyPending,
    onlyOverdue,
    activeUser,
    searchQuery,
    settings.warningDaysThreshold,
  ]);

  const kpiScopePieces = useMemo(() => {
    return pieces.filter((p) => {
      if (p.status === 'cancelado') return false;
      if (originFilter === 'marketing' && p.origin !== 'marketing') return false;
      if (originFilter === 'agencia' && p.origin !== 'agencia') return false;
      if (memberFilter !== 'todos' && originFilter !== 'agencia') {
        if (!isMemberInvolved(p, memberFilter)) return false;
      }
      return true;
    });
  }, [pieces, originFilter, memberFilter]);

  const kpis = useMemo(() => {
    return {
      pedidosDesign: kpiScopePieces.filter((p) => p.status === 'pedido_design').length,
      aguardandoAprovacao: kpiScopePieces.filter((p) => p.status === 'aguardando_aprovacao')
        .length,
      ajustesPedidos: kpiScopePieces.filter((p) => p.status === 'ajustes_pedidos').length,
      aprovados: kpiScopePieces.filter((p) => p.status === 'aprovado').length,
      concluidos: kpiScopePieces.filter((p) => p.status === 'concluido').length,
      atrasados: kpiScopePieces.filter((p) =>
        isPieceOverdue(p, settings.warningDaysThreshold)
      ).length,
    };
  }, [kpiScopePieces, settings.warningDaysThreshold]);

  const pushServerStateToCloud = useCallback(
    async (
      opts: { syncSettings: boolean; syncPieces: boolean },
      throwOnError = false
    ) => {
      const actorEmail = getCurrentGmailSession().user?.email || '';
      if (!actorEmail || !getAuthToken()) return;

      const currentIsAdmin = isAdminMember(activeUser);
      if (!currentIsAdmin && !opts.syncPieces) return;

      setCloudSyncStatus('syncing');
      setCloudSyncError(undefined);
      try {
        let snapshot: CloudWorkspaceSnapshot;
        if (currentIsAdmin) {
          const res = await authFetch('/api/cloud/export');
          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(
              errJson.error || 'Erro ao exportar dados para backup na nuvem.'
            );
          }
          snapshot = (await res.json()) as CloudWorkspaceSnapshot;
        } else {
          const res = await authFetch('/api/pieces');
          if (!res.ok) throw new Error('Erro ao ler pedidos para sincronização.');
          const data = (await res.json()) as {
            pieces: Piece[];
            settings?: WorkspaceSettings;
          };
          const maxNum = (data.pieces || []).reduce(
            (max, p) => Math.max(max, p.number || 0),
            0
          );
          snapshot = {
            nextNumber: Math.max(1, maxNum + 1),
            settings: data.settings || settings,
            pieces: data.pieces || [],
            credentials: {},
          };
        }

        await saveCloudWorkspaceSnapshot({
          actorEmail,
          isAdmin: currentIsAdmin,
          snapshot,
          syncSettingsAndAssets: opts.syncSettings && currentIsAdmin,
          syncPieces: opts.syncPieces,
        });
        setCloudSyncStatus('synced');
        setCloudLastSyncedAt(new Date().toISOString());
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Erro ao gravar backup na nuvem.';
        setCloudSyncStatus('error');
        setCloudSyncError(msg);
        if (throwOnError) {
          throw err;
        }
      }
    },
    [activeUser, settings]
  );

  const handleSaveSettings = async (next: WorkspaceSettings) => {
    const res = await authFetch('/api/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(next),
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao salvar configurações.');
    setSettings(data.settings);
    writeSavedSettingsBackup(data.settings);
    if (data.pieces) setPieces(data.pieces);
    if (authUser) {
      const updatedSelf = data.settings.members.find(
        (m: TeamMember) => m.id === authUser.id
      );
      if (updatedSelf) {
        setAuthUser(updatedSelf);
      } else {
        handleSessionExpired();
      }
    }
    if (
      memberFilter !== 'todos' &&
      !data.settings.members.some((m: TeamMember) => m.id === memberFilter)
    ) {
      setMemberFilter('todos');
    }
    void pushServerStateToCloud({ syncSettings: true, syncPieces: true });
  };

  const handleSaveAvatar = async (memberId: string, avatarUrl?: string) => {
    const res = await authFetch(`/api/members/${memberId}/avatar`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ avatarUrl: avatarUrl || '' }),
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao salvar foto de perfil.');
    if (data.settings) {
      setSettings(data.settings);
      writeSavedSettingsBackup(data.settings);
      void pushServerStateToCloud({ syncSettings: true, syncPieces: false });
    }
  };

  const handleResetPieces = async () => {
    const res = await authFetch('/api/pieces/reset', {
      method: 'POST',
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao zerar solicitações.');
    setPieces(data.pieces || []);
    setSelectedPieceId(null);
    setLastSyncedAt(new Date().toISOString());
    void pushServerStateToCloud({ syncSettings: true, syncPieces: true });
  };

  const dispatchSingleGmailItem = useCallback(
    async (
      piece: Piece,
      type: 'confirmation' | 'completion',
      includeAttachment: boolean,
      auto: boolean
    ): Promise<Piece | null> => {
      const token = getGmailAccessToken();
      if (!token) {
        throw new Error(
          'Conecte sua conta Google (Gmail) para autorizar o envio.'
        );
      }

      const res = await authFetch('/api/gmail/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-gmail-access-token': token,
        },
        body: JSON.stringify({
          pieceId: piece.id,
          type,
          recipientEmail: piece.requesterEmail,
          sentByEmail: gmailSession.user?.email,
          includeAttachment,
          auto,
        }),
      });
      const data = (await res.json()) as { piece?: Piece; error?: string };
      if (!res.ok) {
        if (res.status === 401) {
          const msg = String(data.error || '').toLowerCase();
          if (msg.includes('gmail') || msg.includes('google')) {
            clearGmailAccessToken();
            setGmailSession(getCurrentGmailSession());
          } else {
            handleSessionExpired();
          }
        }
        throw new Error(data.error || 'Erro ao enviar e-mail via Gmail.');
      }
      return data.piece ?? null;
    },
    [gmailSession.user?.email, handleSessionExpired]
  );

  const maybePromptCompletionEmail = useCallback(
    (piece?: Piece) => {
      if (!piece || !piece.requesterEmail) return;
      if (piece.status !== 'concluido') return;
      if (hasEmailLogType(piece, 'completion')) return;
      const auto = settings.gmailAutomation;
      if (auto?.enabled === false || auto?.sendOnComplete === false) return;

      const token = getGmailAccessToken();
      const sendKey = `${piece.id}:completion`;
      if (
        token &&
        gmailSession.user &&
        canManageGmailDispatches(activeUser) &&
        !autoSendingKeysRef.current.has(sendKey)
      ) {
        autoSendingKeysRef.current.add(sendKey);
        void dispatchSingleGmailItem(piece, 'completion', true, true)
          .then(async () => {
            await fetchPieces(true);
            void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
          })
          .catch(() => {
            autoSendingKeysRef.current.delete(sendKey);
            setGmailConfirmItems([{ piece, type: 'completion' }]);
          });
        return;
      }

      setGmailConfirmItems([{ piece, type: 'completion' }]);
    },
    [
      activeUser,
      dispatchSingleGmailItem,
      fetchPieces,
      gmailSession.user,
      pushServerStateToCloud,
      settings.gmailAutomation,
    ]
  );

  const handleConnectGmail = async () => {
    const { session } = await signInWithGmail();
    setGmailSession(session);
  };

  const handleDisconnectGmail = async () => {
    await logoutGmail();
    setGmailSession(getCurrentGmailSession());
  };

  const handleSendGmailItems = async (
    items: GmailSendQueueItem[],
    includeAttachment: boolean
  ) => {
    const token = getGmailAccessToken();
    if (!token) {
      throw new Error(
        'Conecte sua conta Google (Gmail) para autorizar o envio.'
      );
    }

    for (const item of items) {
      await dispatchSingleGmailItem(
        item.piece,
        item.type,
        includeAttachment,
        false
      );
    }

    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
  };

  // Automatic background Gmail dispatch for incoming client requests and completed pieces
  useEffect(() => {
    if (!authUser || isExternalFormRoute) return;
    if (!canManageGmailDispatches(activeUser)) return;
    const auto = settings.gmailAutomation;
    if (auto?.enabled === false) return;
    const token = getGmailAccessToken();
    if (!token || !gmailSession.user || !gmailSession.hasAccessToken) return;

    const queue: Array<{ piece: Piece; type: 'confirmation' | 'completion' }> = [];

    if (auto?.sendOnCreate !== false) {
      for (const piece of pendingConfirmations) {
        const key = `${piece.id}:confirmation`;
        if (!autoSendingKeysRef.current.has(key)) {
          queue.push({ piece, type: 'confirmation' });
        }
      }
    }

    if (auto?.sendOnComplete !== false) {
      for (const piece of pendingCompletions) {
        const key = `${piece.id}:completion`;
        if (!autoSendingKeysRef.current.has(key)) {
          queue.push({ piece, type: 'completion' });
        }
      }
    }

    if (queue.length === 0) return;

    let cancelled = false;
    for (const item of queue) {
      autoSendingKeysRef.current.add(`${item.piece.id}:${item.type}`);
    }

    void (async () => {
      let dispatchedAny = false;
      for (const item of queue) {
        if (cancelled || !getGmailAccessToken()) break;
        try {
          await dispatchSingleGmailItem(
            item.piece,
            item.type,
            item.type === 'completion',
            true
          );
          dispatchedAny = true;
        } catch {
          // Stop batch if token expired; keep key guarded unless token was cleared
          if (!getGmailAccessToken()) {
            autoSendingKeysRef.current.delete(`${item.piece.id}:${item.type}`);
            break;
          }
        }
      }
      if (!cancelled && dispatchedAny) {
        await fetchPieces(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeUser,
    authUser,
    dispatchSingleGmailItem,
    fetchPieces,
    gmailSession.hasAccessToken,
    gmailSession.user,
    isExternalFormRoute,
    pendingCompletions,
    pendingConfirmations,
    settings.gmailAutomation,
  ]);

  const handleCreatePiece = async (payload: CreatePiecePayload): Promise<Piece> => {
    const isClientPortal = payload.initialMode === 'client_portal';
    const isUnauthenticatedClientPortal = isClientPortal && !getAuthToken();
    const externalRequestId = isClientPortal
      ? payload.externalRequestId ||
        `pubreq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      : undefined;
    const finalPayload: CreatePiecePayload = externalRequestId
      ? { ...payload, externalRequestId }
      : payload;

    let createdPiece: Piece | null = null;
    let serverError: Error | null = null;

    try {
      const res = await (isUnauthenticatedClientPortal ? fetch : authFetch)(
        '/api/pieces',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(finalPayload),
        }
      );
      const data = (await res.json()) as { piece?: Piece; error?: string };
      if (res.status === 401 && !isUnauthenticatedClientPortal) {
        handleSessionExpired();
        throw new Error(data.error || 'Sessão expirada.');
      }
      if (!res.ok || !data.piece) {
        throw new Error(data.error || 'Erro ao criar solicitação.');
      }
      createdPiece = data.piece;
    } catch (err) {
      serverError = err instanceof Error ? err : new Error('Erro ao criar solicitação.');
      if (!isClientPortal || !isExternalFormRoute) {
        throw serverError;
      }
    }

    if (isClientPortal && externalRequestId) {
      try {
        await submitPublicRequestToCloud({
          id: externalRequestId,
          payload: finalPayload,
          protocol: createdPiece?.protocol,
        });
      } catch (cloudErr) {
        if (!createdPiece) {
          throw serverError || (cloudErr instanceof Error ? cloudErr : new Error('Erro ao enviar solicitação.'));
        }
      }
    }

    if (!createdPiece) {
      const fallbackNum = Math.floor(Date.now() % 100000);
      const nowIso = new Date().toISOString();
      createdPiece = {
        id: externalRequestId || `piece-${fallbackNum}`,
        number: fallbackNum,
        protocol: `MKT-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`,
        title: finalPayload.title,
        format: finalPayload.format,
        channel: finalPayload.channel,
        dimensions: finalPayload.dimensions,
        origin: 'marketing',
        requesterId: 'cliente_interno',
        requesterName: finalPayload.requesterCustomName || 'Cliente Interno',
        requesterEmail: finalPayload.requesterEmail,
        clientDepartment: finalPayload.clientDepartment,
        isUrgent: Boolean(finalPayload.isUrgent),
        urgencyReason: finalPayload.urgencyReason,
        status: 'pedido_design',
        currentVersion: 1,
        dueDate: finalPayload.dueDate,
        createdAt: nowIso,
        updatedAt: nowIso,
        briefing: finalPayload.briefing,
        copyText: finalPayload.copyText,
        approvalChain: [],
        currentApproverIndex: 0,
        requiresAgencyApproval: false,
        versions: [],
        history: [],
        designSyncedAt: nowIso,
        externalRequestId,
      };
    }

    const autoCreateEmailEnabled =
      Boolean(createdPiece.requesterEmail) &&
      settings.gmailAutomation?.enabled !== false &&
      settings.gmailAutomation?.sendOnCreate !== false;

    const hasAuthorizedGmail =
      Boolean(getAuthToken()) &&
      Boolean(getGmailAccessToken()) &&
      Boolean(gmailSession.user) &&
      canManageGmailDispatches(activeUser);

    if (autoCreateEmailEnabled && hasAuthorizedGmail) {
      const key = `${createdPiece.id}:confirmation`;
      if (!autoSendingKeysRef.current.has(key)) {
        autoSendingKeysRef.current.add(key);
        try {
          const updated = await dispatchSingleGmailItem(
            createdPiece,
            'confirmation',
            false,
            true
          );
          if (updated) {
            createdPiece = updated;
          }
        } catch {
          autoSendingKeysRef.current.delete(key);
          if (payload.initialMode !== 'client_portal') {
            setGmailConfirmItems([{ piece: createdPiece, type: 'confirmation' }]);
          }
        }
      }
    } else if (autoCreateEmailEnabled && payload.initialMode !== 'client_portal') {
      setGmailConfirmItems([{ piece: createdPiece, type: 'confirmation' }]);
    }

    if (getAuthToken()) {
      await fetchPieces(true);
      void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
    }

    return createdPiece;
  };

  const handleReassignDesigner = async (pieceId: string, designerId: string) => {
    const res = await authFetch(`/api/pieces/${pieceId}/designer`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ designerId }),
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao reatribuir designer.');
    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
  };

  const handleApprove = async (pieceId: string, note?: string) => {
    const res = await authFetch(`/api/pieces/${pieceId}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    const data = (await res.json()) as { piece?: Piece; error?: string };
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao aprovar.');
    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
    maybePromptCompletionEmail(data.piece);
  };

  const handleRequestAdjustments = async (pieceId: string, note: string) => {
    const res = await authFetch(`/api/pieces/${pieceId}/adjustments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao pedir ajustes.');
    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
  };

  const handleDesignAction = async (
    pieceId: string,
    mode: 'start_production' | 'deliver_version' | 'complete',
    notes?: string,
    fileUrl?: string,
    previewImage?: string
  ) => {
    const res = await authFetch(`/api/pieces/${pieceId}/design-deliver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode,
        notes,
        fileUrl,
        previewImage,
      }),
    });
    const data = (await res.json()) as { piece?: Piece; error?: string };
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao atualizar entrega.');
    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
    if (mode === 'complete') {
      maybePromptCompletionEmail(data.piece);
    }
  };

  const handleStatusChange = async (
    pieceId: string,
    statusTo: PieceStatus,
    detail?: string
  ) => {
    const res = await authFetch(`/api/pieces/${pieceId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statusTo, detail }),
    });
    const data = (await res.json()) as { piece?: Piece; error?: string };
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao alterar status.');
    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
    if (statusTo === 'concluido') {
      maybePromptCompletionEmail(data.piece);
    }
  };

  const handleAddComment = async (pieceId: string, message: string) => {
    const res = await authFetch(`/api/pieces/${pieceId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao comentar.');
    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
  };

  const handleUpdatePieceDetails = async (
    pieceId: string,
    patch: UpdatePieceDetailsPayload
  ) => {
    const res = await authFetch(`/api/pieces/${pieceId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao salvar alterações da peça.');
    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
  };

  const handleDeletePiece = async (pieceId: string) => {
    const res = await authFetch(`/api/pieces/${pieceId}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || 'Erro ao excluir solicitação.');
    setSelectedPieceId(null);
    await fetchPieces(true);
    void pushServerStateToCloud({ syncSettings: false, syncPieces: true });
  };

  const handleChangeOwnPassword = async (
    currentPassword: string | undefined,
    newPassword: string
  ) => {
    const res = await authFetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (res.status === 401 && !currentPassword) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Erro ao atualizar a senha.');
    }
    if (data.token) {
      setAuthToken(data.token);
    }
    if (data.member) {
      setAuthUser({ ...data.member, mustChangePassword: false });
    }
    if (data.settings) {
      setSettings(data.settings);
      writeSavedSettingsBackup(data.settings);
      void pushServerStateToCloud({ syncSettings: true, syncPieces: false });
    }
  };

  const handleAdminSetPassword = async (
    memberId: string,
    newPassword: string,
    mustChangePassword: boolean
  ) => {
    const res = await authFetch('/api/auth/admin/set-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberId, newPassword, mustChangePassword }),
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Erro ao definir senha do usuário.');
    }
    if (data.settings) {
      setSettings(data.settings);
      writeSavedSettingsBackup(data.settings);
      void pushServerStateToCloud({ syncSettings: true, syncPieces: false });
    }
  };

  const handleAdminGenerateRecoveryCode = async (memberId: string) => {
    const res = await authFetch('/api/auth/admin/recovery-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberId }),
    });
    const data = await res.json();
    if (res.status === 401) {
      handleSessionExpired();
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Erro ao gerar código de recuperação.');
    }
    if (data.settings) {
      setSettings(data.settings);
      writeSavedSettingsBackup(data.settings);
      void pushServerStateToCloud({ syncSettings: true, syncPieces: false });
    }
    return {
      recoveryCode: data.recoveryCode as string,
      expiresAt: data.expiresAt as string,
    };
  };

  const handleAuthenticated = useCallback(
    (payload: {
      token: string;
      member: TeamMember;
      settings: WorkspaceSettings;
      mustChangePassword?: boolean;
    }) => {
      setAuthToken(payload.token);
      const nextMember: TeamMember = {
        ...payload.member,
        mustChangePassword: Boolean(
          payload.mustChangePassword ?? payload.member.mustChangePassword
        ),
      };
      setAuthUser(nextMember);
      setSettings(payload.settings);
      setOnlyMyPending(false);
      setOriginFilter(nextMember.role === 'agencia' ? 'agencia' : 'marketing');
      setMemberFilter(
        nextMember.role === 'aprovador' ? nextMember.id : 'todos'
      );
      if (
        portalParam &&
        canAccessSection(nextMember, portalParam, payload.settings)
      ) {
        setSection(portalParam);
      } else {
        setSection(getDefaultSectionForMember(nextMember, payload.settings));
      }
      setLoading(true);
      void fetchPieces(false);
    },
    [fetchPieces, portalParam]
  );

  const handleGoogleCloudLogin = async () => {
    setCloudLoginBusy(true);
    setCloudSyncError(undefined);
    const prevBootRestored = hasBootCloudRestoredRef.current;
    hasBootCloudRestoredRef.current = true;
    try {
      const { user, idToken, session } = await signInWithGoogleCloud();
      setGmailSession(session);
      if (!user.emailVerified) {
        throw new Error(
          'Sua conta Google precisa estar com o e-mail verificado.'
        );
      }

      const snapshot = await loadCloudWorkspaceSnapshot({
        includePrivateVault: true,
      });

      const res = await fetch('/api/cloud/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseIdToken: idToken,
          snapshot: snapshot || undefined,
          issueSession: true,
          force: false,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        token?: string;
        member?: TeamMember;
        settings?: WorkspaceSettings;
        pieces?: Piece[];
      };
      if (!res.ok || !data.token || !data.member || !data.settings) {
        throw new Error(data.error || 'Falha ao autenticar com o Google.');
      }

      hasBootCloudRestoredRef.current = true;
      writeSavedSettingsBackup(data.settings);
      handleAuthenticated({
        token: data.token,
        member: data.member,
        settings: data.settings,
      });
      setCloudSyncStatus('synced');
      setCloudLastSyncedAt(new Date().toISOString());

      // Seed cloud immediately if cloud was empty and logged-in user is ADM
      if (!snapshot && data.member.isAdmin) {
        const exportRes = await fetch('/api/cloud/export', {
          headers: { Authorization: `Bearer ${data.token}` },
        });
        if (exportRes.ok) {
          const freshSnapshot = (await exportRes.json()) as CloudWorkspaceSnapshot;
          await saveCloudWorkspaceSnapshot({
            actorEmail: user.email || '',
            isAdmin: true,
            snapshot: freshSnapshot,
            syncSettingsAndAssets: true,
            syncPieces: true,
          });
        }
      }
    } catch (err) {
      hasBootCloudRestoredRef.current = prevBootRestored;
      throw err;
    } finally {
      setCloudLoginBusy(false);
    }
  };

  const handleConnectCloud = async () => {
    setCloudSyncStatus('syncing');
    setCloudSyncError(undefined);
    const prevBootRestored = hasBootCloudRestoredRef.current;
    hasBootCloudRestoredRef.current = true;
    try {
      const { user, idToken, session } = await signInWithGoogleCloud();
      setGmailSession(session);
      if (!user.emailVerified) {
        throw new Error('Sua conta Google precisa estar com o e-mail verificado.');
      }

      const snapshot = await loadCloudWorkspaceSnapshot({
        includePrivateVault: true,
      });

      if (snapshot) {
        const restoreRes = await fetch('/api/cloud/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firebaseIdToken: idToken,
            snapshot,
            issueSession: false,
            force: false,
          }),
        });
        if (restoreRes.ok) {
          const restoreData = (await restoreRes.json()) as {
            restored?: boolean;
            settings?: WorkspaceSettings;
            pieces?: Piece[];
          };
          if (restoreData.restored) {
            if (restoreData.settings) {
              setSettings(restoreData.settings);
              writeSavedSettingsBackup(restoreData.settings);
            }
            if (restoreData.pieces) {
              setPieces(restoreData.pieces);
            }
          }
        }
      }

      const pendingPublic = await fetchPendingPublicRequests().catch(() => []);
      if (pendingPublic.length > 0 && getAuthToken()) {
        await ingestPublicRequestsBatch(pendingPublic, false);
      }

      await pushServerStateToCloud({ syncSettings: true, syncPieces: true }, true);
    } catch (err) {
      hasBootCloudRestoredRef.current = prevBootRestored;
      const msg =
        err instanceof Error ? err.message : 'Erro ao conectar conta Google.';
      setCloudSyncStatus('error');
      setCloudSyncError(msg);
      throw err;
    }
  };

  const handleSyncToCloudNow = async () => {
    const pendingPublic = await fetchPendingPublicRequests().catch(() => []);
    if (pendingPublic.length > 0 && getAuthToken()) {
      await ingestPublicRequestsBatch(pendingPublic, false);
    }
    await pushServerStateToCloud({ syncSettings: true, syncPieces: true }, true);
  };

  const handleRestoreFromCloudNow = async () => {
    setCloudSyncStatus('syncing');
    setCloudSyncError(undefined);
    try {
      const idToken = await getCurrentFirebaseIdToken();
      if (!idToken) {
        throw new Error('Conecte sua conta Google antes de restaurar da nuvem.');
      }
      const snapshot = await loadCloudWorkspaceSnapshot({
        includePrivateVault: true,
      });
      if (!snapshot) {
        throw new Error('Nenhum backup salvo na nuvem foi encontrado ainda.');
      }
      const res = await fetch('/api/cloud/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseIdToken: idToken,
          snapshot,
          issueSession: false,
          force: true,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        settings?: WorkspaceSettings;
        pieces?: Piece[];
      };
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao restaurar backup da nuvem.');
      }
      if (data.settings) {
        setSettings(data.settings);
        writeSavedSettingsBackup(data.settings);
        if (authUser) {
          const self = data.settings.members.find((m) => m.id === authUser.id);
          if (self) setAuthUser(self);
        }
      }
      if (data.pieces) {
        setPieces(data.pieces);
      }
      setCloudSyncStatus('synced');
      setCloudLastSyncedAt(new Date().toISOString());
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao restaurar da nuvem.';
      setCloudSyncStatus('error');
      setCloudSyncError(msg);
      throw err;
    }
  };

  const handleLogout = async () => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    clearAuthToken();
    setAuthUser(null);
    setPieces([]);
    setSseConnected(false);
    setSelectedPieceId(null);
    setNewModalMode(null);
    setShowAvatarModal(false);
    setShowBannerEditor(false);
    setShowChangePasswordModal(false);
    setMobileMenuOpen(false);
    await fetchAuthStatus();
  };

  const handleCopyFormLink = async () => {
    try {
      await navigator.clipboard.writeText(formUrl);
      setCopiedFormLink(true);
      setTimeout(() => setCopiedFormLink(false), 2500);
    } catch {
      setSection('configuracoes');
    }
  };

  const todayFormatted = useMemo(() => formatFullPtBrDate(new Date()), []);
  const safeWebsiteUrl = useMemo(
    () => sanitizeExternalUrl(settings.websiteUrl),
    [settings.websiteUrl]
  );
  const isAdm = isAdminMember(activeUser);
  const canSeePanel = canAccessSection(activeUser, 'painel', settings);
  const canSeeAgency = canAccessSection(activeUser, 'agencia', settings);
  const canSeeDesign = canAccessSection(activeUser, 'design', settings);
  const canSeeControl = canAccessSection(activeUser, 'controle', settings);
  const canSeeEmail =
    canAccessSection(activeUser, 'email', settings) &&
    canManageGmailDispatches(activeUser);
  const canSeeSettings = canAccessSection(activeUser, 'configuracoes', settings);
  const canUseClientFormLink = canAccessClientFormFromApp(activeUser);
  const canCreateInternal = canCreateInternalRequests(activeUser);
  const canSubmitAgency = canSubmitAgencyPiece(activeUser, settings);
  const agencyAccessBlockedForAgencyUser =
    activeUser.role === 'agencia' && settings.agencyAccessEnabled === false;

  // Dedicated standalone request form for internal company clients
  if (isExternalFormRoute || previewingForm) {
    if (isExternalFormRoute && authChecking && !publicFormConfig) {
      return (
        <div className="min-h-screen bg-[#F4F5FA] flex items-center justify-center p-6 text-xs font-semibold text-slate-600">
          Carregando formulário de solicitações...
        </div>
      );
    }
    return (
      <ClientRequestForm
        settings={
          isExternalFormRoute && publicFormConfig ? publicFormConfig : settings
        }
        isPreview={previewingForm}
        onExitPreview={() => setPreviewingForm(false)}
        onSubmitPiece={handleCreatePiece}
      />
    );
  }

  // Authenticated gate: Login screen restricted to authorized Communication / Design / Agency users
  if (!authUser) {
    if (authChecking || !authStatus) {
      return (
        <div className="min-h-screen bg-[#F7F7FA] flex items-center justify-center p-6">
          <div className="bg-white rounded-2xl border border-slate-200 px-6 py-5 shadow-sm flex items-center gap-3 text-xs font-semibold text-slate-700">
            <RefreshCw className="w-4 h-4 animate-spin text-[#EA1D2C]" />
            <span>Verificando credenciais de acesso...</span>
          </div>
        </div>
      );
    }
    return (
      <LoginView
        status={authStatus}
        portalHint={portalParam}
        formUrl={formUrl}
        cloudSyncing={cloudLoginBusy}
        onAuthenticated={handleAuthenticated}
        onGoogleCloudLogin={handleGoogleCloudLogin}
        onOpenClientForm={() => setPreviewingForm(true)}
      />
    );
  }

  const displayBrand =
    settings.brandWordmark?.trim() &&
    !/comunicação|marca/i.test(settings.brandWordmark)
      ? settings.brandWordmark.trim()
      : 'Aprova';

  const sectionSubtitle =
    section === 'agencia'
      ? `Painel da ${settings.agencyShortName}`
      : section === 'design'
        ? `Fila da ${settings.designTeamName}`
        : section === 'controle'
          ? 'Relatórios & Controle'
          : section === 'email'
            ? 'E-mail & Gmail'
            : section === 'configuracoes'
              ? 'Configurações Gerais'
              : 'Aprovação de Peças';

  const headerTitle =
    section === 'painel'
      ? `Comunicação & ${settings.internalSectorName}`
      : section === 'agencia'
        ? `Painel da ${settings.agencyName}`
        : section === 'design'
          ? `Fila Integrada – ${settings.designTeamName}`
          : section === 'controle'
            ? `${settings.designTeamName} · Controle & Relatórios`
            : section === 'email'
              ? 'E-mail & Gmail · Disparos Automáticos'
              : 'Configurações Gerais';

  const getColumnIcon = (key: PieceStatus, className = 'w-4 h-4') => {
    switch (key) {
      case 'pedido_design':
        return <Inbox className={className} />;
      case 'em_producao':
      case 'ajustes_pedidos':
        return <Layers className={className} />;
      case 'aguardando_aprovacao':
      case 'aguardando_agencia':
        return <Clock className={className} />;
      case 'aprovado':
      case 'concluido':
        return <Check className={className} />;
      default:
        return <Inbox className={className} />;
    }
  };

  return (
    <div
      style={{ backgroundColor: 'var(--app-bg)', color: 'var(--body-color)' }}
      className="min-h-screen flex flex-col lg:flex-row"
    >
      {/* Desktop Sidebar */}
      <aside
        style={{
          backgroundColor: 'var(--sidebar-bg)',
          color: 'var(--sidebar-text)',
          borderColor: 'var(--sidebar-border)',
        }}
        className="hidden lg:flex lg:w-[244px] lg:flex-col lg:fixed lg:inset-y-0 border-r z-30"
      >
        <div className="px-5 py-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 select-none">
            <div className="w-9 h-9 rounded-xl bg-[#006B4E] flex items-center justify-center shadow-sm shrink-0">
              <Layers className="w-4.5 h-4.5 text-white" />
            </div>
            <span className="font-display text-xl font-bold tracking-tight text-slate-900">
              {displayBrand}
              <span className="text-[#059669]">.</span>
            </span>
          </div>
          {canSeeSettings && (
            <button
              type="button"
              onClick={() => setSection('configuracoes')}
              title="Configurações gerais (ADM)"
              aria-label="Configurações gerais"
              style={{ color: 'var(--sidebar-muted)' }}
              className="p-1.5 rounded-lg hover:bg-[var(--sidebar-hover)] transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto" aria-label="Navegação principal">
          <p
            style={{ color: 'var(--sidebar-muted)' }}
            className="px-3 pb-1.5 text-[11px] font-semibold"
          >
            Área de trabalho
          </p>

          {canSeePanel && (
            <button
              type="button"
              onClick={() => setSection('painel')}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] transition-colors whitespace-nowrap ${
                section === 'painel'
                  ? 'bg-[#E7F6EF] text-[#006B4E] font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <LayoutGrid className="w-4 h-4 shrink-0" />
                <span>Aprovação de Peças</span>
              </span>
              {myPendingCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-mono tabular-nums ${
                    section === 'painel'
                      ? 'bg-[#006B4E] text-white font-bold'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {myPendingCount}
                </span>
              )}
            </button>
          )}

          {canSeeAgency && (
            <button
              type="button"
              onClick={() => setSection('agencia')}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] transition-colors whitespace-nowrap ${
                section === 'agencia'
                  ? 'bg-[#E7F6EF] text-[#006B4E] font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Layers className="w-4 h-4 shrink-0" />
                <span className="truncate">Painel da {settings.agencyShortName}</span>
              </span>
              {agencyActionCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-mono tabular-nums ${
                    section === 'agencia'
                      ? 'bg-[#006B4E] text-white font-bold'
                      : 'bg-[#EAF7F1] text-[#006B4E]'
                  }`}
                >
                  {agencyActionCount}
                </span>
              )}
            </button>
          )}

          {canSeeDesign && (
            <button
              type="button"
              onClick={() => setSection('design')}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] transition-colors whitespace-nowrap ${
                section === 'design'
                  ? 'bg-[#E7F6EF] text-[#006B4E] font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Monitor className="w-4 h-4 shrink-0" />
                <span className="truncate">Fila da {settings.designTeamName}</span>
              </span>
              {designQueueCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-mono tabular-nums ${
                    section === 'design'
                      ? 'bg-[#006B4E] text-white font-bold'
                      : 'bg-[#EAF7F1] text-[#006B4E]'
                  }`}
                >
                  {designQueueCount}
                </span>
              )}
            </button>
          )}

          {canSeeControl && (
            <button
              type="button"
              onClick={() => setSection('controle')}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] transition-colors whitespace-nowrap ${
                section === 'controle'
                  ? 'bg-[#E7F6EF] text-[#006B4E] font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <BarChart3 className="w-4 h-4 shrink-0" />
                <span className="truncate">Relatórios &amp; Controle</span>
              </span>
            </button>
          )}

          {canSeeEmail && (
            <button
              type="button"
              onClick={() => setSection('email')}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] transition-colors whitespace-nowrap ${
                section === 'email'
                  ? 'bg-[#E7F6EF] text-[#006B4E] font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Mail className="w-4 h-4 shrink-0" />
                <span className="truncate">E-mail &amp; Gmail</span>
              </span>
              {pendingEmailCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-mono tabular-nums ${
                    section === 'email'
                      ? 'bg-[#006B4E] text-white font-bold'
                      : 'bg-[#EAF7F1] text-[#006B4E] font-bold'
                  }`}
                >
                  {pendingEmailCount}
                </span>
              )}
            </button>
          )}

          {(canUseClientFormLink || canSeeSettings) && (
            <div
              style={{ borderColor: 'var(--sidebar-border)' }}
              className="pt-3 mt-3 border-t space-y-1"
            >
              {canUseClientFormLink && (
                <button
                  type="button"
                  onClick={() => setPreviewingForm(true)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-medium text-[#006B4E] bg-[#F2FAF6] hover:bg-[#E5F4ED] transition-colors whitespace-nowrap"
                >
                  <Link2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">Formulário Clientes</span>
                </button>
              )}

              {canSeeSettings && (
                <button
                  type="button"
                  onClick={() => setSection('configuracoes')}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] transition-colors whitespace-nowrap ${
                    section === 'configuracoes'
                      ? 'bg-[#E7F6EF] text-[#006B4E] font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                  }`}
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span>Configurações (ADM)</span>
                </button>
              )}
            </div>
          )}
        </nav>

        {/* Authenticated User Footer Controls */}
        <div
          style={{ borderColor: 'var(--sidebar-border)' }}
          className="p-3.5 border-t space-y-2"
        >
          <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#F5FBF8] border border-[#E2ECE7]">
            <div className="flex items-center gap-2 min-w-0">
              <MemberAvatar member={activeUser} size="sm" shape="circle" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">
                  {activeUser.shortName}
                </p>
                <p className="text-[10.5px] text-slate-500 truncate">
                  {isAdm ? 'ADM' : activeUser.sector}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAvatarModal(true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 text-[11px] font-semibold text-slate-700 shrink-0 transition-colors"
              title="Alterar minha foto de perfil"
            >
              <Camera className="w-3 h-3 text-[#059669]" />
              <span>Foto</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setShowChangePasswordModal(true)}
              className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl text-[11px] font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-700 transition-colors"
            >
              <KeyRound className="w-3 h-3 text-[#059669] shrink-0" />
              <span className="truncate">Minha senha</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl text-[11px] font-semibold bg-rose-50/70 hover:bg-rose-100 border border-rose-200/70 text-rose-700 transition-colors"
            >
              <LogOut className="w-3 h-3 shrink-0" />
              <span className="truncate">Sair</span>
            </button>
          </div>

          {safeWebsiteUrl && (
            <div className="flex items-center justify-end pt-0.5">
              <a
                href={safeWebsiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#006B4E] hover:underline truncate"
              >
                <Globe className="w-3 h-3 shrink-0" />
                <span>Site oficial</span>
              </a>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Slide-Over Menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white h-full p-5 flex flex-col justify-between shadow-xl overflow-y-auto">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5 select-none">
                  <div className="w-8 h-8 rounded-xl bg-[#006B4E] flex items-center justify-center shadow-sm shrink-0">
                    <Layers className="w-4 h-4 text-white" />
                  </div>
                  <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                    {displayBrand}
                    <span className="text-[#059669]">.</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
                  aria-label="Fechar menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-400 px-2">Área de trabalho</p>
                {[
                  { id: 'painel' as const, label: 'Aprovação de Peças', count: myPendingCount },
                  {
                    id: 'agencia' as const,
                    label: `Painel da ${settings.agencyShortName}`,
                    count: agencyActionCount,
                  },
                  {
                    id: 'design' as const,
                    label: `Fila da ${settings.designTeamName}`,
                    count: designQueueCount,
                  },
                  {
                    id: 'controle' as const,
                    label: 'Relatórios & Controle',
                    count: undefined,
                  },
                  ...(canSeeEmail
                    ? [
                        {
                          id: 'email' as const,
                          label: 'E-mail & Gmail',
                          count: pendingEmailCount > 0 ? pendingEmailCount : undefined,
                        },
                      ]
                    : []),
                  {
                    id: 'configuracoes' as const,
                    label: 'Configurações (ADM)',
                    count: undefined,
                  },
                ]
                  .filter((item) => canAccessSection(activeUser, item.id, settings))
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm ${
                        section === item.id
                          ? 'bg-[#E7F6EF] text-[#006B4E] font-semibold'
                          : 'text-slate-700 hover:bg-slate-100 font-medium'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.count !== undefined && item.count > 0 && (
                        <span className="text-xs font-mono tabular-nums">{item.count}</span>
                      )}
                    </button>
                  ))}

                {canUseClientFormLink && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setPreviewingForm(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-semibold text-[#006B4E] bg-[#EAF7F1]"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>Abrir Formulário de Clientes</span>
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setShowAvatarModal(true);
                  }}
                  className="w-full flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MemberAvatar member={activeUser} size="sm" shape="circle" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-800 truncate block">
                        {activeUser.shortName}
                      </span>
                      <span className="text-[10.5px] text-slate-500 block">
                        {isAdm ? 'ADM' : activeUser.sector}
                      </span>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-[#059669] shrink-0">
                    Alterar foto
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setShowChangePasswordModal(true);
                  }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#059669]" />
                  Alterar minha senha
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sair / Trocar conta
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 py-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowHelp(true);
                }}
                className="inline-flex items-center gap-2 text-xs font-medium text-slate-600"
              >
                <HelpCircle className="w-4 h-4" />
                Ajuda
              </button>
              {safeWebsiteUrl && (
                <a
                  href={safeWebsiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#006B4E]"
                >
                  <Globe className="w-3.5 h-3.5" />
                  Site oficial
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-[244px] flex flex-col min-w-0 pb-20 lg:pb-10">
        {/* Top Bar */}
        <header
          style={{
            backgroundColor: 'var(--header-bg)',
            borderColor: 'var(--card-border)',
          }}
          className="sticky top-0 z-20 backdrop-blur-md border-b px-4 sm:px-7 py-3.5"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-white border border-slate-200 text-slate-700 shrink-0"
                aria-label="Abrir menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1
                  style={{ color: 'var(--title-color)' }}
                  className="font-display text-base sm:text-[17px] font-bold truncate"
                >
                  {headerTitle}
                </h1>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 truncate">
                  <span className="truncate">{settings.companyName}</span>
                  <span>/</span>
                  <span className="truncate">{sectionSubtitle}</span>
                  {canSeeSettings && section !== 'configuracoes' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => setSection('configuracoes')}
                        className="text-[11px] font-semibold text-[#006B4E] hover:underline whitespace-nowrap shrink-0"
                      >
                        Configurar app
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {canUseClientFormLink && (
                <button
                  type="button"
                  onClick={handleCopyFormLink}
                  className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200/80 hover:border-emerald-300 rounded-xl text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors"
                  title={formUrl}
                >
                  {copiedFormLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Link copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#059669]" />
                      <span>Copiar link</span>
                    </>
                  )}
                </button>
              )}

              <div className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200/80 rounded-xl text-xs font-medium text-slate-600 whitespace-nowrap">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>{todayFormatted}</span>
              </div>

              <button
                type="button"
                onClick={() => fetchPieces(false)}
                className="p-2 bg-white border border-slate-200/80 rounded-xl text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-colors"
                aria-label="Atualizar dados"
                title="Sincronizar painel"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setShowAvatarModal(true)}
                title="Clique para alterar sua foto de perfil"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#EAF7F1] border border-[#D2EFE1] text-xs font-semibold text-[#006B4E] whitespace-nowrap"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    sseConnected ? 'bg-[#059669]' : 'bg-emerald-600'
                  }`}
                />
                <span>{activeUser.shortName}</span>
                <span className="hidden sm:inline text-[#059669]/80 font-normal">
                  · {formatTimeShort(lastSyncedAt)}
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 px-4 sm:px-7 pt-5 space-y-5 max-w-[1600px] w-full mx-auto">
          {section !== 'configuracoes' && !agencyAccessBlockedForAgencyUser && (
            <HeroBanner
              activeUser={activeUser}
              settings={settings}
              pieces={accessiblePiecesForSearch}
              myPendingCount={myPendingCount}
              onlyMyPending={onlyMyPending}
              canSeePanel={canSeePanel}
              canCreateInternal={canCreateInternal}
              canSubmitAgency={canSubmitAgency}
              canUseClientFormLink={canUseClientFormLink}
              isAdm={isAdm}
              sseConnected={sseConnected}
              onTogglePending={() => {
                setSection('painel');
                setOriginFilter('todos');
                setMemberFilter('todos');
                setOnlyMyPending((prev) => !prev);
              }}
              onOpenNewModal={(mode) => setNewModalMode(mode)}
              onPreviewForm={() => setPreviewingForm(true)}
              onEditMyAvatar={() => setShowAvatarModal(true)}
              onOpenBannerEditor={() => setShowBannerEditor(true)}
              onSelectPiece={(piece) => setSelectedPieceId(piece.id)}
            />
          )}

          {loadError && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => fetchPieces()}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {isAdm && !gmailSession.user && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-amber-950">
                <Cloud className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  <strong>Salvamento permanente na nuvem disponível:</strong> conecte sua conta Google de ADM para garantir que suas configurações, usuários, senhas e banners nunca se percam em futuras atualizações.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  void handleConnectCloud().catch(() => {});
                }}
                disabled={cloudSyncStatus === 'syncing'}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>
                  {cloudSyncStatus === 'syncing'
                    ? 'Conectando...'
                    : 'Ativar backup na nuvem'}
                </span>
              </button>
            </div>
          )}

          {canSeeEmail && section !== 'email' && section !== 'configuracoes' && pendingEmailCount > 0 && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-emerald-950">
                <Mail className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  Existem <strong>{pendingEmailCount}</strong> envio(s) pendente(s) no Gmail (
                  {pendingConfirmations.length} confirmação(ões) e{' '}
                  {pendingCompletions.length} peça(s) concluída(s)).
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setGmailConfirmItems([
                      ...pendingConfirmations.map((piece) => ({
                        piece,
                        type: 'confirmation' as const,
                      })),
                      ...pendingCompletions.map((piece) => ({
                        piece,
                        type: 'completion' as const,
                      })),
                    ])
                  }
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap"
                >
                  Revisar e disparar via Gmail
                </button>
                <button
                  type="button"
                  onClick={() => setSection('email')}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-100/50 transition-colors whitespace-nowrap"
                >
                  Abrir módulo Gmail
                </button>
              </div>
            </div>
          )}

          {agencyAccessBlockedForAgencyUser ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-8 max-w-xl mx-auto text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Acesso da {settings.agencyName} desativado temporariamente
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                O administrador da {settings.companyName} desabilitou o acesso externo ao painel da agência no momento. Solicite a liberação à equipe de {settings.internalSectorName}.
              </p>
            </div>
          ) : section === 'configuracoes' ? (
            loading ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                Carregando configurações salvas...
              </div>
            ) : (
              <SettingsView
                settings={settings}
                activeUser={activeUser}
                appUrl={appUrl}
                formUrl={formUrl}
                agencyPortalUrl={agencyPortalUrl}
                designPortalUrl={designPortalUrl}
                piecesCount={pieces.length}
                onSaveSettings={handleSaveSettings}
                onResetPieces={handleResetPieces}
                onAdminSetPassword={handleAdminSetPassword}
                onAdminGenerateRecoveryCode={handleAdminGenerateRecoveryCode}
                onPreviewForm={() => setPreviewingForm(true)}
                onOpenBannerEditor={() => setShowBannerEditor(true)}
                cloudUserEmail={gmailSession.user?.email || undefined}
                cloudSyncStatus={cloudSyncStatus}
                cloudLastSyncedAt={cloudLastSyncedAt}
                cloudSyncError={cloudSyncError}
                onConnectCloud={handleConnectCloud}
                onSyncToCloudNow={handleSyncToCloudNow}
                onRestoreFromCloudNow={handleRestoreFromCloudNow}
              />
            )
          ) : section === 'email' && canSeeEmail ? (
            <GmailModuleView
              pieces={pieces}
              settings={settings}
              activeUser={activeUser}
              gmailSession={gmailSession}
              onConnectGmail={handleConnectGmail}
              onDisconnectGmail={handleDisconnectGmail}
              onRequestSend={(items) => setGmailConfirmItems(items)}
              onSaveSettings={handleSaveSettings}
              onSelectPiece={(p) => setSelectedPieceId(p.id)}
            />
          ) : section === 'agencia' ? (
            <AgencyPortalView
              pieces={pieces}
              activeUser={activeUser}
              settings={settings}
              onSelectPiece={(p) => setSelectedPieceId(p.id)}
              onOpenAgencySubmit={() => setNewModalMode('agency_submission')}
              onQuickApproveAgency={(id) =>
                handleApprove(
                  id,
                  `Peça validada diretamente no Painel da ${settings.agencyShortName}.`
                )
              }
            />
          ) : section === 'design' ? (
            <DesignQueueView
              pieces={pieces}
              activeUser={activeUser}
              settings={settings}
              onSelectPiece={(p) => setSelectedPieceId(p.id)}
              onStartProduction={(id) =>
                handleDesignAction(
                  id,
                  'start_production',
                  `Iniciado por ${activeUser.shortName} na fila de ${settings.designTeamName}.`
                )
              }
            />
          ) : section === 'controle' ? (
            <ControlDashboard
              pieces={pieces}
              settings={settings}
              onSelectPiece={(p) => setSelectedPieceId(p.id)}
            />
          ) : (
            <>
              {/* 6 KPI Summary Cards (Clean White Cards with Soft Mint Icons) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3.5">
                {[
                  {
                    label: getStatusLabel('pedido_design', settings.statusLabels),
                    value: kpis.pedidosDesign,
                    statusKey: 'pedido_design' as PieceStatus,
                    isOverdueCard: false,
                    icon: Inbox,
                  },
                  {
                    label: getStatusLabel('aguardando_aprovacao', settings.statusLabels),
                    value: kpis.aguardandoAprovacao,
                    statusKey: 'aguardando_aprovacao' as PieceStatus,
                    isOverdueCard: false,
                    icon: Clock,
                  },
                  {
                    label: getStatusLabel('ajustes_pedidos', settings.statusLabels),
                    value: kpis.ajustesPedidos,
                    statusKey: 'ajustes_pedidos' as PieceStatus,
                    isOverdueCard: false,
                    icon: Layers,
                  },
                  {
                    label: getStatusLabel('aprovado', settings.statusLabels),
                    value: kpis.aprovados,
                    statusKey: 'aprovado' as PieceStatus,
                    isOverdueCard: false,
                    icon: Check,
                  },
                  {
                    label: getStatusLabel('concluido', settings.statusLabels),
                    value: kpis.concluidos,
                    statusKey: 'concluido' as PieceStatus,
                    isOverdueCard: false,
                    icon: Check,
                  },
                  {
                    label: 'Atrasados',
                    value: kpis.atrasados,
                    statusKey: null,
                    isOverdueCard: true,
                    icon: Clock,
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  const isAlert = card.isOverdueCard && card.value > 0;
                  return (
                    <button
                      key={card.label}
                      type="button"
                      onClick={() => {
                        if (card.isOverdueCard) {
                          setOnlyOverdue((prev) => !prev);
                        } else if (card.statusKey) {
                          setOnlyOverdue(false);
                          setMobileColumnKey(card.statusKey);
                        }
                      }}
                      className={`bg-white rounded-2xl border p-4 text-left shadow-[0_2px_8px_rgba(15,23,42,0.02)] hover:border-emerald-300 hover:shadow-md transition-all duration-150 ${
                        card.isOverdueCard && onlyOverdue
                          ? 'border-rose-500 ring-2 ring-rose-500/20'
                          : 'border-slate-200/80'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center mb-3 ${
                          isAlert
                            ? 'bg-rose-50 text-rose-600'
                            : 'bg-[#EAF7F1] text-[#059669]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div
                        className={`font-display text-2xl font-extrabold tabular-nums ${
                          isAlert ? 'text-rose-600' : 'text-slate-900'
                        }`}
                      >
                        {card.value}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 truncate">
                        {card.label}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Fluxo de Aprovação Section Header + Search + Filters */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Fluxo de aprovação
                    </h2>
                    <p className="text-xs text-slate-500">
                      Acompanhe o andamento das peças por etapa.
                      {onlyMyPending && ' · Filtrando apenas suas pendências'}
                      {onlyOverdue && ' · Filtrando apenas atrasadas'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative min-w-[220px] sm:w-64">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Buscar peças..."
                        className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200/90 rounded-xl focus:ring-[#059669]"
                      />
                    </div>

                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={showCanceled}
                        onChange={(e) => setShowCanceled(e.target.checked)}
                        className="rounded border-slate-300 text-[#006B4E] focus:ring-[#059669]"
                      />
                      <span>Mostrar cancelados</span>
                    </label>

                    {(onlyMyPending ||
                      onlyOverdue ||
                      searchQuery ||
                      memberFilter !== 'todos' ||
                      originFilter !== 'todos') && (
                      <button
                        type="button"
                        onClick={() => {
                          setOriginFilter('todos');
                          setMemberFilter('todos');
                          setOnlyMyPending(false);
                          setOnlyOverdue(false);
                          setSearchQuery('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#006B4E] bg-white border border-emerald-200 hover:bg-emerald-50 rounded-xl whitespace-nowrap"
                      >
                        Limpar filtros
                      </button>
                    )}
                  </div>
                </div>

                {/* Sector Filter Tabs */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOriginFilter('todos');
                      setMemberFilter('todos');
                      setOnlyMyPending(false);
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      originFilter === 'todos'
                        ? 'bg-[#006B4E] text-white shadow-xs'
                        : 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
                    }`}
                  >
                    <span>Todos</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOriginFilter('marketing');
                      setOnlyMyPending(false);
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      originFilter === 'marketing'
                        ? 'bg-[#006B4E] text-white shadow-xs'
                        : 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
                    }`}
                  >
                    <span>{settings.internalSectorName}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOriginFilter('agencia');
                      setMemberFilter('todos');
                      setOnlyMyPending(false);
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      originFilter === 'agencia'
                        ? 'bg-[#006B4E] text-white shadow-xs'
                        : 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
                    }`}
                  >
                    <span>{settings.agencyName}</span>
                  </button>
                </div>

                {/* Member Filter Strip */}
                {originFilter !== 'agencia' && internalApprovers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMemberFilter('todos');
                        setOnlyMyPending(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                        memberFilter === 'todos'
                          ? 'bg-[#EAF7F1] text-[#006B4E] border border-emerald-200'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span>Todos do setor</span>
                      <span className="font-mono text-[11px] opacity-80 tabular-nums">
                        {
                          pieces.filter(
                            (p) =>
                              p.status !== 'cancelado' &&
                              (originFilter === 'todos' || p.origin === originFilter)
                          ).length
                        }
                      </span>
                    </button>

                    {internalApprovers.map((m) => {
                      const count = pieces.filter(
                        (p) =>
                          p.status !== 'cancelado' &&
                          (originFilter === 'todos' || p.origin === originFilter) &&
                          isMemberInvolved(p, m.id)
                      ).length;
                      const isActive = memberFilter === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setMemberFilter(m.id);
                            setOnlyMyPending(false);
                          }}
                          className={`inline-flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl text-xs font-semibold transition-all duration-150 whitespace-nowrap border ${
                            isActive
                              ? 'bg-[#006B4E] text-white border-[#006B4E] shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                          }`}
                        >
                          <MemberAvatar member={m} size="xs" shape="circle" />
                          <span>{m.shortName}</span>
                          <span
                            className={`font-mono text-[11px] tabular-nums ${
                              isActive ? 'text-emerald-100' : 'text-slate-500'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Mobile Column Selector Tabs (< md) */}
              <div className="md:hidden space-y-3">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 kanban-scroll">
                  {KANBAN_COLUMNS.map((col) => {
                    const colCount = filteredPieces.filter((p) => p.status === col.key).length;
                    const active = mobileColumnKey === col.key;
                    return (
                      <button
                        key={col.key}
                        type="button"
                        onClick={() => setMobileColumnKey(col.key)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border ${
                          active
                            ? 'bg-[#006B4E] text-white border-[#006B4E]'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        {getColumnIcon(col.key, 'w-3.5 h-3.5')}
                        <span>{getStatusLabel(col.key, settings.statusLabels)}</span>
                        <span className="font-mono text-[11px] opacity-80 tabular-nums">
                          {colCount}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2.5">
                  {loading ? (
                    <div className="h-32 bg-white rounded-xl border border-slate-200 animate-pulse" />
                  ) : (
                    (() => {
                      const colPieces = filteredPieces.filter(
                        (p) => p.status === mobileColumnKey
                      );
                      if (colPieces.length === 0) {
                        return (
                          <div className="bg-white rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400 space-y-1.5">
                            {getColumnIcon(mobileColumnKey, 'w-5 h-5 mx-auto text-slate-400')}
                            <span className="block">Sem peças nesta etapa.</span>
                          </div>
                        );
                      }
                      return (
                        <AnimatePresence mode="popLayout">
                          {colPieces.map((piece) => (
                            <PieceCard
                              key={piece.id}
                              piece={piece}
                              activeUser={activeUser}
                              members={teamMembers}
                              agencyShortName={settings.agencyShortName}
                              designTeamName={settings.designTeamName}
                              warningDaysThreshold={settings.warningDaysThreshold}
                              onSelect={(p) => setSelectedPieceId(p.id)}
                            />
                          ))}
                        </AnimatePresence>
                      );
                    })()
                  )}
                </div>
              </div>

              {/* Desktop / Tablet 7-Column Kanban Board (>= md) */}
              <div className="hidden md:block overflow-x-auto pb-4 kanban-scroll">
                <div className="grid grid-cols-7 gap-3 min-w-[1260px]">
                  {KANBAN_COLUMNS.map((col, colIdx) => {
                    const colPieces = filteredPieces.filter((p) => p.status === col.key);
                    return (
                      <motion.div
                        key={col.key}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.18,
                          delay: Math.min(colIdx * 0.025, 0.15),
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        className="flex flex-col min-w-0 bg-white rounded-2xl p-3 border border-slate-200/80 shadow-[0_2px_8px_rgba(15,23,42,0.02)]"
                      >
                        <div className="flex items-center justify-between gap-2 px-0.5 pb-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[#059669] shrink-0">
                              {getColumnIcon(col.key, 'w-4 h-4')}
                            </span>
                            <h3 className="font-display text-xs font-bold text-slate-900 leading-tight">
                              {getStatusLabel(col.key, settings.statusLabels)}
                            </h3>
                          </div>
                          <span className="px-2 py-0.5 rounded-md bg-[#EAF7F1] text-[#006B4E] text-[11px] font-mono font-bold tabular-nums shrink-0">
                            {colPieces.length}
                          </span>
                        </div>

                        <div className="space-y-2.5 flex-1">
                          {loading ? (
                            <div className="h-36 bg-slate-50 rounded-xl border border-slate-200/60 animate-pulse" />
                          ) : colPieces.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-slate-200 bg-[#FAFDFB] py-7 px-3 text-center text-[11px] text-slate-400 space-y-1.5">
                              {getColumnIcon(col.key, 'w-4 h-4 mx-auto text-slate-400')}
                              <span className="block">Sem peças</span>
                            </div>
                          ) : (
                            <AnimatePresence mode="popLayout">
                              {colPieces.map((piece) => (
                                <PieceCard
                                  key={piece.id}
                                  piece={piece}
                                  activeUser={activeUser}
                                  members={teamMembers}
                                  agencyShortName={settings.agencyShortName}
                                  designTeamName={settings.designTeamName}
                                  warningDaysThreshold={settings.warningDaysThreshold}
                                  onSelect={(p) => setSelectedPieceId(p.id)}
                                />
                              ))}
                            </AnimatePresence>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {/* Floating Help Trigger matching the Home screen */}
      <button
        type="button"
        onClick={() => setShowHelp(true)}
        title="Ajuda e guia do painel"
        aria-label="Ajuda"
        className="hidden lg:flex fixed bottom-5 right-5 z-30 w-10 h-10 rounded-full bg-slate-900 hover:bg-slate-800 text-white shadow-lg items-center justify-center"
      >
        <HelpCircle className="w-5 h-5" />
      </button>

      {/* Compact Mobile Bottom Navigation Bar */}
      {(() => {
        const navItems = [
          { id: 'painel' as const, label: 'Painel', icon: LayoutGrid },
          { id: 'agencia' as const, label: settings.agencyShortName, icon: Layers },
          { id: 'design' as const, label: settings.designTeamName, icon: Monitor },
          { id: 'controle' as const, label: 'Relatórios', icon: BarChart3 },
          ...(canSeeEmail
            ? [{ id: 'email' as const, label: 'Gmail', icon: Mail }]
            : []),
          { id: 'configuracoes' as const, label: 'Config', icon: Settings },
        ].filter((item) => canAccessSection(activeUser, item.id, settings));

        if (navItems.length <= 1) return null;

        return (
          <nav
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 px-1.5 py-1.5 flex items-center justify-around gap-1"
            aria-label="Navegação rápida mobile"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex-1 flex flex-col items-center justify-center py-1.5 rounded-xl text-[10.5px] font-semibold transition-colors ${
                    active ? 'text-[#006B4E] bg-[#E7F6EF]' : 'text-slate-600'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5" />
                  <span className="truncate max-w-full px-1">{item.label}</span>
                </button>
              );
            })}
          </nav>
        );
      })()}

      {/* Modals */}
      {selectedPiece && (
        <PieceDetailModal
          piece={selectedPiece}
          activeUser={activeUser}
          settings={settings}
          onClose={() => setSelectedPieceId(null)}
          onApprove={handleApprove}
          onRequestAdjustments={handleRequestAdjustments}
          onDesignAction={handleDesignAction}
          onStatusChange={handleStatusChange}
          onReassignDesigner={handleReassignDesigner}
          onAddComment={handleAddComment}
          onUpdatePieceDetails={handleUpdatePieceDetails}
          onDeletePiece={handleDeletePiece}
          onRequestGmailSend={(piece, type) =>
            setGmailConfirmItems([{ piece, type }])
          }
        />
      )}

      {newModalMode && (
        <NewPieceModal
          mode={newModalMode}
          activeUser={activeUser}
          settings={settings}
          onClose={() => setNewModalMode(null)}
          onSubmit={async (payload) => {
            await handleCreatePiece(payload);
          }}
        />
      )}

      {showHelp && (
        <HelpModal
          settings={settings}
          activeUser={activeUser}
          onClose={() => setShowHelp(false)}
          onOpenSettings={() => setSection('configuracoes')}
        />
      )}

      {showAvatarModal && (
        <AvatarEditModal
          member={activeUser}
          onClose={() => setShowAvatarModal(false)}
          onSaveAvatar={handleSaveAvatar}
        />
      )}

      {showBannerEditor && isAdm && (
        <HeroBannerEditorModal
          settings={settings}
          onClose={() => setShowBannerEditor(false)}
          onSaveSettings={handleSaveSettings}
        />
      )}

      {gmailConfirmItems && gmailConfirmItems.length > 0 && (
        <GmailConfirmSendModal
          items={gmailConfirmItems}
          settings={settings}
          gmailSession={gmailSession}
          onConnectGmail={handleConnectGmail}
          onConfirmSend={handleSendGmailItems}
          onClose={() => setGmailConfirmItems(null)}
        />
      )}

      {(Boolean(authUser.mustChangePassword) || showChangePasswordModal) && (
        <ChangePasswordModal
          member={activeUser}
          forced={Boolean(authUser.mustChangePassword)}
          onClose={() => setShowChangePasswordModal(false)}
          onChangePassword={handleChangeOwnPassword}
        />
      )}
    </div>
  );
}
