export type PieceStatus =
  | 'pedido_design'
  | 'em_producao'
  | 'aguardando_aprovacao'
  | 'ajustes_pedidos'
  | 'aprovado'
  | 'aguardando_agencia'
  | 'concluido'
  | 'cancelado';

export type OriginSector = 'marketing' | 'agencia';

export type UserRole = 'aprovador' | 'design' | 'agencia';

export interface TeamMember {
  id: string;
  name: string;
  shortName: string;
  role: UserRole;
  roleLabel: string;
  sector: string;
  avatarInitial: string;
  avatarUrl?: string;
  accentColor: string;
  isAdmin?: boolean;
  // Login & access control fields (hashes stay server-only)
  username?: string;
  googleEmail?: string;
  loginEnabled?: boolean;
  hasPassword?: boolean;
  mustChangePassword?: boolean;
  hasRecoveryCode?: boolean;
  passwordHash?: string;
  recoveryCodeHash?: string;
  recoveryCodeExpiresAt?: string;
}

export interface HeroBannerSlide {
  id: string;
  title?: string;
  imageDataUrl: string;
}

export interface ServiceSlaRule {
  id: string;
  name: string;
  slaDays: number;
  description: string;
  active: boolean;
}

export interface GmailAutomationSettings {
  enabled: boolean;
  sendOnCreate: boolean;
  sendOnComplete: boolean;
  senderName: string;
  signature: string;
}

export interface EmailDispatchLog {
  id: string;
  type: 'confirmation' | 'completion';
  recipientEmail: string;
  subject: string;
  sentByEmail: string;
  sentAt: string;
  gmailMessageId?: string;
}

export interface AppearanceSettings {
  presetId?: string;
  appBackgroundColor: string;
  sidebarBackgroundColor: string;
  sidebarTextColor: string;
  headerBackgroundColor: string;
  cardBackgroundColor: string;
  cardBorderColor: string;
  titleTextColor: string;
  bodyTextColor: string;
  mutedTextColor: string;
  displayFont: string;
  bodyFont: string;
}

export interface WorkspaceSettings {
  companyName: string;
  brandWordmark: string;
  panelTitle: string;
  websiteUrl?: string;
  internalSectorName: string;
  designTeamName: string;
  agencyName: string;
  agencyShortName: string;
  brandPrimaryColor: string;
  brandAccentColor: string;
  logoDataUrl?: string;
  heroBanners?: HeroBannerSlide[];
  heroBannerIntervalSec?: number;
  members: TeamMember[];
  // SLAs, statuses & intake form settings
  serviceSlas: ServiceSlaRule[];
  warningDaysThreshold: number;
  clientDepartments: string[];
  channels: string[];
  statusLabels: Partial<Record<PieceStatus, string>>;
  formTitle: string;
  formDescription: string;
  formBannerImageUrl?: string;
  formBannerTitle?: string;
  formBannerMessage?: string;
  defaultExternalApproverIds: string[];
  allowUrgentRequests: boolean;
  agencyAccessEnabled: boolean;
  corporateEmailDomains?: string[];
  gmailAutomation?: GmailAutomationSettings;
  appearance?: AppearanceSettings;
  settingsUpdatedAt?: string;
  configRevision?: number;
}

export interface AuthBootstrapStatus {
  bootstrapRequired: boolean;
  suggestedAdminName?: string;
  suggestedAdminUsername?: string;
  companyName: string;
  brandWordmark: string;
  panelTitle: string;
  internalSectorName: string;
  websiteUrl?: string;
  brandPrimaryColor: string;
  brandAccentColor: string;
  logoDataUrl?: string;
  heroBanners?: HeroBannerSlide[];
  heroBannerIntervalSec?: number;
  appearance?: AppearanceSettings;
}

export interface PublicFormConfig {
  companyName: string;
  brandWordmark: string;
  internalSectorName: string;
  designTeamName: string;
  websiteUrl?: string;
  brandPrimaryColor: string;
  brandAccentColor: string;
  logoDataUrl?: string;
  formTitle: string;
  formDescription: string;
  formBannerImageUrl?: string;
  formBannerTitle?: string;
  formBannerMessage?: string;
  serviceSlas: ServiceSlaRule[];
  clientDepartments: string[];
  channels: string[];
  allowUrgentRequests: boolean;
  corporateEmailDomains?: string[];
  defaultExternalApproverIds: string[];
  approvers: Array<Pick<TeamMember, 'id' | 'shortName' | 'role' | 'avatarInitial' | 'avatarUrl' | 'accentColor'>>;
  appearance?: AppearanceSettings;
}

export interface ApprovalStep {
  order: number;
  memberId: string;
  memberName: string;
  isFinal: boolean;
  status: 'pending' | 'approved' | 'rejected';
  decidedAt?: string;
  note?: string;
}

export interface PieceVersion {
  version: number;
  fileUrl?: string;
  previewImage?: string;
  notes: string;
  submittedBy: string;
  submittedAt: string;
}

export interface HistoryEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  detail?: string;
  statusFrom?: PieceStatus;
  statusTo?: PieceStatus;
}

export interface Piece {
  id: string;
  number: number;
  protocol: string;
  title: string;
  format: string;
  channel: string;
  dimensions?: string;
  origin: OriginSector;
  requesterId: string;
  requesterName: string;
  requesterEmail?: string;
  clientDepartment?: string;
  assignedDesignId?: string;
  assignedDesignName?: string;
  assignmentReason?: string;
  isUrgent?: boolean;
  urgencyReason?: string;
  status: PieceStatus;
  currentVersion: number;
  dueDate: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
  briefing: string;
  copyText?: string;
  approvalChain: ApprovalStep[];
  currentApproverIndex: number;
  requiresAgencyApproval: boolean;
  agencyStatus?: 'pending' | 'approved' | 'rejected';
  versions: PieceVersion[];
  history: HistoryEntry[];
  emailLogs?: EmailDispatchLog[];
  designSyncedAt: string;
  externalRequestId?: string;
}

export interface CreatePiecePayload {
  title: string;
  format: string;
  channel: string;
  dimensions?: string;
  origin: OriginSector;
  requesterId: string;
  requesterCustomName?: string;
  requesterEmail?: string;
  clientDepartment?: string;
  assignedDesignId?: string;
  isUrgent?: boolean;
  urgencyReason?: string;
  dueDate: string;
  briefing: string;
  copyText?: string;
  approverIds: string[];
  requiresAgencyApproval: boolean;
  initialMode:
    | 'request_design'
    | 'standalone_approval'
    | 'agency_submission'
    | 'client_portal';
  fileUrl?: string;
  previewImage?: string;
  externalRequestId?: string;
}

export interface PublicRequestRecord {
  id: string;
  workspaceId: 'default';
  status: 'pending' | 'imported';
  protocol?: string;
  title: string;
  format: string;
  channel: string;
  dimensions?: string;
  requesterCustomName: string;
  requesterEmail: string;
  clientDepartment?: string;
  isUrgent: boolean;
  urgencyReason?: string;
  dueDate: string;
  briefing: string;
  copyText?: string;
  fileUrl?: string;
  previewImage?: string;
  submittedAt: string;
  importedPieceId?: string;
  importedAt?: string;
}

export interface UpdatePieceDetailsPayload {
  title?: string;
  format?: string;
  channel?: string;
  dimensions?: string;
  dueDate?: string;
  briefing?: string;
  copyText?: string;
  isUrgent?: boolean;
  urgencyReason?: string;
}

