import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  Globe,
  KeyRound,
  Layers,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { AuthBootstrapStatus, TeamMember, WorkspaceSettings } from '../types';
import { getShareableOrigin, sanitizeExternalUrl } from '../utils/workflow';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateNewPassword,
} from '../utils/passwordPolicy';
import { PasswordStrengthIndicator } from './PasswordStrengthIndicator';

interface LoginViewProps {
  status: AuthBootstrapStatus;
  portalHint: 'agencia' | 'design' | null;
  formUrl: string;
  cloudSyncing?: boolean;
  onGoogleCloudLogin?: () => Promise<void>;
  onAuthenticated: (payload: {
    token: string;
    member: TeamMember;
    settings: WorkspaceSettings;
    mustChangePassword?: boolean;
  }) => void;
  onOpenClientForm: () => void;
}

type AuthMode = 'login' | 'reset';

const HERO_HIGHLIGHTS = [
  'Revisões organizadas',
  'Status em tempo real',
  'Decisões em um só lugar',
] as const;

export function LoginView({
  status,
  portalHint,
  formUrl,
  cloudSyncing = false,
  onGoogleCloudLogin,
  onAuthenticated,
  onOpenClientForm,
}: LoginViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState(
    status.bootstrapRequired
      ? status.suggestedAdminUsername || 'mauricio'
      : portalHint === 'agencia'
        ? 'agencia'
        : portalHint === 'design'
          ? 'design'
          : ''
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedAppLink, setCopiedAppLink] = useState(false);
  const [allowAdminBootstrapFromPortal, setAllowAdminBootstrapFromPortal] =
    useState(false);
  const [heroImageError, setHeroImageError] = useState(false);

  const safeWebsiteUrl = sanitizeExternalUrl(status.websiteUrl);
  const appLink = getShareableOrigin();

  const rawBrand = (status.brandWordmark || '').trim();
  const displayBrand =
    rawBrand && !/unimed|comunicação|marca/i.test(rawBrand)
      ? rawBrand
      : 'Aprova';

  const handleCopyAppLink = async () => {
    if (!appLink) return;
    try {
      await navigator.clipboard.writeText(appLink);
      setCopiedAppLink(true);
      setTimeout(() => setCopiedAppLink(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleBootstrapSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (username.trim().length < 3) {
      setErrorMsg('Escolha um login com pelo menos 3 caracteres.');
      return;
    }
    const pwdCheck = validateNewPassword(password, { username });
    if (!pwdCheck.valid) {
      setErrorMsg(
        pwdCheck.error || 'A senha não atende aos critérios de segurança.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('As senhas digitadas não coincidem.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível criar a senha inicial.');
      }
      onAuthenticated({
        token: data.token,
        member: data.member,
        settings: data.settings,
        mustChangePassword: false,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao configurar administrador.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!username.trim() || !password) {
      setErrorMsg('Digite seu login e senha para acessar o painel.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao fazer login.');
      }
      onAuthenticated({
        token: data.token,
        member: data.member,
        settings: data.settings,
        mustChangePassword: Boolean(data.mustChangePassword),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro de autenticação.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!username.trim() || !recoveryCode.trim()) {
      setErrorMsg(
        'Informe seu login e o código de recuperação enviado pelo ADM.'
      );
      return;
    }
    const pwdCheck = validateNewPassword(password, { username });
    if (!pwdCheck.valid) {
      setErrorMsg(
        pwdCheck.error || 'A nova senha não atende aos critérios de segurança.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('As novas senhas não coincidem.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-with-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          recoveryCode: recoveryCode.trim(),
          newPassword: password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível redefinir a senha.');
      }
      onAuthenticated({
        token: data.token,
        member: data.member,
        settings: data.settings,
        mustChangePassword: false,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao redefinir senha.'
      );
    } finally {
      setBusy(false);
    }
  };

  const cardBadgeText =
    portalHint === 'agencia'
      ? 'Portal da Agência'
      : portalHint === 'design'
        ? 'Fila de Design'
        : 'Acesso da equipe';

  return (
    <div
      className="relative min-h-screen w-full text-white flex flex-col justify-between overflow-hidden"
      style={{
        background:
          'linear-gradient(135deg, #00A16A 0%, #008B5B 48%, #00744B 100%)',
      }}
    >
      {/* Subtle Dot Grid & Ambient Soft Spheres matching reference */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.45) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute -top-28 left-[32%] w-[360px] h-[360px] rounded-full opacity-35"
        style={{
          background:
            'radial-gradient(circle at 35% 35%, rgba(167, 243, 208, 0.42), rgba(0, 120, 78, 0.04) 70%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute top-[44%] -left-24 w-[250px] h-[250px] rounded-full opacity-40"
        style={{
          background:
            'radial-gradient(circle at 65% 35%, rgba(110, 231, 183, 0.35), rgba(0, 114, 75, 0.05) 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute -bottom-28 right-[8%] w-[290px] h-[290px] rounded-full opacity-35"
        style={{
          background:
            'radial-gradient(circle at 35% 35%, rgba(110, 231, 183, 0.34), rgba(0, 102, 66, 0.04) 72%)',
        }}
      />

      {/* Top Bar */}
      <header className="relative z-20 w-full max-w-[1360px] mx-auto px-6 sm:px-10 lg:px-14 pt-6 sm:pt-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 select-none min-w-0">
          {status.logoDataUrl ? (
            <div className="h-10 px-3 rounded-xl bg-white shadow-[0_8px_22px_rgba(0,55,34,0.22)] flex items-center justify-center shrink-0">
              <img
                src={status.logoDataUrl}
                alt={status.companyName || displayBrand}
                referrerPolicy="no-referrer"
                className="h-6 max-w-[150px] object-contain"
              />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-xl bg-white shadow-[0_8px_22px_rgba(0,55,34,0.22)] flex items-center justify-center text-[#008859] shrink-0">
              <Layers className="w-5 h-5" />
            </div>
          )}
          <span className="font-display text-2xl font-extrabold tracking-tight text-white truncate">
            {displayBrand}.
          </span>
        </div>

        <nav
          aria-label="Acesso rápido"
          className="flex items-center gap-4 sm:gap-6 shrink-0"
        >
          <span className="hidden md:inline-block text-[13px] font-medium text-white/85 whitespace-nowrap">
            Comunicação &amp; {status.internalSectorName}
          </span>
          <button
            type="button"
            onClick={onOpenClientForm}
            title={formUrl}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-[12px] sm:text-[13px] font-semibold text-white backdrop-blur-sm whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
            <span>Solicitar peça</span>
          </button>
        </nav>
      </header>

      {/* Main Content Area: Left Copy + Center-Right Card Overlapping Right Showcase */}
      <main className="relative z-10 flex-1 w-full max-w-[1360px] mx-auto px-6 sm:px-10 lg:px-14 py-8 lg:py-6 flex flex-col lg:flex-row items-center justify-between gap-10 lg:gap-6">
        {/* Left Editorial Hero Block */}
        <section className="w-full max-w-[460px] lg:max-w-[340px] xl:max-w-[440px] space-y-5 text-left">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-white/25 bg-white/10 backdrop-blur-sm text-[11px] font-semibold uppercase tracking-[0.06em] text-white/95">
            <Sparkles className="w-3.5 h-3.5 text-emerald-100 shrink-0" />
            <span>Seu fluxo, mais simples</span>
          </div>

          <h1
            className="font-display text-4xl sm:text-5xl xl:text-[62px] font-extrabold tracking-[-0.03em] leading-[1.03] text-white"
            style={{ textWrap: 'balance' }}
          >
            Aprovar ficou
            <span className="block">mais leve.</span>
          </h1>

          <p className="text-sm sm:text-[15px] text-white/90 leading-relaxed max-w-[390px]">
            Centralize peças, comentários e decisões da sua equipe de Comunicação &amp;{' '}
            {status.internalSectorName}.
          </p>

          <ul className="pt-1 flex flex-wrap items-center gap-x-5 gap-y-2.5 text-[13px] font-medium text-white/95">
            {HERO_HIGHLIGHTS.map((item) => (
              <li key={item} className="inline-flex items-center gap-2 whitespace-nowrap">
                <span className="w-5 h-5 rounded-full bg-white text-[#008657] flex items-center justify-center shadow-sm shrink-0">
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Center-Right Auth Card + Right Overlapping Character Panel */}
        <section className="w-full lg:w-auto flex items-center justify-center lg:justify-end">
          <div className="relative flex items-center justify-center">
            {/* Floating White Auth Card */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-20 w-full max-w-[400px] sm:w-[392px] lg:w-[376px] xl:w-[400px] bg-white text-slate-900 rounded-[26px] shadow-[0_28px_70px_-14px_rgba(0,42,27,0.45)] p-7 sm:p-8 space-y-5"
            >
              {/* Card Top Bar */}
              <div className="flex items-center justify-between gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#EAF9F1] text-[#008558] flex items-center justify-center shrink-0">
                  {status.bootstrapRequired &&
                  !(portalHint && !allowAdminBootstrapFromPortal) ? (
                    <ShieldCheck className="w-[18px] h-[18px]" />
                  ) : mode === 'reset' ? (
                    <KeyRound className="w-[18px] h-[18px]" />
                  ) : (
                    <Lock className="w-[18px] h-[18px]" />
                  )}
                </div>

                <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#EFFBF4] border border-[#D4F3E3] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#047857] whitespace-nowrap">
                  {cardBadgeText}
                </span>
              </div>

              {status.bootstrapRequired &&
              (portalHint === 'agencia' || portalHint === 'design') &&
              !allowAdminBootstrapFromPortal ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="font-display text-[25px] font-bold tracking-tight text-slate-950 leading-tight">
                      Acesso pendente
                    </h2>
                    <p className="text-[13px] text-slate-500 leading-relaxed">
                      Para entrar como{' '}
                      <strong className="text-slate-700">
                        {portalHint === 'agencia' ? 'agencia' : 'design'}
                      </strong>
                      , o administrador ({status.suggestedAdminName || 'ADM'}) precisa concluir a ativação inicial.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#F0FBF5] border border-[#D4F3E3] text-xs text-slate-700 leading-relaxed">
                    Solicite ao responsável do setor de {status.internalSectorName} para definir seu login e senha em{' '}
                    <strong>Configurações &rarr; Equipe</strong>.
                  </div>

                  <button
                    type="button"
                    onClick={() => setAllowAdminBootstrapFromPortal(true)}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-[#008558] hover:bg-[#00704A] shadow-[0_8px_20px_-4px_rgba(0,112,74,0.42)]"
                  >
                    Sou o administrador ({status.suggestedAdminName || 'ADM'}) · Ativar sistema
                  </button>
                </div>
              ) : status.bootstrapRequired ? (
                <>
                  <div className="space-y-1.5">
                    <h2 className="font-display text-[25px] font-bold tracking-tight text-slate-950 leading-tight">
                      Ativar {displayBrand}
                    </h2>
                    <p className="text-[13px] text-slate-500 leading-relaxed">
                      Configure a senha inicial do administrador ({status.suggestedAdminName || 'ADM'}) para liberar o painel.
                    </p>
                  </div>

                  <form onSubmit={handleBootstrapSubmit} className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="bootstrap-username"
                        className="block text-xs font-semibold text-slate-800 mb-1.5"
                      >
                        Login do Administrador
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="bootstrap-username"
                          type="text"
                          required
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="ex: mauricio"
                          autoComplete="username"
                          className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="bootstrap-password"
                          className="block text-xs font-semibold text-slate-800"
                        >
                          Criar senha de acesso
                          {(passwordFocused || password.length > 0) && (
                            <span className="font-normal text-slate-500">
                              {' '}({PASSWORD_MIN_LENGTH} a {PASSWORD_MAX_LENGTH} caracteres)
                            </span>
                          )}
                        </label>
                        {(passwordFocused || password.length > 0) && (
                          <span
                            className={`text-[11px] font-mono tabular-nums ${
                              password.length >= PASSWORD_MAX_LENGTH
                                ? 'text-rose-600 font-semibold'
                                : password.length >= 56
                                  ? 'text-amber-600'
                                  : 'text-slate-400'
                            }`}
                          >
                            {password.length}/{PASSWORD_MAX_LENGTH}
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="bootstrap-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={PASSWORD_MIN_LENGTH}
                          maxLength={PASSWORD_MAX_LENGTH}
                          value={password}
                          onFocus={() => setPasswordFocused(true)}
                          onBlur={() => setPasswordFocused(false)}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Digite uma senha forte"
                          autoComplete="new-password"
                          className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      <PasswordStrengthIndicator
                        password={password}
                        username={username}
                        visible={passwordFocused || password.length > 0}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="bootstrap-confirm"
                        className="block text-xs font-semibold text-slate-800 mb-1.5"
                      >
                        Confirmar senha
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="bootstrap-confirm"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={PASSWORD_MIN_LENGTH}
                          maxLength={PASSWORD_MAX_LENGTH}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Repita a senha"
                          autoComplete="new-password"
                          className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                      </div>
                    </div>

                    {errorMsg && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full py-3 px-4 rounded-xl text-sm font-semibold text-white bg-[#008558] hover:bg-[#00704A] shadow-[0_10px_22px_-6px_rgba(0,112,74,0.45)] flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>{busy ? 'Salvando acesso...' : 'Ativar ADM e entrar'}</span>
                    </button>

                    {onGoogleCloudLogin && (
                      <button
                        type="button"
                        disabled={busy || cloudSyncing}
                        onClick={async () => {
                          setErrorMsg('');
                          setBusy(true);
                          try {
                            await onGoogleCloudLogin();
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error
                                ? err.message
                                : 'Não foi possível entrar com a conta Google.'
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-[#F0FBF5] hover:bg-[#E2F7EC] text-[#047857] border border-[#CFEFE0] flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <Cloud className="w-4 h-4" />
                        <span>
                          {busy || cloudSyncing
                            ? 'Sincronizando nuvem...'
                            : 'Restaurar da Nuvem com Google'}
                        </span>
                      </button>
                    )}
                  </form>
                </>
              ) : mode === 'login' ? (
                <>
                  <div className="space-y-1">
                    <h2 className="font-display text-[25px] font-bold tracking-tight text-slate-950 leading-tight">
                      Bem-vindo de volta
                    </h2>
                    <p className="text-[13px] text-slate-500 leading-relaxed">
                      Entre para acessar o painel de aprovação.
                    </p>
                  </div>

                  <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="login-username"
                        className="block text-xs font-semibold text-slate-800 mb-1.5"
                      >
                        Login
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-username"
                          type="text"
                          required
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="ex: mauricio, design, agencia..."
                          autoComplete="username"
                          className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="login-password"
                          className="block text-xs font-semibold text-slate-800"
                        >
                          Senha
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset');
                            setErrorMsg('');
                            setPassword('');
                            setConfirmPassword('');
                          }}
                          className="text-[11px] font-semibold text-[#008558] hover:underline"
                        >
                          Esqueci a senha
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          maxLength={128}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Digite sua senha"
                          autoComplete="current-password"
                          className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {errorMsg && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full py-3 px-4 rounded-xl text-sm font-semibold text-white bg-[#008558] hover:bg-[#00704A] shadow-[0_10px_22px_-6px_rgba(0,112,74,0.45)] flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <span>{busy ? 'Entrando...' : 'Entrar no painel'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    {onGoogleCloudLogin && (
                      <button
                        type="button"
                        disabled={busy || cloudSyncing}
                        onClick={async () => {
                          setErrorMsg('');
                          setBusy(true);
                          try {
                            await onGoogleCloudLogin();
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error
                                ? err.message
                                : 'Falha ao autenticar com o Google.'
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <Cloud className="w-4 h-4 text-[#008558]" />
                        <span>
                          {cloudSyncing
                            ? 'Sincronizando nuvem...'
                            : 'Entrar com Google (Sincronização Nuvem)'}
                        </span>
                      </button>
                    )}
                  </form>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <h2 className="font-display text-[25px] font-bold tracking-tight text-slate-950 leading-tight">
                      Criar nova senha
                    </h2>
                    <p className="text-[13px] text-slate-500 leading-relaxed">
                      Informe seu login e o código de 8 dígitos gerado pelo administrador.
                    </p>
                  </div>

                  <form onSubmit={handleResetSubmit} className="space-y-3">
                    <div>
                      <label
                        htmlFor="reset-username"
                        className="block text-xs font-semibold text-slate-800 mb-1"
                      >
                        Seu login
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="reset-username"
                          type="text"
                          required
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="ex: mauricio"
                          className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reset-code"
                        className="block text-xs font-semibold text-slate-800 mb-1"
                      >
                        Código de recuperação
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="reset-code"
                          type="text"
                          required
                          value={recoveryCode}
                          onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                          placeholder="EX: A7K2-9M4P"
                          className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono uppercase bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label
                            htmlFor="reset-password"
                            className="block text-xs font-semibold text-slate-800"
                          >
                            Nova senha
                            {(passwordFocused || password.length > 0) && (
                              <span className="font-normal text-slate-500">
                                {' '}({PASSWORD_MIN_LENGTH} a {PASSWORD_MAX_LENGTH})
                              </span>
                            )}
                          </label>
                          {(passwordFocused || password.length > 0) && (
                            <span
                              className={`text-[11px] font-mono tabular-nums ${
                                password.length >= PASSWORD_MAX_LENGTH
                                  ? 'text-rose-600 font-semibold'
                                  : password.length >= 56
                                    ? 'text-amber-600'
                                    : 'text-slate-400'
                              }`}
                            >
                              {password.length}/{PASSWORD_MAX_LENGTH}
                            </span>
                          )}
                        </div>
                        <input
                          id="reset-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={PASSWORD_MIN_LENGTH}
                          maxLength={PASSWORD_MAX_LENGTH}
                          value={password}
                          onFocus={() => setPasswordFocused(true)}
                          onBlur={() => setPasswordFocused(false)}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Digite a nova senha"
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="reset-confirm"
                          className="block text-xs font-semibold text-slate-800 mb-1"
                        >
                          Confirmar senha
                        </label>
                        <input
                          id="reset-confirm"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={PASSWORD_MIN_LENGTH}
                          maxLength={PASSWORD_MAX_LENGTH}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Repita a senha"
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-[#008558]"
                        />
                      </div>
                    </div>

                    <PasswordStrengthIndicator
                      password={password}
                      username={username}
                      visible={passwordFocused || password.length > 0}
                      compact
                    />

                    {errorMsg && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                        {errorMsg}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setErrorMsg('');
                        }}
                        className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 whitespace-nowrap"
                      >
                        Voltar
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-[#008558] hover:bg-[#00704A] shadow-[0_10px_22px_-6px_rgba(0,112,74,0.45)] disabled:opacity-50"
                      >
                        {busy ? 'Redefinindo...' : 'Salvar e entrar'}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {/* Bottom Portal Request Link inside card */}
              <div className="border-t border-slate-100 pt-4 text-center space-y-1">
                <button
                  type="button"
                  onClick={onOpenClientForm}
                  title={formUrl}
                  className="inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[#008558] hover:text-[#00704A]"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Solicitar uma peça sem login</span>
                </button>
                <p className="text-[11px] text-slate-400">
                  Envie demandas direto para {status.internalSectorName}.
                </p>
              </div>
            </motion.div>

            {/* Right-side Character Scene sitting seamlessly behind/next to the white card */}
            {!heroImageError ? (
              <div
                aria-hidden="true"
                className="hidden lg:block relative z-10 -ml-2 w-[265px] xl:w-[360px] h-[515px] xl:h-[585px] rounded-r-[24px] overflow-hidden select-none pointer-events-none shrink-0"
              >
                <img
                  src="/assets/login-character.png"
                  alt="Especialista analisando uma aprovação no tablet"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImageError(true)}
                  className="w-full h-full object-cover object-left"
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(to right, transparent 62%, rgba(0, 128, 84, 0.92) 100%), linear-gradient(to bottom, rgba(0, 139, 91, 0.55) 0%, transparent 10%, transparent 88%, rgba(0, 124, 81, 0.72) 100%)',
                  }}
                />
              </div>
            ) : (
              <div
                aria-hidden="true"
                className="hidden lg:flex relative z-10 -ml-2 w-[265px] xl:w-[340px] h-[515px] rounded-r-[24px] bg-[#007E53]/70 border border-white/15 items-center justify-center p-8 text-center"
              >
                <div className="space-y-3 text-white/85">
                  <div className="w-12 h-12 rounded-2xl bg-white/15 mx-auto flex items-center justify-center">
                    <Check className="w-6 h-6" />
                  </div>
                  <p className="font-display text-lg font-bold">Fluxo de aprovação</p>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Footer Strip */}
      <footer className="relative z-20 w-full max-w-[1360px] mx-auto px-6 sm:px-10 lg:px-14 pb-6 pt-2">
        <div className="border-t border-white/15 pt-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-white/80">
          <span>
            Comunicação &amp; {status.internalSectorName}
          </span>

          <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-5">
            {appLink && (
              <button
                type="button"
                onClick={handleCopyAppLink}
                className="inline-flex items-center gap-1.5 text-white/85 hover:text-white"
              >
                {copiedAppLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-200" />
                    <span className="font-semibold text-white">Link copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar link do painel</span>
                  </>
                )}
              </button>
            )}
            {safeWebsiteUrl && (
              <a
                href={safeWebsiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-white/85 hover:text-white"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Site oficial</span>
              </a>
            )}
            <span className="text-white/75">
              Fluxos claros. Decisões rápidas.
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
