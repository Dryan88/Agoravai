import {
  HeroBannerSlide,
  PieceStatus,
  ServiceSlaRule,
  TeamMember,
  WorkspaceSettings,
} from './types';
import { DEFAULT_APPEARANCE_SETTINGS } from './utils/appearance';

export const DEFAULT_HERO_BANNERS: HeroBannerSlide[] = [
  {
    id: 'banner-campaign',
    title: 'Campanhas & Direção Criativa',
    imageDataUrl: '/src/assets/images/hero_banner_campaign_1796225305010.jpg',
  },
  {
    id: 'banner-creative',
    title: 'Estúdio de Comunicação & Design',
    imageDataUrl: '/src/assets/images/hero_banner_creative_1796225304088.jpg',
  },
  {
    id: 'banner-digital',
    title: 'Produção Digital & Redes',
    imageDataUrl: '/src/assets/images/hero_banner_digital_1796225304523.jpg',
  },
];

export const DEFAULT_TEAM_MEMBERS: TeamMember[] = [
  {
    id: 'marina',
    name: 'Marina Costa',
    shortName: 'Marina',
    username: 'marina',
    loginEnabled: true,
    role: 'aprovador',
    roleLabel: 'Coordenadora · Aprovador Final',
    sector: 'Marketing',
    avatarInitial: 'M',
    accentColor: '#059669',
    isAdmin: true,
  },
  {
    id: 'lucas',
    name: 'Lucas Mendes',
    shortName: 'Lucas',
    username: 'lucas',
    loginEnabled: true,
    role: 'aprovador',
    roleLabel: 'Analista de Performance',
    sector: 'Marketing',
    avatarInitial: 'L',
    accentColor: '#D97706',
  },
  {
    id: 'julia',
    name: 'Júlia Rocha',
    shortName: 'Júlia',
    username: 'julia',
    loginEnabled: true,
    role: 'aprovador',
    roleLabel: 'Social Media',
    sector: 'Marketing',
    avatarInitial: 'J',
    accentColor: '#6366F1',
  },
  {
    id: 'pedro',
    name: 'Pedro Alves',
    shortName: 'Pedro',
    username: 'pedro',
    loginEnabled: true,
    role: 'aprovador',
    roleLabel: 'Comunicação & Trade',
    sector: 'Marketing',
    avatarInitial: 'P',
    accentColor: '#DC2626',
  },
  {
    id: 'design_zaaz',
    name: 'Design Interno',
    shortName: 'Design',
    username: 'design',
    loginEnabled: true,
    role: 'design',
    roleLabel: 'Núcleo de Design Interno',
    sector: 'Design',
    avatarInitial: 'D',
    accentColor: '#0284C7',
  },
  {
    id: 'agencia_parceira',
    name: 'Agência Parceira',
    shortName: 'Agência',
    username: 'agencia',
    loginEnabled: true,
    role: 'agencia',
    roleLabel: 'Agência Parceira Externa',
    sector: 'Agência',
    avatarInitial: 'A',
    accentColor: '#7C3AED',
  },
];

export const DEFAULT_SERVICE_SLAS: ServiceSlaRule[] = [
  {
    id: 'sla-arte',
    name: 'Arte / Social Media',
    slaDays: 2,
    description: 'Posts, stories, banners digitais e peças avulsas',
    active: true,
  },
  {
    id: 'sla-email',
    name: 'E-mail Marketing',
    slaDays: 2,
    description: 'Comunicados internos, newsletters e disparos de base',
    active: true,
  },
  {
    id: 'sla-impresso',
    name: 'Impresso / PDV',
    slaDays: 4,
    description: 'Panfletos, folders, cartazes, adesivos e materiais de loja',
    active: true,
  },
  {
    id: 'sla-video',
    name: 'Vídeo / Reels',
    slaDays: 5,
    description: 'Edição de vídeos curtos, reels e animações',
    active: true,
  },
  {
    id: 'sla-ooh',
    name: 'OOH / Mídia Externa',
    slaDays: 6,
    description: 'Outdoors, busdoor, painéis e sinalização externa',
    active: true,
  },
  {
    id: 'sla-campanha',
    name: 'Campanha Completa / Evento',
    slaDays: 7,
    description: 'Desdobramento de enxoval completo para ações e eventos',
    active: true,
  },
];

export const DEFAULT_CLIENT_DEPARTMENTS = [
  'Comercial / Vendas',
  'Recursos Humanos (RH)',
  'Operações & Logística',
  'Atendimento / SAC',
  'Financeiro / Administrativo',
  'Diretoria',
  'TI & Inovação',
];

export const PIECE_CHANNELS = [
  'Instagram / Feed',
  'Instagram / Stories & Reels',
  'Site Institucional',
  'E-mail Marketing',
  'Mídia Externa (OOH)',
  'Ponto de Venda / PDV',
  'WhatsApp / CRM',
  'Comunicação Interna / Endomarketing',
];

export const DEFAULT_STATUS_LABELS: Record<PieceStatus, string> = {
  pedido_design: 'Pedido na design',
  em_producao: 'Em produção',
  aguardando_aprovacao: 'Aguardando aprovação',
  ajustes_pedidos: 'Ajustes pedidos',
  aprovado: 'Aprovado',
  aguardando_agencia: 'Aguardando agência',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

export const DEFAULT_GMAIL_AUTOMATION = {
  enabled: true,
  sendOnCreate: true,
  sendOnComplete: true,
  senderName: 'Comunicação Interna · Unimed',
  signature:
    'Chave de Atendimento: Comunicação Interna Unimed · Atendimento Corporativo de Comunicação & Marketing',
};

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  companyName: 'Minha Empresa',
  brandWordmark: 'Aprova',
  panelTitle: 'Painel de Aprovação – Marketing',
  websiteUrl: '',
  internalSectorName: 'Marketing',
  designTeamName: 'Design',
  agencyName: 'Agência Parceira',
  agencyShortName: 'Agência',
  brandPrimaryColor: '#006B4E',
  brandAccentColor: '#10B981',
  heroBanners: DEFAULT_HERO_BANNERS,
  heroBannerIntervalSec: 6,
  members: DEFAULT_TEAM_MEMBERS,
  serviceSlas: DEFAULT_SERVICE_SLAS,
  warningDaysThreshold: 2,
  clientDepartments: DEFAULT_CLIENT_DEPARTMENTS,
  channels: PIECE_CHANNELS,
  statusLabels: DEFAULT_STATUS_LABELS,
  formTitle: 'Solicitação de Peça · Comunicação & Marketing',
  formDescription:
    'Preencha o briefing abaixo para enviar sua demanda diretamente ao time de Comunicação. O prazo mínimo é calculado automaticamente conforme o tipo de material.',
  defaultExternalApproverIds: ['pedro', 'marina'],
  allowUrgentRequests: true,
  agencyAccessEnabled: true,
  corporateEmailDomains: [],
  gmailAutomation: DEFAULT_GMAIL_AUTOMATION,
  appearance: DEFAULT_APPEARANCE_SETTINGS,
};

export interface StatusColumnMeta {
  key: PieceStatus;
  label: string;
  emoji: string;
  dotColor: string;
  accentHex: string;
  description: string;
}

export const KANBAN_COLUMNS: StatusColumnMeta[] = [
  {
    key: 'pedido_design',
    label: 'Pedido na design',
    emoji: '',
    dotColor: '#94A3B8',
    accentHex: '#64748B',
    description: 'Solicitações recém-enviadas aguardando início na fila',
  },
  {
    key: 'em_producao',
    label: 'Em produção',
    emoji: '',
    dotColor: '#38BDF8',
    accentHex: '#0284C7',
    description: 'Peças em criação ativa pela equipe',
  },
  {
    key: 'aguardando_aprovacao',
    label: 'Aguardando aprovação',
    emoji: '',
    dotColor: '#F59E0B',
    accentHex: '#D97706',
    description: 'Artes entregues seguindo a fila sequencial de aprovação',
  },
  {
    key: 'ajustes_pedidos',
    label: 'Ajustes pedidos',
    emoji: '',
    dotColor: '#EF4444',
    accentHex: '#DC2626',
    description: 'Retornou automaticamente com histórico de revisão',
  },
  {
    key: 'aprovado',
    label: 'Aprovado',
    emoji: '',
    dotColor: '#10B981',
    accentHex: '#059669',
    description: 'Aprovado pelo setor interno',
  },
  {
    key: 'aguardando_agencia',
    label: 'Aguardando agência',
    emoji: '',
    dotColor: '#8B5CF6',
    accentHex: '#7C3AED',
    description: 'Em validação final ou desdobramento com a agência parceira',
  },
  {
    key: 'concluido',
    label: 'Concluído',
    emoji: '',
    dotColor: '#4F46E5',
    accentHex: '#4338CA',
    description: 'Peças finalizadas e entregues ao solicitante/canal',
  },
];

export const PIECE_FORMATS = DEFAULT_SERVICE_SLAS.map((s) => s.name);

export function getMemberById(
  id: string,
  members: TeamMember[] = DEFAULT_TEAM_MEMBERS
): TeamMember {
  return members.find((m) => m.id === id) ?? members[0] ?? DEFAULT_TEAM_MEMBERS[0];
}

export function getStatusLabel(
  status: PieceStatus,
  customLabels?: Partial<Record<PieceStatus, string>>
): string {
  if (customLabels?.[status]) return customLabels[status]!;
  return DEFAULT_STATUS_LABELS[status] ?? status;
}
