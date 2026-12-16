import { useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Lock, Plus, RotateCcw, Search, Send } from 'lucide-react';
import { Piece, TeamMember, WorkspaceSettings } from '../types';
import {
  canActAsAgency,
  canSubmitAgencyPiece,
  formatShortDate,
  getDeadlineInfo,
} from '../utils/workflow';
import { getStatusLabel } from '../constants';

interface AgencyPortalViewProps {
  pieces: Piece[];
  activeUser: TeamMember;
  settings: WorkspaceSettings;
  onSelectPiece: (piece: Piece) => void;
  onOpenAgencySubmit: () => void;
  onQuickApproveAgency: (pieceId: string) => Promise<void>;
}

export function AgencyPortalView({
  pieces,
  activeUser,
  settings,
  onSelectPiece,
  onOpenAgencySubmit,
  onQuickApproveAgency,
}: AgencyPortalViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchesQuery = (p: Piece) => {
    if (!normalizedQuery) return true;
    const hay = `${p.number} ${p.protocol} ${p.title} ${p.format} ${p.channel}`.toLowerCase();
    return hay.includes(normalizedQuery);
  };

  const awaitingAgency = pieces.filter(
    (p) => p.status === 'aguardando_agencia' && matchesQuery(p)
  );
  const agencySubmissions = pieces.filter(
    (p) => p.origin === 'agencia' && p.status !== 'cancelado' && matchesQuery(p)
  );
  const canSubmit = canSubmitAgencyPiece(activeUser, settings);

  const handleQuickApprove = async (pieceId: string) => {
    setActionError('');
    setBusyId(pieceId);
    try {
      await onQuickApproveAgency(pieceId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao aprovar peça pela agência.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {settings.agencyAccessEnabled === false && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center gap-3 text-xs text-amber-900">
          <Lock className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            O acesso externo da <strong>{settings.agencyName}</strong> está pausado pelo ADM em Configurações. Apenas a equipe interna de {settings.internalSectorName} visualiza este painel no momento.
          </span>
        </div>
      )}

      {/* Agency Header Strip */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Portal da {settings.agencyName}
          </h2>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl">
            Aprove ou solicite ajustes nas peças internas da {settings.companyName} e acompanhe em tempo real o andamento das peças enviadas para aprovação de {settings.internalSectorName}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar protocolo ou peça..."
              className="pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-600 w-52"
            />
          </div>
          {canSubmit && (
            <button
              type="button"
              onClick={onOpenAgencySubmit}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-violet-600 hover:bg-violet-700 rounded-xl transition-all duration-150 active:scale-[0.992] whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              Enviar peça da {settings.agencyShortName}
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {actionError}
          </span>
          <button
            type="button"
            onClick={() => setActionError('')}
            className="text-rose-700 hover:underline"
          >
            Fechar
          </button>
        </div>
      )}

      {/* 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Peças da {settings.companyName} aguardando validação
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Já aprovadas pelo setor interno de {settings.internalSectorName}
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-violet-700 bg-violet-50 px-2.5 py-1 rounded-lg tabular-nums">
              {awaitingAgency.length}
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {awaitingAgency.length === 0 ? (
              <div className="p-8 text-center">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-800">
                  Nenhuma pendência aguardando a {settings.agencyShortName}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Todas as peças encaminhadas já foram respondidas.
                </p>
              </div>
            ) : (
              awaitingAgency.map((piece) => {
                const deadline = getDeadlineInfo(piece);
                const allowQuickApprove = canActAsAgency(piece, activeUser, settings);
                return (
                  <div key={piece.id} className="p-4 hover:bg-slate-50/70 transition-colors space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                          #{piece.number} · {piece.protocol} · v{piece.currentVersion}
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectPiece(piece)}
                          className="mt-0.5 text-sm font-semibold text-slate-900 hover:text-indigo-700 text-left"
                        >
                          {piece.title}
                        </button>
                        <div className="mt-1 text-xs text-slate-500">
                          {piece.format} · {piece.channel} · Prazo {formatShortDate(piece.dueDate)}
                          {deadline.urgency !== 'normal' && ` (${deadline.label})`}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {allowQuickApprove && (
                        <button
                          type="button"
                          disabled={busyId === piece.id}
                          onClick={() => void handleQuickApprove(piece.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {busyId === piece.id
                            ? 'Aprovando...'
                            : `Aprovar pela ${settings.agencyShortName}`}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectPiece(piece)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                        {allowQuickApprove ? 'Ver arte ou pedir ajuste' : 'Visualizar arte e histórico'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Peças enviadas para aprovação da {settings.companyName}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Acompanhe em qual aprovador está cada criativo
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg tabular-nums">
              {agencySubmissions.length}
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {agencySubmissions.length === 0 ? (
              <div className="p-8 text-center">
                <Send className="w-8 h-8 text-violet-500 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-800">
                  Nenhuma peça enviada ainda
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Clique em &ldquo;Enviar peça da {settings.agencyShortName}&rdquo; para submeter um criativo.
                </p>
              </div>
            ) : (
              agencySubmissions.map((piece) => (
                <button
                  key={piece.id}
                  type="button"
                  onClick={() => onSelectPiece(piece)}
                  className="w-full text-left p-4 hover:bg-slate-50/70 transition-colors flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
                      <span>#{piece.number}</span>
                      <span>·</span>
                      <span>{piece.protocol}</span>
                      <span>·</span>
                      <span className="font-sans font-semibold text-indigo-700">
                        {getStatusLabel(piece.status, settings.statusLabels)}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 truncate">{piece.title}</p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                      {piece.approvalChain.map((s, idx) => (
                        <span key={s.order} className="inline-flex items-center gap-1">
                          <span
                            className={`px-1.5 py-0.5 rounded font-medium ${
                              s.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : s.status === 'rejected'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {s.order}º {s.memberName}
                          </span>
                          {idx < piece.approvalChain.length - 1 && (
                            <ArrowRight className="w-3 h-3 text-slate-300" />
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
