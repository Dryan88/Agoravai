import { DEFAULT_GMAIL_AUTOMATION } from '../constants';
import type { Piece, WorkspaceSettings } from '../types';

const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'hotmail.com.br',
  'outlook.com',
  'outlook.com.br',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.com.br',
  'ymail.com',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
  'ig.com.br',
  'globo.com',
  'globomail.com',
  'r7.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'gmx.com',
  'mail.com',
  'zoho.com',
]);

export function normalizeDomainList(domains?: string[]): string[] {
  if (!Array.isArray(domains)) return [];
  const cleaned = domains
    .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
    .filter((d) => Boolean(d) && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  return Array.from(new Set(cleaned));
}

export function validateCorporateEmail(
  rawEmail: string,
  allowedDomains?: string[]
): { valid: boolean; normalized: string; error?: string } {
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      error: 'Informe seu e-mail corporativo para receber o protocolo e o material final.',
    };
  }

  const basicEmailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!basicEmailRegex.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Formato de e-mail inválido. Utilize um endereço corporativo válido.',
    };
  }

  const domain = normalized.split('@')[1] || '';
  if (PERSONAL_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      normalized,
      error: `E-mails pessoais (@${domain}) não são aceitos. Informe seu e-mail corporativo institucional.`,
    };
  }

  const cleanAllowed = normalizeDomainList(allowedDomains);
  if (cleanAllowed.length > 0) {
    const matchesAllowed = cleanAllowed.some(
      (allowed) => domain === allowed || domain.endsWith(`.${allowed}`)
    );
    if (!matchesAllowed) {
      return {
        valid: false,
        normalized,
        error: `Utilize um e-mail corporativo autorizado (${cleanAllowed
          .map((d) => `@${d}`)
          .join(', ')}).`,
      };
    }
  }

  return { valid: true, normalized };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function formatBrFullDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function buildConfirmationEmailContent(
  piece: Piece,
  settings: WorkspaceSettings
): { subject: string; textBody: string; htmlBody: string } {
  const automation = settings.gmailAutomation ?? DEFAULT_GMAIL_AUTOMATION;
  const senderLabel =
    automation.senderName?.trim() || `${settings.internalSectorName} · ${settings.companyName}`;
  const signature =
    automation.signature?.trim() || DEFAULT_GMAIL_AUTOMATION.signature;
  const dueBr = formatBrFullDate(piece.dueDate);
  const subject = `[${settings.companyName}] Confirmação de Solicitação · Protocolo #${piece.number} (${piece.protocol})`;

  const lines = [
    `Olá, ${piece.requesterName}!`,
    '',
    `Confirmamos o recebimento da sua solicitação interna para o setor de ${settings.internalSectorName} da ${settings.companyName}.`,
    '',
    `• Protocolo de atendimento: #${piece.number} (${piece.protocol})`,
    `• Peça solicitada: ${piece.title}`,
    `• Tipo de material: ${piece.format}`,
    `• Canal: ${piece.channel}`,
    piece.dimensions ? `• Dimensões / formato: ${piece.dimensions}` : null,
    piece.clientDepartment ? `• Setor solicitante: ${piece.clientDepartment}` : null,
    `• Previsão de retorno / entrega: ${dueBr}${piece.isUrgent ? ' (Solicitação marcada como URGENTE)' : ''}`,
    '',
    'Assim que sua solicitação for concluída, você receberá o material final diretamente neste e-mail corporativo.',
    '',
    `Atenciosamente,`,
    senderLabel,
    signature,
  ].filter((l): l is string => l !== null);

  const textBody = lines.join('\n');

  const htmlBody = `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden;">
    <div style="background: ${escapeHtml(settings.brandPrimaryColor || '#00995D')}; color: #ffffff; padding: 20px 24px;">
      <div style="font-size: 12px; opacity: 0.9; font-weight: 600;">${escapeHtml(settings.companyName)} · ${escapeHtml(settings.internalSectorName)}</div>
      <h1 style="margin: 6px 0 0; font-size: 18px; line-height: 1.3;">Confirmação de Recebimento de Solicitação</h1>
    </div>
    <div style="padding: 24px; background: #ffffff; font-size: 14px; line-height: 1.6;">
      <p style="margin-top: 0;">Olá, <strong>${escapeHtml(piece.requesterName)}</strong>!</p>
      <p>Confirmamos o recebimento da sua demanda pela equipe de <strong>${escapeHtml(settings.internalSectorName)}</strong>.</p>
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin: 18px 0;">
        <p style="margin: 0 0 8px;"><strong>Protocolo:</strong> <span style="font-family: monospace; color: #0f172a;">#${piece.number} · ${escapeHtml(piece.protocol)}</span></p>
        <p style="margin: 0 0 8px;"><strong>Peça:</strong> ${escapeHtml(piece.title)}</p>
        <p style="margin: 0 0 8px;"><strong>Tipo / Canal:</strong> ${escapeHtml(piece.format)} · ${escapeHtml(piece.channel)}</p>
        ${piece.dimensions ? `<p style="margin: 0 0 8px;"><strong>Dimensões / Formato:</strong> ${escapeHtml(piece.dimensions)}</p>` : ''}
        ${piece.clientDepartment ? `<p style="margin: 0 0 8px;"><strong>Setor solicitante:</strong> ${escapeHtml(piece.clientDepartment)}</p>` : ''}
        <p style="margin: 0;"><strong>Prazo de retorno previsto:</strong> <strong>${escapeHtml(dueBr)}</strong>${piece.isUrgent ? ' <span style="color: #dc2626; font-weight: 700;">(URGENTE)</span>' : ''}</p>
      </div>
      <p style="color: #475569; font-size: 13px;">Quando sua demanda for finalizada, enviaremos o material pronto diretamente para este e-mail corporativo.</p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="margin: 0; font-size: 13px; font-weight: 700; color: #0f172a;">${escapeHtml(senderLabel)}</p>
      <p style="margin: 4px 0 0; font-size: 12px; color: #64748b;">${escapeHtml(signature)}</p>
    </div>
  </div>`.trim();

  return { subject, textBody, htmlBody };
}

export function buildCompletionEmailContent(
  piece: Piece,
  settings: WorkspaceSettings
): { subject: string; textBody: string; htmlBody: string; hasImageAttachment: boolean; safeFileUrl?: string } {
  const automation = settings.gmailAutomation ?? DEFAULT_GMAIL_AUTOMATION;
  const senderLabel =
    automation.senderName?.trim() || `${settings.internalSectorName} · ${settings.companyName}`;
  const signature =
    automation.signature?.trim() || DEFAULT_GMAIL_AUTOMATION.signature;

  const latestVersion = piece.versions[piece.versions.length - 1];
  const safeFileUrl = sanitizeHttpUrl(latestVersion?.fileUrl);
  const hasImageAttachment = Boolean(
    latestVersion?.previewImage && latestVersion.previewImage.startsWith('data:image/')
  );

  const subject = `[${settings.companyName}] Peça Concluída · #${piece.number} (${piece.protocol}) – ${piece.title}`;

  const lines = [
    `Olá, ${piece.requesterName}!`,
    '',
    `Sua solicitação foi aprovada em todas as etapas e está CONCLUÍDA.`,
    '',
    `• Protocolo: #${piece.number} (${piece.protocol})`,
    `• Peça: ${piece.title}`,
    `• Versão final: v${latestVersion?.version ?? piece.currentVersion}`,
    `• Tipo / Canal: ${piece.format} · ${piece.channel}`,
    latestVersion?.notes ? `• Observações da entrega: ${latestVersion.notes}` : null,
    safeFileUrl ? `• Link do arquivo final: ${safeFileUrl}` : null,
    hasImageAttachment
      ? '• A arte finalizada segue anexada diretamente neste e-mail.'
      : null,
    '',
    'Qualquer dúvida ou novo desdobramento, conte com nossa equipe.',
    '',
    'Atenciosamente,',
    senderLabel,
    signature,
  ].filter((l): l is string => l !== null);

  const textBody = lines.join('\n');

  const htmlBody = `
  <div style="font-family: -apple-system, BlinkSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden;">
    <div style="background: ${escapeHtml(settings.brandPrimaryColor || '#00995D')}; color: #ffffff; padding: 20px 24px;">
      <div style="font-size: 12px; opacity: 0.9; font-weight: 600;">${escapeHtml(settings.companyName)} · ${escapeHtml(settings.internalSectorName)}</div>
      <h1 style="margin: 6px 0 0; font-size: 18px; line-height: 1.3;">Material Concluído e Aprovado</h1>
    </div>
    <div style="padding: 24px; background: #ffffff; font-size: 14px; line-height: 1.6;">
      <p style="margin-top: 0;">Olá, <strong>${escapeHtml(piece.requesterName)}</strong>!</p>
      <p>Sua demanda passou por todas as etapas de aprovação e foi concluída pela equipe de <strong>${escapeHtml(settings.internalSectorName)}</strong>.</p>
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin: 18px 0;">
        <p style="margin: 0 0 8px;"><strong>Protocolo:</strong> <span style="font-family: monospace; color: #0f172a;">#${piece.number} · ${escapeHtml(piece.protocol)}</span></p>
        <p style="margin: 0 0 8px;"><strong>Peça:</strong> ${escapeHtml(piece.title)}</p>
        <p style="margin: 0 0 8px;"><strong>Versão final aprovada:</strong> v${latestVersion?.version ?? piece.currentVersion}</p>
        <p style="margin: 0 0 8px;"><strong>Tipo / Canal:</strong> ${escapeHtml(piece.format)} · ${escapeHtml(piece.channel)}</p>
        ${latestVersion?.notes ? `<p style="margin: 0;"><strong>Notas da entrega:</strong> ${escapeHtml(latestVersion.notes)}</p>` : ''}
      </div>
      ${
        safeFileUrl
          ? `<p style="margin: 16px 0;"><a href="${escapeHtml(safeFileUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: ${escapeHtml(settings.brandPrimaryColor || '#00995D')}; color: #ffffff; text-decoration: none; font-weight: 700; padding: 11px 18px; border-radius: 8px; font-size: 13px;">Acessar arquivo final da peça</a></p>`
          : ''
      }
      ${
        hasImageAttachment
          ? '<p style="font-size: 13px; color: #0f766e; font-weight: 600;">A arte finalizada também segue anexada diretamente neste e-mail.</p>'
          : ''
      }
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="margin: 0; font-size: 13px; font-weight: 700; color: #0f172a;">${escapeHtml(senderLabel)}</p>
      <p style="margin: 4px 0 0; font-size: 12px; color: #64748b;">${escapeHtml(signature)}</p>
    </div>
  </div>`.trim();

  return { subject, textBody, htmlBody, hasImageAttachment, safeFileUrl };
}

export function hasEmailLogType(
  piece: Piece,
  type: 'confirmation' | 'completion'
): boolean {
  return Boolean(piece.emailLogs?.some((log) => log.type === type));
}

export function getPendingConfirmationPieces(pieces: Piece[]): Piece[] {
  return pieces.filter(
    (p) =>
      Boolean(p.requesterEmail) &&
      p.status !== 'cancelado' &&
      !hasEmailLogType(p, 'confirmation')
  );
}

export function getPendingCompletionPieces(pieces: Piece[]): Piece[] {
  return pieces.filter(
    (p) =>
      Boolean(p.requesterEmail) &&
      p.status === 'concluido' &&
      !hasEmailLogType(p, 'completion')
  );
}
