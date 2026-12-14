-- =============================================================================
-- CiGap (Ciputat Sigap) — PostgreSQL Schema Migration 003 (Final)
-- Enforce 'gmail_smtp' as the sole permitted email provider in:
--   1. public.otp_challenges.chk_otp_challenges_email_provider
--   2. public.notification_deliveries.chk_notification_deliveries_channel_provider_sub
-- =============================================================================
-- Architectural Decision & Safety Guarantees:
--   1. Gmail SMTP (via Nodemailer) is the sole active email provider in CiGap.
--      'resend', 'simulated_dev', and 'dev_mock' are NOT permitted for email rows.
--      Web push notifications remain locked to provider = 'fcm'.
--   2. Constraint-replacement scope (transparent audit note):
--      - Uses ALTER TABLE ... DROP CONSTRAINT + ADD CONSTRAINT inside a single
--        atomic transaction (BEGIN ... COMMIT) ONLY to replace the two targeted
--        CHECK constraints after fail-closed canonical AST verification.
--      - Contains ZERO DROP TABLE, ZERO DROP COLUMN, ZERO DELETE, ZERO TRUNCATE,
--        and ZERO automatic UPDATE statements.
--   3. Strict migration sequence & fail-closed provenance verification:
--      - Requires BOTH 001_cigap_schema AND 002_email_otp_and_notifications in
--        public.schema_migrations with valid applied_at ordering (001 <= 002,
--        and <= 003 on idempotent re-runs).
--      - Requires public.otp_challenges (channel TEXT NOT NULL, provider TEXT NOT NULL).
--      - Requires public.notification_deliveries (channel TEXT NOT NULL,
--        provider TEXT NOT NULL, push_subscription_id TEXT nullable).
--   4. Pre-change data audit (strict fail-closed, zero automatic data mutation):
--      - Aborts with RAISE EXCEPTION if ANY existing row with channel = 'email'
--        in otp_challenges or notification_deliveries has a provider other than
--        'gmail_smtp', or violates the target notification_deliveries rule.
--      - Never modifies or deletes existing rows automatically.
--   5. Same-engine canonical AST verification (pg_temp + pg_get_constraintdef +
--      convalidated = TRUE) before replacing each CHECK constraint:
--      - otp_challenges.chk_otp_challenges_email_provider:
--          CHECK (channel <> 'email' OR provider = 'gmail_smtp')
--      - notification_deliveries.chk_notification_deliveries_channel_provider_sub:
--          CHECK (
--            (channel = 'email' AND provider = 'gmail_smtp' AND push_subscription_id IS NULL)
--            OR (channel = 'web_push' AND provider = 'fcm')
--          )
--   6. Post-migration assertions verify both constraints and 001 -> 002 -> 003
--      schema_migrations provenance (version + NOT NULL description).
--   7. Does NOT modify Migration 001 or Migration 002 files.
-- =============================================================================

BEGIN;

-- =============================================================================
-- STEP 0: Pre-flight Migration 001 -> 002 (-> 003) Provenance & Schema Check (Fail-Closed)
-- =============================================================================
DO $$
DECLARE
  v_migs RECORD;
  v_col  RECORD;
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: table public.schema_migrations does not exist. Aborting.';
  END IF;

  SELECT COALESCE(BOOL_OR(version = '001_cigap_schema'), FALSE)                    AS has_001,
         COALESCE(BOOL_OR(version = '002_email_otp_and_notifications'), FALSE)     AS has_002,
         COALESCE(BOOL_OR(version = '003_gmail_smtp_email_otp_provider'), FALSE)   AS has_003,
         MIN(applied_at) FILTER (WHERE version = '001_cigap_schema')                  AS applied_001,
         MIN(applied_at) FILTER (WHERE version = '002_email_otp_and_notifications')   AS applied_002,
         MIN(applied_at) FILTER (WHERE version = '003_gmail_smtp_email_otp_provider') AS applied_003
    INTO v_migs
    FROM public.schema_migrations;

  IF NOT v_migs.has_001 THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: 001_cigap_schema not found in public.schema_migrations. Aborting.';
  END IF;

  IF NOT v_migs.has_002 THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: 002_email_otp_and_notifications not found in public.schema_migrations. Aborting.';
  END IF;

  IF v_migs.applied_001 IS NULL OR v_migs.applied_002 IS NULL OR v_migs.applied_002 < v_migs.applied_001 THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: invalid schema_migrations applied_at ordering (001=%, 002=%). Aborting.',
      v_migs.applied_001, v_migs.applied_002;
  END IF;

  IF v_migs.has_003 AND (v_migs.applied_003 IS NULL OR v_migs.applied_003 < v_migs.applied_002) THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: invalid schema_migrations applied_at ordering for existing 003 record (002=%, 003=%). Aborting.',
      v_migs.applied_002, v_migs.applied_003;
  END IF;

  -- Verify public.otp_challenges & required columns
  IF to_regclass('public.otp_challenges') IS NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: table public.otp_challenges does not exist. Aborting.';
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) AS col_type, a.attnotnull
    INTO v_col
    FROM pg_attribute a
   WHERE a.attrelid = 'public.otp_challenges'::regclass
     AND a.attname = 'channel'
     AND a.attnum > 0
     AND NOT a.attisdropped;

  IF NOT FOUND OR v_col.col_type <> 'text' OR v_col.attnotnull IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: public.otp_challenges.channel missing or does not match Migration 002 schema (expected text NOT NULL). Aborting.';
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) AS col_type, a.attnotnull
    INTO v_col
    FROM pg_attribute a
   WHERE a.attrelid = 'public.otp_challenges'::regclass
     AND a.attname = 'provider'
     AND a.attnum > 0
     AND NOT a.attisdropped;

  IF NOT FOUND OR v_col.col_type <> 'text' OR v_col.attnotnull IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: public.otp_challenges.provider missing or does not match Migration 001/002 schema (expected text NOT NULL). Aborting.';
  END IF;

  -- Verify public.notification_deliveries & required columns
  IF to_regclass('public.notification_deliveries') IS NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: table public.notification_deliveries does not exist. Aborting.';
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) AS col_type, a.attnotnull
    INTO v_col
    FROM pg_attribute a
   WHERE a.attrelid = 'public.notification_deliveries'::regclass
     AND a.attname = 'channel'
     AND a.attnum > 0
     AND NOT a.attisdropped;

  IF NOT FOUND OR v_col.col_type <> 'text' OR v_col.attnotnull IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: public.notification_deliveries.channel missing or does not match Migration 002 schema (expected text NOT NULL). Aborting.';
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) AS col_type, a.attnotnull
    INTO v_col
    FROM pg_attribute a
   WHERE a.attrelid = 'public.notification_deliveries'::regclass
     AND a.attname = 'provider'
     AND a.attnum > 0
     AND NOT a.attisdropped;

  IF NOT FOUND OR v_col.col_type <> 'text' OR v_col.attnotnull IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: public.notification_deliveries.provider missing or does not match Migration 002 schema (expected text NOT NULL). Aborting.';
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) AS col_type, a.attnotnull
    INTO v_col
    FROM pg_attribute a
   WHERE a.attrelid = 'public.notification_deliveries'::regclass
     AND a.attname = 'push_subscription_id'
     AND a.attnum > 0
     AND NOT a.attisdropped;

  IF NOT FOUND OR v_col.col_type <> 'text' OR v_col.attnotnull IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: public.notification_deliveries.push_subscription_id missing or does not match Migration 002 schema (expected nullable text). Aborting.';
  END IF;
END $$;

-- =============================================================================
-- STEP 0b: Pre-Change Data Audit (Strict Fail-Closed, Zero Automatic Mutation)
-- =============================================================================
DO $$
DECLARE
  v_bad_otp_rows               INTEGER;
  v_bad_otp_providers          TEXT;
  v_ok_otp_email_rows          INTEGER;
  v_bad_nd_email_provider_rows INTEGER;
  v_bad_nd_email_providers     TEXT;
  v_bad_nd_rule_rows           INTEGER;
  v_ok_nd_email_rows           INTEGER;
  v_ok_nd_push_rows            INTEGER;
BEGIN
  SELECT COUNT(*) FILTER (
           WHERE channel = 'email'
             AND provider IS DISTINCT FROM 'gmail_smtp'
         ),
         STRING_AGG(DISTINCT provider, ', ' ORDER BY provider) FILTER (
           WHERE channel = 'email'
             AND provider IS DISTINCT FROM 'gmail_smtp'
         ),
         COUNT(*) FILTER (
           WHERE channel = 'email'
             AND provider = 'gmail_smtp'
         )
    INTO v_bad_otp_rows, v_bad_otp_providers, v_ok_otp_email_rows
    FROM public.otp_challenges;

  IF v_bad_otp_rows > 0 THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: found % email row(s) in public.otp_challenges with non-gmail_smtp provider(s) [%]. Manual review required; automatic data modification or deletion is forbidden. Aborting.',
      v_bad_otp_rows, COALESCE(v_bad_otp_providers, '<null>');
  END IF;

  SELECT COUNT(*) FILTER (
           WHERE channel = 'email'
             AND provider IS DISTINCT FROM 'gmail_smtp'
         ),
         STRING_AGG(DISTINCT provider, ', ' ORDER BY provider) FILTER (
           WHERE channel = 'email'
             AND provider IS DISTINCT FROM 'gmail_smtp'
         ),
         COUNT(*) FILTER (
           WHERE NOT (
             (channel = 'email' AND provider = 'gmail_smtp' AND push_subscription_id IS NULL)
             OR (channel = 'web_push' AND provider = 'fcm')
           )
         ),
         COUNT(*) FILTER (
           WHERE channel = 'email'
             AND provider = 'gmail_smtp'
             AND push_subscription_id IS NULL
         ),
         COUNT(*) FILTER (
           WHERE channel = 'web_push'
             AND provider = 'fcm'
         )
    INTO v_bad_nd_email_provider_rows,
         v_bad_nd_email_providers,
         v_bad_nd_rule_rows,
         v_ok_nd_email_rows,
         v_ok_nd_push_rows
    FROM public.notification_deliveries;

  IF v_bad_nd_email_provider_rows > 0 THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: found % email row(s) in public.notification_deliveries with non-gmail_smtp provider(s) [%]. Manual review required; automatic data modification or deletion is forbidden. Aborting.',
      v_bad_nd_email_provider_rows, COALESCE(v_bad_nd_email_providers, '<null>');
  END IF;

  IF v_bad_nd_rule_rows > 0 THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003: found % row(s) in public.notification_deliveries violating target channel/provider/push_subscription_id constraint. Manual review required; automatic data modification or deletion is forbidden. Aborting.',
      v_bad_nd_rule_rows;
  END IF;

  RAISE NOTICE 'MIGRATION 003 DATA CHECK PASS: 0 non-compliant rows (otp_challenges_email_gmail_smtp=%, notification_deliveries_email_gmail_smtp=%, notification_deliveries_web_push_fcm=%).',
    v_ok_otp_email_rows, v_ok_nd_email_rows, v_ok_nd_push_rows;
END $$;

-- =============================================================================
-- STEP 1: Fail-Closed Canonical AST Update — otp_challenges.chk_otp_challenges_email_provider
-- =============================================================================
CREATE TEMP TABLE _ref003_chk_otp_challenges (
  channel  TEXT,
  provider TEXT,
  CONSTRAINT ref003_m002_email_provider
    CHECK (channel <> 'email' OR provider IN ('resend', 'simulated_dev')),
  CONSTRAINT ref003_m003_email_provider
    CHECK (channel <> 'email' OR provider = 'gmail_smtp')
) ON COMMIT DROP;

DO $$
DECLARE
  v_ref_m002_def TEXT;
  v_ref_m003_def TEXT;
  v_act          RECORD;
BEGIN
  SELECT pg_get_constraintdef(c.oid, true)
    INTO v_ref_m002_def
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref003_chk_otp_challenges'
     AND c.contype = 'c'
     AND c.conname = 'ref003_m002_email_provider';

  SELECT pg_get_constraintdef(c.oid, true)
    INTO v_ref_m003_def
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref003_chk_otp_challenges'
     AND c.contype = 'c'
     AND c.conname = 'ref003_m003_email_provider';

  IF v_ref_m002_def IS NULL OR v_ref_m003_def IS NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003 STEP 1: unable to build pg_temp canonical AST references for otp_challenges. Aborting.';
  END IF;

  SELECT c.convalidated,
         pg_get_constraintdef(c.oid, true) AS act_def
    INTO v_act
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE n.nspname = 'public'
     AND r.relname = 'otp_challenges'
     AND c.contype = 'c'
     AND c.conname = 'chk_otp_challenges_email_provider';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003 STEP 1: CHECK constraint public.otp_challenges.chk_otp_challenges_email_provider is missing (expected Migration 002 baseline). Aborting.';
  END IF;

  IF v_act.convalidated IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003 STEP 1: CHECK constraint public.otp_challenges.chk_otp_challenges_email_provider is NOT validated (convalidated=%). Aborting.',
      v_act.convalidated;
  END IF;

  IF v_act.act_def IS NOT DISTINCT FROM v_ref_m003_def THEN
    RAISE NOTICE 'MIGRATION 003 STEP 1: public.otp_challenges.chk_otp_challenges_email_provider already matches canonical Migration 003 definition (idempotent no-op).';
  ELSIF v_act.act_def IS NOT DISTINCT FROM v_ref_m002_def THEN
    ALTER TABLE public.otp_challenges
      DROP CONSTRAINT chk_otp_challenges_email_provider;

    ALTER TABLE public.otp_challenges
      ADD CONSTRAINT chk_otp_challenges_email_provider
      CHECK (channel <> 'email' OR provider = 'gmail_smtp');

    RAISE NOTICE 'MIGRATION 003 STEP 1: Replaced public.otp_challenges.chk_otp_challenges_email_provider to allow gmail_smtp exclusively for email channel.';
  ELSE
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003 STEP 1: existing CHECK constraint public.otp_challenges.chk_otp_challenges_email_provider does not match Migration 002 or Migration 003 canonical AST. Actual=[%] Expected002=[%] Expected003=[%]. Aborting.',
      v_act.act_def, v_ref_m002_def, v_ref_m003_def;
  END IF;
END $$;

-- =============================================================================
-- STEP 2: Fail-Closed Canonical AST Update — notification_deliveries.chk_notification_deliveries_channel_provider_sub
-- =============================================================================
CREATE TEMP TABLE _ref003_chk_notification_deliveries (
  channel              TEXT,
  provider             TEXT,
  push_subscription_id TEXT,
  CONSTRAINT ref003_m002_notif_provider
    CHECK (
      (channel = 'email' AND provider = 'resend' AND push_subscription_id IS NULL)
      OR (channel = 'web_push' AND provider = 'fcm')
    ),
  CONSTRAINT ref003_m003_notif_provider
    CHECK (
      (channel = 'email' AND provider = 'gmail_smtp' AND push_subscription_id IS NULL)
      OR (channel = 'web_push' AND provider = 'fcm')
    )
) ON COMMIT DROP;

DO $$
DECLARE
  v_ref_m002_def TEXT;
  v_ref_m003_def TEXT;
  v_act          RECORD;
BEGIN
  SELECT pg_get_constraintdef(c.oid, true)
    INTO v_ref_m002_def
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref003_chk_notification_deliveries'
     AND c.contype = 'c'
     AND c.conname = 'ref003_m002_notif_provider';

  SELECT pg_get_constraintdef(c.oid, true)
    INTO v_ref_m003_def
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref003_chk_notification_deliveries'
     AND c.contype = 'c'
     AND c.conname = 'ref003_m003_notif_provider';

  IF v_ref_m002_def IS NULL OR v_ref_m003_def IS NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003 STEP 2: unable to build pg_temp canonical AST references for notification_deliveries. Aborting.';
  END IF;

  SELECT c.convalidated,
         pg_get_constraintdef(c.oid, true) AS act_def
    INTO v_act
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE n.nspname = 'public'
     AND r.relname = 'notification_deliveries'
     AND c.contype = 'c'
     AND c.conname = 'chk_notification_deliveries_channel_provider_sub';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003 STEP 2: CHECK constraint public.notification_deliveries.chk_notification_deliveries_channel_provider_sub is missing (expected Migration 002 baseline). Aborting.';
  END IF;

  IF v_act.convalidated IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003 STEP 2: CHECK constraint public.notification_deliveries.chk_notification_deliveries_channel_provider_sub is NOT validated (convalidated=%). Aborting.',
      v_act.convalidated;
  END IF;

  IF v_act.act_def IS NOT DISTINCT FROM v_ref_m003_def THEN
    RAISE NOTICE 'MIGRATION 003 STEP 2: public.notification_deliveries.chk_notification_deliveries_channel_provider_sub already matches canonical Migration 003 definition (idempotent no-op).';
  ELSIF v_act.act_def IS NOT DISTINCT FROM v_ref_m002_def THEN
    ALTER TABLE public.notification_deliveries
      DROP CONSTRAINT chk_notification_deliveries_channel_provider_sub;

    ALTER TABLE public.notification_deliveries
      ADD CONSTRAINT chk_notification_deliveries_channel_provider_sub
      CHECK (
        (channel = 'email' AND provider = 'gmail_smtp' AND push_subscription_id IS NULL)
        OR (channel = 'web_push' AND provider = 'fcm')
      );

    RAISE NOTICE 'MIGRATION 003 STEP 2: Replaced public.notification_deliveries.chk_notification_deliveries_channel_provider_sub to allow gmail_smtp exclusively for email (push_subscription_id IS NULL) while preserving fcm for web_push.';
  ELSE
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 003 STEP 2: existing CHECK constraint public.notification_deliveries.chk_notification_deliveries_channel_provider_sub does not match Migration 002 or Migration 003 canonical AST. Actual=[%] Expected002=[%] Expected003=[%]. Aborting.',
      v_act.act_def, v_ref_m002_def, v_ref_m003_def;
  END IF;
END $$;

-- =============================================================================
-- STEP 3: Post-Change Self-Verification Assertions (Both Constraints)
-- =============================================================================
DO $$
DECLARE
  v_ref_otp_def   TEXT;
  v_ref_notif_def TEXT;
  v_post          RECORD;
BEGIN
  -- 3a. Verify otp_challenges.chk_otp_challenges_email_provider
  SELECT pg_get_constraintdef(c.oid, true)
    INTO v_ref_otp_def
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref003_chk_otp_challenges'
     AND c.contype = 'c'
     AND c.conname = 'ref003_m003_email_provider';

  SELECT c.convalidated,
         pg_get_constraintdef(c.oid, true) AS act_def
    INTO v_post
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE n.nspname = 'public'
     AND r.relname = 'otp_challenges'
     AND c.contype = 'c'
     AND c.conname = 'chk_otp_challenges_email_provider';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ASSERT 003a FAIL: CHECK public.otp_challenges.chk_otp_challenges_email_provider missing after update.';
  END IF;

  IF v_post.convalidated IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'ASSERT 003a FAIL: CHECK public.otp_challenges.chk_otp_challenges_email_provider is NOT validated.';
  END IF;

  IF v_post.act_def IS DISTINCT FROM v_ref_otp_def THEN
    RAISE EXCEPTION 'ASSERT 003a FAIL: CHECK public.otp_challenges.chk_otp_challenges_email_provider canonical AST mismatch. Actual=[%] Expected=[%]',
      v_post.act_def, v_ref_otp_def;
  END IF;

  -- 3b. Verify notification_deliveries.chk_notification_deliveries_channel_provider_sub
  SELECT pg_get_constraintdef(c.oid, true)
    INTO v_ref_notif_def
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relnamespace = pg_my_temp_schema()
     AND r.relname = '_ref003_chk_notification_deliveries'
     AND c.contype = 'c'
     AND c.conname = 'ref003_m003_notif_provider';

  SELECT c.convalidated,
         pg_get_constraintdef(c.oid, true) AS act_def
    INTO v_post
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE n.nspname = 'public'
     AND r.relname = 'notification_deliveries'
     AND c.contype = 'c'
     AND c.conname = 'chk_notification_deliveries_channel_provider_sub';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ASSERT 003b FAIL: CHECK public.notification_deliveries.chk_notification_deliveries_channel_provider_sub missing after update.';
  END IF;

  IF v_post.convalidated IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'ASSERT 003b FAIL: CHECK public.notification_deliveries.chk_notification_deliveries_channel_provider_sub is NOT validated.';
  END IF;

  IF v_post.act_def IS DISTINCT FROM v_ref_notif_def THEN
    RAISE EXCEPTION 'ASSERT 003b FAIL: CHECK public.notification_deliveries.chk_notification_deliveries_channel_provider_sub canonical AST mismatch. Actual=[%] Expected=[%]',
      v_post.act_def, v_ref_notif_def;
  END IF;

  RAISE NOTICE 'ASSERT 003a/003b PASS: 2/2 Gmail SMTP-only email provider CHECK constraints verified via same-engine canonical AST (convalidated=TRUE).';
END $$;

-- =============================================================================
-- STEP 4: Record Migration Version & Description and Verify 001 -> 002 -> 003 Chain
-- =============================================================================
INSERT INTO public.schema_migrations (version, description)
VALUES (
  '003_gmail_smtp_email_otp_provider',
  'CiGap Migration 003: Restrict email channel provider exclusively to gmail_smtp in otp_challenges.chk_otp_challenges_email_provider and notification_deliveries.chk_notification_deliveries_channel_provider_sub while preserving fcm for web_push'
)
ON CONFLICT (version) DO NOTHING;

DO $$
DECLARE
  v_chain RECORD;
BEGIN
  SELECT COALESCE(BOOL_OR(version = '001_cigap_schema'), FALSE)                    AS has_001,
         COALESCE(BOOL_OR(version = '002_email_otp_and_notifications'), FALSE)     AS has_002,
         COALESCE(BOOL_OR(version = '003_gmail_smtp_email_otp_provider'), FALSE)   AS has_003,
         MIN(applied_at) FILTER (WHERE version = '001_cigap_schema')                  AS applied_001,
         MIN(applied_at) FILTER (WHERE version = '002_email_otp_and_notifications')   AS applied_002,
         MIN(applied_at) FILTER (WHERE version = '003_gmail_smtp_email_otp_provider') AS applied_003,
         MIN(description) FILTER (WHERE version = '003_gmail_smtp_email_otp_provider') AS desc_003
    INTO v_chain
    FROM public.schema_migrations;

  IF NOT (v_chain.has_001 AND v_chain.has_002 AND v_chain.has_003) THEN
    RAISE EXCEPTION 'ASSERT 003c FAIL: incomplete schema_migrations chain (001=%, 002=%, 003=%).',
      v_chain.has_001, v_chain.has_002, v_chain.has_003;
  END IF;

  IF v_chain.desc_003 IS NULL OR btrim(v_chain.desc_003) = '' THEN
    RAISE EXCEPTION 'ASSERT 003c FAIL: schema_migrations description for 003_gmail_smtp_email_otp_provider is empty.';
  END IF;

  IF v_chain.applied_001 IS NULL
     OR v_chain.applied_002 IS NULL
     OR v_chain.applied_003 IS NULL
     OR v_chain.applied_002 < v_chain.applied_001
     OR v_chain.applied_003 < v_chain.applied_002 THEN
    RAISE EXCEPTION 'ASSERT 003c FAIL: invalid schema_migrations chronological order (001=%, 002=%, 003=%).',
      v_chain.applied_001, v_chain.applied_002, v_chain.applied_003;
  END IF;

  RAISE NOTICE 'ASSERT 003c PASS: schema_migrations chain 001 -> 002 -> 003 verified with valid applied_at order and non-empty description.';
END $$;

COMMIT;
