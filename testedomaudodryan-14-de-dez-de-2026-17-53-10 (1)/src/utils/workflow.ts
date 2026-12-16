import { Piece, TeamMember, WorkspaceSettings } from '../types';

export type AppSection =
  | 'painel'
  | 'agencia'
  | 'design'
  | 'controle'
  | 'email'
  | 'configuracoes';

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addBusinessDays(days: number, fromDate: Date = new Date()): string {
  const result = new Date(fromDate);
  result.setHours(12, 0, 0, 0);
  let remaining = Math.max(0, Math.round(days));
  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) {
      remaining--;
    }
  }
  const y = result.getFullYear();
  const m = String(result.getMonth() + 1).padStart(2, '0');
  const d = String(result.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function formatFullPtBrDate(date: Date): string {
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(date);
  return formatted.replace(/(^|\s)\S/g, (char) => char.toUpperCase());
}

export function formatTimeShort(isoString: string): string {
  const d = new Date(isoString);
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatDateTimeBr(isoString: string): string {
  const d = new Date(isoString);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function getDeadlineInfo(
  piece: Piece,
  warningDaysThreshold = 2
): {
  label: string;
  urgency: 'normal' | 'soon' | 'overdue';
} {
  if (piece.status === 'concluido' || piece.status === 'cancelado') {
    return { label: formatShortDate(piece.dueDate), urgency: 'normal' };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = piece.dueDate.split('-').map(Number);
  const target = new Date(y, (m || 1) - 1, d || 1);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { label: `Atrasado ${Math.abs(diffDays)}d`, urgency: 'overdue' };
  }
  if (diffDays === 0) {
    return { label: 'Vence hoje', urgency: 'soon' };
  }
  if (diffDays <= warningDaysThreshold) {
    return { label: `Vence em ${diffDays}d`, urgency: 'soon' };
  }
  return { label: formatShortDate(piece.dueDate), urgency: 'normal' };
}

export function isPieceOverdue(piece: Piece, warningDaysThreshold = 2): boolean {
  return getDeadlineInfo(piece, warningDaysThreshold).urgency === 'overdue';
}

export function isTurnOfMember(piece: Piece, member: TeamMember): boolean {
  if (piece.status === 'cancelado' || piece.status === 'concluido') return false;

  if (member.role === 'design') {
    const matchesAssignment =
      !piece.assignedDesignId || piece.assignedDesignId === member.id;
    return (
      matchesAssignment &&
      (piece.status === 'pedido_design' || piece.status === 'ajustes_pedidos') &&
      piece.origin === 'marketing'
    );
  }

  if (member.role === 'agencia') {
    return (
      piece.status === 'aguardando_agencia' ||
      (piece.status === 'ajustes_pedidos' && piece.origin === 'agencia')
    );
  }

  if (piece.status === 'aguardando_aprovacao') {
    const activeStep = piece.approvalChain.find((s) => s.status === 'pending');
    return activeStep?.memberId === member.id;
  }

  return false;
}

export function isMemberInvolved(piece: Piece, memberId: string): boolean {
  if (piece.requesterId === memberId) return true;
  if (piece.assignedDesignId === memberId) return true;
  return piece.approvalChain.some((s) => s.memberId === memberId);
}

export function isAdminMember(member?: TeamMember | null): boolean {
  return Boolean(member?.isAdmin);
}

export function canAccessSection(
  member: TeamMember,
  section: AppSection,
  settings: WorkspaceSettings
): boolean {
  if (member.role === 'agencia') {
    return section === 'agencia' && settings.agencyAccessEnabled !== false;
  }

  if (member.role === 'design') {
    if (member.isAdmin) {
      return true;
    }
    return section === 'design';
  }

  // Internal Communication ('aprovador')
  if (section === 'configuracoes') {
    return Boolean(member.isAdmin);
  }

  return true;
}

export function getDefaultSectionForMember(
  member: TeamMember,
  settings: WorkspaceSettings
): AppSection {
  if (member.role === 'agencia') return 'agencia';
  if (member.role === 'design' && !member.isAdmin) return 'design';
  if (canAccessSection(member, 'painel', settings)) return 'painel';
  return 'painel';
}

export function canManageSettings(member: TeamMember): boolean {
  return Boolean(member.isAdmin);
}

export function canCreateInternalRequests(member: TeamMember): boolean {
  return member.role === 'aprovador' || Boolean(member.isAdmin);
}

export function canAccessClientFormFromApp(member: TeamMember): boolean {
  return member.role === 'aprovador' || Boolean(member.isAdmin);
}

export function canModifyDesignQueue(member: TeamMember): boolean {
  return member.role === 'design' || Boolean(member.isAdmin);
}

export function canApproveInternalStep(
  piece: Piece,
  member: TeamMember,
  members: TeamMember[]
): boolean {
  if (piece.status !== 'aguardando_aprovacao') return false;
  if (member.role !== 'aprovador' && !member.isAdmin) return false;
  const activeStep = piece.approvalChain.find((s) => s.status === 'pending');
  if (!activeStep) return false;
  const firstApproverId = members.find((m) => m.role === 'aprovador')?.id;
  return (
    activeStep.memberId === member.id ||
    Boolean(member.isAdmin) ||
    member.id === firstApproverId
  );
}

export function canActAsAgency(
  piece: Piece,
  member: TeamMember,
  settings: WorkspaceSettings
): boolean {
  if (piece.status !== 'aguardando_agencia') return false;
  if (member.role === 'agencia') {
    return settings.agencyAccessEnabled !== false;
  }
  return Boolean(member.isAdmin);
}

export function canSubmitAgencyPiece(
  member: TeamMember,
  settings: WorkspaceSettings
): boolean {
  if (member.role === 'agencia') {
    return settings.agencyAccessEnabled !== false;
  }
  return member.role === 'aprovador' || Boolean(member.isAdmin);
}

export function canRequestAdjustments(
  piece: Piece,
  member: TeamMember,
  settings: WorkspaceSettings
): boolean {
  if (piece.status === 'aguardando_agencia') {
    return canActAsAgency(piece, member, settings);
  }
  if (piece.status === 'aguardando_aprovacao') {
    return canApproveInternalStep(piece, member, settings.members);
  }
  return false;
}

export function getRoleCapabilitySummary(member: TeamMember): string {
  if (member.isAdmin) {
    return 'ADM · Acesso total, configurações, permissões e alterações';
  }
  if (member.role === 'design') {
    return 'Design · Acesso restrito à fila de Design';
  }
  if (member.role === 'agencia') {
    return 'Agência · Acesso restrito ao Painel da Agência';
  }
  return 'Comunicação · Painéis operacionais e aprovações';
}

export function canManageGmailDispatches(member: TeamMember): boolean {
  return member.role === 'aprovador' || Boolean(member.isAdmin);
}

export function sanitizeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isPrivateDevOrigin(origin?: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin.trim());
    return /^ais-dev-/i.test(parsed.hostname);
  } catch {
    return /^https?:\/\/ais-dev-/i.test(origin.trim());
  }
}

export function getShareableOrigin(origin?: string): string {
  const raw = (
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '')
  ).trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (/^ais-dev-/i.test(parsed.hostname)) {
      parsed.hostname = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
    }
    return parsed.origin;
  } catch {
    return raw.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-');
  }
}

export interface JourneyStage {
  key: 'pedido' | 'producao' | 'aprovacao' | 'agencia' | 'entrega';
  emoji: string;
  label: string;
  state: 'done' | 'active' | 'pending' | 'revision';
}

export function getProtocolJourney(piece: Piece): {
  statusEmoji: string;
  statusHeadline: string;
  stages: JourneyStage[];
  progressPercent: number;
} {
  const stages: JourneyStage[] = [
    { key: 'pedido', emoji: '', label: 'Pedido', state: 'done' },
    { key: 'producao', emoji: '', label: 'Design', state: 'pending' },
    { key: 'aprovacao', emoji: '', label: 'Aprovação', state: 'pending' },
    ...(piece.requiresAgencyApproval
      ? [{ key: 'agencia' as const, emoji: '', label: 'Agência', state: 'pending' as const }]
      : []),
    { key: 'entrega', emoji: '', label: 'Entrega', state: 'pending' },
  ];

  const mark = (key: JourneyStage['key'], state: JourneyStage['state']) => {
    const item = stages.find((s) => s.key === key);
    if (item) item.state = state;
  };

  const statusEmoji = '';
  let statusHeadline = 'Na fila';
  let progressPercent = 15;

  switch (piece.status) {
    case 'pedido_design':
      statusHeadline = 'Na fila para criação';
      mark('pedido', 'done');
      mark('producao', 'active');
      progressPercent = 22;
      break;
    case 'em_producao':
      statusHeadline = 'Design criando agora';
      mark('pedido', 'done');
      mark('producao', 'active');
      progressPercent = 42;
      break;
    case 'ajustes_pedidos':
      statusHeadline = 'Ajustes em andamento';
      mark('pedido', 'done');
      mark('producao', 'revision');
      mark('aprovacao', 'pending');
      progressPercent = 48;
      break;
    case 'aguardando_aprovacao':
      statusHeadline = 'Em fila de aprovação';
      mark('pedido', 'done');
      mark('producao', 'done');
      mark('aprovacao', 'active');
      progressPercent = 68;
      break;
    case 'aprovado':
      statusHeadline = 'Aprovado! Pronto p/ finalizar';
      mark('pedido', 'done');
      mark('producao', 'done');
      mark('aprovacao', 'done');
      mark('entrega', 'active');
      progressPercent = 88;
      break;
    case 'aguardando_agencia':
      statusHeadline = 'Validação com a Agência';
      mark('pedido', 'done');
      mark('producao', 'done');
      mark('aprovacao', 'done');
      mark('agencia', 'active');
      progressPercent = 85;
      break;
    case 'concluido':
      statusHeadline = 'Peça entregue e concluída';
      stages.forEach((s) => {
        s.state = 'done';
      });
      progressPercent = 100;
      break;
    case 'cancelado':
      statusHeadline = 'Protocolo cancelado';
      progressPercent = 0;
      break;
  }

  return { statusEmoji, statusHeadline, stages, progressPercent };
}

