import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { clearAllRateLimits } from '../server/auth.ts';
import {
  HttpError,
  adminGenerateRecoveryCode,
  adminSetMemberPassword,
  approvePieceStep,
  bootstrapFirstAdmin,
  changeOwnPassword,
  createPiece,
  deletePiece,
  designDeliverOrStart,
  getAuthStatus,
  getSettings,
  loginWithCredentials,
  requestPieceAdjustments,
  resetPasswordWithRecoveryCode,
  restoreFromCloudSnapshot,
  updatePieceDetails,
  updateSettings,
  validateImageOrAssetUrl,
} from '../server/store.ts';
import { DEFAULT_WORKSPACE_SETTINGS } from '../src/constants.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zaaz-store-test-'));
const tempDbPath = path.join(tmpDir, 'test-db.json');
process.env.ZAAZ_DB_PATH = tempDbPath;

beforeEach(() => {
  clearAllRateLimits();
  if (fs.existsSync(tempDbPath)) {
    fs.unlinkSync(tempDbPath);
  }
});

after(() => {
  delete process.env.ZAAZ_DB_PATH;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('bootstrapFirstAdmin configures admin credentials once and rejects duplicate bootstrap', () => {
  assert.equal(getAuthStatus().bootstrapRequired, true);

  assert.throws(
    () => bootstrapFirstAdmin('mauricio', 'Fraca123'),
    (err: unknown) => err instanceof HttpError && err.status === 400
  );
  assert.throws(
    () => bootstrapFirstAdmin('mauricio', 'Mauricio@123'),
    (err: unknown) => err instanceof HttpError && err.status === 400
  );

  const boot = bootstrapFirstAdmin('mauricio', 'SenhaForte!123');
  assert.ok(boot.token.includes('.'));
  assert.equal(boot.member.isAdmin, true);
  assert.equal(boot.member.username, 'mauricio');
  assert.equal(getAuthStatus().bootstrapRequired, false);

  assert.throws(
    () => bootstrapFirstAdmin('invasor', 'OutraSenha!123'),
    (err: unknown) => err instanceof HttpError && err.status === 409
  );

  const tooLongPassword = `${'A'.repeat(61)}a1!@`;
  assert.throws(
    () => adminSetMemberPassword(boot.member.id, 'pedro', tooLongPassword, false),
    (err: unknown) => err instanceof HttpError && err.status === 400
  );
  assert.throws(
    () => changeOwnPassword(boot.member.id, 'SenhaForte!123', tooLongPassword),
    (err: unknown) => err instanceof HttpError && err.status === 400
  );
  assert.throws(
    () => changeOwnPassword(boot.member.id, 'SenhaForte!123', 'SenhaForte!123'),
    (err: unknown) => err instanceof HttpError && err.status === 400
  );
});

test('loginWithCredentials enforces password verification, lockouts, and recovery code resets', () => {
  bootstrapFirstAdmin('mauricio', 'AdminPass!123');
  const admLogin = loginWithCredentials('mauricio', 'AdminPass!123', '127.0.0.1:mauricio');
  assert.ok(admLogin.token);

  const { recoveryCode } = adminGenerateRecoveryCode(admLogin.member.id, 'pedro');
  assert.match(recoveryCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  const resetRes = resetPasswordWithRecoveryCode(
    'pedro',
    recoveryCode,
    'NovaSenha!1',
    '127.0.0.1:pedro'
  );
  assert.equal(resetRes.member.id, 'pedro');

  const pedroLogin = loginWithCredentials('pedro', 'NovaSenha!1', '127.0.0.1:pedro');
  assert.equal(pedroLogin.member.id, 'pedro');

  assert.throws(
    () => resetPasswordWithRecoveryCode('pedro', recoveryCode, 'ReuseAttempt!1', '127.0.0.1:pedro'),
    (err: unknown) => err instanceof HttpError && err.status === 401
  );

  for (let i = 0; i < 15; i++) {
    assert.throws(
      () => loginWithCredentials('pedro', 'wrong-pass', '127.0.0.1:brute'),
      (err: unknown) => err instanceof HttpError && err.status === 401
    );
  }

  assert.throws(
    () => loginWithCredentials('pedro', 'NovaSenha!1', '127.0.0.1:brute'),
    (err: unknown) => err instanceof HttpError && err.status === 429
  );
});

test('createPiece enforces client_portal overrides and end-to-end approval + edit + delete permissions', () => {
  const { member: admin } = bootstrapFirstAdmin('mauricio', 'AdminPass!123');
  const pedro = getSettings().members.find((m) => m.id === 'pedro')!;
  const designer = getSettings().members.find((m) => m.id === 'design_zaaz')!;
  const agency = getSettings().members.find((m) => m.id === 'agencia_parceira')!;
  adminSetMemberPassword(admin.id, pedro.id, 'ChaveSegura!1', false);
  adminSetMemberPassword(admin.id, designer.id, 'ArteCriacao!1', false);

  // Public portal payload tries to hijack origin/approvers/agency flags
  const portalPiece = createPiece({
    title: 'Comunicado Campanha Interna',
    format: 'Arte / Social Media',
    channel: 'Instagram / Feed',
    origin: 'agencia',
    requesterId: 'cliente_interno',
    requesterCustomName: 'Carlos Silva',
    requesterEmail: 'carlos@unimedteresina.com.br',
    clientDepartment: 'Recursos Humanos (RH)',
    dueDate: '2026-12-20',
    briefing: 'Arte para campanha de vacinação.',
    approverIds: ['design_zaaz'],
    requiresAgencyApproval: true,
    initialMode: 'client_portal',
  });

  assert.equal(portalPiece.origin, 'marketing');
  assert.equal(portalPiece.requiresAgencyApproval, false);
  assert.equal(portalPiece.status, 'pedido_design');
  assert.deepEqual(
    portalPiece.approvalChain.map((s) => s.memberId),
    DEFAULT_WORKSPACE_SETTINGS.defaultExternalApproverIds
  );

  // Approver cannot deliver design art
  assert.throws(
    () => designDeliverOrStart(portalPiece.id, pedro.id, 'start_production'),
    (err: unknown) => err instanceof HttpError && err.status === 403
  );

  // Designer starts and delivers v1
  designDeliverOrStart(portalPiece.id, designer.id, 'start_production');
  const delivered = designDeliverOrStart(
    portalPiece.id,
    designer.id,
    'deliver_version',
    'Primeira arte pronta.',
    'https://drive.google.com/file/v1'
  );
  assert.equal(delivered.status, 'aguardando_aprovacao');

  // Approver requests adjustments, designer sends v2
  const adjusted = requestPieceAdjustments(portalPiece.id, pedro.id, 'Aumentar fonte do título.');
  assert.equal(adjusted.status, 'ajustes_pedidos');

  const deliveredV2 = designDeliverOrStart(portalPiece.id, designer.id, 'deliver_version', 'Título ampliado.');
  assert.equal(deliveredV2.currentVersion, 2);

  // Sequential approvals
  approvePieceStep(portalPiece.id, pedro.id, 'Ok etapa 1');
  const finalApproved = approvePieceStep(portalPiece.id, admin.id, 'Aprovado final');
  assert.equal(finalApproved.status, 'aprovado');

  // Designer concludes
  const completed = designDeliverOrStart(portalPiece.id, designer.id, 'complete', 'Entregue!');
  assert.equal(completed.status, 'concluido');

  // Non-admin cannot edit details or delete
  assert.throws(
    () => updatePieceDetails(portalPiece.id, pedro.id, { title: 'Tentativa não autorizada' }),
    (err: unknown) => err instanceof HttpError && err.status === 403
  );
  assert.throws(
    () => deletePiece(portalPiece.id, agency.id),
    (err: unknown) => err instanceof HttpError && err.status === 403
  );

  // Admin can edit metadata and delete
  const edited = updatePieceDetails(portalPiece.id, admin.id, {
    title: 'Campanha Vacinação Revisada',
    isUrgent: true,
    urgencyReason: 'Diretoria antecipou data',
  });
  assert.equal(edited.title, 'Campanha Vacinação Revisada');
  assert.equal(edited.isUrgent, true);

  const del = deletePiece(portalPiece.id, admin.id);
  assert.equal(del.deletedId, portalPiece.id);
  assert.equal(del.pieces.length, 0);
});

test('validateImageOrAssetUrl blocks unsafe SVG scripts and invalid data URIs', () => {
  const safePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal(validateImageOrAssetUrl(safePng, 100_000, 'teste'), safePng);

  const evilSvg = `data:image/svg+xml;base64,${Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64')}`;
  assert.throws(
    () => validateImageOrAssetUrl(evilSvg, 100_000, 'svg'),
    (err: unknown) => err instanceof HttpError && err.status === 400
  );

  assert.throws(
    () => validateImageOrAssetUrl('javascript:alert(1)', 100_000, 'url'),
    (err: unknown) => err instanceof HttpError && err.status === 400
  );
});

test('restoreFromCloudSnapshot validates membership and skips malformed imported pieces', () => {
  const { member: admin, settings } = bootstrapFirstAdmin('mauricio', 'AdminPass!123');
  const nextSettings = {
    ...settings,
    companyName: 'Unimed Teresina',
  };
  updateSettings(nextSettings, admin.id);

  assert.throws(
    () =>
      restoreFromCloudSnapshot({
        verifiedEmail: 'desconhecido@outro.com',
        snapshot: { nextNumber: 1, settings: nextSettings, pieces: [], credentials: {} },
      }),
    (err: unknown) => err instanceof HttpError && err.status === 403
  );

  const restored = restoreFromCloudSnapshot({
    verifiedEmail: 'mauriciopdas@gmail.com',
    force: true,
    snapshot: {
      nextNumber: 5,
      settings: { ...nextSettings, configRevision: 10, websiteUrl: 'javascript:alert(1)' },
      pieces: [
        // Malformed piece should be skipped safely
        { id: '', number: -1 } as never,
        // Valid piece
        {
          id: 'piece-3',
          number: 3,
          protocol: 'MKT-2026-20261204000003',
          title: 'Banner Institucional',
          format: 'Arte / Social Media',
          channel: 'Site Institucional',
          origin: 'marketing',
          requesterId: admin.id,
          requesterName: 'Marina',
          status: 'aprovado',
          currentVersion: 1,
          dueDate: '2026-12-22',
          createdAt: '2026-12-04T10:00:00.000Z',
          updatedAt: '2026-12-04T12:00:00.000Z',
          briefing: 'Banner institucional.',
          approvalChain: [],
          currentApproverIndex: 0,
          requiresAgencyApproval: false,
          versions: [
            {
              version: 1,
              fileUrl: 'javascript:bad()',
              notes: 'ok',
              submittedBy: 'Design',
              submittedAt: '2026-12-04T11:00:00.000Z',
            },
          ],
          history: [],
          designSyncedAt: '2026-12-04T12:00:00.000Z',
        },
      ],
      credentials: {},
    },
  });

  assert.equal(restored.restored, true);
  assert.equal(restored.settings.websiteUrl, undefined);
  assert.equal(restored.pieces.length, 1);
  assert.equal(restored.pieces[0].versions[0].fileUrl, undefined);
});
