import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import {
  buildMimeRawMessage,
  createApp,
  sanitizeAttachmentFilename,
} from '../server.ts';
import { clearAllRateLimits } from '../server/auth.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zaaz-api-test-'));
const tempDbPath = path.join(tmpDir, 'api-db.json');
process.env.ZAAZ_DB_PATH = tempDbPath;

let server: Server;
let baseUrl = '';

before(async () => {
  const { app } = await createApp({ mountVite: false });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

beforeEach(() => {
  clearAllRateLimits();
  if (fs.existsSync(tempDbPath)) {
    fs.unlinkSync(tempDbPath);
  }
});

after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  delete process.env.ZAAZ_DB_PATH;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('GET /api/health, /api/auth/status, /api/public/form-config respond 200 and /api/pieces requires auth', async () => {
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  const healthBody = (await health.json()) as { ok: boolean; status: string };
  assert.equal(healthBody.ok, true);

  const authStatus = await fetch(`${baseUrl}/api/auth/status`);
  assert.equal(authStatus.status, 200);
  const statusJson = (await authStatus.json()) as { bootstrapRequired: boolean };
  assert.equal(statusJson.bootstrapRequired, true);

  const pubCfg = await fetch(`${baseUrl}/api/public/form-config`);
  assert.equal(pubCfg.status, 200);

  const unauthPieces = await fetch(`${baseUrl}/api/pieces`);
  assert.equal(unauthPieces.status, 401);
});

test('Full HTTP flow: bootstrap, login, public portal submit, receipt check, admin patch & delete', async () => {
  const bootRes = await fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'mauricio', password: 'AdminPassword!123' }),
  });
  assert.equal(bootRes.status, 200);

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'mauricio', password: 'AdminPassword!123' }),
  });
  assert.equal(loginRes.status, 200);
  const { token } = (await loginRes.json()) as { token: string };
  assert.ok(token);

  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(meRes.status, 200);

  // Public portal piece creation strips internal fields in response
  const createRes = await fetch(`${baseUrl}/api/pieces`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      initialMode: 'client_portal',
      title: 'Folder Vacinação 2026',
      format: 'Impresso / PDV',
      channel: 'Comunicação Interna / Endomarketing',
      requesterCustomName: 'Beatriz Alves',
      requesterEmail: 'beatriz@unimedteresina.com.br',
      clientDepartment: 'Recursos Humanos (RH)',
      dueDate: '2026-12-28',
      briefing: 'Criar folder A5 frente e verso.',
    }),
  });
  assert.equal(createRes.status, 201);
  const { piece } = (await createRes.json()) as {
    piece: { id: string; protocol: string; assignedDesignName?: string; approvalChain: unknown[] };
  };
  assert.equal(piece.assignedDesignName, undefined);
  assert.equal(piece.approvalChain.length, 0);

  const receiptRes = await fetch(
    `${baseUrl}/api/public/pieces/${encodeURIComponent(piece.id)}/receipt?protocol=${encodeURIComponent(
      piece.protocol
    )}`
  );
  assert.equal(receiptRes.status, 200);

  // Admin updates appearance settings via PUT /api/settings
  const meJson = (await meRes.json()) as { settings: Record<string, unknown> };
  const settingsRes = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...meJson.settings,
      appearance: {
        presetId: 'ardosia-noturna',
        appBackgroundColor: '#0F172A',
        sidebarBackgroundColor: '#090E1A',
        sidebarTextColor: '#F1F5F9',
        headerBackgroundColor: '#131C31',
        cardBackgroundColor: '#1E293B',
        cardBorderColor: '#334155',
        titleTextColor: '#F8FAFC',
        bodyTextColor: '#CBD5E1',
        mutedTextColor: '#94A3B8',
        displayFont: 'Manrope',
        bodyFont: 'Public Sans',
      },
    }),
  });
  assert.equal(settingsRes.status, 200);

  // Admin edits piece metadata
  const patchRes = await fetch(`${baseUrl}/api/pieces/${encodeURIComponent(piece.id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ title: 'Folder Vacinação Atualizado' }),
  });
  assert.equal(patchRes.status, 200);
  const patchJson = (await patchRes.json()) as { piece: { title: string } };
  assert.equal(patchJson.piece.title, 'Folder Vacinação Atualizado');

  // Admin deletes piece
  const delRes = await fetch(`${baseUrl}/api/pieces/${encodeURIComponent(piece.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(delRes.status, 200);

  // Logout revokes token
  await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const revokedRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(revokedRes.status, 401);
});

test('Malformed JSON returns 400 and MIME attachment helper sanitizes filenames/MIME types', async () => {
  const badJson = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"broken": ',
  });
  assert.equal(badJson.status, 400);

  const safeName = sanitizeAttachmentFilename('evil\r\n"../../file.png');
  assert.equal(safeName.includes('\r'), false);
  assert.equal(safeName.includes('\n'), false);
  assert.equal(safeName.includes('"'), false);

  const rawMime = buildMimeRawMessage({
    to: 'destino@unimedteresina.com.br',
    subject: 'Peça Concluída',
    textBody: 'Texto simples',
    htmlBody: '<p>HTML</p>',
    attachment: {
      filename: 'arte.png',
      mimeType: 'image/png',
      base64Data: 'AAAA',
    },
  });
  assert.ok(rawMime.length > 20);

  assert.throws(() =>
    buildMimeRawMessage({
      to: 'destino@unimedteresina.com.br',
      subject: 'Teste',
      textBody: 'Texto',
      htmlBody: '<p>HTML</p>',
      attachment: {
        filename: 'payload.html',
        mimeType: 'text/html',
        base64Data: 'AAAA',
      },
    })
  );
});
