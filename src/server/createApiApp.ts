import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';
import { cert, getApp, getApps, initializeApp, type App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAuth, type Auth as FirebaseAdminAuth } from 'firebase-admin/auth';
import {
  claimFirstRunAdmin,
  createRateLimiter,
  getCustomAccountByEmail,
  hasEnvAdminPasscode,
  isBootstrapAdminEmail,
  isFirstRunAdminClaimAvailable,
  isProductionRuntime,
  issueJwtPair,
  revokeJwtId,
  upsertCustomPortalAccount,
  verifyCustomCredentials,
  verifyNodeJwt,
  type PortalRole,
  type TeachingAssignmentInput,
} from './jwtAuth.ts';
import {
  checkSupabaseConnectivity,
  getSupabaseAdminClient,
  getSupabaseServerConfig,
} from './supabaseAdmin.ts';
import {
  computeBackendAnalytics,
  type AnalyticsAttendanceInput,
  type AnalyticsDirectoryInput,
  type AnalyticsSubjectInput,
  type AnalyticsSubmissionInput,
} from './analyticsEngine.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = fs.existsSync(path.join(process.cwd(), 'package.json'))
  ? process.cwd()
  : path.resolve(__dirname, '../..');

interface LocalFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseServerConfig(): {
  projectId: string;
  firestoreDatabaseId: string;
  clientEmail: string;
  privateKey: string;
} {
  let localCfg: LocalFirebaseConfig = {};
  const localConfigPath = path.join(PROJECT_ROOT, 'firebase-applet-config.json');
  if (fs.existsSync(localConfigPath)) {
    try {
      localCfg = JSON.parse(fs.readFileSync(localConfigPath, 'utf-8')) as LocalFirebaseConfig;
    } catch {
      localCfg = {};
    }
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    localCfg.projectId ||
    ''
  ).trim();
  const firestoreDatabaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    localCfg.firestoreDatabaseId ||
    '(default)'
  ).trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  return {
    projectId,
    firestoreDatabaseId,
    clientEmail,
    privateKey,
  };
}

const firebaseServerConfig = loadFirebaseServerConfig();

let adminApp: FirebaseAdminApp | null = null;
let adminAuth: FirebaseAdminAuth | null = null;

if (firebaseServerConfig.projectId) {
  try {
    if (getApps().length > 0) {
      adminApp = getApp();
    } else if (firebaseServerConfig.clientEmail && firebaseServerConfig.privateKey) {
      adminApp = initializeApp({
        credential: cert({
          projectId: firebaseServerConfig.projectId,
          clientEmail: firebaseServerConfig.clientEmail,
          privateKey: firebaseServerConfig.privateKey,
        }),
        projectId: firebaseServerConfig.projectId,
      });
    } else {
      adminApp = initializeApp({
        projectId: firebaseServerConfig.projectId,
      });
    }
    adminAuth = getAuth(adminApp);
  } catch (err) {
    console.error(
      '[Firebase Admin] Initialization failed:',
      err instanceof Error ? err.message : err
    );
  }
} else {
  console.warn(
    '[Firebase Admin] FIREBASE_PROJECT_ID / VITE_FIREBASE_PROJECT_ID is not set and firebase-applet-config.json was not found. Firebase token verification is disabled.'
  );
}

function isJwtSecretConfiguredForRuntime(): boolean {
  const secret = (process.env.JWT_SECRET || '').trim();
  if (!isProductionRuntime()) return true;
  return secret.length >= 32;
}

function resolveGeminiApiKey(): string | undefined {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.API_KEY,
  ];
  return candidates
    .find((k) => typeof k === 'string' && k.trim().length > 0 && k.trim() !== 'MY_GEMINI_API_KEY')
    ?.trim();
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

async function executeGeminiWithRetry<T>(operation: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('ECONNRESET');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 650 * (attempt + 1)));
    }
  }
  throw lastError;
}

function sendGeminiError(res: express.Response, err: unknown, fallbackMessage: string): void {
  const raw = err instanceof Error ? err.message : String(err || fallbackMessage);
  const lower = raw.toLowerCase();

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    res.status(429).json({
      error: 'Gemini AI rate limit or quota exceeded. Please wait a moment and try again.',
    });
    return;
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    res.status(503).json({
      error: 'Gemini API key is invalid or lacks permission on the server.',
    });
    return;
  }
  if (err instanceof SyntaxError || lower.includes('json')) {
    res.status(502).json({
      error: 'Gemini returned a malformed response. Please retry your request.',
    });
    return;
  }
  res.status(500).json({ error: raw || fallbackMessage });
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
  teachingAssignments?: TeachingAssignmentInput[];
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

function parseAllowedCorsOrigins(): Set<string> {
  const allowed = new Set<string>();
  const vercelUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '';
  const vercelProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : '';
  const rawList = [
    process.env.CORS_ORIGIN || '',
    process.env.FRONTEND_URL || '',
    process.env.RENDER_EXTERNAL_URL || '',
    process.env.APP_URL || '',
    vercelUrl,
    vercelProdUrl,
  ]
    .join(',')
    .split(',');

  for (const candidate of rawList) {
    const trimmed = candidate.trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore invalid origin strings
    }
  }

  if (!isProductionRuntime()) {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
    allowed.add('http://localhost:5173');
    allowed.add('http://127.0.0.1:5173');
  }

  return allowed;
}

function isOriginAllowed(origin: string, allowlist: Set<string>, reqHost?: string): boolean {
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (allowlist.has(cleanOrigin)) return true;

  try {
    const parsed = new URL(cleanOrigin);
    if (reqHost && parsed.host.toLowerCase() === reqHost.toLowerCase()) {
      return true;
    }
    if (
      !isProductionRuntime() &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname.endsWith('.run.app'))
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

interface FirestoreUserDocInfo {
  role?: PortalRole;
  fullName?: string;
  status?: 'active' | 'inactive' | 'restricted';
  grade?: string;
  subjectIds?: string[];
  teachingAssignments?: TeachingAssignmentInput[];
}

async function lookupFirestoreUserProfile(
  uid: string,
  firebaseIdToken: string
): Promise<FirestoreUserDocInfo | null> {
  if (!uid || !firebaseIdToken || !firebaseServerConfig.projectId) return null;
  const dbId = firebaseServerConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseServerConfig.projectId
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
    const teachingAssignments: TeachingAssignmentInput[] = [];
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

  // 1. Check Node.js HS256 JWT first (verifies signature, expiry, and DB revocation list)
  const jwtClaims = await verifyNodeJwt(token, 'access');
  if (jwtClaims) {
    let customAccount;
    try {
      customAccount = jwtClaims.email ? await getCustomAccountByEmail(jwtClaims.email) : undefined;
    } catch (err) {
      console.error('[Auth] Account lookup failed:', err instanceof Error ? err.message : err);
      res.status(503).json({ error: 'Authentication database temporarily unavailable.' });
      return;
    }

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
  if (!adminAuth) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').trim().toLowerCase();
    const customAccount = email
      ? await getCustomAccountByEmail(email).catch(() => undefined)
      : undefined;
    const firestoreUser =
      !customAccount || !customAccount.teachingAssignments
        ? await lookupFirestoreUserProfile(decoded.uid, token)
        : null;

    const effectiveStatus = firestoreUser?.status || customAccount?.status;
    if (effectiveStatus && effectiveStatus !== 'active') {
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
      await upsertCustomPortalAccount({
        uid: decoded.uid,
        email,
        fullName,
        role,
        grade: firestoreUser.grade,
        subjectIds: firestoreUser.subjectIds,
        teachingAssignments: firestoreUser.teachingAssignments,
        status: firestoreUser.status || 'active',
      }).catch(() => undefined);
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
    console.error('[Auth] Firebase token verification failed:', err instanceof Error ? err.message : err);
    res.status(401).json({ error: 'Invalid or expired session token.' });
  }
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
    if (mimeOk && extOk) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, PNG, JPG, JPEG, WEBP, or GIF files with matching extensions are supported.'));
    }
  },
});

function hasValidMaterialMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 4) return false;
  if (ext === '.pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (ext === '.png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === '.gif') {
    const header = buffer.subarray(0, 4).toString('ascii');
    return header === 'GIF8';
  }
  if (ext === '.webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

async function ensureStorageBucket(params: {
  bucketName: string;
  isPublic: boolean;
  fileSizeLimit: number;
  allowedMimeTypes: string[];
}): Promise<boolean> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    throw new Error('Supabase Storage is not configured on the server.');
  }

  let bucketIsPublic = params.isPublic;
  const { data: existingBucket, error: lookupErr } = await supabase.storage.getBucket(
    params.bucketName
  );
  if (lookupErr) {
    const { error: createErr } = await supabase.storage.createBucket(params.bucketName, {
      public: params.isPublic,
      fileSizeLimit: params.fileSizeLimit,
      allowedMimeTypes: params.allowedMimeTypes,
    });
    if (createErr && !createErr.message.toLowerCase().includes('already exists')) {
      throw new Error(`Supabase bucket setup failed: ${createErr.message}`);
    }
  } else if (existingBucket) {
    bucketIsPublic = Boolean(existingBucket.public);
    if (existingBucket.public !== params.isPublic) {
      const { error: updateErr } = await supabase.storage.updateBucket(params.bucketName, {
        public: params.isPublic,
        fileSizeLimit: params.fileSizeLimit,
        allowedMimeTypes: params.allowedMimeTypes,
      });
      if (!updateErr) {
        bucketIsPublic = params.isPublic;
      }
    }
  }
  return bucketIsPublic;
}

async function resolveStorageAssetUrl(
  bucketName: string,
  objectPath: string,
  bucketIsPublic: boolean
): Promise<string> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    throw new Error('Supabase Storage client is unavailable.');
  }
  if (bucketIsPublic) {
    const { data: pubData } = supabase.storage.from(bucketName).getPublicUrl(objectPath);
    if (!pubData?.publicUrl) {
      throw new Error('Could not resolve public storage URL.');
    }
    return pubData.publicUrl;
  }
  const { data: signedData, error: signedErr } = await supabase.storage
    .from(bucketName)
    .createSignedUrl(objectPath, 60 * 60 * 24 * 365);
  if (signedErr || !signedData?.signedUrl) {
    throw new Error(signedErr?.message || 'Could not create signed storage URL.');
  }
  return signedData.signedUrl;
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Guard for serverless runtimes (like Vercel) where JSON body may already be parsed on req.body
  app.use((req, _res, next) => {
    const anyReq = req as express.Request & { _body?: boolean; body?: unknown };
    if (
      !anyReq._body &&
      req.readableEnded &&
      anyReq.body !== undefined &&
      typeof anyReq.body === 'object' &&
      !Buffer.isBuffer(anyReq.body)
    ) {
      anyReq._body = true;
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  const allowedCorsOrigins = parseAllowedCorsOrigins();

  // Secure CORS & baseline HTTP security headers (iframe-compatible; no X-Frame-Options: DENY)
  app.use('/api', (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const origin = req.headers.origin;
    if (origin) {
      const reqHost = req.get('x-forwarded-host') || req.get('host') || undefined;
      if (isOriginAllowed(origin, allowedCorsOrigins, reqHost)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, Accept, X-Requested-With'
        );
        res.setHeader('Access-Control-Max-Age', '86400');
      } else {
        if (req.method === 'OPTIONS') {
          res.status(403).json({ error: 'CORS origin not allowed.' });
          return;
        }
        res.status(403).json({ error: 'Cross-origin request blocked by CORS policy.' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (req.path.startsWith('/auth') || req.path.startsWith('/analytics')) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  app.get('/api/health', async (_req, res) => {
    const supaCfg = getSupabaseServerConfig();
    const dbCheck = await checkSupabaseConnectivity();
    res.json({
      status: 'ok',
      environment: isProductionRuntime() ? 'production' : 'development',
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
      aiConfigured: Boolean(resolveGeminiApiKey()),
      firebaseConfigured: Boolean(firebaseServerConfig.projectId && adminAuth),
      supabaseConfigured: supaCfg.configured,
      databaseReachable: dbCheck.databaseReachable,
      materialsBucket: supaCfg.buckets.materialsBucket,
      videosBucket: supaCfg.buckets.videosBucket,
      jwtConfigured: isJwtSecretConfiguredForRuntime(),
      jwtEnabled: true,
      analyticsEnabled: true,
    });
  });

  // =========================================================================
  // Node.js Custom Authentication & HS256 JWT Session Endpoints
  // =========================================================================
  app.get('/api/auth/status', async (_req, res) => {
    const firstRunBootstrapAvailable = await isFirstRunAdminClaimAvailable();
    res.json({
      firstRunBootstrapAvailable,
      envAdminConfigured: hasEnvAdminPasscode(),
      jwtAlgorithm: 'HS256',
      jwtConfigured: isJwtSecretConfiguredForRuntime(),
      accessTtlSeconds: 900,
      defaultBootstrapEmail: 'maven8562@gmail.com',
      databaseBacked: Boolean(getSupabaseAdminClient()),
    });
  });

  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    const limit = authSensitiveLimiter(`bootstrap:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many bootstrap attempts. Please try again later.' });
      return;
    }

    if (!isJwtSecretConfiguredForRuntime()) {
      res.status(503).json({
        error: 'JWT_SECRET (at least 32 characters) must be configured in server environment variables.',
      });
      return;
    }

    if (!(await isFirstRunAdminClaimAvailable())) {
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
      const account = await claimFirstRunAdmin({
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

  app.post('/api/auth/login', async (req, res) => {
    const limit = authSensitiveLimiter(`login:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait and try again.' });
      return;
    }

    if (!isJwtSecretConfiguredForRuntime()) {
      res.status(503).json({
        error: 'JWT_SECRET (at least 32 characters) must be configured in server environment variables.',
      });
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

    try {
      const account = await verifyCustomCredentials(cleanEmail, rawPassword);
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
    } catch (err) {
      console.error('[Auth] Custom login failed:', err instanceof Error ? err.message : err);
      res.status(503).json({ error: 'Authentication service is temporarily unavailable.' });
    }
  });

  app.post('/api/auth/exchange', async (req, res) => {
    const limit = tokenExchangeLimiter(`exchange:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many session exchange requests.' });
      return;
    }

    if (!adminAuth) {
      res.status(503).json({ error: 'Firebase Admin verification is not configured on the server.' });
      return;
    }

    if (!isJwtSecretConfiguredForRuntime()) {
      res.status(503).json({
        error: 'JWT_SECRET (at least 32 characters) is not configured in Vercel/server environment variables.',
      });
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
      const existing = await getCustomAccountByEmail(email).catch(() => undefined);

      const effectiveStatus = firestoreUser?.status || existing?.status;
      if (effectiveStatus && effectiveStatus !== 'active') {
        res.status(403).json({ error: 'Account is inactive or restricted.' });
        return;
      }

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

      await upsertCustomPortalAccount({
        uid: decoded.uid,
        email,
        fullName: resolvedName,
        role,
        grade: firestoreUser?.grade,
        subjectIds: firestoreUser?.subjectIds,
        teachingAssignments: firestoreUser?.teachingAssignments,
        status: effectiveStatus || 'active',
      }).catch((err) => {
        console.warn('[Auth] Could not sync exchanged account to PostgreSQL:', err instanceof Error ? err.message : err);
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
      console.error('[Auth] Firebase token exchange failed:', err instanceof Error ? err.message : err);
      res.status(401).json({ error: 'Invalid or expired Firebase token.' });
    }
  });

  app.post('/api/auth/refresh', async (req, res) => {
    const limit = tokenExchangeLimiter(`refresh:${getClientIp(req)}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many refresh requests.' });
      return;
    }

    if (!isJwtSecretConfiguredForRuntime()) {
      res.status(503).json({
        error: 'JWT_SECRET (at least 32 characters) is not configured in environment variables.',
      });
      return;
    }

    const { refreshToken } = (req.body || {}) as { refreshToken?: unknown };
    if (typeof refreshToken !== 'string' || !refreshToken.trim()) {
      res.status(400).json({ error: 'Refresh token is required.' });
      return;
    }

    const claims = await verifyNodeJwt(refreshToken.trim(), 'refresh');
    if (!claims) {
      res.status(401).json({ error: 'Refresh token is invalid, expired, or revoked.' });
      return;
    }

    await revokeJwtId(claims.jti, claims.exp, 'refresh', claims.uid);

    const existing = await getCustomAccountByEmail(claims.email).catch(() => undefined);
    if (existing && existing.status !== 'active') {
      res.status(403).json({ error: 'Your account is currently inactive or restricted.' });
      return;
    }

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

  app.post('/api/auth/logout', async (req, res) => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const accessToken = header.slice('Bearer '.length).trim();
      const claims = await verifyNodeJwt(accessToken, 'access');
      if (claims) {
        await revokeJwtId(claims.jti, claims.exp, 'access', claims.uid);
      }
    }
    const { refreshToken } = (req.body || {}) as { refreshToken?: unknown };
    if (typeof refreshToken === 'string' && refreshToken.trim()) {
      const refClaims = await verifyNodeJwt(refreshToken.trim(), 'refresh');
      if (refClaims) {
        await revokeJwtId(refClaims.jti, refClaims.exp, 'refresh', refClaims.uid);
      }
    }
    res.json({ revoked: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/register-portal-user', requireAuth, async (req: AuthedRequest, res) => {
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

    const { uid, email, fullName, role, grade, subjectIds, teachingAssignments, status, password } = (
      req.body || {}
    ) as {
      uid?: unknown;
      email?: unknown;
      fullName?: unknown;
      role?: unknown;
      grade?: unknown;
      subjectIds?: unknown;
      teachingAssignments?: unknown;
      status?: unknown;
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

    try {
      const saved = await upsertCustomPortalAccount({
        uid: typeof uid === 'string' && uid.trim() ? uid.trim().slice(0, 128) : undefined,
        email: cleanEmail,
        fullName: cleanName,
        role: cleanRole,
        grade: typeof grade === 'string' ? grade.slice(0, 32) : undefined,
        subjectIds: Array.isArray(subjectIds)
          ? subjectIds.filter((id): id is string => typeof id === 'string').slice(0, 40)
          : undefined,
        teachingAssignments: Array.isArray(teachingAssignments)
          ? teachingAssignments
              .filter(
                (a): a is TeachingAssignmentInput =>
                  Boolean(a && typeof a.grade === 'string' && typeof a.subjectId === 'string')
              )
              .slice(0, 40)
          : undefined,
        status: status === 'inactive' || status === 'restricted' ? status : 'active',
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
    } catch (err) {
      console.error('[Auth] Register portal user failed:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to persist account.' });
    }
  });

  app.post('/api/auth/sync-directory-roles', requireAuth, async (req: AuthedRequest, res) => {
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
        teachingAssignments?: TeachingAssignmentInput[];
        status?: string;
      }>;
    };
    if (!Array.isArray(members)) {
      res.status(400).json({ error: 'Members array is required.' });
      return;
    }

    let synced = 0;
    let failed = 0;
    for (const item of members.slice(0, 300)) {
      const email = typeof item?.email === 'string' ? item.email.trim().toLowerCase() : '';
      const role = typeof item?.role === 'string' ? (item.role as PortalRole) : 'learner';
      if (!isValidEmailFormat(email) || !VALID_ROLES.has(role)) continue;
      try {
        await upsertCustomPortalAccount({
          uid:
            typeof item.uid === 'string' && item.uid.trim()
              ? item.uid.trim().slice(0, 128)
              : undefined,
          email,
          fullName:
            typeof item.fullName === 'string' ? item.fullName.slice(0, 120) : email.split('@')[0],
          role,
          grade: typeof item.grade === 'string' ? item.grade.slice(0, 32) : undefined,
          subjectIds: Array.isArray(item.subjectIds)
            ? item.subjectIds.filter((id): id is string => typeof id === 'string').slice(0, 40)
            : undefined,
          teachingAssignments: Array.isArray(item.teachingAssignments)
            ? item.teachingAssignments
                .filter(
                  (a): a is TeachingAssignmentInput =>
                    Boolean(a && typeof a.grade === 'string' && typeof a.subjectId === 'string')
                )
                .slice(0, 40)
            : undefined,
          status:
            item.status === 'inactive' || item.status === 'restricted' ? item.status : 'active',
        });
        synced += 1;
      } catch {
        failed += 1;
      }
    }

    res.json({ synced, failed });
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

  // =========================================================================
  // Supabase Storage — Materials (25 MB) & Videos (150 MB)
  // =========================================================================
  app.get('/api/videos/storage-status', requireAuth, (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers or administrators can inspect storage status.' });
      return;
    }
    const supa = getSupabaseServerConfig();
    res.json({
      configured: supa.configured,
      bucket: supa.buckets.videosBucket,
      videosBucket: supa.buckets.videosBucket,
      materialsBucket: supa.buckets.materialsBucket,
      publicReads: supa.buckets.publicReads,
    });
  });

  // Direct-to-Supabase signed upload URL (bypasses Vercel's 4.5 MB serverless payload limit for videos & large PDFs)
  app.post('/api/storage/signed-upload-url', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers or administrators can upload files.' });
      return;
    }

    const supaCfg = getSupabaseServerConfig();
    const supabase = getSupabaseAdminClient();
    if (!supaCfg.configured || !supabase) {
      res.status(503).json({
        error:
          'Supabase Storage is not configured yet. Set SUPABASE_URL and SUPABASE_SECRET_KEY in environment variables.',
      });
      return;
    }

    const { kind, fileName, contentType, sizeBytes } = (req.body || {}) as {
      kind?: unknown;
      fileName?: unknown;
      contentType?: unknown;
      sizeBytes?: unknown;
    };

    const assetKind = kind === 'video' ? 'video' : 'material';
    const rawName = typeof fileName === 'string' ? path.basename(fileName) : '';
    const safeName =
      rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) ||
      (assetKind === 'video' ? 'lesson-video.mp4' : 'material.pdf');
    const mime = typeof contentType === 'string' ? contentType.toLowerCase().trim() : '';
    const bytes = typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) ? sizeBytes : 0;

    if (assetKind === 'video') {
      if (!ALLOWED_VIDEO_EXTS.test(safeName) || (mime && !ALLOWED_VIDEO_MIMES.has(mime))) {
        res.status(400).json({ error: 'Only MP4, WebM, MOV, OGG, AVI, or MKV video files are supported.' });
        return;
      }
      if (bytes > 150 * 1024 * 1024) {
        res.status(400).json({ error: 'Video file exceeds the 150 MB upload limit.' });
        return;
      }
    } else {
      if (!ALLOWED_MATERIAL_EXTS.test(safeName) || (mime && !ALLOWED_MATERIAL_MIMES.has(mime))) {
        res.status(400).json({ error: 'Only PDF, PNG, JPG, JPEG, WEBP, or GIF files are supported.' });
        return;
      }
      if (bytes > 25 * 1024 * 1024) {
        res.status(400).json({ error: 'Material file exceeds the 25 MB upload limit.' });
        return;
      }
    }

    try {
      const bucketName =
        assetKind === 'video' ? supaCfg.buckets.videosBucket : supaCfg.buckets.materialsBucket;
      await ensureStorageBucket({
        bucketName,
        isPublic: supaCfg.buckets.publicReads,
        fileSizeLimit: assetKind === 'video' ? 150 * 1024 * 1024 : 25 * 1024 * 1024,
        allowedMimeTypes:
          assetKind === 'video'
            ? Array.from(ALLOWED_VIDEO_MIMES)
            : Array.from(ALLOWED_MATERIAL_MIMES),
      });

      const safeUid = (req.user?.uid || 'educator').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
      const nonce = crypto.randomBytes(6).toString('hex');
      const prefix = assetKind === 'video' ? 'videos' : 'materials';
      const objectPath = `${prefix}/${safeUid}/${Date.now()}-${nonce}-${safeName}`;

      const { data: signedData, error: signErr } = await supabase.storage
        .from(bucketName)
        .createSignedUploadUrl(objectPath);

      if (signErr || !signedData?.signedUrl) {
        throw new Error(signErr?.message || 'Unable to generate Supabase upload URL.');
      }

      res.json({
        signedUrl: signedData.signedUrl,
        token: signedData.token,
        objectPath,
        bucket: bucketName,
        fileName: rawName || safeName,
        assetKind,
      });
    } catch (err) {
      console.error('[Storage] Signed upload URL error:', err instanceof Error ? err.message : err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to prepare storage upload.',
      });
    }
  });

  app.post('/api/storage/finalize-upload', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers or administrators can finalize uploads.' });
      return;
    }

    const supaCfg = getSupabaseServerConfig();
    const supabase = getSupabaseAdminClient();
    if (!supaCfg.configured || !supabase) {
      res.status(503).json({ error: 'Supabase Storage is not configured.' });
      return;
    }

    const { bucket, objectPath, assetKind, fileName, mimeType, sizeBytes } = (req.body || {}) as {
      bucket?: unknown;
      objectPath?: unknown;
      assetKind?: unknown;
      fileName?: unknown;
      mimeType?: unknown;
      sizeBytes?: unknown;
    };

    if (typeof objectPath !== 'string' || !objectPath.trim() || objectPath.includes('..')) {
      res.status(400).json({ error: 'Valid objectPath is required.' });
      return;
    }

    const cleanPath = objectPath.trim().replace(/^\/+/, '');
    const resolvedKind = assetKind === 'video' ? 'video' : 'material';
    const targetBucket =
      bucket === supaCfg.buckets.videosBucket || bucket === supaCfg.buckets.materialsBucket
        ? bucket
        : resolvedKind === 'video'
        ? supaCfg.buckets.videosBucket
        : supaCfg.buckets.materialsBucket;

    const safeUid = (req.user?.uid || 'educator').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const expectedPrefix = `${resolvedKind === 'video' ? 'videos' : 'materials'}/${safeUid}/`;
    if (!cleanPath.startsWith(expectedPrefix)) {
      res.status(403).json({ error: 'Invalid upload path ownership.' });
      return;
    }

    try {
      const { data: bucketInfo } = await supabase.storage.getBucket(targetBucket);
      const isPublic = bucketInfo ? Boolean(bucketInfo.public) : supaCfg.buckets.publicReads;
      const resolvedUrl = await resolveStorageAssetUrl(targetBucket, cleanPath, isPublic);
      const safeOriginal =
        typeof fileName === 'string' && fileName.trim()
          ? path.basename(fileName.trim())
          : path.basename(cleanPath);
      const ext = path.extname(safeOriginal).toLowerCase();

      void supabase
        .from('uploaded_assets')
        .insert({
          bucket: targetBucket,
          object_path: cleanPath,
          asset_kind: resolvedKind,
          original_name: safeOriginal,
          mime_type: typeof mimeType === 'string' && mimeType ? mimeType : 'application/octet-stream',
          size_bytes: typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) ? sizeBytes : 0,
          uploaded_by_uid: req.user?.uid || safeUid,
          public_url: resolvedUrl,
        })
        .then(() => undefined, () => undefined);

      res.json({
        url: resolvedUrl,
        objectPath: cleanPath,
        bucket: targetBucket,
        fileName: safeOriginal,
        materialType: ext === '.pdf' ? 'pdf' : resolvedKind === 'video' ? 'video' : 'image',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to finalize storage upload.',
      });
    }
  });

  app.post('/api/videos/upload', requireAuth, (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers or administrators can upload lesson videos.' });
      return;
    }

    const supaCfg = getSupabaseServerConfig();
    const supabase = getSupabaseAdminClient();
    if (!supaCfg.configured || !supabase) {
      res.status(503).json({
        error:
          'Supabase Storage is not configured yet. Set SUPABASE_URL and SUPABASE_SECRET_KEY on the backend, or paste a YouTube/Facebook link instead.',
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
        const bucketName = supaCfg.buckets.videosBucket;
        const bucketIsPublic = await ensureStorageBucket({
          bucketName,
          isPublic: supaCfg.buckets.publicReads,
          fileSizeLimit: 150 * 1024 * 1024,
          allowedMimeTypes: Array.from(ALLOWED_VIDEO_MIMES),
        });

        const safeUid = (req.user?.uid || 'educator').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
        const rawBase = path.basename(file.originalname || 'lesson-video.mp4');
        const safeName = rawBase.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'video.mp4';
        const nonce = crypto.randomBytes(6).toString('hex');
        const objectPath = `videos/${safeUid}/${Date.now()}-${nonce}-${safeName}`;
        const contentType = ALLOWED_VIDEO_MIMES.has((file.mimetype || '').toLowerCase())
          ? file.mimetype
          : 'video/mp4';

        const { error: putErr } = await supabase.storage
          .from(bucketName)
          .upload(objectPath, file.buffer, {
            contentType,
            upsert: false,
            cacheControl: '3600',
          });

        if (putErr) {
          throw new Error(`Supabase upload failed: ${putErr.message}`);
        }

        const resolvedUrl = await resolveStorageAssetUrl(bucketName, objectPath, bucketIsPublic);

        void supabase
          .from('uploaded_assets')
          .insert({
            bucket: bucketName,
            object_path: objectPath,
            asset_kind: 'video',
            original_name: file.originalname || safeName,
            mime_type: contentType,
            size_bytes: file.size,
            uploaded_by_uid: req.user?.uid || safeUid,
            public_url: resolvedUrl,
          })
          .then(() => undefined, () => undefined);

        res.json({
          url: resolvedUrl,
          objectPath,
          fileName: safeName,
          mimeType: contentType,
          sizeBytes: file.size,
          bucket: bucketName,
        });
      } catch (err) {
        console.error('[Storage] Video upload error:', err instanceof Error ? err.message : err);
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

    const supaCfg = getSupabaseServerConfig();
    const supabase = getSupabaseAdminClient();
    if (!supaCfg.configured || !supabase) {
      res.status(503).json({
        error:
          'Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY on the backend to store PDF and image materials.',
      });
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

      if (!hasValidMaterialMagicBytes(file.buffer, ext)) {
        res.status(400).json({
          error: 'File contents do not match a valid PDF, PNG, JPG, WEBP, or GIF document.',
        });
        return;
      }

      const isPdf = ext === '.pdf';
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
        const bucketName = supaCfg.buckets.materialsBucket;
        const bucketIsPublic = await ensureStorageBucket({
          bucketName,
          isPublic: supaCfg.buckets.publicReads,
          fileSizeLimit: 25 * 1024 * 1024,
          allowedMimeTypes: Array.from(ALLOWED_MATERIAL_MIMES),
        });

        const safeUid = (req.user?.uid || 'educator').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
        const nonce = crypto.randomBytes(6).toString('hex');
        const objectPath = `materials/${safeUid}/${Date.now()}-${nonce}-${safeName}`;

        const { error: putErr } = await supabase.storage
          .from(bucketName)
          .upload(objectPath, file.buffer, {
            contentType,
            upsert: false,
            cacheControl: '3600',
          });

        if (putErr) {
          throw new Error(`Supabase material upload failed: ${putErr.message}`);
        }

        const resolvedUrl = await resolveStorageAssetUrl(bucketName, objectPath, bucketIsPublic);

        void supabase
          .from('uploaded_assets')
          .insert({
            bucket: bucketName,
            object_path: objectPath,
            asset_kind: 'material',
            original_name: file.originalname || safeName,
            mime_type: contentType,
            size_bytes: file.size,
            uploaded_by_uid: req.user?.uid || safeUid,
            public_url: resolvedUrl,
          })
          .then(() => undefined, () => undefined);

        res.json({
          url: resolvedUrl,
          objectPath,
          bucket: bucketName,
          fileName: file.originalname || safeName,
          materialType: isPdf ? 'pdf' : 'image',
        });
      } catch (error) {
        console.error('[Storage] Material upload failed:', error instanceof Error ? error.message : error);
        const msg = error instanceof Error ? error.message : 'Unable to upload material to Supabase Storage.';
        res.status(500).json({ error: msg });
      }
    });
  });

  app.delete('/api/materials/object', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers or administrators can delete uploaded resources.' });
      return;
    }

    const supabase = getSupabaseAdminClient();
    const supaCfg = getSupabaseServerConfig();
    if (!supabase || !supaCfg.configured) {
      res.status(503).json({ error: 'Supabase Storage is not configured.' });
      return;
    }

    const { objectPath, bucket } = (req.body || {}) as { objectPath?: unknown; bucket?: unknown };
    if (typeof objectPath !== 'string' || !objectPath.trim()) {
      res.status(400).json({ error: 'objectPath is required.' });
      return;
    }

    const cleanPath = objectPath.trim().replace(/^\/+/, '');
    if (cleanPath.includes('..')) {
      res.status(400).json({ error: 'Invalid objectPath.' });
      return;
    }

    const targetBucket =
      typeof bucket === 'string' &&
      (bucket === supaCfg.buckets.materialsBucket || bucket === supaCfg.buckets.videosBucket)
        ? bucket
        : cleanPath.startsWith('videos/')
        ? supaCfg.buckets.videosBucket
        : supaCfg.buckets.materialsBucket;

    if (req.user.role !== 'admin') {
      const safeUid = req.user.uid.replace(/[^a-zA-Z0-9_-]/g, '');
      const expectedPrefix = cleanPath.startsWith('videos/')
        ? `videos/${safeUid}/`
        : `materials/${safeUid}/`;
      if (!cleanPath.startsWith(expectedPrefix)) {
        res.status(403).json({ error: 'You can only delete resources you uploaded.' });
        return;
      }
    }

    const { error: removeErr } = await supabase.storage.from(targetBucket).remove([cleanPath]);
    if (removeErr) {
      res.status(500).json({ error: `Failed to delete object: ${removeErr.message}` });
      return;
    }

    await supabase
      .from('uploaded_assets')
      .delete()
      .eq('bucket', targetBucket)
      .eq('object_path', cleanPath);

    res.json({ deleted: true, bucket: targetBucket, objectPath: cleanPath });
  });

  // Legacy compatibility resolver for any existing /api/materials/file/:fileName records
  app.get('/api/materials/file/:fileName', async (req, res) => {
    const fileName = req.params.fileName || '';
    if (!fileName || !/^[a-zA-Z0-9._-]+$/.test(fileName)) {
      res.status(400).json({ error: 'Invalid file name.' });
      return;
    }

    const supabase = getSupabaseAdminClient();
    const supaCfg = getSupabaseServerConfig();
    if (supabase && supaCfg.configured) {
      try {
        const { data: asset } = await supabase
          .from('uploaded_assets')
          .select('bucket, object_path, public_url')
          .ilike('object_path', `%${fileName}`)
          .limit(1)
          .maybeSingle();

        if (asset?.bucket && asset?.object_path) {
          const url =
            asset.public_url ||
            (await resolveStorageAssetUrl(
              asset.bucket,
              asset.object_path,
              supaCfg.buckets.publicReads
            ));
          res.redirect(302, url);
          return;
        }
      } catch {
        // Fall through to 404 or non-prod local check
      }
    }

    if (!isProductionRuntime()) {
      const legacyDir = path.join(PROJECT_ROOT, 'uploads', 'materials');
      const resolved = path.resolve(legacyDir, fileName);
      if (resolved.startsWith(legacyDir + path.sep) && fs.existsSync(resolved)) {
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
        return;
      }
    }

    res.status(404).json({
      error: 'Material file not found. Re-upload this resource via Supabase Storage.',
    });
  });

  // =========================================================================
  // Gemini AI Integration (Server-Side Only)
  // =========================================================================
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
      } = (req.body || {}) as {
        learnerName?: unknown;
        grade?: unknown;
        schoolPhase?: unknown;
        subjectName?: unknown;
        registeredSubjects?: unknown;
        curriculumTopics?: unknown;
        learningProgress?: { completedLessons?: number; totalLessons?: number };
        metrics?: {
          assessmentScores?: Array<{ title: string; score: number; total: number; percentage: number }>;
          lessonCompletionRate?: number;
          attendanceRate?: number;
          pendingAssessments?: number;
        };
      };

      if (
        typeof learnerName !== 'string' ||
        !learnerName.trim() ||
        typeof grade !== 'string' ||
        !grade.trim() ||
        typeof subjectName !== 'string' ||
        !subjectName.trim() ||
        !metrics ||
        !Array.isArray(metrics.assessmentScores)
      ) {
        res.status(400).json({
          error: 'learnerName, grade, subjectName, and metrics.assessmentScores are required.',
        });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'AI performance analysis is currently unavailable because GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const safeSubjects = Array.isArray(registeredSubjects)
        ? registeredSubjects.filter((s): s is string => typeof s === 'string').slice(0, 20)
        : [];
      const safeTopics = Array.isArray(curriculumTopics)
        ? curriculumTopics.filter((t): t is string => typeof t === 'string').slice(0, 25)
        : [];
      const safePhase = typeof schoolPhase === 'string' ? schoolPhase.slice(0, 60) : 'South African CAPS';

      const prompt = `You are an experienced South African CAPS curriculum educational specialist for Ithuteng Extra Lessons (Lawley 2, South Africa).
Analyze the following REAL recorded performance data for ${learnerName.trim().slice(0, 120)} (${grade.trim().slice(0, 40)} · ${safePhase}) in ${subjectName.trim().slice(0, 120)}:
- Registered Subjects: ${safeSubjects.length ? safeSubjects.join(', ') : subjectName}
- CAPS Curriculum Topics (${grade}): ${safeTopics.length ? safeTopics.join('; ') : 'Core phase topics'}
- Recorded Assessment Scores: ${JSON.stringify(metrics.assessmentScores.slice(0, 30))}
- Lesson Completion Rate: ${Number(metrics.lessonCompletionRate ?? 0)}%${learningProgress ? ` (${learningProgress.completedLessons ?? 0}/${learningProgress.totalLessons ?? 0} lessons completed)` : ''}
- Attendance Rate: ${Number(metrics.attendanceRate ?? 100)}%
- Pending Assessments: ${Number(metrics.pendingAssessments ?? 0)}

RULES:
1. Base your analysis STRICTLY on the recorded metrics above. Never invent scores or facts.
2. Tailor all recommendations strictly to ${grade} (${safePhase}) expectations in South Africa.
3. Never label a learner as a "failure". Use supportive educational framing.
4. Choose statusLabel from ONLY: "Needs additional support", "Improving", "Performing well", "Requires teacher attention", "At risk of falling behind".
5. Provide 3-4 concrete, actionable CAPS-aligned recommendations for the teacher/learner.
6. Provide a warm, plain-language summary suitable for parents without jargon.`;

      const response = await executeGeminiWithRetry(() =>
        ai.models.generateContent({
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
        })
      );

      const parsed = parseGeminiJson<{
        statusLabel?: string;
        teacherSummary?: string;
        parentSummary?: string;
        recommendations?: string[];
      }>(response.text, '{}');

      if (!parsed.teacherSummary || !Array.isArray(parsed.recommendations)) {
        res.status(502).json({ error: 'Gemini returned an incomplete analysis payload. Please retry.' });
        return;
      }

      res.json(parsed);
    } catch (error) {
      console.error('[Gemini] analyze-performance error:', error instanceof Error ? error.message : error);
      sendGeminiError(res, error, 'AI performance analysis failed.');
    }
  });

  // 2. Group / cohort AI insights for teachers & admins
  app.post('/api/gemini/group-insights', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers and administrators can generate cohort AI insights.' });
      return;
    }

    try {
      const { scopeTitle, cohortSummary } = (req.body || {}) as {
        scopeTitle?: unknown;
        cohortSummary?: unknown;
      };
      if (typeof scopeTitle !== 'string' || !scopeTitle.trim() || !cohortSummary) {
        res.status(400).json({ error: 'scopeTitle and cohortSummary are required.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'AI cohort insights are currently unavailable because GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const prompt = `You are an educational analytics specialist for Ithuteng Extra Lessons.
Review this real cohort snapshot for "${scopeTitle.trim().slice(0, 160)}":
${JSON.stringify(cohortSummary).slice(0, 8000)}

Produce 4 concise, explainable insights grounded strictly in the provided numbers (e.g., learners needing additional support, improving learners, outstanding assignments, lowest average subject) plus 3 suggested teacher actions. Never invent numbers.`;

      const response = await executeGeminiWithRetry(() =>
        ai.models.generateContent({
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
        })
      );

      const parsed = parseGeminiJson<{
        headline?: string;
        insights?: Array<{ title: string; detail: string; category: string }>;
        suggestedActions?: string[];
      }>(response.text, '{}');

      if (!parsed.headline || !Array.isArray(parsed.insights)) {
        res.status(502).json({ error: 'Gemini returned an incomplete cohort insights payload. Please retry.' });
        return;
      }

      res.json(parsed);
    } catch (error) {
      console.error('[Gemini] group-insights error:', error instanceof Error ? error.message : error);
      sendGeminiError(res, error, 'Cohort AI insights failed.');
    }
  });

  // 3. Generate Draft Assessment (saved as draft for teacher approval)
  app.post('/api/gemini/generate-assessment', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Only teachers and administrators can generate assessments.' });
      return;
    }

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
      } = (req.body || {}) as {
        subjectName?: unknown;
        grade?: unknown;
        schoolPhase?: unknown;
        topic?: unknown;
        curriculumTopics?: unknown;
        difficulty?: unknown;
        questionCount?: unknown;
        totalMarks?: unknown;
        timeLimitMinutes?: unknown;
        description?: unknown;
        questionTypes?: unknown;
      };

      if (
        typeof subjectName !== 'string' ||
        !subjectName.trim() ||
        typeof grade !== 'string' ||
        !grade.trim() ||
        typeof topic !== 'string' ||
        !topic.trim()
      ) {
        res.status(400).json({ error: 'subjectName, grade, and topic are required.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'AI assessment generation is currently unavailable because GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const safeCount = Math.min(Math.max(Number(questionCount) || 5, 1), 15);
      const safeMarks = Math.min(Math.max(Number(totalMarks) || 20, 5), 200);
      const safeMinutes = Math.min(Math.max(Number(timeLimitMinutes) || 25, 5), 180);
      const safeDescription = typeof description === 'string' ? description.trim().slice(0, 1200) : '';
      const safeDifficulty = typeof difficulty === 'string' && difficulty.trim() ? difficulty.trim().slice(0, 40) : 'Standard';
      const safePhase = typeof schoolPhase === 'string' && schoolPhase.trim() ? schoolPhase.trim().slice(0, 60) : 'South African CAPS';
      const safeTopics = Array.isArray(curriculumTopics)
        ? curriculumTopics.filter((t): t is string => typeof t === 'string').slice(0, 20)
        : [];
      const safeTypes = Array.isArray(questionTypes) && questionTypes.length > 0
        ? questionTypes.filter((t): t is string => typeof t === 'string').slice(0, 6)
        : ['multiple_choice', 'true_false', 'short_answer', 'fill_blank'];

      const prompt = `Create a draft South African CAPS-aligned ${safeDifficulty} assessment for Ithuteng Extra Lessons.
Subject: ${subjectName.trim().slice(0, 120)}
School Phase: ${safePhase}
Grade: ${grade.trim().slice(0, 40)}
Requested Topic: ${topic.trim().slice(0, 200)}
Grade CAPS Topics Reference: ${safeTopics.length ? safeTopics.join('; ') : topic}
Number of questions: ${safeCount}
Target total marks: ${safeMarks}
Target time limit: ${safeMinutes} minutes
Allowed question types: ${safeTypes.join(', ')}
${safeDescription ? `Teacher Description / Instructions to Follow:\n${safeDescription}\n` : ''}
CRITICAL ACCURACY RULE:
- Strictly match the reading level, vocabulary, mathematical complexity, and cognitive demand to South African CAPS ${grade} (${safePhase}).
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

      const response = await executeGeminiWithRetry(() =>
        ai.models.generateContent({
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
        })
      );

      const parsed = parseGeminiJson<{
        title?: string;
        instructions?: string;
        questions?: Array<{
          id?: string;
          type?: string;
          prompt?: string;
          options?: string[];
          correctAnswer?: string;
          marks?: number;
          explanation?: string;
        }>;
      }>(response.text, '{}');

      if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        res.status(502).json({
          error: 'Gemini returned an empty or malformed assessment. Please try again.',
        });
        return;
      }

      parsed.questions = parsed.questions.map((q, idx) => ({
        id: q.id || `q${idx + 1}`,
        type: q.type || 'multiple_choice',
        prompt: String(q.prompt || '').trim(),
        options: Array.isArray(q.options) ? q.options : [],
        correctAnswer: String(q.correctAnswer || '').trim(),
        marks: Math.max(1, Math.round(Number(q.marks) || 1)),
        explanation: String(q.explanation || '').trim(),
      }));

      res.json(parsed);
    } catch (error) {
      console.error('[Gemini] generate-assessment error:', error instanceof Error ? error.message : error);
      sendGeminiError(res, error, 'AI assessment generation failed.');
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
      } = (req.body || {}) as {
        subjectName?: unknown;
        grade?: unknown;
        schoolPhase?: unknown;
        question?: unknown;
        registeredSubjects?: unknown;
        curriculumTopics?: unknown;
        assessmentHistory?: Array<{ title: string; percentage?: number }>;
        learningProgress?: { completedLessons?: number; totalLessons?: number };
        performanceContext?: unknown;
        mode?: unknown;
      };

      if (typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'A question or topic is required.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'AI study assistant is currently unavailable because GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const safeSubject = typeof subjectName === 'string' && subjectName.trim() ? subjectName.trim().slice(0, 120) : 'Mathematics';
      const safeGrade = typeof grade === 'string' && grade.trim() ? grade.trim().slice(0, 40) : 'Grade 11';
      const safePhase = typeof schoolPhase === 'string' && schoolPhase.trim() ? schoolPhase.trim().slice(0, 60) : 'South African CAPS';
      const safeMode = mode === 'practice' || mode === 'review_mistake' ? mode : 'explain';
      const safeQuestion = question.trim().slice(0, 2000);
      const safeRegSubjects = Array.isArray(registeredSubjects)
        ? registeredSubjects.filter((s): s is string => typeof s === 'string').slice(0, 20)
        : [];
      const safeTopics = Array.isArray(curriculumTopics)
        ? curriculumTopics.filter((t): t is string => typeof t === 'string').slice(0, 25)
        : [];
      const safeHistory = Array.isArray(assessmentHistory) ? assessmentHistory.slice(0, 10) : [];
      const safePerfContext =
        typeof performanceContext === 'string' ? performanceContext.trim().slice(0, 500) : '';

      const prompt = `You are a friendly, encouraging study tutor at Ithuteng Extra Lessons (Lawley 2, South Africa).
Learner Grade: ${safeGrade}
School Phase: ${safePhase}
Subject: ${safeSubject}
Mode: ${safeMode}
Registered Subjects: ${safeRegSubjects.length ? safeRegSubjects.join(', ') : safeSubject}
CAPS Topics (${safeGrade} ${safeSubject}): ${safeTopics.length ? safeTopics.join('; ') : 'Core phase topics'}
${safeHistory.length ? `Recent Assessment Scores: ${JSON.stringify(safeHistory)}` : ''}
${learningProgress ? `Lesson Progress: ${learningProgress.completedLessons ?? 0}/${learningProgress.totalLessons ?? 0} lessons completed` : ''}
${safePerfContext ? `Performance context: ${safePerfContext}` : ''}

Learner message: "${safeQuestion}"

GUIDELINES:
1. Match explanations strictly to South African CAPS ${safeGrade} (${safePhase}) depth — simple, encouraging, concrete examples for Foundation Phase (Grade R-3), clear scaffolded steps for Intermediate/Senior Phase, and NSC exam precision for FET (Grade 10-12).
2. Guide the learner step-by-step so they understand the underlying concept.
3. If the learner appears to be pasting a graded test/exam question, do NOT just hand over a final answer; explain the method and walk through a similar practice example instead.
4. Keep explanations warm, structured, clear, and culturally grounded for a South African learner.`;

      const response = await executeGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
        })
      );

      if (!response.text?.trim()) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      res.json({ reply: response.text });
    } catch (error) {
      console.error('[Gemini] tutor error:', error instanceof Error ? error.message : error);
      sendGeminiError(res, error, 'AI study assistant failed.');
    }
  });

  // 5. AI-assisted chat moderation flagging (flags for review, never silently punishes)
  app.post('/api/gemini/moderate-chat', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { text, roomContext } = (req.body || {}) as { text?: unknown; roomContext?: unknown };
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Chat text is required for moderation.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'AI chat moderation is currently unavailable because GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const safeText = text.trim().slice(0, 2000);
      const safeContext =
        typeof roomContext === 'string' && roomContext.trim()
          ? roomContext.trim().slice(0, 120)
          : 'Learning discussion';

      const prompt = `Evaluate this school learning platform chat message for safety and respectfulness.
Room context: ${safeContext}
Message: "${safeText}"

Flag ONLY if it contains inappropriate language, bullying, harassment, threats, or clear disruptive off-topic spam.
Return JSON with:
- flagged (boolean)
- reason (short neutral explanation if flagged, empty string otherwise)
- suggestedWarning (respectful reminder if flagged, e.g. "Please keep this conversation respectful and focused on learning.")`;

      const response = await executeGeminiWithRetry(() =>
        ai.models.generateContent({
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
        })
      );

      const parsed = parseGeminiJson<{
        flagged?: boolean;
        reason?: string;
        suggestedWarning?: string;
      }>(response.text, '{"flagged":false,"reason":"","suggestedWarning":""}');

      res.json({
        flagged: Boolean(parsed.flagged),
        reason: typeof parsed.reason === 'string' ? parsed.reason : '',
        suggestedWarning: typeof parsed.suggestedWarning === 'string' ? parsed.suggestedWarning : '',
      });
    } catch (error) {
      console.error('[Gemini] moderate-chat error:', error instanceof Error ? error.message : error);
      sendGeminiError(res, error, 'Moderation check failed.');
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
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      res.status(status).json({ error: message });
    }
  );

  return app;
}
