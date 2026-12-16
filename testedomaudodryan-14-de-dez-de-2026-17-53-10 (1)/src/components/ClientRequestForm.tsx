import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Mail,
  Megaphone,
  Send,
  Upload,
} from 'lucide-react';
import { CreatePiecePayload, Piece, PublicFormConfig, WorkspaceSettings } from '../types';
import { validateCorporateEmail } from '../utils/email';
import { compressImageFile } from '../utils/image';
import { addBusinessDays, formatShortDate, sanitizeExternalUrl } from '../utils/workflow';
import { ZaazLogo } from './ZaazLogo';

interface ClientRequestFormProps {
  settings: WorkspaceSettings | PublicFormConfig;
  isPreview?: boolean;
  onExitPreview?: () => void;
  onSubmitPiece: (payload: CreatePiecePayload) => Promise<Piece>;
}

export function ClientRequestForm({
  settings,
  isPreview = false,
  onExitPreview,
  onSubmitPiece,
}: ClientRequestFormProps) {
  const activeServices = useMemo(
    () => settings.serviceSlas.filter((s) => s.active),
    [settings.serviceSlas]
  );

  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    activeServices[0]?.id ?? ''
  );
  const selectedService = useMemo(
    () =>
      activeServices.find((s) => s.id === selectedServiceId) ??
      activeServices[0] ?? {
        id: 'default',
        name: 'Arte / Social Media',
        slaDays: 2,
        description: '',
        active: true,
      },
    [activeServices, selectedServiceId]
  );

  const recommendedDueDate = useMemo(
    () => addBusinessDays(selectedService.slaDays),
    [selectedService.slaDays]
  );

  const [requesterCustomName, setRequesterCustomName] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [clientDepartment, setClientDepartment] = useState(
    settings.clientDepartments[0] ?? 'Comercial / Vendas'
  );
  const [channel, setChannel] = useState(settings.channels[0] ?? 'Instagram / Feed');
  const [title, setTitle] = useState('');
  const [dimensions, setDimensions] = useState('');
  const [briefing, setBriefing] = useState('');
  const [copyText, setCopyText] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [previewImage, setPreviewImage] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);
  const [customDueDate, setCustomDueDate] = useState(recommendedDueDate);
  const [urgencyReason, setUrgencyReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [compressingImage, setCompressingImage] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedPiece, setSubmittedPiece] = useState<Piece | null>(null);
  const [emailSentStatus, setEmailSentStatus] = useState<'pending' | 'sent'>('pending');

  const userTouchedService = useRef(false);
  const userTouchedDepartment = useRef(false);
  const userTouchedChannel = useRef(false);

  useEffect(() => {
    if (!userTouchedService.current && activeServices.length > 0) {
      const stillValid = activeServices.some((s) => s.id === selectedServiceId);
      if (!selectedServiceId || !stillValid) {
        const first = activeServices[0];
        setSelectedServiceId(first.id);
        if (!isUrgent) {
          setCustomDueDate(addBusinessDays(first.slaDays));
        }
      }
    }
  }, [activeServices, selectedServiceId, isUrgent]);

  useEffect(() => {
    if (!userTouchedDepartment.current && settings.clientDepartments.length > 0) {
      if (!settings.clientDepartments.includes(clientDepartment)) {
        setClientDepartment(settings.clientDepartments[0]);
      }
    }
  }, [settings.clientDepartments, clientDepartment]);

  useEffect(() => {
    if (!userTouchedChannel.current && settings.channels.length > 0) {
      if (!settings.channels.includes(channel)) {
        setChannel(settings.channels[0]);
      }
    }
  }, [settings.channels, channel]);

  useEffect(() => {
    if (!submittedPiece?.id || !submittedPiece?.protocol) return;
    const alreadyLogged = Boolean(
      submittedPiece.emailLogs?.some((log) => log.type === 'confirmation')
    );
    if (alreadyLogged) {
      setEmailSentStatus('sent');
      return;
    }

    setEmailSentStatus('pending');
    let cancelled = false;
    let attempts = 0;

    const checkStatus = async () => {
      attempts += 1;
      try {
        const res = await fetch(
          `/api/public/pieces/${encodeURIComponent(
            submittedPiece.id
          )}/receipt?protocol=${encodeURIComponent(submittedPiece.protocol)}`
        );
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { emailConfirmed?: boolean };
          if (data.emailConfirmed) {
            setEmailSentStatus('sent');
            return true;
          }
        }
      } catch {
        // ignore transient errors
      }
      return false;
    };

    const timer = window.setInterval(() => {
      if (cancelled || attempts >= 8) {
        window.clearInterval(timer);
        return;
      }
      void checkStatus().then((done) => {
        if (done) window.clearInterval(timer);
      });
    }, 1200);

    void checkStatus().then((done) => {
      if (done) window.clearInterval(timer);
    });

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [submittedPiece]);

  const handleServiceChange = (id: string) => {
    userTouchedService.current = true;
    setSelectedServiceId(id);
    const found = activeServices.find((s) => s.id === id);
    if (found && !isUrgent) {
      setCustomDueDate(addBusinessDays(found.slaDays));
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
    if (!requesterCustomName.trim() || !title.trim() || !briefing.trim()) {
      setErrorMsg('Preencha seu nome, o título da solicitação e o briefing.');
      return;
    }
    if (isUrgent && !urgencyReason.trim()) {
      setErrorMsg('Informe o motivo da urgência para solicitar prazo abaixo do padrão.');
      return;
    }

    const emailCheck = validateCorporateEmail(
      requesterEmail,
      settings.corporateEmailDomains
    );
    if (!emailCheck.valid) {
      setErrorMsg(emailCheck.error || 'Informe um e-mail corporativo válido.');
      return;
    }

    let safeFileUrl: string | undefined;
    if (fileUrl.trim()) {
      const validated = sanitizeExternalUrl(fileUrl);
      if (!validated) {
        setErrorMsg('Link de material/referência inválido. Use um endereço iniciando com https:// ou http://.');
        return;
      }
      safeFileUrl = validated;
    }

    const finalDueDate = isUrgent ? customDueDate : recommendedDueDate;
    setErrorMsg('');
    setSubmitting(true);
    try {
      const created = await onSubmitPiece({
        title: title.trim(),
        format: selectedService.name,
        channel,
        dimensions: dimensions.trim() || undefined,
        origin: 'marketing',
        requesterId: 'cliente_interno',
        requesterCustomName: requesterCustomName.trim(),
        requesterEmail: emailCheck.normalized,
        clientDepartment,
        isUrgent,
        urgencyReason: isUrgent ? urgencyReason.trim() : undefined,
        dueDate: finalDueDate,
        briefing: briefing.trim(),
        copyText: copyText.trim() || undefined,
        approverIds: settings.defaultExternalApproverIds,
        requiresAgencyApproval: false,
        initialMode: 'client_portal',
        fileUrl: safeFileUrl,
        previewImage: previewImage || undefined,
      });
      setSubmittedPiece(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao enviar solicitação.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setSubmittedPiece(null);
    setEmailSentStatus('pending');
    setTitle('');
    setDimensions('');
    setBriefing('');
    setCopyText('');
    setFileUrl('');
    setPreviewImage('');
    setIsUrgent(false);
    setUrgencyReason('');
    setCustomDueDate(recommendedDueDate);
  };

  return (
    <div
      style={{ backgroundColor: 'var(--app-bg)', color: 'var(--body-color)' }}
      className="min-h-screen flex flex-col"
    >
      {/* Top Bar */}
      <header
        style={{
          backgroundColor: 'var(--header-bg-solid)',
          borderColor: 'var(--card-border)',
        }}
        className="border-b px-4 sm:px-8 py-4"
      >
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ZaazLogo
              wordmark={settings.brandWordmark}
              primaryColor={settings.brandPrimaryColor}
              accentColor={settings.brandAccentColor}
              logoDataUrl={settings.logoDataUrl}
            />
            <span className="hidden sm:inline text-xs text-slate-400">·</span>
            <span className="hidden sm:inline text-xs font-medium text-slate-600">
              {settings.companyName} · {settings.internalSectorName}
            </span>
          </div>

          {isPreview && onExitPreview && (
            <button
              type="button"
              onClick={onExitPreview}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar ao painel
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 py-6 sm:py-10">
        <div className="max-w-3xl mx-auto space-y-6">
          {/* Header Hero Card */}
          <div
            style={{
              background: `linear-gradient(120deg, ${settings.brandPrimaryColor}, ${settings.brandPrimaryColor}DD)`,
            }}
            className="rounded-2xl p-6 text-white shadow-sm"
          >
            <p className="text-xs font-semibold text-white/80 mb-1">
              {settings.companyName} · Portal de Atendimento Interno
            </p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {settings.formTitle}
            </h1>
            <p className="text-xs sm:text-sm text-white/85 mt-2 leading-relaxed max-w-2xl">
              {settings.formDescription}
            </p>
          </div>

          {/* Optional ADM Communication Banner for Requesters */}
          {(settings.formBannerImageUrl ||
            settings.formBannerTitle ||
            settings.formBannerMessage) && (
            <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
              {settings.formBannerImageUrl && (
                <div className="bg-slate-50 border-b border-slate-100">
                  <img
                    src={settings.formBannerImageUrl}
                    alt={
                      settings.formBannerTitle ||
                      `Comunicado de ${settings.internalSectorName}`
                    }
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[340px] object-contain mx-auto block"
                  />
                </div>
              )}
              {(settings.formBannerTitle || settings.formBannerMessage) && (
                <div className="p-4 sm:p-5 flex items-start gap-3">
                  <div
                    style={{
                      backgroundColor: `${settings.brandPrimaryColor}15`,
                      color: settings.brandPrimaryColor,
                    }}
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                  >
                    <Megaphone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    {settings.formBannerTitle && (
                      <h2 className="text-sm font-bold text-slate-900">
                        {settings.formBannerTitle}
                      </h2>
                    )}
                    {settings.formBannerMessage && (
                      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                        {settings.formBannerMessage}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {submittedPiece ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Solicitação registrada com sucesso!
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Sua demanda foi recebida pelo setor de {settings.internalSectorName}. Guarde o número de protocolo abaixo para acompanhamento.
                </p>
              </div>

              <div className="max-w-md mx-auto bg-slate-50 border border-slate-200 rounded-xl p-4 text-left space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                  <span className="text-slate-500 font-semibold">Número do protocolo</span>
                  <span className="font-mono font-bold text-indigo-700 tabular-nums text-sm">
                    #{submittedPiece.number} · {submittedPiece.protocol}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Peça solicitada</span>
                  <span className="font-semibold text-slate-900 text-right truncate max-w-[230px]">
                    {submittedPiece.title}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Tipo de material</span>
                  <span className="font-semibold text-slate-800 text-right">
                    {submittedPiece.format}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Canal</span>
                  <span className="font-semibold text-slate-800 text-right">
                    {submittedPiece.channel}
                  </span>
                </div>
                {submittedPiece.dimensions && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Dimensões / Formato</span>
                    <span className="font-semibold text-slate-800 text-right">
                      {submittedPiece.dimensions}
                    </span>
                  </div>
                )}
                {submittedPiece.clientDepartment && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Setor solicitante</span>
                    <span className="font-semibold text-slate-900 text-right">
                      {submittedPiece.clientDepartment}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Previsão de entrega</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {formatShortDate(submittedPiece.dueDate)}
                    {submittedPiece.isUrgent ? ' (Urgente)' : ''}
                  </span>
                </div>
                {submittedPiece.requesterEmail && (
                  <div className="pt-2.5 border-t border-slate-200/80 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">E-mail corporativo</span>
                      <span className="font-mono font-semibold text-emerald-700 truncate">
                        {submittedPiece.requesterEmail}
                      </span>
                    </div>
                    <p
                      className={`text-[11px] leading-relaxed font-medium ${
                        emailSentStatus === 'sent'
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {emailSentStatus === 'sent'
                        ? 'Confirmação automática com o resumo e o número do protocolo enviada para o seu e-mail corporativo.'
                        : `A confirmação automática com o protocolo e, ao final, a peça concluída serão encaminhadas pela ${settings.internalSectorName} para este e-mail corporativo.`}
                    </p>
                  </div>
                )}
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors"
                >
                  Enviar nova solicitação
                </button>
                {isPreview && onExitPreview && (
                  <button
                    type="button"
                    onClick={onExitPreview}
                    className="px-5 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                  >
                    Ver solicitação no painel
                  </button>
                )}
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 space-y-5"
            >
              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Step 1: Requester info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Seu nome *
                  </label>
                  <input
                    type="text"
                    required
                    value={requesterCustomName}
                    onChange={(e) => setRequesterCustomName(e.target.value)}
                    placeholder="Ex: Ana Paula Silva"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Seu setor / área (cliente interno) *
                  </label>
                  <select
                    value={clientDepartment}
                    onChange={(e) => {
                      userTouchedDepartment.current = true;
                      setClientDepartment(e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  >
                    {settings.clientDepartments.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-indigo-600" />
                    <span>E-mail corporativo para confirmação e entrega da peça *</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={requesterEmail}
                    onChange={(e) => setRequesterEmail(e.target.value)}
                    placeholder={
                      settings.corporateEmailDomains && settings.corporateEmailDomains.length > 0
                        ? `seunome@${settings.corporateEmailDomains[0]}`
                        : 'seunome@suaempresa.com.br'
                    }
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    {settings.corporateEmailDomains && settings.corporateEmailDomains.length > 0
                      ? `Somente e-mails corporativos (${settings.corporateEmailDomains
                          .map((d) => `@${d}`)
                          .join(', ')}). O número do protocolo, o prazo e a peça concluída serão enviados para este endereço.`
                      : 'Informe seu e-mail institucional corporativo (não aceita e-mails pessoais como Gmail/Hotmail). Você receberá o protocolo, o prazo e a peça concluída neste endereço.'}
                  </p>
                </div>
              </div>

              {/* Step 2: Service type & SLA display */}
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Tipo de material &amp; prazo de atendimento *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activeServices.map((srv) => {
                    const selected = srv.id === selectedService.id;
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        onClick={() => handleServiceChange(srv.id)}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          selected
                            ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {srv.name}
                          </span>
                          <span className="text-[11px] font-mono font-semibold text-indigo-700 bg-indigo-100/80 px-2 py-0.5 rounded-md tabular-nums shrink-0">
                            {srv.slaDays === 0
                              ? 'Mesmo dia'
                              : `${srv.slaDays} ${srv.slaDays === 1 ? 'dia útil' : 'dias úteis'}`}
                          </span>
                        </div>
                        {srv.description && (
                          <p className="text-[11px] text-slate-500 mt-1">
                            {srv.description}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Calculated SLA & Optional Urgency */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-800">
                    <CalendarClock className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>
                      Prazo calculado pelo SLA padrão:{' '}
                      <strong className="font-mono tabular-nums">
                        {formatShortDate(recommendedDueDate)}
                      </strong>{' '}
                      ({selectedService.slaDays}{' '}
                      {selectedService.slaDays === 1 ? 'dia útil' : 'dias úteis'})
                    </span>
                  </div>

                  {settings.allowUrgentRequests && (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUrgent}
                        onChange={(e) => {
                          setIsUrgent(e.target.checked);
                          if (!e.target.checked) {
                            setCustomDueDate(recommendedDueDate);
                          }
                        }}
                        className="rounded border-slate-300 text-rose-600 focus:ring-rose-600"
                      />
                      <span>Solicitar urgência</span>
                    </label>
                  )}
                </div>

                {isUrgent && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <label className="block text-[11px] font-semibold text-rose-700 mb-1">
                        Data desejada
                      </label>
                      <input
                        type="date"
                        required
                        value={customDueDate}
                        onChange={(e) => setCustomDueDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-rose-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-rose-700 mb-1">
                        Justificativa da urgência *
                      </label>
                      <input
                        type="text"
                        required
                        value={urgencyReason}
                        onChange={(e) => setUrgencyReason(e.target.value)}
                        placeholder="Ex: Ação comercial extraordinária aprovada pela diretoria..."
                        className="w-full px-3 py-2 text-xs bg-white border border-rose-300 rounded-lg"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Piece details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Título da solicitação *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Comunicado interno – Campanha de Saúde"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Canal / Onde será utilizado
                  </label>
                  <select
                    value={channel}
                    onChange={(e) => {
                      userTouchedChannel.current = true;
                      setChannel(e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  >
                    {settings.channels.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Dimensões / Formato específico (opcional)
                </label>
                <input
                  type="text"
                  value={dimensions}
                  onChange={(e) => setDimensions(e.target.value)}
                  placeholder="Ex: A4 para mural, 1080x1080 px, TV corporativa..."
                  className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Briefing completo (objetivo, público e informações obrigatórias) *
                </label>
                <textarea
                  rows={4}
                  required
                  value={briefing}
                  onChange={(e) => setBriefing(e.target.value)}
                  placeholder="Conte o que precisa ser comunicado, datas, horários, regras ou links..."
                  className="w-full px-3.5 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Texto / Copy que deve aparecer na peça (opcional)
                </label>
                <textarea
                  rows={2}
                  value={copyText}
                  onChange={(e) => setCopyText(e.target.value)}
                  placeholder="Escreva exatamente o texto ou chamada desejada..."
                  className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Link de material/referência (opcional)
                  </label>
                  <input
                    type="url"
                    value={fileUrl}
                    onChange={(e) => setFileUrl(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Anexar imagem de referência (opcional)
                  </label>
                  <label className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-dashed border-slate-300 rounded-xl cursor-pointer hover:border-indigo-500 text-xs text-slate-600">
                    <span className="truncate">
                      {compressingImage
                        ? 'Otimizando imagem...'
                        : previewImage
                          ? 'Imagem anexada'
                          : 'Selecionar imagem (JPG/PNG)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={compressingImage}
                      onChange={handleFileChange}
                      className="sr-only"
                    />
                    <Upload className="w-4 h-4 text-indigo-600 shrink-0" />
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  Entrega prevista:{' '}
                  <strong className="text-slate-800 tabular-nums">
                    {formatShortDate(isUrgent ? customDueDate : recommendedDueDate)}
                  </strong>
                </span>

                <button
                  type="submit"
                  disabled={submitting || compressingImage}
                  style={{ backgroundColor: settings.brandPrimaryColor }}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 text-xs font-bold text-white rounded-xl hover:opacity-95 transition-opacity disabled:opacity-50 whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  {submitting ? 'Enviando solicitação...' : 'Enviar solicitação'}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
