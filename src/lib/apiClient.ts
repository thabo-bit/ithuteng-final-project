const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

const PLACEHOLDER_API_HOSTS = new Set([
  'your-render-service-name.onrender.com',
  'your-render-service.onrender.com',
  'your-api.onrender.com',
  'your-backend.onrender.com',
  'example.com',
  'api.example.com',
]);

function isPlaceholderApiHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return PLACEHOLDER_API_HOSTS.has(host) || host.includes('your-render-service');
}

let hasPlaceholderOrInvalidOverride = false;

function validateApiBaseUrl(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (isPlaceholderApiHost(parsed.hostname)) {
      hasPlaceholderOrInvalidOverride = true;
      console.warn(
        `[API Client] Ignoring placeholder VITE_API_BASE_URL ("${parsed.hostname}"). Using same-origin /api routes instead.`
      );
      return '';
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    }
  } catch {
    hasPlaceholderOrInvalidOverride = true;
  }
  console.warn(
    '[API Client] VITE_API_BASE_URL is invalid; falling back to same-origin /api routes.'
  );
  return '';
}

const API_BASE_URL = validateApiBaseUrl(rawBaseUrl);

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function isApiBaseConfigured(): boolean {
  // Same-origin /api/* works natively on Vercel, localhost, and AI Studio unless a broken override is set
  return !hasPlaceholderOrInvalidOverride;
}

export function getApiMisconfigurationMessage(): string {
  return `VITE_API_BASE_URL in Vercel is still set to "${rawBaseUrl}". Everything now runs on Vercel — delete VITE_API_BASE_URL in Vercel Environment Variables and redeploy (requests are already falling back to Vercel /api).`;
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return API_BASE_URL || '/';
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}

export function resolveMediaAssetUrl(url?: string | null): string {
  const clean = (url || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/api/')) {
    return resolveApiUrl(clean);
  }
  return clean;
}

export async function parseApiJson<T>(res: Response, fallbackError: string): Promise<T> {
  if (res.status === 405 && !API_BASE_URL) {
    throw new Error(
      `${fallbackError} (HTTP 405 — ensure Vercel has deployed the /api serverless routes from the latest commit).`
    );
  }
  const rawText = await res.text();
  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (res.status === 413) {
      throw new Error('File exceeds the direct serverless upload size limit (4.5 MB).');
    }
    if (res.status === 405) {
      throw new Error(
        `${fallbackError} (HTTP 405 Method Not Allowed — check /api deployment on Vercel).`
      );
    }
    if (rawText.trim().startsWith('<')) {
      throw new Error(
        `${fallbackError} (HTTP ${res.status}: server returned HTML instead of JSON. Check Vercel /api function logs and environment variables).`
      );
    }
    throw new Error(rawText.trim() || `${fallbackError} (HTTP ${res.status}).`);
  }
}

export async function apiFetch(pathOrUrl: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(resolveApiUrl(pathOrUrl), { ...init, headers });
}
