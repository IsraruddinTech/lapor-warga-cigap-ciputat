-- =============================================================================
-- CiGap (Ciputat Sigap) — Additive PostgreSQL Schema Migration 002
-- Email OTP (Resend), Scoped In-App Notifications, Web Push (FCM),
-- Delivery Tracking & Email Suppression List
-- =============================================================================
-- Safety & Architecture Guarantees:
--   1. Strictly additive: zero DROP TABLE / DROP COLUMN on 001 tables.
--   2. Legacy WhatsApp OTP preserved via temporary BEFORE INSERT OR UPDATE
--      compatibility trigger (Option 1) without modifying legacy WA data.
--   3. Citizen email at rest is ALWAYS AES-256-GCM (enc:v1:<24hex>:<32hex>:<hex>),
--      never plaintext; lookup & deduplication use HMAC-SHA256 64-hex hash.
--   4. Exact 001 CHECK constraint provenance verification (fail-closed):
--      never drops unknown or custom constraints.
--   5. Idempotent: safe to re-run on an already-migrated database.
--   6. Self-verifying assertions 9a-9e using same-engine pg_temp canonical AST.
-- =============================================================================

BEGIN;

-- =============================================================================
-- STEP 0: Pre-flight 001 Provenance Verification (Fail-Closed)
-- =============================================================================
DO $$
DECLARE
  v_001_exists BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
      FROM public.schema_migrations
     WHERE version = '001_cigap_schema'
  ) INTO v_001_exists;

  IF NOT v_001_exists THEN
    RAISE EXCEPTION 'FAIL-CLOSED MIGRATION 002: 001_cigap_schema not found in public.schema_migrations. Aborting.';
  END IF;
END $$;

-- =============================================================================
-- STEP 1: warga_pelapor — Additive Encrypted Email & Verified Hash Columns
-- =============================================================================
ALTER TABLE public.warga_pelapor
  ADD COLUMN IF NOT EXISTS encrypted_email       TEXT,
  ADD COLUMN IF NOT EXISTS normalized_email_hash TEXT,
  ADD COLUMN IF NOT EXISTS email_verified_at     TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.warga_pelapor'::regclass
       AND conname = 'chk_warga_pelapor_encrypted_email_format'
  ) THEN
    ALTER TABLE public.warga_pelapor
      ADD CONSTRAINT chk_warga_pelapor_encrypted_email_format
      CHECK (
        encrypted_email IS NULL
        OR encrypted_email ~ '^enc:v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.warga_pelapor'::regclass
       AND conname = 'chk_warga_pelapor_normalized_email_hash_format'
  ) THEN
    ALTER TABLE public.warga_pelapor
      ADD CONSTRAINT chk_warga_pelapor_normalized_email_hash_format
      CHECK (
        normalized_email_hash IS NULL
        OR normalized_email_hash ~ '^[0-9a-f]{64}$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.warga_pelapor'::regclass
       AND conname = 'chk_warga_pelapor_email_verification_consistency'
  ) THEN
    ALTER TABLE public.warga_pelapor
      ADD CONSTRAINT chk_warga_pelapor_email_verification_consistency
      CHECK (
        (normalized_email_hash IS NULL AND email_verified_at IS NULL)
        OR (normalized_email_hash IS NOT NULL AND email_verified_at IS NOT NULL AND encrypted_email IS NOT NULL)
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_warga_pelapor_normalized_email_hash
  ON public.warga_pelapor (normalized_email_hash)
  WHERE normalized_email_hash IS NOT NULL;

-- =============================================================================
-- STEP 2: laporan — Encrypted Email, Consent, Unsubscribe & Exact 001 CHECK Swap
-- =============================================================================
ALTER TABLE public.laporan
  ADD COLUMN IF NOT EXISTS email_privat             TEXT,
  ADD COLUMN IF NOT EXISTS email_updates_consent    BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS email_updates_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS push_updates_consent     BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS push_updates_consent_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS email_unsubscribed_at    TIMESTAMPTZ;

CREATE TEMP TABLE _ref002_swap_laporan (
  reporter_contact_verification_status TEXT
    CONSTRAINT ref001_laporan_rcvs CHECK (
      reporter_contact_verification_status IN ('none', 'unverified', 'whatsapp_otp_verified')
    ),
  reporter_contact_verification_status_new TEXT
    CONSTRAINT ref002_laporan_rcvs CHECK (
      reporter_contact_verification_status_new IN ('none', 'unverified', 'whatsapp_otp_verified', 'email_otp_verified')
    )
) ON COMMIT DROP;

DO $$
DECLARE
  v_attnum      SMALLINT;
  v_legacy_name CONSTANT TEXT := 'laporan_reporter_contact_verification_status_check';
  v_new_name    CONSTANT TEXT := 'chk_laporan_reporter_contact_verification_status';
  v_ref_legacy  TEXT;
  v_ref_new     TEXT;
  v_unknown     TEXT;
  v_leg_rec     RECORD;
  v_new_rec     RECORD;
  v_has_legacy  BOOLEAN := FALSE;
  v_has_new     BOOLEAN := FALSE;
BEGIN
  SELECT attnum INTO v_attnum
    FROM pg_attribute
   WHERE attrelid = 'public.laporan'::regclass
     AND attname = 'reporter_contact_verification_status'
     AND NOT attisdropped;

  SELECT pg_get_constraintdef(c.oid, true) INTO v_ref_legacy
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relname = '_ref002_swap_laporan'
     AND r.relnamespace = pg_my_temp_schema()
     AND c.conname = 'ref001_laporan_rcvs';

  SELECT replace(pg_get_constraintdef(c.oid, true), 'reporter_contact_verification_status_new', 'reporter_contact_verification_status')
    INTO v_ref_new
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relname = '_ref002_swap_laporan'
     AND r.relnamespace = pg_my_temp_schema()
     AND c.conname = 'ref002_laporan_rcvs';

  SELECT c.conname INTO v_unknown
    FROM pg_constraint c
   WHERE c.conrelid = 'public.laporan'::regclass
     AND c.contype = 'c'
     AND array_length(c.conkey, 1) = 1
     AND c.conkey[1] = v_attnum
     AND c.conname NOT IN (v_legacy_name, v_new_name)
   LIMIT 1;

  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 2: unknown single-column CHECK "%" on laporan.reporter_contact_verification_status', v_unknown;
  END IF;

  SELECT c.conname, c.convalidated, pg_get_constraintdef(c.oid, true) AS condef
    INTO v_leg_rec
    FROM pg_constraint c
   WHERE c.conrelid = 'public.laporan'::regclass
     AND c.contype = 'c'
     AND c.conname = v_legacy_name;
  v_has_legacy := FOUND;

  SELECT c.conname, c.convalidated, pg_get_constraintdef(c.oid, true) AS condef
    INTO v_new_rec
    FROM pg_constraint c
   WHERE c.conrelid = 'public.laporan'::regclass
     AND c.contype = 'c'
     AND c.conname = v_new_name;
  v_has_new := FOUND;

  IF v_has_legacy AND v_has_new THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 2: ambiguous coexistence of % and % on public.laporan', v_legacy_name, v_new_name;
  ELSIF NOT v_has_legacy AND NOT v_has_new THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 2: missing 001 provenance (%) and 002 (%) CHECK on public.laporan', v_legacy_name, v_new_name;
  ELSIF v_has_legacy THEN
    IF v_leg_rec.convalidated IS DISTINCT FROM TRUE OR v_leg_rec.condef IS DISTINCT FROM v_ref_legacy THEN
      RAISE EXCEPTION 'FAIL-CLOSED STEP 2: legacy CHECK % definition/validation mismatch. Actual=[%] Expected=[%]',
        v_legacy_name, v_leg_rec.condef, v_ref_legacy;
    END IF;
    EXECUTE format('ALTER TABLE public.laporan DROP CONSTRAINT %I', v_legacy_name);
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_reporter_contact_verification_status
      CHECK (
        reporter_contact_verification_status IN ('none', 'unverified', 'whatsapp_otp_verified', 'email_otp_verified')
      );
  ELSE
    IF v_new_rec.convalidated IS DISTINCT FROM TRUE OR v_new_rec.condef IS DISTINCT FROM v_ref_new THEN
      RAISE EXCEPTION 'FAIL-CLOSED STEP 2: existing 002 CHECK % definition/validation mismatch. Actual=[%] Expected=[%]',
        v_new_name, v_new_rec.condef, v_ref_new;
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.laporan'::regclass
       AND conname = 'chk_laporan_email_privat_format'
  ) THEN
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_email_privat_format
      CHECK (
        email_privat IS NULL
        OR email_privat ~ '^enc:v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.laporan'::regclass
       AND conname = 'chk_laporan_email_updates_consent_requires_email'
  ) THEN
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_email_updates_consent_requires_email
      CHECK (NOT email_updates_consent OR email_privat IS NOT NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.laporan'::regclass
       AND conname = 'chk_laporan_email_updates_consent_timestamp'
  ) THEN
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_email_updates_consent_timestamp
      CHECK (NOT email_updates_consent OR email_updates_consent_at IS NOT NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.laporan'::regclass
       AND conname = 'chk_laporan_email_unsubscribed_state'
  ) THEN
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_email_unsubscribed_state
      CHECK (
        email_unsubscribed_at IS NULL
        OR (
          email_updates_consent = FALSE
          AND email_updates_consent_at IS NOT NULL
          AND email_unsubscribed_at >= email_updates_consent_at
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.laporan'::regclass
       AND conname = 'chk_laporan_push_updates_consent_timestamp'
  ) THEN
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_push_updates_consent_timestamp
      CHECK (NOT push_updates_consent OR push_updates_consent_at IS NOT NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.laporan'::regclass
       AND conname = 'chk_laporan_email_otp_verified_requires_email'
  ) THEN
    ALTER TABLE public.laporan
      ADD CONSTRAINT chk_laporan_email_otp_verified_requires_email
      CHECK (
        reporter_contact_verification_status <> 'email_otp_verified'
        OR (email_privat IS NOT NULL AND contact_verified_at IS NOT NULL)
      );
  END IF;
END $$;

-- =============================================================================
-- STEP 3: otp_challenges — Multi-Channel Support, Backfill, Compat Trigger & CHECKs
-- Ordering is critical:
--   3a. Add columns (recipient_hash initially nullable) & allow phone_hash NULL
--   3b. Backfill recipient_hash from phone_hash for legacy WhatsApp rows (BEFORE trigger)
--   3c. Enforce recipient_hash NOT NULL
--   3d. Install Option 1 temporary compatibility + immutability trigger
--   3e. Exact 001 delivery_status CHECK swap + add 002 CHECKs
-- =============================================================================

-- 3a. Additive columns & nullable phone_hash
ALTER TABLE public.otp_challenges
  ADD COLUMN IF NOT EXISTS channel          TEXT NOT NULL DEFAULT 'whatsapp',
  ADD COLUMN IF NOT EXISTS recipient_hash   TEXT,
  ADD COLUMN IF NOT EXISTS recipient_masked TEXT;

ALTER TABLE public.otp_challenges
  ALTER COLUMN phone_hash DROP NOT NULL;

-- 3b. Fail-closed anomaly check & backfill BEFORE immutability trigger
DO $$
DECLARE
  v_bad_cnt INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_bad_cnt
    FROM public.otp_challenges
   WHERE channel = 'whatsapp'
     AND recipient_hash IS NULL
     AND (phone_hash IS NULL OR btrim(phone_hash) = '');

  IF v_bad_cnt > 0 THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 3b: found % legacy whatsapp otp_challenges rows with NULL/blank phone_hash', v_bad_cnt;
  END IF;

  UPDATE public.otp_challenges
     SET recipient_hash = phone_hash
   WHERE channel = 'whatsapp'
     AND recipient_hash IS NULL
     AND phone_hash IS NOT NULL;
END $$;

-- 3c. Enforce recipient_hash NOT NULL
ALTER TABLE public.otp_challenges
  ALTER COLUMN recipient_hash SET NOT NULL;

-- 3d. Option 1 temporary compatibility + identity immutability trigger
CREATE OR REPLACE FUNCTION public.fn_otp_challenges_sync_whatsapp_recipient_hash()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Fill recipient_hash from phone_hash ONLY for legacy WhatsApp writes that omit recipient_hash.
    -- Never coerce NULL channel, never mask empty string '', never copy phone_hash for email.
    IF NEW.channel = 'whatsapp'
       AND NEW.recipient_hash IS NULL
       AND NEW.phone_hash IS NOT NULL THEN
      NEW.recipient_hash := NEW.phone_hash;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.channel IS DISTINCT FROM OLD.channel
       OR NEW.phone_hash IS DISTINCT FROM OLD.phone_hash
       OR NEW.recipient_hash IS DISTINCT FROM OLD.recipient_hash THEN
      RAISE EXCEPTION 'otp_challenges identity columns (channel, phone_hash, recipient_hash) are immutable after insert'
        USING ERRCODE = '23514',
              CONSTRAINT = 'chk_otp_challenges_immutable_identity';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_otp_challenges_sync_whatsapp_recipient_hash ON public.otp_challenges;

CREATE TRIGGER trg_otp_challenges_sync_whatsapp_recipient_hash
  BEFORE INSERT OR UPDATE ON public.otp_challenges
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_otp_challenges_sync_whatsapp_recipient_hash();

-- 3e. Exact 001 delivery_status CHECK swap + add 002 CHECKs
CREATE TEMP TABLE _ref002_swap_otp (
  delivery_status TEXT
    CONSTRAINT ref001_otp_delivery CHECK (
      delivery_status IN ('sent', 'delivered', 'read', 'failed', 'simulated_dev')
    ),
  delivery_status_new TEXT
    CONSTRAINT ref002_otp_delivery CHECK (
      delivery_status_new IN ('sent', 'delivered', 'read', 'failed', 'simulated_dev', 'bounced', 'complained', 'suppressed')
    )
) ON COMMIT DROP;

DO $$
DECLARE
  v_attnum      SMALLINT;
  v_legacy_name CONSTANT TEXT := 'otp_challenges_delivery_status_check';
  v_new_name    CONSTANT TEXT := 'chk_otp_challenges_delivery_status';
  v_ref_legacy  TEXT;
  v_ref_new     TEXT;
  v_unknown     TEXT;
  v_leg_rec     RECORD;
  v_new_rec     RECORD;
  v_has_legacy  BOOLEAN := FALSE;
  v_has_new     BOOLEAN := FALSE;
BEGIN
  SELECT attnum INTO v_attnum
    FROM pg_attribute
   WHERE attrelid = 'public.otp_challenges'::regclass
     AND attname = 'delivery_status'
     AND NOT attisdropped;

  SELECT pg_get_constraintdef(c.oid, true) INTO v_ref_legacy
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relname = '_ref002_swap_otp'
     AND r.relnamespace = pg_my_temp_schema()
     AND c.conname = 'ref001_otp_delivery';

  SELECT replace(pg_get_constraintdef(c.oid, true), 'delivery_status_new', 'delivery_status')
    INTO v_ref_new
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relname = '_ref002_swap_otp'
     AND r.relnamespace = pg_my_temp_schema()
     AND c.conname = 'ref002_otp_delivery';

  SELECT c.conname INTO v_unknown
    FROM pg_constraint c
   WHERE c.conrelid = 'public.otp_challenges'::regclass
     AND c.contype = 'c'
     AND array_length(c.conkey, 1) = 1
     AND c.conkey[1] = v_attnum
     AND c.conname NOT IN (v_legacy_name, v_new_name)
   LIMIT 1;

  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 3e: unknown single-column CHECK "%" on otp_challenges.delivery_status', v_unknown;
  END IF;

  SELECT c.conname, c.convalidated, pg_get_constraintdef(c.oid, true) AS condef
    INTO v_leg_rec
    FROM pg_constraint c
   WHERE c.conrelid = 'public.otp_challenges'::regclass
     AND c.contype = 'c'
     AND c.conname = v_legacy_name;
  v_has_legacy := FOUND;

  SELECT c.conname, c.convalidated, pg_get_constraintdef(c.oid, true) AS condef
    INTO v_new_rec
    FROM pg_constraint c
   WHERE c.conrelid = 'public.otp_challenges'::regclass
     AND c.contype = 'c'
     AND c.conname = v_new_name;
  v_has_new := FOUND;

  IF v_has_legacy AND v_has_new THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 3e: ambiguous coexistence of % and % on public.otp_challenges', v_legacy_name, v_new_name;
  ELSIF NOT v_has_legacy AND NOT v_has_new THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 3e: missing 001 provenance (%) and 002 (%) CHECK on public.otp_challenges', v_legacy_name, v_new_name;
  ELSIF v_has_legacy THEN
    IF v_leg_rec.convalidated IS DISTINCT FROM TRUE OR v_leg_rec.condef IS DISTINCT FROM v_ref_legacy THEN
      RAISE EXCEPTION 'FAIL-CLOSED STEP 3e: legacy CHECK % definition/validation mismatch. Actual=[%] Expected=[%]',
        v_legacy_name, v_leg_rec.condef, v_ref_legacy;
    END IF;
    EXECUTE format('ALTER TABLE public.otp_challenges DROP CONSTRAINT %I', v_legacy_name);
    ALTER TABLE public.otp_challenges
      ADD CONSTRAINT chk_otp_challenges_delivery_status
      CHECK (
        delivery_status IN ('sent', 'delivered', 'read', 'failed', 'simulated_dev', 'bounced', 'complained', 'suppressed')
      );
  ELSE
    IF v_new_rec.convalidated IS DISTINCT FROM TRUE OR v_new_rec.condef IS DISTINCT FROM v_ref_new THEN
      RAISE EXCEPTION 'FAIL-CLOSED STEP 3e: existing 002 CHECK % definition/validation mismatch. Actual=[%] Expected=[%]',
        v_new_name, v_new_rec.condef, v_ref_new;
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.otp_challenges'::regclass
       AND conname = 'chk_otp_challenges_channel'
  ) THEN
    ALTER TABLE public.otp_challenges
      ADD CONSTRAINT chk_otp_challenges_channel
      CHECK (channel IN ('whatsapp', 'email'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.otp_challenges'::regclass
       AND conname = 'chk_otp_challenges_channel_recipient'
  ) THEN
    ALTER TABLE public.otp_challenges
      ADD CONSTRAINT chk_otp_challenges_channel_recipient
      CHECK (
        (channel = 'whatsapp' AND phone_hash IS NOT NULL AND btrim(phone_hash) <> '' AND recipient_hash = phone_hash)
        OR (channel = 'email' AND phone_hash IS NULL AND recipient_hash ~ '^[0-9a-f]{64}$')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.otp_challenges'::regclass
       AND conname = 'chk_otp_challenges_recipient_masked_nonempty'
  ) THEN
    ALTER TABLE public.otp_challenges
      ADD CONSTRAINT chk_otp_challenges_recipient_masked_nonempty
      CHECK (recipient_masked IS NULL OR btrim(recipient_masked) <> '');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.otp_challenges'::regclass
       AND conname = 'chk_otp_challenges_email_otp_hash_format'
  ) THEN
    ALTER TABLE public.otp_challenges
      ADD CONSTRAINT chk_otp_challenges_email_otp_hash_format
      CHECK (channel <> 'email' OR otp_hash ~ '^[0-9a-f]{64}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.otp_challenges'::regclass
       AND conname = 'chk_otp_challenges_email_grant_token_hash_format'
  ) THEN
    ALTER TABLE public.otp_challenges
      ADD CONSTRAINT chk_otp_challenges_email_grant_token_hash_format
      CHECK (channel <> 'email' OR grant_token_hash IS NULL OR grant_token_hash ~ '^[0-9a-f]{64}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.otp_challenges'::regclass
       AND conname = 'chk_otp_challenges_email_provider'
  ) THEN
    ALTER TABLE public.otp_challenges
      ADD CONSTRAINT chk_otp_challenges_email_provider
      CHECK (channel <> 'email' OR provider IN ('resend', 'simulated_dev'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_otp_challenges_channel_recipient_sent
  ON public.otp_challenges (channel, recipient_hash, sent_at DESC);

-- =============================================================================
-- STEP 4: notifications — Audience Scoping, Independent Read State & RESTRICT FK
-- =============================================================================
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS audience           TEXT NOT NULL DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS target_staff_id    TEXT,
  ADD COLUMN IF NOT EXISTS is_read_by_citizen BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS citizen_read_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_read_by_staff   BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS staff_read_at      TIMESTAMPTZ;

-- Backfill legacy read state for staff without fabricating synthetic staff_read_at
UPDATE public.notifications
   SET is_read_by_staff = TRUE
 WHERE is_read = TRUE
   AND is_read_by_staff = FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.notifications'::regclass
       AND conname = 'fk_notifications_target_staff_id'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT fk_notifications_target_staff_id
      FOREIGN KEY (target_staff_id)
      REFERENCES public.staff_users(id)
      ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.notifications'::regclass
       AND conname = 'chk_notifications_audience_target'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT chk_notifications_audience_target
      CHECK (
        (audience IN ('public', 'citizen', 'staff_broadcast') AND target_staff_id IS NULL)
        OR (audience = 'staff_direct' AND target_staff_id IS NOT NULL)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.notifications'::regclass
       AND conname = 'chk_notifications_read_timestamps'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT chk_notifications_read_timestamps
      CHECK (
        (is_read_by_citizen = TRUE OR citizen_read_at IS NULL)
        AND (is_read_by_staff = TRUE OR staff_read_at IS NULL)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_notifications_audience_staff_created
  ON public.notifications (audience, target_staff_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_tiket_audience_created
  ON public.notifications (id_tiket, audience, created_at DESC);

-- =============================================================================
-- STEP 5: audit_logs — Exact 001 target_type CHECK Swap
-- =============================================================================
CREATE TEMP TABLE _ref002_swap_audit (
  target_type TEXT
    CONSTRAINT ref001_audit_target CHECK (
      target_type IN ('report', 'reporter', 'staff', 'system', 'session', 'otp')
    ),
  target_type_new TEXT
    CONSTRAINT ref002_audit_target CHECK (
      target_type_new IN ('report', 'reporter', 'staff', 'system', 'session', 'otp', 'notification', 'push_subscription', 'email_delivery', 'email_suppression')
    )
) ON COMMIT DROP;

DO $$
DECLARE
  v_attnum      SMALLINT;
  v_legacy_name CONSTANT TEXT := 'audit_logs_target_type_check';
  v_new_name    CONSTANT TEXT := 'chk_audit_logs_target_type';
  v_ref_legacy  TEXT;
  v_ref_new     TEXT;
  v_unknown     TEXT;
  v_leg_rec     RECORD;
  v_new_rec     RECORD;
  v_has_legacy  BOOLEAN := FALSE;
  v_has_new     BOOLEAN := FALSE;
BEGIN
  SELECT attnum INTO v_attnum
    FROM pg_attribute
   WHERE attrelid = 'public.audit_logs'::regclass
     AND attname = 'target_type'
     AND NOT attisdropped;

  SELECT pg_get_constraintdef(c.oid, true) INTO v_ref_legacy
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relname = '_ref002_swap_audit'
     AND r.relnamespace = pg_my_temp_schema()
     AND c.conname = 'ref001_audit_target';

  SELECT replace(pg_get_constraintdef(c.oid, true), 'target_type_new', 'target_type')
    INTO v_ref_new
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
   WHERE r.relname = '_ref002_swap_audit'
     AND r.relnamespace = pg_my_temp_schema()
     AND c.conname = 'ref002_audit_target';

  SELECT c.conname INTO v_unknown
    FROM pg_constraint c
   WHERE c.conrelid = 'public.audit_logs'::regclass
     AND c.contype = 'c'
     AND array_length(c.conkey, 1) = 1
     AND c.conkey[1] = v_attnum
     AND c.conname NOT IN (v_legacy_name, v_new_name)
   LIMIT 1;

  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 5: unknown single-column CHECK "%" on audit_logs.target_type', v_unknown;
  END IF;

  SELECT c.conname, c.convalidated, pg_get_constraintdef(c.oid, true) AS condef
    INTO v_leg_rec
    FROM pg_constraint c
   WHERE c.conrelid = 'public.audit_logs'::regclass
     AND c.contype = 'c'
     AND c.conname = v_legacy_name;
  v_has_legacy := FOUND;

  SELECT c.conname, c.convalidated, pg_get_constraintdef(c.oid, true) AS condef
    INTO v_new_rec
    FROM pg_constraint c
   WHERE c.conrelid = 'public.audit_logs'::regclass
     AND c.contype = 'c'
     AND c.conname = v_new_name;
  v_has_new := FOUND;

  IF v_has_legacy AND v_has_new THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 5: ambiguous coexistence of % and % on public.audit_logs', v_legacy_name, v_new_name;
  ELSIF NOT v_has_legacy AND NOT v_has_new THEN
    RAISE EXCEPTION 'FAIL-CLOSED STEP 5: missing 001 provenance (%) and 002 (%) CHECK on public.audit_logs', v_legacy_name, v_new_name;
  ELSIF v_has_legacy THEN
    IF v_leg_rec.convalidated IS DISTINCT FROM TRUE OR v_leg_rec.condef IS DISTINCT FROM v_ref_legacy THEN
      RAISE EXCEPTION 'FAIL-CLOSED STEP 5: legacy CHECK % definition/validation mismatch. Actual=[%] Expected=[%]',
        v_legacy_name, v_leg_rec.condef, v_ref_legacy;
    END IF;
    EXECUTE format('ALTER TABLE public.audit_logs DROP CONSTRAINT %I', v_legacy_name);
    ALTER TABLE public.audit_logs
      ADD CONSTRAINT chk_audit_logs_target_type
      CHECK (
        target_type IN ('report', 'reporter', 'staff', 'system', 'session', 'otp', 'notification', 'push_subscription', 'email_delivery', 'email_suppression')
      );
  ELSE
    IF v_new_rec.convalidated IS DISTINCT FROM TRUE OR v_new_rec.condef IS DISTINCT FROM v_ref_new THEN
      RAISE EXCEPTION 'FAIL-CLOSED STEP 5: existing 002 CHECK % definition/validation mismatch. Actual=[%] Expected=[%]',
        v_new_name, v_new_rec.condef, v_ref_new;
    END IF;
  END IF;
END $$;

-- =============================================================================
-- STEP 6: New Table — push_subscriptions (16 columns, 5 CHECKs, 2 FKs, 2 Partial Unique Indexes)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id             TEXT PRIMARY KEY,
  audience       TEXT NOT NULL,
  id_tiket       TEXT,
  staff_id       TEXT,
  fcm_token      TEXT NOT NULL,
  fcm_token_hash TEXT NOT NULL,
  device_label   TEXT,
  user_agent     TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  failure_count  INTEGER NOT NULL DEFAULT 0,
  last_sent_at   TIMESTAMPTZ,
  last_error_code TEXT,
  last_error_at  TIMESTAMPTZ,
  revoked_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_push_subscriptions_id_tiket
    FOREIGN KEY (id_tiket) REFERENCES public.laporan(id_tiket) ON DELETE CASCADE,
  CONSTRAINT fk_push_subscriptions_staff_id
    FOREIGN KEY (staff_id) REFERENCES public.staff_users(id) ON DELETE CASCADE,
  CONSTRAINT chk_push_subscriptions_audience_scope
    CHECK (
      (audience = 'citizen' AND id_tiket IS NOT NULL AND staff_id IS NULL)
      OR (audience = 'staff' AND staff_id IS NOT NULL AND id_tiket IS NULL)
    ),
  CONSTRAINT chk_push_subscriptions_fcm_token_nonempty
    CHECK (btrim(fcm_token) <> ''),
  CONSTRAINT chk_push_subscriptions_fcm_token_hash_format
    CHECK (fcm_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_push_subscriptions_failure_count_nonneg
    CHECK (failure_count >= 0),
  CONSTRAINT chk_push_subscriptions_revoked_state
    CHECK (revoked_at IS NULL OR is_active = FALSE)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_push_subscriptions_citizen_ticket_token
  ON public.push_subscriptions (id_tiket, fcm_token_hash)
  WHERE audience = 'citizen' AND id_tiket IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_push_subscriptions_staff_token
  ON public.push_subscriptions (staff_id, fcm_token_hash)
  WHERE audience = 'staff' AND staff_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_tiket_active
  ON public.push_subscriptions (id_tiket, is_active)
  WHERE audience = 'citizen';

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_staff_active
  ON public.push_subscriptions (staff_id, is_active)
  WHERE audience = 'staff';

-- =============================================================================
-- STEP 7: New Table — notification_deliveries (17 columns, 5 CHECKs, 3 FKs, 1 UNIQUE)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id                   TEXT PRIMARY KEY,
  idempotency_key      TEXT NOT NULL,
  notification_id      TEXT,
  id_tiket             TEXT NOT NULL,
  push_subscription_id TEXT,
  channel              TEXT NOT NULL,
  event_type           TEXT NOT NULL,
  recipient_hash       TEXT NOT NULL,
  provider             TEXT NOT NULL,
  provider_message_id  TEXT,
  status               TEXT NOT NULL DEFAULT 'queued',
  attempts             INTEGER NOT NULL DEFAULT 0,
  error_code           TEXT,
  error_message        TEXT,
  sent_at              TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_notification_deliveries_idempotency_key
    UNIQUE (idempotency_key),
  CONSTRAINT fk_notification_deliveries_notification_id
    FOREIGN KEY (notification_id) REFERENCES public.notifications(id) ON DELETE SET NULL,
  CONSTRAINT fk_notification_deliveries_id_tiket
    FOREIGN KEY (id_tiket) REFERENCES public.laporan(id_tiket) ON DELETE CASCADE,
  CONSTRAINT fk_notification_deliveries_push_subscription_id
    FOREIGN KEY (push_subscription_id) REFERENCES public.push_subscriptions(id) ON DELETE SET NULL,
  CONSTRAINT chk_notification_deliveries_idempotency_key
    CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT chk_notification_deliveries_channel_provider_sub
    CHECK (
      (channel = 'email' AND provider = 'resend' AND push_subscription_id IS NULL)
      OR (channel = 'web_push' AND provider = 'fcm')
    ),
  CONSTRAINT chk_notification_deliveries_recipient_hash_format
    CHECK (recipient_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_notification_deliveries_status
    CHECK (status IN ('queued', 'sent', 'delivered', 'failed', 'bounced', 'complained', 'suppressed', 'skipped')),
  CONSTRAINT chk_notification_deliveries_attempts_nonneg
    CHECK (attempts >= 0)
);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_tiket_created
  ON public.notification_deliveries (id_tiket, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_channel_status_created
  ON public.notification_deliveries (channel, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_provider_msg
  ON public.notification_deliveries (provider, provider_message_id)
  WHERE provider_message_id IS NOT NULL;

-- =============================================================================
-- STEP 8: New Table — email_suppression_list (5 columns, 2 CHECKs)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.email_suppression_list (
  normalized_email_hash TEXT PRIMARY KEY,
  reason                TEXT NOT NULL,
  source_event_id       TEXT,
  suppressed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_email_suppression_list_hash_format
    CHECK (normalized_email_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_email_suppression_list_reason
    CHECK (reason IN ('hard_bounce', 'complaint', 'unsubscribed', 'manual_block'))
);

-- =============================================================================
-- STEP 9: Self-Verifying Assertions (9a - 9e) via Same-Engine pg_temp Canonical AST
-- =============================================================================

-- 9a Reference table for canonical default expressions
CREATE TEMP TABLE _ref002_defaults (
  d_false    BOOLEAN     DEFAULT FALSE,
  d_true     BOOLEAN     DEFAULT TRUE,
  d_zero     INTEGER     DEFAULT 0,
  d_now      TIMESTAMPTZ DEFAULT NOW(),
  d_whatsapp TEXT        DEFAULT 'whatsapp',
  d_public   TEXT        DEFAULT 'public',
  d_queued   TEXT        DEFAULT 'queued'
) ON COMMIT DROP;

-- 9a Assertion: Verify all 57 Migration 002 target columns (type, attnotnull, canonical default)
DO $$
DECLARE
  v_spec       RECORD;
  v_act        RECORD;
  v_exp_def    TEXT;
  v_checked    INTEGER := 0;
  v_def_cnt    INTEGER := 0;
BEGIN
  FOR v_spec IN
    SELECT * FROM (VALUES
      -- warga_pelapor (3)
      ('warga_pelapor',           'encrypted_email',       'text',                     FALSE, NULL),
      ('warga_pelapor',           'normalized_email_hash', 'text',                     FALSE, NULL),
      ('warga_pelapor',           'email_verified_at',     'timestamp with time zone', FALSE, NULL),
      -- laporan (6)
      ('laporan',                 'email_privat',             'text',                     FALSE, NULL),
      ('laporan',                 'email_updates_consent',    'boolean',                  TRUE,  'd_false'),
      ('laporan',                 'email_updates_consent_at', 'timestamp with time zone', FALSE, NULL),
      ('laporan',                 'push_updates_consent',     'boolean',                  TRUE,  'd_false'),
      ('laporan',                 'push_updates_consent_at',  'timestamp with time zone', FALSE, NULL),
      ('laporan',                 'email_unsubscribed_at',    'timestamp with time zone', FALSE, NULL),
      -- otp_challenges (4)
      ('otp_challenges',          'channel',          'text', TRUE,  'd_whatsapp'),
      ('otp_challenges',          'recipient_hash',   'text', TRUE,  NULL),
      ('otp_challenges',          'recipient_masked', 'text', FALSE, NULL),
      ('otp_challenges',          'phone_hash',       'text', FALSE, NULL),
      -- notifications (6)
      ('notifications',           'audience',           'text',                     TRUE,  'd_public'),
      ('notifications',           'target_staff_id',    'text',                     FALSE, NULL),
      ('notifications',           'is_read_by_citizen', 'boolean',                  TRUE,  'd_false'),
      ('notifications',           'citizen_read_at',    'timestamp with time zone', FALSE, NULL),
      ('notifications',           'is_read_by_staff',   'boolean',                  TRUE,  'd_false'),
      ('notifications',           'staff_read_at',      'timestamp with time zone', FALSE, NULL),
      -- push_subscriptions (16)
      ('push_subscriptions',      'id',              'text',                     TRUE,  NULL),
      ('push_subscriptions',      'audience',        'text',                     TRUE,  NULL),
      ('push_subscriptions',      'id_tiket',        'text',                     FALSE, NULL),
      ('push_subscriptions',      'staff_id',        'text',                     FALSE, NULL),
      ('push_subscriptions',      'fcm_token',       'text',                     TRUE,  NULL),
      ('push_subscriptions',      'fcm_token_hash',  'text',                     TRUE,  NULL),
      ('push_subscriptions',      'device_label',    'text',                     FALSE, NULL),
      ('push_subscriptions',      'user_agent',      'text',                     FALSE, NULL),
      ('push_subscriptions',      'is_active',       'boolean',                  TRUE,  'd_true'),
      ('push_subscriptions',      'failure_count',   'integer',                  TRUE,  'd_zero'),
      ('push_subscriptions',      'last_sent_at',    'timestamp with time zone', FALSE, NULL),
      ('push_subscriptions',      'last_error_code', 'text',                     FALSE, NULL),
      ('push_subscriptions',      'last_error_at',   'timestamp with time zone', FALSE, NULL),
      ('push_subscriptions',      'revoked_at',      'timestamp with time zone', FALSE, NULL),
      ('push_subscriptions',      'created_at',      'timestamp with time zone', TRUE,  'd_now'),
      ('push_subscriptions',      'updated_at',      'timestamp with time zone', TRUE,  'd_now'),
      -- notification_deliveries (17)
      ('notification_deliveries', 'id',                   'text',                     TRUE,  NULL),
      ('notification_deliveries', 'idempotency_key',      'text',                     TRUE,  NULL),
      ('notification_deliveries', 'notification_id',      'text',                     FALSE, NULL),
      ('notification_deliveries', 'id_tiket',             'text',                     TRUE,  NULL),
      ('notification_deliveries', 'push_subscription_id', 'text',                     FALSE, NULL),
      ('notification_deliveries', 'channel',              'text',                     TRUE,  NULL),
      ('notification_deliveries', 'event_type',           'text',                     TRUE,  NULL),
      ('notification_deliveries', 'recipient_hash',       'text',                     TRUE,  NULL),
      ('notification_deliveries', 'provider',             'text',                     TRUE,  NULL),
      ('notification_deliveries', 'provider_message_id',  'text',                     FALSE, NULL),
      ('notification_deliveries', 'status',               'text',                     TRUE,  'd_queued'),
      ('notification_deliveries', 'attempts',             'integer',                  TRUE,  'd_zero'),
      ('notification_deliveries', 'error_code',           'text',                     FALSE, NULL),
      ('notification_deliveries', 'error_message',        'text',                     FALSE, NULL),
      ('notification_deliveries', 'sent_at',              'timestamp with time zone', FALSE, NULL),
      ('notification_deliveries', 'created_at',           'timestamp with time zone', TRUE,  'd_now'),
      ('notification_deliveries', 'updated_at',           'timestamp with time zone', TRUE,  'd_now'),
      -- email_suppression_list (5)
      ('email_suppression_list',  'normalized_email_hash', 'text',                     TRUE,  NULL),
      ('email_suppression_list',  'reason',                'text',                     TRUE,  NULL),
      ('email_suppression_list',  'source_event_id',       'text',                     FALSE, NULL),
      ('email_suppression_list',  'suppressed_at',         'timestamp with time zone', TRUE,  'd_now'),
      ('email_suppression_list',  'updated_at',            'timestamp with time zone', TRUE,  'd_now')
    ) AS t(tbl_name, col_name, exp_type, exp_notnull, def_key)
  LOOP
    v_checked := v_checked + 1;

    IF v_spec.def_key IS NOT NULL THEN
      v_def_cnt := v_def_cnt + 1;
      SELECT pg_get_expr(ad.adbin, ad.adrelid)
        INTO v_exp_def
        FROM pg_attribute a
        JOIN pg_class r ON r.oid = a.attrelid
        JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
       WHERE r.relname = '_ref002_defaults'
         AND r.relnamespace = pg_my_temp_schema()
         AND a.attname = v_spec.def_key;
      IF v_exp_def IS NULL THEN
        RAISE EXCEPTION 'ASSERT 9a FAIL: missing default reference key %', v_spec.def_key;
      END IF;
    ELSE
      v_exp_def := NULL;
    END IF;

    SELECT format_type(a.atttypid, a.atttypmod) AS col_type,
           a.attnotnull                         AS is_notnull,
           pg_get_expr(ad.adbin, ad.adrelid)    AS col_default
      INTO v_act
      FROM pg_attribute a
      JOIN pg_class r ON r.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = r.relnamespace
      LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
     WHERE n.nspname = 'public'
       AND r.relname = v_spec.tbl_name
       AND a.attname = v_spec.col_name
       AND a.attnum > 0
       AND NOT a.attisdropped;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ASSERT 9a FAIL: column %.% missing', v_spec.tbl_name, v_spec.col_name;
    END IF;

    IF v_act.col_type IS DISTINCT FROM v_spec.exp_type THEN
      RAISE EXCEPTION 'ASSERT 9a FAIL: %.% type [%] != expected [%]',
        v_spec.tbl_name, v_spec.col_name, v_act.col_type, v_spec.exp_type;
    END IF;

    IF v_act.is_notnull IS DISTINCT FROM v_spec.exp_notnull THEN
      RAISE EXCEPTION 'ASSERT 9a FAIL: %.% attnotnull [%] != expected [%]',
        v_spec.tbl_name, v_spec.col_name, v_act.is_notnull, v_spec.exp_notnull;
    END IF;

    IF v_act.col_default IS DISTINCT FROM v_exp_def THEN
      RAISE EXCEPTION 'ASSERT 9a FAIL: %.% default [%] != expected [%]',
        v_spec.tbl_name, v_spec.col_name, v_act.col_default, v_exp_def;
    END IF;
  END LOOP;

  IF v_checked <> 57 OR v_def_cnt <> 16 THEN
    RAISE EXCEPTION 'ASSERT 9a FAIL: expected 57 target columns (16 defaults), checked % (% defaults)', v_checked, v_def_cnt;
  END IF;

  RAISE NOTICE 'ASSERT 9a PASS: 57/57 target columns verified (16 canonical defaults + 41 NULL defaults).';
END $$;

-- 9b Reference tables for exact same-engine canonical CHECK AST comparison (32 CHECKs)
CREATE TEMP TABLE _ref002_chk_warga_pelapor (
  encrypted_email       TEXT,
  normalized_email_hash TEXT,
  email_verified_at     TIMESTAMPTZ,
  CONSTRAINT chk_warga_pelapor_encrypted_email_format
    CHECK (encrypted_email IS NULL OR encrypted_email ~ '^enc:v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$'),
  CONSTRAINT chk_warga_pelapor_normalized_email_hash_format
    CHECK (normalized_email_hash IS NULL OR normalized_email_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_warga_pelapor_email_verification_consistency
    CHECK (
      (normalized_email_hash IS NULL AND email_verified_at IS NULL)
      OR (normalized_email_hash IS NOT NULL AND email_verified_at IS NOT NULL AND encrypted_email IS NOT NULL)
    )
) ON COMMIT DROP;

CREATE TEMP TABLE _ref002_chk_laporan (
  reporter_contact_verification_status TEXT,
  contact_verified_at                  TIMESTAMPTZ,
  email_privat                         TEXT,
  email_updates_consent                BOOLEAN,
  email_updates_consent_at             TIMESTAMPTZ,
  push_updates_consent                 BOOLEAN,
  push_updates_consent_at              TIMESTAMPTZ,
  email_unsubscribed_at                TIMESTAMPTZ,
  CONSTRAINT chk_laporan_reporter_contact_verification_status
    CHECK (reporter_contact_verification_status IN ('none', 'unverified', 'whatsapp_otp_verified', 'email_otp_verified')),
  CONSTRAINT chk_laporan_email_privat_format
    CHECK (email_privat IS NULL OR email_privat ~ '^enc:v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$'),
  CONSTRAINT chk_laporan_email_updates_consent_requires_email
    CHECK (NOT email_updates_consent OR email_privat IS NOT NULL),
  CONSTRAINT chk_laporan_email_updates_consent_timestamp
    CHECK (NOT email_updates_consent OR email_updates_consent_at IS NOT NULL),
  CONSTRAINT chk_laporan_email_unsubscribed_state
    CHECK (
      email_unsubscribed_at IS NULL
      OR (
        email_updates_consent = FALSE
        AND email_updates_consent_at IS NOT NULL
        AND email_unsubscribed_at >= email_updates_consent_at
      )
    ),
  CONSTRAINT chk_laporan_push_updates_consent_timestamp
    CHECK (NOT push_updates_consent OR push_updates_consent_at IS NOT NULL),
  CONSTRAINT chk_laporan_email_otp_verified_requires_email
    CHECK (
      reporter_contact_verification_status <> 'email_otp_verified'
      OR (email_privat IS NOT NULL AND contact_verified_at IS NOT NULL)
    )
) ON COMMIT DROP;

CREATE TEMP TABLE _ref002_chk_otp_challenges (
  channel          TEXT,
  phone_hash       TEXT,
  recipient_hash   TEXT,
  recipient_masked TEXT,
  otp_hash         TEXT,
  grant_token_hash TEXT,
  provider         TEXT,
  delivery_status  TEXT,
  CONSTRAINT chk_otp_challenges_channel
    CHECK (channel IN ('whatsapp', 'email')),
  CONSTRAINT chk_otp_challenges_channel_recipient
    CHECK (
      (channel = 'whatsapp' AND phone_hash IS NOT NULL AND btrim(phone_hash) <> '' AND recipient_hash = phone_hash)
      OR (channel = 'email' AND phone_hash IS NULL AND recipient_hash ~ '^[0-9a-f]{64}$')
    ),
  CONSTRAINT chk_otp_challenges_recipient_masked_nonempty
    CHECK (recipient_masked IS NULL OR btrim(recipient_masked) <> ''),
  CONSTRAINT chk_otp_challenges_delivery_status
    CHECK (delivery_status IN ('sent', 'delivered', 'read', 'failed', 'simulated_dev', 'bounced', 'complained', 'suppressed')),
  CONSTRAINT chk_otp_challenges_email_otp_hash_format
    CHECK (channel <> 'email' OR otp_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_otp_challenges_email_grant_token_hash_format
    CHECK (channel <> 'email' OR grant_token_hash IS NULL OR grant_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_otp_challenges_email_provider
    CHECK (channel <> 'email' OR provider IN ('resend', 'simulated_dev'))
) ON COMMIT DROP;

CREATE TEMP TABLE _ref002_chk_notifications (
  audience           TEXT,
  target_staff_id    TEXT,
  is_read_by_citizen BOOLEAN,
  citizen_read_at    TIMESTAMPTZ,
  is_read_by_staff   BOOLEAN,
  staff_read_at      TIMESTAMPTZ,
  CONSTRAINT chk_notifications_audience_target
    CHECK (
      (audience IN ('public', 'citizen', 'staff_broadcast') AND target_staff_id IS NULL)
      OR (audience = 'staff_direct' AND target_staff_id IS NOT NULL)
    ),
  CONSTRAINT chk_notifications_read_timestamps
    CHECK (
      (is_read_by_citizen = TRUE OR citizen_read_at IS NULL)
      AND (is_read_by_staff = TRUE OR staff_read_at IS NULL)
    )
) ON COMMIT DROP;

CREATE TEMP TABLE _ref002_chk_audit_logs (
  target_type TEXT,
  CONSTRAINT chk_audit_logs_target_type
    CHECK (target_type IN ('report', 'reporter', 'staff', 'system', 'session', 'otp', 'notification', 'push_subscription', 'email_delivery', 'email_suppression'))
) ON COMMIT DROP;

CREATE TEMP TABLE _ref002_chk_push_subscriptions (
  audience       TEXT,
  id_tiket       TEXT,
  staff_id       TEXT,
  fcm_token      TEXT,
  fcm_token_hash TEXT,
  is_active      BOOLEAN,
  failure_count  INTEGER,
  revoked_at     TIMESTAMPTZ,
  CONSTRAINT chk_push_subscriptions_audience_scope
    CHECK (
      (audience = 'citizen' AND id_tiket IS NOT NULL AND staff_id IS NULL)
      OR (audience = 'staff' AND staff_id IS NOT NULL AND id_tiket IS NULL)
    ),
  CONSTRAINT chk_push_subscriptions_fcm_token_nonempty
    CHECK (btrim(fcm_token) <> ''),
  CONSTRAINT chk_push_subscriptions_fcm_token_hash_format
    CHECK (fcm_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_push_subscriptions_failure_count_nonneg
    CHECK (failure_count >= 0),
  CONSTRAINT chk_push_subscriptions_revoked_state
    CHECK (revoked_at IS NULL OR is_active = FALSE)
) ON COMMIT DROP;

CREATE TEMP TABLE _ref002_chk_notification_deliveries (
  idempotency_key      TEXT,
  push_subscription_id TEXT,
  channel              TEXT,
  recipient_hash       TEXT,
  provider             TEXT,
  status               TEXT,
  attempts             INTEGER,
  CONSTRAINT chk_notification_deliveries_idempotency_key
    CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT chk_notification_deliveries_channel_provider_sub
    CHECK (
      (channel = 'email' AND provider = 'resend' AND push_subscription_id IS NULL)
      OR (channel = 'web_push' AND provider = 'fcm')
    ),
  CONSTRAINT chk_notification_deliveries_recipient_hash_format
    CHECK (recipient_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_notification_deliveries_status
    CHECK (status IN ('queued', 'sent', 'delivered', 'failed', 'bounced', 'complained', 'suppressed', 'skipped')),
  CONSTRAINT chk_notification_deliveries_attempts_nonneg
    CHECK (attempts >= 0)
) ON COMMIT DROP;

CREATE TEMP TABLE _ref002_chk_email_suppression_list (
  normalized_email_hash TEXT,
  reason                TEXT,
  CONSTRAINT chk_email_suppression_list_hash_format
    CHECK (normalized_email_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_email_suppression_list_reason
    CHECK (reason IN ('hard_bounce', 'complaint', 'unsubscribed', 'manual_block'))
) ON COMMIT DROP;

-- 9b Assertion: Verify all 32 CHECK constraints by exact canonical AST + convalidated = TRUE + 0 leftover 001 CHECKs
DO $$
DECLARE
  v_ref          RECORD;
  v_act          RECORD;
  v_checked      INTEGER := 0;
  v_leftover_cnt INTEGER := 0;
BEGIN
  FOR v_ref IN
    SELECT substring(r.relname FROM 13) AS target_table,
           c.conname,
           pg_get_constraintdef(c.oid, true) AS ref_def
      FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid
     WHERE r.relnamespace = pg_my_temp_schema()
       AND r.relname LIKE '_ref002_chk_%'
       AND c.contype = 'c'
     ORDER BY r.relname, c.conname
  LOOP
    v_checked := v_checked + 1;

    SELECT c.convalidated,
           pg_get_constraintdef(c.oid, true) AS act_def
      INTO v_act
      FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = r.relnamespace
     WHERE n.nspname = 'public'
       AND r.relname = v_ref.target_table
       AND c.contype = 'c'
       AND c.conname = v_ref.conname;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ASSERT 9b FAIL: CHECK %.% missing', v_ref.target_table, v_ref.conname;
    END IF;

    IF v_act.convalidated IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'ASSERT 9b FAIL: CHECK %.% is NOT validated', v_ref.target_table, v_ref.conname;
    END IF;

    IF v_act.act_def IS DISTINCT FROM v_ref.ref_def THEN
      RAISE EXCEPTION 'ASSERT 9b FAIL: CHECK %.% canonical AST mismatch. Actual=[%] Expected=[%]',
        v_ref.target_table, v_ref.conname, v_act.act_def, v_ref.ref_def;
    END IF;
  END LOOP;

  IF v_checked <> 32 THEN
    RAISE EXCEPTION 'ASSERT 9b FAIL: expected 32 CHECK constraints, verified %', v_checked;
  END IF;

  SELECT COUNT(*) INTO v_leftover_cnt
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE n.nspname = 'public'
     AND c.contype = 'c'
     AND (
       (r.relname = 'laporan'        AND c.conname = 'laporan_reporter_contact_verification_status_check')
       OR (r.relname = 'otp_challenges' AND c.conname = 'otp_challenges_delivery_status_check')
       OR (r.relname = 'audit_logs'     AND c.conname = 'audit_logs_target_type_check')
     );

  IF v_leftover_cnt <> 0 THEN
    RAISE EXCEPTION 'ASSERT 9b FAIL: found % leftover legacy 001 CHECK constraints', v_leftover_cnt;
  END IF;

  RAISE NOTICE 'ASSERT 9b PASS: 32/32 CHECK constraints verified via same-engine canonical AST (convalidated=TRUE, 0 leftover 001 CHECKs).';
END $$;

-- 9c Assertion: Verify compatibility & immutability trigger on otp_challenges
DO $$
DECLARE
  v_trg RECORD;
BEGIN
  SELECT t.tgtype,
         t.tgenabled,
         n.nspname AS fn_schema,
         p.proname AS fn_name
    INTO v_trg
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE t.tgrelid = 'public.otp_challenges'::regclass
     AND t.tgname = 'trg_otp_challenges_sync_whatsapp_recipient_hash'
     AND NOT t.tgisinternal;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ASSERT 9c FAIL: trigger trg_otp_challenges_sync_whatsapp_recipient_hash missing';
  END IF;

  -- tgtype 23 = ROW (1) | BEFORE (2) | INSERT (4) | UPDATE (16)
  IF v_trg.tgtype <> 23
     OR v_trg.tgenabled <> 'O'
     OR v_trg.fn_schema <> 'public'
     OR v_trg.fn_name <> 'fn_otp_challenges_sync_whatsapp_recipient_hash' THEN
    RAISE EXCEPTION 'ASSERT 9c FAIL: trigger metadata mismatch (tgtype=%, tgenabled=%, fn=%.%)',
      v_trg.tgtype, v_trg.tgenabled, v_trg.fn_schema, v_trg.fn_name;
  END IF;

  RAISE NOTICE 'ASSERT 9c PASS: trigger trg_otp_challenges_sync_whatsapp_recipient_hash verified (BEFORE INSERT OR UPDATE FOR EACH ROW, enabled).';
END $$;

-- 9d Assertion: Verify all 6 Foreign Keys (table, column, target, ON DELETE action, validated)
DO $$
DECLARE
  v_spec    RECORD;
  v_act     RECORD;
  v_checked INTEGER := 0;
BEGIN
  FOR v_spec IN
    SELECT * FROM (VALUES
      ('notifications',           'fk_notifications_target_staff_id',                'target_staff_id',      'staff_users',        'id',       'r'),
      ('push_subscriptions',      'fk_push_subscriptions_id_tiket',                  'id_tiket',             'laporan',            'id_tiket', 'c'),
      ('push_subscriptions',      'fk_push_subscriptions_staff_id',                  'staff_id',             'staff_users',        'id',       'c'),
      ('notification_deliveries', 'fk_notification_deliveries_notification_id',      'notification_id',      'notifications',      'id',       'n'),
      ('notification_deliveries', 'fk_notification_deliveries_id_tiket',             'id_tiket',             'laporan',            'id_tiket', 'c'),
      ('notification_deliveries', 'fk_notification_deliveries_push_subscription_id', 'push_subscription_id', 'push_subscriptions', 'id',       'n')
    ) AS t(src_tbl, fk_name, src_col, ref_tbl, ref_col, exp_deltype)
  LOOP
    v_checked := v_checked + 1;

    SELECT c.convalidated,
           c.confdeltype,
           c.confupdtype,
           rn.nspname AS ref_schema,
           rr.relname AS ref_table,
           array_agg(sa.attname ORDER BY sk.ord) AS src_cols,
           array_agg(ra.attname ORDER BY fk.ord) AS ref_cols
      INTO v_act
      FROM pg_constraint c
      JOIN pg_class sr ON sr.oid = c.conrelid
      JOIN pg_namespace sn ON sn.oid = sr.relnamespace
      JOIN pg_class rr ON rr.oid = c.confrelid
      JOIN pg_namespace rn ON rn.oid = rr.relnamespace
      JOIN unnest(c.conkey) WITH ORDINALITY AS sk(attnum, ord) ON TRUE
      JOIN pg_attribute sa ON sa.attrelid = sr.oid AND sa.attnum = sk.attnum
      JOIN unnest(c.confkey) WITH ORDINALITY AS fk(attnum, ord) ON fk.ord = sk.ord
      JOIN pg_attribute ra ON ra.attrelid = rr.oid AND ra.attnum = fk.attnum
     WHERE sn.nspname = 'public'
       AND sr.relname = v_spec.src_tbl
       AND c.contype = 'f'
       AND c.conname = v_spec.fk_name
     GROUP BY c.convalidated, c.confdeltype, c.confupdtype, rn.nspname, rr.relname;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ASSERT 9d FAIL: FK %.% missing', v_spec.src_tbl, v_spec.fk_name;
    END IF;

    IF v_act.convalidated IS DISTINCT FROM TRUE
       OR v_act.ref_schema <> 'public'
       OR v_act.ref_table <> v_spec.ref_tbl
       OR v_act.src_cols <> ARRAY[v_spec.src_col]::name[]
       OR v_act.ref_cols <> ARRAY[v_spec.ref_col]::name[]
       OR v_act.confdeltype <> v_spec.exp_deltype
       OR v_act.confupdtype <> 'a' THEN
      RAISE EXCEPTION 'ASSERT 9d FAIL: FK %.% mismatch (ref=%.%, src=%, dst=%, del=%, upd=%, valid=%)',
        v_spec.src_tbl, v_spec.fk_name, v_act.ref_schema, v_act.ref_table,
        v_act.src_cols, v_act.ref_cols, v_act.confdeltype, v_act.confupdtype, v_act.convalidated;
    END IF;
  END LOOP;

  IF v_checked <> 6 THEN
    RAISE EXCEPTION 'ASSERT 9d FAIL: expected 6 FKs, checked %', v_checked;
  END IF;

  RAISE NOTICE 'ASSERT 9d PASS: 6/6 Foreign Keys verified (including fk_notifications_target_staff_id ON DELETE RESTRICT).';
END $$;

-- 9e Reference tables & unique indexes for same-engine canonical index comparison (4 unique indexes/constraints)
CREATE TEMP TABLE _ref002_idx_warga_pelapor (
  normalized_email_hash TEXT
) ON COMMIT DROP;
CREATE UNIQUE INDEX ref_uq_warga_pelapor_normalized_email_hash
  ON _ref002_idx_warga_pelapor (normalized_email_hash)
  WHERE normalized_email_hash IS NOT NULL;

CREATE TEMP TABLE _ref002_idx_push_subscriptions (
  audience       TEXT,
  id_tiket       TEXT,
  staff_id       TEXT,
  fcm_token_hash TEXT
) ON COMMIT DROP;
CREATE UNIQUE INDEX ref_uq_push_subscriptions_citizen_ticket_token
  ON _ref002_idx_push_subscriptions (id_tiket, fcm_token_hash)
  WHERE audience = 'citizen' AND id_tiket IS NOT NULL;
CREATE UNIQUE INDEX ref_uq_push_subscriptions_staff_token
  ON _ref002_idx_push_subscriptions (staff_id, fcm_token_hash)
  WHERE audience = 'staff' AND staff_id IS NOT NULL;

CREATE TEMP TABLE _ref002_idx_notification_deliveries (
  idempotency_key TEXT,
  CONSTRAINT ref_uq_notification_deliveries_idempotency_key UNIQUE (idempotency_key)
) ON COMMIT DROP;

-- 9e Assertion: Exact comparison of all 4 unique indexes/constraints
DO $$
DECLARE
  v_spec    RECORD;
  v_uq      RECORD;
  v_ref_uq  RECORD;
  v_con_ok  BOOLEAN;
  v_checked INTEGER := 0;
BEGIN
  FOR v_spec IN
    SELECT * FROM (VALUES
      ('warga_pelapor',           'uq_warga_pelapor_normalized_email_hash',      '_ref002_idx_warga_pelapor',           'ref_uq_warga_pelapor_normalized_email_hash',      FALSE),
      ('push_subscriptions',      'uq_push_subscriptions_citizen_ticket_token',  '_ref002_idx_push_subscriptions',      'ref_uq_push_subscriptions_citizen_ticket_token',  FALSE),
      ('push_subscriptions',      'uq_push_subscriptions_staff_token',           '_ref002_idx_push_subscriptions',      'ref_uq_push_subscriptions_staff_token',           FALSE),
      ('notification_deliveries', 'uq_notification_deliveries_idempotency_key',  '_ref002_idx_notification_deliveries', 'ref_uq_notification_deliveries_idempotency_key',  TRUE)
    ) AS t(tbl_name, idx_name, ref_tbl, ref_idx, require_unique_constraint)
  LOOP
    v_checked := v_checked + 1;

    SELECT i.indexrelid,
           am.amname,
           i.indisunique,
           i.indisvalid,
           i.indisready,
           (i.indexprs IS NULL) AS no_exprs,
           i.indnkeyatts,
           i.indnatts,
           (SELECT array_agg(a.attname ORDER BY k.ord)
              FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS key_cols,
           i.indoption::text AS indoption_txt,
           i.indclass::oid[] AS indclass_oids,
           pg_get_expr(i.indpred, i.indrelid) AS pred_expr,
           substring(pg_get_indexdef(i.indexrelid) FROM position(' USING ' IN pg_get_indexdef(i.indexrelid))) AS using_suffix
      INTO v_uq
      FROM pg_index i
      JOIN pg_class ir ON ir.oid = i.indexrelid
      JOIN pg_class tr ON tr.oid = i.indrelid
      JOIN pg_namespace n ON n.oid = tr.relnamespace
      JOIN pg_am am ON am.oid = ir.relam
     WHERE n.nspname = 'public'
       AND tr.relname = v_spec.tbl_name
       AND ir.relname = v_spec.idx_name;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ASSERT 9e FAIL: unique index %.% missing', v_spec.tbl_name, v_spec.idx_name;
    END IF;

    SELECT am.amname,
           i.indisunique,
           (i.indexprs IS NULL) AS no_exprs,
           i.indnkeyatts,
           i.indnatts,
           (SELECT array_agg(a.attname ORDER BY k.ord)
              FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS key_cols,
           i.indoption::text AS indoption_txt,
           i.indclass::oid[] AS indclass_oids,
           pg_get_expr(i.indpred, i.indrelid) AS pred_expr,
           substring(pg_get_indexdef(i.indexrelid) FROM position(' USING ' IN pg_get_indexdef(i.indexrelid))) AS using_suffix
      INTO v_ref_uq
      FROM pg_index i
      JOIN pg_class ir ON ir.oid = i.indexrelid
      JOIN pg_class tr ON tr.oid = i.indrelid
      JOIN pg_am am ON am.oid = ir.relam
     WHERE tr.relnamespace = pg_my_temp_schema()
       AND tr.relname = v_spec.ref_tbl
       AND ir.relname = v_spec.ref_idx;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ASSERT 9e FAIL: reference index % missing in pg_temp', v_spec.ref_idx;
    END IF;

    IF v_uq.amname <> 'btree'
       OR v_uq.indisunique IS DISTINCT FROM TRUE
       OR v_uq.indisvalid IS DISTINCT FROM TRUE
       OR v_uq.indisready IS DISTINCT FROM TRUE
       OR v_uq.no_exprs IS DISTINCT FROM TRUE
       OR v_uq.indnkeyatts <> v_uq.indnatts
       OR v_uq.key_cols IS DISTINCT FROM v_ref_uq.key_cols
       OR v_uq.indoption_txt IS DISTINCT FROM v_ref_uq.indoption_txt
       OR v_uq.indclass_oids IS DISTINCT FROM v_ref_uq.indclass_oids
       OR v_uq.pred_expr IS DISTINCT FROM v_ref_uq.pred_expr
       OR v_uq.using_suffix IS DISTINCT FROM v_ref_uq.using_suffix THEN
      RAISE EXCEPTION 'ASSERT 9e FAIL: unique index %.% canonical mismatch. Actual=[%] Expected=[%]',
        v_spec.tbl_name, v_spec.idx_name, v_uq.using_suffix, v_ref_uq.using_suffix;
    END IF;

    IF v_spec.require_unique_constraint THEN
      SELECT EXISTS (
        SELECT 1
          FROM pg_constraint c
         WHERE c.conrelid = ('public.' || v_spec.tbl_name)::regclass
           AND c.contype = 'u'
           AND c.conname = v_spec.idx_name
           AND c.conindid = v_uq.indexrelid
      ) INTO v_con_ok;

      IF NOT v_con_ok THEN
        RAISE EXCEPTION 'ASSERT 9e FAIL: UNIQUE constraint % not backed by index on public.%',
          v_spec.idx_name, v_spec.tbl_name;
      END IF;
    END IF;
  END LOOP;

  IF v_checked <> 4 THEN
    RAISE EXCEPTION 'ASSERT 9e FAIL: expected 4 unique indexes/constraints, checked %', v_checked;
  END IF;

  RAISE NOTICE 'ASSERT 9e PASS: 4/4 unique indexes/constraints verified (3 partial unique indexes + 1 full UNIQUE constraint).';
END $$;

-- =============================================================================
-- STEP 10: Record Migration Version in schema_migrations
-- =============================================================================
INSERT INTO public.schema_migrations (version, description)
VALUES (
  '002_email_otp_and_notifications',
  'CiGap Migration 002: Email OTP (Resend), Scoped Notifications, Web Push (FCM), Delivery Tracking & Suppression List'
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
