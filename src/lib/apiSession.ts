export type BackendRole = 'admin' | 'teacher' | 'learner' | 'parent';

export interface BackendSessionInfo {
  uid: string;
  email: string;
  fullName: string;
  role: BackendRole;
  email_verified: boolean;
  authSource: 'firebase' | 'custom_jwt';
  expiresAtIso: string;
}

export interface BackendAuthStatus {
  firstRunBootstrapAvailable: boolean;
  envAdminConfigured: boolean;
  jwtAlgorithm: string;
  accessTtlSeconds: number;
  defaultBootstrapEmail: string;
}

interface AuthTokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  expiresAtIso: string;
  session: Omit<BackendSessionInfo, 'expiresAtIso'>;
}

// Strict in-memory token store (never written to localStorage or sessionStorage)
let memoryAccessToken: string | null = null;
let memoryRefreshToken: string | null = null;
let memoryExpiresAtMs = 0;
let memorySession: BackendSessionInfo | null = null;
let refreshInFlight: Promise<string | null> | null = null;

type SessionListener = (session: BackendSessionInfo | null) => void;
const listeners = new Set<SessionListener>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener(memorySession);
  }
}

export function subscribeBackendSession(listener: SessionListener): () => void {
  listeners.add(listener);
  listener(memorySession);
  return () => {
    listeners.delete(listener);
  };
}

export function getBackendSessionInfo(): BackendSessionInfo | null {
  return memorySession;
}

function storeAuthResponse(data: AuthTokenResponse): BackendSessionInfo {
  memoryAccessToken = data.accessToken;
  memoryRefreshToken = data.refreshToken;
  memoryExpiresAtMs = Date.now() + Math.max(30, data.expiresInSeconds) * 1000;
  memorySession = {
    ...data.session,
    expiresAtIso: data.expiresAtIso,
  };
  notifyListeners();
  return memorySession;
}

export function clearMemoryTokens(): void {
  memoryAccessToken = null;
  memoryRefreshToken = null;
  memoryExpiresAtMs = 0;
  memorySession = null;
  notifyListeners();
}

async function readJsonSafe<T>(res: Response, fallbackError: string): Promise<T> {
  const rawText = await res.text();
  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (rawText.trim().startsWith('<')) {
      throw new Error(`${fallbackError} (Server returned HTML HTTP ${res.status}).`);
    }
    throw new Error(rawText.trim() || `${fallbackError} (HTTP ${res.status}).`);
  }
}

export async function fetchBackendAuthStatus(): Promise<BackendAuthStatus> {
  const res = await fetch('/api/auth/status');
  if (!res.ok) {
    throw new Error('Unable to reach backend security service.');
  }
  return readJsonSafe<BackendAuthStatus>(res, 'Unable to reach backend security service');
}

export async function exchangeFirebaseTokenForJwt(
  firebaseIdToken: string
): Promise<BackendSessionInfo> {
  const res = await fetch('/api/auth/exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: firebaseIdToken }),
  });
  const payload = await readJsonSafe<Partial<AuthTokenResponse> & { error?: string }>(
    res,
    'Failed to establish backend session'
  );
  if (!res.ok || !payload.accessToken || !payload.refreshToken || !payload.session) {
    throw new Error(payload.error || 'Failed to establish Node.js JWT session.');
  }
  return storeAuthResponse(payload as AuthTokenResponse);
}

export async function loginWithCustomBackend(
  email: string,
  password: string
): Promise<BackendSessionInfo> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  const payload = await readJsonSafe<Partial<AuthTokenResponse> & { error?: string }>(
    res,
    'Custom backend authentication failed'
  );
  if (!res.ok || !payload.accessToken || !payload.refreshToken || !payload.session) {
    throw new Error(payload.error || 'Custom backend authentication failed.');
  }
  return storeAuthResponse(payload as AuthTokenResponse);
}

export async function bootstrapCustomBackendAdmin(
  email: string,
  fullName: string,
  password: string
): Promise<BackendSessionInfo> {
  const res = await fetch('/api/auth/bootstrap-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      fullName: fullName.trim(),
      password,
    }),
  });
  const payload = await readJsonSafe<Partial<AuthTokenResponse> & { error?: string }>(
    res,
    'Unable to claim administrator access'
  );
  if (!res.ok || !payload.accessToken || !payload.refreshToken || !payload.session) {
    throw new Error(payload.error || 'Unable to claim administrator access.');
  }
  return storeAuthResponse(payload as AuthTokenResponse);
}

export async function refreshBackendJwt(): Promise<string | null> {
  if (!memoryRefreshToken) return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: memoryRefreshToken }),
      });
      if (!res.ok) {
        clearMemoryTokens();
        return null;
      }
      const payload = (await res.json()) as AuthTokenResponse;
      storeAuthResponse(payload);
      return payload.accessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function revokeBackendJwt(): Promise<void> {
  const token = memoryAccessToken;
  const refresh = memoryRefreshToken;
  clearMemoryTokens();
  if (!token && !refresh) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ refreshToken: refresh }),
    });
  } catch {
    // Best-effort revocation
  }
}

export async function getValidMemoryAccessToken(): Promise<string | null> {
  if (memoryAccessToken && Date.now() < memoryExpiresAtMs - 60_000) {
    return memoryAccessToken;
  }
  if (memoryRefreshToken) {
    return refreshBackendJwt();
  }
  return null;
}
