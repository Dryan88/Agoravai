import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  Paperclip,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { GmailSession } from '../services/gmailAuth';
import type { Piece, WorkspaceSettings } from '../types';
import {
  buildCompletionEmailContent,
  buildConfirmationEmailContent,
} from '../utils/email';
import { GoogleSignInButton } from './GoogleSignInButton';

export interface GmailSendQueueItem {
  piece: Piece;
  type: 'confirmation' | 'completion';
}

interface GmailConfirmSendModalProps {
  items: GmailSendQueueItem[];
  settings: WorkspaceSettings;
  gmailSession: GmailSession;
  onConnectGmail: () => Promise<void>;
  onConfirmSend: (
    items: GmailSendQueueItem[],
    includeAttachment: boolean
  ) => Promise<void>;
  onClose: () => void;
}

export function GmailConfirmSendModal({
  items,
  settings,
  gmailSession,
  onConnectGmail,
  onConfirmSend,
  onClose,
}: GmailConfirmSendModalProps) {
  const [includeAttachment, setIncludeAttachment] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, sending]);

  const isGmailReady = Boolean(gmailSession.user && gmailSession.hasAccessToken);
  const firstItem = items[0];

  const preview = useMemo(() => {
    if (!firstItem) return null;
    if (firstItem.type === 'confirmation') {
      return {
        ...buildConfirmationEmailContent(firstItem.piece, settings),
        hasImageAttachment: false,
        safeFileUrl: undefined,
      };
    }
    return buildCompletionEmailContent(firstItem.piece, settings);
  }, [firstItem, settings]);

  const anyCompletionHasAttachment = useMemo(
    () =>
      items.some((item) => {
        if (item.type !== 'completion') return false;
        const latest = item.piece.versions[item.piece.versions.length - 1];
        return Boolean(
          latest?.previewImage && latest.previewImage.startsWith('data:image/')
        );
      }),
    [items]
  );

  if (!firstItem || !preview) return null;

  const handleConnect = async () => {
    setErrorMsg('');
    setConnecting(true);
    try {
      await onConnectGmail();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível conectar a conta Google.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleSend = async () => {
    setErrorMsg('');
    setSending(true);
    try {
      await onConfirmSend(items, includeAttachment);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao realizar o envio pelo Gmail.'
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gmail-confirm-title"
    >
      <div className="bg-white w-full max-w-2xl max-h-[92vh] sm:rounded-2xl rounded-t-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="gmail-confirm-title"
                className="font-display text-base sm:text-lg font-bold text-slate-900"
              >
                Confirmar disparo via Gmail
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {items.length === 1
                  ? firstItem.type === 'confirmation'
                    ? 'Envio da confirmação de recebimento com protocolo e prazo de retorno.'
                    : 'Envio direto da peça concluída para o e-mail corporativo do solicitante.'
                  : `Envio em lote de ${items.length} e-mails corporativos pela Comunicação Interna.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            aria-label="Fechar confirmação"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Sender Google Account Status */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-slate-500 block">
                Remetente autorizado (Gmail)
              </span>
              {isGmailReady && gmailSession.user ? (
                <div className="flex items-center gap-2 mt-0.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {gmailSession.user.displayName} ({gmailSession.user.email})
                  </span>
                </div>
              ) : (
                <span className="text-xs font-semibold text-amber-700">
                  Conecte a conta Google da Comunicação Interna para autorizar o envio
                </span>
              )}
            </div>

            {!isGmailReady && (
              <GoogleSignInButton
                onClick={handleConnect}
                disabled={connecting}
                compact
                label={connecting ? 'Conectando...' : 'Conectar Google'}
              />
            )}
          </div>

          {/* Recipients Summary */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-slate-800 block">
              Destinatário(s) corporativo(s) ({items.length})
            </span>
            <div className="space-y-1.5 max-h-36 overflow-y-auto kanban-scroll">
              {items.map((item) => (
                <div
                  key={`${item.piece.id}-${item.type}`}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-indigo-700">
                      #{item.piece.number}
                    </span>{' '}
                    <span className="font-semibold text-slate-900">
                      {item.piece.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                      {item.piece.requesterEmail}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-600">
                      {item.type === 'confirmation' ? 'Confirmação' : 'Peça final'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Attachment option for completion */}
          {anyCompletionHasAttachment && (
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-sky-50/70 border border-sky-200 text-xs font-medium text-sky-950 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAttachment}
                onChange={(e) => setIncludeAttachment(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
              />
              <Paperclip className="w-4 h-4 text-sky-700 shrink-0" />
              <span>
                Anexar automaticamente a imagem da versão final aprovada no corpo do e-mail
              </span>
            </label>
          )}

          {/* Message Preview */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs space-y-1">
              <div>
                <span className="font-semibold text-slate-500">Assunto: </span>
                <span className="font-bold text-slate-900">{preview.subject}</span>
              </div>
              {items.length > 1 && (
                <p className="text-[11px] text-slate-500">
                  Prévia referente ao primeiro item da fila ({firstItem.piece.protocol}). Os demais serão personalizados com seus respectivos protocolos e links.
                </p>
              )}
            </div>
            <pre className="p-3.5 text-xs text-slate-700 font-sans whitespace-pre-wrap leading-relaxed bg-white max-h-56 overflow-y-auto kanban-scroll">
              {preview.textBody}
            </pre>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Cada envio é registrado no histórico da solicitação com remetente, horário e identificação da Comunicação Interna.
            </span>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-xl"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!isGmailReady || sending}
            onClick={handleSend}
            style={{ backgroundColor: settings.brandPrimaryColor }}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white rounded-xl hover:opacity-95 transition-opacity disabled:opacity-45 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            {sending
              ? 'Enviando via Gmail...'
              : items.length > 1
                ? `Confirmar e enviar (${items.length})`
                : 'Confirmar e enviar via Gmail'}
          </button>
        </div>
      </div>
    </div>
  );
}
