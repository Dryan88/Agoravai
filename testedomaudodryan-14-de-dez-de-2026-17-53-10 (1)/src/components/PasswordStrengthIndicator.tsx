import { Check, Circle, ShieldAlert, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { evaluatePasswordStrength } from '../utils/passwordPolicy';

interface PasswordStrengthIndicatorProps {
  password: string;
  username?: string;
  visible: boolean;
  compact?: boolean;
}

export function PasswordStrengthIndicator({
  password,
  username,
  visible,
  compact = false,
}: PasswordStrengthIndicatorProps) {
  if (!visible) return null;

  const evalResult = evaluatePasswordStrength(password, { username });
  const { checks, score, strengthLabel, valid } = evalResult;

  const barColors = [
    'bg-slate-200',
    'bg-rose-500',
    'bg-amber-500',
    'bg-sky-500',
    'bg-emerald-500',
  ];

  const badgeColors = [
    'text-slate-500',
    'text-rose-600',
    'text-amber-600',
    'text-sky-600',
    'text-emerald-700',
  ];

  const items: Array<{ ok: boolean; label: string }> = [
    { ok: checks.length, label: '8 a 64 caracteres' },
    { ok: checks.uppercase && checks.lowercase, label: 'Maiúscula e minúscula' },
    { ok: checks.number, label: 'Pelo menos 1 número' },
    { ok: checks.special, label: 'Caractere especial (!@#$...)' },
    {
      ok: checks.noWhitespace && checks.notContainsUsername && checks.notCommon,
      label: 'Sem espaços, repetições ou seu login',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={`mt-2 rounded-xl border border-slate-200 bg-slate-50/90 ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
            {valid ? (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>Segurança da senha</span>
          </span>
          <span className={`font-bold ${badgeColors[score]}`}>
            {password.length === 0 ? 'Obrigatória' : strengthLabel}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1" aria-hidden="true">
          {[1, 2, 3, 4].map((step) => (
            <div
              key={step}
              className={`h-1.5 rounded-full transition-colors duration-200 ${
                score >= step ? barColors[score] : 'bg-slate-200'
              }`}
            />
          ))}
        </div>
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
        {items.map((item) => (
          <li
            key={item.label}
            className={`flex items-center gap-1.5 text-[11px] leading-tight transition-colors duration-150 ${
              password.length === 0
                ? 'text-slate-500'
                : item.ok
                  ? 'text-emerald-700 font-medium'
                  : 'text-slate-600'
            }`}
          >
            {item.ok && password.length > 0 ? (
              <Check className="w-3 h-3 text-emerald-600 shrink-0" />
            ) : (
              <Circle className="w-2.5 h-2.5 text-slate-300 shrink-0" />
            )}
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
    </motion.div>
  );
}
