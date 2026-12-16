import crypto from 'crypto';

// Runtime-generated fallback ensures zero hardcoded secrets in source or .env.example
const SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET && process.env.AUTH_SESSION_SECRET.trim().length >= 16
    ? process.env.AUTH_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SSE_TICKET_TTL_MS = 2 * 60 * 1000; // 2 minutes
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 15;

interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
  jti: string;
}

const revokedTokens = new Map<string, number>();
const sseTickets = new Map<string, { memberId: string; expiresAt: number }>();
const failedLoginMap = new Map<string, { count: number; resetAt: number }>();
const endpointRateMap = new Map<string, { count: number; resetAt: number }>();

function cleanupExpiredMaps(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp <= now) revokedTokens.delete(jti);
  }
  for (const [ticket, info] of sseTickets.entries()) {
    if (info.expiresAt <= now) sseTickets.delete(ticket);
  }
  for (const [key, entry] of failedLoginMap.entries()) {
    if (entry.resetAt <= now) failedLoginMap.delete(key);
  }
  for (const [key, entry] of endpointRateMap.entries()) {
    if (entry.resetAt <= now) endpointRateMap.delete(key);
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(
  password: string,
  storedHash: string | undefined
): boolean {
  if (!storedHash || !password) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function generateRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function hashRecoveryCode(code: string): string {
  const normalized = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return hashPassword(normalized);
}

export function verifyRecoveryCode(
  code: string,
  storedHash: string | undefined
): boolean {
  const normalized = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (normalized.length < 6) return false;
  return verifyPassword(normalized, storedHash);
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf-8');
}

export function signSessionToken(memberId: string): string {
  const now = Date.now();
  const payload: SessionPayload = {
    sub: memberId,
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const body = toBase64Url(JSON.stringify(payload));
  const sig = toBase64Url(
    crypto.createHmac('sha256', SESSION_SECRET).update(body).digest()
  );
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined): { memberId: string } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  try {
    const expectedSig = toBase64Url(
      crypto.createHmac('sha256', SESSION_SECRET).update(body).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const payload = JSON.parse(fromBase64Url(body)) as SessionPayload;
    if (!payload?.sub || !payload?.exp || payload.exp <= Date.now()) {
      return null;
    }
    if (revokedTokens.has(payload.jti)) {
      return null;
    }
    return { memberId: payload.sub };
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string | undefined): void {
  if (!token) return;
  cleanupExpiredMaps();
  const parts = token.split('.');
  if (parts.length !== 2) return;
  try {
    const payload = JSON.parse(fromBase64Url(parts[0])) as SessionPayload;
    if (payload?.jti && payload?.exp) {
      revokedTokens.set(payload.jti, payload.exp);
    }
  } catch {
    // ignore malformed token
  }
}

export function issueSseTicket(memberId: string): string {
  cleanupExpiredMaps();
  const ticket = crypto.randomBytes(24).toString('hex');
  sseTickets.set(ticket, {
    memberId,
    expiresAt: Date.now() + SSE_TICKET_TTL_MS,
  });
  return ticket;
}

export function verifySseTicket(ticket: string | undefined): { memberId: string } | null {
  if (!ticket) return null;
  cleanupExpiredMaps();
  const entry = sseTickets.get(ticket);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) sseTickets.delete(ticket);
    return null;
  }
  return { memberId: entry.memberId };
}

export function isRateLimited(key: string): boolean {
  cleanupExpiredMaps();
  const entry = failedLoginMap.get(key);
  if (!entry) return false;
  if (entry.resetAt <= Date.now()) {
    failedLoginMap.delete(key);
    return false;
  }
  return entry.count >= RATE_LIMIT_MAX_ATTEMPTS;
}

export function recordFailedLogin(key: string): void {
  const now = Date.now();
  const existing = failedLoginMap.get(key);
  if (!existing || existing.resetAt <= now) {
    failedLoginMap.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

export function clearFailedLogin(key: string): void {
  failedLoginMap.delete(key);
}

export function checkEndpointRateLimit(
  bucket: string,
  clientKey: string,
  maxRequests = 30,
  windowMs = RATE_LIMIT_WINDOW_MS
): { allowed: boolean; retryAfterSec: number } {
  cleanupExpiredMaps();
  const now = Date.now();
  const mapKey = `${bucket}:${clientKey}`;
  const entry = endpointRateMap.get(mapKey);
  if (!entry || entry.resetAt <= now) {
    endpointRateMap.set(mapKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function clearAllRateLimits(): void {
  failedLoginMap.clear();
  endpointRateMap.clear();
}

