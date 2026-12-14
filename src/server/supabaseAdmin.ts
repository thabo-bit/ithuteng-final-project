import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseStorageBuckets {
  materialsBucket: string;
  videosBucket: string;
  publicReads: boolean;
}

export interface SupabaseServerConfig {
  configured: boolean;
  url: string;
  serviceKey: string;
  buckets: SupabaseStorageBuckets;
}

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function getSupabaseServerConfig(): SupabaseServerConfig {
  const url = (process.env.SUPABASE_URL || '').trim();
  const serviceKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  const materialsBucket =
    (process.env.SUPABASE_MATERIALS_BUCKET || 'ithuteng-materials').trim() || 'ithuteng-materials';
  const videosBucket =
    (process.env.SUPABASE_VIDEOS_BUCKET || 'ithuteng-videos').trim() || 'ithuteng-videos';
  const publicReads = (process.env.SUPABASE_STORAGE_PUBLIC || 'true').trim().toLowerCase() !== 'false';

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
    buckets: {
      materialsBucket,
      videosBucket,
      publicReads,
    },
  };
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const cfg = getSupabaseServerConfig();
  if (!cfg.configured) return null;

  const cacheFingerprint = `${cfg.url}|${cfg.serviceKey.length}`;
  if (cachedClient && cachedKey === cacheFingerprint) {
    return cachedClient;
  }

  cachedClient = createClient(cfg.url, cfg.serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedKey = cacheFingerprint;
  return cachedClient;
}

export async function checkSupabaseConnectivity(): Promise<{
  configured: boolean;
  databaseReachable: boolean;
  storageConfigured: boolean;
  error?: string;
}> {
  const client = getSupabaseAdminClient();
  const cfg = getSupabaseServerConfig();
  if (!client) {
    return {
      configured: false,
      databaseReachable: false,
      storageConfigured: false,
      error: 'SUPABASE_URL or SUPABASE_SECRET_KEY is not configured.',
    };
  }

  try {
    const { error } = await client.from('portal_accounts').select('uid', { head: true, count: 'exact' }).limit(1);
    if (error) {
      return {
        configured: true,
        databaseReachable: false,
        storageConfigured: cfg.configured,
        error: error.message,
      };
    }
    return {
      configured: true,
      databaseReachable: true,
      storageConfigured: cfg.configured,
    };
  } catch (err) {
    return {
      configured: true,
      databaseReachable: false,
      storageConfigured: cfg.configured,
      error: err instanceof Error ? err.message : 'Unable to reach Supabase.',
    };
  }
}
