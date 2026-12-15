-- =============================================================================
-- CiGap (Ciputat Sigap) — PostgreSQL Schema Migration 004
-- Anti-Fraud & Report Protection Modules:
--   Modul A: Media & Report Photo Technical Validation Metadata
--   Modul B: Smart Duplicate Analysis & Non-Destructive Report Relations
--   Modul C: Enriched Audit Log Reason, Structured Metadata, and Target Types
-- =============================================================================
-- Safety & Migration Guarantees:
--   1. Strictly additive for tables/columns/indexes (ZERO DROP TABLE, ZERO DROP
--      COLUMN, ZERO DELETE, ZERO TRUNCATE, ZERO automatic data UPDATE).
--   2. Requires verified provenance chain:
--      001_cigap_schema -> 002_email_otp_and_notifications -> 003_gmail_smtp_email_otp_provider
--      in public.schema_migrations with valid applied_at chronological ordering.
--   3. Uses same-engine canonical AST verification (pg_temp + pg_get_constraintdef +
--      convalidated = TRUE) before replacing chk_audit_logs_target_type to add
--      'media' and 'relation' target types idempotently.
--   4. Does NOT modify Migration 001, Migration 002, or Migration 003 files.
-- =============================================================================

BEGIN;

-- =============================================================================
-- STEP 0: Pre-flight Migration 001 -> 002 -> 003 (-> 004) Provenance Check
-- =============================================================================
DO $$
DECLARE
  v_migs RECORD;
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004: table public.schema_migrations does not exist. Aborting.';
  END IF;

  SELECT COALESCE(BOOL_OR(version = '001_cigap_schema'), FALSE)                    AS has_001,
         COALESCE(BOOL_OR(version = '002_email_otp_and_notifications'), FALSE)     AS has_002,
         COALESCE(BOOL_OR(version = '003_gmail_smtp_email_otp_provider'), FALSE)   AS has_003,
         COALESCE(BOOL_OR(version = '004_antifraud_photo_duplicate_audit'), FALSE) AS has_004,
         MIN(applied_at) FILTER (WHERE version = '001_cigap_schema')                    AS applied_001,
         MIN(applied_at) FILTER (WHERE version = '002_email_otp_and_notifications')       AS applied_002,
         MIN(applied_at) FILTER (WHERE version = '003_gmail_smtp_email_otp_provider')     AS applied_003,
         MIN(applied_at) FILTER (WHERE version = '004_antifraud_photo_duplicate_audit')   AS applied_004
    INTO v_migs
    FROM public.schema_migrations;

  IF NOT (v_migs.has_001 AND v_migs.has_002 AND v_migs.has_003) THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004: prerequisite migrations missing (001=%, 002=%, 003=%). Aborting.',
      v_migs.has_001, v_migs.has_002, v_migs.has_003;
  END IF;

  IF v_migs.applied_001 IS NULL
     OR v_migs.applied_002 IS NULL
     OR v_migs.applied_003 IS NULL
     OR v_migs.applied_002 < v_migs.applied_001
     OR v_migs.applied_003 < v_migs.applied_002 THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004: invalid schema_migrations applied_at order (001=%, 002=%, 003=%). Aborting.',
      v_migs.applied_001, v_migs.applied_002, v_migs.applied_003;
  END IF;

  IF v_migs.has_004 AND (v_migs.applied_004 IS NULL OR v_migs.applied_004 < v_migs.applied_003) THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004: existing 004 record has invalid applied_at ordering (003=%, 004=%). Aborting.',
      v_migs.applied_003, v_migs.applied_004;
  END IF;

  IF to_regclass('public.media_objects') IS NULL
     OR to_regclass('public.laporan') IS NULL
     OR to_regclass('public.audit_logs') IS NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004: prerequisite tables (media_objects, laporan, audit_logs) missing. Aborting.';
  END IF;
END $$;

-- =============================================================================
-- STEP 1: Additive Columns & Constraints — public.media_objects (Modul A)
-- =============================================================================
ALTER TABLE public.media_objects
  ADD COLUMN IF NOT EXISTS validation_status TEXT,
  ADD COLUMN IF NOT EXISTS validation_summary_json JSONB;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE n.nspname = 'public'
      AND r.relname = 'media_objects'
      AND c.conname = 'chk_media_objects_validation_status'
  ) THEN
    ALTER TABLE public.media_objects
      ADD CONSTRAINT chk_media_objects_validation_status
      CHECK (
        validation_status IS NULL
        OR validation_status IN ('valid', 'needs_review', 'invalid')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_media_objects_validation_status
  ON public.media_objects (validation_status);

-- =============================================================================
-- STEP 2: Additive Columns & Constraints — public.laporan (Modul A & Modul B)
-- =============================================================================
ALTER TABLE public.laporan
  ADD COLUMN IF NOT EXISTS photo_validation_summary_json JSONB,
  ADD COLUMN IF NOT EXISTS duplicate_analysis_json JSONB,
  ADD COLUMN IF NOT EXISTS report_relation_json JSONB,
  ADD COLUMN IF NOT EXISTS supporting_report_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS primary_report_id TEXT REFERENCES public.laporan(id_tiket) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE n.nspname = 'public'
      AND r.relname = 'laporan'
      AND c.conname = 'chk_laporan_supporting_report_count'
  ) THEN
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_supporting_report_count
      CHECK (supporting_report_count >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE n.nspname = 'public'
      AND r.relname = 'laporan'
      AND c.conname = 'chk_laporan_primary_report_not_self'
  ) THEN
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_primary_report_not_self
      CHECK (primary_report_id IS NULL OR primary_report_id <> id_tiket);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_laporan_primary_report_id
  ON public.laporan (primary_report_id);

-- =============================================================================
-- STEP 3: New Relational Table — public.report_relations (Modul B)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.report_relations (
  id                TEXT PRIMARY KEY,
  primary_report_id TEXT NOT NULL REFERENCES public.laporan(id_tiket) ON DELETE CASCADE,
  related_report_id TEXT NOT NULL REFERENCES public.laporan(id_tiket) ON DELETE CASCADE,
  relation_status   TEXT NOT NULL,
  updated_by        TEXT NOT NULL,
  reason            TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_report_relations_no_self
    CHECK (primary_report_id <> related_report_id),
  CONSTRAINT chk_report_relations_status
    CHECK (relation_status IN ('related_pending', 'confirmed_supporting', 'not_duplicate', 'unlinked')),
  CONSTRAINT uq_report_relations_pair
    UNIQUE (primary_report_id, related_report_id)
);

CREATE INDEX IF NOT EXISTS idx_report_relations_primary
  ON public.report_relations (primary_report_id, relation_status);

CREATE INDEX IF NOT EXISTS idx_report_relations_related
  ON public.report_relations (related_report_id);

-- =============================================================================
-- STEP 4: Additive Columns & Canonical AST CHECK Swap — public.audit_logs (Modul C)
-- =============================================================================
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS reason TEXT,
  ADD COLUMN IF NOT EXISTS metadata_json JSONB;

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
  ON public.audit_logs (action, created_at DESC);

CREATE TEMP TABLE _ref004_chk_audit_logs (
  target_type TEXT,
  CONSTRAINT ref004_m002_audit_target CHECK (
    target_type IN (
      'report', 'reporter', 'staff', 'system', 'session', 'otp',
      'notification', 'push_subscription', 'email_delivery', 'email_suppression'
    )
  ),
  target_type_new TEXT,
  CONSTRAINT ref004_m004_audit_target CHECK (
    target_type_new IN (
      'report', 'reporter', 'staff', 'system', 'session', 'otp',
      'notification', 'push_subscription', 'email_delivery', 'email_suppression',
      'media', 'relation'
    )
  )
) ON COMMIT DROP;

DO $$
DECLARE
  v_bad_rows  INTEGER;
  v_bad_types TEXT;
  v_ref_m002  TEXT;
  v_ref_m004  TEXT;
  v_act       RECORD;
BEGIN
  SELECT COUNT(*) FILTER (
           WHERE target_type NOT IN (
             'report', 'reporter', 'staff', 'system', 'session', 'otp',
             'notification', 'push_subscription', 'email_delivery', 'email_suppression',
             'media', 'relation'
           )
         ),
         STRING_AGG(DISTINCT target_type, ', ' ORDER BY target_type) FILTER (
           WHERE target_type NOT IN (
             'report', 'reporter', 'staff', 'system', 'session', 'otp',
             'notification', 'push_subscription', 'email_delivery', 'email_suppression',
             'media', 'relation'
           )
         )
    INTO v_bad_rows, v_bad_types
    FROM public.audit_logs;

  IF v_bad_rows > 0 THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004 STEP 4: found % audit_logs row(s) with unsupported target_type [%]. Aborting.',
      v_bad_rows, COALESCE(v_bad_types, '<null>');
  END IF;

  SELECT pg_get_constraintdef(c.oid, true)
    INTO v_ref_m002
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref004_chk_audit_logs'
     AND c.contype = 'c'
     AND c.conname = 'ref004_m002_audit_target';

  SELECT replace(pg_get_constraintdef(c.oid, true), 'target_type_new', 'target_type')
    INTO v_ref_m004
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref004_chk_audit_logs'
     AND c.contype = 'c'
     AND c.conname = 'ref004_m004_audit_target';

  IF v_ref_m002 IS NULL OR v_ref_m004 IS NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004 STEP 4: unable to compute pg_temp canonical AST references. Aborting.';
  END IF;

  SELECT c.convalidated,
         pg_get_constraintdef(c.oid, true) AS act_def
    INTO v_act
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE n.nspname = 'public'
     AND r.relname = 'audit_logs'
     AND c.contype = 'c'
     AND c.conname = 'chk_audit_logs_target_type';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004 STEP 4: CHECK constraint public.audit_logs.chk_audit_logs_target_type missing (expected Migration 002 baseline). Aborting.';
  END IF;

  IF v_act.convalidated IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004 STEP 4: CHECK constraint chk_audit_logs_target_type is NOT validated (convalidated=%). Aborting.',
      v_act.convalidated;
  END IF;

  IF v_act.act_def IS NOT DISTINCT FROM v_ref_m004 THEN
    RAISE NOTICE 'MIGRATION 004 STEP 4: public.audit_logs.chk_audit_logs_target_type already matches canonical Migration 004 definition (idempotent no-op).';
  ELSIF v_act.act_def IS NOT DISTINCT FROM v_ref_m002 THEN
    ALTER TABLE public.audit_logs
      DROP CONSTRAINT chk_audit_logs_target_type;

    ALTER TABLE public.audit_logs
      ADD CONSTRAINT chk_audit_logs_target_type
      CHECK (
        target_type IN (
          'report', 'reporter', 'staff', 'system', 'session', 'otp',
          'notification', 'push_subscription', 'email_delivery', 'email_suppression',
          'media', 'relation'
        )
      );

    RAISE NOTICE 'MIGRATION 004 STEP 4: Updated chk_audit_logs_target_type to include media and relation target types.';
  ELSE
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 004 STEP 4: existing chk_audit_logs_target_type does not match Migration 002 or Migration 004 AST. Actual=[%] Expected002=[%] Expected004=[%]. Aborting.',
      v_act.act_def, v_ref_m002, v_ref_m004;
  END IF;
END $$;

-- =============================================================================
-- STEP 5: Post-Migration Self-Verification Assertions
-- =============================================================================
DO $$
DECLARE
  v_ref_m004 TEXT;
  v_post     RECORD;
BEGIN
  IF to_regclass('public.report_relations') IS NULL THEN
    RAISE EXCEPTION 'ASSERT 004a FAIL: table public.report_relations missing after migration.';
  END IF;

  SELECT replace(pg_get_constraintdef(c.oid, true), 'target_type_new', 'target_type')
    INTO v_ref_m004
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref004_chk_audit_logs'
     AND c.contype = 'c'
     AND c.conname = 'ref004_m004_audit_target';

  SELECT c.convalidated,
         pg_get_constraintdef(c.oid, true) AS act_def
    INTO v_post
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE n.nspname = 'public'
     AND r.relname = 'audit_logs'
     AND c.contype = 'c'
     AND c.conname = 'chk_audit_logs_target_type';

  IF NOT FOUND OR v_post.convalidated IS DISTINCT FROM TRUE OR v_post.act_def IS DISTINCT FROM v_ref_m004 THEN
    RAISE EXCEPTION 'ASSERT 004b FAIL: public.audit_logs.chk_audit_logs_target_type post-check failed. Actual=[%] Expected=[%]',
      v_post.act_def, v_ref_m004;
  END IF;
END $$;

-- =============================================================================
-- STEP 6: Record Migration 004 & Verify 001 -> 002 -> 003 -> 004 Provenance
-- =============================================================================
INSERT INTO public.schema_migrations (version, description)
VALUES (
  '004_antifraud_photo_duplicate_audit',
  'CiGap Migration 004: Add media/report photo validation metadata, smart duplicate analysis, report_relations table, and enriched audit_logs (reason, metadata_json, media/relation target_type)'
)
ON CONFLICT (version) DO NOTHING;

DO $$
DECLARE
  v_chain RECORD;
BEGIN
  SELECT COALESCE(BOOL_OR(version = '001_cigap_schema'), FALSE)                    AS has_001,
         COALESCE(BOOL_OR(version = '002_email_otp_and_notifications'), FALSE)     AS has_002,
         COALESCE(BOOL_OR(version = '003_gmail_smtp_email_otp_provider'), FALSE)   AS has_003,
         COALESCE(BOOL_OR(version = '004_antifraud_photo_duplicate_audit'), FALSE) AS has_004,
         MIN(applied_at) FILTER (WHERE version = '001_cigap_schema')                    AS applied_001,
         MIN(applied_at) FILTER (WHERE version = '002_email_otp_and_notifications')       AS applied_002,
         MIN(applied_at) FILTER (WHERE version = '003_gmail_smtp_email_otp_provider')     AS applied_003,
         MIN(applied_at) FILTER (WHERE version = '004_antifraud_photo_duplicate_audit')   AS applied_004,
         MIN(description) FILTER (WHERE version = '004_antifraud_photo_duplicate_audit')  AS desc_004
    INTO v_chain
    FROM public.schema_migrations;

  IF NOT (v_chain.has_001 AND v_chain.has_002 AND v_chain.has_003 AND v_chain.has_004) THEN
    RAISE EXCEPTION 'ASSERT 004c FAIL: incomplete schema_migrations chain (001=%, 002=%, 003=%, 004=%).',
      v_chain.has_001, v_chain.has_002, v_chain.has_003, v_chain.has_004;
  END IF;

  IF v_chain.desc_004 IS NULL OR btrim(v_chain.desc_004) = '' THEN
    RAISE EXCEPTION 'ASSERT 004c FAIL: schema_migrations description for 004_antifraud_photo_duplicate_audit is empty.';
  END IF;

  IF v_chain.applied_001 IS NULL
     OR v_chain.applied_002 IS NULL
     OR v_chain.applied_003 IS NULL
     OR v_chain.applied_004 IS NULL
     OR v_chain.applied_002 < v_chain.applied_001
     OR v_chain.applied_003 < v_chain.applied_002
     OR v_chain.applied_004 < v_chain.applied_003 THEN
    RAISE EXCEPTION 'ASSERT 004c FAIL: invalid schema_migrations chronological order.';
  END IF;
END $$;

COMMIT;
