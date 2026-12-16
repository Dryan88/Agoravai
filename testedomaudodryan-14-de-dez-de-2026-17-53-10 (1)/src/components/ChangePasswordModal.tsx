import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, X } from 'lucide-react';
import type { TeamMember } from '../types';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateNewPassword,
} from '../utils/passwordPolicy';
import { PasswordStrengthIndicator } from './PasswordStrengthIndicator';

interface ChangePasswordModalProps {
  member: TeamMember;
  forced?: boolean;
  onClose?: () => void;
  onChangePassword: (currentPassword: string | undefined, newPassword: string) => Promise<void>;
}

export function ChangePasswordModal({
  member,
  forced = false,
  onClose,
  onChangePassword,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [newPwdFocused, setNewPwdFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (forced || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [forced, onClose, saving]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!forced && !currentPassword) {
      setErrorMsg('Informe sua senha atual.');
      return;
    }
    const pwdCheck = validateNewPassword(newPassword, {
      username: member.username || member.shortName,
    });
    if (!pwdCheck.valid) {
      setErrorMsg(pwdCheck.error || 'A nova senha não atende aos critérios de segurança.');
      return;
    }
    if (!forced && currentPassword === newPassword) {
      setErrorMsg('A nova senha deve ser diferente da senha atual.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('As novas senhas não coincidem.');
      return;
    }

    setSaving(true);
    try {
      await onChangePassword(forced ? undefined : currentPassword, newPassword);
      onClose?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao atualizar a senha.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-pwd-title"
    >
      <div className="bg-white w-full max-w-md rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            <h3 id="change-pwd-title" className="font-display text-base font-bold text-slate-900">
              {forced ? 'Defina sua nova senha pessoal' : 'Alterar minha senha'}
            </h3>
          </div>
          {!forced && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"
              aria-label="Fechar modal de senha"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {forced && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Olá, <strong>{member.shortName}</strong>! O administrador solicitou que você defina uma nova senha pessoal antes de continuar.
              </span>
            </div>
          )}

          {!forced && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Senha atual
              </label>
              <input
                type={showPwd ? 'text' : 'password'}
                required
                maxLength={128}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">
                Nova senha
                {(newPwdFocused || newPassword.length > 0) && (
                  <span className="font-normal text-slate-500">
                    {' '}({PASSWORD_MIN_LENGTH} a {PASSWORD_MAX_LENGTH} caracteres)
                  </span>
                )}
              </label>
              {(newPwdFocused || newPassword.length > 0) && (
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    newPassword.length >= PASSWORD_MAX_LENGTH
                      ? 'text-rose-600 font-semibold'
                      : newPassword.length >= 56
                        ? 'text-amber-600'
                        : 'text-slate-400'
                  }`}
                >
                  {newPassword.length}/{PASSWORD_MAX_LENGTH}
                </span>
              )}
            </div>
            <div className="relative">
              <input
                type={showPwd ? 'text' : 'password'}
                required
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
                value={newPassword}
                onFocus={() => setNewPwdFocused(true)}
                onBlur={() => setNewPwdFocused(false)}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              <button
                type="button"
                onClick={() => setShowPwd((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label={showPwd ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <PasswordStrengthIndicator
              password={newPassword}
              username={member.username || member.shortName}
              visible={newPwdFocused || newPassword.length > 0}
              compact
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Confirmar nova senha
            </label>
            <input
              type={showPwd ? 'text' : 'password'}
              required
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            {!forced && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200"
              >
                Cancelar
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar nova senha'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
