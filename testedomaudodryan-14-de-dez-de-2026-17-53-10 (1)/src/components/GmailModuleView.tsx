import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
  LogOut,
  Mail,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { DEFAULT_GMAIL_AUTOMATION } from '../constants';
import type { GmailSession } from '../services/gmailAuth';
import type { Piece, TeamMember, WorkspaceSettings } from '../types';
import {
  getPendingCompletionPieces,
  getPendingConfirmationPieces,
  normalizeDomainList,
} from '../utils/email';
import { canManageSettings, formatDateTimeBr, formatShortDate } from '../utils/workflow';
import type { GmailSendQueueItem } from './GmailConfirmSendModal';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GmailModuleViewProps {
  pieces: Piece[];
  settings: WorkspaceSettings;
  activeUser: TeamMember;
  gmailSession: GmailSession;
  onConnectGmail: () => Promise<void>;
  onDisconnectGmail: () => Promise<void>;
  onRequestSend: (items: GmailSendQueueItem[]) => void;
  onSaveSettings: (next: WorkspaceSettings) => Promise<void>;
  onSelectPiece: (piece: Piece) => void;
}

export function GmailModuleView({
  pieces,
  settings,
  activeUser,
  gmailSession,
  onConnectGmail,
  onDisconnectGmail,
  onRequestSend,
  onSaveSettings,
  onSelectPiece,
}: GmailModuleViewProps) {
  const isAdm = canManageSettings(activeUser);
  const automation = settings.gmailAutomation ?? DEFAULT_GMAIL_AUTOMATION;

  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState('');

  const [enabled, setEnabled] = useState(automation.enabled);
  const [sendOnCreate, setSendOnCreate] = useState(automation.sendOnCreate);
  const [sendOnComplete, setSendOnComplete] = useState(automation.sendOnComplete);
  const [senderName, setSenderName] = useState(automation.senderName);
  const [signature, setSignature] = useState(automation.signature);
  const [domains, setDomains] = useState<string[]>(
    settings.corporateEmailDomains ?? []
  );
  const [newDomain, setNewDomain] = useState('');
  const [isRulesDirty, setIsRulesDirty] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [rulesError, setRulesError] = useState('');

  useEffect(() => {
    if (isRulesDirty) return;
    const auto = settings.gmailAutomation ?? DEFAULT_GMAIL_AUTOMATION;
    setEnabled(auto.enabled);
    setSendOnCreate(auto.sendOnCreate);
    setSendOnComplete(auto.sendOnComplete);
    setSenderName(auto.senderName);
    setSignature(auto.signature);
    setDomains(settings.corporateEmailDomains ?? []);
  }, [settings, isRulesDirty]);

  const isGmailConnected = Boolean(
    gmailSession.user && gmailSession.hasAccessToken
  );

  const pendingConfirmations = useMemo(
    () => getPendingConfirmationPieces(pieces),
    [pieces]
  );

  const pendingCompletions = useMemo(
    () => getPendingCompletionPieces(pieces),
    [pieces]
  );

  const sentHistory = useMemo(() => {
    const entries: Array<{
      piece: Piece;
      log: NonNullable<Piece['emailLogs']>[number];
    }> = [];
    for (const p of pieces) {
      for (const log of p.emailLogs || []) {
        entries.push({ piece: p, log });
      }
    }
    return entries.sort((a, b) => b.log.sentAt.localeCompare(a.log.sentAt));
  }, [pieces]);

  const handleConnect = async () => {
    setAuthError('');
    setConnecting(true);
    try {
      await onConnectGmail();
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Erro ao conectar conta Google (Gmail).'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleAddDomain = () => {
    const cleaned = normalizeDomainList([...domains, newDomain]);
    setIsRulesDirty(true);
    setDomains(cleaned);
    setNewDomain('');
  };

  const handleSaveRules = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdm) return;
    setRulesError('');
    setSavedToast(false);
    setSavingRules(true);
    try {
      await onSaveSettings({
        ...settings,
        corporateEmailDomains: normalizeDomainList(domains),
        gmailAutomation: {
          enabled,
          sendOnCreate,
          sendOnComplete,
          senderName:
            senderName.trim() ||
            `${settings.internalSectorName} · ${settings.companyName}`,
          signature: signature.trim() || DEFAULT_GMAIL_AUTOMATION.signature,
        },
      });
      setIsRulesDirty(false);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 3000);
    } catch (err) {
      setRulesError(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar regras de envio via Gmail.'
      );
    } finally {
      setSavingRules(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Gmail Account Connection Banner */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs">
        <div className="flex items-start gap-3.5">
          <div
            style={{ backgroundColor: `${settings.brandPrimaryColor}14`, color: settings.brandPrimaryColor }}
            className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
          >
            <Mail className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
              Integração Gmail · {settings.internalSectorName} ({settings.companyName})
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
              Dispare confirmações de recebimento com número de protocolo e prazo de retorno assim que as demandas entrarem, e envie o material final diretamente para o e-mail corporativo do solicitante quando a peça for concluída.
            </p>
            {authError && (
              <p className="text-xs font-semibold text-rose-700 pt-1">
                {authError}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {isGmailConnected && gmailSession.user ? (
            <div className="flex items-center gap-3 px-3.5 py-2 rounded-2xl bg-emerald-50 border border-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <div className="text-xs leading-tight">
                <div className="font-bold text-emerald-950">
                  {gmailSession.user.displayName}
                </div>
                <div className="font-mono text-[11px] text-emerald-800">
                  {gmailSession.user.email} · Disparo automático ativo
                </div>
              </div>
              <button
                type="button"
                onClick={onDisconnectGmail}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-emerald-200 text-[11px] font-semibold text-slate-700 hover:text-rose-700 transition-colors"
                title="Desconectar conta Gmail"
              >
                <LogOut className="w-3 h-3" />
                Sair
              </button>
            </div>
          ) : (
            <GoogleSignInButton
              onClick={handleConnect}
              disabled={connecting}
              label={
                connecting
                  ? 'Conectando...'
                  : 'Conectar com Google (Gmail)'
              }
            />
          )}
        </div>
      </section>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 block">
              Confirmações pendentes
            </span>
            <span className="font-display text-2xl font-extrabold text-slate-900 tabular-nums">
              {pendingConfirmations.length}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 block">
              Peças concluídas p/ entrega
            </span>
            <span className="font-display text-2xl font-extrabold text-slate-900 tabular-nums">
              {pendingCompletions.length}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <FileCheck2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 block">
              E-mails disparados via Gmail
            </span>
            <span className="font-display text-2xl font-extrabold text-slate-900 tabular-nums">
              {sentHistory.length}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Send className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Two Action Queues: Confirmations & Completed Material Deliveries */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Queue 1: Pending Confirmations */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                1. Confirmações de Recebimento ({pendingConfirmations.length})
              </h3>
              <p className="text-[11.5px] text-slate-500 mt-0.5">
                Solicitações com e-mail corporativo aguardando envio de protocolo e prazo.
              </p>
            </div>
            {pendingConfirmations.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onRequestSend(
                    pendingConfirmations.map((piece) => ({
                      piece,
                      type: 'confirmation',
                    }))
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Disparar todas ({pendingConfirmations.length})
              </button>
            )}
          </div>

          {pendingConfirmations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              Nenhuma confirmação pendente no momento. Todas as solicitações com e-mail corporativo já foram respondidas ou não há novas entradas.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto kanban-scroll">
              {pendingConfirmations.map((piece) => (
                <div
                  key={piece.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onSelectPiece(piece)}
                      className="text-left group"
                    >
                      <span className="text-[11px] font-mono font-bold text-indigo-700">
                        #{piece.number} · {piece.protocol}
                      </span>
                      <div className="text-xs font-bold text-slate-900 group-hover:underline truncate">
                        {piece.title}
                      </div>
                    </button>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-emerald-700 font-semibold">
                        {piece.requesterEmail}
                      </span>
                      <span>·</span>
                      <span>Prazo: {formatShortDate(piece.dueDate)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestSend([{ piece, type: 'confirmation' }])
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 hover:border-indigo-400 text-slate-800 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 text-indigo-600" />
                    Enviar protocolo
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Queue 2: Pending Completed Piece Deliveries */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                2. Entrega de Peças Concluídas ({pendingCompletions.length})
              </h3>
              <p className="text-[11.5px] text-slate-500 mt-0.5">
                Demandas aprovadas e finalizadas prontas para envio automático do material ao solicitante.
              </p>
            </div>
            {pendingCompletions.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onRequestSend(
                    pendingCompletions.map((piece) => ({
                      piece,
                      type: 'completion',
                    }))
                  )
                }
                style={{ backgroundColor: settings.brandPrimaryColor }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white hover:opacity-95 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Enviar todas ({pendingCompletions.length})
              </button>
            )}
          </div>

          {pendingCompletions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              Nenhuma peça concluída aguardando envio por e-mail. Quando uma peça for finalizada com e-mail corporativo cadastrado, ela aparecerá aqui.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto kanban-scroll">
              {pendingCompletions.map((piece) => {
                const latest = piece.versions[piece.versions.length - 1];
                return (
                  <div
                    key={piece.id}
                    className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onSelectPiece(piece)}
                        className="text-left group"
                      >
                        <span className="text-[11px] font-mono font-bold text-emerald-700">
                          #{piece.number} · {piece.protocol} · v{latest?.version ?? piece.currentVersion}
                        </span>
                        <div className="text-xs font-bold text-slate-900 group-hover:underline truncate">
                          {piece.title}
                        </div>
                      </button>
                      <div className="text-[11px] text-slate-600 mt-0.5 font-mono">
                        {piece.requesterEmail}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onRequestSend([{ piece, type: 'completion' }])
                      }
                      style={{ backgroundColor: settings.brandPrimaryColor }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white hover:opacity-95 shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Enviar peça final
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Automation Settings & Corporate Email Rules */}
      <form
        onSubmit={handleSaveRules}
        className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Regras de E-mail Corporativo e Chave de Assinatura
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Personalize os gatilhos de disparo, domínios corporativos aceitos no formulário e a chave institucional da Comunicação Interna.
            </p>
          </div>
          {isAdm && (
            <button
              type="submit"
              disabled={savingRules}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {savingRules ? 'Salvando...' : 'Salvar regras de e-mail'}
            </button>
          )}
        </div>

        {rulesError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
            {rulesError}
          </div>
        )}

        {savedToast && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600" />
            Regras de envio e domínios corporativos salvos com sucesso!
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-3">
            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdm}
                checked={enabled}
                onChange={(e) => {
                  setIsRulesDirty(true);
                  setEnabled(e.target.checked);
                }}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>Integração Gmail ativa no aplicativo</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdm}
                checked={sendOnCreate}
                onChange={(e) => {
                  setIsRulesDirty(true);
                  setSendOnCreate(e.target.checked);
                }}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>
                Enviar confirmação automática com protocolo e prazo assim que a solicitação for recebida
              </span>
            </label>

            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdm}
                checked={sendOnComplete}
                onChange={(e) => {
                  setIsRulesDirty(true);
                  setSendOnComplete(e.target.checked);
                }}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>
                Enviar automaticamente a peça final ao concluir aprovação e entrega
              </span>
            </label>

            <div className="pt-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nome / Setor exibido na assinatura
              </label>
              <input
                type="text"
                disabled={!isAdm}
                value={senderName}
                onChange={(e) => {
                  setIsRulesDirty(true);
                  setSenderName(e.target.value);
                }}
                placeholder="Ex: Comunicação Interna · Unimed"
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Chave / Texto de assinatura da Comunicação Interna Unimed
              </label>
              <textarea
                rows={2}
                disabled={!isAdm}
                value={signature}
                onChange={(e) => {
                  setIsRulesDirty(true);
                  setSignature(e.target.value);
                }}
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Domínios de e-mail corporativo autorizados (opcional)
              </label>
              <p className="text-[11.5px] text-slate-500 mb-2 leading-relaxed">
                E-mails pessoais (@gmail, @hotmail, @outlook, @yahoo etc.) são bloqueados automaticamente. Se você cadastrar domínios abaixo (ex: <code className="font-mono">unimedteresina.com.br</code>), somente eles serão aceitos no formulário.
              </p>

              {isAdm && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    placeholder="ex: unimedteresina.com.br"
                    className="flex-1 px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={handleAddDomain}
                    disabled={!newDomain.trim()}
                    className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-xl disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {domains.length === 0 ? (
                <span className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  Qualquer domínio corporativo válido aceito (e-mails pessoais bloqueados)
                </span>
              ) : (
                domains.map((dom) => (
                  <span
                    key={dom}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-mono font-semibold text-emerald-800"
                  >
                    <span>@{dom}</span>
                    {isAdm && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsRulesDirty(true);
                          setDomains((prev) => prev.filter((d) => d !== dom));
                        }}
                        className="text-emerald-700 hover:text-rose-600"
                        aria-label={`Remover domínio ${dom}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </form>

      {/* Sent Emails Audit History */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-3">
        <h3 className="font-display text-sm font-bold text-slate-900">
          Histórico de E-mails Enviados via Gmail ({sentHistory.length})
        </h3>
        {sentHistory.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhum e-mail disparado ainda. Todos os envios realizados aparecerão aqui com protocolo, destinatário e remetente.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {sentHistory.map(({ piece, log }) => (
              <div
                key={log.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        log.type === 'confirmation'
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {log.type === 'confirmation'
                        ? 'Confirmação de Protocolo'
                        : 'Peça Concluída'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectPiece(piece)}
                      className="font-mono font-bold text-slate-800 hover:underline"
                    >
                      #{piece.number} · {piece.protocol}
                    </button>
                    <span className="text-slate-400">→</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {log.recipientEmail}
                    </span>
                  </div>
                  <p className="text-slate-600 truncate">{log.subject}</p>
                </div>
                <div className="text-right text-[11px] text-slate-500 shrink-0 tabular-nums">
                  <div>por {log.sentByEmail}</div>
                  <div>{formatDateTimeBr(log.sentAt)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
