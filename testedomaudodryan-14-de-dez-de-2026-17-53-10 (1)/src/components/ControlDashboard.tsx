import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  Download,
  Filter,
  Lightbulb,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { KANBAN_COLUMNS, getStatusLabel } from '../constants';
import { Piece, WorkspaceSettings } from '../types';
import {
  formatDateTimeBr,
  formatShortDate,
  getTodayIsoDate,
  isPieceOverdue,
} from '../utils/workflow';
import { MemberAvatar } from './MemberAvatar';

interface ControlDashboardProps {
  pieces: Piece[];
  settings: WorkspaceSettings;
  onSelectPiece: (piece: Piece) => void;
}

type DatePreset = 'all' | '7d' | '30d' | 'month' | 'custom';

function getDateDaysAgoIso(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonthStartIso(): string {
  const dt = new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function ControlDashboard({ pieces, settings, onSelectPiece }: ControlDashboardProps) {
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [formatFilter, setFormatFilter] = useState<string>('todos');
  const [designerFilter, setDesignerFilter] = useState<string>('todos');

  const designers = useMemo(
    () => settings.members.filter((m) => m.role === 'design'),
    [settings.members]
  );

  const availableFormats = useMemo(() => {
    const set = new Set<string>(settings.serviceSlas.map((s) => s.name));
    for (const p of pieces) {
      if (p.format) set.add(p.format);
    }
    return [...set];
  }, [settings.serviceSlas, pieces]);

  const applyPreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const today = getTodayIsoDate();
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === '7d') {
      setDateFrom(getDateDaysAgoIso(7));
      setDateTo(today);
    } else if (preset === '30d') {
      setDateFrom(getDateDaysAgoIso(30));
      setDateTo(today);
    } else if (preset === 'month') {
      setDateFrom(getMonthStartIso());
      setDateTo(today);
    }
  };

  const filteredAllPieces = useMemo(() => {
    return pieces.filter((p) => {
      const pieceDate = p.createdAt.slice(0, 10);
      if (dateFrom && pieceDate < dateFrom) return false;
      if (dateTo && pieceDate > dateTo) return false;
      if (formatFilter !== 'todos' && p.format !== formatFilter) return false;
      if (designerFilter === 'nao_atribuido') {
        if (p.assignedDesignId) return false;
      } else if (designerFilter !== 'todos') {
        if (p.assignedDesignId !== designerFilter) return false;
      }
      return true;
    });
  }, [pieces, dateFrom, dateTo, formatFilter, designerFilter]);

  const activePieces = useMemo(
    () => filteredAllPieces.filter((p) => p.status !== 'cancelado'),
    [filteredAllPieces]
  );

  const totalCount = activePieces.length;
  const concludedCount = activePieces.filter((p) => p.status === 'concluido').length;
  const approvedCount = activePieces.filter(
    (p) => p.status === 'aprovado' || p.status === 'concluido'
  ).length;
  const overdueCount = activePieces.filter((p) =>
    isPieceOverdue(p, settings.warningDaysThreshold)
  ).length;
  const urgentCount = activePieces.filter((p) => Boolean(p.isUrgent)).length;
  const clientPortalCount = activePieces.filter(
    (p) => p.requesterId === 'cliente_interno'
  ).length;

  const getRevisionCount = (p: Piece) =>
    p.history.filter((h) => h.statusTo === 'ajustes_pedidos').length;

  const totalRevisions = activePieces.reduce((sum, p) => sum + getRevisionCount(p), 0);
  const avgRevisions =
    totalCount > 0 ? (totalRevisions / totalCount).toFixed(1) : '0.0';

  const firstPassApproved = activePieces.filter(
    (p) =>
      (p.status === 'aprovado' || p.status === 'concluido') &&
      getRevisionCount(p) === 0
  ).length;

  const firstPassRate =
    approvedCount > 0 ? Math.round((firstPassApproved / approvedCount) * 100) : 0;

  const completionRate =
    totalCount > 0 ? Math.round((concludedCount / totalCount) * 100) : 0;

  const onTimeRate =
    totalCount > 0 ? Math.round(((totalCount - overdueCount) / totalCount) * 100) : 0;

  const urgentRate =
    totalCount > 0 ? Math.round((urgentCount / totalCount) * 100) : 0;

  const agencyOriginCount = activePieces.filter((p) => p.origin === 'agencia').length;
  const marketingOriginCount = activePieces.filter((p) => p.origin === 'marketing').length;

  // Designer productivity & queue breakdown (filtered)
  const designerMetrics = useMemo(() => {
    return designers.map((d) => {
      const assigned = activePieces.filter((p) => {
        if (p.origin !== 'marketing') return false;
        if (p.assignedDesignId) return p.assignedDesignId === d.id;
        return designers.length === 1;
      });
      const activeQueue = assigned.filter(
        (p) =>
          p.status === 'pedido_design' ||
          p.status === 'em_producao' ||
          p.status === 'ajustes_pedidos'
      ).length;
      const inProduction = assigned.filter((p) => p.status === 'em_producao').length;
      const inAdjustments = assigned.filter((p) => p.status === 'ajustes_pedidos').length;
      const delivered = assigned.filter(
        (p) =>
          p.status === 'aprovado' ||
          p.status === 'aguardando_agencia' ||
          p.status === 'concluido'
      ).length;
      const revisions = assigned.reduce((sum, p) => sum + getRevisionCount(p), 0);
      const reworkPct =
        assigned.length > 0
          ? Math.round(
              (assigned.filter((p) => getRevisionCount(p) > 0).length / assigned.length) *
                100
            )
          : 0;
      const overdue = assigned.filter((p) =>
        isPieceOverdue(p, settings.warningDaysThreshold)
      ).length;
      const onTimePct =
        assigned.length > 0
          ? Math.round(((assigned.length - overdue) / assigned.length) * 100)
          : 0;

      return {
        member: d,
        total: assigned.length,
        activeQueue,
        inProduction,
        inAdjustments,
        delivered,
        revisions,
        reworkPct,
        onTimePct,
      };
    });
  }, [designers, activePieces, settings.warningDaysThreshold]);

  // Internal client departments breakdown
  const departmentMetrics = useMemo(() => {
    const map = new Map<
      string,
      { name: string; total: number; urgent: number; adjustments: number }
    >();
    for (const p of activePieces) {
      const key =
        p.origin === 'agencia'
          ? settings.agencyShortName
          : p.clientDepartment || `${settings.internalSectorName} (Interno)`;
      const curr = map.get(key) ?? { name: key, total: 0, urgent: 0, adjustments: 0 };
      curr.total += 1;
      if (p.isUrgent) curr.urgent += 1;
      if (getRevisionCount(p) > 0) curr.adjustments += 1;
      map.set(key, curr);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [activePieces, settings.agencyShortName, settings.internalSectorName]);

  // Format rework & volume breakdown
  const formatMetrics = useMemo(() => {
    const map = new Map<
      string,
      { name: string; total: number; revisions: number; concluded: number }
    >();
    for (const p of activePieces) {
      const curr = map.get(p.format) ?? {
        name: p.format,
        total: 0,
        revisions: 0,
        concluded: 0,
      };
      curr.total += 1;
      curr.revisions += getRevisionCount(p);
      if (p.status === 'concluido') curr.concluded += 1;
      map.set(p.format, curr);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [activePieces]);

  // Strategic decision-making insights computed strictly from filtered data
  const strategicInsights = useMemo(() => {
    if (totalCount === 0) return [];

    const insights: {
      title: string;
      description: string;
      tone: 'neutral' | 'warning' | 'success';
    }[] = [];

    // 1. Bottleneck stage
    const openColumns = KANBAN_COLUMNS.filter((c) => c.key !== 'concluido');
    const stageCounts = openColumns
      .map((c) => ({
        label: getStatusLabel(c.key, settings.statusLabels),
        count: activePieces.filter((p) => p.status === c.key).length,
      }))
      .sort((a, b) => b.count - a.count);
    if (stageCounts[0] && stageCounts[0].count > 0) {
      insights.push({
        title: `Gargalo atual: ${stageCounts[0].label}`,
        description: `${stageCounts[0].count} peça(s) em aberto concentrada(s) nesta etapa — priorize desbloqueio para manter o fluxo contínuo.`,
        tone: stageCounts[0].count >= 3 ? 'warning' : 'neutral',
      });
    }

    // 2. Urgent requests insight by department
    const topUrgentDept = [...departmentMetrics]
      .filter((d) => d.urgent > 0)
      .sort((a, b) => b.urgent - a.urgent)[0];
    if (topUrgentDept) {
      const deptUrgentPct = Math.round((topUrgentDept.urgent / topUrgentDept.total) * 100);
      insights.push({
        title: `Urgências em ${topUrgentDept.name}`,
        description: `${topUrgentDept.urgent} de ${topUrgentDept.total} demanda(s) (${deptUrgentPct}%) vieram fora do SLA padrão — avalie alinhar calendário preventivo com este setor.`,
        tone: deptUrgentPct >= 40 ? 'warning' : 'neutral',
      });
    }

    // 3. Rework by format
    const topReworkFormat = [...formatMetrics]
      .filter((f) => f.revisions > 0)
      .sort((a, b) => b.revisions / b.total - a.revisions / a.total)[0];
    if (topReworkFormat) {
      insights.push({
        title: `Refações concentradas em ${topReworkFormat.name}`,
        description: `Média de ${(topReworkFormat.revisions / topReworkFormat.total).toFixed(
          1
        )} pedido(s) de ajuste por peça — reforçar campos de briefing pode reduzir retrabalho.`,
        tone: 'warning',
      });
    } else if (approvedCount > 0) {
      insights.push({
        title: 'Excelência de briefing e entrega',
        description: `${firstPassRate}% das peças aprovadas passaram direto na primeira versão sem necessidade de refação.`,
        tone: 'success',
      });
    }

    // 4. Designer workload balance
    if (designerMetrics.length > 1) {
      const sortedByQueue = [...designerMetrics].sort(
        (a, b) => b.activeQueue - a.activeQueue
      );
      const top = sortedByQueue[0];
      const low = sortedByQueue[sortedByQueue.length - 1];
      if (top && low && top.activeQueue - low.activeQueue >= 2) {
        insights.push({
          title: 'Desequilíbrio na fila de Design',
          description: `${top.member.shortName} tem ${top.activeQueue} demanda(s) ativa(s) contra ${low.activeQueue} de ${low.member.shortName}. A triagem automática priorizará ${low.member.shortName} nos próximos pedidos.`,
          tone: 'neutral',
        });
      }
    }

    return insights.slice(0, 4);
  }, [
    totalCount,
    activePieces,
    settings.statusLabels,
    departmentMetrics,
    formatMetrics,
    approvedCount,
    firstPassRate,
    designerMetrics,
  ]);

  const hasActiveFilters =
    datePreset !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    formatFilter !== 'todos' ||
    designerFilter !== 'todos';

  const clearFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setFormatFilter('todos');
    setDesignerFilter('todos');
  };

  const handleExportCsv = () => {
    const header = [
      'Numero',
      'Protocolo',
      'Titulo',
      'Origem',
      'SetorCliente',
      'Solicitante',
      'DesignResponsavel',
      'Formato',
      'Canal',
      'Status',
      'Urgente',
      'Revisoes',
      'Versao',
      'Prazo',
      'CriadoEm',
      'UltimaAtualizacao',
    ].join(';');

    const rows = filteredAllPieces.map((p) =>
      [
        p.number,
        p.protocol,
        `"${p.title.replace(/"/g, '""')}"`,
        p.origin === 'agencia' ? settings.agencyShortName : settings.internalSectorName,
        `"${(p.clientDepartment || settings.internalSectorName).replace(/"/g, '""')}"`,
        `"${p.requesterName.replace(/"/g, '""')}"`,
        `"${(p.assignedDesignName || '-').replace(/"/g, '""')}"`,
        `"${p.format.replace(/"/g, '""')}"`,
        `"${p.channel.replace(/"/g, '""')}"`,
        getStatusLabel(p.status, settings.statusLabels),
        p.isUrgent ? 'Sim' : 'Nao',
        getRevisionCount(p),
        `v${p.currentVersion}`,
        p.dueDate,
        p.createdAt,
        p.updatedAt,
      ].join(';')
    );

    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio-comunicacao-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header & CSV export */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Relatórios Estratégicos &amp; Controle ({settings.companyName})
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Indicadores de desempenho, gargalos, taxa de refação, urgências por setor e produtividade da equipe de {settings.designTeamName} para apoiar decisões de Comunicação Interna.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredAllPieces.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Exportar CSV filtrado
        </button>
      </div>

      {/* Filters Toolbar */}
      <section
        aria-label="Filtros do relatório"
        className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <Filter className="w-4 h-4 text-indigo-600" />
            <span>Filtros analíticos</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all' as const, label: 'Todo o período' },
              { id: '7d' as const, label: 'Últimos 7 dias' },
              { id: '30d' as const, label: 'Últimos 30 dias' },
              { id: 'month' as const, label: 'Este mês' },
            ].map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  datePreset === preset.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {preset.label}
              </button>
            ))}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100"
              >
                <RotateCcw className="w-3 h-3" />
                Limpar
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              <CalendarRange className="w-3 h-3 inline mr-1" />
              Data inicial
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setDatePreset('custom');
              }}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              <CalendarRange className="w-3 h-3 inline mr-1" />
              Data final
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setDatePreset('custom');
              }}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Tipo de peça / formato
            </label>
            <select
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              <option value="todos">Todos os tipos de peça</option>
              {availableFormats.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Responsável de {settings.designTeamName}
            </label>
            <select
              value={designerFilter}
              onChange={(e) => setDesignerFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              <option value="todos">Todos os designers</option>
              {designers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
              <option value="nao_atribuido">Sem designer atribuído</option>
            </select>
          </div>
        </div>
      </section>

      {/* 4 Strategic KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-xs font-medium text-slate-500">Demandas no recorte</span>
          <p className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {totalCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {marketingOriginCount} interna · {agencyOriginCount} {settings.agencyShortName} ·{' '}
            {clientPortalCount} formulário
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-xs font-medium text-slate-500">Taxa de conclusão</span>
          <p className="mt-1 text-2xl font-bold text-indigo-700 font-mono tabular-nums">
            {completionRate}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {concludedCount} concluída(s) · {Math.max(0, totalCount - concludedCount)} em andamento
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-xs font-medium text-slate-500">Aprovação de 1ª &amp; Refação</span>
          <p className="mt-1 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {firstPassRate}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {totalRevisions} ajuste(s) · média {avgRevisions}/peça
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-xs font-medium text-slate-500">SLA no prazo &amp; Urgências</span>
          <p className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {onTimeRate}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {overdueCount} em atraso · {urgentCount} urgente(s) ({urgentRate}%)
          </p>
        </div>
      </div>

      {/* Strategic Insights Section */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Lightbulb className="w-4 h-4 text-amber-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Insights Estratégicos para Tomada de Decisão
          </h3>
        </div>

        {strategicInsights.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Assim que novas solicitações entrarem no fluxo (ou ajustando os filtros acima), os indicadores apontarão gargalos, setores com mais urgências, formatos com maior refação e equilíbrio da equipe.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {strategicInsights.map((insight, idx) => (
              <div
                key={idx}
                className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                  insight.tone === 'warning'
                    ? 'bg-amber-50/60 border-amber-200 text-amber-950'
                    : insight.tone === 'success'
                      ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {insight.tone === 'warning' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  ) : insight.tone === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <TrendingUp className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  )}
                  <span>{insight.title}</span>
                </div>
                <p className="text-[11.5px] opacity-90 leading-relaxed">
                  {insight.description}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Designer Productivity Matrix */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Produtividade &amp; Carga da Equipe de {settings.designTeamName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Base usada pelo sistema na triagem automática de novas solicitações do formulário.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">Designer</th>
                <th className="py-2.5 px-4 text-right">Total no recorte</th>
                <th className="py-2.5 px-4 text-right">Fila ativa</th>
                <th className="py-2.5 px-4 text-right">Em produção</th>
                <th className="py-2.5 px-4 text-right">Ajustes</th>
                <th className="py-2.5 px-4 text-right">Entregues</th>
                <th className="py-2.5 px-4 text-right">Refação</th>
                <th className="py-2.5 px-4 text-right">No prazo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {designerMetrics.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 px-4 text-center text-xs text-slate-500">
                    Nenhum perfil de Design cadastrado.
                  </td>
                </tr>
              ) : (
                designerMetrics.map((dm) => (
                  <tr key={dm.member.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                      <div className="flex items-center gap-2.5">
                        <MemberAvatar member={dm.member} size="xs" />
                        <span>{dm.member.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {dm.total}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {dm.activeQueue}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sky-700">
                      {dm.inProduction}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700">
                      {dm.inAdjustments}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {dm.delivered}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {dm.reworkPct}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-indigo-700">
                      {dm.onTimePct}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3-Column Strategic Distribution: Flow, Departments, Formats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Distribuição por etapa do fluxo</h3>
          <div className="space-y-3">
            {KANBAN_COLUMNS.map((col) => {
              const count = activePieces.filter((p) => p.status === col.key).length;
              const pct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
              return (
                <div key={col.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: col.dotColor }}
                      />
                      {getStatusLabel(col.key, settings.statusLabels)}
                    </span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: col.accentHex }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Demandas por Setor Cliente</h3>
          <div className="space-y-3">
            {departmentMetrics.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Nenhuma solicitação neste recorte.
              </p>
            ) : (
              departmentMetrics.map((dept) => {
                const pct = totalCount > 0 ? Math.round((dept.total / totalCount) * 100) : 0;
                return (
                  <div key={dept.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-700 truncate">{dept.name}</span>
                      <span className="font-mono font-semibold text-slate-800 tabular-nums shrink-0">
                        {dept.total} ({pct}%)
                        {dept.urgent > 0 ? ` · ${dept.urgent} urg.` : ''}
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Volume &amp; Ajustes por Tipo de Peça</h3>
          <div className="space-y-3">
            {formatMetrics.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Nenhuma solicitação neste recorte.
              </p>
            ) : (
              formatMetrics.map((fmt) => {
                const pct = totalCount > 0 ? Math.round((fmt.total / totalCount) * 100) : 0;
                return (
                  <div key={fmt.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-700 truncate">{fmt.name}</span>
                      <span className="font-mono font-semibold text-slate-800 tabular-nums shrink-0">
                        {fmt.total} ({pct}%)
                        {fmt.revisions > 0 ? ` · ${fmt.revisions} ajust.` : ''}
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-sky-600 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* High-density audit table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Registro consolidado filtrado ({filteredAllPieces.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">Protocolo</th>
                <th className="py-2.5 px-4">Peça</th>
                <th className="py-2.5 px-4">Setor / Solicitante</th>
                <th className="py-2.5 px-4">Design</th>
                <th className="py-2.5 px-4">Etapa atual</th>
                <th className="py-2.5 px-4 text-right">Ajustes</th>
                <th className="py-2.5 px-4 text-right">Prazo</th>
                <th className="py-2.5 px-4 text-right">Atualizado</th>
                <th className="py-2.5 px-4 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAllPieces.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 px-4 text-center text-xs text-slate-500">
                    {pieces.length === 0
                      ? 'Nenhuma solicitação cadastrada até o momento. Os pedidos reais enviados pelo formulário aparecerão aqui.'
                      : 'Nenhuma solicitação encontrada com os filtros selecionados.'}
                  </td>
                </tr>
              ) : (
                filteredAllPieces.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      #{p.number} · {p.protocol}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 max-w-xs truncate">
                      {p.title}
                      {p.isUrgent && (
                        <span className="ml-1.5 text-[10px] font-semibold text-rose-700">
                          · Urgente
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {p.origin === 'agencia'
                        ? settings.agencyShortName
                        : p.clientDepartment
                          ? `${p.clientDepartment} (${p.requesterName})`
                          : p.requesterName}
                    </td>
                    <td className="py-2.5 px-4 text-sky-700 font-medium whitespace-nowrap">
                      {p.assignedDesignName || '—'}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {getStatusLabel(p.status, settings.statusLabels)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-slate-600 tabular-nums">
                      {getRevisionCount(p)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-slate-700 tabular-nums">
                      {formatShortDate(p.dueDate)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTimeBr(p.updatedAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectPiece(p)}
                        className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap"
                      >
                        Abrir
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
