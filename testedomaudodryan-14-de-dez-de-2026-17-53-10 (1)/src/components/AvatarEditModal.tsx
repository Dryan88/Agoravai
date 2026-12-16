import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Check, Trash2, Upload, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { TeamMember } from '../types';
import { compressImageFile } from '../utils/image';
import { MemberAvatar } from './MemberAvatar';

interface AvatarEditModalProps {
  member: TeamMember;
  onClose: () => void;
  onSaveAvatar: (memberId: string, avatarUrl?: string) => Promise<void>;
}

export function AvatarEditModal({
  member,
  onClose,
  onSaveAvatar,
}: AvatarEditModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string>(member.avatarUrl || '');
  const [processing, setProcessing] = useState(false);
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

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setProcessing(true);
    try {
      const cropped = await compressImageFile(file, {
        maxWidth: 360,
        maxHeight: 360,
        quality: 0.88,
        squareCrop: true,
      });
      setPreviewUrl(cropped);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível processar a foto.'
      );
    } finally {
      setProcessing(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);
    try {
      await onSaveAvatar(member.id, previewUrl.trim() || undefined);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível salvar sua foto.'
      );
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
        aria-labelledby="avatar-modal-title"
      >
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white w-full max-w-md sm:rounded-3xl rounded-t-3xl shadow-2xl border border-slate-200 overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2
                id="avatar-modal-title"
                className="font-display text-lg font-bold text-slate-900"
              >
                Foto de perfil · {member.shortName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Sua foto aparece no cabeçalho, nos filtros e nas aprovações do painel.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors"
              aria-label="Fechar janela de foto de perfil"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            <div className="flex flex-col items-center gap-4">
              <div className="relative">
                <MemberAvatar
                  member={{
                    ...member,
                    avatarUrl: previewUrl || undefined,
                  }}
                  size="xl"
                  ringClassName="ring-4 ring-slate-100 shadow-md"
                />
                <label
                  htmlFor="self-avatar-upload"
                  className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-md cursor-pointer hover:bg-slate-800 transition-colors"
                  title="Escolher foto"
                >
                  <Camera className="w-4 h-4" />
                </label>
              </div>

              <div className="text-center">
                <p className="text-sm font-bold text-slate-900">{member.name}</p>
                <p className="text-xs text-slate-500">{member.roleLabel}</p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <label
                  htmlFor="self-avatar-upload"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {processing
                      ? 'Ajustando foto...'
                      : previewUrl
                        ? 'Trocar foto do rosto'
                        : 'Enviar minha foto'}
                  </span>
                </label>
                <input
                  id="self-avatar-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="sr-only"
                />

                {previewUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewUrl('')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Usar inicial
                  </button>
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                {errorMsg}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || processing}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                {saving ? 'Salvando...' : 'Salvar foto'}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
