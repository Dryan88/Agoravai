import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ImagePlus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DEFAULT_HERO_BANNERS } from '../constants';
import { HeroBannerSlide, WorkspaceSettings } from '../types';
import { compressImageFile } from '../utils/image';

interface HeroBannerEditorModalProps {
  settings: WorkspaceSettings;
  onClose: () => void;
  onSaveSettings: (next: WorkspaceSettings) => Promise<void>;
}

export function HeroBannerEditorModal({
  settings,
  onClose,
  onSaveSettings,
}: HeroBannerEditorModalProps) {
  const [slides, setSlides] = useState<HeroBannerSlide[]>(() =>
    structuredClone(settings.heroBanners || DEFAULT_HERO_BANNERS)
  );
  const [intervalSec, setIntervalSec] = useState<number>(
    settings.heroBannerIntervalSec ?? 6
  );
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving]);

  const handleUploadSlides = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setErrorMsg('');
    setUploading(true);
    try {
      const remainingSlots = Math.max(0, 12 - slides.length);
      const selected = files.slice(0, remainingSlots);
      const created: HeroBannerSlide[] = [];

      for (const file of selected) {
        const compressed = await compressImageFile(file, {
          maxWidth: 1600,
          maxHeight: 900,
          quality: 0.84,
          squareCrop: false,
        });
        created.push({
          id: `banner-${Date.now().toString(36)}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          title: file.name.replace(/\.[^/.]+$/, '').slice(0, 40),
          imageDataUrl: compressed,
        });
      }

      if (files.length > remainingSlots) {
        setErrorMsg('Limite máximo de 12 imagens no carrossel atingido.');
      }
      setSlides((prev) => [...prev, ...created]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao processar imagens do banner.'
      );
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const moveSlide = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= slides.length) return;
    setSlides((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);
    try {
      await onSaveSettings({
        ...settings,
        heroBanners: slides,
        heroBannerIntervalSec: intervalSec,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar banners.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="banner-editor-title"
      >
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white w-full max-w-3xl max-h-[92vh] sm:rounded-3xl rounded-t-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h2
                id="banner-editor-title"
                className="font-display text-lg font-bold text-slate-900"
              >
                Imagens de Fundo do Banner Inicial (Rotativo)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Envie as artes do seu layout em sequência. Os botões do painel permanecem fixos enquanto o fundo alterna automaticamente.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100"
              aria-label="Fechar editor de banners"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
            {/* Upload + Interval toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer transition-colors">
                  <Upload className="w-4 h-4" />
                  <span>
                    {uploading
                      ? 'Otimizando imagens...'
                      : 'Adicionar imagens do banner (1 ou várias)'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleUploadSlides}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setSlides(structuredClone(DEFAULT_HERO_BANNERS))}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar padrões
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <span>Trocar fundo a cada:</span>
                <select
                  value={intervalSec}
                  onChange={(e) => setIntervalSec(Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs font-bold bg-white border border-slate-200 rounded-xl"
                >
                  <option value={4}>4 segundos</option>
                  <option value={6}>6 segundos</option>
                  <option value={8}>8 segundos</option>
                  <option value={12}>12 segundos</option>
                  <option value={20}>20 segundos</option>
                </select>
              </label>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                {errorMsg}
              </div>
            )}

            {slides.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
                <ImagePlus className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">
                  Nenhuma imagem no carrossel
                </p>
                <p className="text-xs text-slate-500">
                  Sem imagens, o banner exibe o degradê padrão da marca. Clique em &ldquo;Adicionar imagens do banner&rdquo; acima para enviar seu layout.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {slides.map((slide, idx) => (
                  <div
                    key={slide.id}
                    className="p-3 rounded-2xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center gap-3.5"
                  >
                    <div className="w-full sm:w-44 h-24 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0 relative">
                      <img
                        src={slide.imageDataUrl}
                        alt={slide.title || `Banner ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-slate-950/75 text-white text-[10px] font-mono font-bold tabular-nums">
                        {idx + 1}º
                      </span>
                    </div>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <label className="block text-[11px] font-semibold text-slate-500">
                        Legenda discreta do slide (opcional)
                      </label>
                      <input
                        type="text"
                        value={slide.title || ''}
                        onChange={(e) =>
                          setSlides((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, title: e.target.value } : item
                            )
                          )
                        }
                        placeholder={`Ex: Campanha ${idx + 1} · Comunicação`}
                        className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSlide(idx, -1)}
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                        title="Mover para antes"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === slides.length - 1}
                        onClick={() => moveSlide(idx, 1)}
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                        title="Mover para depois"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSlides((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Remover imagem"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || uploading}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                {saving ? 'Salvando...' : 'Salvar fundo rotativo'}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
