-- ============================================================================
-- Ithuteng Extra Lessons LMS — Supabase PostgreSQL & Storage Migration
-- Safe, repeatable migration for persistent custom authentication, JWT
-- revocation, uploaded material metadata, and Supabase Storage buckets.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Persistent Custom Portal Accounts
CREATE TABLE IF NOT EXISTS public.portal_accounts (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'learner', 'parent')),
  grade TEXT,
  subject_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  teaching_assignments JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'restricted')),
  password_hash TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT portal_accounts_email_lowercase CHECK (email = LOWER(TRIM(email))),
  CONSTRAINT portal_accounts_email_format CHECK (POSITION('@' IN email) > 1)
);

CREATE INDEX IF NOT EXISTS idx_portal_accounts_role ON public.portal_accounts (role);
CREATE INDEX IF NOT EXISTS idx_portal_accounts_status ON public.portal_accounts (status);
CREATE INDEX IF NOT EXISTS idx_portal_accounts_updated_at ON public.portal_accounts (updated_at DESC);

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION public.set_updated_at_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_portal_accounts_updated_at ON public.portal_accounts;
CREATE TRIGGER trg_portal_accounts_updated_at
  BEFORE UPDATE ON public.portal_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_timestamp();

-- 2. Persistent Revoked JWT Registry (survives restarts & horizontal scaling)
CREATE TABLE IF NOT EXISTS public.revoked_jwts (
  jti TEXT PRIMARY KEY,
  token_type TEXT NOT NULL DEFAULT 'refresh' CHECK (token_type IN ('access', 'refresh')),
  subject_uid TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revoked_jwts_expires_at ON public.revoked_jwts (expires_at);

-- 3. Uploaded Learning Materials & Videos Registry (metadata audit trail)
CREATE TABLE IF NOT EXISTS public.uploaded_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket TEXT NOT NULL,
  object_path TEXT NOT NULL,
  asset_kind TEXT NOT NULL CHECK (asset_kind IN ('material', 'video')),
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  uploaded_by_uid TEXT NOT NULL,
  public_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bucket, object_path)
);

CREATE INDEX IF NOT EXISTS idx_uploaded_assets_uploader ON public.uploaded_assets (uploaded_by_uid);
CREATE INDEX IF NOT EXISTS idx_uploaded_assets_kind ON public.uploaded_assets (asset_kind, created_at DESC);

-- 4. Strict Row Level Security (default deny for browser/anon; service_role bypasses RLS)
ALTER TABLE public.portal_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.revoked_jwts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uploaded_assets ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'portal_accounts' AND policyname = 'portal_accounts_deny_client'
  ) THEN
    CREATE POLICY portal_accounts_deny_client ON public.portal_accounts
      FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'revoked_jwts' AND policyname = 'revoked_jwts_deny_client'
  ) THEN
    CREATE POLICY revoked_jwts_deny_client ON public.revoked_jwts
      FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'uploaded_assets' AND policyname = 'uploaded_assets_deny_client'
  ) THEN
    CREATE POLICY uploaded_assets_deny_client ON public.uploaded_assets
      FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;

-- 5. Storage Buckets (Materials: PDFs & Images, Videos: Lesson Recordings)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ithuteng-materials',
  'ithuteng-materials',
  true,
  26214400, -- 25 MB
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ithuteng-videos',
  'ithuteng-videos',
  true,
  157286400, -- 150 MB
  ARRAY['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg', 'video/x-msvideo', 'video/x-matroska', 'video/mpeg']
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
