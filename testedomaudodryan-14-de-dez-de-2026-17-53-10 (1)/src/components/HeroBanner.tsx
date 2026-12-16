import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  ImagePlus,
  Link2,
  Mail,
  Plus,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { HeroBannerSlide, Piece, TeamMember, WorkspaceSettings } from '../types';

interface HeroBannerProps {
  activeUser: TeamMember;
  settings: WorkspaceSettings;
  pieces?: Piece[];
  myPendingCount: number;
  onlyMyPending: boolean;
  canSeePanel: boolean;
  canCreateInternal: boolean;
  canSubmitAgency: boolean;
  canUseClientFormLink: boolean;
  isAdm: boolean;
  sseConnected?: boolean;
  onTogglePending: () => void;
  onOpenNewModal: (
    mode: 'request_design' | 'standalone_approval' | 'agency_submission'
  ) => void;
  onPreviewForm: () => void;
  onEditMyAvatar?: () => void;
  onOpenBannerEditor: () => void;
  onSelectPiece?: (piece: Piece) => void;
}

export function HeroBanner({
  activeUser,
  settings,
  myPendingCount,
  onlyMyPending,
  canSeePanel,
  canCreateInternal,
  canSubmitAgency,
  canUseClientFormLink,
  isAdm,
  onTogglePending,
  onOpenNewModal,
  onPreviewForm,
  onOpenBannerEditor,
}: HeroBannerProps) {
  const customSlides: HeroBannerSlide[] = (settings.heroBanners || []).filter(
    (s) => Boolean(s.imageDataUrl) && s.imageDataUrl.startsWith('data:image/')
  );
  const intervalMs = Math.max(3, settings.heroBannerIntervalSec ?? 6) * 1000;

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [failedSlides, setFailedSlides] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (activeIndex >= customSlides.length && customSlides.length > 0) {
      setActiveIndex(0);
    }
  }, [customSlides.length, activeIndex]);

  useEffect(() => {
    if (customSlides.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % customSlides.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [customSlides.length, intervalMs, paused]);

  const currentSlide = customSlides[activeIndex];
  const hasCustomImage =
    Boolean(currentSlide?.imageDataUrl) && !failedSlides[currentSlide.id];

  return (
    <section
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      style={{
        background:
          'linear-gradient(135deg, #005D43 0%, #006B4E 55%, #027A59 100%)',
      }}
      className="relative rounded-[22px] text-white shadow-[0_14px_34px_-12px_rgba(0,104,77,0.34)] min-h-[212px] sm:min-h-[228px] px-6 sm:px-9 py-6 sm:py-7 flex flex-col justify-between overflow-hidden"
    >
      {/* Decorative Organic Green Ribbon Curves matching the Home template */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1100 320"
        preserveAspectRatio="xMaxYMid slice"
        className="absolute inset-0 w-full h-full pointer-events-none select-none"
      >
        <path
          d="M610,-40 C610,165 795,215 885,-40 L835,-40 C765,140 665,115 665,-40 Z"
          fill="#108862"
          fillOpacity="0.65"
        />
        <path
          d="M575,-35 C585,220 865,280 950,-35 L895,-35 C830,185 655,150 645,-35 Z"
          fill="#15986D"
          fillOpacity="0.45"
        />
        <path
          d="M875,-30 C835,125 910,255 1030,350 L1140,350 L1140,-30 Z"
          fill="#26B17F"
          fillOpacity="0.42"
        />
      </svg>

      {/* Optional User-Uploaded Custom Banner Slide */}
      <AnimatePresence mode="sync" initial={false}>
        {hasCustomImage && currentSlide && (
          <motion.div
            key={currentSlide.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
            className="absolute inset-0 pointer-events-none"
            aria-hidden="true"
          >
            <img
              src={currentSlide.imageDataUrl}
              alt={currentSlide.title || 'Banner do painel'}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedSlides((prev) => ({ ...prev, [currentSlide.id]: true }))
              }
              className="w-full h-full object-cover object-center opacity-35"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#005D43]/95 via-[#006B4E]/80 to-[#005D43]/55" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Row: Sector Pill + Optional ADM Banner Controls */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full border border-white/25 bg-white/10 backdrop-blur-xs text-xs font-medium text-white">
          <Mail className="w-3.5 h-3.5 text-white/90 shrink-0" />
          <span>Comunicação &amp; {settings.internalSectorName}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {customSlides.length > 1 && (
            <div className="hidden sm:flex items-center gap-1 bg-black/20 backdrop-blur-xs rounded-full px-1.5 py-1 border border-white/15">
              <button
                type="button"
                onClick={() =>
                  setActiveIndex(
                    (prev) => (prev - 1 + customSlides.length) % customSlides.length
                  )
                }
                className="p-1 rounded-full text-white/80 hover:text-white"
                aria-label="Banner anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setActiveIndex((prev) => (prev + 1) % customSlides.length)
                }
                className="p-1 rounded-full text-white/80 hover:text-white"
                aria-label="Próximo banner"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isAdm && (
            <button
              type="button"
              onClick={onOpenBannerEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white/90 border border-white/20 backdrop-blur-xs whitespace-nowrap"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Personalizar fundo</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content: Greeting + Subtitle + Clean CTAs */}
      <div className="relative z-10 mt-4 space-y-4 max-w-2xl">
        <div className="space-y-1.5">
          <h2 className="font-display text-3xl sm:text-4xl xl:text-[42px] font-extrabold tracking-tight text-white leading-tight">
            Olá, {activeUser.shortName}!
          </h2>
          <p className="text-sm text-white/85 leading-relaxed max-w-[490px]">
            Revise materiais, solicite ajustes e acompanhe suas aprovações em um só lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canCreateInternal && (
            <>
              <button
                type="button"
                onClick={() => onOpenNewModal('request_design')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-white text-[#00684D] hover:bg-emerald-50 shadow-sm whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Nova solicitação</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenNewModal('standalone_approval')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/25 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Enviar peça avulsa</span>
              </button>
            </>
          )}

          {activeUser.role === 'agencia' && canSubmitAgency && (
            <button
              type="button"
              onClick={() => onOpenNewModal('agency_submission')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-white text-[#00684D] hover:bg-emerald-50 shadow-sm whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Enviar peça da {settings.agencyShortName}</span>
            </button>
          )}

          {canSeePanel && (
            <button
              type="button"
              onClick={onTogglePending}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border whitespace-nowrap ${
                onlyMyPending
                  ? 'bg-slate-950/90 text-white border-white/40'
                  : 'bg-white/10 hover:bg-white/20 text-white border-white/30'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{onlyMyPending ? 'Mostrando pendências' : 'Ver pendências'}</span>
              {myPendingCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-white text-[#00684D] text-[10px] font-bold font-mono tabular-nums">
                  {myPendingCount}
                </span>
              )}
            </button>
          )}

          {canUseClientFormLink && (
            <button
              type="button"
              onClick={onPreviewForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium bg-white/10 hover:bg-white/20 text-white/95 border border-white/20 whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Formulário clientes</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
