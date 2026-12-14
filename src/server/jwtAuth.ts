import crypto from 'crypto';
import { getSupabaseAdminClient } from './supabaseAdmin.ts';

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

interface PortalAccountRow {
  uid: string;
  email: string;
  full_name: string;
  role: PortalRole;
  grade: string | null;
  subject_ids: string[] | null;
  teaching_assignments: TeachingAssignmentInput[] | null;
  status: 'active' | 'inactive' | 'restricted';
  password_hash: string;
  created_at: string;
  updated_at: string;
}

const JWT_ISSUER = 'ithuteng-lms';
const JWT_AUDIENCE = 'ithuteng-api';
const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const INSECURE_SECRET_EXAMPLES = new Set([
  'changeme',
  'change-me',
  'secret',
  'your-secret',
  'your_jwt_secret',
  'my_jwt_secret',
  'default',
]);

let devEphemeralJwtSecret: string | null = null;
let loggedDevJwtWarning = false;

export function isProductionRuntime(): boolean {
  return (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

export function validateJwtStartupConfig(): void {
  const envSecret = (process.env.JWT_SECRET || '').trim();
  if (isProductionRuntime()) {
    if (!envSecret || envSecret.length < 32 || INSECURE_SECRET_EXAMPLES.has(envSecret.toLowerCase())) {
      throw new Error(
        'FATAL: JWT_SECRET environment variable must be set to a strong random string (at least 32 characters) in production.'
      );
    }
  } else if (!envSecret && !loggedDevJwtWarning) {
    loggedDevJwtWarning = true;
    console.warn(
      '[Auth] JWT_SECRET is not set; using a temporary development-only signing secret. Set JWT_SECRET (32+ chars) before deploying.'
    );
  }
}

function getJwtSigningSecret(): string {
  const envSecret = (process.env.JWT_SECRET || '').trim();
  if (envSecret.length >= 32 && !INSECURE_SECRET_EXAMPLES.has(envSecret.toLowerCase())) {
    return envSecret;
  }
  if (isProductionRuntime()) {
    throw new Error(
      'JWT_SECRET is missing or shorter than 32 characters in production. Refusing to sign or verify tokens.'
    );
  }
  if (envSecret.length >= 16) {
    return envSecret;
  }
  if (!devEphemeralJwtSecret) {
    devEphemeralJwtSecret = crypto.randomBytes(32).toString('hex');
  }
  return devEphemeralJwtSecret;
}

export const BOOTSTRAP_ADMIN_EMAILS = [
  'maven8562@gmail.com',
  'richardramashala6@gmail.com',
];

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return BOOTSTRAP_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

// Local-only fallback caches (used only when Supabase is not configured in local dev,
// plus fast in-process revocation cache backed by Supabase revoked_jwts table).
const localRevokedJtis = new Map<string, number>();
const devOnlyUsersByEmail = new Map<string, CustomPortalAccount>();
let devOnlyClaimedAdminEmail: string | null = null;
let bootstrapLock = false;
let lastRevocationPruneMs = 0;

function pruneLocalRevokedJtis(): void {
  const now = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of localRevokedJtis.entries()) {
    if (exp <= now) {
      localRevokedJtis.delete(jti);
    }
  }
}

export async function revokeJwtId(
  jti: string | undefined,
  exp?: number,
  tokenType: 'access' | 'refresh' = 'refresh',
  subjectUid?: string
): Promise<void> {
  if (!jti) return;
  pruneLocalRevokedJtis();
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresEpoch = exp && exp > nowSec ? exp : nowSec + REFRESH_TTL_SECONDS;
  localRevokedJtis.set(jti, expiresEpoch);

  const supabase = getSupabaseAdminClient();
  if (!supabase) return;

  try {
    const expiresIso = new Date(expiresEpoch * 1000).toISOString();
    await supabase.from('revoked_jwts').upsert(
      {
        jti,
        token_type: tokenType,
        subject_uid: subjectUid ?? null,
        expires_at: expiresIso,
      },
      { onConflict: 'jti' }
    );

    if (Date.now() - lastRevocationPruneMs > 15 * 60 * 1000) {
      lastRevocationPruneMs = Date.now();
      void supabase
        .from('revoked_jwts')
        .delete()
        .lt('expires_at', new Date().toISOString())
        .then(() => undefined, () => undefined);
    }
  } catch (err) {
    console.error('[Auth] Failed to persist revoked JWT record:', err instanceof Error ? err.message : err);
  }
}

export async function isJwtRevoked(jti: string | undefined): Promise<boolean> {
  if (!jti) return false;
  pruneLocalRevokedJtis();
  if (localRevokedJtis.has(jti)) {
    return true;
  }

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return false;
  }

  try {
    const { data, error } = await supabase
      .from('revoked_jwts')
      .select('jti, expires_at')
      .eq('jti', jti)
      .maybeSingle();

    if (error) {
      console.error('[Auth] Failed to check revoked JWT store:', error.message);
      return false;
    }
    if (!data) return false;

    const expSec = Math.floor(Date.parse(data.expires_at) / 1000);
    if (Number.isFinite(expSec) && expSec > Math.floor(Date.now() / 1000)) {
      localRevokedJtis.set(jti, expSec);
      return true;
    }
    return false;
  } catch {
    return false;
  }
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

export async function verifyNodeJwt(
  token: string,
  expectedType: 'access' | 'refresh' = 'access'
): Promise<JwtClaims | null> {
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
      !claims.jti
    ) {
      return null;
    }

    if (await isJwtRevoked(claims.jti)) {
      return null;
    }

    return claims;
  } catch {
    return null;
  }
}

function mapRowToAccount(row: PortalAccountRow): CustomPortalAccount {
  return {
    uid: row.uid,
    email: row.email.trim().toLowerCase(),
    fullName: row.full_name,
    role: row.role,
    grade: row.grade ?? undefined,
    subjectIds: Array.isArray(row.subject_ids) ? row.subject_ids : undefined,
    teachingAssignments: Array.isArray(row.teaching_assignments)
      ? row.teaching_assignments
      : undefined,
    status: row.status,
    passwordHash: row.password_hash || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function hasEnvAdminPasscode(): boolean {
  return Boolean((process.env.ADMIN_ACCESS_PASSCODE || '').trim());
}

export async function isFirstRunAdminClaimAvailable(): Promise<boolean> {
  if (hasEnvAdminPasscode() || bootstrapLock) {
    return false;
  }
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    if (isProductionRuntime()) return false;
    return devOnlyClaimedAdminEmail === null;
  }

  try {
    const { count, error } = await supabase
      .from('portal_accounts')
      .select('uid', { head: true, count: 'exact' })
      .eq('role', 'admin');
    if (error) {
      console.error('[Auth] Failed checking admin bootstrap state:', error.message);
      return false;
    }
    return (count ?? 0) === 0;
  } catch {
    return false;
  }
}

export async function getCustomAccountByEmail(
  email: string
): Promise<CustomPortalAccount | undefined> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return undefined;

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    if (isProductionRuntime()) {
      throw new Error('Supabase PostgreSQL is not configured on the production backend.');
    }
    return devOnlyUsersByEmail.get(cleanEmail);
  }

  const { data, error } = await supabase
    .from('portal_accounts')
    .select(
      'uid, email, full_name, role, grade, subject_ids, teaching_assignments, status, password_hash, created_at, updated_at'
    )
    .eq('email', cleanEmail)
    .maybeSingle();

  if (error) {
    throw new Error(`Database lookup failed: ${error.message}`);
  }

  return data ? mapRowToAccount(data as PortalAccountRow) : undefined;
}

export async function upsertCustomPortalAccount(params: {
  uid?: string;
  email: string;
  fullName: string;
  role: PortalRole;
  grade?: string;
  subjectIds?: string[];
  teachingAssignments?: TeachingAssignmentInput[];
  status?: 'active' | 'inactive' | 'restricted';
  password?: string;
}): Promise<CustomPortalAccount> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Account email is required.');
  }

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    if (isProductionRuntime()) {
      throw new Error('Supabase PostgreSQL is required to persist portal accounts in production.');
    }
    const existing = devOnlyUsersByEmail.get(cleanEmail);
    const now = new Date().toISOString();
    const account: CustomPortalAccount = {
      uid: params.uid || existing?.uid || `custom_${crypto.randomBytes(8).toString('hex')}`,
      email: cleanEmail,
      fullName: params.fullName.trim() || existing?.fullName || cleanEmail.split('@')[0],
      role: params.role,
      grade: params.grade ?? existing?.grade,
      subjectIds: params.subjectIds ?? existing?.subjectIds,
      teachingAssignments: params.teachingAssignments ?? existing?.teachingAssignments,
      status: params.status ?? existing?.status ?? 'active',
      passwordHash: params.password
        ? hashPasswordScrypt(params.password)
        : existing?.passwordHash || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    devOnlyUsersByEmail.set(cleanEmail, account);
    return account;
  }

  const existing = await getCustomAccountByEmail(cleanEmail);
  const resolvedUid = params.uid?.trim() || existing?.uid || `custom_${crypto.randomBytes(8).toString('hex')}`;
  const resolvedPasswordHash = params.password
    ? hashPasswordScrypt(params.password)
    : existing?.passwordHash || '';

  const rowPayload = {
    uid: resolvedUid,
    email: cleanEmail,
    full_name: params.fullName.trim() || existing?.fullName || cleanEmail.split('@')[0],
    role: params.role,
    grade: params.grade !== undefined ? params.grade : existing?.grade ?? null,
    subject_ids: params.subjectIds ?? existing?.subjectIds ?? [],
    teaching_assignments: params.teachingAssignments ?? existing?.teachingAssignments ?? [],
    status: params.status ?? existing?.status ?? 'active',
    password_hash: resolvedPasswordHash,
  };

  const { data, error } = await supabase
    .from('portal_accounts')
    .upsert(rowPayload, { onConflict: 'email' })
    .select(
      'uid, email, full_name, role, grade, subject_ids, teaching_assignments, status, password_hash, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to persist portal account.');
  }

  return mapRowToAccount(data as PortalAccountRow);
}

export async function claimFirstRunAdmin(params: {
  email: string;
  fullName?: string;
  password: string;
}): Promise<CustomPortalAccount> {
  const available = await isFirstRunAdminClaimAvailable();
  if (!available) {
    throw new Error('Administrator access has already been initialized for this server.');
  }
  bootstrapLock = true;
  try {
    const cleanEmail = params.email.trim().toLowerCase();
    const account = await upsertCustomPortalAccount({
      email: cleanEmail,
      fullName: params.fullName?.trim() || 'Ithuteng Principal Admin',
      role: 'admin',
      grade: 'All',
      status: 'active',
      password: params.password,
    });
    devOnlyClaimedAdminEmail = cleanEmail;
    return account;
  } catch (err) {
    bootstrapLock = false;
    throw err;
  }
}

export async function verifyCustomCredentials(
  email: string,
  password: string
): Promise<CustomPortalAccount | null> {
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
      const existing = await getCustomAccountByEmail(cleanEmail).catch(() => undefined);
      if (existing) {
        if (existing.status !== 'active') return null;
        return existing;
      }
      return await upsertCustomPortalAccount({
        email: cleanEmail,
        fullName: 'Ithuteng Administrator',
        role: 'admin',
        grade: 'All',
        status: 'active',
      });
    }
  }

  // Option B: Check server-side scrypt hashed credential record in Supabase PostgreSQL
  const account = await getCustomAccountByEmail(cleanEmail);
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
