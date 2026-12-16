import { useEffect, useState, type ChangeEvent } from 'react';
import {
  X,
  Check,
  RotateCcw,
  Send,
  ExternalLink,
  Upload,
  Clock,
  Layers,
  History,
  FileText,
  Sparkles,
  CheckCircle2,
  Ban,
  Mail,
  Pencil,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { getStatusLabel } from '../constants';
import {
  Piece,
  PieceStatus,
  TeamMember,
  UpdatePieceDetailsPayload,
  WorkspaceSettings,
} from '../types';
import { hasEmailLogType } from '../utils/email';
import { compressImageFile } from '../utils/image';
import {
  canActAsAgency,
  canApproveInternalStep,
  canManageGmailDispatches,
  canModifyDesignQueue,
  canRequestAdjustments,
  formatDateTimeBr,
  formatShortDate,
  getDeadlineInfo,
  getProtocolJourney,
  isAdminMember,
  isTurnOfMember,
  sanitizeExternalUrl,
} from '../utils/workflow';
import { MemberAvatar } from './MemberAvatar';

interface PieceDetailModalProps {
  piece: Piece;
  activeUser: TeamMember;
  settings: WorkspaceSettings;
  onClose: () => void;
  onApprove: (pieceId: string, note?: string) => Promise<void>;
  onRequestAdjustments: (pieceId: string, note: string) => Promise<void>;
  onDesignAction: (
    pieceId: string,
    mode: 'start_production' | 'deliver_version' | 'complete',
    notes?: string,
    fileUrl?: string,
    previewImage?: string
  ) => Promise<void>;
  onStatusChange: (pieceId: string, statusTo: PieceStatus, detail?: string) => Promise<void>;
  onReassignDesigner: (pieceId: string, designerId: string) => Promise<void>;
  onAddComment: (pieceId: string, message: string) => Promise<void>;
  onUpdatePieceDetails?: (pieceId: string, patch: UpdatePieceDetailsPayload) => Promise<void>;
  onDeletePiece?: (pieceId: string) => Promise<void>;
  onRequestGmailSend?: (piece: Piece, type: 'confirmation' | 'completion') => void;
}

export function PieceDetailModal({
  piece,
  activeUser,
  settings,
  onClose,
  onApprove,
  onRequestAdjustments,
  onDesignAction,
  onStatusChange,
  onReassignDesigner,
  onAddComment,
  onUpdatePieceDetails,
  onDeletePiece,
  onRequestGmailSend,
}: PieceDetailModalProps) {
  const [selectedVersion, setSelectedVersion] = useState<number>(piece.currentVersion);
  const [approvalNote, setApprovalNote] = useState('');
  const [adjustmentMode, setAdjustmentMode] = useState(false);
  const [adjustmentText, setAdjustmentText] = useState('');
  const [deliverMode, setDeliverMode] = useState(false);
  const [deliverNotes, setDeliverNotes] = useState('');
  const [deliverFileUrl, setDeliverFileUrl] = useState('');
  const [deliverPreview, setDeliverPreview] = useState('');
  const [compressingPreview, setCompressingPreview] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [editTitle, setEditTitle] = useState(piece.title);
  const [editFormat, setEditFormat] = useState(piece.format);
  const [editChannel, setEditChannel] = useState(piece.channel);
  const [editDimensions, setEditDimensions] = useState(piece.dimensions || '');
  const [editDueDate, setEditDueDate] = useState(piece.dueDate);
  const [editBriefing, setEditBriefing] = useState(piece.briefing);
  const [editCopyText, setEditCopyText] = useState(piece.copyText || '');
  const [editIsUrgent, setEditIsUrgent] = useState(Boolean(piece.isUrgent));
  const [editUrgencyReason, setEditUrgencyReason] = useState(piece.urgencyReason || '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setSelectedVersion(piece.currentVersion);
    setImgError(false);
  }, [piece.id, piece.currentVersion]);

  useEffect(() => {
    setEditTitle(piece.title);
    setEditFormat(piece.format);
    setEditChannel(piece.channel);
    setEditDimensions(piece.dimensions || '');
    setEditDueDate(piece.dueDate);
    setEditBriefing(piece.briefing);
    setEditCopyText(piece.copyText || '');
    setEditIsUrgent(Boolean(piece.isUrgent));
    setEditUrgencyReason(piece.urgencyReason || '');
    setConfirmDelete(false);
    setEditMode(false);
  }, [piece.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, busy]);

  const versionData =
    piece.versions.find((v) => v.version === selectedVersion) ??
    piece.versions[piece.versions.length - 1];

  const deadline = getDeadlineInfo(piece, settings.warningDaysThreshold);
  const journey = getProtocolJourney(piece);
  const myTurn = isTurnOfMember(piece, activeUser);
  const activeStep = piece.approvalChain.find((s) => s.status === 'pending');

  const isAdmin = isAdminMember(activeUser);
  const designers = settings.members.filter((m) => m.role === 'design');

  const canInternalApprove = canApproveInternalStep(piece, activeUser, settings.members);
  const canAgencyAct = canActAsAgency(piece, activeUser, settings);
  const canAskAdjustments = canRequestAdjustments(piece, activeUser, settings);
  const canDesignQueueEdit = canModifyDesignQueue(activeUser);
  const canDesignStart = canDesignQueueEdit && piece.status === 'pedido_design';
  const canDesignDeliver =
    canDesignQueueEdit &&
    (piece.status === 'pedido_design' ||
      piece.status === 'em_producao' ||
      piece.status === 'ajustes_pedidos');
  const canDesignComplete = canDesignQueueEdit && piece.status === 'aprovado';
  const canAdminOverride = isAdmin;

  const safeVersionFileUrl = versionData?.fileUrl
    ? sanitizeExternalUrl(versionData.fileUrl)
    : null;

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setCompressingPreview(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 1600,
        maxHeight: 1600,
        quality: 0.86,
      });
      setDeliverPreview(compressed);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível processar a prévia da arte.'
      );
    } finally {
      setCompressingPreview(false);
      e.target.value = '';
    }
  };

  const runAction = async (fn: () => Promise<void>) => {
    setErrorMsg('');
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ocorreu um erro ao processar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="piece-modal-title"
    >
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="bg-white w-full max-w-5xl max-h-[94vh] sm:rounded-2xl rounded-t-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 tabular-nums">
              <span className="font-semibold text-indigo-700">#{piece.number}</span>
              <span aria-hidden="true">·</span>
              <span>{piece.protocol}</span>
              <span aria-hidden="true">·</span>
              <span>{piece.format}</span>
              <span aria-hidden="true">·</span>
              <span>v{piece.currentVersion}</span>
              <span aria-hidden="true">·</span>
              <span className="font-sans font-semibold text-slate-800">
                {getStatusLabel(piece.status, settings.statusLabels)}
              </span>
            </div>
            <h2
              id="piece-modal-title"
              className="mt-1 text-lg sm:text-xl font-bold text-slate-900 leading-snug"
            >
              {piece.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canAdminOverride && onUpdatePieceDetails && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditTitle(piece.title);
                  setEditFormat(piece.format);
                  setEditChannel(piece.channel);
                  setEditDimensions(piece.dimensions || '');
                  setEditDueDate(piece.dueDate);
                  setEditBriefing(piece.briefing);
                  setEditCopyText(piece.copyText || '');
                  setEditIsUrgent(Boolean(piece.isUrgent));
                  setEditUrgencyReason(piece.urgencyReason || '');
                  setEditMode((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  editMode
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{editMode ? 'Fechar edição' : 'Editar detalhes'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
              aria-label="Fechar detalhes da peça"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Live Step-by-Step Protocol Journey Strip */}
        {piece.status !== 'cancelado' && (
          <div className="px-5 py-3 bg-slate-50/90 border-b border-slate-200/80 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                <span>Passo a passo do protocolo · {journey.statusHeadline}</span>
              </span>
              <span className="font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                {journey.progressPercent}% concluído
              </span>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 kanban-scroll">
              {journey.stages.map((st, idx) => {
                const isDone = st.state === 'done';
                const isActive = st.state === 'active';
                const isRevision = st.state === 'revision';
                return (
                  <div key={st.key} className="flex items-center gap-1.5 shrink-0">
                    <div
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-colors ${
                        isDone
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : isRevision
                            ? 'bg-rose-50 border-rose-300 text-[#EA1D2C]'
                            : isActive
                              ? 'bg-amber-50 border-amber-300 text-amber-950 shadow-2xs'
                              : 'bg-white border-slate-200 text-slate-500'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-3 h-3 shrink-0" />
                      ) : isRevision ? (
                        <RotateCcw className="w-3 h-3 shrink-0" />
                      ) : (
                        <Clock className="w-3 h-3 shrink-0" />
                      )}
                      <span>{st.label}</span>
                    </div>
                    {idx < journey.stages.length - 1 && (
                      <div
                        className={`w-4 h-0.5 rounded-full ${
                          isDone ? 'bg-emerald-400' : 'bg-slate-200'
                        }`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Left column: Artwork preview + Briefing */}
          <div className="lg:col-span-7 p-5 space-y-5 bg-[#FAFBFD]">
            {/* Version tabs + Preview */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-indigo-600" />
                  Visualização da Arte
                </span>

                {piece.versions.length > 0 && (
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                    {piece.versions.map((v) => (
                      <button
                        key={v.version}
                        type="button"
                        onClick={() => {
                          setSelectedVersion(v.version);
                          setImgError(false);
                        }}
                        className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md transition-colors whitespace-nowrap ${
                          selectedVersion === v.version
                            ? 'bg-white text-indigo-700 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        v{v.version}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                {versionData?.previewImage && !imgError ? (
                  <div className="relative bg-slate-100">
                    <img
                      src={versionData.previewImage}
                      alt={`Prévia da peça ${piece.title} v${versionData.version}`}
                      referrerPolicy="no-referrer"
                      onError={() => setImgError(true)}
                      className="w-full max-h-72 object-cover"
                    />
                  </div>
                ) : (
                  <div className="h-48 bg-gradient-to-br from-slate-100 via-indigo-50/40 to-amber-50/40 flex flex-col items-center justify-center text-center p-6">
                    <FileText className="w-8 h-8 text-indigo-500 mb-2" />
                    <p className="text-sm font-semibold text-slate-800">
                      {piece.versions.length === 0
                        ? 'Aguardando envio da primeira arte pela Design'
                        : `Versão v${versionData?.version ?? piece.currentVersion} sem imagem anexada`}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm">
                      Assim que a equipe de Design ou a Agência anexar a arte ou link de entrega, a prévia aparecerá aqui.
                    </p>
                  </div>
                )}

                {versionData && (
                  <div className="p-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <div>
                      <span className="font-semibold text-slate-800">
                        v{versionData.version} · {versionData.submittedBy}
                      </span>
                      <span className="mx-1.5 text-slate-300">|</span>
                      <span className="tabular-nums">
                        {formatDateTimeBr(versionData.submittedAt)}
                      </span>
                      <p className="mt-1 text-slate-600">{versionData.notes}</p>
                    </div>
                    {safeVersionFileUrl && (
                      <a
                        href={safeVersionFileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold hover:bg-indigo-100 transition-colors whitespace-nowrap"
                      >
                        Abrir arquivo
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Specs & Briefing */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Solicitante</span>
                  <span className="font-semibold text-slate-900">
                    {piece.origin === 'agencia'
                      ? settings.agencyShortName
                      : piece.clientDepartment
                        ? `${piece.requesterName} · ${piece.clientDepartment}`
                        : piece.requesterName}
                  </span>
                  {piece.requesterEmail && (
                    <span className="block text-[11px] font-mono text-emerald-700 truncate mt-0.5">
                      {piece.requesterEmail}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-slate-500 block">Canal</span>
                  <span className="font-semibold text-slate-900">{piece.channel}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Prazo</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      deadline.urgency === 'overdue'
                        ? 'text-rose-700'
                        : deadline.urgency === 'soon'
                          ? 'text-amber-700'
                          : 'text-slate-900'
                    }`}
                  >
                    {formatShortDate(piece.dueDate)}
                    {deadline.urgency !== 'normal' ? ` (${deadline.label})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Dimensões</span>
                  <span className="font-semibold text-slate-900">
                    {piece.dimensions || 'Padrão do canal'}
                  </span>
                </div>
              </div>

              {piece.origin === 'marketing' && (
                <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    {(() => {
                      const assigned = designers.find(
                        (d) => d.id === piece.assignedDesignId
                      );
                      return assigned ? (
                        <MemberAvatar member={assigned} size="sm" shape="circle" />
                      ) : null;
                    })()}
                    <div>
                      <span className="font-semibold text-sky-950 block">
                        {settings.designTeamName} responsável:{' '}
                        {piece.assignedDesignName || 'Não atribuído'}
                      </span>
                      {piece.assignmentReason && (
                        <span className="text-[11px] text-sky-800 block mt-0.5">
                          {piece.assignmentReason}
                        </span>
                      )}
                    </div>
                  </div>
                  {canAdminOverride && designers.length > 0 && piece.status !== 'cancelado' && (
                    <select
                      aria-label="Reatribuir designer"
                      disabled={busy}
                      value={piece.assignedDesignId || ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          runAction(() => onReassignDesigner(piece.id, e.target.value));
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-sky-200 rounded-lg text-slate-800 shrink-0"
                    >
                      <option value="" disabled>
                        Selecionar designer
                      </option>
                      {designers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.shortName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {piece.isUrgent && piece.urgencyReason && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  <strong>Urgência solicitada:</strong> {piece.urgencyReason}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100">
                <h3 className="text-xs font-semibold text-slate-700 mb-1">Briefing do pedido</h3>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {piece.briefing}
                </p>
              </div>

              {piece.copyText && (
                <div className="pt-3 border-t border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-700 mb-1">
                    Texto / Copy sugerida
                  </h3>
                  <p className="text-sm text-slate-800 bg-slate-50 border border-slate-200/80 rounded-lg p-3 leading-relaxed">
                    {piece.copyText}
                  </p>
                </div>
              )}

              {editMode && canAdminOverride && onUpdatePieceDetails && (
                <div className="pt-4 border-t border-indigo-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-indigo-900">
                      Edição rápida do protocolo (ADM)
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditMode(false)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Cancelar
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Título da peça
                    </label>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Formato
                      </label>
                      <input
                        type="text"
                        value={editFormat}
                        onChange={(e) => setEditFormat(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Canal
                      </label>
                      <input
                        type="text"
                        value={editChannel}
                        onChange={(e) => setEditChannel(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Prazo
                      </label>
                      <input
                        type="date"
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Dimensões
                      </label>
                      <input
                        type="text"
                        value={editDimensions}
                        onChange={(e) => setEditDimensions(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsUrgent}
                        onChange={(e) => setEditIsUrgent(e.target.checked)}
                        className="rounded border-slate-300 text-rose-600"
                      />
                      <span>Marcar como urgente</span>
                    </label>
                  </div>

                  {editIsUrgent && (
                    <div>
                      <label className="block text-[11px] font-semibold text-rose-700 mb-1">
                        Motivo da urgência
                      </label>
                      <input
                        type="text"
                        value={editUrgencyReason}
                        onChange={(e) => setEditUrgencyReason(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-rose-200 rounded-lg"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Briefing
                    </label>
                    <textarea
                      rows={3}
                      value={editBriefing}
                      onChange={(e) => setEditBriefing(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Texto / Copy
                    </label>
                    <textarea
                      rows={2}
                      value={editCopyText}
                      onChange={(e) => setEditCopyText(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={busy || !editTitle.trim() || !editBriefing.trim()}
                      onClick={() =>
                        runAction(async () => {
                          await onUpdatePieceDetails(piece.id, {
                            title: editTitle.trim(),
                            format: editFormat.trim(),
                            channel: editChannel.trim(),
                            dimensions: editDimensions.trim(),
                            dueDate: editDueDate,
                            briefing: editBriefing.trim(),
                            copyText: editCopyText.trim(),
                            isUrgent: editIsUrgent,
                            urgencyReason: editIsUrgent ? editUrgencyReason.trim() : '',
                          });
                          setEditMode(false);
                        })
                      }
                      className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50"
                    >
                      Salvar alterações
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right column: Sequential Approval + Actions + Immutable History */}
          <div className="lg:col-span-5 p-5 space-y-5 bg-white">
            {/* Sequential Approval Chain */}
            <div>
              <h3 className="text-xs font-semibold text-slate-700 mb-2.5 flex items-center justify-between">
                <span>Fluxo de Aprovação em Sequência</span>
                <span className="text-[11px] font-normal text-slate-500">
                  Sincronizado com Design
                </span>
              </h3>

              <div className="space-y-2">
                {piece.approvalChain.map((step) => {
                  const isCurrent =
                    piece.status === 'aguardando_aprovacao' &&
                    activeStep?.order === step.order;

                  return (
                    <div
                      key={step.order}
                      className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                        step.status === 'approved'
                          ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                          : step.status === 'rejected'
                            ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                            : isCurrent
                              ? 'bg-amber-50 border-amber-300 text-amber-950'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      <div>
                        <div className="font-semibold flex items-center gap-2">
                          {(() => {
                            const stepMember = settings.members.find(
                              (m) => m.id === step.memberId
                            );
                            return stepMember ? (
                              <MemberAvatar member={stepMember} size="xs" />
                            ) : null;
                          })()}
                          <span>
                            {step.order}º {step.memberName}
                            {step.isFinal ? ' · Aprovador Final' : ''}
                          </span>
                        </div>
                        {step.note && <p className="mt-1 text-slate-700">{step.note}</p>}
                        {step.decidedAt && (
                          <p className="mt-0.5 text-[11px] opacity-75 tabular-nums">
                            {formatDateTimeBr(step.decidedAt)}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-semibold whitespace-nowrap">
                        {step.status === 'approved'
                          ? 'Aprovado'
                          : step.status === 'rejected'
                            ? 'Ajuste pedido'
                            : isCurrent
                              ? 'Vez atual'
                              : 'Na fila'}
                      </span>
                    </div>
                  );
                })}

                {piece.requiresAgencyApproval && (
                  <div
                    className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                      piece.agencyStatus === 'approved'
                        ? 'bg-violet-50 border-violet-200 text-violet-900'
                        : piece.status === 'aguardando_agencia'
                          ? 'bg-violet-50 border-violet-300 text-violet-950'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <span className="font-semibold">Etapa Externa · {settings.agencyName}</span>
                    <span className="font-semibold whitespace-nowrap">
                      {piece.agencyStatus === 'approved'
                        ? 'Validado'
                        : piece.status === 'aguardando_agencia'
                          ? `Aguardando ${settings.agencyShortName}`
                          : `Após ${settings.internalSectorName}`}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                {errorMsg}
              </div>
            )}

            {/* Direct Action Controls */}
            {piece.status !== 'cancelado' && piece.status !== 'concluido' && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Ações disponíveis ({activeUser.shortName})
                  </span>
                  {myTurn && (
                    <span className="text-[11px] font-semibold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-md">
                      Ação pendente
                    </span>
                  )}
                </div>

                {/* Internal Approval Actions */}
                {canInternalApprove && !adjustmentMode && !deliverMode && (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={approvalNote}
                      onChange={(e) => setApprovalNote(e.target.value)}
                      placeholder="Observação opcional na aprovação..."
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(async () => {
                            await onApprove(piece.id, approvalNote);
                            setApprovalNote('');
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        <Check className="w-4 h-4" />
                        {activeStep && activeStep.memberId === activeUser.id
                          ? 'Aprovar etapa'
                          : `Aprovar por ${activeStep?.memberName ?? 'etapa'}`}
                      </button>
                      {canAskAdjustments && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setAdjustmentMode(true)}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <RotateCcw className="w-4 h-4" />
                          Pedir ajustes
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Agency Approval Actions */}
                {canAgencyAct && !adjustmentMode && (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={approvalNote}
                      onChange={(e) => setApprovalNote(e.target.value)}
                      placeholder="Observação da Agência (ex: link de veiculação)..."
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(async () => {
                            await onApprove(piece.id, approvalNote);
                            setApprovalNote('');
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Aprovar pela {settings.agencyShortName}
                      </button>
                      {canAskAdjustments && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setAdjustmentMode(true)}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <RotateCcw className="w-4 h-4" />
                          Pedir ajuste à {settings.internalSectorName}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Adjustment Form */}
                {adjustmentMode && canAskAdjustments && (
                  <div className="space-y-2.5">
                    <label className="block text-xs font-semibold text-rose-800">
                      Descreva os ajustes (vai direto para a fila da Design sem perder histórico)
                    </label>
                    <textarea
                      rows={3}
                      value={adjustmentText}
                      onChange={(e) => setAdjustmentText(e.target.value)}
                      placeholder="Ex: Ajustar contraste do preço e trocar foto de capa..."
                      className="w-full px-3 py-2 text-xs bg-white border border-rose-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || !adjustmentText.trim()}
                        onClick={() =>
                          runAction(async () => {
                            await onRequestAdjustments(piece.id, adjustmentText);
                            setAdjustmentText('');
                            setAdjustmentMode(false);
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Enviar ajuste para Design
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjustmentMode(false)}
                        className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                {/* Design / Delivery Actions */}
                {canDesignDeliver && !adjustmentMode && !deliverMode && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canDesignStart && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(() =>
                            onDesignAction(
                              piece.id,
                              'start_production',
                              'Peça assumida na fila da design.'
                            )
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        Iniciar produção
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDeliverMode(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {piece.versions.length === 0
                        ? 'Entregar v1 para aprovação'
                        : `Enviar v${piece.currentVersion + 1} corrigida`}
                    </button>
                  </div>
                )}

                {/* Deliver Version Form */}
                {deliverMode && (
                  <div className="space-y-2.5 pt-1 border-t border-slate-200">
                    <span className="block text-xs font-semibold text-indigo-800">
                      Entrega da versão{' '}
                      {piece.versions.length === 0 ? 'v1' : `v${piece.currentVersion + 1}`}
                    </span>
                    <textarea
                      rows={2}
                      value={deliverNotes}
                      onChange={(e) => setDeliverNotes(e.target.value)}
                      placeholder="Notas da entrega (ex: ajustes aplicados conforme solicitado)..."
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                    <input
                      type="url"
                      value={deliverFileUrl}
                      onChange={(e) => setDeliverFileUrl(e.target.value)}
                      placeholder="Link do arquivo (Figma, Drive, Frame.io - opcional)"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                    <label className="flex items-center justify-between gap-2 px-3 py-2 bg-white border border-dashed border-slate-300 rounded-lg cursor-pointer hover:border-indigo-400 text-xs text-slate-600">
                      <span>
                        {compressingPreview
                          ? 'Otimizando prévia...'
                          : deliverPreview
                            ? 'Imagem anexada para prévia'
                            : 'Anexar prévia (PNG/JPG - opcional)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={compressingPreview}
                        onChange={handleImageUpload}
                        className="sr-only"
                      />
                      <Upload className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || compressingPreview}
                        onClick={() =>
                          runAction(async () => {
                            let safeUrl: string | undefined;
                            if (deliverFileUrl.trim()) {
                              const validated = sanitizeExternalUrl(deliverFileUrl);
                              if (!validated) {
                                throw new Error(
                                  'Link do arquivo inválido. Use um endereço iniciando com https:// ou http://.'
                                );
                              }
                              safeUrl = validated;
                            }
                            await onDesignAction(
                              piece.id,
                              'deliver_version',
                              deliverNotes,
                              safeUrl,
                              deliverPreview || undefined
                            );
                            setDeliverMode(false);
                            setDeliverNotes('');
                            setDeliverFileUrl('');
                            setDeliverPreview('');
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Enviar para aprovação
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeliverMode(false)}
                        className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                {/* Approved -> Concluded (Design/ADM) or Send to Agency (ADM) */}
                {(canDesignComplete || (piece.status === 'aprovado' && canAdminOverride)) && (
                  <div className="flex flex-wrap gap-2">
                    {canDesignComplete && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(() =>
                            onDesignAction(
                              piece.id,
                              'complete',
                              'Peça finalizada e entregue para veiculação.'
                            )
                          )
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Concluir entrega
                      </button>
                    )}
                    {canAdminOverride && piece.status === 'aprovado' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(() =>
                            onStatusChange(
                              piece.id,
                              'aguardando_agencia',
                              `Encaminhado para ciência e veiculação da ${settings.agencyName}.`
                            )
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        Enviar à {settings.agencyShortName}
                      </button>
                    )}
                  </div>
                )}

                {!canInternalApprove &&
                  !canAgencyAct &&
                  !canDesignDeliver &&
                  !canDesignComplete &&
                  !canAdminOverride && (
                    <p className="text-[11.5px] text-slate-500">
                      Nenhuma ação liberada para o seu perfil nesta etapa atual do fluxo.
                    </p>
                  )}

                {/* Cancel / Permanent Delete piece (ADM only) */}
                {canAdminOverride && (
                  <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                    {onDeletePiece && (
                      confirmDelete ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(async () => {
                                await onDeletePiece(piece.id);
                                onClose();
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700 disabled:opacity-50"
                          >
                            Confirmar exclusão
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDelete(false)}
                            className="text-[11px] text-slate-500 hover:text-slate-800"
                          >
                            Manter
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDelete(true)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-rose-600 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                          Excluir protocolo
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(() =>
                          onStatusChange(piece.id, 'cancelado', 'Solicitação cancelada pelo ADM.')
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-rose-600 transition-colors ml-auto"
                    >
                      <Ban className="w-3 h-3" />
                      Cancelar solicitação (ADM)
                    </button>
                  </div>
                )}
              </div>
            )}

            {canAdminOverride &&
              (piece.status === 'cancelado' || piece.status === 'concluido') &&
              onDeletePiece && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 font-medium">
                    Controle administrativo do protocolo
                  </span>
                  {confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(async () => {
                            await onDeletePiece(piece.id);
                            onClose();
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700 disabled:opacity-50"
                      >
                        Confirmar exclusão
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDelete(false)}
                        className="text-[11px] text-slate-500 hover:text-slate-900"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:underline"
                    >
                      <Trash2 className="w-3 h-3" />
                      Excluir protocolo
                    </button>
                  )}
                </div>
              )}

            {/* Gmail Notification Status & Quick Dispatch */}
            {piece.requesterEmail &&
              (canManageGmailDispatches(activeUser) || canDesignQueueEdit) &&
              onRequestGmailSend && (
                <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                      <Mail className="w-4 h-4 text-emerald-700" />
                      Envio automático via Gmail
                    </span>
                    <span className="font-mono text-[11px] text-emerald-800 truncate max-w-[200px]">
                      {piece.requesterEmail}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onRequestGmailSend(piece, 'confirmation')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold border transition-colors ${
                        hasEmailLogType(piece, 'confirmation')
                          ? 'bg-white border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                          : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      {hasEmailLogType(piece, 'confirmation')
                        ? 'Reenviar confirmação'
                        : 'Enviar confirmação + protocolo'}
                    </button>

                    {(piece.status === 'concluido' || piece.status === 'aprovado') && (
                      <button
                        type="button"
                        onClick={() => onRequestGmailSend(piece, 'completion')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold border transition-colors ${
                          hasEmailLogType(piece, 'completion')
                            ? 'bg-white border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                            : 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                        }`}
                      >
                        <Send className="w-3.5 h-3.5" />
                        {hasEmailLogType(piece, 'completion')
                          ? 'Reenviar peça final'
                          : 'Enviar peça final por e-mail'}
                      </button>
                    )}
                  </div>
                </div>
              )}

            {/* History & Audit Log */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <History className="w-4 h-4 text-slate-500" />
                Histórico completo ({piece.history.length})
              </h3>

              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1 kanban-scroll">
                {[...piece.history].reverse().map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">{item.actorName}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {formatDateTimeBr(item.timestamp)}
                      </span>
                    </div>
                    <p className="text-slate-700 font-medium">{item.action}</p>
                    {item.detail && <p className="text-slate-600">{item.detail}</p>}
                  </div>
                ))}
              </div>

              {/* Add Comment */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!commentText.trim() || busy) return;
                  runAction(async () => {
                    await onAddComment(piece.id, commentText);
                    setCommentText('');
                  });
                }}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Adicionar nota ao histórico..."
                  className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <button
                  type="submit"
                  disabled={busy || !commentText.trim()}
                  className="inline-flex items-center justify-center p-2 rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0"
                  aria-label="Enviar comentário"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
