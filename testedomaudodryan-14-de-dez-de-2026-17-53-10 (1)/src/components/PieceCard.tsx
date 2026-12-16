import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Inbox,
  Layers,
  RotateCcw,
  Send,
  Users,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Piece, TeamMember } from '../types';
import {
  formatShortDate,
  getDeadlineInfo,
  getProtocolJourney,
  isTurnOfMember,
  type JourneyStage,
} from '../utils/workflow';
import { MemberAvatar } from './MemberAvatar';

interface PieceCardProps {
  piece: Piece;
  activeUser: TeamMember;
  members?: TeamMember[];
  agencyShortName?: string;
  designTeamName?: string;
  warningDaysThreshold?: number;
  onSelect: (piece: Piece) => void;
}

export function PieceCard({
  piece,
  activeUser,
  members = [],
  agencyShortName = 'Agência',
  designTeamName = 'Design',
  warningDaysThreshold = 2,
  onSelect,
}: PieceCardProps) {
  const deadline = getDeadlineInfo(piece, warningDaysThreshold);
  const journey = getProtocolJourney(piece);
  const myTurn = isTurnOfMember(piece, activeUser);
  const isAdjustment = piece.status === 'ajustes_pedidos';
  const isWaitingAgency = piece.status === 'aguardando_agencia';
  const isApprovedOrDone = piece.status === 'aprovado' || piece.status === 'concluido';

  const isRecentlyUpdated =
    Date.now() - new Date(piece.updatedAt).getTime() < 20 * 60 * 1000 &&
    piece.status !== 'cancelado';

  const topLineColor = myTurn
    ? 'bg-amber-400'
    : isAdjustment
      ? 'bg-[#EA1D2C]'
      : isApprovedOrDone
        ? 'bg-emerald-500'
        : isWaitingAgency
          ? 'bg-violet-500'
          : piece.status === 'em_producao'
            ? 'bg-sky-500'
            : 'bg-slate-200';

  const progressFillColor = isAdjustment
    ? 'bg-[#EA1D2C]'
    : isApprovedOrDone
      ? 'bg-emerald-500'
      : isWaitingAgency
        ? 'bg-violet-500'
        : piece.status === 'em_producao'
          ? 'bg-sky-500'
          : myTurn
            ? 'bg-amber-400'
            : 'bg-indigo-500';

  const activeStepIndex = piece.approvalChain.findIndex((s) => s.status === 'pending');
  const assignedDesigner = piece.assignedDesignId
    ? members.find((m) => m.id === piece.assignedDesignId)
    : undefined;

  return (
    <motion.button
      layout="position"
      initial={{ opacity: 0, y: 8, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.994 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      type="button"
      data-piece-card="true"
      onClick={() => onSelect(piece)}
      className={`group w-full text-left bg-white rounded-2xl transition-shadow duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA1D2C] overflow-hidden border ${
        myTurn
          ? 'border-amber-400 ring-1 ring-amber-200 shadow-sm hover:shadow-md'
          : 'border-slate-200/80 hover:border-slate-300 hover:shadow-md'
      }`}
    >
      <div className={`h-1.5 w-full ${topLineColor}`} />

      <div className="p-3.5 space-y-2.5">
        {/* Protocol & version metadata */}
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            <span className="font-bold text-slate-900">#{piece.number}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{piece.protocol}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isRecentlyUpdated && (
              <span className="font-sans text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-rose-50 text-[#EA1D2C]">
                Novo
              </span>
            )}
            <span className="font-semibold text-slate-600">
              v{piece.currentVersion}
            </span>
          </div>
        </div>

        {/* Title & format/origin */}
        <div>
          <h4 className="font-display text-[14px] font-bold text-slate-900 leading-snug group-hover:text-[#EA1D2C] transition-colors line-clamp-2">
            {piece.title}
          </h4>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-slate-500">
            <span>{piece.format}</span>
            <span aria-hidden="true">·</span>
            <span>
              {piece.origin === 'agencia'
                ? agencyShortName
                : piece.clientDepartment
                  ? `${piece.clientDepartment} (${piece.requesterName})`
                  : piece.requesterName}
            </span>
            {piece.assignedDesignName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-medium text-sky-700">
                  {assignedDesigner && <MemberAvatar member={assignedDesigner} size="xs" />}
                  <span>{piece.assignedDesignName}</span>
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Prazo {formatShortDate(piece.dueDate)}</span>
          </div>
        </div>

        {/* Step-by-Step Protocol Mini Tracker */}
        {piece.status !== 'cancelado' && (
          <div className="pt-0.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10.5px]">
              <span className="font-semibold text-slate-700 truncate">
                {journey.statusHeadline}
              </span>
              <span className="font-mono font-bold text-slate-500 tabular-nums shrink-0">
                {journey.progressPercent}%
              </span>
            </div>

            <div className="flex items-center gap-1">
              {journey.stages.map((st, idx) => {
                const isDone = st.state === 'done';
                const isActive = st.state === 'active';
                const isRevision = st.state === 'revision';
                const renderStageIcon = (key: JourneyStage['key']) => {
                  if (isRevision) return <RotateCcw className="w-3 h-3" />;
                  if (isDone) return <Check className="w-3 h-3" />;
                  switch (key) {
                    case 'pedido':
                      return <Inbox className="w-3 h-3" />;
                    case 'producao':
                      return <Layers className="w-3 h-3" />;
                    case 'aprovacao':
                      return <Clock className="w-3 h-3" />;
                    case 'agencia':
                      return <Users className="w-3 h-3" />;
                    case 'entrega':
                      return <Send className="w-3 h-3" />;
                  }
                };
                return (
                  <div
                    key={st.key}
                    title={`${st.label}`}
                    className="flex-1 flex items-center gap-1"
                  >
                    <span
                      className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 transition-transform ${
                        isDone
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : isRevision
                            ? 'bg-rose-50 text-[#EA1D2C] ring-1 ring-rose-300 scale-105'
                            : isActive
                              ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-300 scale-105 shadow-2xs'
                              : 'bg-slate-100/80 text-slate-400 opacity-70'
                      }`}
                    >
                      {renderStageIcon(st.key)}
                    </span>
                    {idx < journey.stages.length - 1 && (
                      <div
                        className={`h-1 flex-1 rounded-full ${
                          isDone ? 'bg-emerald-400' : 'bg-slate-200/80'
                        }`}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="h-1 w-full rounded-full bg-slate-100 overflow-hidden">
              <motion.div
                initial={false}
                animate={{ width: `${journey.progressPercent}%` }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className={`h-full rounded-full ${progressFillColor}`}
              />
            </div>
          </div>
        )}

        {/* Deadline / Urgency alert */}
        {(deadline.urgency !== 'normal' || piece.isUrgent) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {piece.isUrgent && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-rose-50 text-rose-700">
                <Zap className="w-3 h-3 shrink-0" />
                <span>Urgente</span>
              </span>
            )}
            {deadline.urgency !== 'normal' && (
              <div
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md ${
                  deadline.urgency === 'overdue'
                    ? 'bg-rose-50 text-rose-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                {deadline.urgency === 'overdue' ? (
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                ) : (
                  <Clock className="w-3 h-3 shrink-0" />
                )}
                <span className="tabular-nums">{deadline.label}</span>
              </div>
            )}
          </div>
        )}

        {/* Sequential Approval Chain with expressive step emojis */}
        <div className="pt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          {piece.approvalChain.map((step, index) => {
            const isApproved = step.status === 'approved';
            const isRejected = step.status === 'rejected';
            const isCurrent =
              piece.status === 'aguardando_aprovacao' && index === activeStepIndex;
            const stepMember = members.find((m) => m.id === step.memberId);

            return (
              <div key={step.order} className="flex items-center gap-1">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-medium whitespace-nowrap ${
                    isApproved
                      ? 'bg-emerald-600 text-white'
                      : isRejected
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : isCurrent
                          ? 'bg-amber-50 text-amber-900 border border-amber-300'
                          : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {isApproved ? (
                    <Check className="w-3 h-3 shrink-0" />
                  ) : isRejected ? (
                    <RotateCcw className="w-3 h-3 shrink-0" />
                  ) : isCurrent ? (
                    <Clock className="w-3 h-3 shrink-0" />
                  ) : (
                    stepMember?.avatarUrl && (
                      <MemberAvatar member={stepMember} size="xs" />
                    )
                  )}
                  <span>
                    {step.order}º {step.memberName}
                    {step.isFinal ? ' · final' : ''}
                  </span>
                </span>
                {index < piece.approvalChain.length - 1 && (
                  <ArrowRight className="w-3 h-3 text-slate-300 shrink-0" />
                )}
              </div>
            );
          })}

          {piece.requiresAgencyApproval && (
            <>
              <ArrowRight className="w-3 h-3 text-slate-300 shrink-0" />
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-medium whitespace-nowrap ${
                  piece.agencyStatus === 'approved'
                    ? 'bg-violet-600 text-white'
                    : piece.status === 'aguardando_agencia'
                      ? 'bg-violet-50 text-violet-800 border border-violet-300'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {piece.agencyStatus === 'approved' ? (
                  <Check className="w-3 h-3 shrink-0" />
                ) : (
                  <Users className="w-3 h-3 shrink-0" />
                )}
                <span>{agencyShortName}</span>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Action Footer Callout */}
      {myTurn && (
        <div className="px-3.5 py-2 bg-amber-50 border-t border-amber-200/80 text-[11.5px] font-semibold text-amber-900 flex items-center justify-between">
          <span>
            {activeUser.role === 'design'
              ? `Na fila da ${designTeamName} para ação`
              : activeUser.role === 'agencia'
                ? `Aguardando resposta (${agencyShortName})`
                : 'Sua vez de aprovar'}
          </span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </div>
      )}

      {isAdjustment && !myTurn && (
        <div className="px-3.5 py-2 bg-rose-50/70 border-t border-rose-100 text-[11.5px] font-medium text-rose-700 flex items-center gap-1.5">
          <RotateCcw className="w-3 h-3 shrink-0" />
          <span className="truncate">
            {piece.origin === 'agencia'
              ? `Ajustes pedidos · devolvido à ${agencyShortName}`
              : `Ajustes pedidos · voltou para ${designTeamName}`}
          </span>
        </div>
      )}
    </motion.button>
  );
}
