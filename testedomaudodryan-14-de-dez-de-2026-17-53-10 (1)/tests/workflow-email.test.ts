import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_TEAM_MEMBERS, DEFAULT_WORKSPACE_SETTINGS } from '../src/constants.ts';
import type { Piece, WorkspaceSettings } from '../src/types.ts';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  getContrastRatio,
  sanitizeAppearance,
} from '../src/utils/appearance.ts';
import {
  buildCompletionEmailContent,
  buildConfirmationEmailContent,
  validateCorporateEmail,
} from '../src/utils/email.ts';
import {
  canAccessSection,
  getProtocolJourney,
  getShareableOrigin,
  isPrivateDevOrigin,
  isTurnOfMember,
  sanitizeExternalUrl,
} from '../src/utils/workflow.ts';

function makeSettings(): WorkspaceSettings {
  return structuredClone(DEFAULT_WORKSPACE_SETTINGS);
}

function makePiece(overrides: Partial<Piece> = {}): Piece {
  return {
    id: 'piece-1',
    number: 1,
    protocol: 'MKT-2026-20261204107919',
    title: 'Campanha Preventiva de Saúde',
    format: 'Arte / Social Media',
    channel: 'Instagram / Feed',
    origin: 'marketing',
    requesterId: 'cliente_interno',
    requesterName: 'Ana Paula',
    requesterEmail: 'anapaula@unimedteresina.com.br',
    clientDepartment: 'Comercial / Vendas',
    assignedDesignId: 'design_zaaz',
    assignedDesignName: 'Design Secreto Interno',
    assignmentReason: 'Atribuído automaticamente para menor fila',
    status: 'pedido_design',
    currentVersion: 1,
    dueDate: '2026-12-10',
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T10:00:00.000Z',
    briefing: 'Briefing detalhado da campanha preventiva.',
    approvalChain: [
      {
        order: 1,
        memberId: 'pedro',
        memberName: 'Pedro',
        isFinal: false,
        status: 'pending',
      },
      {
        order: 2,
        memberId: 'marina',
        memberName: 'Marina',
        isFinal: true,
        status: 'pending',
      },
    ],
    currentApproverIndex: 0,
    requiresAgencyApproval: false,
    versions: [],
    history: [],
    designSyncedAt: '2026-12-04T10:00:00.000Z',
    ...overrides,
  };
}

test('sanitizeExternalUrl accepts safe https/http/domain and blocks unsafe protocols', () => {
  assert.equal(sanitizeExternalUrl('https://unimed.com.br/portal'), 'https://unimed.com.br/portal');
  assert.equal(sanitizeExternalUrl('unimed.com.br/comunicacao'), 'https://unimed.com.br/comunicacao');
  assert.equal(sanitizeExternalUrl('http://localhost:3000/'), 'http://localhost:3000/');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalUrl('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeExternalUrl('   '), null);
});

test('validateCorporateEmail blocks personal domains and enforces optional allowlist', () => {
  const personal = validateCorporateEmail('pessoa@gmail.com');
  assert.equal(personal.valid, false);

  const corpNoList = validateCorporateEmail('Ana.Paula@UnimedTeresina.com.br');
  assert.equal(corpNoList.valid, true);
  assert.equal(corpNoList.normalized, 'ana.paula@unimedteresina.com.br');

  const mismatch = validateCorporateEmail('joao@outraempresa.com.br', ['unimedteresina.com.br']);
  assert.equal(mismatch.valid, false);

  const subdomainOk = validateCorporateEmail('joao@mkt.unimedteresina.com.br', ['unimedteresina.com.br']);
  assert.equal(subdomainOk.valid, true);
});

test('getProtocolJourney calculates stage states and completion percentages accurately', () => {
  const inProd = getProtocolJourney(makePiece({ status: 'em_producao' }));
  assert.equal(inProd.progressPercent, 42);
  assert.equal(inProd.stages.find((s) => s.key === 'producao')?.state, 'active');

  const revision = getProtocolJourney(makePiece({ status: 'ajustes_pedidos' }));
  assert.equal(revision.stages.find((s) => s.key === 'producao')?.state, 'revision');

  const doneWithAgency = getProtocolJourney(
    makePiece({ status: 'concluido', requiresAgencyApproval: true })
  );
  assert.equal(doneWithAgency.progressPercent, 100);
  assert.ok(doneWithAgency.stages.some((s) => s.key === 'agencia' && s.state === 'done'));
});

test('isTurnOfMember and canAccessSection enforce role isolation correctly', () => {
  const settings = makeSettings();
  const marinaAdmin = DEFAULT_TEAM_MEMBERS.find((m) => m.id === 'marina')!;
  const pedroApprover = DEFAULT_TEAM_MEMBERS.find((m) => m.id === 'pedro')!;
  const designMember = DEFAULT_TEAM_MEMBERS.find((m) => m.id === 'design_zaaz')!;
  const agencyMember = DEFAULT_TEAM_MEMBERS.find((m) => m.id === 'agencia_parceira')!;

  const designPiece = makePiece({ status: 'pedido_design', assignedDesignId: 'design_zaaz' });
  assert.equal(isTurnOfMember(designPiece, designMember), true);
  assert.equal(isTurnOfMember(designPiece, pedroApprover), false);

  const approvalPiece = makePiece({ status: 'aguardando_aprovacao' });
  assert.equal(isTurnOfMember(approvalPiece, pedroApprover), true);
  assert.equal(isTurnOfMember(approvalPiece, marinaAdmin), false);

  assert.equal(canAccessSection(designMember, 'design', settings), true);
  assert.equal(canAccessSection(designMember, 'configuracoes', settings), false);
  assert.equal(canAccessSection(designMember, 'painel', settings), false);

  assert.equal(canAccessSection(agencyMember, 'agencia', settings), true);
  assert.equal(canAccessSection(agencyMember, 'design', settings), false);
  assert.equal(canAccessSection(marinaAdmin, 'configuracoes', settings), true);
  assert.equal(canAccessSection(pedroApprover, 'configuracoes', settings), false);
});

test('sanitizeAppearance falls back safely on invalid fonts/colors and getContrastRatio computes WCAG ratio', () => {
  const sanitized = sanitizeAppearance({
    presetId: 'custom',
    appBackgroundColor: '#000',
    sidebarBackgroundColor: 'not-a-color',
    displayFont: 'Comic Sans MS',
    bodyFont: 'Lora',
  });
  assert.equal(sanitized.appBackgroundColor, '#000000');
  assert.equal(sanitized.sidebarBackgroundColor, DEFAULT_APPEARANCE_SETTINGS.sidebarBackgroundColor);
  assert.equal(sanitized.displayFont, DEFAULT_APPEARANCE_SETTINGS.displayFont);
  assert.equal(sanitized.bodyFont, 'Lora');

  const ratio = getContrastRatio('#000000', '#FFFFFF');
  assert.ok(ratio > 20.9 && ratio <= 21.01);
});

test('Confirmation and completion emails include protocol details without leaking internal designer queue', () => {
  const settings = makeSettings();
  settings.companyName = 'Unimed Teresina';
  settings.internalSectorName = 'Comunicação Interna';

  const piece = makePiece({
    status: 'concluido',
    versions: [
      {
        version: 2,
        fileUrl: 'https://drive.google.com/file/d/123',
        notes: 'Versão final aprovada.',
        submittedBy: 'Design',
        submittedAt: '2026-12-04T12:00:00.000Z',
      },
    ],
  });

  const confirm = buildConfirmationEmailContent(piece, settings);
  assert.match(confirm.subject, /MKT-2026-20261204107919/);
  assert.match(confirm.textBody, /Campanha Preventiva de Saúde/);
  assert.doesNotMatch(confirm.textBody, /Design Secreto Interno/);
  assert.doesNotMatch(confirm.htmlBody, /Design Secreto Interno/);
  assert.doesNotMatch(confirm.textBody, /Pedro|Marina/);

  const complete = buildCompletionEmailContent(piece, settings);
  assert.match(complete.subject, /Concluída/i);
  assert.equal(complete.safeFileUrl, 'https://drive.google.com/file/d/123');
  assert.doesNotMatch(complete.textBody, /Design Secreto Interno/);
});

test('getShareableOrigin converts private ais-dev host to shareable ais-pre host and keeps published origins intact', () => {
  assert.equal(
    isPrivateDevOrigin('https://ais-dev-rru3s5wlioqxlfypxeg7xo-536290504467.us-east5.run.app'),
    true
  );
  assert.equal(
    isPrivateDevOrigin('https://ais-pre-rru3s5wlioqxlfypxeg7xo-536290504467.us-east5.run.app'),
    false
  );
  assert.equal(
    getShareableOrigin('https://ais-dev-rru3s5wlioqxlfypxeg7xo-536290504467.us-east5.run.app'),
    'https://ais-pre-rru3s5wlioqxlfypxeg7xo-536290504467.us-east5.run.app'
  );
  assert.equal(
    getShareableOrigin('https://ais-pre-rru3s5wlioqxlfypxeg7xo-536290504467.us-east5.run.app'),
    'https://ais-pre-rru3s5wlioqxlfypxeg7xo-536290504467.us-east5.run.app'
  );
  assert.equal(
    getShareableOrigin('https://comunicacao.unimedteresina.com.br'),
    'https://comunicacao.unimedteresina.com.br'
  );
  assert.equal(getShareableOrigin(''), '');
});
