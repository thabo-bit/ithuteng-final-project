import crypto from 'crypto';

export type PortalRole = 'admin' | 'teacher' | 'learner' | 'parent';

export interface JwtClaims {
  sub: string;
  uid: string;
  email: string;
  fullName: string;
  role: PortalRole;
  email_verified: boolean;
  authSource: 'firebase' | 'custom_jwt';
  tokenType: 'access' | 'refresh';
  iss: string;
  aud: string;
  jti: string;
  iat: number;
  exp: number;
}

export interface TeachingAssignmentInput {
  grade: string;
  subjectId: string;
  subjectName?: string;
}

export interface CustomPortalAccount {
  uid: string;
  email: string;
  fullName: string;
  role: PortalRole;
  grade?: string;
  subjectIds?: string[];
  teachingAssignments?: TeachingAssignmentInput[];
  status: 'active' | 'inactive' | 'restricted';
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

const JWT_ISSUER = 'ithuteng-lms';
const JWT_AUDIENCE = 'ithuteng-api';
const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const EPHEMERAL_JWT_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSigningSecret(): string {
  const envSecret = (process.env.JWT_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return envSecret;
  }
  return EPHEMERAL_JWT_SECRET;
}

export const BOOTSTRAP_ADMIN_EMAILS = [
  'maven8562@gmail.com',
  'richardramashala6@gmail.com',
];

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return BOOTSTRAP_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

// Track revoked JWT IDs (jti -> exp epoch seconds)
const revokedJtis = new Map<string, number>();

function pruneRevokedJtis(): void {
  const now = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of revokedJtis.entries()) {
    if (exp <= now) {
      revokedJtis.delete(jti);
    }
  }
}

export function revokeJwtId(jti: string | undefined, exp?: number): void {
  if (!jti) return;
  pruneRevokedJtis();
  const fallbackExp = Math.floor(Date.now() / 1000) + REFRESH_TTL_SECONDS;
  revokedJtis.set(jti, exp && exp > 0 ? exp : fallbackExp);
}

export function isJwtRevoked(jti: string | undefined): boolean {
  if (!jti) return false;
  pruneRevokedJtis();
  return revokedJtis.has(jti);
}

// Scrypt password hashing (per-user 16-byte random salt + constant-time verification)
export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, saltHex, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf-8') : input;
  return buf.toString('base64url');
}

function base64UrlDecodeToString(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

function signHs256(claims: JwtClaims): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${header}.${payload}`;
  const sig = crypto
    .createHmac('sha256', getJwtSigningSecret())
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${sig}`;
}

export function issueJwtPair(identity: {
  uid: string;
  email: string;
  fullName: string;
  role: PortalRole;
  email_verified: boolean;
  authSource: 'firebase' | 'custom_jwt';
}): {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  expiresAtIso: string;
  session: {
    uid: string;
    email: string;
    fullName: string;
    role: PortalRole;
    email_verified: boolean;
    authSource: 'firebase' | 'custom_jwt';
  };
} {
  const now = Math.floor(Date.now() / 1000);
  const accessExp = now + ACCESS_TTL_SECONDS;
  const refreshExp = now + REFRESH_TTL_SECONDS;

  const base = {
    sub: identity.uid,
    uid: identity.uid,
    email: identity.email.trim().toLowerCase(),
    fullName: identity.fullName.trim() || identity.email.split('@')[0] || 'Ithuteng User',
    role: identity.role,
    email_verified: identity.email_verified,
    authSource: identity.authSource,
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
  };

  const accessToken = signHs256({
    ...base,
    tokenType: 'access',
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: accessExp,
  });

  const refreshToken = signHs256({
    ...base,
    tokenType: 'refresh',
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: refreshExp,
  });

  return {
    accessToken,
    refreshToken,
    expiresInSeconds: ACCESS_TTL_SECONDS,
    expiresAtIso: new Date(accessExp * 1000).toISOString(),
    session: {
      uid: base.uid,
      email: base.email,
      fullName: base.fullName,
      role: base.role,
      email_verified: base.email_verified,
      authSource: base.authSource,
    },
  };
}

export function verifyNodeJwt(
  token: string,
  expectedType: 'access' | 'refresh' = 'access'
): JwtClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(base64UrlDecodeToString(headerB64)) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256' || header.typ !== 'JWT') {
      return null;
    }

    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac('sha256', getJwtSigningSecret())
      .update(signingInput)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const claims = JSON.parse(base64UrlDecodeToString(payloadB64)) as JwtClaims;
    const now = Math.floor(Date.now() / 1000);
    if (
      claims.iss !== JWT_ISSUER ||
      claims.aud !== JWT_AUDIENCE ||
      claims.tokenType !== expectedType ||
      typeof claims.exp !== 'number' ||
      claims.exp <= now ||
      !claims.uid ||
      !claims.email ||
      !claims.jti ||
      isJwtRevoked(claims.jti)
    ) {
      return null;
    }

    return claims;
  } catch {
    return null;
  }
}

// Custom institutional authentication store (zero hardcoded credentials)
const customUsersByEmail = new Map<string, CustomPortalAccount>();
let claimedAdminEmail: string | null = null;
let bootstrapLock = false;

export function hasEnvAdminPasscode(): boolean {
  return Boolean((process.env.ADMIN_ACCESS_PASSCODE || '').trim());
}

export function isFirstRunAdminClaimAvailable(): boolean {
  return !hasEnvAdminPasscode() && claimedAdminEmail === null && !bootstrapLock;
}

export function getCustomAccountByEmail(email: string): CustomPortalAccount | undefined {
  return customUsersByEmail.get(email.trim().toLowerCase());
}

export function upsertCustomPortalAccount(params: {
  uid?: string;
  email: string;
  fullName: string;
  role: PortalRole;
  grade?: string;
  subjectIds?: string[];
  teachingAssignments?: TeachingAssignmentInput[];
  status?: 'active' | 'inactive' | 'restricted';
  password?: string;
}): CustomPortalAccount {
  const cleanEmail = params.email.trim().toLowerCase();
  const existing = customUsersByEmail.get(cleanEmail);
  const now = new Date().toISOString();
  const passwordHash = params.password
    ? hashPasswordScrypt(params.password)
    : existing?.passwordHash || '';

  const account: CustomPortalAccount = {
    uid: params.uid || existing?.uid || `custom_${crypto.randomBytes(8).toString('hex')}`,
    email: cleanEmail,
    fullName: params.fullName.trim() || existing?.fullName || cleanEmail.split('@')[0],
    role: params.role,
    grade: params.grade ?? existing?.grade,
    subjectIds: params.subjectIds ?? existing?.subjectIds,
    teachingAssignments: params.teachingAssignments ?? existing?.teachingAssignments,
    status: params.status ?? existing?.status ?? 'active',
    passwordHash,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  customUsersByEmail.set(cleanEmail, account);
  return account;
}

export function claimFirstRunAdmin(params: {
  email: string;
  fullName?: string;
  password: string;
}): CustomPortalAccount {
  if (!isFirstRunAdminClaimAvailable()) {
    throw new Error('Administrator access has already been initialized for this server.');
  }
  bootstrapLock = true;
  try {
    const cleanEmail = params.email.trim().toLowerCase();
    const account = upsertCustomPortalAccount({
      email: cleanEmail,
      fullName: params.fullName?.trim() || 'Ithuteng Principal Admin',
      role: 'admin',
      grade: 'All',
      status: 'active',
      password: params.password,
    });
    claimedAdminEmail = cleanEmail;
    return account;
  } catch (err) {
    bootstrapLock = false;
    throw err;
  }
}

export function verifyCustomCredentials(
  email: string,
  password: string
): CustomPortalAccount | null {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) return null;

  // Option A: Check ADMIN_ACCESS_PASSCODE env secret for designated admin emails
  const envPasscode = (process.env.ADMIN_ACCESS_PASSCODE || '').trim();
  if (envPasscode && isBootstrapAdminEmail(cleanEmail)) {
    const providedBuf = Buffer.from(password, 'utf-8');
    const expectedBuf = Buffer.from(envPasscode, 'utf-8');
    if (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      const existing = customUsersByEmail.get(cleanEmail);
      return (
        existing ||
        upsertCustomPortalAccount({
          email: cleanEmail,
          fullName: 'Ithuteng Administrator',
          role: 'admin',
          grade: 'All',
          status: 'active',
        })
      );
    }
  }

  // Option B: Check server-side scrypt hashed credential record
  const account = customUsersByEmail.get(cleanEmail);
  if (!account || !account.passwordHash || account.status !== 'active') {
    return null;
  }
  if (!verifyPasswordScrypt(password, account.passwordHash)) {
    return null;
  }
  return account;
}

// Sliding-window rate limiter for auth & sensitive endpoints
export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const hits = new Map<string, number[]>();

  return (key: string): { allowed: boolean; retryAfterSeconds: number } => {
    const now = Date.now();
    const windowStart = now - options.windowMs;
    const prev = hits.get(key) || [];
    const recent = prev.filter((ts) => ts > windowStart);

    if (recent.length >= options.maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      hits.set(key, recent);
      return { allowed: false, retryAfterSeconds };
    }

    recent.push(now);
    hits.set(key, recent);
    return { allowed: true, retryAfterSeconds: 0 };
  };
}
