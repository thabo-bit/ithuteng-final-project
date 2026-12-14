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

function validateApiBaseUrl(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (isPlaceholderApiHost(parsed.hostname)) {
      console.error(
        `[API Client] VITE_API_BASE_URL is set to the placeholder "${parsed.hostname}". Replace it with your real Render backend URL.`
      );
      return '';
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    }
  } catch {
    // Ignore malformed base URL and warn in console
  }
  console.warn(
    '[API Client] VITE_API_BASE_URL is invalid. Expected an http(s) URL pointing to your live Render service.'
  );
  return '';
}

const API_BASE_URL = validateApiBaseUrl(rawBaseUrl);

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function isApiBaseConfigured(): boolean {
  if (API_BASE_URL) return true;
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app')
  );
}

export function getApiMisconfigurationMessage(): string {
  if (rawBaseUrl) {
    return `VITE_API_BASE_URL ("${rawBaseUrl}") is a placeholder or invalid URL. Replace it in Vercel Environment Variables with your actual live Render service URL from the Render dashboard, then redeploy.`;
  }
  return 'Backend API URL (VITE_API_BASE_URL) is not configured for this deployed frontend. Set VITE_API_BASE_URL to your live Render service URL in Vercel Environment Variables and redeploy.';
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
  if (res.status === 405 && !isApiBaseConfigured()) {
    throw new Error(getApiMisconfigurationMessage());
  }
  const rawText = await res.text();
  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (res.status === 405) {
      throw new Error(
        `${fallbackError} (HTTP 405 Method Not Allowed — ensure VITE_API_BASE_URL points to your Render Express backend URL and redeploy).`
      );
    }
    if (rawText.trim().startsWith('<')) {
      throw new Error(
        `${fallbackError} (HTTP ${res.status}: backend returned HTML instead of JSON. Check VITE_API_BASE_URL).`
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
