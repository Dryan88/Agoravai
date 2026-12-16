import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  DEFAULT_GMAIL_AUTOMATION,
  DEFAULT_HERO_BANNERS,
  DEFAULT_WORKSPACE_SETTINGS,
  getMemberById,
} from '../src/constants.ts';
import type {
  AuthBootstrapStatus,
  CreatePiecePayload,
  EmailDispatchLog,
  HeroBannerSlide,
  HistoryEntry,
  Piece,
  PieceStatus,
  PublicFormConfig,
  PublicRequestRecord,
  TeamMember,
  UpdatePieceDetailsPayload,
  WorkspaceSettings,
} from '../src/types.ts';
import {
  normalizeDomainList,
  validateCorporateEmail,
} from '../src/utils/email.ts';
import { sanitizeExternalUrl } from '../src/utils/workflow.ts';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  sanitizeAppearance,
} from '../src/utils/appearance.ts';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateNewPassword,
} from '../src/utils/passwordPolicy.ts';
import {
  clearFailedLogin,
  generateRecoveryCode,
  hashPassword,
  hashRecoveryCode,
  isRateLimited,
  recordFailedLogin,
  signSessionToken,
  verifyPassword,
  verifyRecoveryCode,
} from './auth.ts';

function getDbFilePath(): string {
  const override = process.env.ZAAZ_DB_PATH?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.resolve(process.cwd(), 'data', 'zaaz-db.json');
}

const VALID_STATUSES = new Set<PieceStatus>([
  'pedido_design',
  'em_producao',
  'aguardando_aprovacao',
  'ajustes_pedidos',
  'aprovado',
  'aguardando_agencia',
  'concluido',
  'cancelado',
]);

export function validateImageOrAssetUrl(
  raw: unknown,
  maxLen: number,
  label: string
): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') {
    throw new HttpError(400, `Formato inválido para ${label}.`);
  }
  const clean = raw.trim();
  if (!clean) return undefined;
  if (clean.length > maxLen) {
    throw new HttpError(400, `O arquivo de ${label} excede o tamanho máximo permitido.`);
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(clean)) {
    return clean;
  }
  const svgMatch = /^data:image\/svg\+xml;base64,([A-Za-z0-9+/=\s]+)$/i.exec(clean);
  if (svgMatch) {
    const decoded = Buffer.from(svgMatch[1].replace(/\s+/g, ''), 'base64').toString('utf-8');
    if (
      /<script\b/i.test(decoded) ||
      /\bon[a-z]+\s*=/i.test(decoded) ||
      /javascript:/i.test(decoded) ||
      /<foreignObject\b/i.test(decoded)
    ) {
      throw new HttpError(400, `SVG bloqueado por conter conteúdo inseguro em ${label}.`);
    }
    return clean;
  }
  if (clean.startsWith('/src/assets/') && !clean.includes('..') && /^\/src\/assets\/[A-Za-z0-9._/-]+$/.test(clean)) {
    return clean;
  }
  if (/^https?:\/\//i.test(clean)) {
    const safe = sanitizeExternalUrl(clean);
    if (!safe) {
      throw new HttpError(400, `URL inválida para ${label}.`);
    }
    return safe;
  }
  throw new HttpError(400, `Formato de imagem inválido para ${label}. Use PNG, JPG, WEBP, SVG seguro ou URL HTTPS.`);
}

function validateIsoDate(raw: unknown, label = 'Prazo'): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, `${label} inválido. Use o formato YYYY-MM-DD.`);
  }
  const clean = raw.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) {
    throw new HttpError(400, `${label} inválido. Use o formato YYYY-MM-DD.`);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new HttpError(400, `${label} contém uma data inexistente.`);
  }
  return clean;
}

function requireBoundedText(raw: unknown, maxLen: number, label: string): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new HttpError(400, `Informe o campo obrigatório: ${label}.`);
  }
  const clean = raw.trim();
  if (clean.length > maxLen) {
    throw new HttpError(400, `O campo "${label}" excede o limite de ${maxLen} caracteres.`);
  }
  return clean;
}

function optionalBoundedText(raw: unknown, maxLen: number, label: string): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') {
    throw new HttpError(400, `Formato inválido para "${label}".`);
  }
  const clean = raw.trim();
  if (!clean) return undefined;
  if (clean.length > maxLen) {
    throw new HttpError(400, `O campo "${label}" excede o limite de ${maxLen} caracteres.`);
  }
  return clean;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface DatabaseState {
  nextNumber: number;
  settings: WorkspaceSettings;
  pieces: Piece[];
}

function createInitialSeed(): DatabaseState {
  return {
    nextNumber: 1,
    settings: structuredClone(DEFAULT_WORKSPACE_SETTINGS),
    pieces: [],
  };
}

function normalizeMembersAdmin(members: TeamMember[]): { members: TeamMember[]; changed: boolean } {
  let changed = false;
  const hasAdmin = members.some((m) => Boolean(m.isAdmin));
  if (hasAdmin) {
    return { members, changed };
  }
  const firstApproverIdx = members.findIndex((m) => m.role === 'aprovador');
  const targetIdx = firstApproverIdx !== -1 ? firstApproverIdx : 0;
  const next = members.map((m, idx) =>
    idx === targetIdx ? { ...m, isAdmin: true } : m
  );
  changed = true;
  return { members: next, changed };
}

function normalizeUsername(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._@-]/g, '');
}

function defaultUsernameForMember(m: TeamMember, used: Set<string>): string {
  const baseRaw =
    m.username ||
    (m.id === 'design_zaaz'
      ? 'design'
      : m.id === 'agencia_parceira'
        ? 'agencia'
        : m.shortName || m.id || 'usuario');
  const base = normalizeUsername(baseRaw) || 'usuario';
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${base}${counter++}`;
  }
  used.add(candidate);
  return candidate;
}

function normalizeMembersAuth(members: TeamMember[]): { members: TeamMember[]; changed: boolean } {
  let changed = false;
  const used = new Set<string>();
  const next = members.map((m) => {
    const cleanUsername = defaultUsernameForMember(m, used);
    const loginEnabled = m.loginEnabled !== false;
    if (m.username !== cleanUsername || m.loginEnabled === undefined) {
      changed = true;
      return {
        ...m,
        username: cleanUsername,
        loginEnabled,
      };
    }
    return m;
  });
  return { members: next, changed };
}

export function sanitizeMemberForClient(m: TeamMember): TeamMember {
  const {
    passwordHash,
    recoveryCodeHash,
    recoveryCodeExpiresAt,
    ...rest
  } = m;
  const recoveryValid =
    Boolean(recoveryCodeHash) &&
    Boolean(recoveryCodeExpiresAt) &&
    new Date(recoveryCodeExpiresAt!).getTime() > Date.now();
  return {
    ...rest,
    username: rest.username || normalizeUsername(rest.shortName || rest.id),
    loginEnabled: rest.loginEnabled !== false,
    hasPassword: Boolean(passwordHash),
    mustChangePassword: Boolean(rest.mustChangePassword),
    hasRecoveryCode: recoveryValid,
  };
}

export function sanitizeSettingsForClient(settings: WorkspaceSettings): WorkspaceSettings {
  return {
    ...settings,
    members: (settings.members || []).map(sanitizeMemberForClient),
  };
}

function ensureStore(): DatabaseState {
  const dbFile = getDbFilePath();
  const dataDir = path.dirname(dbFile);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(dbFile)) {
    const seed = createInitialSeed();
    fs.writeFileSync(dbFile, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(dbFile, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    if (!parsed.settings) {
      parsed.settings = structuredClone(DEFAULT_WORKSPACE_SETTINGS);
      saveStore(parsed as DatabaseState);
    } else {
      let dirty = false;
      const merged: WorkspaceSettings = {
        ...structuredClone(DEFAULT_WORKSPACE_SETTINGS),
        ...parsed.settings,
      };
      if (parsed.settings.agencyAccessEnabled === undefined) {
        merged.agencyAccessEnabled = true;
        dirty = true;
      }
      if (parsed.settings.heroBanners === undefined) {
        merged.heroBanners = structuredClone(DEFAULT_HERO_BANNERS);
        dirty = true;
      }
      if (parsed.settings.heroBannerIntervalSec === undefined) {
        merged.heroBannerIntervalSec = 6;
        dirty = true;
      }
      if (parsed.settings.corporateEmailDomains === undefined) {
        merged.corporateEmailDomains = [];
        dirty = true;
      }
      if (parsed.settings.gmailAutomation === undefined) {
        merged.gmailAutomation = structuredClone(DEFAULT_GMAIL_AUTOMATION);
        dirty = true;
      }
      if (parsed.settings.appearance === undefined) {
        merged.appearance = structuredClone(DEFAULT_APPEARANCE_SETTINGS);
        dirty = true;
      } else {
        const cleanAppearance = sanitizeAppearance(
          parsed.settings.appearance,
          DEFAULT_APPEARANCE_SETTINGS
        );
        if (JSON.stringify(cleanAppearance) !== JSON.stringify(parsed.settings.appearance)) {
          merged.appearance = cleanAppearance;
          dirty = true;
        }
      }
      if (parsed.settings.configRevision === undefined) {
        merged.configRevision = 0;
        dirty = true;
      }
      const adminNormalized = normalizeMembersAuth(
        normalizeMembersAdmin(merged.members || []).members
      );
      if (
        normalizeMembersAdmin(merged.members || []).changed ||
        adminNormalized.changed
      ) {
        merged.members = adminNormalized.members;
        dirty = true;
      }
      if (JSON.stringify(merged) !== JSON.stringify(parsed.settings)) {
        parsed.settings = merged;
        dirty = true;
      }
      if (dirty) {
        saveStore(parsed as DatabaseState);
      }
    }
    if (!Array.isArray(parsed.pieces)) {
      parsed.pieces = [];
    }
    if (typeof parsed.nextNumber !== 'number') {
      parsed.nextNumber = 1;
    }
    return parsed as DatabaseState;
  } catch {
    const seed = createInitialSeed();
    fs.writeFileSync(dbFile, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

function saveStore(state: DatabaseState): void {
  const dbFile = getDbFilePath();
  const dataDir = path.dirname(dbFile);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  fs.writeFileSync(dbFile, JSON.stringify(state, null, 2), 'utf-8');
}

function requireActor(actorId: string | undefined, members: TeamMember[]): TeamMember {
  if (!actorId) {
    throw new HttpError(403, 'Perfil do usuário não identificado para esta operação.');
  }
  const found = members.find((m) => m.id === actorId);
  if (!found) {
    throw new HttpError(403, 'Usuário não autorizado ou perfil inexistente.');
  }
  return found;
}

function requireAdmin(actorId: string | undefined, members: TeamMember[]): TeamMember {
  const actor = requireActor(actorId, members);
  if (!actor.isAdmin) {
    throw new HttpError(
      403,
      'Acesso restrito: somente o perfil ADM pode realizar configurações ou alterações administrativas.'
    );
  }
  return actor;
}

function generateProtocol(origin: 'marketing' | 'agencia', num: number): string {
  const prefix = origin === 'agencia' ? 'AGN' : 'MKT';
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = String(100000 + num * 7919).slice(0, 6);
  return `${prefix}-${y}-${y}${m}${d}${suffix}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatShortBr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

interface DesignerCandidateScore {
  member: TeamMember;
  activeQueueCount: number;
  weightedActiveLoad: number;
  periodQueueCount: number;
  completedLast30d: number;
  onTimeRate: number;
  score: number;
}

function selectBestDesigner(
  pieces: Piece[],
  members: TeamMember[],
  targetDueDate: string,
  preferredDesignerId?: string
): {
  designer: TeamMember;
  reason: string;
} | null {
  const designers = members.filter((m) => m.role === 'design');
  if (designers.length === 0) return null;

  if (preferredDesignerId) {
    const manual = designers.find((d) => d.id === preferredDesignerId);
    if (manual) {
      return {
        designer: manual,
        reason: `Atribuído manualmente para ${manual.shortName} na abertura do pedido.`,
      };
    }
  }

  const nowMs = Date.now();
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const periodWindowEnd = addDaysIso(targetDueDate, 2);

  const candidates: DesignerCandidateScore[] = designers.map((designer) => {
    const assignedPieces = pieces.filter((p) => {
      if (p.status === 'cancelado' || p.origin !== 'marketing') return false;
      if (p.assignedDesignId) return p.assignedDesignId === designer.id;
      return designers.length === 1;
    });

    const activePieces = assignedPieces.filter(
      (p) =>
        p.status === 'pedido_design' ||
        p.status === 'em_producao' ||
        p.status === 'ajustes_pedidos'
    );

    let weightedActiveLoad = 0;
    for (const p of activePieces) {
      if (p.status === 'ajustes_pedidos') {
        weightedActiveLoad += 1.25;
      } else {
        weightedActiveLoad += 1;
      }
    }

    const periodQueueCount = activePieces.filter(
      (p) => p.dueDate <= periodWindowEnd
    ).length;

    const recentDelivered = assignedPieces.filter((p) => {
      const updatedMs = new Date(p.updatedAt).getTime();
      const delivered =
        p.status === 'aguardando_aprovacao' ||
        p.status === 'aprovado' ||
        p.status === 'aguardando_agencia' ||
        p.status === 'concluido';
      return delivered && !Number.isNaN(updatedMs) && updatedMs >= thirtyDaysAgoMs;
    });

    const completedLast30d = recentDelivered.length;
    const onTimeDelivered = recentDelivered.filter(
      (p) => p.updatedAt.slice(0, 10) <= p.dueDate
    ).length;
    const onTimeRate =
      completedLast30d > 0
        ? Math.round((onTimeDelivered / completedLast30d) * 100)
        : 100;

    // Lower score wins: prioritizes smallest active & period queue, breaking ties with higher 30d productivity & on-time rate.
    const score =
      weightedActiveLoad * 10 +
      periodQueueCount * 6 -
      Math.min(completedLast30d, 10) * 0.4 -
      (onTimeRate - 50) * 0.02;

    return {
      member: designer,
      activeQueueCount: activePieces.length,
      weightedActiveLoad,
      periodQueueCount,
      completedLast30d,
      onTimeRate,
      score,
    };
  });

  candidates.sort((a, b) => {
    if (Math.abs(a.score - b.score) > 0.001) return a.score - b.score;
    if (a.activeQueueCount !== b.activeQueueCount) {
      return a.activeQueueCount - b.activeQueueCount;
    }
    if (a.periodQueueCount !== b.periodQueueCount) {
      return a.periodQueueCount - b.periodQueueCount;
    }
    return b.completedLast30d - a.completedLast30d;
  });

  const chosen = candidates[0];
  const dueBr = formatShortBr(targetDueDate);
  const reason =
    candidates.length === 1
      ? `Atribuído automaticamente para ${chosen.member.shortName} (fila atual: ${chosen.activeQueueCount} demanda(s) ativa(s), ${chosen.periodQueueCount} no período até ${dueBr}).`
      : `Atribuído automaticamente para ${chosen.member.shortName}: menor fila no período (${chosen.activeQueueCount} demanda(s) ativa(s), ${chosen.periodQueueCount} até ${dueBr}, ${chosen.completedLast30d} concluída(s) nos últimos 30d).`;

  return {
    designer: chosen.member,
    reason,
  };
}

export function getSettings(): WorkspaceSettings {
  const state = ensureStore();
  return sanitizeSettingsForClient(state.settings);
}

export function getAuthorizedMemberById(memberId: string): TeamMember | null {
  const state = ensureStore();
  const found = state.settings.members.find((m) => m.id === memberId);
  if (!found || found.loginEnabled === false) return null;
  if (found.role === 'agencia' && state.settings.agencyAccessEnabled === false) {
    return null;
  }
  return found;
}

export function getAuthStatus(): AuthBootstrapStatus {
  const state = ensureStore();
  const hasEnvAdminPasscode = Boolean(process.env.AUTH_ADMIN_PASSCODE?.trim());
  const anyPasswordSet = state.settings.members.some((m) => Boolean(m.passwordHash));
  const primaryAdmin =
    state.settings.members.find((m) => m.isAdmin) ?? state.settings.members[0];

  return {
    bootstrapRequired: !hasEnvAdminPasscode && !anyPasswordSet,
    suggestedAdminName: primaryAdmin?.name,
    suggestedAdminUsername: primaryAdmin?.username || 'mauricio',
    companyName: state.settings.companyName,
    brandWordmark: state.settings.brandWordmark,
    panelTitle: state.settings.panelTitle,
    internalSectorName: state.settings.internalSectorName,
    websiteUrl: sanitizeExternalUrl(state.settings.websiteUrl) || undefined,
    brandPrimaryColor: state.settings.brandPrimaryColor,
    brandAccentColor: state.settings.brandAccentColor,
    logoDataUrl: state.settings.logoDataUrl,
    heroBanners: state.settings.heroBanners,
    heroBannerIntervalSec: state.settings.heroBannerIntervalSec,
    appearance: sanitizeAppearance(state.settings.appearance, DEFAULT_APPEARANCE_SETTINGS),
  };
}

export function getPublicFormConfig(): PublicFormConfig {
  const state = ensureStore();
  const s = state.settings;
  return {
    companyName: s.companyName,
    brandWordmark: s.brandWordmark,
    internalSectorName: s.internalSectorName,
    designTeamName: s.designTeamName,
    websiteUrl: sanitizeExternalUrl(s.websiteUrl) || undefined,
    brandPrimaryColor: s.brandPrimaryColor,
    brandAccentColor: s.brandAccentColor,
    logoDataUrl: s.logoDataUrl,
    formTitle: s.formTitle,
    formDescription: s.formDescription,
    formBannerImageUrl: s.formBannerImageUrl,
    formBannerTitle: s.formBannerTitle,
    formBannerMessage: s.formBannerMessage,
    serviceSlas: s.serviceSlas,
    clientDepartments: s.clientDepartments,
    channels: s.channels,
    allowUrgentRequests: s.allowUrgentRequests,
    corporateEmailDomains: s.corporateEmailDomains,
    defaultExternalApproverIds: s.defaultExternalApproverIds,
    approvers: s.members
      .filter((m) => m.role === 'aprovador')
      .map((m) => ({
        id: m.id,
        shortName: m.shortName,
        role: m.role,
        avatarInitial: m.avatarInitial,
        avatarUrl: m.avatarUrl,
        accentColor: m.accentColor,
      })),
    appearance: sanitizeAppearance(s.appearance, DEFAULT_APPEARANCE_SETTINGS),
  };
}

export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH };

function assertStrongNewPassword(password: string, username?: string): void {
  const check = validateNewPassword(password, { username });
  if (!check.valid) {
    throw new HttpError(400, check.error || 'A senha não atende aos requisitos de segurança.');
  }
}

export function bootstrapFirstAdmin(
  usernameInput: string,
  passwordInput: string
): {
  token: string;
  member: TeamMember;
  settings: WorkspaceSettings;
} {
  const state = ensureStore();
  const hasEnvAdminPasscode = Boolean(process.env.AUTH_ADMIN_PASSCODE?.trim());
  const anyPasswordSet = state.settings.members.some((m) => Boolean(m.passwordHash));
  if (hasEnvAdminPasscode || anyPasswordSet) {
    throw new HttpError(
      409,
      'O acesso inicial de administrador já foi configurado. Faça login normalmente.'
    );
  }

  const cleanUsername = normalizeUsername(usernameInput || '');
  if (cleanUsername.length < 3) {
    throw new HttpError(400, 'Informe um login de usuário com pelo menos 3 caracteres.');
  }
  assertStrongNewPassword(passwordInput, cleanUsername);

  const adminIdx = state.settings.members.findIndex((m) => Boolean(m.isAdmin));
  const targetIdx = adminIdx !== -1 ? adminIdx : 0;
  const conflict = state.settings.members.some(
    (m, idx) => idx !== targetIdx && normalizeUsername(m.username || '') === cleanUsername
  );
  if (conflict) {
    throw new HttpError(400, 'Este nome de login já está em uso por outro integrante.');
  }

  state.settings.members[targetIdx] = {
    ...state.settings.members[targetIdx],
    username: cleanUsername,
    isAdmin: true,
    loginEnabled: true,
    passwordHash: hashPassword(passwordInput),
    mustChangePassword: false,
    recoveryCodeHash: undefined,
    recoveryCodeExpiresAt: undefined,
  };
  saveStore(state);

  const member = state.settings.members[targetIdx];
  const token = signSessionToken(member.id);
  return {
    token,
    member: sanitizeMemberForClient(member),
    settings: sanitizeSettingsForClient(state.settings),
  };
}

export function loginWithCredentials(
  usernameInput: string,
  passwordInput: string,
  rateKey: string
): {
  token: string;
  member: TeamMember;
  mustChangePassword: boolean;
  settings: WorkspaceSettings;
} {
  if (isRateLimited(rateKey)) {
    throw new HttpError(
      429,
      'Muitas tentativas de login seguidas. Aguarde alguns minutos e tente novamente.'
    );
  }

  const state = ensureStore();
  const cleanUser = normalizeUsername(usernameInput || '');
  if (!cleanUser || !passwordInput || passwordInput.length > 128) {
    recordFailedLogin(rateKey);
    throw new HttpError(400, 'Informe login e senha para entrar.');
  }

  const member = state.settings.members.find(
    (m) => normalizeUsername(m.username || m.shortName || m.id) === cleanUser
  );

  if (!member) {
    recordFailedLogin(rateKey);
    throw new HttpError(401, 'Login ou senha inválidos.');
  }

  const envAdminPass = process.env.AUTH_ADMIN_PASSCODE?.trim();
  let envMatch = false;
  if (envAdminPass && member.isAdmin) {
    const a = Buffer.from(passwordInput, 'utf-8');
    const b = Buffer.from(envAdminPass, 'utf-8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      envMatch = true;
    }
  }

  const hashMatch = verifyPassword(passwordInput, member.passwordHash);
  if (!envMatch && !hashMatch) {
    recordFailedLogin(rateKey);
    if (!member.passwordHash && !envMatch) {
      throw new HttpError(
        401,
        'Este usuário ainda não possui senha cadastrada. Solicite ao ADM para definir sua senha em Configurações.'
      );
    }
    throw new HttpError(401, 'Login ou senha inválidos.');
  }

  if (member.loginEnabled === false) {
    throw new HttpError(
      403,
      'Seu acesso ao aplicativo está desativado pelo administrador.'
    );
  }

  if (member.role === 'agencia' && state.settings.agencyAccessEnabled === false) {
    throw new HttpError(
      403,
      `O acesso ao painel da ${state.settings.agencyShortName} está pausado pelo administrador.`
    );
  }

  clearFailedLogin(rateKey);
  const token = signSessionToken(member.id);
  return {
    token,
    member: sanitizeMemberForClient(member),
    mustChangePassword: Boolean(member.mustChangePassword),
    settings: sanitizeSettingsForClient(state.settings),
  };
}

export function changeOwnPassword(
  actorId: string,
  currentPassword: string | undefined,
  newPassword: string
): { member: TeamMember; settings: WorkspaceSettings } {
  const state = ensureStore();
  const actor = requireActor(actorId, state.settings.members);
  assertStrongNewPassword(newPassword, actor.username || actor.shortName);

  if (!actor.mustChangePassword) {
    if (!currentPassword || !verifyPassword(currentPassword, actor.passwordHash)) {
      throw new HttpError(401, 'Senha atual incorreta.');
    }
  }
  if (actor.passwordHash && verifyPassword(newPassword, actor.passwordHash)) {
    throw new HttpError(400, 'A nova senha deve ser diferente da senha atual.');
  }

  const idx = state.settings.members.findIndex((m) => m.id === actor.id);
  state.settings.members[idx] = {
    ...state.settings.members[idx],
    passwordHash: hashPassword(newPassword),
    mustChangePassword: false,
    recoveryCodeHash: undefined,
    recoveryCodeExpiresAt: undefined,
  };
  saveStore(state);
  return {
    member: sanitizeMemberForClient(state.settings.members[idx]),
    settings: sanitizeSettingsForClient(state.settings),
  };
}

export function adminSetMemberPassword(
  actorId: string,
  targetMemberId: string,
  newPassword: string,
  mustChangePassword = false
): { member: TeamMember; settings: WorkspaceSettings } {
  const state = ensureStore();
  requireAdmin(actorId, state.settings.members);
  const idx = state.settings.members.findIndex((m) => m.id === targetMemberId);
  if (idx === -1) {
    throw new HttpError(404, 'Usuário não encontrado.');
  }
  const targetMember = state.settings.members[idx];
  assertStrongNewPassword(newPassword, targetMember.username || targetMember.shortName);

  state.settings.members[idx] = {
    ...state.settings.members[idx],
    passwordHash: hashPassword(newPassword),
    mustChangePassword: Boolean(mustChangePassword),
    recoveryCodeHash: undefined,
    recoveryCodeExpiresAt: undefined,
  };
  saveStore(state);
  return {
    member: sanitizeMemberForClient(state.settings.members[idx]),
    settings: sanitizeSettingsForClient(state.settings),
  };
}

export function adminGenerateRecoveryCode(
  actorId: string,
  targetMemberId: string
): {
  recoveryCode: string;
  expiresAt: string;
  member: TeamMember;
  settings: WorkspaceSettings;
} {
  const state = ensureStore();
  requireAdmin(actorId, state.settings.members);
  const idx = state.settings.members.findIndex((m) => m.id === targetMemberId);
  if (idx === -1) {
    throw new HttpError(404, 'Usuário não encontrado.');
  }

  const code = generateRecoveryCode();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  state.settings.members[idx] = {
    ...state.settings.members[idx],
    recoveryCodeHash: hashRecoveryCode(code),
    recoveryCodeExpiresAt: expiresAt,
  };
  saveStore(state);
  return {
    recoveryCode: code,
    expiresAt,
    member: sanitizeMemberForClient(state.settings.members[idx]),
    settings: sanitizeSettingsForClient(state.settings),
  };
}

export function resetPasswordWithRecoveryCode(
  usernameInput: string,
  recoveryCode: string,
  newPassword: string,
  rateKey: string
): {
  token: string;
  member: TeamMember;
  settings: WorkspaceSettings;
} {
  if (isRateLimited(rateKey)) {
    throw new HttpError(
      429,
      'Muitas tentativas de redefinição. Aguarde alguns minutos e tente novamente.'
    );
  }

  const state = ensureStore();
  const cleanUser = normalizeUsername(usernameInput || '');
  const memberIdx = state.settings.members.findIndex(
    (m) => normalizeUsername(m.username || m.shortName || m.id) === cleanUser
  );
  if (memberIdx === -1) {
    recordFailedLogin(rateKey);
    throw new HttpError(401, 'Usuário ou código de recuperação inválido.');
  }

  const member = state.settings.members[memberIdx];
  if (member.loginEnabled === false) {
    throw new HttpError(403, 'Este acesso está bloqueado pelo administrador.');
  }

  const notExpired =
    Boolean(member.recoveryCodeExpiresAt) &&
    new Date(member.recoveryCodeExpiresAt!).getTime() > Date.now();
  if (!notExpired || !verifyRecoveryCode(recoveryCode, member.recoveryCodeHash)) {
    recordFailedLogin(rateKey);
    throw new HttpError(
      401,
      'Código de recuperação inválido ou expirado. Peça um novo código ao ADM.'
    );
  }

  assertStrongNewPassword(newPassword, member.username || member.shortName);
  if (member.passwordHash && verifyPassword(newPassword, member.passwordHash)) {
    throw new HttpError(400, 'Escolha uma nova senha diferente da senha anterior.');
  }

  clearFailedLogin(rateKey);
  state.settings.members[memberIdx] = {
    ...member,
    passwordHash: hashPassword(newPassword),
    mustChangePassword: false,
    recoveryCodeHash: undefined,
    recoveryCodeExpiresAt: undefined,
  };
  saveStore(state);

  const updated = state.settings.members[memberIdx];
  const token = signSessionToken(updated.id);
  return {
    token,
    member: sanitizeMemberForClient(updated),
    settings: sanitizeSettingsForClient(state.settings),
  };
}

export function updateSettings(
  next: WorkspaceSettings,
  actorId?: string
): {
  settings: WorkspaceSettings;
  pieces: Piece[];
} {
  const state = ensureStore();
  const actorUser = requireAdmin(actorId, state.settings.members);
  const actorRemainsInNext = (next.members || []).some((m) => m.id === actorUser.id);
  let fallbackAdminCredsUsed = false;

  const existingById = new Map(state.settings.members.map((m) => [m.id, m]));
  const usedUsernames = new Set<string>();

  const members: TeamMember[] = (next.members || []).map((m) => {
    const cleanName = m.name.trim() || 'Agente';
    const cleanShort = m.shortName.trim() || cleanName.split(' ')[0];
    const existing = existingById.get(m.id);
    const shouldInheritActorCreds =
      !existing && !actorRemainsInNext && Boolean(m.isAdmin) && !fallbackAdminCredsUsed;
    if (shouldInheritActorCreds) {
      fallbackAdminCredsUsed = true;
    }
    const credSource = existing ?? (shouldInheritActorCreds ? actorUser : undefined);

    const rawUser = normalizeUsername(m.username || existing?.username || cleanShort || m.id);
    if (!rawUser || rawUser.length < 3) {
      throw new HttpError(
        400,
        `O login de acesso de "${cleanName}" precisa ter pelo menos 3 caracteres válidos.`
      );
    }
    if (usedUsernames.has(rawUser)) {
      throw new HttpError(
        400,
        `O login "${rawUser}" está duplicado. Cada usuário deve ter um login único.`
      );
    }
    usedUsernames.add(rawUser);

    const cleanGoogleEmail = m.googleEmail?.trim().toLowerCase() || undefined;

    return {
      ...m,
      name: cleanName,
      shortName: cleanShort,
      username: rawUser,
      googleEmail: cleanGoogleEmail,
      loginEnabled: m.loginEnabled !== false,
      roleLabel: m.roleLabel.trim() || 'Equipe',
      sector:
        m.role === 'design'
          ? next.designTeamName.trim() || 'Design'
          : m.role === 'agencia'
            ? next.agencyShortName.trim() || 'Agência'
            : next.internalSectorName.trim() || 'Marketing',
      avatarInitial: (m.avatarInitial || cleanShort.charAt(0) || 'A').toUpperCase().slice(0, 1),
      avatarUrl: validateImageOrAssetUrl(m.avatarUrl, 2_000_000, `foto de ${cleanShort}`),
      accentColor: m.accentColor || '#4F46E5',
      isAdmin: Boolean(m.isAdmin),
      // Always preserve server-side password & recovery hashes
      passwordHash: credSource?.passwordHash,
      mustChangePassword: credSource?.mustChangePassword,
      recoveryCodeHash: credSource?.recoveryCodeHash,
      recoveryCodeExpiresAt: credSource?.recoveryCodeExpiresAt,
    };
  });

  if (!members.some((m) => m.role === 'aprovador')) {
    throw new HttpError(400, 'É necessário manter pelo menos 1 aprovador interno.');
  }
  if (!members.some((m) => m.role === 'design')) {
    throw new HttpError(400, 'É necessário manter pelo menos 1 perfil de Design.');
  }
  if (!members.some((m) => m.role === 'agencia')) {
    throw new HttpError(400, 'É necessário manter pelo menos 1 perfil de Agência.');
  }
  if (!members.some((m) => Boolean(m.isAdmin))) {
    throw new HttpError(400, 'É necessário manter pelo menos 1 perfil ADM ativo.');
  }

  const sanitizedSlas = (next.serviceSlas || [])
    .filter((s) => s.name.trim())
    .map((s) => ({
      id: s.id || `sla-${Date.now().toString(36)}`,
      name: s.name.trim(),
      slaDays: Math.max(0, Math.min(90, Number(s.slaDays) || 0)),
      description: s.description?.trim() || '',
      active: s.active !== false,
    }));

  if (sanitizedSlas.length === 0) {
    throw new HttpError(400, 'É necessário manter pelo menos 1 tipo de peça / prazo de atendimento.');
  }

  const sanitizedDepartments = (next.clientDepartments || [])
    .map((d) => d.trim())
    .filter(Boolean);

  const sanitizedChannels = (next.channels || [])
    .map((c) => c.trim())
    .filter(Boolean);

  const sanitizedBanners: HeroBannerSlide[] = Array.isArray(next.heroBanners)
    ? next.heroBanners
        .filter((b) => b && typeof b.imageDataUrl === 'string' && b.imageDataUrl.trim())
        .slice(0, 12)
        .map((b, idx) => ({
          id: b.id || `banner-${Date.now().toString(36)}-${idx}`,
          title: b.title?.trim() || undefined,
          imageDataUrl:
            validateImageOrAssetUrl(b.imageDataUrl, 3_500_000, `banner #${idx + 1}`) || '',
        }))
        .filter((b) => Boolean(b.imageDataUrl))
    : structuredClone(DEFAULT_HERO_BANNERS);

  const rawWebsite = next.websiteUrl?.trim() || '';
  let cleanWebsiteUrl = '';
  if (rawWebsite) {
    const validated = sanitizeExternalUrl(rawWebsite);
    if (!validated) {
      throw new HttpError(
        400,
        'Link do site inválido. Use um endereço válido começando com https:// ou www.'
      );
    }
    cleanWebsiteUrl = validated;
  }

  const validApproverIds = new Set(
    members.filter((m) => m.role === 'aprovador').map((m) => m.id)
  );
  const filteredDefaultApprovers = (next.defaultExternalApproverIds || []).filter((id) =>
    validApproverIds.has(id)
  );
  const nextConfigRevision =
    Math.max(Number(state.settings.configRevision || 0), Number(next.configRevision || 0)) + 1;

  const sanitized: WorkspaceSettings = {
    companyName: next.companyName.trim() || 'Minha Empresa',
    brandWordmark: next.brandWordmark.trim() || 'Marca',
    panelTitle: next.panelTitle.trim() || 'Painel de Aprovação',
    websiteUrl: cleanWebsiteUrl || undefined,
    internalSectorName: next.internalSectorName.trim() || 'Marketing',
    designTeamName: next.designTeamName.trim() || 'Design',
    agencyName: next.agencyName.trim() || 'Agência Parceira',
    agencyShortName: next.agencyShortName.trim() || 'Agência',
    brandPrimaryColor: next.brandPrimaryColor || '#EA1D2C',
    brandAccentColor: next.brandAccentColor || '#FFB800',
    logoDataUrl: validateImageOrAssetUrl(next.logoDataUrl, 1_500_000, 'logotipo da empresa'),
    heroBanners: sanitizedBanners,
    heroBannerIntervalSec: Math.max(
      3,
      Math.min(30, Number(next.heroBannerIntervalSec ?? 6))
    ),
    members,
    serviceSlas: sanitizedSlas,
    warningDaysThreshold: Math.max(0, Math.min(30, Number(next.warningDaysThreshold ?? 2))),
    clientDepartments:
      sanitizedDepartments.length > 0
        ? sanitizedDepartments
        : DEFAULT_WORKSPACE_SETTINGS.clientDepartments,
    channels:
      sanitizedChannels.length > 0 ? sanitizedChannels : DEFAULT_WORKSPACE_SETTINGS.channels,
    statusLabels: {
      ...DEFAULT_WORKSPACE_SETTINGS.statusLabels,
      ...(next.statusLabels || {}),
    },
    formTitle: next.formTitle?.trim() || DEFAULT_WORKSPACE_SETTINGS.formTitle,
    formDescription: next.formDescription?.trim() || DEFAULT_WORKSPACE_SETTINGS.formDescription,
    formBannerImageUrl: validateImageOrAssetUrl(
      next.formBannerImageUrl,
      3_000_000,
      'banner do formulário'
    ),
    formBannerTitle: next.formBannerTitle?.trim() || undefined,
    formBannerMessage: next.formBannerMessage?.trim() || undefined,
    defaultExternalApproverIds:
      filteredDefaultApprovers.length > 0
        ? filteredDefaultApprovers
        : [members.find((m) => m.role === 'aprovador')?.id ?? members[0].id],
    allowUrgentRequests: next.allowUrgentRequests !== false,
    agencyAccessEnabled: next.agencyAccessEnabled !== false,
    corporateEmailDomains: normalizeDomainList(next.corporateEmailDomains),
    gmailAutomation: {
      enabled: next.gmailAutomation?.enabled !== false,
      sendOnCreate: next.gmailAutomation?.sendOnCreate !== false,
      sendOnComplete: next.gmailAutomation?.sendOnComplete !== false,
      senderName:
        next.gmailAutomation?.senderName?.trim() ||
        `${next.internalSectorName?.trim() || 'Comunicação Interna'} · ${next.companyName?.trim() || 'Unimed'}`,
      signature:
        next.gmailAutomation?.signature?.trim() ||
        DEFAULT_GMAIL_AUTOMATION.signature,
    },
    appearance: sanitizeAppearance(
      next.appearance,
      state.settings.appearance ?? DEFAULT_APPEARANCE_SETTINGS
    ),
    settingsUpdatedAt: new Date().toISOString(),
    configRevision: nextConfigRevision,
  };

  // Propagate renamed agent names to active pieces, approval chains & assigned designers
  const memberMap = new Map(members.map((m) => [m.id, m]));
  state.pieces = state.pieces.map((piece) => {
    const req = memberMap.get(piece.requesterId);
    const assigned = piece.assignedDesignId ? memberMap.get(piece.assignedDesignId) : undefined;
    return {
      ...piece,
      requesterName:
        piece.requesterId === 'cliente_interno'
          ? piece.requesterName
          : req
            ? req.shortName
            : piece.requesterName,
      assignedDesignName: assigned ? assigned.shortName : piece.assignedDesignName,
      approvalChain: piece.approvalChain.map((step) => {
        const m = memberMap.get(step.memberId);
        return m ? { ...step, memberName: m.shortName } : step;
      }),
    };
  });

  state.settings = sanitized;
  saveStore(state);
  return {
    settings: sanitizeSettingsForClient(state.settings),
    pieces: state.pieces,
  };
}

export function listPieces(): Piece[] {
  const state = ensureStore();
  return state.pieces;
}

export function listPiecesForMember(memberId: string): Piece[] {
  const state = ensureStore();
  const actor = requireActor(memberId, state.settings.members);
  if (actor.role === 'agencia' && !actor.isAdmin) {
    return state.pieces.filter(
      (p) =>
        p.origin === 'agencia' ||
        p.status === 'aguardando_agencia' ||
        p.requiresAgencyApproval
    );
  }
  if (actor.role === 'design' && !actor.isAdmin) {
    return state.pieces.filter((p) => p.origin === 'marketing');
  }
  return state.pieces;
}

export function createPiece(
  payload: CreatePiecePayload,
  actorId?: string,
  options?: { protocolOverride?: string }
): Piece {
  const state = ensureStore();
  const members = state.settings.members;
  const isClientPortal = payload.initialMode === 'client_portal';

  const cleanExternalRequestId = optionalBoundedText(
    payload.externalRequestId,
    128,
    'Identificador externo'
  );
  if (cleanExternalRequestId) {
    const duplicate = state.pieces.find(
      (p) => p.externalRequestId === cleanExternalRequestId
    );
    if (duplicate) {
      return duplicate;
    }
  }

  const cleanTitle = requireBoundedText(payload.title, 160, 'Título da peça');
  const cleanFormat = requireBoundedText(payload.format, 120, 'Tipo / formato da peça');
  const cleanChannel = requireBoundedText(payload.channel, 120, 'Canal de veiculação');
  const cleanBriefing = requireBoundedText(payload.briefing, 6000, 'Briefing');
  const cleanDueDate = validateIsoDate(payload.dueDate, 'Prazo de entrega');
  const cleanDimensions = optionalBoundedText(payload.dimensions, 120, 'Dimensões');
  const cleanCopyText = optionalBoundedText(payload.copyText, 4000, 'Texto / Copy');
  const cleanUrgencyReason = optionalBoundedText(payload.urgencyReason, 400, 'Motivo da urgência');
  const cleanDepartment = optionalBoundedText(payload.clientDepartment, 120, 'Setor solicitante');
  const cleanCustomName = optionalBoundedText(payload.requesterCustomName, 120, 'Nome do solicitante');

  let cleanFileUrl: string | undefined;
  if (typeof payload.fileUrl === 'string' && payload.fileUrl.trim()) {
    const validatedFileUrl = sanitizeExternalUrl(payload.fileUrl);
    if (!validatedFileUrl) {
      throw new HttpError(400, 'Link de referência inválido. Utilize uma URL iniciando com https:// ou http://.');
    }
    cleanFileUrl = validatedFileUrl;
  }
  const cleanPreviewImage = validateImageOrAssetUrl(
    payload.previewImage,
    3_500_000,
    'imagem de referência'
  );

  let requester: TeamMember | null = null;
  if (!isClientPortal) {
    const actor = requireActor(actorId || payload.requesterId, members);
    if (payload.initialMode === 'agency_submission') {
      if (actor.role === 'agencia' && state.settings.agencyAccessEnabled === false) {
        throw new HttpError(403, 'O acesso ao portal da agência está desabilitado pelo administrador.');
      }
      if (actor.role !== 'agencia' && actor.role !== 'aprovador' && !actor.isAdmin) {
        throw new HttpError(403, 'Seu perfil não tem permissão para enviar peças pela agência.');
      }
    } else {
      if (actor.role !== 'aprovador' && !actor.isAdmin) {
        throw new HttpError(
          403,
          'Somente a equipe de Comunicação Interna ou ADM pode abrir solicitações internas.'
        );
      }
    }
    requester = getMemberById(payload.requesterId || actor.id, members);
  }

  let normalizedRequesterEmail: string | undefined;
  const rawEmail = payload.requesterEmail?.trim() || '';
  if (isClientPortal || rawEmail) {
    const emailCheck = validateCorporateEmail(
      rawEmail,
      state.settings.corporateEmailDomains
    );
    if (!emailCheck.valid) {
      throw new HttpError(400, emailCheck.error || 'E-mail corporativo inválido.');
    }
    normalizedRequesterEmail = emailCheck.normalized;
  }

  const effectiveOrigin = isClientPortal ? 'marketing' : payload.origin === 'agencia' ? 'agencia' : 'marketing';
  const effectiveRequiresAgency = isClientPortal ? false : Boolean(payload.requiresAgencyApproval);
  const effectiveUrgent = isClientPortal && state.settings.allowUrgentRequests === false
    ? false
    : Boolean(payload.isUrgent);

  const num = state.nextNumber++;
  const nowIso = new Date().toISOString();

  const requesterName = isClientPortal
    ? cleanCustomName || 'Cliente Interno'
    : requester!.shortName;

  const requesterFullName = isClientPortal
    ? `${requesterName}${cleanDepartment ? ` (${cleanDepartment})` : ''}`
    : requester!.name;

  const firstFallbackApprover =
    members.find((m) => m.role === 'aprovador')?.id ?? members[0].id;
  const rawApproverIds = isClientPortal
    ? state.settings.defaultExternalApproverIds?.length > 0
      ? state.settings.defaultExternalApproverIds
      : [firstFallbackApprover]
    : payload.approverIds && payload.approverIds.length > 0
      ? payload.approverIds
      : [firstFallbackApprover];

  const approvalChain = rawApproverIds.map((id, idx) => {
    const member = getMemberById(id, members);
    return {
      order: idx + 1,
      memberId: member.id,
      memberName: member.shortName,
      isFinal: idx === rawApproverIds.length - 1,
      status: 'pending' as const,
    };
  });

  const initialStatus: PieceStatus =
    payload.initialMode === 'request_design' || isClientPortal
      ? 'pedido_design'
      : 'aguardando_aprovacao';

  // Automatic designer queue balancing & assignment when entering the design queue
  const shouldAssignDesign =
    effectiveOrigin === 'marketing' &&
    (payload.initialMode === 'request_design' || isClientPortal);

  const assignment = shouldAssignDesign
    ? selectBestDesigner(
        state.pieces,
        members,
        cleanDueDate,
        isClientPortal ? undefined : payload.assignedDesignId
      )
    : null;

  const actionText = isClientPortal
    ? `Solicitação recebida via Formulário (${cleanDepartment || 'Cliente Interno'})`
    : payload.initialMode === 'agency_submission'
      ? `Enviou peça da ${state.settings.agencyShortName} para aprovação`
      : payload.initialMode === 'standalone_approval'
        ? 'Enviou peça avulsa direto para aprovação'
        : `Solicitou nova peça à ${state.settings.designTeamName}`;

  const versions =
    (payload.initialMode === 'request_design' || isClientPortal) &&
    !cleanPreviewImage &&
    !cleanFileUrl
      ? []
      : [
          {
            version: 1,
            fileUrl: cleanFileUrl,
            previewImage: cleanPreviewImage,
            notes:
              payload.initialMode === 'request_design' || isClientPortal
                ? 'Material de referência anexado na abertura do pedido.'
                : 'Versão v1 enviada para aprovação sequencial.',
            submittedBy: requesterFullName,
            submittedAt: nowIso,
          },
        ];

  const historyDetailBase =
    effectiveUrgent && cleanUrgencyReason
      ? `[URGENTE: ${cleanUrgencyReason}] ${cleanBriefing.slice(0, 110)}`
      : cleanBriefing.slice(0, 140);

  const history: HistoryEntry[] = [
    {
      id: `h-${num}-1`,
      timestamp: nowIso,
      actorId: isClientPortal ? 'cliente_interno' : requester!.id,
      actorName: requesterName,
      actorRole: isClientPortal
        ? cleanDepartment || 'Cliente Interno'
        : requester!.roleLabel,
      action: actionText,
      detail: historyDetailBase,
      statusTo: initialStatus,
    },
  ];

  if (assignment) {
    history.push({
      id: `h-${num}-2`,
      timestamp: nowIso,
      actorId: 'sistema_triagem',
      actorName: 'Triagem Automática',
      actorRole: 'Balanceamento de Fila',
      action: `Protocolo atribuído para ${assignment.designer.shortName}`,
      detail: assignment.reason,
    });
  }

  const cleanProtocolOverride = options?.protocolOverride?.trim().slice(0, 64);
  const protocol =
    cleanProtocolOverride &&
    !state.pieces.some((p) => p.protocol === cleanProtocolOverride)
      ? cleanProtocolOverride
      : generateProtocol(effectiveOrigin, num);

  const newPiece: Piece = {
    id: `piece-${num}`,
    number: num,
    protocol,
    title: cleanTitle,
    format: cleanFormat,
    channel: cleanChannel,
    dimensions: cleanDimensions,
    origin: effectiveOrigin,
    requesterId: isClientPortal ? 'cliente_interno' : requester!.id,
    requesterName,
    requesterEmail: normalizedRequesterEmail,
    clientDepartment: cleanDepartment,
    assignedDesignId: assignment?.designer.id,
    assignedDesignName: assignment?.designer.shortName,
    assignmentReason: assignment?.reason,
    isUrgent: effectiveUrgent,
    urgencyReason: effectiveUrgent ? cleanUrgencyReason : undefined,
    status: initialStatus,
    currentVersion: 1,
    dueDate: cleanDueDate,
    createdAt: nowIso,
    updatedAt: nowIso,
    briefing: cleanBriefing,
    copyText: cleanCopyText,
    approvalChain,
    currentApproverIndex: 0,
    requiresAgencyApproval: effectiveRequiresAgency,
    agencyStatus: effectiveRequiresAgency ? 'pending' : undefined,
    versions,
    history,
    designSyncedAt: nowIso,
    externalRequestId: cleanExternalRequestId,
  };

  state.pieces.unshift(newPiece);
  saveStore(state);
  return newPiece;
}

export function assignPieceDesigner(
  pieceId: string,
  actorId: string,
  designerId: string
): Piece {
  const state = ensureStore();
  const actor = requireAdmin(actorId, state.settings.members);
  const piece = state.pieces.find((p) => p.id === pieceId);
  if (!piece) {
    throw new HttpError(404, 'Peça não encontrada.');
  }
  const designer = state.settings.members.find(
    (m) => m.id === designerId && m.role === 'design'
  );
  if (!designer) {
    throw new HttpError(400, 'Designer selecionado inválido.');
  }

  const nowIso = new Date().toISOString();
  piece.assignedDesignId = designer.id;
  piece.assignedDesignName = designer.shortName;
  piece.assignmentReason = `Reatribuído manualmente por ${actor.shortName} (ADM).`;
  piece.updatedAt = nowIso;
  piece.designSyncedAt = nowIso;
  piece.history.push({
    id: `h-${piece.number}-${piece.history.length + 1}`,
    timestamp: nowIso,
    actorId: actor.id,
    actorName: actor.shortName,
    actorRole: 'ADM',
    action: `Reatribuiu protocolo para ${designer.shortName}`,
    detail: piece.assignmentReason,
  });

  saveStore(state);
  return piece;
}

export function approvePieceStep(
  pieceId: string,
  actorId: string,
  note?: string
): Piece {
  const state = ensureStore();
  const piece = state.pieces.find((p) => p.id === pieceId);
  if (!piece) {
    throw new HttpError(404, 'Peça não encontrada.');
  }
  const actor = requireActor(actorId, state.settings.members);
  const nowIso = new Date().toISOString();

  if (piece.status === 'aguardando_agencia') {
    if (actor.role === 'agencia' && state.settings.agencyAccessEnabled === false) {
      throw new HttpError(403, 'O acesso da agência parceira está desativado pelo ADM.');
    }
    if (actor.role !== 'agencia' && !actor.isAdmin) {
      throw new HttpError(
        403,
        `Somente o perfil da ${state.settings.agencyShortName} ou ADM pode aprovar esta etapa externa.`
      );
    }

    const prevStatus = piece.status;
    piece.agencyStatus = 'approved';
    piece.status = 'concluido';
    piece.updatedAt = nowIso;
    piece.designSyncedAt = nowIso;
    piece.history.push({
      id: `h-${piece.number}-${piece.history.length + 1}`,
      timestamp: nowIso,
      actorId: actor.id,
      actorName: actor.shortName,
      actorRole: actor.roleLabel,
      action: `${state.settings.agencyShortName} aprovou a peça · entrega concluída`,
      detail: note?.trim() || 'Validação concluída e sincronizada com o fluxo.',
      statusFrom: prevStatus,
      statusTo: 'concluido',
    });
    saveStore(state);
    return piece;
  }

  if (actor.role !== 'aprovador' && !actor.isAdmin) {
    throw new HttpError(
      403,
      'Apenas integrantes da Comunicação Interna ou ADM podem aprovar esta etapa.'
    );
  }

  const stepIndex = piece.approvalChain.findIndex((s) => s.status === 'pending');
  if (stepIndex === -1) {
    throw new HttpError(400, 'Todas as etapas internas já foram aprovadas.');
  }

  const currentStep = piece.approvalChain[stepIndex];
  const firstApproverId = state.settings.members.find((m) => m.role === 'aprovador')?.id;
  if (
    currentStep.memberId !== actor.id &&
    !actor.isAdmin &&
    actor.id !== firstApproverId
  ) {
    throw new HttpError(
      403,
      `A etapa atual aguarda aprovação de ${currentStep.memberName}.`
    );
  }

  currentStep.status = 'approved';
  currentStep.decidedAt = nowIso;
  if (note?.trim()) {
    currentStep.note = note.trim();
  }

  const nextStepIndex = piece.approvalChain.findIndex((s) => s.status === 'pending');
  const prevStatus = piece.status;
  let actionLabel = `Aprovou a ${currentStep.order}ª etapa`;

  if (nextStepIndex !== -1) {
    piece.currentApproverIndex = nextStepIndex;
    actionLabel = `Aprovou a ${currentStep.order}ª etapa · liberou para ${piece.approvalChain[nextStepIndex].memberName}`;
  } else {
    if (piece.requiresAgencyApproval) {
      piece.status = 'aguardando_agencia';
      piece.agencyStatus = 'pending';
      actionLabel = `Aprovação final concluída · enviado para ${state.settings.agencyName}`;
    } else {
      piece.status = 'aprovado';
      actionLabel = 'Aprovação final concluída · pronto para entrega';
    }
  }

  piece.updatedAt = nowIso;
  piece.designSyncedAt = nowIso;
  piece.history.push({
    id: `h-${piece.number}-${piece.history.length + 1}`,
    timestamp: nowIso,
    actorId: actor.id,
    actorName: actor.shortName,
    actorRole: currentStep.isFinal ? 'Aprovador Final' : `${currentStep.order}º Aprovador`,
    action: actionLabel,
    detail: note?.trim() || undefined,
    statusFrom: prevStatus !== piece.status ? prevStatus : undefined,
    statusTo: prevStatus !== piece.status ? piece.status : undefined,
  });

  saveStore(state);
  return piece;
}

export function requestPieceAdjustments(
  pieceId: string,
  actorId: string,
  note: string
): Piece {
  const state = ensureStore();
  const piece = state.pieces.find((p) => p.id === pieceId);
  if (!piece) {
    throw new HttpError(404, 'Peça não encontrada.');
  }
  const cleanNote = note.trim();
  if (!cleanNote) {
    throw new HttpError(400, 'Descreva o ajuste necessário para enviar à design.');
  }

  const actor = requireActor(actorId, state.settings.members);
  const nowIso = new Date().toISOString();
  const prevStatus = piece.status;

  if (prevStatus === 'aguardando_agencia') {
    if (actor.role === 'agencia' && state.settings.agencyAccessEnabled === false) {
      throw new HttpError(403, 'O acesso da agência parceira está desativado pelo ADM.');
    }
    if (actor.role !== 'agencia' && !actor.isAdmin) {
      throw new HttpError(
        403,
        `Somente o perfil da ${state.settings.agencyShortName} ou ADM pode solicitar ajustes nesta etapa.`
      );
    }
    piece.agencyStatus = 'rejected';
  } else {
    if (actor.role !== 'aprovador' && !actor.isAdmin) {
      throw new HttpError(
        403,
        'Somente integrantes da Comunicação Interna ou ADM podem solicitar ajustes.'
      );
    }
    const activeIdx = piece.approvalChain.findIndex((s) => s.status === 'pending');
    if (activeIdx !== -1) {
      piece.approvalChain[activeIdx].status = 'rejected';
      piece.approvalChain[activeIdx].decidedAt = nowIso;
      piece.approvalChain[activeIdx].note = cleanNote;
    }
  }

  piece.status = 'ajustes_pedidos';
  piece.updatedAt = nowIso;
  piece.designSyncedAt = nowIso;

  const destinationLabel =
    piece.origin === 'agencia'
      ? `Solicitou ajustes · devolvido para ${state.settings.agencyName}`
      : `Solicitou ajustes · voltou direto para ${state.settings.designTeamName}`;

  piece.history.push({
    id: `h-${piece.number}-${piece.history.length + 1}`,
    timestamp: nowIso,
    actorId: actor.id,
    actorName: actor.shortName,
    actorRole: actor.roleLabel,
    action: destinationLabel,
    detail: cleanNote,
    statusFrom: prevStatus,
    statusTo: 'ajustes_pedidos',
  });

  saveStore(state);
  return piece;
}

export function designDeliverOrStart(
  pieceId: string,
  actorId: string,
  mode: 'start_production' | 'deliver_version' | 'complete',
  notes?: string,
  fileUrl?: string,
  previewImage?: string
): Piece {
  const state = ensureStore();
  const piece = state.pieces.find((p) => p.id === pieceId);
  if (!piece) {
    throw new HttpError(404, 'Peça não encontrada.');
  }

  const actor = requireActor(actorId, state.settings.members);
  if (actor.role !== 'design' && !actor.isAdmin) {
    throw new HttpError(
      403,
      `Alterações na fila de produção são permitidas apenas para a equipe de ${state.settings.designTeamName} ou ADM.`
    );
  }

  const nowIso = new Date().toISOString();
  const prevStatus = piece.status;

  if (mode === 'start_production') {
    piece.status = 'em_producao';
    if (!piece.assignedDesignId && actor.role === 'design') {
      piece.assignedDesignId = actor.id;
      piece.assignedDesignName = actor.shortName;
    }
    piece.updatedAt = nowIso;
    piece.designSyncedAt = nowIso;
    piece.history.push({
      id: `h-${piece.number}-${piece.history.length + 1}`,
      timestamp: nowIso,
      actorId: actor.id,
      actorName: actor.shortName,
      actorRole: actor.roleLabel,
      action: `Iniciou produção na fila de ${state.settings.designTeamName}`,
      detail: notes?.trim() || undefined,
      statusFrom: prevStatus,
      statusTo: 'em_producao',
    });
  } else if (mode === 'deliver_version') {
    let cleanFileUrl: string | undefined;
    if (typeof fileUrl === 'string' && fileUrl.trim()) {
      const safeUrl = sanitizeExternalUrl(fileUrl);
      if (!safeUrl) {
        throw new HttpError(400, 'Link de entrega inválido. Utilize uma URL iniciando com https:// ou http://.');
      }
      cleanFileUrl = safeUrl;
    }
    const cleanPreview = validateImageOrAssetUrl(previewImage, 3_500_000, 'prévia da arte');

    const nextVersion = piece.versions.length === 0 ? 1 : piece.currentVersion + 1;
    piece.currentVersion = nextVersion;
    piece.versions.push({
      version: nextVersion,
      fileUrl: cleanFileUrl,
      previewImage: cleanPreview || piece.versions[piece.versions.length - 1]?.previewImage,
      notes: notes?.trim() || `Versão v${nextVersion} enviada para validação.`,
      submittedBy: actor.name,
      submittedAt: nowIso,
    });

    piece.approvalChain = piece.approvalChain.map((step) => ({
      ...step,
      status: 'pending',
      decidedAt: undefined,
      note: undefined,
    }));
    piece.currentApproverIndex = 0;
    piece.status = 'aguardando_aprovacao';
    piece.updatedAt = nowIso;
    piece.designSyncedAt = nowIso;

    piece.history.push({
      id: `h-${piece.number}-${piece.history.length + 1}`,
      timestamp: nowIso,
      actorId: actor.id,
      actorName: actor.shortName,
      actorRole: actor.roleLabel,
      action: `Enviou versão v${nextVersion} para aprovação sequencial`,
      detail: notes?.trim() || undefined,
      statusFrom: prevStatus,
      statusTo: 'aguardando_aprovacao',
    });
  } else if (mode === 'complete') {
    piece.status = 'concluido';
    piece.updatedAt = nowIso;
    piece.designSyncedAt = nowIso;
    piece.history.push({
      id: `h-${piece.number}-${piece.history.length + 1}`,
      timestamp: nowIso,
      actorId: actor.id,
      actorName: actor.shortName,
      actorRole: actor.roleLabel,
      action: 'Marcou entrega como concluída',
      detail: notes?.trim() || undefined,
      statusFrom: prevStatus,
      statusTo: 'concluido',
    });
  }

  saveStore(state);
  return piece;
}

export function updatePieceStatus(
  pieceId: string,
  actorId: string,
  statusTo: PieceStatus,
  detail?: string
): Piece {
  const state = ensureStore();
  const piece = state.pieces.find((p) => p.id === pieceId);
  if (!piece) {
    throw new HttpError(404, 'Peça não encontrada.');
  }

  const actor = requireAdmin(actorId, state.settings.members);
  if (!VALID_STATUSES.has(statusTo)) {
    throw new HttpError(400, 'Status informado é inválido.');
  }
  const nowIso = new Date().toISOString();
  const prevStatus = piece.status;

  if (statusTo === 'aguardando_agencia') {
    piece.requiresAgencyApproval = true;
    piece.agencyStatus = 'pending';
  }

  piece.status = statusTo;
  piece.updatedAt = nowIso;
  piece.designSyncedAt = nowIso;

  const entry: HistoryEntry = {
    id: `h-${piece.number}-${piece.history.length + 1}`,
    timestamp: nowIso,
    actorId: actor.id,
    actorName: actor.shortName,
    actorRole: 'ADM',
    action: `Alterou status para ${statusTo}`,
    detail: detail?.trim() || undefined,
    statusFrom: prevStatus,
    statusTo,
  };
  piece.history.push(entry);

  saveStore(state);
  return piece;
}

export function addPieceComment(
  pieceId: string,
  actorId: string,
  message: string
): Piece {
  const state = ensureStore();
  const piece = state.pieces.find((p) => p.id === pieceId);
  if (!piece) {
    throw new HttpError(404, 'Peça não encontrada.');
  }
  const cleanMsg = message.trim();
  if (!cleanMsg) {
    throw new HttpError(400, 'Comentário não pode estar vazio.');
  }

  const actor = requireActor(actorId, state.settings.members);
  if (actor.role === 'agencia' && state.settings.agencyAccessEnabled === false) {
    throw new HttpError(403, 'O acesso da agência parceira está desativado pelo ADM.');
  }

  const nowIso = new Date().toISOString();
  piece.updatedAt = nowIso;
  piece.history.push({
    id: `h-${piece.number}-${piece.history.length + 1}`,
    timestamp: nowIso,
    actorId: actor.id,
    actorName: actor.shortName,
    actorRole: actor.roleLabel,
    action: 'Comentário registrado no histórico',
    detail: cleanMsg,
  });

  saveStore(state);
  return piece;
}

export function updatePieceDetails(
  pieceId: string,
  actorId: string,
  patch: UpdatePieceDetailsPayload
): Piece {
  const state = ensureStore();
  const actor = requireAdmin(actorId, state.settings.members);
  const piece = state.pieces.find((p) => p.id === pieceId);
  if (!piece) {
    throw new HttpError(404, 'Peça não encontrada.');
  }

  const changedFields: string[] = [];

  if (patch.title !== undefined) {
    const clean = requireBoundedText(patch.title, 160, 'Título da peça');
    if (clean !== piece.title) {
      piece.title = clean;
      changedFields.push('título');
    }
  }
  if (patch.format !== undefined) {
    const clean = requireBoundedText(patch.format, 120, 'Formato da peça');
    if (clean !== piece.format) {
      piece.format = clean;
      changedFields.push('formato');
    }
  }
  if (patch.channel !== undefined) {
    const clean = requireBoundedText(patch.channel, 120, 'Canal');
    if (clean !== piece.channel) {
      piece.channel = clean;
      changedFields.push('canal');
    }
  }
  if (patch.dimensions !== undefined) {
    const clean = optionalBoundedText(patch.dimensions, 120, 'Dimensões');
    if (clean !== piece.dimensions) {
      piece.dimensions = clean;
      changedFields.push('dimensões');
    }
  }
  if (patch.dueDate !== undefined) {
    const clean = validateIsoDate(patch.dueDate, 'Prazo');
    if (clean !== piece.dueDate) {
      piece.dueDate = clean;
      changedFields.push('prazo');
    }
  }
  if (patch.briefing !== undefined) {
    const clean = requireBoundedText(patch.briefing, 6000, 'Briefing');
    if (clean !== piece.briefing) {
      piece.briefing = clean;
      changedFields.push('briefing');
    }
  }
  if (patch.copyText !== undefined) {
    const clean = optionalBoundedText(patch.copyText, 4000, 'Texto / Copy');
    if (clean !== piece.copyText) {
      piece.copyText = clean;
      changedFields.push('texto/copy');
    }
  }
  if (patch.isUrgent !== undefined) {
    const nextUrgent = Boolean(patch.isUrgent);
    if (nextUrgent !== Boolean(piece.isUrgent)) {
      piece.isUrgent = nextUrgent;
      changedFields.push('prioridade');
    }
  }
  if (patch.urgencyReason !== undefined) {
    const clean = optionalBoundedText(patch.urgencyReason, 400, 'Motivo da urgência');
    if (clean !== piece.urgencyReason) {
      piece.urgencyReason = clean;
      if (!changedFields.includes('prioridade')) changedFields.push('motivo da urgência');
    }
  }
  if (!piece.isUrgent) {
    piece.urgencyReason = undefined;
  }

  if (changedFields.length === 0) {
    return piece;
  }

  const nowIso = new Date().toISOString();
  piece.updatedAt = nowIso;
  piece.designSyncedAt = nowIso;
  piece.history.push({
    id: `h-${piece.number}-${piece.history.length + 1}`,
    timestamp: nowIso,
    actorId: actor.id,
    actorName: actor.shortName,
    actorRole: 'ADM',
    action: 'Editou detalhes da solicitação',
    detail: `Campos atualizados: ${changedFields.join(', ')}.`,
  });

  saveStore(state);
  return piece;
}

export function deletePiece(
  pieceId: string,
  actorId?: string
): { deletedId: string; pieces: Piece[] } {
  const state = ensureStore();
  requireAdmin(actorId, state.settings.members);
  const idx = state.pieces.findIndex((p) => p.id === pieceId);
  if (idx === -1) {
    throw new HttpError(404, 'Peça não encontrada.');
  }
  const [removed] = state.pieces.splice(idx, 1);
  saveStore(state);
  return { deletedId: removed.id, pieces: state.pieces };
}

export function resetPieces(actorId?: string): { pieces: Piece[]; settings: WorkspaceSettings } {
  const state = ensureStore();
  requireAdmin(actorId, state.settings.members);
  state.pieces = [];
  state.nextNumber = 1;
  saveStore(state);
  return { pieces: state.pieces, settings: sanitizeSettingsForClient(state.settings) };
}

export function updateMemberAvatar(
  targetMemberId: string,
  actorId: string | undefined,
  avatarUrl?: string
): { member: TeamMember; settings: WorkspaceSettings } {
  const state = ensureStore();
  const actor = requireActor(actorId, state.settings.members);

  if (actor.id !== targetMemberId && !actor.isAdmin) {
    throw new HttpError(
      403,
      'Você só pode alterar a sua própria foto de perfil (ADM pode alterar a de outros membros).'
    );
  }

  const memberIdx = state.settings.members.findIndex((m) => m.id === targetMemberId);
  if (memberIdx === -1) {
    throw new HttpError(404, 'Usuário não encontrado.');
  }

  const cleanUrl = validateImageOrAssetUrl(avatarUrl, 2_500_000, 'foto de perfil');

  const updatedMember: TeamMember = {
    ...state.settings.members[memberIdx],
    avatarUrl: cleanUrl || undefined,
  };
  state.settings.members[memberIdx] = updatedMember;
  state.settings.settingsUpdatedAt = new Date().toISOString();
  state.settings.configRevision = Number(state.settings.configRevision || 0) + 1;
  saveStore(state);
  return {
    member: sanitizeMemberForClient(updatedMember),
    settings: sanitizeSettingsForClient(state.settings),
  };
}

export function getPieceById(pieceId: string): Piece | undefined {
  const state = ensureStore();
  return state.pieces.find((p) => p.id === pieceId);
}

export function assertCanSendGmail(actorId: string | undefined): TeamMember {
  const state = ensureStore();
  const actor = requireActor(actorId, state.settings.members);
  if (actor.role === 'agencia' && !actor.isAdmin) {
    throw new HttpError(
      403,
      'O perfil da Agência Parceira não tem permissão para disparar e-mails institucionais.'
    );
  }
  return actor;
}

export function recordPieceEmailLog(
  pieceId: string,
  actorId: string,
  log: Omit<EmailDispatchLog, 'id' | 'sentAt'>
): Piece {
  const state = ensureStore();
  const actor = assertCanSendGmail(actorId);
  const piece = state.pieces.find((p) => p.id === pieceId);
  if (!piece) {
    throw new HttpError(404, 'Peça não encontrada.');
  }

  const nowIso = new Date().toISOString();
  const entry: EmailDispatchLog = {
    ...log,
    id: `mail-${piece.number}-${(piece.emailLogs?.length || 0) + 1}`,
    sentAt: nowIso,
  };

  piece.emailLogs = [...(piece.emailLogs || []), entry];
  piece.updatedAt = nowIso;
  piece.history.push({
    id: `h-${piece.number}-${piece.history.length + 1}`,
    timestamp: nowIso,
    actorId: actor.id,
    actorName: actor.shortName,
    actorRole: actor.roleLabel,
    action:
      log.type === 'confirmation'
        ? `Enviou confirmação de recebimento via Gmail para ${log.recipientEmail}`
        : `Enviou peça concluída via Gmail para ${log.recipientEmail}`,
    detail: `Assunto: ${log.subject}${log.sentByEmail ? ` · Remetente: ${log.sentByEmail}` : ''}`,
  });

  saveStore(state);
  return piece;
}

export interface MemberCredentialBackup {
  passwordHash?: string;
  mustChangePassword?: boolean;
  recoveryCodeHash?: string;
  recoveryCodeExpiresAt?: string;
}

export interface CloudWorkspaceSnapshot {
  nextNumber: number;
  settings: WorkspaceSettings;
  pieces: Piece[];
  credentials: Record<string, MemberCredentialBackup>;
}

const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'dryandantas7@gmail.com',
  'mauriciopdas@gmail.com',
]);

export function exportCloudSnapshot(actorId: string): CloudWorkspaceSnapshot {
  const state = ensureStore();
  requireAdmin(actorId, state.settings.members);

  const credentials: Record<string, MemberCredentialBackup> = {};
  for (const m of state.settings.members) {
    if (
      m.passwordHash ||
      m.mustChangePassword ||
      m.recoveryCodeHash ||
      m.recoveryCodeExpiresAt
    ) {
      credentials[m.id] = {
        passwordHash: m.passwordHash,
        mustChangePassword: Boolean(m.mustChangePassword),
        recoveryCodeHash: m.recoveryCodeHash,
        recoveryCodeExpiresAt: m.recoveryCodeExpiresAt,
      };
    }
  }

  return {
    nextNumber: state.nextNumber,
    settings: sanitizeSettingsForClient(state.settings),
    pieces: state.pieces,
    credentials,
  };
}

export function restoreFromCloudSnapshot(params: {
  verifiedEmail: string;
  snapshot?: Partial<CloudWorkspaceSnapshot>;
  issueSession?: boolean;
  force?: boolean;
}): {
  restored: boolean;
  token?: string;
  member?: TeamMember;
  settings: WorkspaceSettings;
  pieces: Piece[];
  nextNumber: number;
} {
  const state = ensureStore();
  const cleanEmail = params.verifiedEmail.trim().toLowerCase();
  const isBootstrappedAdmEmail = BOOTSTRAPPED_ADMIN_EMAILS.has(cleanEmail);

  const currentMatch = state.settings.members.find(
    (m) => m.googleEmail?.trim().toLowerCase() === cleanEmail
  );
  const cloudMembers = params.snapshot?.settings?.members || [];
  const cloudMatch = cloudMembers.find(
    (m) => m.googleEmail?.trim().toLowerCase() === cleanEmail
  );

  if (!isBootstrappedAdmEmail && !currentMatch && !cloudMatch) {
    throw new HttpError(
      403,
      'Esta conta Google não está vinculada a nenhum usuário autorizado deste painel.'
    );
  }

  const isCallerAdmin =
    isBootstrappedAdmEmail ||
    Boolean(currentMatch?.isAdmin) ||
    Boolean(cloudMatch?.isAdmin);

  let restored = false;
  const cloudSettings = params.snapshot?.settings;
  const cloudCreds = params.snapshot?.credentials || {};
  const cloudPieces = Array.isArray(params.snapshot?.pieces)
    ? params.snapshot!.pieces!
    : [];
  const cloudNextNumber = Number(params.snapshot?.nextNumber || 1);

  if (cloudSettings && Array.isArray(cloudSettings.members) && cloudSettings.members.length > 0) {
    const serverRev = Number(state.settings.configRevision || 0);
    const cloudRev = Number(cloudSettings.configRevision || 0);
    const serverHasPwd = state.settings.members.some((m) => Boolean(m.passwordHash));
    const cloudHasPwd = Object.values(cloudCreds).some((c) => Boolean(c?.passwordHash));

    const shouldApplySettings =
      Boolean(params.force) ||
      (!serverHasPwd && cloudHasPwd) ||
      cloudRev > serverRev ||
      (cloudRev === serverRev &&
        Boolean(cloudSettings.settingsUpdatedAt) &&
        (!state.settings.settingsUpdatedAt ||
          cloudSettings.settingsUpdatedAt! > state.settings.settingsUpdatedAt));

    if (shouldApplySettings && isCallerAdmin) {
      const existingById = new Map(state.settings.members.map((m) => [m.id, m]));
      const trySanitizeImage = (val: unknown, maxLen: number, label: string) => {
        try {
          return validateImageOrAssetUrl(val, maxLen, label);
        } catch {
          return undefined;
        }
      };

      const mergedMembers: TeamMember[] = cloudSettings.members.map((cm) => {
        const prev = existingById.get(cm.id);
        const cred = cloudCreds[cm.id];
        return {
          ...cm,
          avatarUrl: trySanitizeImage(cm.avatarUrl, 2_000_000, 'foto de perfil'),
          googleEmail: cm.googleEmail?.trim().toLowerCase() || undefined,
          passwordHash: cred?.passwordHash ?? prev?.passwordHash,
          mustChangePassword: cred?.mustChangePassword ?? prev?.mustChangePassword,
          recoveryCodeHash: cred?.recoveryCodeHash ?? prev?.recoveryCodeHash,
          recoveryCodeExpiresAt:
            cred?.recoveryCodeExpiresAt ?? prev?.recoveryCodeExpiresAt,
        };
      });

      const normalizedAuth = normalizeMembersAuth(
        normalizeMembersAdmin(mergedMembers).members
      );

      state.settings = {
        ...structuredClone(DEFAULT_WORKSPACE_SETTINGS),
        ...cloudSettings,
        websiteUrl: cloudSettings.websiteUrl
          ? sanitizeExternalUrl(cloudSettings.websiteUrl) ?? undefined
          : undefined,
        logoDataUrl: trySanitizeImage(cloudSettings.logoDataUrl, 1_500_000, 'logotipo'),
        formBannerImageUrl: trySanitizeImage(
          cloudSettings.formBannerImageUrl,
          3_000_000,
          'banner do formulário'
        ),
        heroBanners: Array.isArray(cloudSettings.heroBanners)
          ? cloudSettings.heroBanners
              .map((b, idx) => ({
                id: b.id || `banner-${idx}`,
                title: b.title?.trim() || undefined,
                imageDataUrl: trySanitizeImage(b.imageDataUrl, 3_500_000, 'banner') || '',
              }))
              .filter((b) => Boolean(b.imageDataUrl))
          : state.settings.heroBanners,
        members: normalizedAuth.members,
        statusLabels: {
          ...DEFAULT_WORKSPACE_SETTINGS.statusLabels,
          ...(cloudSettings.statusLabels || {}),
        },
        gmailAutomation:
          cloudSettings.gmailAutomation ??
          state.settings.gmailAutomation ??
          structuredClone(DEFAULT_GMAIL_AUTOMATION),
        appearance: sanitizeAppearance(
          cloudSettings.appearance,
          state.settings.appearance ?? DEFAULT_APPEARANCE_SETTINGS
        ),
        corporateEmailDomains: normalizeDomainList(
          cloudSettings.corporateEmailDomains
        ),
      };
      restored = true;
    } else if (!serverHasPwd && cloudHasPwd) {
      state.settings.members = state.settings.members.map((m) => {
        const cred = cloudCreds[m.id];
        if (!cred?.passwordHash) return m;
        restored = true;
        return {
          ...m,
          passwordHash: cred.passwordHash,
          mustChangePassword: cred.mustChangePassword,
          recoveryCodeHash: cred.recoveryCodeHash,
          recoveryCodeExpiresAt: cred.recoveryCodeExpiresAt,
        };
      });
    }
  }

  if (cloudPieces.length > 0) {
    const pieceMap = new Map<string, Piece>();
    for (const p of state.pieces) {
      pieceMap.set(p.id, p);
    }
    for (const cp of cloudPieces) {
      if (
        !cp ||
        typeof cp !== 'object' ||
        typeof cp.id !== 'string' ||
        !cp.id.trim() ||
        typeof cp.number !== 'number' ||
        cp.number <= 0 ||
        typeof cp.protocol !== 'string' ||
        typeof cp.title !== 'string' ||
        !VALID_STATUSES.has(cp.status) ||
        (cp.origin !== 'marketing' && cp.origin !== 'agencia') ||
        !Array.isArray(cp.versions) ||
        !Array.isArray(cp.approvalChain) ||
        !Array.isArray(cp.history)
      ) {
        continue;
      }
      const sanitizedPiece: Piece = {
        ...cp,
        versions: cp.versions.map((v) => ({
          ...v,
          fileUrl: v.fileUrl ? sanitizeExternalUrl(v.fileUrl) ?? undefined : undefined,
          previewImage: (() => {
            try {
              return validateImageOrAssetUrl(v.previewImage, 3_500_000, 'prévia');
            } catch {
              return undefined;
            }
          })(),
        })),
      };
      const existing = pieceMap.get(sanitizedPiece.id);
      if (!existing) {
        pieceMap.set(sanitizedPiece.id, sanitizedPiece);
        restored = true;
      } else if ((sanitizedPiece.updatedAt || '') > (existing.updatedAt || '')) {
        pieceMap.set(sanitizedPiece.id, sanitizedPiece);
        restored = true;
      }
    }
    state.pieces = Array.from(pieceMap.values()).sort((a, b) => b.number - a.number);
  }

  const maxPieceNum = state.pieces.reduce((max, p) => Math.max(max, p.number || 0), 0);
  const desiredNext = Math.max(state.nextNumber || 1, cloudNextNumber, maxPieceNum + 1);
  if (desiredNext !== state.nextNumber) {
    state.nextNumber = desiredNext;
    restored = true;
  }

  if (restored) {
    saveStore(state);
  }

  let token: string | undefined;
  let sessionMember: TeamMember | undefined;

  if (params.issueSession) {
    const matched =
      state.settings.members.find(
        (m) => m.googleEmail?.trim().toLowerCase() === cleanEmail
      ) ??
      (isBootstrappedAdmEmail
        ? state.settings.members.find((m) => Boolean(m.isAdmin)) ??
          state.settings.members[0]
        : undefined);

    if (!matched) {
      throw new HttpError(403, 'Usuário correspondente não encontrado no painel.');
    }
    if (matched.loginEnabled === false) {
      throw new HttpError(403, 'Seu acesso ao aplicativo está desativado pelo administrador.');
    }
    if (matched.role === 'agencia' && state.settings.agencyAccessEnabled === false) {
      throw new HttpError(
        403,
        `O acesso ao painel da ${state.settings.agencyShortName} está pausado pelo administrador.`
      );
    }

    token = signSessionToken(matched.id);
    sessionMember = sanitizeMemberForClient(matched);
  }

  return {
    restored,
    token,
    member: sessionMember,
    settings: sanitizeSettingsForClient(state.settings),
    pieces: sessionMember ? listPiecesForMember(sessionMember.id) : state.pieces,
    nextNumber: state.nextNumber,
  };
}

export function ingestPublicRequestsFromCloud(
  actorId: string,
  requests: PublicRequestRecord[]
): {
  importedCount: number;
  importedMap: Record<string, string>;
} {
  const state = ensureStore();
  requireActor(actorId, state.settings.members);

  const importedMap: Record<string, string> = {};
  let importedCount = 0;

  for (const req of (Array.isArray(requests) ? requests : []).slice(0, 50)) {
    if (!req || typeof req !== 'object' || typeof req.id !== 'string' || !req.id.trim()) {
      continue;
    }
    const cleanReqId = req.id.trim();
    const existing = state.pieces.find(
      (p) =>
        p.externalRequestId === cleanReqId ||
        (req.protocol && p.protocol === req.protocol.trim())
    );
    if (existing) {
      importedMap[cleanReqId] = existing.id;
      continue;
    }

    try {
      const created = createPiece(
        {
          title: req.title,
          format: req.format,
          channel: req.channel,
          dimensions: req.dimensions,
          origin: 'marketing',
          requesterId: 'cliente_interno',
          requesterCustomName: req.requesterCustomName,
          requesterEmail: req.requesterEmail,
          clientDepartment: req.clientDepartment,
          isUrgent: Boolean(req.isUrgent),
          urgencyReason: req.urgencyReason,
          dueDate: req.dueDate,
          briefing: req.briefing,
          copyText: req.copyText,
          approverIds: state.settings.defaultExternalApproverIds,
          requiresAgencyApproval: false,
          initialMode: 'client_portal',
          fileUrl: req.fileUrl,
          previewImage: req.previewImage,
          externalRequestId: cleanReqId,
        },
        undefined,
        { protocolOverride: req.protocol }
      );
      importedMap[cleanReqId] = created.id;
      importedCount += 1;
    } catch (err) {
      console.error('[IngestPublicRequest Error]', cleanReqId, err);
    }
  }

  return { importedCount, importedMap };
}



