import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Building2,
  Camera,
  Check,
  Clock,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  ImagePlus,
  KeyRound,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Users,
} from 'lucide-react';
import { DEFAULT_WORKSPACE_SETTINGS, KANBAN_COLUMNS } from '../constants';
import {
  AppearanceSettings,
  PieceStatus,
  ServiceSlaRule,
  TeamMember,
  UserRole,
  WorkspaceSettings,
} from '../types';
import {
  APPEARANCE_THEME_PRESETS,
  BODY_FONT_OPTIONS,
  DEFAULT_APPEARANCE_SETTINGS,
  DISPLAY_FONT_OPTIONS,
  FONT_PAIR_PRESETS,
  applyAppearanceToDocument,
  getContrastRatio,
  sanitizeAppearance,
} from '../utils/appearance';
import { compressImageFile } from '../utils/image';
import {
  canManageSettings,
  getRoleCapabilitySummary,
  isPrivateDevOrigin,
  sanitizeExternalUrl,
} from '../utils/workflow';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateNewPassword,
} from '../utils/passwordPolicy';
import { PasswordStrengthIndicator } from './PasswordStrengthIndicator';
import { MemberAvatar } from './MemberAvatar';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  activeUser: TeamMember;
  appUrl: string;
  formUrl: string;
  agencyPortalUrl: string;
  designPortalUrl: string;
  piecesCount: number;
  onSaveSettings: (next: WorkspaceSettings) => Promise<void>;
  onResetPieces: () => Promise<void>;
  onAdminSetPassword: (
    memberId: string,
    newPassword: string,
    mustChangePassword: boolean
  ) => Promise<void>;
  onAdminGenerateRecoveryCode: (
    memberId: string
  ) => Promise<{ recoveryCode: string; expiresAt: string }>;
  onPreviewForm: () => void;
  onOpenBannerEditor?: () => void;
  cloudUserEmail?: string;
  cloudSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  cloudLastSyncedAt?: string;
  cloudSyncError?: string;
  onConnectCloud: () => Promise<void>;
  onSyncToCloudNow: () => Promise<void>;
  onRestoreFromCloudNow: () => Promise<void>;
}

type SettingsTab = 'empresa' | 'aparencia' | 'equipe' | 'prazos' | 'formulario';

const BRAND_PRESETS = [
  { name: 'iFood Criativo (Coral & Manga)', primary: '#EA1D2C', accent: '#FFB800' },
  { name: 'Índigo & Âmbar', primary: '#5B4CE6', accent: '#FACC15' },
  { name: 'Esmeralda & Lima', primary: '#047857', accent: '#BEF264' },
  { name: 'Grafite & Laranja', primary: '#1E293B', accent: '#F97316' },
  { name: 'Azul Marinho & Ciano', primary: '#1D4ED8', accent: '#38BDF8' },
  { name: 'Bordô & Dourado', primary: '#881337', accent: '#FBBF24' },
];

const AGENT_COLORS = [
  '#059669',
  '#D97706',
  '#6366F1',
  '#DC2626',
  '#0284C7',
  '#7C3AED',
  '#0F766E',
  '#BE185D',
];

export function SettingsView({
  settings,
  activeUser,
  appUrl,
  formUrl,
  agencyPortalUrl,
  designPortalUrl,
  piecesCount,
  onSaveSettings,
  onResetPieces,
  onAdminSetPassword,
  onAdminGenerateRecoveryCode,
  onPreviewForm,
  onOpenBannerEditor,
  cloudUserEmail,
  cloudSyncStatus,
  cloudLastSyncedAt,
  cloudSyncError,
  onConnectCloud,
  onSyncToCloudNow,
  onRestoreFromCloudNow,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('empresa');
  const [draft, setRawDraft] = useState<WorkspaceSettings>(() => structuredClone(settings));
  const [isDirty, setIsDirty] = useState(false);
  const [confirmRestoreDefaults, setConfirmRestoreDefaults] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedLink, setCopiedLink] = useState<
    'app' | 'site' | 'form' | 'agency' | 'design' | string | null
  >(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [newDepartment, setNewDepartment] = useState('');
  const [newChannel, setNewChannel] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetToast, setResetToast] = useState(false);

  // Per-member password & recovery code controls (ADM only)
  const [pwdEditMemberId, setPwdEditMemberId] = useState<string | null>(null);
  const [pwdValue, setPwdValue] = useState('');
  const [pwdFocused, setPwdFocused] = useState(false);
  const [pwdMustChange, setPwdMustChange] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdFeedback, setPwdFeedback] = useState<Record<string, string>>({});
  const [recoveryCodes, setRecoveryCodes] = useState<Record<string, string>>({});
  const [cloudActionBusy, setCloudActionBusy] = useState(false);
  const [cloudActionMessage, setCloudActionMessage] = useState('');

  const setDraft = useCallback(
    (
      updater:
        | WorkspaceSettings
        | ((prev: WorkspaceSettings) => WorkspaceSettings)
    ) => {
      setIsDirty(true);
      setRawDraft(updater);
    },
    []
  );

  useEffect(() => {
    if (!isDirty) {
      setRawDraft(structuredClone(settings));
    }
  }, [settings, isDirty]);

  // Live preview appearance changes while editing in SettingsView
  useEffect(() => {
    applyAppearanceToDocument(
      draft.appearance,
      draft.brandPrimaryColor,
      draft.brandAccentColor
    );
  }, [draft.appearance, draft.brandPrimaryColor, draft.brandAccentColor]);

  useEffect(() => {
    return () => {
      applyAppearanceToDocument(
        settings.appearance,
        settings.brandPrimaryColor,
        settings.brandAccentColor
      );
    };
  }, [settings.appearance, settings.brandPrimaryColor, settings.brandAccentColor]);

  const draftAppearance: AppearanceSettings = sanitizeAppearance(
    draft.appearance,
    DEFAULT_APPEARANCE_SETTINGS
  );

  const updateAppearance = (patch: Partial<AppearanceSettings>) => {
    setDraft((prev) => ({
      ...prev,
      appearance: {
        ...sanitizeAppearance(prev.appearance, DEFAULT_APPEARANCE_SETTINGS),
        ...patch,
      },
    }));
  };

  const isAdm = canManageSettings(activeUser);
  const internalApprovers = draft.members.filter((m) => m.role === 'aprovador');

  const handleCopyUrl = async (url: string, key: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(key);
      setTimeout(() => setCopiedLink(null), 2500);
    } catch {
      setCopiedLink(null);
    }
  };

  const handleSaveMemberPassword = async (memberId: string) => {
    const target = draft.members.find((m) => m.id === memberId);
    const pwdCheck = validateNewPassword(pwdValue, {
      username: target?.username || target?.shortName,
    });
    if (!pwdCheck.valid) {
      setErrorMsg(
        pwdCheck.error || 'A senha do usuário não atende aos critérios de segurança.'
      );
      return;
    }
    setErrorMsg('');
    setPwdBusy(true);
    try {
      await onAdminSetPassword(memberId, pwdValue, pwdMustChange);
      setPwdFeedback((prev) => ({
        ...prev,
        [memberId]: 'Senha atualizada e salva com segurança!',
      }));
      setPwdEditMemberId(null);
      setPwdValue('');
      setPwdMustChange(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao definir senha do usuário.'
      );
    } finally {
      setPwdBusy(false);
    }
  };

  const handleCreateRecoveryCode = async (memberId: string) => {
    setErrorMsg('');
    setPwdBusy(true);
    try {
      const res = await onAdminGenerateRecoveryCode(memberId);
      setRecoveryCodes((prev) => ({ ...prev, [memberId]: res.recoveryCode }));
      setPwdFeedback((prev) => ({
        ...prev,
        [memberId]: 'Código de redefinição gerado (válido por 24h).',
      }));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao gerar código de redefinição.'
      );
    } finally {
      setPwdBusy(false);
    }
  };

  const updateMember = (index: number, patch: Partial<TeamMember>) => {
    setDraft((prev) => {
      const nextMembers = [...prev.members];
      const current = nextMembers[index];
      const updated = { ...current, ...patch };
      if (patch.role && patch.role !== 'aprovador' && updated.isAdmin) {
        updated.isAdmin = false;
      }
      if (patch.shortName !== undefined) {
        updated.avatarInitial = (
          patch.shortName.trim().charAt(0) ||
          updated.name.charAt(0) ||
          'A'
        ).toUpperCase();
      }
      nextMembers[index] = updated;
      return { ...prev, members: nextMembers };
    });
  };

  const addApprover = () => {
    const idx = draft.members.length + 1;
    const newMember: TeamMember = {
      id: `agente-${Date.now().toString(36)}`,
      name: `Novo Agente ${idx}`,
      shortName: `Agente ${idx}`,
      username: `agente${idx}`,
      loginEnabled: true,
      role: 'aprovador',
      roleLabel: 'Comunicação Interna',
      sector: draft.internalSectorName || 'Marketing',
      avatarInitial: 'N',
      accentColor: AGENT_COLORS[idx % AGENT_COLORS.length],
      isAdmin: false,
    };
    setDraft((prev) => ({ ...prev, members: [...prev.members, newMember] }));
  };

  const addDesigner = () => {
    const designCount = draft.members.filter((m) => m.role === 'design').length + 1;
    const newMember: TeamMember = {
      id: `design-${Date.now().toString(36)}`,
      name: `Designer ${designCount}`,
      shortName: `Designer ${designCount}`,
      username: `designer${designCount}`,
      loginEnabled: true,
      role: 'design',
      roleLabel: `Equipe de ${draft.designTeamName || 'Design'}`,
      sector: draft.designTeamName || 'Design',
      avatarInitial: 'D',
      accentColor: AGENT_COLORS[(designCount + 3) % AGENT_COLORS.length],
      isAdmin: false,
    };
    setDraft((prev) => ({ ...prev, members: [...prev.members, newMember] }));
  };

  const removeMember = (index: number) => {
    const target = draft.members[index];
    const sameRoleCount = draft.members.filter((m) => m.role === target.role).length;
    if (sameRoleCount <= 1) {
      setErrorMsg(
        `É necessário manter pelo menos 1 agente com o papel "${target.role}".`
      );
      return;
    }
    const adminCount = draft.members.filter((m) => Boolean(m.isAdmin)).length;
    if (target.isAdmin && adminCount <= 1) {
      setErrorMsg('É necessário manter pelo menos 1 usuário com perfil ADM ativo.');
      return;
    }
    setErrorMsg('');
    setDraft((prev) => {
      const nextMembers = prev.members.filter((_, i) => i !== index);
      const validApproverIds = new Set(
        nextMembers.filter((m) => m.role === 'aprovador').map((m) => m.id)
      );
      const nextDefaultApprovers = (prev.defaultExternalApproverIds || []).filter((id) =>
        validApproverIds.has(id)
      );
      const fallbackApprover = nextMembers.find((m) => m.role === 'aprovador')?.id;
      return {
        ...prev,
        members: nextMembers,
        defaultExternalApproverIds:
          nextDefaultApprovers.length > 0
            ? nextDefaultApprovers
            : fallbackApprover
              ? [fallbackApprover]
              : [],
      };
    });
  };

  const updateSla = (index: number, patch: Partial<ServiceSlaRule>) => {
    setDraft((prev) => {
      const nextSlas = [...prev.serviceSlas];
      nextSlas[index] = { ...nextSlas[index], ...patch };
      return { ...prev, serviceSlas: nextSlas };
    });
  };

  const addSlaRule = () => {
    setDraft((prev) => ({
      ...prev,
      serviceSlas: [
        ...prev.serviceSlas,
        {
          id: `sla-${Date.now().toString(36)}`,
          name: 'Novo Tipo de Peça',
          slaDays: 3,
          description: 'Descrição do material e prazo de atendimento',
          active: true,
        },
      ],
    }));
  };

  const removeSlaRule = (index: number) => {
    if (draft.serviceSlas.length <= 1) {
      setErrorMsg('É necessário manter pelo menos 1 tipo de peça / SLA.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      serviceSlas: prev.serviceSlas.filter((_, i) => i !== index),
    }));
  };

  const toggleDefaultExternalApprover = (memberId: string) => {
    setDraft((prev) => {
      const current = prev.defaultExternalApproverIds || [];
      const exists = current.includes(memberId);
      const next = exists
        ? current.filter((id) => id !== memberId)
        : [...current, memberId];
      return {
        ...prev,
        defaultExternalApproverIds: next.length > 0 ? next : current,
      };
    });
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({ ...prev, logoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleMemberAvatarUpload = async (
    index: number,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const cropped = await compressImageFile(file, {
        maxWidth: 360,
        maxHeight: 360,
        quality: 0.86,
        squareCrop: true,
      });
      updateMember(index, { avatarUrl: cropped });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao carregar foto do agente.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleFormBannerUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const optimized = await compressImageFile(file, {
        maxWidth: 1600,
        maxHeight: 900,
        quality: 0.86,
        squareCrop: false,
      });
      setDraft((prev) => ({ ...prev, formBannerImageUrl: optimized }));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao carregar imagem do banner do formulário.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSavedToast(false);
    setSaving(true);
    try {
      await onSaveSettings({
        ...draft,
        heroBanners: settings.heroBanners,
        heroBannerIntervalSec: settings.heroBannerIntervalSec,
        corporateEmailDomains: settings.corporateEmailDomains ?? draft.corporateEmailDomains,
        gmailAutomation: settings.gmailAutomation ?? draft.gmailAutomation,
      });
      setIsDirty(false);
      setConfirmRestoreDefaults(false);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 3500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportBackup = () => {
    setErrorMsg('');
    const exportPayload: WorkspaceSettings = {
      ...draft,
      heroBanners: settings.heroBanners ?? draft.heroBanners,
      heroBannerIntervalSec:
        settings.heroBannerIntervalSec ?? draft.heroBannerIntervalSec,
      corporateEmailDomains:
        settings.corporateEmailDomains ?? draft.corporateEmailDomains,
      gmailAutomation: settings.gmailAutomation ?? draft.gmailAutomation,
    };
    const slug = (exportPayload.companyName || 'workspace')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `configuracoes-${slug || 'workspace'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setSavedToast(false);
    setSaving(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WorkspaceSettings;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.members) ||
        !Array.isArray(parsed.serviceSlas)
      ) {
        throw new Error(
          'Arquivo de backup inválido. Selecione um arquivo .json exportado por Configurações.'
        );
      }

      let reconciledMembers = parsed.members;
      let reconciledApprovers = parsed.defaultExternalApproverIds;
      if (!reconciledMembers.some((m) => m.id === activeUser.id)) {
        const admIdx = reconciledMembers.findIndex((m) => Boolean(m.isAdmin));
        if (admIdx !== -1) {
          const oldAdmId = reconciledMembers[admIdx].id;
          reconciledMembers = reconciledMembers.map((m, idx) =>
            idx === admIdx ? { ...m, id: activeUser.id } : m
          );
          if (Array.isArray(reconciledApprovers)) {
            reconciledApprovers = reconciledApprovers.map((id) =>
              id === oldAdmId ? activeUser.id : id
            );
          }
        }
      }

      const nextImported: WorkspaceSettings = {
        ...DEFAULT_WORKSPACE_SETTINGS,
        ...parsed,
        members: reconciledMembers,
        defaultExternalApproverIds:
          reconciledApprovers ?? DEFAULT_WORKSPACE_SETTINGS.defaultExternalApproverIds,
        configRevision: Math.max(
          Number(settings.configRevision || 0),
          Number(parsed.configRevision || 0)
        ),
      };

      await onSaveSettings(nextImported);
      setRawDraft(structuredClone(nextImported));
      setIsDirty(false);
      setConfirmRestoreDefaults(false);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 4000);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível importar o arquivo de backup.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isAdm) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-xl mx-auto text-center space-y-3">
        <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-base font-bold text-slate-900">
          Configurações restritas ao perfil ADM
        </h2>
        <p className="text-xs text-slate-600 leading-relaxed">
          O perfil ativo ({activeUser.name}) possui acesso operacional. Somente integrantes marcados como ADM podem editar configurações da empresa, permissões, prazos (SLAs) ou dados do aplicativo.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Top Action Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Configurações Gerais do Aplicativo
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Edite marca, agentes, prazos de atendimento (SLAs), colunas do fluxo e o formulário para clientes internos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportBackup}
            title="Baixar arquivo JSON com todas as suas configurações e usuários"
            className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            <span>Exportar backup</span>
          </button>

          <label
            title="Restaurar arquivo JSON de configurações salvo anteriormente"
            className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-indigo-600" />
            <span>Importar backup</span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleImportBackup}
              disabled={saving}
              className="sr-only"
            />
          </label>

          {confirmRestoreDefaults ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setDraft(structuredClone(DEFAULT_WORKSPACE_SETTINGS));
                  setConfirmRestoreDefaults(false);
                  setErrorMsg('');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors whitespace-nowrap"
              >
                Confirmar restauração padrão
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestoreDefaults(false)}
                className="px-3 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap"
              >
                Cancelar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmRestoreDefaults(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar padrão
            </button>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Salvando...' : 'Salvar alterações'}
          </button>
        </div>
      </div>

      {/* Subcategory Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'empresa' as const, label: 'Empresa & Identidade', icon: Building2 },
          { id: 'aparencia' as const, label: 'Aparência & Fontes', icon: Type },
          { id: 'equipe' as const, label: 'Agentes & Aprovadores', icon: Users },
          { id: 'prazos' as const, label: 'Prazos de Atendimento (SLAs)', icon: Clock },
          {
            id: 'formulario' as const,
            label: 'Formulário, Setores & Fluxo',
            icon: FileSpreadsheet,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
          {errorMsg}
        </div>
      )}

      {savedToast && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600" />
          Configurações salvas e aplicadas em todo o sistema e no formulário externo!
        </div>
      )}

      {/* SUBCATEGORY 1: Empresa & Identidade */}
      {activeTab === 'empresa' && (
        <div className="space-y-6 max-w-4xl">
          {/* Permanent Cloud Backup Card */}
          <section
            className={`rounded-2xl border p-5 sm:p-6 space-y-3 ${
              cloudUserEmail
                ? 'bg-emerald-50/70 border-emerald-200'
                : 'bg-amber-50/80 border-amber-200'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    cloudUserEmail
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-600 text-white'
                  }`}
                >
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {cloudUserEmail
                      ? 'Salvamento Permanente na Nuvem Ativo'
                      : 'Ativar Salvamento Permanente na Nuvem'}
                  </h3>
                  <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                    {cloudUserEmail ? (
                      <>
                        Conectado como <strong>{cloudUserEmail}</strong>. Suas alterações de empresa, usuários, senhas, banners e protocolos são gravadas automaticamente no banco de dados em nuvem e não somem em novas atualizações.
                      </>
                    ) : (
                      <>
                        Conecte sua conta Google de administrador para gravar configurações, usuários, senhas e protocolos na nuvem automaticamente, preservando tudo em futuras melhorias ou reinicializações.
                      </>
                    )}
                  </p>
                  {cloudLastSyncedAt && (
                    <p className="text-[11px] font-medium text-emerald-800 mt-1">
                      Última sincronização na nuvem:{' '}
                      {new Date(cloudLastSyncedAt).toLocaleString('pt-BR')}
                    </p>
                  )}
                  {(cloudSyncError || cloudActionMessage) && (
                    <p
                      className={`text-[11px] font-semibold mt-1 ${
                        cloudSyncError ? 'text-rose-700' : 'text-emerald-800'
                      }`}
                    >
                      {cloudSyncError || cloudActionMessage}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!cloudUserEmail ? (
                  <button
                    type="button"
                    disabled={cloudActionBusy || cloudSyncStatus === 'syncing'}
                    onClick={async () => {
                      setCloudActionBusy(true);
                      setCloudActionMessage('');
                      try {
                        await onConnectCloud();
                        setCloudActionMessage('Conta Google conectada e nuvem sincronizada!');
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error
                            ? err.message
                            : 'Erro ao conectar conta Google na nuvem.'
                        );
                      } finally {
                        setCloudActionBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>{cloudActionBusy ? 'Conectando...' : 'Conectar Google na Nuvem'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={cloudActionBusy || cloudSyncStatus === 'syncing'}
                      onClick={async () => {
                        setCloudActionBusy(true);
                        setCloudActionMessage('');
                        try {
                          await onSyncToCloudNow();
                          setCloudActionMessage('Backup salvo na nuvem agora!');
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error
                              ? err.message
                              : 'Erro ao enviar backup para a nuvem.'
                          );
                        } finally {
                          setCloudActionBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          cloudSyncStatus === 'syncing' || cloudActionBusy ? 'animate-spin' : ''
                        }`}
                      />
                      <span>Salvar na nuvem agora</span>
                    </button>

                    <button
                      type="button"
                      disabled={cloudActionBusy || cloudSyncStatus === 'syncing'}
                      onClick={async () => {
                        setCloudActionBusy(true);
                        setCloudActionMessage('');
                        try {
                          await onRestoreFromCloudNow();
                          setIsDirty(false);
                          setCloudActionMessage('Configurações e pedidos restaurados da nuvem!');
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error
                              ? err.message
                              : 'Erro ao restaurar backup da nuvem.'
                          );
                        } finally {
                          setCloudActionBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Restaurar da nuvem</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Identidade da Empresa, Setores e Marca
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nome da empresa
              </label>
              <input
                type="text"
                required
                value={draft.companyName}
                onChange={(e) => setDraft({ ...draft, companyName: e.target.value })}
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nome curto / Wordmark do menu
              </label>
              <input
                type="text"
                required
                value={draft.brandWordmark}
                onChange={(e) => setDraft({ ...draft, brandWordmark: e.target.value })}
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Título principal do painel
              </label>
              <input
                type="text"
                required
                value={draft.panelTitle}
                onChange={(e) => setDraft({ ...draft, panelTitle: e.target.value })}
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nome do setor interno (ex: Comunicação, Marketing)
              </label>
              <input
                type="text"
                required
                value={draft.internalSectorName}
                onChange={(e) =>
                  setDraft({ ...draft, internalSectorName: e.target.value })
                }
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nome da equipe criativa (ex: Design, Estúdio)
              </label>
              <input
                type="text"
                required
                value={draft.designTeamName}
                onChange={(e) => setDraft({ ...draft, designTeamName: e.target.value })}
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nome da Agência
                </label>
                <input
                  type="text"
                  required
                  value={draft.agencyName}
                  onChange={(e) => setDraft({ ...draft, agencyName: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sigla Agência
                </label>
                <input
                  type="text"
                  required
                  value={draft.agencyShortName}
                  onChange={(e) =>
                    setDraft({ ...draft, agencyShortName: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-emerald-600" />
                Site oficial da empresa (exibido na tela de login e compartilhamento)
              </label>
              <input
                type="text"
                value={draft.websiteUrl || ''}
                onChange={(e) => setDraft({ ...draft, websiteUrl: e.target.value })}
                placeholder="https://www.suaempresa.com.br"
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>
          </div>

          {/* Logo Upload */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Logotipo da empresa (opcional)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {draft.logoDataUrl && (
                <img
                  src={draft.logoDataUrl}
                  alt="Logo carregada"
                  className="h-10 max-w-[140px] object-contain rounded-lg border border-slate-200 p-1 bg-slate-50"
                />
              )}
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-indigo-600" />
                <span>{draft.logoDataUrl ? 'Trocar logo' : 'Enviar logo (PNG/SVG/JPG)'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="sr-only"
                />
              </label>
              {draft.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, logoDataUrl: undefined })}
                  className="text-xs font-medium text-rose-600 hover:text-rose-800"
                >
                  Remover
                </button>
              )}
            </div>
          </div>

          {/* Brand Colors */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-indigo-600" />
              Cores da marca no painel e no formulário externo
            </span>

            <div className="flex flex-wrap gap-2">
              {BRAND_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      brandPrimaryColor: preset.primary,
                      brandAccentColor: preset.accent,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg"
                >
                  <span
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: preset.primary }}
                  />
                  <span
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: preset.accent }}
                  />
                  <span>{preset.name}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
              <label className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <span className="font-medium text-slate-700">Cor principal</span>
                <input
                  type="color"
                  value={draft.brandPrimaryColor}
                  onChange={(e) =>
                    setDraft({ ...draft, brandPrimaryColor: e.target.value })
                  }
                  className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                />
              </label>

              <label className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <span className="font-medium text-slate-700">Cor destaque</span>
                <input
                  type="color"
                  value={draft.brandAccentColor}
                  onChange={(e) =>
                    setDraft({ ...draft, brandAccentColor: e.target.value })
                  }
                  className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                />
              </label>
            </div>
          </div>

          {/* Rotating Hero Banner Management */}
          {onOpenBannerEditor && (
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <ImagePlus className="w-3.5 h-3.5 text-[#EA1D2C]" />
                    Banner Inicial Rotativo ({settings.heroBanners?.length || 0} imagem(ns))
                  </span>
                  <p className="text-[11.5px] text-slate-500 mt-0.5">
                    As imagens de fundo giram em sequência atrás da saudação enquanto os botões principais ficam fixos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenBannerEditor}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Editar imagens do banner
                </button>
              </div>

              {(settings.heroBanners?.length || 0) > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {settings.heroBanners!.map((slide, idx) => (
                    <div
                      key={slide.id}
                      className="relative h-20 rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                    >
                      <img
                        src={slide.imageDataUrl}
                        alt={slide.title || `Banner ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-white text-[10px] font-mono tabular-nums">
                        {idx + 1}º {slide.title ? `· ${slide.title}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
        </div>
      )}

      {/* SUBCATEGORY 1.5: Aparência, Cores de Superfície & Tipografia */}
      {activeTab === 'aparencia' && (
        <div className="space-y-6 max-w-5xl">
          {/* Theme Presets */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-600" />
                  Temas Prontos de Interface (Claro &amp; Escuro)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Escolha uma paleta completa para o fundo, menu lateral, cartões e textos. As alterações são pré-visualizadas ao vivo e salvas para toda a equipe ao clicar em &ldquo;Salvar alterações&rdquo;.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    appearance: { ...DEFAULT_APPEARANCE_SETTINGS },
                  }))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Voltar tema padrão
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {APPEARANCE_THEME_PRESETS.map((preset) => {
                const selected = draftAppearance.presetId === preset.id;
                const a = preset.appearance;
                return (
                  <div
                    key={preset.id}
                    className={`rounded-2xl border p-3.5 transition-all space-y-3 ${
                      selected
                        ? 'border-indigo-600 ring-2 ring-indigo-600/20 bg-indigo-50/30'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    {/* Visual Mini Workspace Swatch */}
                    <div
                      style={{
                        backgroundColor: a.appBackgroundColor,
                        borderColor: a.cardBorderColor,
                      }}
                      className="h-20 rounded-xl border overflow-hidden flex"
                    >
                      <div
                        style={{
                          backgroundColor: a.sidebarBackgroundColor,
                          color: a.sidebarTextColor,
                        }}
                        className="w-12 p-1.5 flex flex-col justify-between shrink-0"
                      >
                        <span
                          style={{ backgroundColor: preset.recommendedPrimary }}
                          className="w-5 h-2 rounded-sm block"
                        />
                        <div className="space-y-1">
                          <span className="h-1 w-7 bg-current opacity-60 rounded block" />
                          <span className="h-1 w-5 bg-current opacity-40 rounded block" />
                        </div>
                      </div>
                      <div className="flex-1 p-2 flex flex-col justify-between">
                        <div
                          style={{
                            backgroundColor: a.headerBackgroundColor,
                            borderColor: a.cardBorderColor,
                          }}
                          className="h-3.5 rounded border px-1.5 flex items-center"
                        >
                          <span
                            style={{ backgroundColor: a.titleTextColor }}
                            className="h-1 w-10 rounded opacity-80"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <div
                            style={{
                              backgroundColor: a.cardBackgroundColor,
                              borderColor: a.cardBorderColor,
                            }}
                            className="h-8 rounded border p-1 space-y-1"
                          >
                            <span
                              style={{ backgroundColor: a.titleTextColor }}
                              className="h-1 w-8 rounded block"
                            />
                            <span
                              style={{ backgroundColor: a.mutedTextColor }}
                              className="h-1 w-6 rounded block opacity-75"
                            />
                          </div>
                          <div
                            style={{
                              backgroundColor: a.cardBackgroundColor,
                              borderColor: a.cardBorderColor,
                            }}
                            className="h-8 rounded border p-1 space-y-1"
                          >
                            <span
                              style={{ backgroundColor: preset.recommendedAccent }}
                              className="h-1.5 w-6 rounded block"
                            />
                            <span
                              style={{ backgroundColor: a.bodyTextColor }}
                              className="h-1 w-7 rounded block opacity-60"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {preset.name}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                            preset.isDark
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {preset.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-snug">
                        {preset.description}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            appearance: { ...preset.appearance },
                          }))
                        }
                        className={`flex-1 py-1.5 px-2.5 rounded-xl text-[11px] font-bold transition-colors ${
                          selected
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        {selected ? 'Tema ativo' : 'Aplicar tema'}
                      </button>
                      <button
                        type="button"
                        title="Aplicar também as cores recomendadas de marca deste tema"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            brandPrimaryColor: preset.recommendedPrimary,
                            brandAccentColor: preset.recommendedAccent,
                            appearance: { ...preset.appearance },
                          }))
                        }
                        className="py-1.5 px-2.5 rounded-xl text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 whitespace-nowrap"
                      >
                        + Marca
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Typography Presets & Custom Fonts */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Type className="w-4 h-4 text-indigo-600" />
                Tipografia (Títulos &amp; Leitura)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Combine pares tipográficos profissionais ou personalize separadamente a fonte dos cabeçalhos e dos textos do painel.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {FONT_PAIR_PRESETS.map((pair) => {
                const active =
                  draftAppearance.displayFont === pair.displayFont &&
                  draftAppearance.bodyFont === pair.bodyFont;
                return (
                  <button
                    key={pair.id}
                    type="button"
                    onClick={() =>
                      updateAppearance({
                        displayFont: pair.displayFont,
                        bodyFont: pair.bodyFont,
                      })
                    }
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      active
                        ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                        : 'border-slate-200 hover:border-slate-300 bg-slate-50/50'
                    }`}
                  >
                    <div
                      style={{ fontFamily: `'${pair.displayFont}', sans-serif` }}
                      className="text-sm font-bold text-slate-900 truncate"
                    >
                      {pair.name}
                    </div>
                    <div
                      style={{ fontFamily: `'${pair.bodyFont}', sans-serif` }}
                      className="text-[11px] text-slate-600 mt-0.5"
                    >
                      {pair.displayFont} + {pair.bodyFont} · {pair.description}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Fonte dos Títulos (Display)
                </label>
                <select
                  value={draftAppearance.displayFont}
                  onChange={(e) => updateAppearance({ displayFont: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-xs font-semibold bg-white border border-slate-200 rounded-xl"
                >
                  {DISPLAY_FONT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} — {opt.category}
                    </option>
                  ))}
                </select>
                <p
                  style={{ fontFamily: `'${draftAppearance.displayFont}', sans-serif` }}
                  className="mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900"
                >
                  {DISPLAY_FONT_OPTIONS.find((f) => f.value === draftAppearance.displayFont)
                    ?.previewText || draft.panelTitle}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Fonte dos Textos &amp; Cartões (Corpo)
                </label>
                <select
                  value={draftAppearance.bodyFont}
                  onChange={(e) => updateAppearance({ bodyFont: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-xs font-semibold bg-white border border-slate-200 rounded-xl"
                >
                  {BODY_FONT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} — {opt.category}
                    </option>
                  ))}
                </select>
                <p
                  style={{ fontFamily: `'${draftAppearance.bodyFont}', sans-serif` }}
                  className="mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed"
                >
                  {BODY_FONT_OPTIONS.find((f) => f.value === draftAppearance.bodyFont)
                    ?.previewText || 'Briefing claro e aprovações rápidas.'}
                </p>
              </div>
            </div>
          </section>

          {/* Fine-Grained Color Pickers + Contrast Check */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Palette className="w-4 h-4 text-indigo-600" />
                  Personalização Fina de Superfícies &amp; Contraste
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Ajuste cada cor individualmente caso deseje adaptar o painel à identidade visual exata da empresa.
                </p>
              </div>
              {(() => {
                const cardRatio = getContrastRatio(
                  draftAppearance.titleTextColor,
                  draftAppearance.cardBackgroundColor
                );
                const sidebarRatio = getContrastRatio(
                  draftAppearance.sidebarTextColor,
                  draftAppearance.sidebarBackgroundColor
                );
                const lowContrast = cardRatio < 4.5 || sidebarRatio < 4.5;
                return (
                  <span
                    className={`px-3 py-1 rounded-xl text-[11px] font-semibold border ${
                      lowContrast
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    Contraste · Cartões {cardRatio.toFixed(1)}:1 · Menu {sidebarRatio.toFixed(1)}:1{' '}
                    {lowContrast ? '(Atenção: contraste baixo)' : '(Excelente legibilidade)'}
                  </span>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                { key: 'appBackgroundColor' as const, label: 'Fundo Geral do App' },
                { key: 'sidebarBackgroundColor' as const, label: 'Fundo do Menu Lateral' },
                { key: 'sidebarTextColor' as const, label: 'Texto do Menu Lateral' },
                { key: 'headerBackgroundColor' as const, label: 'Fundo da Barra Superior' },
                { key: 'cardBackgroundColor' as const, label: 'Fundo dos Cartões & Modais' },
                { key: 'cardBorderColor' as const, label: 'Bordas & Divisórias' },
                { key: 'titleTextColor' as const, label: 'Cor dos Títulos' },
                { key: 'bodyTextColor' as const, label: 'Cor dos Textos Principais' },
                { key: 'mutedTextColor' as const, label: 'Cor dos Textos Secundários' },
              ].map((field) => (
                <label
                  key={field.key}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-800 block">
                      {field.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {draftAppearance[field.key]}
                    </span>
                  </div>
                  <input
                    type="color"
                    value={draftAppearance[field.key]}
                    onChange={(e) =>
                      updateAppearance({
                        presetId: 'custom',
                        [field.key]: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-8 h-8 rounded-lg cursor-pointer border-0 bg-transparent shrink-0"
                  />
                </label>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SUBCATEGORY 2: Agentes & Aprovadores */}
      {activeTab === 'equipe' && (
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 flex-wrap">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Agentes, Permissões e Perfis ({draft.members.length})
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={addDesigner}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar designer
              </button>

              <button
                type="button"
                onClick={addApprover}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Comunicação
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-600">
            Defina quem tem acesso ADM (configurações e alterações gerais), Comunicação Interna (todos os painéis operacionais), Design (somente fila de Design) ou Agência Parceira (somente painel da Agência).
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {draft.members.map((member, index) => {
              const adminCount = draft.members.filter((m) => Boolean(m.isAdmin)).length;
              const isOnlyAdmin = Boolean(member.isAdmin) && adminCount <= 1;
              return (
                <div
                  key={member.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <label
                        className="relative group cursor-pointer shrink-0"
                        title="Alterar foto deste usuário"
                      >
                        <MemberAvatar member={member} size="md" shape="circle" />
                        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-xs group-hover:scale-110 transition-transform">
                          <Camera className="w-2.5 h-2.5" />
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleMemberAvatarUpload(index, e)}
                          className="sr-only"
                        />
                      </label>
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-slate-800 block truncate">
                          {member.name || 'Sem nome'}
                        </span>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {getRoleCapabilitySummary(member)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {member.avatarUrl && (
                        <button
                          type="button"
                          onClick={() => updateMember(index, { avatarUrl: undefined })}
                          className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 whitespace-nowrap"
                        >
                          Remover foto
                        </button>
                      )}
                      <input
                        type="color"
                        value={member.accentColor}
                        onChange={(e) =>
                          updateMember(index, { accentColor: e.target.value })
                        }
                        title="Cor do avatar"
                        className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                      <button
                        type="button"
                        onClick={() => removeMember(index)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors"
                        title="Remover agente"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Nome completo
                      </label>
                      <input
                        type="text"
                        required
                        value={member.name}
                        onChange={(e) => updateMember(index, { name: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Nome curto (cartões/filtros)
                      </label>
                      <input
                        type="text"
                        required
                        value={member.shortName}
                        onChange={(e) =>
                          updateMember(index, { shortName: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Cargo / Função
                      </label>
                      <input
                        type="text"
                        value={member.roleLabel}
                        onChange={(e) =>
                          updateMember(index, { roleLabel: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Perfil de acesso no painel
                      </label>
                      <select
                        value={member.role}
                        onChange={(e) =>
                          updateMember(index, { role: e.target.value as UserRole })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg"
                      >
                        <option value="aprovador">Comunicação Interna (Aprovador)</option>
                        <option value="design">Equipe de Design (Somente Fila)</option>
                        <option value="agencia">Agência Parceira (Somente Painel Agência)</option>
                      </select>
                    </div>
                  </div>

                  {member.role === 'aprovador' && (
                    <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(member.isAdmin)}
                          disabled={isOnlyAdmin}
                          onChange={(e) =>
                            updateMember(index, { isAdmin: e.target.checked })
                          }
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 disabled:opacity-50"
                        />
                        <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Permissão ADM (editar configurações e alterações gerais)</span>
                      </label>
                    </div>
                  )}

                  {/* Per-User Login, Access Toggle & Password Reset Controls */}
                  <div className="pt-2.5 border-t border-slate-200/80 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Login de acesso (usuário)
                        </label>
                        <input
                          type="text"
                          required
                          value={member.username || ''}
                          onChange={(e) =>
                            updateMember(index, {
                              username: e.target.value
                                .normalize('NFD')
                                .replace(/[\u0300-\u036f]/g, '')
                                .toLowerCase()
                                .replace(/\s+/g, '.')
                                .replace(/[^a-z0-9._@-]/g, ''),
                            })
                          }
                          placeholder="ex: mauricio"
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 pb-1">
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={member.loginEnabled !== false}
                            disabled={member.id === activeUser.id}
                            onChange={(e) =>
                              updateMember(index, { loginEnabled: e.target.checked })
                            }
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 disabled:opacity-50"
                          />
                          <span>
                            {member.loginEnabled !== false
                              ? 'Login ativo'
                              : 'Acesso bloqueado'}
                          </span>
                        </label>

                        <span
                          className={`text-[11px] font-semibold ${
                            member.hasPassword ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {member.hasPassword ? 'Senha definida' : 'Sem senha'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        E-mail Google vinculado (login/nuvem · opcional)
                      </label>
                      <input
                        type="email"
                        value={member.googleEmail || ''}
                        onChange={(e) =>
                          updateMember(index, {
                            googleEmail: e.target.value.trim().toLowerCase(),
                          })
                        }
                        placeholder="ex: nome@gmail.com"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (pwdEditMemberId === member.id) {
                            setPwdEditMemberId(null);
                            setPwdValue('');
                          } else {
                            setPwdEditMemberId(member.id);
                            setPwdValue('');
                            setPwdMustChange(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white border border-slate-200 hover:border-indigo-400 text-slate-800 transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                        <span>
                          {member.hasPassword ? 'Redefinir senha' : 'Definir senha'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={pwdBusy}
                        onClick={() => handleCreateRecoveryCode(member.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white border border-slate-200 hover:border-emerald-400 text-slate-700 transition-colors disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Gerar código de recuperação</span>
                      </button>
                    </div>

                    {pwdEditMemberId === member.id && (
                      <div className="p-3 rounded-xl bg-white border border-indigo-200 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="relative">
                            <input
                              type="text"
                              minLength={PASSWORD_MIN_LENGTH}
                              maxLength={PASSWORD_MAX_LENGTH}
                              value={pwdValue}
                              onFocus={() => setPwdFocused(true)}
                              onBlur={() => setPwdFocused(false)}
                              onChange={(e) => setPwdValue(e.target.value)}
                              placeholder={
                                pwdFocused
                                  ? `Nova senha (${PASSWORD_MIN_LENGTH} a ${PASSWORD_MAX_LENGTH} caracteres)`
                                  : 'Nova senha'
                              }
                              className={`w-full px-2.5 py-1.5 ${pwdFocused || pwdValue.length > 0 ? 'pr-12' : ''} text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600`}
                            />
                            {(pwdFocused || pwdValue.length > 0) && (
                              <span
                                className={`absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono tabular-nums pointer-events-none ${
                                  pwdValue.length >= PASSWORD_MAX_LENGTH
                                    ? 'text-rose-600 font-semibold'
                                    : pwdValue.length >= 56
                                      ? 'text-amber-600'
                                      : 'text-slate-400'
                                }`}
                              >
                                {pwdValue.length}/{PASSWORD_MAX_LENGTH}
                              </span>
                            )}
                          </div>
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={pwdMustChange}
                              onChange={(e) => setPwdMustChange(e.target.checked)}
                              className="rounded border-slate-300 text-indigo-600"
                            />
                            <span>Exigir troca no próximo acesso</span>
                          </label>
                        </div>
                        <PasswordStrengthIndicator
                          password={pwdValue}
                          username={member.username || member.shortName}
                          visible={pwdFocused || pwdValue.length > 0}
                          compact
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPwdEditMemberId(null);
                              setPwdValue('');
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 rounded-lg"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={
                              pwdBusy ||
                              !validateNewPassword(pwdValue, {
                                username: member.username || member.shortName,
                              }).valid
                            }
                            onClick={() => handleSaveMemberPassword(member.id)}
                            className="px-3 py-1 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50"
                          >
                            {pwdBusy ? 'Salvando...' : 'Salvar senha'}
                          </button>
                        </div>
                      </div>
                    )}

                    {recoveryCodes[member.id] && (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="text-[11px] text-emerald-800 block">
                            Código único para {member.shortName} redefinir na tela de login:
                          </span>
                          <code className="font-mono font-bold text-emerald-950 text-sm">
                            {recoveryCodes[member.id]}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyUrl(recoveryCodes[member.id], `code-${member.id}`)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 text-[11px] font-semibold text-emerald-800"
                        >
                          {copiedLink === `code-${member.id}` ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {pwdFeedback[member.id] && !recoveryCodes[member.id] && (
                      <p className="text-[11px] font-semibold text-emerald-700">
                        {pwdFeedback[member.id]}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* SUBCATEGORY 3: Prazos de Atendimento (SLAs) */}
      {activeTab === 'prazos' && (
        <div className="space-y-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Prazos de Atendimento por Tipo de Peça (SLAs)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Estes prazos (em dias úteis) calculam automaticamente a data de entrega quando um setor cliente abre uma solicitação pelo formulário.
                </p>
              </div>
              <button
                type="button"
                onClick={addSlaRule}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar tipo de peça
              </button>
            </div>

            <div className="space-y-3">
              {draft.serviceSlas.map((sla, idx) => (
                <div
                  key={sla.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Tipo de peça / serviço
                    </label>
                    <input
                      type="text"
                      required
                      value={sla.name}
                      onChange={(e) => updateSla(idx, { name: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Prazo (dias úteis)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      required
                      value={sla.slaDays}
                      onChange={(e) =>
                        updateSla(idx, { slaDays: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-3 py-2 text-xs font-mono font-semibold bg-white border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Descrição exibida no formulário
                    </label>
                    <input
                      type="text"
                      value={sla.description}
                      onChange={(e) => updateSla(idx, { description: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div className="sm:col-span-2 flex items-center justify-end gap-2 pt-4 sm:pt-0">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sla.active}
                        onChange={(e) => updateSla(idx, { active: e.target.checked })}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Ativo
                    </label>
                    <button
                      type="button"
                      onClick={() => removeSlaRule(idx)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                      title="Remover SLA"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-bold text-slate-900 mb-1">
                Alerta de vencimento próximo (&ldquo;Vence em Xd&rdquo;)
              </label>
              <p className="text-xs text-slate-500 mb-2">
                Quantos dias antes do prazo o cartão ganha aviso âmbar no painel.
              </p>
              <input
                type="number"
                min={0}
                max={30}
                value={draft.warningDaysThreshold}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    warningDaysThreshold: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-32 px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl tabular-nums"
              />
            </div>

            <div>
              <span className="block text-xs font-bold text-slate-900 mb-1">
                Pedidos urgentes fora do SLA
              </span>
              <p className="text-xs text-slate-500 mb-2">
                Permite que o cliente interno informe justificativa para prazo menor.
              </p>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.allowUrgentRequests}
                  onChange={(e) =>
                    setDraft({ ...draft, allowUrgentRequests: e.target.checked })
                  }
                  className="rounded border-slate-300 text-indigo-600"
                />
                Permitir solicitação urgente no formulário
              </label>
            </div>
          </section>
        </div>
      )}

      {/* SUBCATEGORY 4: Formulário, Setores & Fluxo */}
      {activeTab === 'formulario' && (
        <div className="space-y-6">
          {/* Shareable App & Website Links Card */}
          <section className="bg-white rounded-2xl border border-emerald-200 p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Links do Aplicativo &amp; Site para Compartilhamento
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Compartilhe o link principal do aplicativo com os integrantes que possuem login e senha cadastrados, e disponibilize o site oficial da empresa.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">
                  Link do Aplicativo (Login de Acesso da Equipe)
                </span>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2 pl-3">
                  <code className="flex-1 text-[11px] font-mono text-slate-700 truncate">
                    {appUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(appUrl, 'app')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 rounded-lg shrink-0"
                  >
                    {copiedLink === 'app' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-600" />
                    )}
                    <span>{copiedLink === 'app' ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">
                  Link do Site Oficial ({draft.companyName})
                </span>
                {sanitizeExternalUrl(draft.websiteUrl) ? (
                  <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2 pl-3">
                    <code className="flex-1 text-[11px] font-mono text-slate-700 truncate">
                      {sanitizeExternalUrl(draft.websiteUrl)}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyUrl(sanitizeExternalUrl(draft.websiteUrl)!, 'site')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 rounded-lg shrink-0"
                    >
                      {copiedLink === 'site' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>{copiedLink === 'site' ? 'Copiado' : 'Copiar'}</span>
                    </button>
                    <a
                      href={sanitizeExternalUrl(draft.websiteUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-indigo-700"
                      title="Abrir site oficial"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveTab('empresa')}
                    className="w-full text-left px-3 py-2.5 rounded-xl border border-dashed border-slate-300 text-xs text-slate-600 hover:border-indigo-400 hover:text-indigo-700 transition-colors"
                  >
                    Nenhum site cadastrado ainda · clique aqui para informar em &ldquo;Empresa &amp; Identidade&rdquo;
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Shareable Form Link Card */}
          <section className="bg-white rounded-2xl border border-indigo-200 p-5 sm:p-6 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Link do Formulário para Clientes Internos
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Compartilhe este link com os demais setores da empresa. Tudo o que for preenchido entra direto no gerenciamento de solicitações com protocolo e SLA calculado.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onPreviewForm}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl whitespace-nowrap"
                >
                  Visualizar formulário
                </button>
                <a
                  href={formUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl whitespace-nowrap"
                >
                  Abrir em nova aba
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2 pl-3.5">
              <code className="flex-1 text-xs font-mono text-slate-700 truncate">
                {formUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopyUrl(formUrl, 'form')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 rounded-lg shrink-0"
              >
                {copiedLink === 'form' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700">Copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-600" />
                    <span>Copiar link</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Agency Access Control & Restricted Portal Links */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Controle de Acesso da {draft.agencyName} e Links Diretos
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Quando liberado, o perfil da Agência visualiza exclusivamente o Painel da Agência, sem acesso aos painéis internos, relatórios ou configurações.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={draft.agencyAccessEnabled !== false}
                  onChange={(e) =>
                    setDraft({ ...draft, agencyAccessEnabled: e.target.checked })
                  }
                  className="rounded border-slate-300 text-violet-600 focus:ring-violet-600"
                />
                <span>
                  {draft.agencyAccessEnabled !== false
                    ? `Acesso da ${draft.agencyShortName} liberado`
                    : `Acesso da ${draft.agencyShortName} bloqueado`}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">
                  Link direto restrito · Painel da {draft.agencyShortName}
                </span>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2 pl-3">
                  <code className="flex-1 text-[11px] font-mono text-slate-700 truncate">
                    {agencyPortalUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(agencyPortalUrl, 'agency')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 rounded-lg shrink-0"
                  >
                    {copiedLink === 'agency' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-600" />
                    )}
                    <span>{copiedLink === 'agency' ? 'Copiado' : 'Copiar'}</span>
                  </button>
                  <a
                    href={agencyPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-indigo-700"
                    title="Testar link do portal da Agência em nova aba"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">
                  Link direto restrito · Fila da {draft.designTeamName}
                </span>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2 pl-3">
                  <code className="flex-1 text-[11px] font-mono text-slate-700 truncate">
                    {designPortalUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(designPortalUrl, 'design')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 rounded-lg shrink-0"
                  >
                    {copiedLink === 'design' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-600" />
                    )}
                    <span>{copiedLink === 'design' ? 'Copiado' : 'Copiar'}</span>
                  </button>
                  <a
                    href={designPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-indigo-700"
                    title="Testar link da Fila de Design em nova aba"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>

            {(() => {
              const missingPasswords = draft.members.filter(
                (m) =>
                  (m.role === 'agencia' || m.role === 'design') &&
                  m.loginEnabled !== false &&
                  !m.hasPassword
              );
              const inPrivateEditor =
                typeof window !== 'undefined' &&
                isPrivateDevOrigin(window.location.origin);
              if (
                missingPasswords.length === 0 &&
                !inPrivateEditor &&
                draft.agencyAccessEnabled !== false
              ) {
                return null;
              }
              return (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-1.5 text-xs text-amber-950 leading-relaxed">
                  {inPrivateEditor && (
                    <p>
                      <strong>Importante para links externos abrirem:</strong> O endereço da sua barra de edição (<code>ais-dev-...</code>) é privado apenas para a sua conta. Os botões acima já convertem automaticamente para o link compartilhável (<code>ais-pre-...</code>), mas ele só abre para terceiros quando o compartilhamento/publicação do app estiver ativo no topo da plataforma (<strong>Compartilhar / Publicar</strong>).
                    </p>
                  )}
                  {draft.agencyAccessEnabled === false && (
                    <p>
                      <strong>Portal da Agência bloqueado:</strong> A opção acima está desmarcada, então o login da Agência não abrirá até você liberar novamente.
                    </p>
                  )}
                  {missingPasswords.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span>
                        <strong>Senhas pendentes:</strong>{' '}
                        {missingPasswords.map((m) => m.name).join(', ')} ainda não possui senha definida.
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('equipe')}
                        className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        Definir senhas em Equipe &rarr;
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {/* Form Copy, Communication Banner & Default Approvers */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Textos, Banner de Comunicação e Aprovadores Padrão do Formulário
            </h3>
            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Título exibido no formulário
                </label>
                <input
                  type="text"
                  value={draft.formTitle}
                  onChange={(e) => setDraft({ ...draft, formTitle: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Instruções de abertura
                </label>
                <textarea
                  rows={2}
                  value={draft.formDescription}
                  onChange={(e) =>
                    setDraft({ ...draft, formDescription: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            {/* ADM Communication Banner Area for Requesters */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div>
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <ImagePlus className="w-3.5 h-3.5 text-indigo-600" />
                  Banner de Comunicação com o Solicitante (opcional)
                </span>
                <p className="text-[11.5px] text-slate-500 mt-0.5">
                  Exibe uma imagem e/ou comunicado logo abaixo do cabeçalho do formulário para orientar clientes internos sobre prazos, campanhas ou regras de envio.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-indigo-600" />
                  <span>
                    {draft.formBannerImageUrl
                      ? 'Trocar imagem do banner'
                      : 'Enviar imagem do banner (JPG/PNG)'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFormBannerUpload}
                    className="sr-only"
                  />
                </label>

                {draft.formBannerImageUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({ ...draft, formBannerImageUrl: undefined })
                    }
                    className="text-xs font-semibold text-rose-600 hover:text-rose-800"
                  >
                    Remover imagem
                  </button>
                )}
              </div>

              {draft.formBannerImageUrl && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden max-w-xl">
                  <img
                    src={draft.formBannerImageUrl}
                    alt="Prévia do banner do formulário"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-44 object-contain mx-auto block"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Título do comunicado no banner (opcional)
                  </label>
                  <input
                    type="text"
                    value={draft.formBannerTitle || ''}
                    onChange={(e) =>
                      setDraft({ ...draft, formBannerTitle: e.target.value })
                    }
                    placeholder="Ex: Atenção aos prazos de fim de mês / Orientações de briefing"
                    className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mensagem / informações de comunicação com o solicitante (opcional)
                  </label>
                  <textarea
                    rows={3}
                    value={draft.formBannerMessage || ''}
                    onChange={(e) =>
                      setDraft({ ...draft, formBannerMessage: e.target.value })
                    }
                    placeholder="Escreva avisos importantes, links de referência ou instruções de comunicação interna para quem vai solicitar..."
                    className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2">
              <span className="block text-xs font-semibold text-slate-700 mb-2">
                Aprovadores automáticos para solicitações recebidas pelo formulário
              </span>
              <div className="flex flex-wrap gap-2">
                {internalApprovers.map((m) => {
                  const active = (draft.defaultExternalApproverIds || []).includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleDefaultExternalApprover(m.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                      <span>{m.shortName}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Client Departments & Channels */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Setores Clientes Internos ({draft.clientDepartments.length})
              </h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newDepartment}
                  onChange={(e) => setNewDepartment(e.target.value)}
                  placeholder="Novo setor (ex: Jurídico, Compras...)"
                  className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newDepartment.trim()) return;
                    setDraft({
                      ...draft,
                      clientDepartments: [...draft.clientDepartments, newDepartment.trim()],
                    });
                    setNewDepartment('');
                  }}
                  className="px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-xl"
                >
                  Adicionar
                </button>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {draft.clientDepartments.map((dept, i) => (
                  <span
                    key={`${dept}-${i}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-800 rounded-lg text-xs font-medium"
                  >
                    <span>{dept}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          clientDepartments: draft.clientDepartments.filter(
                            (_, idx) => idx !== i
                          ),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600"
                      aria-label={`Remover ${dept}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Canais de Veiculação ({draft.channels.length})
              </h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newChannel}
                  onChange={(e) => setNewChannel(e.target.value)}
                  placeholder="Novo canal (ex: LinkedIn, TV Corporativa...)"
                  className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newChannel.trim()) return;
                    setDraft({
                      ...draft,
                      channels: [...draft.channels, newChannel.trim()],
                    });
                    setNewChannel('');
                  }}
                  className="px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-xl"
                >
                  Adicionar
                </button>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {draft.channels.map((ch, i) => (
                  <span
                    key={`${ch}-${i}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-800 rounded-lg text-xs font-medium"
                  >
                    <span>{ch}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          channels: draft.channels.filter((_, idx) => idx !== i),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600"
                      aria-label={`Remover ${ch}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          </div>

          {/* Custom Kanban Status Column Names */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              Nomes das Colunas de Status no Painel
            </h3>
            <p className="text-xs text-slate-500">
              Personalize os títulos das colunas do fluxo de trabalho conforme a nomenclatura da sua empresa.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              {KANBAN_COLUMNS.map((col) => (
                <div key={col.key}>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    {col.label}
                  </label>
                  <input
                    type="text"
                    value={draft.statusLabels?.[col.key] ?? col.label}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        statusLabels: {
                          ...(draft.statusLabels || {}),
                          [col.key as PieceStatus]: e.target.value,
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Pre-launch test request cleanup */}
          <section className="bg-white rounded-2xl border border-rose-200/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Limpeza de solicitações para lançamento
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {piecesCount === 0
                  ? 'Painel zerado no momento. Nenhuma solicitação cadastrada.'
                  : `Atualmente existem ${piecesCount} solicitação(ões) cadastrada(s). Use esta opção para limpar pedidos de teste antes do lançamento oficial. Suas configurações serão mantidas.`}
              </p>
              {resetToast && (
                <p className="text-xs font-semibold text-emerald-700 mt-1.5">
                  Todas as solicitações foram removidas e o contador foi reiniciado para #1.
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {confirmReset ? (
                <>
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={async () => {
                      setResetting(true);
                      setErrorMsg('');
                      try {
                        await onResetPieces();
                        setConfirmReset(false);
                        setResetToast(true);
                        setTimeout(() => setResetToast(false), 3500);
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error ? err.message : 'Erro ao zerar solicitações.'
                        );
                      } finally {
                        setResetting(false);
                      }
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-50 whitespace-nowrap"
                  >
                    {resetting ? 'Limpando...' : 'Confirmar limpeza'}
                  </button>
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap"
                  >
                    Cancelar
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={piecesCount === 0}
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Zerar solicitações
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </form>
  );
}
