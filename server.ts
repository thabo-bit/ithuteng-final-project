import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import multer from 'multer';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI, Type } from '@google/genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  claimFirstRunAdmin,
  createRateLimiter,
  getCustomAccountByEmail,
  hasEnvAdminPasscode,
  isBootstrapAdminEmail,
  isFirstRunAdminClaimAvailable,
  issueJwtPair,
  revokeJwtId,
  upsertCustomPortalAccount,
  verifyCustomCredentials,
  verifyNodeJwt,
  type PortalRole,
} from './src/server/jwtAuth.ts';
import {
  computeBackendAnalytics,
  type AnalyticsAttendanceInput,
  type AnalyticsDirectoryInput,
  type AnalyticsSubjectInput,
  type AnalyticsSubmissionInput,
} from './src/server/analyticsEngine.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf-8')
) as { projectId: string; firestoreDatabaseId?: string };

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

const adminAuth = getAuth(adminApp);

function resolveGeminiApiKey(): string | undefined {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.API_KEY,
  ];
  return candidates.find(
    (k) => typeof k === 'string' && k.trim().length > 0 && k.trim() !== 'MY_GEMINI_API_KEY'
  )?.trim();
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseGeminiJson<T>(rawText: string | undefined, fallback = '{}'): T {
  const trimmed = (rawText ?? fallback).trim();
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(stripped || fallback) as T;
}

export interface AuthenticatedPrincipal {
  uid: string;
  email: string;
  fullName: string;
  role: PortalRole;
  email_verified: boolean;
  authSource: 'firebase' | 'custom_jwt';
  grade?: string;
  subjectIds?: string[];
  teachingAssignments?: Array<{ grade: string; subjectId: string; subjectName?: string }>;
  jti?: string;
  exp?: number;
}

interface AuthedRequest extends express.Request {
  user?: AuthenticatedPrincipal;
}

const authSensitiveLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
});

const tokenExchangeLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 60,
});

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || 'local';
}

function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

const VALID_ROLES = new Set<PortalRole>(['admin', 'teacher', 'learner', 'parent']);

interface FirestoreUserDocInfo {
  role?: PortalRole;
  fullName?: string;
  status?: 'active' | 'inactive' | 'restricted';
  grade?: string;
  subjectIds?: string[];
  teachingAssignments?: Array<{ grade: string; subjectId: string; subjectName?: string }>;
}

async function lookupFirestoreUserProfile(
  uid: string,
  firebaseIdToken: string
): Promise<FirestoreUserDocInfo | null> {
  if (!uid || !firebaseIdToken || !firebaseConfig.projectId) return null;
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(uid)}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${firebaseIdToken}` },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      fields?: Record<
        string,
        {
          stringValue?: string;
          arrayValue?: {
            values?: Array<{
              stringValue?: string;
              mapValue?: { fields?: Record<string, { stringValue?: string }> };
            }>;
          };
        }
      >;
    };
    const f = data.fields || {};
    const rawRole = f.role?.stringValue as PortalRole | undefined;
    const rawStatus = f.status?.stringValue as 'active' | 'inactive' | 'restricted' | undefined;
    const teachingAssignments: Array<{ grade: string; subjectId: string; subjectName?: string }> = [];
    for (const entry of f.teachingAssignments?.arrayValue?.values || []) {
      const mf = entry.mapValue?.fields;
      const grade = mf?.grade?.stringValue;
      const subjectId = mf?.subjectId?.stringValue;
      if (grade && subjectId) {
        teachingAssignments.push({
          grade,
          subjectId,
          subjectName: mf?.subjectName?.stringValue,
        });
      }
    }
    const subjectIds = (f.subjectIds?.arrayValue?.values || [])
      .map((item) => item.stringValue)
      .filter((val): val is string => Boolean(val));

    return {
      role: rawRole && VALID_ROLES.has(rawRole) ? rawRole : undefined,
      fullName: f.fullName?.stringValue,
      status: rawStatus,
      grade: f.grade?.stringValue,
      subjectIds: subjectIds.length ? subjectIds : undefined,
      teachingAssignments: teachingAssignments.length ? teachingAssignments : undefined,
    };
  } catch {
    return null;
  }
}

async function requireAuth(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  // 1. Check Node.js HS256 JWT first
  const jwtClaims = verifyNodeJwt(token, 'access');
  if (jwtClaims) {
    const customAccount = jwtClaims.email ? getCustomAccountByEmail(jwtClaims.email) : undefined;
    if (customAccount && customAccount.status !== 'active') {
      res.status(403).json({ error: 'Your account is currently inactive or restricted.' });
      return;
    }
    req.user = {
      uid: jwtClaims.uid,
      email: jwtClaims.email,
      fullName: customAccount?.fullName || jwtClaims.fullName,
      role: customAccount?.role || jwtClaims.role,
      email_verified: jwtClaims.email_verified,
      authSource: jwtClaims.authSource,
      grade: customAccount?.grade,
      subjectIds: customAccount?.subjectIds,
      teachingAssignments: customAccount?.teachingAssignments,
      jti: jwtClaims.jti,
      exp: jwtClaims.exp,
    };
    next();
    return;
  }

  // 2. Fallback to Firebase ID Token verification
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').trim().toLowerCase();
    const customAccount = email ? getCustomAccountByEmail(email) : undefined;
    const firestoreUser =
      !customAccount || !customAccount.teachingAssignments
        ? await lookupFirestoreUserProfile(decoded.uid, token)
        : null;

    if (firestoreUser?.status && firestoreUser.status !== 'active') {
      res.status(403).json({ error: 'Your account is currently inactive or restricted.' });
      return;
    }

    const role: PortalRole =
      decoded.email_verified && isBootstrapAdminEmail(email)
        ? 'admin'
        : firestoreUser?.role || customAccount?.role || 'learner';
    const fullName =
      (decoded.name as string | undefined) ||
      firestoreUser?.fullName ||
      customAccount?.fullName ||
      email.split('@')[0] ||
      'User';

    if (email && firestoreUser?.role) {
      upsertCustomPortalAccount({
        uid: decoded.uid,
        email,
        fullName,
        role,
        grade: firestoreUser.grade,
        subjectIds: firestoreUser.subjectIds,
        teachingAssignments: firestoreUser.teachingAssignments,
        status: firestoreUser.status || 'active',
      });
    }

    req.user = {
      uid: decoded.uid,
      email,
      fullName,
      role,
      email_verified: Boolean(decoded.email_verified),
      authSource: 'firebase',
      grade: firestoreUser?.grade || customAccount?.grade,
      subjectIds: firestoreUser?.subjectIds || customAccount?.subjectIds,
      teachingAssignments: firestoreUser?.teachingAssignments || customAccount?.teachingAssignments,
    };
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

function getSupabaseVideoConfig() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const serviceKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  const bucket = (process.env.SUPABASE_VIDEOS_BUCKET || 'Ithuteng').trim() || 'Ithuteng';
  let validUrl = false;
  if (url) {
    try {
      const parsed = new URL(url);
      validUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      validUrl = false;
    }
  }
  return {
    configured: Boolean(validUrl && serviceKey),
    url,
    serviceKey,
    bucket,
  };
}

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
  'video/x-msvideo',
  'video/x-matroska',
  'video/mpeg',
]);

const ALLOWED_VIDEO_EXTS = /\.(mp4|webm|mov|m4v|ogg|ogv|avi|mkv|mpeg)$/i;

const videoUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 150 * 1024 * 1024, // 150 MB max
  },
  fileFilter: (_req, file, cb) => {
    const extOk = ALLOWED_VIDEO_EXTS.test(path.basename(file.originalname || ''));
    const mimeOk = ALLOWED_VIDEO_MIMES.has((file.mimetype || '').toLowerCase());
    if (mimeOk && extOk) {
      cb(null, true);
    } else {
      cb(new Error('Only valid MP4, WebM, MOV, OGG, AVI, or MKV video files are supported.'));
    }
  },
});

const MATERIALS_UPLOAD_DIR = path.join(__dirname, 'uploads', 'materials');
fs.mkdirSync(MATERIALS_UPLOAD_DIR, { recursive: true });

const ALLOWED_MATERIAL_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const ALLOWED_MATERIAL_EXTS = /\.(pdf|png|jpg|jpeg|webp|gif)$/i;

const materialUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB max
  },
  fileFilter: (_req, file, cb) => {
    const extOk = ALLOWED_MATERIAL_EXTS.test(path.basename(file.originalname || ''));
    const mimeOk = ALLOWED_MATERIAL_MIMES.has((file.mimetype || '').toLowerCase());
    if (mimeOk || extOk) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, PNG, JPG, WEBP, or GIF files are supported.'));
    }
  },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // Baseline HTTP security headers (iframe-compatible; no X-Frame-Options: DENY)
  app.use('/api', (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/auth') || req.path.startsWith('/analytics')) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const supa = getSupabaseVideoConfig();
    res.json({
      status: 'ok',
      aiConfigured: Boolean(resolveGeminiApiKey()),
      supabaseConfigured: supa.configured,
      jwtEnabled: true,
      analyticsEnabled: true,
    });
  });

  // =========================================================================
  // Node.js Custom Authentication & HS256 JWT Session Endpoints
  // =========================================================================
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      firstRunBootstrapAvailable: isFirstRunAdminClaimAvailable(),
      envAdminConfigured: hasEnvAdminPasscode(),
      jwtAlgorithm: 'HS256',
      accessTtlSeconds: 900,
      defaultBootstrapEmail: 'maven8562@gmail.com',
    });
  });

  app.post('/api/auth/bootstrap-admin', (req, res) => {
    const limit = authSensitiveLimiter(`bootstrap:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many bootstrap attempts. Please try again later.' });
      return;
    }

    if (!isFirstRunAdminClaimAvailable()) {
      res.status(409).json({
        error: 'Primary administrator access is already configured for this backend.',
      });
      return;
    }

    const { email, fullName, password } = (req.body || {}) as {
      email?: unknown;
      fullName?: unknown;
      password?: unknown;
    };

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';
    const cleanName = typeof fullName === 'string' ? fullName.trim().slice(0, 120) : '';

    if (!isValidEmailFormat(cleanEmail)) {
      res.status(400).json({ error: 'Please provide a valid institutional email address.' });
      return;
    }
    if (rawPassword.length < 8 || rawPassword.length > 128) {
      res.status(400).json({
        error: 'Administrator passcode must be between 8 and 128 characters.',
      });
      return;
    }

    try {
      const account = claimFirstRunAdmin({
        email: cleanEmail,
        fullName: cleanName,
        password: rawPassword,
      });
      const tokens = issueJwtPair({
        uid: account.uid,
        email: account.email,
        fullName: account.fullName,
        role: account.role,
        email_verified: true,
        authSource: 'custom_jwt',
      });
      res.status(201).json(tokens);
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error ? err.message : 'Unable to initialize administrator.',
      });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const limit = authSensitiveLimiter(`login:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait and try again.' });
      return;
    }

    const { email, password } = (req.body || {}) as {
      email?: unknown;
      password?: unknown;
    };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!isValidEmailFormat(cleanEmail) || !rawPassword || rawPassword.length > 128) {
      res.status(400).json({ error: 'Valid email and password are required.' });
      return;
    }

    const account = verifyCustomCredentials(cleanEmail, rawPassword);
    if (!account) {
      res.status(401).json({
        error: 'Invalid credentials or your custom backend passcode has not been provisioned yet.',
      });
      return;
    }

    const tokens = issueJwtPair({
      uid: account.uid,
      email: account.email,
      fullName: account.fullName,
      role: account.role,
      email_verified: true,
      authSource: 'custom_jwt',
    });
    res.json(tokens);
  });

  app.post('/api/auth/exchange', async (req, res) => {
    const limit = tokenExchangeLimiter(`exchange:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many session exchange requests.' });
      return;
    }

    const { idToken } = (req.body || {}) as { idToken?: unknown };
    if (typeof idToken !== 'string' || !idToken.trim()) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }

    try {
      const rawToken = idToken.trim();
      const decoded = await adminAuth.verifyIdToken(rawToken);
      const isPasswordProvider = decoded.firebase?.sign_in_provider === 'password';
      if (!decoded.email_verified && !isPasswordProvider) {
        res.status(403).json({ error: 'Verified email required before issuing session JWT.' });
        return;
      }

      const email = (decoded.email || '').trim().toLowerCase();
      if (!email) {
        res.status(400).json({ error: 'Account email is required.' });
        return;
      }

      const firestoreUser = await lookupFirestoreUserProfile(decoded.uid, rawToken);
      if (firestoreUser?.status && firestoreUser.status !== 'active') {
        res.status(403).json({ error: 'Account is inactive or restricted.' });
        return;
      }

      const existing = getCustomAccountByEmail(email);
      const role: PortalRole =
        decoded.email_verified && isBootstrapAdminEmail(email)
          ? 'admin'
          : firestoreUser?.role || existing?.role || 'learner';
      const resolvedName =
        (decoded.name as string | undefined) ||
        firestoreUser?.fullName ||
        existing?.fullName ||
        email.split('@')[0] ||
        'Ithuteng Member';

      upsertCustomPortalAccount({
        uid: decoded.uid,
        email,
        fullName: resolvedName,
        role,
        grade: firestoreUser?.grade,
        subjectIds: firestoreUser?.subjectIds,
        teachingAssignments: firestoreUser?.teachingAssignments,
        status: firestoreUser?.status || 'active',
      });

      const tokens = issueJwtPair({
        uid: decoded.uid,
        email,
        fullName: resolvedName,
        role,
        email_verified: Boolean(decoded.email_verified),
        authSource: 'firebase',
      });
      res.json(tokens);
    } catch (err) {
      console.error('Firebase token exchange failed:', err);
      res.status(401).json({ error: 'Invalid or expired Firebase token.' });
    }
  });

  app.post('/api/auth/refresh', (req, res) => {
    const limit = tokenExchangeLimiter(`refresh:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many refresh requests.' });
      return;
    }

    const { refreshToken } = (req.body || {}) as { refreshToken?: unknown };
    if (typeof refreshToken !== 'string' || !refreshToken.trim()) {
      res.status(400).json({ error: 'Refresh token is required.' });
      return;
    }

    const claims = verifyNodeJwt(refreshToken.trim(), 'refresh');
    if (!claims) {
      res.status(401).json({ error: 'Refresh token is invalid, expired, or revoked.' });
      return;
    }

    // Rotate refresh token immediately
    revokeJwtId(claims.jti, claims.exp);

    const existing = getCustomAccountByEmail(claims.email);
    const resolvedRole: PortalRole =
      claims.email_verified && isBootstrapAdminEmail(claims.email)
        ? 'admin'
        : existing?.role || claims.role;

    const nextPair = issueJwtPair({
      uid: claims.uid,
      email: claims.email,
      fullName: existing?.fullName || claims.fullName,
      role: resolvedRole,
      email_verified: claims.email_verified,
      authSource: claims.authSource,
    });
    res.json(nextPair);
  });

  app.post('/api/auth/logout', (req, res) => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const accessToken = header.slice('Bearer '.length).trim();
      const claims = verifyNodeJwt(accessToken, 'access');
      if (claims) {
        revokeJwtId(claims.jti, claims.exp);
      }
    }
    const { refreshToken } = (req.body || {}) as { refreshToken?: unknown };
    if (typeof refreshToken === 'string' && refreshToken.trim()) {
      const refClaims = verifyNodeJwt(refreshToken.trim(), 'refresh');
      if (refClaims) {
        revokeJwtId(refClaims.jti, refClaims.exp);
      }
    }
    res.json({ revoked: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/register-portal-user', requireAuth, (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Only Administrators can provision backend credentials.' });
      return;
    }
    const limit = authSensitiveLimiter(`provision:${req.user.uid}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Rate limit exceeded for credential provisioning.' });
      return;
    }

    const { uid, email, fullName, role, grade, password } = (req.body || {}) as {
      uid?: unknown;
      email?: unknown;
      fullName?: unknown;
      role?: unknown;
      grade?: unknown;
      password?: unknown;
    };

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanName = typeof fullName === 'string' ? fullName.trim().slice(0, 120) : '';
    const cleanRole = typeof role === 'string' ? (role as PortalRole) : 'learner';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!isValidEmailFormat(cleanEmail) || !cleanName) {
      res.status(400).json({ error: 'Valid email and full name are required.' });
      return;
    }
    if (!VALID_ROLES.has(cleanRole)) {
      res.status(400).json({ error: 'Invalid role specified.' });
      return;
    }
    if (cleanPassword && (cleanPassword.length < 8 || cleanPassword.length > 128)) {
      res.status(400).json({ error: 'Custom passcode must be 8 to 128 characters.' });
      return;
    }

    const saved = upsertCustomPortalAccount({
      uid: typeof uid === 'string' && uid.trim() ? uid.trim().slice(0, 128) : undefined,
      email: cleanEmail,
      fullName: cleanName,
      role: cleanRole,
      grade: typeof grade === 'string' ? grade.slice(0, 32) : undefined,
      password: cleanPassword || undefined,
    });

    res.status(201).json({
      uid: saved.uid,
      email: saved.email,
      fullName: saved.fullName,
      role: saved.role,
      status: saved.status,
      hasPassword: Boolean(saved.passwordHash),
    });
  });

  app.post('/api/auth/sync-directory-roles', requireAuth, (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    const { members } = (req.body || {}) as {
      members?: Array<{
        uid?: string;
        email?: string;
        fullName?: string;
        role?: string;
        grade?: string;
        subjectIds?: string[];
        teachingAssignments?: Array<{ grade: string; subjectId: string; subjectName?: string }>;
        status?: string;
      }>;
    };
    if (!Array.isArray(members)) {
      res.status(400).json({ error: 'Members array is required.' });
      return;
    }

    let synced = 0;
    for (const item of members.slice(0, 300)) {
      const email = typeof item?.email === 'string' ? item.email.trim().toLowerCase() : '';
      const role = typeof item?.role === 'string' ? (item.role as PortalRole) : 'learner';
      if (!isValidEmailFormat(email) || !VALID_ROLES.has(role)) continue;
      upsertCustomPortalAccount({
        uid: typeof item.uid === 'string' && item.uid.trim() ? item.uid.trim().slice(0, 128) : undefined,
        email,
        fullName: typeof item.fullName === 'string' ? item.fullName.slice(0, 120) : email.split('@')[0],
        role,
        grade: typeof item.grade === 'string' ? item.grade.slice(0, 32) : undefined,
        subjectIds: Array.isArray(item.subjectIds)
          ? item.subjectIds.filter((id): id is string => typeof id === 'string').slice(0, 40)
          : undefined,
        teachingAssignments: Array.isArray(item.teachingAssignments)
          ? item.teachingAssignments
              .filter(
                (a): a is { grade: string; subjectId: string; subjectName?: string } =>
                  Boolean(a && typeof a.grade === 'string' && typeof a.subjectId === 'string')
              )
              .slice(0, 40)
          : undefined,
        status:
          item.status === 'inactive' || item.status === 'restricted' ? item.status : 'active',
      });
      synced += 1;
    }

    res.json({ synced });
  });

  // =========================================================================
  // Node.js Backend Academic Analytics Engine
  // =========================================================================
  app.post('/api/analytics/compute', requireAuth, (req: AuthedRequest, res) => {
    const principal = req.user;
    if (!principal) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const body = (req.body || {}) as {
      subjects?: unknown;
      submissions?: unknown;
      attendance?: unknown;
      directory?: unknown;
      teacherScope?: {
        assignments?: Array<{ grade?: string; subjectId: string }>;
        subjectIds?: string[];
      };
    };

    let subjects = Array.isArray(body.subjects)
      ? (body.subjects as AnalyticsSubjectInput[])
      : [];
    let submissions = Array.isArray(body.submissions)
      ? (body.submissions as AnalyticsSubmissionInput[])
      : [];
    let attendance = Array.isArray(body.attendance)
      ? (body.attendance as AnalyticsAttendanceInput[])
      : [];
    let directory = Array.isArray(body.directory)
      ? (body.directory as AnalyticsDirectoryInput[])
      : [];

    const isStaff = principal.role === 'admin' || principal.role === 'teacher';
    let reportScope: 'institution' | 'teacher_subject' | 'personal' =
      principal.role === 'admin' ? 'institution' : 'personal';

    if (principal.role === 'teacher') {
      reportScope = 'teacher_subject';
      const serverAssignments: Array<{ grade?: string; subjectId: string }> = principal
        .teachingAssignments?.length
        ? principal.teachingAssignments.map((a) => ({ grade: a.grade, subjectId: a.subjectId }))
        : principal.subjectIds?.length
        ? principal.subjectIds.map((subjectId) => ({ subjectId }))
        : [];
      const clientAssignments: Array<{ grade?: string; subjectId: string }> = Array.isArray(
        body.teacherScope?.assignments
      )
        ? body.teacherScope.assignments.filter(
            (a): a is { grade?: string; subjectId: string } =>
              Boolean(a && typeof a.subjectId === 'string' && a.subjectId.trim())
          )
        : Array.isArray(body.teacherScope?.subjectIds)
        ? body.teacherScope.subjectIds
            .filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
            .map((subjectId) => ({ subjectId }))
        : [];

      const activeAssignments = serverAssignments.length ? serverAssignments : clientAssignments;
      const allowedSubjectIds = new Set(activeAssignments.map((a) => a.subjectId));

      const learnerDirectoryByUid = new Map<string, AnalyticsDirectoryInput>();
      for (const member of directory) {
        if (member.role === 'learner') {
          if (member.authUid) learnerDirectoryByUid.set(member.authUid, member);
          if (member.id) learnerDirectoryByUid.set(member.id, member);
        }
      }

      const learnerMatchesAssignment = (
        learner: AnalyticsDirectoryInput | undefined,
        subjectId: string
      ): boolean => {
        if (!allowedSubjectIds.has(subjectId)) return false;
        return activeAssignments.some((assignment) => {
          if (assignment.subjectId !== subjectId) return false;
          if (!assignment.grade) return true;
          if (!learner) return false;
          if (learner.grade !== assignment.grade) return false;
          if (learner.subjectIds && learner.subjectIds.length > 0) {
            return learner.subjectIds.includes(subjectId);
          }
          return true;
        });
      };

      subjects = subjects.filter((s) => allowedSubjectIds.has(s.id));
      directory = directory.filter((member) => {
        if (member.role !== 'learner') return false;
        return activeAssignments.some((assignment) => {
          if (assignment.grade && member.grade !== assignment.grade) return false;
          if (member.subjectIds && member.subjectIds.length > 0) {
            return member.subjectIds.includes(assignment.subjectId);
          }
          return true;
        });
      });
      submissions = submissions.filter((sub) => {
        const learner = learnerDirectoryByUid.get(sub.learnerUid);
        return learnerMatchesAssignment(learner, sub.subjectId);
      });
      attendance = attendance.filter((rec) => {
        if (!rec.subjectId) return false;
        const learner = learnerDirectoryByUid.get(rec.learnerUid);
        return learnerMatchesAssignment(learner, rec.subjectId);
      });
    }

    const report = computeBackendAnalytics({
      isStaff,
      scope: reportScope,
      subjects,
      submissions,
      attendance,
      directory: isStaff ? directory : [],
    });

    res.json({
      ...report,
      computedBy: {
        uid: principal.uid,
        role: principal.role,
        authSource: principal.authSource,
      },
    });
  });

  app.get('/api/videos/storage-status', requireAuth, (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers or administrators can upload lesson videos.' });
      return;
    }
    const supa = getSupabaseVideoConfig();
    res.json({
      configured: supa.configured,
      bucket: supa.bucket,
    });
  });

  app.post('/api/videos/upload', requireAuth, (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers or administrators can upload lesson videos.' });
      return;
    }

    const supaCfg = getSupabaseVideoConfig();
    if (!supaCfg.configured) {
      res.status(503).json({
        error:
          'Supabase video storage is not configured yet. Add SUPABASE_URL and SUPABASE_SECRET_KEY to AI Studio Secrets, or paste a YouTube/Facebook link instead.',
      });
      return;
    }

    videoUploadMiddleware.single('video')(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'Video file exceeds the 150 MB upload limit.'
            : uploadErr instanceof Error
            ? uploadErr.message
            : 'Invalid video upload.';
        res.status(400).json({ error: msg });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer?.length) {
        res.status(400).json({ error: 'Please select a video file to upload.' });
        return;
      }

      try {
        const supabase = createClient(supaCfg.url, supaCfg.serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });

        let bucketIsPublic = true;
        const { data: existingBucket, error: bucketLookupErr } = await supabase.storage.getBucket(supaCfg.bucket);
        if (bucketLookupErr) {
          const { error: createErr } = await supabase.storage.createBucket(supaCfg.bucket, {
            public: true,
          });
          if (createErr && !createErr.message.toLowerCase().includes('already exists')) {
            throw new Error(`Supabase bucket setup failed: ${createErr.message}`);
          }
        } else if (existingBucket && existingBucket.public === false) {
          const { error: updateBucketErr } = await supabase.storage.updateBucket(supaCfg.bucket, {
            public: true,
          });
          if (updateBucketErr) {
            bucketIsPublic = false;
          }
        }

        const safeUid = (req.user?.uid || 'educator').replace(/[^a-zA-Z0-9_-]/g, '');
        const rawBase = path.basename(file.originalname || 'lesson-video.mp4');
        const safeName = rawBase.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'video.mp4';
        const objectPath = `lessons/${safeUid}/${Date.now()}-${safeName}`;
        const contentType = ALLOWED_VIDEO_MIMES.has((file.mimetype || '').toLowerCase())
          ? file.mimetype
          : 'video/mp4';

        const { error: putErr } = await supabase.storage
          .from(supaCfg.bucket)
          .upload(objectPath, file.buffer, {
            contentType,
            upsert: false,
            cacheControl: '3600',
          });

        if (putErr) {
          throw new Error(`Supabase upload failed: ${putErr.message}`);
        }

        let resolvedUrl = '';
        if (bucketIsPublic) {
          const { data: pubData } = supabase.storage
            .from(supaCfg.bucket)
            .getPublicUrl(objectPath);
          resolvedUrl = pubData?.publicUrl || '';
        } else {
          const { data: signedData, error: signedErr } = await supabase.storage
            .from(supaCfg.bucket)
            .createSignedUrl(objectPath, 60 * 60 * 24 * 365);
          if (signedErr) {
            throw new Error(`Could not create playable video URL: ${signedErr.message}`);
          }
          resolvedUrl = signedData?.signedUrl || '';
        }

        if (!resolvedUrl) {
          throw new Error('Could not resolve video URL from Supabase Storage.');
        }

        res.json({
          url: resolvedUrl,
          fileName: safeName,
          mimeType: contentType,
          sizeBytes: file.size,
          bucket: supaCfg.bucket,
        });
      } catch (err) {
        console.error('Supabase video upload error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to upload video to Supabase Storage.',
        });
      }
    });
  });

  app.post('/api/materials/upload', requireAuth, (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers or administrators can upload study materials.' });
      return;
    }

    materialUploadMiddleware.single('file')(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'Material file exceeds the 25 MB upload limit.'
            : uploadErr instanceof Error
            ? uploadErr.message
            : 'Invalid material upload.';
        res.status(400).json({ error: msg });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer?.length) {
        res.status(400).json({ error: 'Please choose a PDF or image file to upload.' });
        return;
      }

      const rawBase = path.basename(file.originalname || 'material.pdf');
      const safeName = rawBase.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60) || 'material.pdf';
      const ext = path.extname(safeName).toLowerCase();
      const isPdf = ext === '.pdf' || file.mimetype === 'application/pdf';
      const contentType =
        ext === '.pdf'
          ? 'application/pdf'
          : ext === '.png'
          ? 'image/png'
          : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
          ? 'image/gif'
          : 'image/jpeg';

      try {
        const safeUid = (req.user?.uid || 'educator').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
        const supaCfg = getSupabaseVideoConfig();
        if (supaCfg.configured) {
          try {
            const supabase = createClient(supaCfg.url, supaCfg.serviceKey, {
              auth: { persistSession: false, autoRefreshToken: false },
            });
            const objectPath = `materials/${safeUid}/${Date.now()}-${safeName}`;
            const { error: putErr } = await supabase.storage
              .from(supaCfg.bucket)
              .upload(objectPath, file.buffer, {
                contentType,
                upsert: false,
                cacheControl: '3600',
              });
            if (!putErr) {
              const { data: pubData } = supabase.storage
                .from(supaCfg.bucket)
                .getPublicUrl(objectPath);
              if (pubData?.publicUrl && pubData.publicUrl.length <= 490) {
                res.json({
                  url: pubData.publicUrl,
                  fileName: file.originalname,
                  materialType: isPdf ? 'pdf' : 'image',
                });
                return;
              }
            }
          } catch {
            // Fall through to local disk storage
          }
        }

        const storedFileName = `${Date.now()}-${safeUid}-${safeName}`;
        const destPath = path.join(MATERIALS_UPLOAD_DIR, storedFileName);
        fs.writeFileSync(destPath, file.buffer);

        res.json({
          url: `/api/materials/file/${encodeURIComponent(storedFileName)}`,
          fileName: file.originalname,
          materialType: isPdf ? 'pdf' : 'image',
        });
      } catch (error) {
        console.error('Material upload failed:', error);
        const msg = error instanceof Error ? error.message : 'Unable to save material file.';
        res.status(500).json({ error: msg });
      }
    });
  });

  app.get('/api/materials/file/:fileName', (req, res) => {
    const fileName = req.params.fileName || '';
    if (!fileName || !/^[a-zA-Z0-9._-]+$/.test(fileName)) {
      res.status(400).json({ error: 'Invalid file name.' });
      return;
    }
    const resolved = path.resolve(MATERIALS_UPLOAD_DIR, fileName);
    if (!resolved.startsWith(MATERIALS_UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Material file not found.' });
      return;
    }
    const ext = path.extname(fileName).toLowerCase();
    const mime =
      ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
        ? 'image/png'
        : ext === '.webp'
        ? 'image/webp'
        : ext === '.gif'
        ? 'image/gif'
        : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    res.sendFile(resolved);
  });

  // 1. Analyze individual learner or cohort performance using real DB metrics
  app.post('/api/gemini/analyze-performance', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const {
        learnerName,
        grade,
        schoolPhase,
        subjectName,
        registeredSubjects,
        curriculumTopics,
        learningProgress,
        metrics,
      } = req.body as {
        learnerName: string;
        grade: string;
        schoolPhase?: string;
        subjectName: string;
        registeredSubjects?: string[];
        curriculumTopics?: string[];
        learningProgress?: { completedLessons?: number; totalLessons?: number };
        metrics: {
          assessmentScores: Array<{ title: string; score: number; total: number; percentage: number }>;
          lessonCompletionRate: number;
          attendanceRate: number;
          pendingAssessments: number;
        };
      };

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'AI performance analysis is currently unavailable because the server Gemini key is not configured.',
        });
      }
      const prompt = `You are an experienced South African CAPS curriculum educational specialist for Ithuteng Extra Lessons (Lawley 2, South Africa).
Analyze the following REAL recorded performance data for ${learnerName} (${grade} · ${schoolPhase || 'South African CAPS'}) in ${subjectName}:
- Registered Subjects: ${registeredSubjects?.length ? registeredSubjects.join(', ') : subjectName}
- CAPS Curriculum Topics (${grade}): ${curriculumTopics?.length ? curriculumTopics.join('; ') : 'Core phase topics'}
- Recorded Assessment Scores: ${JSON.stringify(metrics.assessmentScores)}
- Lesson Completion Rate: ${metrics.lessonCompletionRate}%${learningProgress ? ` (${learningProgress.completedLessons ?? 0}/${learningProgress.totalLessons ?? 0} lessons completed)` : ''}
- Attendance Rate: ${metrics.attendanceRate}%
- Pending Assessments: ${metrics.pendingAssessments}

RULES:
1. Base your analysis STRICTLY on the recorded metrics above. Never invent scores or facts.
2. Tailor all recommendations strictly to ${grade} (${schoolPhase || 'CAPS'}) expectations in South Africa.
3. Never label a learner as a "failure". Use supportive educational framing.
4. Choose statusLabel from ONLY: "Needs additional support", "Improving", "Performing well", "Requires teacher attention", "At risk of falling behind".
5. Provide 3-4 concrete, actionable CAPS-aligned recommendations for the teacher/learner.
6. Provide a warm, plain-language summary suitable for parents without jargon.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              statusLabel: { type: Type.STRING },
              teacherSummary: { type: Type.STRING },
              parentSummary: { type: Type.STRING },
              recommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['statusLabel', 'teacherSummary', 'parentSummary', 'recommendations'],
          },
        },
      });

      const parsed = parseGeminiJson(response.text, '{}');
      res.json(parsed);
    } catch (error) {
      console.error('Gemini analyze-performance error:', error);
      const message = error instanceof Error ? error.message : 'AI analysis failed.';
      res.status(500).json({ error: message });
    }
  });

  // 2. Group / cohort AI insights for teachers & admins
  app.post('/api/gemini/group-insights', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { scopeTitle, cohortSummary } = req.body as {
        scopeTitle: string;
        cohortSummary: unknown;
      };
      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'AI cohort insights are currently unavailable because the server Gemini key is not configured.',
        });
      }
      const prompt = `You are an educational analytics specialist for Ithuteng Extra Lessons.
Review this real cohort snapshot for "${scopeTitle}":
${JSON.stringify(cohortSummary)}

Produce 4 concise, explainable insights grounded strictly in the provided numbers (e.g., learners needing additional support, improving learners, outstanding assignments, lowest average subject) plus 3 suggested teacher actions. Never invent numbers.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              insights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    category: { type: Type.STRING },
                  },
                  required: ['title', 'detail', 'category'],
                },
              },
              suggestedActions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['headline', 'insights', 'suggestedActions'],
          },
        },
      });

      const parsed = parseGeminiJson(response.text, '{}');
      res.json(parsed);
    } catch (error) {
      console.error('Gemini group-insights error:', error);
      const message = error instanceof Error ? error.message : 'Cohort AI insights failed.';
      res.status(500).json({ error: message });
    }
  });

  // 3. Generate Draft Assessment (saved as draft for teacher approval)
  app.post('/api/gemini/generate-assessment', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const {
        subjectName,
        grade,
        schoolPhase,
        topic,
        curriculumTopics,
        difficulty,
        questionCount,
        totalMarks,
        timeLimitMinutes,
        description,
        questionTypes,
      } = req.body as {
        subjectName: string;
        grade: string;
        schoolPhase?: string;
        topic: string;
        curriculumTopics?: string[];
        difficulty: string;
        questionCount: number;
        totalMarks: number;
        timeLimitMinutes?: number;
        description?: string;
        questionTypes: string[];
      };

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'AI assessment generation is currently unavailable because the server Gemini key is not configured.',
        });
      }
      const safeCount = Math.min(Math.max(Number(questionCount) || 5, 1), 15);
      const safeMarks = Math.min(Math.max(Number(totalMarks) || 20, 5), 200);
      const safeMinutes = Math.min(Math.max(Number(timeLimitMinutes) || 25, 5), 180);
      const safeDescription = typeof description === 'string' ? description.trim().slice(0, 1200) : '';

      const prompt = `Create a draft South African CAPS-aligned ${difficulty} assessment for Ithuteng Extra Lessons.
Subject: ${subjectName}
School Phase: ${schoolPhase || 'South African CAPS'}
Grade: ${grade}
Requested Topic: ${topic}
Grade CAPS Topics Reference: ${curriculumTopics?.length ? curriculumTopics.join('; ') : topic}
Number of questions: ${safeCount}
Target total marks: ${safeMarks}
Target time limit: ${safeMinutes} minutes
Allowed question types: ${questionTypes.join(', ')}
${safeDescription ? `Teacher Description / Instructions to Follow:\n${safeDescription}\n` : ''}
CRITICAL ACCURACY RULE:
- Strictly match the reading level, vocabulary, mathematical complexity, and cognitive demand to South African CAPS ${grade} (${schoolPhase || 'CAPS'}).
- Never include Senior/FET concepts in Foundation (Grade R-3) or Intermediate (Grade 4-6) drafts.${
        safeDescription
          ? '\n- Follow all specific focus areas, question styles, and constraints stated in the Teacher Description / Instructions above.'
          : ''
      }

For each question return:
- id (e.g. "q1", "q2")
- type ("multiple_choice", "true_false", "short_answer", "fill_blank", or "long_answer")
- prompt (clear question text)
- options (array of 4 choices for multiple_choice, ["True", "False"] for true_false, or [] for written/fill_blank)
- correctAnswer (the exact right option string or expected answer key)
- marks (positive integer summing close to ${safeMarks})
- explanation (brief step-by-step teaching explanation)`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              instructions: { type: Type.STRING },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    type: { type: Type.STRING },
                    prompt: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    correctAnswer: { type: Type.STRING },
                    marks: { type: Type.INTEGER },
                    explanation: { type: Type.STRING },
                  },
                  required: ['id', 'type', 'prompt', 'options', 'correctAnswer', 'marks', 'explanation'],
                },
              },
            },
            required: ['title', 'instructions', 'questions'],
          },
        },
      });

      const parsed = parseGeminiJson(response.text, '{}');
      res.json(parsed);
    } catch (error) {
      console.error('Gemini generate-assessment error:', error);
      const message = error instanceof Error ? error.message : 'AI assessment generation failed.';
      res.status(500).json({ error: message });
    }
  });

  // 4. Learner AI Study Assistant (Guides, never solves graded live tests directly)
  app.post('/api/gemini/tutor', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const {
        subjectName,
        grade,
        schoolPhase,
        question,
        registeredSubjects,
        curriculumTopics,
        assessmentHistory,
        learningProgress,
        performanceContext,
        mode,
      } = req.body as {
        subjectName: string;
        grade: string;
        schoolPhase?: string;
        question: string;
        registeredSubjects?: string[];
        curriculumTopics?: string[];
        assessmentHistory?: Array<{ title: string; percentage?: number }>;
        learningProgress?: { completedLessons?: number; totalLessons?: number };
        performanceContext?: string;
        mode: 'explain' | 'practice' | 'review_mistake';
      };

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'AI study assistant is currently unavailable because the server Gemini key is not configured.',
        });
      }
      const prompt = `You are a friendly, encouraging study tutor at Ithuteng Extra Lessons (Lawley 2, South Africa).
Learner Grade: ${grade}
School Phase: ${schoolPhase || 'South African CAPS'}
Subject: ${subjectName}
Mode: ${mode}
Registered Subjects: ${registeredSubjects?.length ? registeredSubjects.join(', ') : subjectName}
CAPS Topics (${grade} ${subjectName}): ${curriculumTopics?.length ? curriculumTopics.join('; ') : 'Core phase topics'}
${assessmentHistory?.length ? `Recent Assessment Scores: ${JSON.stringify(assessmentHistory)}` : ''}
${learningProgress ? `Lesson Progress: ${learningProgress.completedLessons ?? 0}/${learningProgress.totalLessons ?? 0} lessons completed` : ''}
${performanceContext ? `Performance context: ${performanceContext}` : ''}

Learner message: "${question}"

GUIDELINES:
1. Match explanations strictly to South African CAPS ${grade} (${schoolPhase || 'CAPS'}) depth — simple, encouraging, concrete examples for Foundation Phase (Grade R-3), clear scaffolded steps for Intermediate/Senior Phase, and NSC exam precision for FET (Grade 10-12).
2. Guide the learner step-by-step so they understand the underlying concept.
3. If the learner appears to be pasting a graded test/exam question, do NOT just hand over a final answer; explain the method and walk through a similar practice example instead.
4. Keep explanations warm, structured, clear, and culturally grounded for a South African learner.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });

      res.json({ reply: response.text ?? 'Let us work through this step by step.' });
    } catch (error) {
      console.error('Gemini tutor error:', error);
      const message = error instanceof Error ? error.message : 'AI study assistant failed.';
      res.status(500).json({ error: message });
    }
  });

  // 5. AI-assisted chat moderation flagging (flags for review, never silently punishes)
  app.post('/api/gemini/moderate-chat', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { text, roomContext } = req.body as { text: string; roomContext?: string };
      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'AI chat moderation is currently unavailable because the server Gemini key is not configured.',
        });
      }
      const prompt = `Evaluate this school learning platform chat message for safety and respectfulness.
Room context: ${roomContext || 'Learning discussion'}
Message: "${text}"

Flag ONLY if it contains inappropriate language, bullying, harassment, threats, or clear disruptive off-topic spam.
Return JSON with:
- flagged (boolean)
- reason (short neutral explanation if flagged, empty string otherwise)
- suggestedWarning (respectful reminder if flagged, e.g. "Please keep this conversation respectful and focused on learning.")`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              flagged: { type: Type.BOOLEAN },
              reason: { type: Type.STRING },
              suggestedWarning: { type: Type.STRING },
            },
            required: ['flagged', 'reason', 'suggestedWarning'],
          },
        },
      });

      const parsed = parseGeminiJson(response.text, '{"flagged":false,"reason":"","suggestedWarning":""}');
      res.json(parsed);
    } catch (error) {
      console.error('Gemini moderate-chat error:', error);
      const message = error instanceof Error ? error.message : 'Moderation check failed.';
      res.status(500).json({ error: message });
    }
  });

  // Guarantee /api/* requests always return JSON instead of falling through to HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: number }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const message =
        err instanceof Error ? err.message : 'Unexpected server error.';
      res.status(status).json({ error: message });
    }
  );

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Ithuteng Extra Lessons LMS running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
