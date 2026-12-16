import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  checkEndpointRateLimit,
  issueSseTicket,
  revokeSessionToken,
  verifySessionToken,
  verifySseTicket,
} from './server/auth.ts';
import {
  HttpError,
  addPieceComment,
  adminGenerateRecoveryCode,
  adminSetMemberPassword,
  approvePieceStep,
  assertCanSendGmail,
  assignPieceDesigner,
  bootstrapFirstAdmin,
  changeOwnPassword,
  createPiece,
  deletePiece,
  designDeliverOrStart,
  exportCloudSnapshot,
  getAuthStatus,
  getAuthorizedMemberById,
  getPieceById,
  getPublicFormConfig,
  getSettings,
  ingestPublicRequestsFromCloud,
  listPiecesForMember,
  loginWithCredentials,
  recordPieceEmailLog,
  requestPieceAdjustments,
  resetPasswordWithRecoveryCode,
  resetPieces,
  restoreFromCloudSnapshot,
  sanitizeMemberForClient,
  updateMemberAvatar,
  updatePieceDetails,
  updatePieceStatus,
  updateSettings,
} from './server/store.ts';
import { verifyFirebaseIdToken } from './server/firebaseToken.ts';
import {
  buildCompletionEmailContent,
  buildConfirmationEmailContent,
  validateCorporateEmail,
} from './src/utils/email.ts';

const PORT = 3000;

function extractBearerToken(req: express.Request): string | undefined {
  const header = req.header('authorization') || '';
  if (!header.startsWith('Bearer ')) return undefined;
  return header.slice('Bearer '.length).trim() || undefined;
}

function requireSessionActor(req: express.Request): { memberId: string; token: string } {
  const token = extractBearerToken(req);
  const verified = verifySessionToken(token);
  if (!verified || !token) {
    throw new HttpError(401, 'Sessão expirada ou não autenticada. Faça login para continuar.');
  }
  const activeMember = getAuthorizedMemberById(verified.memberId);
  if (!activeMember) {
    throw new HttpError(
      403,
      'Seu acesso foi bloqueado ou desativado pelo administrador.'
    );
  }
  return { memberId: activeMember.id, token };
}

function getRateKey(req: express.Request, username?: string): string {
  const ip =
    (req.header('x-forwarded-for') || '').split(',')[0].trim() ||
    req.ip ||
    'unknown';
  return `${ip}:${(username || '').trim().toLowerCase()}`;
}

function sendError(res: express.Response, err: unknown, fallback: string) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err instanceof SyntaxError) {
    return res.status(400).json({ error: 'Formato JSON inválido na requisição.' });
  }
  console.error('[Server Error]', err);
  return res.status(500).json({ error: fallback });
}

function encodeMimeHeaderUtf8(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  return `=?UTF-8?B?${Buffer.from(clean, 'utf-8').toString('base64')}?=`;
}

function toBase64Url(raw: string): string {
  return Buffer.from(raw, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function sanitizeAttachmentFilename(filename: string): string {
  const cleaned = filename
    .replace(/[\r\n"\\;/<>]/g, '')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .trim();
  return cleaned || 'anexo.png';
}

export function buildMimeRawMessage(options: {
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  senderDisplayName?: string;
  attachment?: {
    filename: string;
    mimeType: string;
    base64Data: string;
  };
}): string {
  const altBoundary = `alt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const mixedBoundary = `mix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const cleanTo = options.to.replace(/[\r\n]+/g, '').trim();
  const lines: string[] = [
    `To: ${cleanTo}`,
    `Subject: ${encodeMimeHeaderUtf8(options.subject)}`,
    'MIME-Version: 1.0',
  ];

  const altPart = [
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    `--${altBoundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(options.textBody, 'utf-8').toString('base64'),
    '',
    `--${altBoundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(options.htmlBody, 'utf-8').toString('base64'),
    '',
    `--${altBoundary}--`,
  ];

  if (options.attachment) {
    const allowedMime = /^image\/(png|jpeg|webp|gif)$/i.test(options.attachment.mimeType)
      ? options.attachment.mimeType.toLowerCase()
      : null;
    if (!allowedMime) {
      throw new HttpError(400, 'Tipo de anexo não permitido para disparo de e-mail.');
    }
    const safeFilename = sanitizeAttachmentFilename(options.attachment.filename);
    lines.push(`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`);
    lines.push('');
    lines.push(`--${mixedBoundary}`);
    lines.push(...altPart);
    lines.push('');
    lines.push(`--${mixedBoundary}`);
    lines.push(`Content-Type: ${allowedMime}; name="${safeFilename}"`);
    lines.push('Content-Transfer-Encoding: base64');
    lines.push(`Content-Disposition: attachment; filename="${safeFilename}"`);
    lines.push('');
    lines.push(options.attachment.base64Data.replace(/[\r\n\s]+/g, ''));
    lines.push('');
    lines.push(`--${mixedBoundary}--`);
  } else {
    lines.push(...altPart);
  }

  return toBase64Url(lines.join('\r\n'));
}

export async function createApp(options: { mountVite?: boolean } = {}): Promise<{
  app: express.Express;
  broadcastUpdate: () => void;
}> {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const sseClients = new Set<express.Response>();
  const inFlightAutoEmails = new Set<string>();

  function broadcastUpdate() {
    const payload = JSON.stringify({ updatedAt: new Date().toISOString() });
    for (const client of sseClients) {
      client.write(`event: pieces-updated\ndata: ${payload}\n\n`);
    }
  }

  function enforceRateLimit(
    req: express.Request,
    bucket: string,
    maxRequests: number,
    windowMs = 5 * 60 * 1000
  ) {
    const check = checkEndpointRateLimit(bucket, getRateKey(req), maxRequests, windowMs);
    if (!check.allowed) {
      throw new HttpError(
        429,
        `Muitas requisições em sequência. Aguarde ${check.retryAfterSec}s e tente novamente.`
      );
    }
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
    });
  });

  // Public auth status & non-sensitive branding for Login screen
  app.get('/api/auth/status', (_req, res) => {
    try {
      res.json(getAuthStatus());
    } catch (err) {
      sendError(res, err, 'Erro ao consultar status de autenticação.');
    }
  });

  // Public non-sensitive form config for internal company sectors (?form=solicitar)
  app.get('/api/public/form-config', (_req, res) => {
    try {
      res.json({
        config: getPublicFormConfig(),
        configRevision: getSettings().configRevision ?? 0,
      });
    } catch (err) {
      sendError(res, err, 'Erro ao carregar formulário.');
    }
  });

  // One-time bootstrap to claim first ADM password if none set yet
  app.post('/api/auth/bootstrap-admin', (req, res) => {
    try {
      enforceRateLimit(req, 'bootstrap-admin', 10);
      const { username, password } = (req.body || {}) as {
        username?: string;
        password?: string;
      };
      const result = bootstrapFirstAdmin(username || '', password || '');
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao configurar acesso inicial do administrador.');
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const { username, password } = (req.body || {}) as {
        username?: string;
        password?: string;
      };
      const result = loginWithCredentials(
        username || '',
        password || '',
        getRateKey(req, username)
      );
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao autenticar usuário.');
    }
  });

  app.post('/api/auth/reset-with-code', (req, res) => {
    try {
      const { username, recoveryCode, newPassword } = (req.body || {}) as {
        username?: string;
        recoveryCode?: string;
        newPassword?: string;
      };
      const result = resetPasswordWithRecoveryCode(
        username || '',
        recoveryCode || '',
        newPassword || '',
        getRateKey(req, username)
      );
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao redefinir senha.');
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    revokeSessionToken(token);
    res.json({ ok: true });
  });

  app.get('/api/cloud/export', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const snapshot = exportCloudSnapshot(memberId);
      res.json(snapshot);
    } catch (err) {
      sendError(res, err, 'Erro ao exportar dados para backup em nuvem.');
    }
  });

  app.post('/api/cloud/restore', async (req, res) => {
    try {
      enforceRateLimit(req, 'cloud-restore', 15);
      const {
        firebaseIdToken,
        snapshot,
        issueSession = false,
        force = false,
      } = (req.body || {}) as {
        firebaseIdToken?: string;
        snapshot?: Record<string, unknown>;
        issueSession?: boolean;
        force?: boolean;
      };
      if (!firebaseIdToken) {
        throw new HttpError(401, 'Token de verificação Google ausente.');
      }
      const verified = await verifyFirebaseIdToken(firebaseIdToken);
      const result = restoreFromCloudSnapshot({
        verifiedEmail: verified.email,
        snapshot: snapshot as Parameters<typeof restoreFromCloudSnapshot>[0]['snapshot'],
        issueSession: Boolean(issueSession),
        force: Boolean(force),
      });
      if (result.restored) {
        broadcastUpdate();
      }
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao restaurar dados da nuvem.');
    }
  });

  app.post('/api/cloud/ingest-public-requests', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { requests } = (req.body || {}) as {
        requests?: Parameters<typeof ingestPublicRequestsFromCloud>[1];
      };
      const result = ingestPublicRequestsFromCloud(memberId, requests || []);
      if (result.importedCount > 0) {
        broadcastUpdate();
      }
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao importar solicitações do formulário público.');
    }
  });

  app.get('/api/auth/me', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const member = getAuthorizedMemberById(memberId);
      if (!member) {
        throw new HttpError(401, 'Usuário não autenticado.');
      }
      res.json({
        member: sanitizeMemberForClient(member),
        settings: getSettings(),
      });
    } catch (err) {
      sendError(res, err, 'Sessão inválida.');
    }
  });

  app.post('/api/auth/change-password', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { currentPassword, newPassword } = (req.body || {}) as {
        currentPassword?: string;
        newPassword?: string;
      };
      const result = changeOwnPassword(memberId, currentPassword, newPassword || '');
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao atualizar senha.');
    }
  });

  app.post('/api/auth/admin/set-password', (req, res) => {
    try {
      const { memberId: actorId } = requireSessionActor(req);
      const { memberId, newPassword, mustChangePassword } = (req.body || {}) as {
        memberId?: string;
        newPassword?: string;
        mustChangePassword?: boolean;
      };
      if (!memberId) {
        throw new HttpError(400, 'Informe o usuário para redefinir a senha.');
      }
      const result = adminSetMemberPassword(
        actorId,
        memberId,
        newPassword || '',
        Boolean(mustChangePassword)
      );
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao definir senha do usuário.');
    }
  });

  app.post('/api/auth/admin/recovery-code', (req, res) => {
    try {
      const { memberId: actorId } = requireSessionActor(req);
      const { memberId } = (req.body || {}) as { memberId?: string };
      if (!memberId) {
        throw new HttpError(400, 'Informe o usuário para gerar código de redefinição.');
      }
      const result = adminGenerateRecoveryCode(actorId, memberId);
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao gerar código de recuperação.');
    }
  });

  app.get('/api/auth/sse-ticket', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const ticket = issueSseTicket(memberId);
      res.json({ ticket });
    } catch (err) {
      sendError(res, err, 'Não autorizado para sincronização em tempo real.');
    }
  });

  app.get('/api/events', (req, res) => {
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : undefined;
    const ticketAuth = verifySseTicket(ticket);
    if (!ticketAuth || !getAuthorizedMemberById(ticketAuth.memberId)) {
      return res.status(401).json({ error: 'Não autorizado.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  app.get('/api/settings', (req, res) => {
    try {
      requireSessionActor(req);
      const settings = getSettings();
      res.json({ settings });
    } catch (err) {
      sendError(res, err, 'Não autorizado.');
    }
  });

  app.put('/api/settings', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const result = updateSettings(req.body, memberId);
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao salvar configurações.');
    }
  });

  app.patch('/api/members/:id/avatar', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { avatarUrl } = (req.body || {}) as { avatarUrl?: string };
      const result = updateMemberAvatar(req.params.id, memberId, avatarUrl);
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao atualizar foto de perfil.');
    }
  });

  app.get('/api/pieces', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const pieces = listPiecesForMember(memberId);
      const settings = getSettings();
      res.json({ pieces, settings, syncedAt: new Date().toISOString() });
    } catch (err) {
      sendError(res, err, 'Não autorizado.');
    }
  });

  app.post('/api/pieces', (req, res) => {
    try {
      const body = (req.body || {}) as { initialMode?: string };
      const isPublicClientPortal = body.initialMode === 'client_portal';
      let actorId: string | undefined;
      if (isPublicClientPortal) {
        enforceRateLimit(req, 'public-create-piece', 20);
      } else {
        actorId = requireSessionActor(req).memberId;
      }
      const piece = createPiece(req.body, actorId);
      broadcastUpdate();
      const responsePiece = isPublicClientPortal
        ? {
            ...piece,
            assignedDesignId: undefined,
            assignedDesignName: undefined,
            assignmentReason: undefined,
            approvalChain: [],
            history: [],
          }
        : piece;
      res.status(201).json({ piece: responsePiece });
    } catch (err) {
      sendError(res, err, 'Erro ao criar solicitação.');
    }
  });

  app.get('/api/public/pieces/:id/receipt', (req, res) => {
    try {
      enforceRateLimit(req, 'public-receipt', 60);
      const protocol =
        typeof req.query.protocol === 'string' ? req.query.protocol.trim() : '';
      const piece = getPieceById(req.params.id);
      if (!piece || !protocol || piece.protocol !== protocol) {
        return res.status(404).json({ error: 'Protocolo não encontrado.' });
      }
      const confirmationLog = piece.emailLogs?.find(
        (l) => l.type === 'confirmation'
      );
      return res.json({
        protocol: piece.protocol,
        emailConfirmed: Boolean(confirmationLog),
        sentAt: confirmationLog?.sentAt,
      });
    } catch (err) {
      sendError(res, err, 'Erro ao consultar confirmação de recebimento.');
    }
  });

  app.post('/api/pieces/reset', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const result = resetPieces(memberId);
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao zerar solicitações.');
    }
  });

  app.patch('/api/pieces/:id/designer', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { designerId } = req.body as { designerId: string };
      const piece = assignPieceDesigner(req.params.id, memberId, designerId);
      broadcastUpdate();
      res.json({ piece });
    } catch (err) {
      sendError(res, err, 'Erro ao reatribuir designer.');
    }
  });

  app.post('/api/pieces/:id/approve', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { note } = (req.body || {}) as { note?: string };
      const piece = approvePieceStep(req.params.id, memberId, note);
      broadcastUpdate();
      res.json({ piece });
    } catch (err) {
      sendError(res, err, 'Erro ao aprovar etapa.');
    }
  });

  app.post('/api/pieces/:id/adjustments', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { note } = (req.body || {}) as { note: string };
      const piece = requestPieceAdjustments(req.params.id, memberId, note);
      broadcastUpdate();
      res.json({ piece });
    } catch (err) {
      sendError(res, err, 'Erro ao solicitar ajustes.');
    }
  });

  app.post('/api/pieces/:id/design-deliver', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { mode, notes, fileUrl, previewImage } = req.body as {
        mode: 'start_production' | 'deliver_version' | 'complete';
        notes?: string;
        fileUrl?: string;
        previewImage?: string;
      };
      const piece = designDeliverOrStart(
        req.params.id,
        memberId,
        mode,
        notes,
        fileUrl,
        previewImage
      );
      broadcastUpdate();
      res.json({ piece });
    } catch (err) {
      sendError(res, err, 'Erro ao atualizar entrega.');
    }
  });

  app.patch('/api/pieces/:id', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const piece = updatePieceDetails(req.params.id, memberId, req.body || {});
      broadcastUpdate();
      res.json({ piece });
    } catch (err) {
      sendError(res, err, 'Erro ao atualizar detalhes da solicitação.');
    }
  });

  app.delete('/api/pieces/:id', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const result = deletePiece(req.params.id, memberId);
      broadcastUpdate();
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Erro ao excluir solicitação.');
    }
  });

  app.patch('/api/pieces/:id/status', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { statusTo, detail } = req.body || {};
      const piece = updatePieceStatus(req.params.id, memberId, statusTo, detail);
      broadcastUpdate();
      res.json({ piece });
    } catch (err) {
      sendError(res, err, 'Erro ao atualizar status.');
    }
  });

  app.post('/api/pieces/:id/comments', (req, res) => {
    try {
      const { memberId } = requireSessionActor(req);
      const { message } = (req.body || {}) as { message: string };
      const piece = addPieceComment(req.params.id, memberId, message);
      broadcastUpdate();
      res.json({ piece });
    } catch (err) {
      sendError(res, err, 'Erro ao comentar.');
    }
  });

  app.post('/api/gmail/send', async (req, res) => {
    let lockKey: string | null = null;
    try {
      const { memberId: actorId } = requireSessionActor(req);
      assertCanSendGmail(actorId);

      const gmailToken = (req.header('x-gmail-access-token') || '').trim();
      if (!gmailToken) {
        throw new HttpError(
          401,
          'Token do Gmail ausente. Conecte sua conta Google antes de enviar.'
        );
      }

      const {
        pieceId,
        type,
        recipientEmail,
        sentByEmail,
        includeAttachment = true,
        auto = false,
      } = (req.body || {}) as {
        pieceId?: string;
        type?: 'confirmation' | 'completion';
        recipientEmail?: string;
        sentByEmail?: string;
        includeAttachment?: boolean;
        auto?: boolean;
      };

      if (!pieceId || (type !== 'confirmation' && type !== 'completion')) {
        throw new HttpError(
          400,
          'Informe a peça e o tipo de disparo (confirmação ou conclusão).'
        );
      }

      const piece = getPieceById(pieceId);
      if (!piece) {
        throw new HttpError(404, 'Solicitação não encontrada para envio de e-mail.');
      }

      if (auto) {
        if (piece.emailLogs?.some((l) => l.type === type)) {
          return res.json({ piece, alreadySent: true });
        }
        const candidateLock = `${pieceId}:${type}`;
        if (inFlightAutoEmails.has(candidateLock)) {
          return res.json({ piece, alreadySent: true });
        }
        inFlightAutoEmails.add(candidateLock);
        lockKey = candidateLock;
      }

      const settings = getSettings();
      const targetEmail = (recipientEmail || piece.requesterEmail || '').trim();
      const emailCheck = validateCorporateEmail(
        targetEmail,
        settings.corporateEmailDomains
      );
      if (!emailCheck.valid) {
        throw new HttpError(
          400,
          emailCheck.error || 'O destinatário precisa ser um e-mail corporativo válido.'
        );
      }

      let subject = '';
      let textBody = '';
      let htmlBody = '';
      let attachment:
        | { filename: string; mimeType: string; base64Data: string }
        | undefined;

      if (type === 'confirmation') {
        const built = buildConfirmationEmailContent(piece, settings);
        subject = built.subject;
        textBody = built.textBody;
        htmlBody = built.htmlBody;
      } else {
        const built = buildCompletionEmailContent(piece, settings);
        subject = built.subject;
        textBody = built.textBody;
        htmlBody = built.htmlBody;

        if (includeAttachment) {
          const latestVersion = piece.versions[piece.versions.length - 1];
          const dataUrl = latestVersion?.previewImage || '';
          const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i.exec(
            dataUrl
          );
          if (match) {
            const mimeType =
              match[1].toLowerCase() === 'image/jpg'
                ? 'image/jpeg'
                : match[1].toLowerCase();
            const ext = mimeType.split('/')[1] === 'jpeg' ? 'jpg' : mimeType.split('/')[1];
            attachment = {
              filename: `peca-${piece.number}-v${latestVersion?.version ?? piece.currentVersion}.${ext}`,
              mimeType,
              base64Data: match[2],
            };
          }
        }
      }

      const raw = buildMimeRawMessage({
        to: emailCheck.normalized,
        subject,
        textBody,
        htmlBody,
        senderDisplayName: settings.gmailAutomation?.senderName,
        attachment,
      });

      const gmailRes = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${gmailToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw }),
        }
      );

      if (!gmailRes.ok) {
        const errorText = await gmailRes.text().catch(() => '');
        if (gmailRes.status === 401 || gmailRes.status === 403) {
          throw new HttpError(
            401,
            'Permissão do Gmail expirada ou recusada. Reconecte sua conta Google e tente novamente.'
          );
        }
        throw new HttpError(
          502,
          `Falha ao enviar pelo Gmail (${gmailRes.status}): ${errorText.slice(0, 180) || 'Erro na API do Google'}`
        );
      }

      const gmailJson = (await gmailRes.json()) as { id?: string };
      const updatedPiece = recordPieceEmailLog(piece.id, actorId, {
        type,
        recipientEmail: emailCheck.normalized,
        subject,
        sentByEmail: sentByEmail?.trim() || 'Gmail conectado',
        gmailMessageId: gmailJson.id,
      });

      broadcastUpdate();
      res.json({ piece: updatedPiece, gmailMessageId: gmailJson.id });
    } catch (err) {
      sendError(res, err, 'Erro ao enviar e-mail pelo Gmail.');
    } finally {
      if (lockKey) {
        inFlightAutoEmails.delete(lockKey);
      }
    }
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) return next();
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      return res.status(400).json({ error: 'Formato JSON inválido na requisição.' });
    }
    console.error('[Server Middleware Error]', err);
    return res.status(500).json({ error: 'Erro interno ao processar requisição.' });
  });

  if (options.mountVite !== false) {
    if (process.env.NODE_ENV !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return { app, broadcastUpdate };
}

export async function startServer(port = PORT) {
  const { app } = await createApp({ mountVite: true });
  return app.listen(port, '0.0.0.0', () => {
    console.log(`Approval Platform Server listening on http://localhost:${port}`);
  });
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync(path.resolve(process.argv[1])) ===
      fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  void startServer();
}
