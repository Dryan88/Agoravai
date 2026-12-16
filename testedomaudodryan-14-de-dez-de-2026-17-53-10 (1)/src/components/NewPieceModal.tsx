import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { X, Upload, ArrowRight, Check, Mail } from 'lucide-react';
import { CreatePiecePayload, TeamMember, WorkspaceSettings } from '../types';
import { validateCorporateEmail } from '../utils/email';
import { compressImageFile } from '../utils/image';
import { addBusinessDays, sanitizeExternalUrl } from '../utils/workflow';

interface NewPieceModalProps {
  mode: 'request_design' | 'standalone_approval' | 'agency_submission';
  activeUser: TeamMember;
  settings: WorkspaceSettings;
  onClose: () => void;
  onSubmit: (payload: CreatePiecePayload) => Promise<void>;
}

export function NewPieceModal({
  mode,
  activeUser,
  settings,
  onClose,
  onSubmit,
}: NewPieceModalProps) {
  const internalApprovers = settings.members.filter((m) => m.role === 'aprovador');
  const agencyProfile = settings.members.find((m) => m.role === 'agencia');
  const primaryApprover = internalApprovers[0]?.id ?? activeUser.id;
  const secondaryApprover = internalApprovers[1]?.id ?? primaryApprover;
  const activeServices = settings.serviceSlas.filter((s) => s.active);
  const initialService = activeServices[0] ?? {
    id: 'default',
    name: 'Arte / Social Media',
    slaDays: 2,
    description: '',
    active: true,
  };

  const defaultRequester =
    mode === 'agency_submission'
      ? agencyProfile?.id ?? activeUser.id
      : activeUser.role === 'aprovador'
        ? activeUser.id
        : primaryApprover;

  const [title, setTitle] = useState('');
  const [format, setFormat] = useState(initialService.name);
  const [channel, setChannel] = useState(settings.channels[0] ?? 'Instagram / Feed');
  const [dimensions, setDimensions] = useState('');
  const [dueDate, setDueDate] = useState(addBusinessDays(initialService.slaDays));
  const [briefing, setBriefing] = useState('');
  const [copyText, setCopyText] = useState('');
  const [firstApprover, setFirstApprover] = useState(
    defaultRequester === primaryApprover || mode === 'agency_submission'
      ? secondaryApprover
      : defaultRequester
  );
  const [finalApprover, setFinalApprover] = useState(primaryApprover);
  const [singleApproverOnly, setSingleApproverOnly] = useState(internalApprovers.length <= 1);
  const [requiresAgencyApproval, setRequiresAgencyApproval] = useState(false);
  const designers = settings.members.filter((m) => m.role === 'design');
  const [assignedDesignId, setAssignedDesignId] = useState<string>('');
  const [fileUrl, setFileUrl] = useState('');
  const [previewImage, setPreviewImage] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [compressingImage, setCompressingImage] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, busy]);

  const modalTitle =
    mode === 'agency_submission'
      ? `Enviar peça da ${settings.agencyShortName} para aprovação`
      : mode === 'standalone_approval'
        ? 'Enviar peça avulsa para aprovação'
        : `Pedir nova peça à ${settings.designTeamName}`;

  const modalSubtitle =
    mode === 'agency_submission'
      ? `A peça entra direto no painel de ${settings.internalSectorName} da ${settings.companyName} com aprovação em sequência.`
      : mode === 'standalone_approval'
        ? 'Suba uma arte já pronta para seguir direto para validação dos aprovadores.'
        : `O pedido entra imediatamente na fila da equipe de ${settings.designTeamName} com protocolo rastreável.`;

  const handleFormatChange = (name: string) => {
    setFormat(name);
    const match = activeServices.find((s) => s.name === name);
    if (match) {
      setDueDate(addBusinessDays(match.slaDays));
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setCompressingImage(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 1600,
        maxHeight: 1600,
        quality: 0.86,
      });
      setPreviewImage(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível processar a imagem.');
    } finally {
      setCompressingImage(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !briefing.trim()) {
      setErrorMsg('Preencha o título da peça e o briefing.');
      return;
    }

    let normalizedRequesterEmail: string | undefined;
    if (requesterEmail.trim()) {
      const check = validateCorporateEmail(
        requesterEmail,
        settings.corporateEmailDomains
      );
      if (!check.valid) {
        setErrorMsg(check.error || 'E-mail corporativo inválido.');
        return;
      }
      normalizedRequesterEmail = check.normalized;
    }

    let safeFileUrl: string | undefined;
    if (fileUrl.trim()) {
      const validated = sanitizeExternalUrl(fileUrl);
      if (!validated) {
        setErrorMsg('Link de referência inválido. Use um endereço iniciando com https:// ou http://.');
        return;
      }
      safeFileUrl = validated;
    }

    const approverIds = singleApproverOnly
      ? [finalApprover]
      : firstApprover === finalApprover
        ? [finalApprover]
        : [firstApprover, finalApprover];

    setErrorMsg('');
    setBusy(true);
    try {
      await onSubmit({
        title,
        format,
        channel,
        dimensions,
        origin: mode === 'agency_submission' ? 'agencia' : 'marketing',
        requesterId: defaultRequester,
        requesterEmail: normalizedRequesterEmail,
        dueDate,
        briefing,
        copyText,
        assignedDesignId: mode === 'request_design' && assignedDesignId ? assignedDesignId : undefined,
        approverIds,
        requiresAgencyApproval: mode === 'agency_submission' ? false : requiresAgencyApproval,
        initialMode: mode,
        fileUrl: safeFileUrl,
        previewImage: previewImage || undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar solicitação.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-piece-title"
    >
      <div className="bg-white w-full max-w-2xl max-h-[92vh] sm:rounded-2xl rounded-t-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h2 id="new-piece-title" className="text-lg font-bold text-slate-900">
              {modalTitle}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{modalSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="Fechar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Título da peça *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Carrossel Instagram – Campanha Regional"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Formato / SLA
              </label>
              <select
                value={format}
                onChange={(e) => handleFormatChange(e.target.value)}
                className="w-full px-3 py-2.5 text-xs font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                {activeServices.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name} ({s.slaDays}d)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Canal</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="w-full px-3 py-2.5 text-xs font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                {settings.channels.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Prazo de entrega
              </label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2.5 text-xs font-medium border border-slate-200 rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Dimensões / Especificação técnica (opcional)
            </label>
            <input
              type="text"
              value={dimensions}
              onChange={(e) => setDimensions(e.target.value)}
              placeholder="Ex: 1080 × 1350 px ou Lona 9 × 3m"
              className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          {mode !== 'agency_submission' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-indigo-600" />
                <span>E-mail corporativo do solicitante para confirmação e entrega (opcional)</span>
              </label>
              <input
                type="email"
                value={requesterEmail}
                onChange={(e) => setRequesterEmail(e.target.value)}
                placeholder={
                  settings.corporateEmailDomains && settings.corporateEmailDomains.length > 0
                    ? `solicitante@${settings.corporateEmailDomains[0]}`
                    : 'solicitante@empresa.com.br'
                }
                className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Briefing e direcionamento *
            </label>
            <textarea
              rows={3}
              required
              value={briefing}
              onChange={(e) => setBriefing(e.target.value)}
              placeholder="Descreva objetivo da peça, público, ofertas e referências obrigatórias..."
              className="w-full px-3.5 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Texto / Copy principal da peça (opcional)
            </label>
            <textarea
              rows={2}
              value={copyText}
              onChange={(e) => setCopyText(e.target.value)}
              placeholder="Headline, CTA ou legenda que deve constar na arte..."
              className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          {/* Sequential approval configurator */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-800">
                Ordem de aprovação em sequência
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={singleApproverOnly}
                  onChange={(e) => setSingleApproverOnly(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                />
                Apenas aprovação final
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!singleApproverOnly && (
                <>
                  <div className="flex-1 min-w-[140px]">
                    <span className="block text-[11px] text-slate-500 mb-1">1º Aprovador</span>
                    <select
                      value={firstApprover}
                      onChange={(e) => setFirstApprover(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg"
                    >
                      {internalApprovers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.shortName} ({m.roleLabel.split('·')[0].trim()})
                        </option>
                      ))}
                    </select>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 mt-4 shrink-0" />
                </>
              )}

              <div className="flex-1 min-w-[140px]">
                <span className="block text-[11px] text-slate-500 mb-1">
                  {singleApproverOnly ? 'Aprovador único' : '2º Aprovador · Final'}
                </span>
                <select
                  value={finalApprover}
                  onChange={(e) => setFinalApprover(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg"
                >
                  {internalApprovers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shortName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {mode === 'request_design' && designers.length > 0 && (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Distribuição na fila de {settings.designTeamName}
                </label>
                <select
                  value={assignedDesignId}
                  onChange={(e) => setAssignedDesignId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg"
                >
                  <option value="">
                    Triagem automática (menor fila no período + produtividade)
                  </option>
                  {designers.map((d) => (
                    <option key={d.id} value={d.id}>
                      Atribuir para {d.shortName} ({d.name})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode !== 'agency_submission' && (
              <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requiresAgencyApproval}
                  onChange={(e) => setRequiresAgencyApproval(e.target.checked)}
                  className="rounded border-slate-300 text-violet-600 focus:ring-violet-600"
                />
                <span>
                  Enviar também para validação final da {settings.agencyName} após aprovação
                </span>
              </label>
            )}
          </div>

          {/* Attachment / Artwork preview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Link de referência ou arquivo (opcional)
              </label>
              <input
                type="url"
                value={fileUrl}
                onChange={(e) => setFileUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mode === 'request_design' ? 'Imagem de referência' : 'Imagem da peça *'}
              </label>
              <label className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-dashed border-slate-300 rounded-xl cursor-pointer hover:border-indigo-500 text-xs text-slate-600">
                <span className="truncate">
                  {compressingImage
                    ? 'Otimizando imagem...'
                    : previewImage
                      ? 'Imagem carregada com sucesso'
                      : 'Selecionar imagem (JPG/PNG)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={compressingImage}
                  onChange={handleFileChange}
                  className="sr-only"
                />
                {previewImage ? (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <Upload className="w-4 h-4 text-indigo-600 shrink-0" />
                )}
              </label>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-xl"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || compressingImage}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {busy
                ? 'Enviando...'
                : mode === 'agency_submission'
                  ? `Enviar para ${settings.companyName}`
                  : mode === 'standalone_approval'
                    ? 'Enviar para aprovação'
                    : `Enviar pedido à ${settings.designTeamName}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
