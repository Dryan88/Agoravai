import { useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Clock, Play, RotateCcw, Search, Upload, Users } from 'lucide-react';
import { Piece, TeamMember, WorkspaceSettings } from '../types';
import {
  canModifyDesignQueue,
  formatDateTimeBr,
  formatShortDate,
} from '../utils/workflow';
import { MemberAvatar } from './MemberAvatar';

interface DesignQueueViewProps {
  pieces: Piece[];
  activeUser: TeamMember;
  settings: WorkspaceSettings;
  onSelectPiece: (piece: Piece) => void;
  onStartProduction: (pieceId: string) => Promise<void>;
}

export function DesignQueueView({
  pieces,
  activeUser,
  settings,
  onSelectPiece,
  onStartProduction,
}: DesignQueueViewProps) {
  const designers = settings.members.filter((m) => m.role === 'design');
  const [selectedDesignerId, setSelectedDesignerId] = useState<string>(
    activeUser.role === 'design' && designers.length > 1 ? activeUser.id : 'todos'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const canEditDesignQueue = canModifyDesignQueue(activeUser);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesDesigner = (piece: Piece) => {
    if (normalizedQuery) {
      const hay = `${piece.number} ${piece.protocol} ${piece.title} ${piece.requesterName} ${piece.format}`.toLowerCase();
      if (!hay.includes(normalizedQuery)) return false;
    }
    if (selectedDesignerId === 'todos') return true;
    if (piece.assignedDesignId) return piece.assignedDesignId === selectedDesignerId;
    return designers.length <= 1;
  };

  const handleStart = async (pieceId: string) => {
    setActionError('');
    setBusyId(pieceId);
    try {
      await onStartProduction(pieceId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao iniciar produção.');
    } finally {
      setBusyId(null);
    }
  };

  const designerSummaries = designers.map((d) => {
    const owned = pieces.filter((p) => {
      if (p.status === 'cancelado' || p.origin !== 'marketing') return false;
      if (p.assignedDesignId) return p.assignedDesignId === d.id;
      return designers.length <= 1;
    });
    const waiting = owned.filter((p) => p.status === 'pedido_design').length;
    const inProd = owned.filter((p) => p.status === 'em_producao').length;
    const adjust = owned.filter((p) => p.status === 'ajustes_pedidos').length;
    const done = owned.filter(
      (p) => p.status === 'aprovado' || p.status === 'concluido' || p.status === 'aguardando_agencia'
    ).length;
    return {
      member: d,
      activeCount: waiting + inProd + adjust,
      waiting,
      inProd,
      adjust,
      done,
    };
  });

  const adjustments = pieces.filter(
    (p) =>
      p.status === 'ajustes_pedidos' &&
      p.origin === 'marketing' &&
      matchesDesigner(p)
  );
  const newRequests = pieces.filter(
    (p) => p.status === 'pedido_design' && matchesDesigner(p)
  );
  const inProduction = pieces.filter(
    (p) => p.status === 'em_producao' && matchesDesigner(p)
  );
  const readyOrApproved = pieces.filter(
    (p) =>
      (p.status === 'aprovado' || p.status === 'aguardando_aprovacao') &&
      matchesDesigner(p)
  );

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Fila Sincronizada – {settings.designTeamName} ({settings.companyName})
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Todos os pedidos de criação e retornos de ajuste chegam aqui com atribuição automática por fila e produtividade, preservando o histórico completo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar fila por protocolo ou título..."
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600 w-56"
            />
          </div>
          <span className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-mono font-semibold tabular-nums">
            {adjustments.length} ajustes prioritários
          </span>
          <span className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-mono font-semibold tabular-nums">
            {newRequests.length} novos pedidos
          </span>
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

      {/* Designer filter & workload overview */}
      {designers.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Users className="w-4 h-4 text-sky-600" />
              <span>Distribuição &amp; Carga na fila de {settings.designTeamName}</span>
            </div>

            {designers.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedDesignerId('todos')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    selectedDesignerId === 'todos'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Todos ({designers.length})
                </button>
                {designers.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDesignerId(d.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      selectedDesignerId === d.id
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {d.shortName}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {designerSummaries.map((item) => (
              <div
                key={item.member.id}
                className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MemberAvatar member={item.member} size="md" shape="circle" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {item.member.name}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {item.waiting} fila · {item.inProd} prod · {item.adjust} ajustes
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-sm font-bold text-slate-900 font-mono tabular-nums block">
                    {item.activeCount} ativa(s)
                  </span>
                  <span className="text-[10.5px] text-emerald-700 font-mono tabular-nums">
                    {item.done} entregues
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Priority 1: Adjustments returned */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-rose-50/40">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-rose-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Ajustes pedidos por {settings.internalSectorName} (Retorno direto)
            </h3>
          </div>
          <span className="text-xs font-mono font-semibold text-rose-700 tabular-nums">
            {adjustments.length}
          </span>
        </div>
        {adjustments.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 text-center">
            Nenhum ajuste pendente na fila de {settings.designTeamName} neste momento.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {adjustments.map((piece) => {
              const lastAdjust = [...piece.history]
                .reverse()
                .find((h) => h.statusTo === 'ajustes_pedidos');
              return (
                <div
                  key={piece.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/60"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      #{piece.number} · {piece.protocol} · v{piece.currentVersion} · Prazo{' '}
                      {formatShortDate(piece.dueDate)}
                      {piece.assignedDesignName ? ` · Design: ${piece.assignedDesignName}` : ''}
                    </div>
                    <p className="text-sm font-semibold text-slate-900">{piece.title}</p>
                    {lastAdjust && (
                      <p className="text-xs text-rose-700 bg-rose-50 px-2.5 py-1.5 rounded-lg inline-block">
                        <strong>{lastAdjust.actorName}:</strong> {lastAdjust.detail}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectPiece(piece)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {canEditDesignQueue
                      ? `Enviar v${piece.currentVersion + 1} corrigida`
                      : 'Ver detalhes'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Priority 2 & 3 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Novos pedidos na fila</h3>
            <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
              {newRequests.length}
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {newRequests.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                Nenhum pedido aguardando início.
              </div>
            ) : (
              newRequests.map((piece) => (
                <div
                  key={piece.id}
                  className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50/60"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      #{piece.number} · {piece.requesterName} · Prazo {formatShortDate(piece.dueDate)}
                      {piece.assignedDesignName ? ` · ${piece.assignedDesignName}` : ''}
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectPiece(piece)}
                      className="text-sm font-semibold text-slate-900 hover:text-indigo-700 text-left truncate block max-w-full"
                    >
                      {piece.title}
                    </button>
                    <p className="text-xs text-slate-500 truncate">{piece.briefing}</p>
                  </div>
                  {canEditDesignQueue ? (
                    <button
                      type="button"
                      disabled={busyId === piece.id}
                      onClick={() => void handleStart(piece.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {busyId === piece.id ? 'Iniciando...' : 'Iniciar'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectPiece(piece)}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Abrir
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Em produção ativa</h3>
            <span className="text-xs font-mono font-semibold text-sky-700 tabular-nums">
              {inProduction.length}
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {inProduction.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                Nenhuma peça em produção neste momento.
              </div>
            ) : (
              inProduction.map((piece) => (
                <div
                  key={piece.id}
                  className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50/60"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      #{piece.number} · {piece.format} · Prazo {formatShortDate(piece.dueDate)}
                      {piece.assignedDesignName ? ` · ${piece.assignedDesignName}` : ''}
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectPiece(piece)}
                      className="text-sm font-semibold text-slate-900 hover:text-indigo-700 text-left truncate block max-w-full"
                    >
                      {piece.title}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectPiece(piece)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {canEditDesignQueue ? 'Entregar arte' : 'Ver detalhes'}
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Synced Approvals */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Respostas sincronizadas (Em aprovação &amp; Aprovados)
            </h3>
          </div>
          <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
            {readyOrApproved.length}
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {readyOrApproved.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 text-center">
              Nenhuma peça em aprovação ou aprovada aguardando entrega.
            </div>
          ) : (
            readyOrApproved.map((piece) => (
              <button
                key={piece.id}
                type="button"
                onClick={() => onSelectPiece(piece)}
                className="w-full text-left px-5 py-3 hover:bg-slate-50/70 flex items-center justify-between gap-4 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono font-semibold text-slate-600 tabular-nums">
                    #{piece.number}
                  </span>
                  <span className="font-semibold text-slate-900 truncate">{piece.title}</span>
                  {piece.assignedDesignName && (
                    <span className="hidden md:inline text-[11px] text-sky-700 font-medium">
                      {piece.assignedDesignName}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 shrink-0 text-slate-500">
                  <span className="hidden sm:inline tabular-nums">
                    <Clock className="w-3 h-3 inline mr-1" />
                    {formatDateTimeBr(piece.designSyncedAt)}
                  </span>
                  <span
                    className={`font-semibold px-2 py-0.5 rounded-md ${
                      piece.status === 'aprovado'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {piece.status === 'aprovado' ? 'Aprovado p/ entrega' : 'Em aprovação'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
              </button>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
