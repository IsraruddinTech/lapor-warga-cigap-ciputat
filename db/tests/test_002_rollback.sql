-- =============================================================================
-- CiGap (Ciputat Sigap) — Migration 002 Rollback Regression Test Suite
-- Total: 40 Tests (7 Positive: POS-01..POS-07 + 33 Negative: NEG-01..NEG-33)
-- Runs strictly inside BEGIN ... ROLLBACK (zero persisted side effects).
-- Every negative test asserts the expected SQLSTATE (or documented equivalent) + exact CONSTRAINT/COLUMN name.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_pos_passed INTEGER := 0;
  v_neg_passed INTEGER := 0;
  v_sqlstate   TEXT;
  v_conname    TEXT;
  v_colname    TEXT;
  v_detail     TEXT;
  v_valid_enc  CONSTANT TEXT := 'enc:v1:' || repeat('a', 24) || ':' || repeat('b', 32) || ':' || repeat('c', 32);
  v_hash_1     CONSTANT TEXT := repeat('1', 64);
  v_hash_2     CONSTANT TEXT := repeat('2', 64);
  v_hash_3     CONSTANT TEXT := repeat('3', 64);
  v_hash_4     CONSTANT TEXT := repeat('4', 64);
  v_hash_5     CONSTANT TEXT := repeat('5', 64);
  v_hash_6     CONSTANT TEXT := repeat('6', 64);
  v_hash_7     CONSTANT TEXT := repeat('7', 64);
  v_hash_8     CONSTANT TEXT := repeat('8', 64);
  v_row        RECORD;
  v_cnt        INTEGER;
BEGIN
  -- ===========================================================================
  -- BASE TEST FIXTURES (Rolled back at end of script)
  -- ===========================================================================
  INSERT INTO public.staff_users (id, username, full_name, role, password_hash)
  VALUES
    ('__test_staff_002__',          '__test_staff_002__',          'Petugas Uji 002',          'ADMIN_POSKO', 'scrypt$testsalt$testhash'),
    ('__test_staff_restrict_002__', '__test_staff_restrict_002__', 'Petugas Restrict 002',     'ADMIN_POSKO', 'scrypt$testsalt$testhash'),
    ('__test_staff_cascade_002__',  '__test_staff_cascade_002__',  'Petugas Cascade 002',      'VERIFIKATOR', 'scrypt$testsalt$testhash');

  INSERT INTO public.warga_pelapor (
    id_pelapor, nama_pelapor, encrypted_email, normalized_email_hash, email_verified_at
  )
  VALUES (
    '__test_warga_002__', 'Warga Uji 002', v_valid_enc, v_hash_1, NOW()
  );

  INSERT INTO public.laporan (
    id_tiket, id_pelapor, judul, deskripsi, kategori, kelurahan, lokasi_alamat,
    latitude, longitude, nama_pelapor_tampil,
    reporter_contact_verification_status, contact_verified_at,
    email_privat, email_updates_consent, email_updates_consent_at,
    push_updates_consent, push_updates_consent_at
  )
  VALUES (
    '__test_tiket_002__', '__test_warga_002__', 'Uji Migrasi 002', 'Deskripsi uji regresi 002',
    'Jalan & Drainase', 'Ciputat', 'Jl. Uji 002',
    -6.3145, 106.7470, 'Warga Uji 002',
    'email_otp_verified', NOW(),
    v_valid_enc, TRUE, NOW() - INTERVAL '5 minutes',
    TRUE, NOW() - INTERVAL '5 minutes'
  );

  -- ===========================================================================
  -- POSITIVE TESTS (POS-01 .. POS-07)
  -- ===========================================================================

  -- POS-01: Legacy WhatsApp OTP INSERT (without channel/recipient_hash) + UPSERT
  INSERT INTO public.otp_challenges (
    id, challenge_id, phone_hash, otp_hash, purpose,
    expires_at, resend_available_at, provider, delivery_status
  )
  VALUES (
    '__test_otp_wa_002__', '__test_cid_wa_002__', 'legacy-wa-compat-hash', v_hash_2,
    'report_submission', NOW() + INTERVAL '5 minutes', NOW() + INTERVAL '60 seconds',
    'meta_cloud_api', 'sent'
  );

  SELECT channel, phone_hash, recipient_hash
    INTO v_row
    FROM public.otp_challenges
   WHERE challenge_id = '__test_cid_wa_002__';

  IF v_row.channel <> 'whatsapp' OR v_row.recipient_hash <> 'legacy-wa-compat-hash' THEN
    RAISE EXCEPTION 'POS-01 FAIL: compat trigger did not backfill WA channel/recipient_hash';
  END IF;

  INSERT INTO public.otp_challenges (
    id, challenge_id, phone_hash, otp_hash, purpose,
    expires_at, resend_available_at, provider, delivery_status
  )
  VALUES (
    '__test_otp_wa_002__', '__test_cid_wa_002__', 'legacy-wa-compat-hash', v_hash_2,
    'report_submission', NOW() + INTERVAL '5 minutes', NOW() + INTERVAL '60 seconds',
    'meta_cloud_api', 'delivered'
  )
  ON CONFLICT (challenge_id) DO UPDATE
    SET attempts        = public.otp_challenges.attempts + 1,
        delivery_status = EXCLUDED.delivery_status,
        phone_hash      = EXCLUDED.phone_hash;

  SELECT attempts, delivery_status
    INTO v_row
    FROM public.otp_challenges
   WHERE challenge_id = '__test_cid_wa_002__';

  IF v_row.attempts <> 1 OR v_row.delivery_status <> 'delivered' THEN
    RAISE EXCEPTION 'POS-01 FAIL: legacy WA UPSERT did not update mutable columns';
  END IF;
  v_pos_passed := v_pos_passed + 1;
  RAISE NOTICE 'PASS POS-01: Legacy WhatsApp OTP INSERT + UPSERT compatibility verified.';

  -- POS-02: New Email OTP INSERT (phone_hash = NULL, 64-hex hashes) + valid UPDATE
  INSERT INTO public.otp_challenges (
    id, challenge_id, channel, phone_hash, recipient_hash, recipient_masked,
    otp_hash, purpose, expires_at, resend_available_at, provider, delivery_status
  )
  VALUES (
    '__test_otp_email_002__', '__test_cid_email_002__', 'email', NULL, v_hash_3, 'w***@example.com',
    v_hash_4, 'contact_verification', NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '60 seconds',
    'resend', 'sent'
  );

  UPDATE public.otp_challenges
     SET verified_at      = NOW(),
         consumed_at      = NOW(),
         grant_token_hash = v_hash_5,
         grant_expires_at = NOW() + INTERVAL '15 minutes',
         delivery_status  = 'delivered'
   WHERE challenge_id = '__test_cid_email_002__';

  v_pos_passed := v_pos_passed + 1;
  RAISE NOTICE 'PASS POS-02: Email OTP INSERT (phone_hash=NULL) + valid verification UPDATE verified.';

  -- POS-03: warga_pelapor allows multiple NULL normalized_email_hash rows (unverified/no-email)
  INSERT INTO public.warga_pelapor (id_pelapor, nama_pelapor, encrypted_email, normalized_email_hash, email_verified_at)
  VALUES
    ('__test_warga_null1_002__', 'Warga Unverified 1', v_valid_enc, NULL, NULL),
    ('__test_warga_null2_002__', 'Warga Unverified 2', NULL,        NULL, NULL);

  v_pos_passed := v_pos_passed + 1;
  RAISE NOTICE 'PASS POS-03: Multiple NULL normalized_email_hash rows allowed on warga_pelapor.';

  -- POS-04: laporan email unsubscribe preserves email_updates_consent_at audit trail
  UPDATE public.laporan
     SET email_updates_consent = FALSE,
         email_unsubscribed_at = NOW()
   WHERE id_tiket = '__test_tiket_002__';

  SELECT email_updates_consent, email_updates_consent_at, email_unsubscribed_at
    INTO v_row
    FROM public.laporan
   WHERE id_tiket = '__test_tiket_002__';

  IF v_row.email_updates_consent IS DISTINCT FROM FALSE
     OR v_row.email_updates_consent_at IS NULL
     OR v_row.email_unsubscribed_at IS NULL THEN
    RAISE EXCEPTION 'POS-04 FAIL: unsubscribe did not preserve consent audit trail';
  END IF;
  v_pos_passed := v_pos_passed + 1;
  RAISE NOTICE 'PASS POS-04: laporan unsubscribe preserves email_updates_consent_at audit trail.';

  -- POS-05: notifications all 4 audiences + independent read states
  INSERT INTO public.notifications (
    id, id_tiket, report_title, status, title, message, audience, target_staff_id,
    is_read_by_citizen, citizen_read_at, is_read_by_staff, staff_read_at
  )
  VALUES
    ('__test_notif_pub_002__',    '__test_tiket_002__', 'Uji', 'diterima',     'Pub',    'Msg', 'public',          NULL,                         TRUE,  NOW(), FALSE, NULL),
    ('__test_notif_cit_002__',    '__test_tiket_002__', 'Uji', 'diverifikasi', 'Cit',    'Msg', 'citizen',         NULL,                         FALSE, NULL,  FALSE, NULL),
    ('__test_notif_bcast_002__',  '__test_tiket_002__', 'Uji', 'diverifikasi', 'Bcast',  'Msg', 'staff_broadcast', NULL,                         FALSE, NULL,  TRUE,  NOW()),
    ('__test_notif_direct_002__', '__test_tiket_002__', 'Uji', 'tindak_lanjut','Direct', 'Msg', 'staff_direct',    '__test_staff_restrict_002__',FALSE, NULL,  TRUE,  NULL);

  v_pos_passed := v_pos_passed + 1;
  RAISE NOTICE 'PASS POS-05: notifications 4 audiences & independent read states verified.';

  -- POS-06: push_subscriptions, notification_deliveries, email_suppression_list, audit_logs
  INSERT INTO public.push_subscriptions (
    id, audience, id_tiket, staff_id, fcm_token, fcm_token_hash, device_label
  )
  VALUES
    ('__test_push_cit_002__',   'citizen', '__test_tiket_002__', NULL,                'fcm-tok-cit-002',   v_hash_6, 'Chrome Android'),
    ('__test_push_staff_002__', 'staff',   NULL,                 '__test_staff_002__','fcm-tok-staff-002', v_hash_7, 'Chrome Desktop');

  INSERT INTO public.notification_deliveries (
    id, idempotency_key, notification_id, id_tiket, push_subscription_id,
    channel, event_type, recipient_hash, provider, status, attempts
  )
  VALUES
    ('__test_deliv_email_002__', '__test_idem_email_002__', '__test_notif_cit_002__', '__test_tiket_002__', NULL,
     'email', 'status_update', v_hash_1, 'resend', 'queued', 0),
    ('__test_deliv_push_002__',  '__test_idem_push_002__',  '__test_notif_cit_002__', '__test_tiket_002__', '__test_push_cit_002__',
     'web_push', 'status_update', v_hash_6, 'fcm', 'sent', 1);

  INSERT INTO public.email_suppression_list (normalized_email_hash, reason, source_event_id)
  VALUES (v_hash_8, 'hard_bounce', 'resend-evt-002');

  INSERT INTO public.audit_logs (id, actor_id, actor_name, actor_role, action, target_type, target_id, details)
  VALUES
    ('__test_audit_notif_002__', '__test_staff_002__', 'Petugas Uji 002', 'ADMIN_POSKO', 'NOTIF_TEST',  'notification',      '__test_notif_cit_002__', 'ok'),
    ('__test_audit_push_002__',  '__test_staff_002__', 'Petugas Uji 002', 'ADMIN_POSKO', 'PUSH_TEST',   'push_subscription', '__test_push_cit_002__',  'ok'),
    ('__test_audit_email_002__', '__test_staff_002__', 'Petugas Uji 002', 'ADMIN_POSKO', 'EMAIL_TEST',  'email_delivery',    '__test_deliv_email_002__','ok'),
    ('__test_audit_supp_002__',  '__test_staff_002__', 'Petugas Uji 002', 'ADMIN_POSKO', 'SUPP_TEST',   'email_suppression', v_hash_8,                  'ok');

  v_pos_passed := v_pos_passed + 1;
  RAISE NOTICE 'PASS POS-06: push_subscriptions, notification_deliveries, email_suppression_list & audit_logs verified.';

  -- POS-07: FK ON DELETE SET NULL & ON DELETE CASCADE behaviors
  INSERT INTO public.laporan (
    id_tiket, judul, deskripsi, kategori, kelurahan, lokasi_alamat,
    latitude, longitude, nama_pelapor_tampil
  )
  VALUES (
    '__test_tiket_cascade_002__', 'Cascade Tiket', 'Desc', 'Jalan & Drainase', 'Ciputat',
    'Jl. Cascade', -6.3145, 106.7470, 'Warga Anonim'
  );

  INSERT INTO public.notifications (id, id_tiket, report_title, status, title, message, audience)
  VALUES ('__test_notif_setnull_002__', '__test_tiket_002__', 'Uji', 'diterima', 'Temp', 'Msg', 'citizen');

  INSERT INTO public.push_subscriptions (id, audience, id_tiket, staff_id, fcm_token, fcm_token_hash)
  VALUES
    ('__test_push_setnull_002__',     'citizen', '__test_tiket_002__',         NULL,                        'fcm-setnull',     repeat('e', 64)),
    ('__test_push_staff_casc_002__',  'staff',   NULL,                         '__test_staff_cascade_002__','fcm-staff-casc',  repeat('f', 64)),
    ('__test_push_tiket_casc_002__',  'citizen', '__test_tiket_cascade_002__', NULL,                        'fcm-tiket-casc',  repeat('a', 64));

  INSERT INTO public.notification_deliveries (
    id, idempotency_key, notification_id, id_tiket, push_subscription_id,
    channel, event_type, recipient_hash, provider, status
  )
  VALUES
    ('__test_deliv_setnull_002__', '__test_idem_setnull_002__', '__test_notif_setnull_002__', '__test_tiket_002__', '__test_push_setnull_002__',
     'web_push', 'status_update', repeat('e', 64), 'fcm', 'sent'),
    ('__test_deliv_casc_002__', '__test_idem_casc_002__', NULL, '__test_tiket_cascade_002__', '__test_push_tiket_casc_002__',
     'web_push', 'status_update', repeat('a', 64), 'fcm', 'sent');

  -- Delete push_subscription & notification -> notification_deliveries keeps row with NULL FKs
  DELETE FROM public.push_subscriptions WHERE id = '__test_push_setnull_002__';
  DELETE FROM public.notifications      WHERE id = '__test_notif_setnull_002__';

  SELECT notification_id, push_subscription_id
    INTO v_row
    FROM public.notification_deliveries
   WHERE id = '__test_deliv_setnull_002__';
  IF NOT FOUND OR v_row.notification_id IS NOT NULL OR v_row.push_subscription_id IS NOT NULL THEN
    RAISE EXCEPTION 'POS-07 FAIL: ON DELETE SET NULL on notification_deliveries did not behave as expected';
  END IF;

  -- Delete staff_users (not referenced by staff_direct) -> cascades push_subscriptions
  DELETE FROM public.staff_users WHERE id = '__test_staff_cascade_002__';
  SELECT COUNT(*) INTO v_cnt FROM public.push_subscriptions WHERE id = '__test_push_staff_casc_002__';
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'POS-07 FAIL: ON DELETE CASCADE from staff_users to push_subscriptions failed';
  END IF;

  -- Delete laporan -> cascades push_subscriptions & notification_deliveries
  DELETE FROM public.laporan WHERE id_tiket = '__test_tiket_cascade_002__';
  SELECT COUNT(*) INTO v_cnt FROM public.push_subscriptions WHERE id = '__test_push_tiket_casc_002__';
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'POS-07 FAIL: ON DELETE CASCADE from laporan to push_subscriptions failed';
  END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.notification_deliveries WHERE id = '__test_deliv_casc_002__';
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'POS-07 FAIL: ON DELETE CASCADE from laporan to notification_deliveries failed';
  END IF;

  v_pos_passed := v_pos_passed + 1;
  RAISE NOTICE 'PASS POS-07: FK ON DELETE SET NULL & ON DELETE CASCADE behaviors verified.';

  -- ===========================================================================
  -- NEGATIVE TESTS (NEG-01 .. NEG-33)
  -- Each test violates strictly ONE target constraint/column and verifies exact
  -- SQLSTATE + CONSTRAINT_NAME (or COLUMN_NAME for 23502).
  -- ===========================================================================

  -- NEG-01: otp_challenges channel = NULL -> 23502 on column channel
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at
    ) VALUES (
      '__neg01__', '__neg01__', NULL, 'wa-hash', 'wa-hash', v_hash_1, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s'
    );
    RAISE EXCEPTION 'NEG-01 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_colname = COLUMN_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23502' OR v_colname <> 'channel' THEN
      RAISE EXCEPTION 'NEG-01 MISMATCH: expected 23502/channel, got %/% (%)', v_sqlstate, v_colname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-02: otp_challenges invalid channel 'sms' -> 23514 on chk_otp_challenges_channel
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at
    ) VALUES (
      '__neg02__', '__neg02__', 'sms', 'wa-hash', 'wa-hash', v_hash_1, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s'
    );
    RAISE EXCEPTION 'NEG-02 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_channel' THEN
      RAISE EXCEPTION 'NEG-02 MISMATCH: expected 23514/chk_otp_challenges_channel, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-03: otp_challenges whatsapp with empty string recipient_hash -> 23514 on chk_otp_challenges_channel_recipient
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at
    ) VALUES (
      '__neg03__', '__neg03__', 'whatsapp', 'wa-hash', '', v_hash_1, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s'
    );
    RAISE EXCEPTION 'NEG-03 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_channel_recipient' THEN
      RAISE EXCEPTION 'NEG-03 MISMATCH: expected 23514/chk_otp_challenges_channel_recipient, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-04: otp_challenges UPDATE channel -> 23514 on chk_otp_challenges_immutable_identity
  BEGIN
    UPDATE public.otp_challenges SET channel = 'email' WHERE challenge_id = '__test_cid_wa_002__';
    RAISE EXCEPTION 'NEG-04 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_immutable_identity' THEN
      RAISE EXCEPTION 'NEG-04 MISMATCH: expected 23514/chk_otp_challenges_immutable_identity, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-05: otp_challenges UPDATE phone_hash -> 23514 on chk_otp_challenges_immutable_identity
  BEGIN
    UPDATE public.otp_challenges SET phone_hash = 'other-wa-hash' WHERE challenge_id = '__test_cid_wa_002__';
    RAISE EXCEPTION 'NEG-05 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_immutable_identity' THEN
      RAISE EXCEPTION 'NEG-05 MISMATCH: expected 23514/chk_otp_challenges_immutable_identity, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-06: otp_challenges UPDATE recipient_hash -> 23514 on chk_otp_challenges_immutable_identity
  BEGIN
    UPDATE public.otp_challenges SET recipient_hash = v_hash_8 WHERE challenge_id = '__test_cid_email_002__';
    RAISE EXCEPTION 'NEG-06 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_immutable_identity' THEN
      RAISE EXCEPTION 'NEG-06 MISMATCH: expected 23514/chk_otp_challenges_immutable_identity, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-07: otp_challenges email with phone_hash NOT NULL and recipient_hash = NULL -> 23502/recipient_hash (trigger NEVER copies phone_hash for email)
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at, provider
    ) VALUES (
      '__neg07__', '__neg07__', 'email', v_hash_1, NULL, v_hash_2, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s', 'resend'
    );
    RAISE EXCEPTION 'NEG-07 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_colname = COLUMN_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23502' OR v_colname <> 'recipient_hash' THEN
      RAISE EXCEPTION 'NEG-07 MISMATCH: expected 23502/recipient_hash, got %/% (%)', v_sqlstate, v_colname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-08: otp_challenges email with non-null phone_hash -> 23514 on chk_otp_challenges_channel_recipient
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at, provider
    ) VALUES (
      '__neg08__', '__neg08__', 'email', 'unexpected-phone', v_hash_1, v_hash_2, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s', 'resend'
    );
    RAISE EXCEPTION 'NEG-08 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_channel_recipient' THEN
      RAISE EXCEPTION 'NEG-08 MISMATCH: expected 23514/chk_otp_challenges_channel_recipient, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-09: otp_challenges email with non-64-hex recipient_hash -> 23514 on chk_otp_challenges_channel_recipient
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at, provider
    ) VALUES (
      '__neg09__', '__neg09__', 'email', NULL, 'not-a-64-hex-hash', v_hash_2, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s', 'resend'
    );
    RAISE EXCEPTION 'NEG-09 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_channel_recipient' THEN
      RAISE EXCEPTION 'NEG-09 MISMATCH: expected 23514/chk_otp_challenges_channel_recipient, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-10: otp_challenges email with non-64-hex otp_hash -> 23514 on chk_otp_challenges_email_otp_hash_format
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at, provider
    ) VALUES (
      '__neg10__', '__neg10__', 'email', NULL, v_hash_1, 'short-otp-hash', 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s', 'resend'
    );
    RAISE EXCEPTION 'NEG-10 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_email_otp_hash_format' THEN
      RAISE EXCEPTION 'NEG-10 MISMATCH: expected 23514/chk_otp_challenges_email_otp_hash_format, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-11: otp_challenges email with non-64-hex grant_token_hash -> 23514 on chk_otp_challenges_email_grant_token_hash_format
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, grant_token_hash, purpose, expires_at, resend_available_at, provider
    ) VALUES (
      '__neg11__', '__neg11__', 'email', NULL, v_hash_1, v_hash_2, 'bad-grant-hash', 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s', 'resend'
    );
    RAISE EXCEPTION 'NEG-11 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_email_grant_token_hash_format' THEN
      RAISE EXCEPTION 'NEG-11 MISMATCH: expected 23514/chk_otp_challenges_email_grant_token_hash_format, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-12: otp_challenges email with wrong provider 'meta_cloud_api' -> 23514 on chk_otp_challenges_email_provider
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at, provider
    ) VALUES (
      '__neg12__', '__neg12__', 'email', NULL, v_hash_1, v_hash_2, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s', 'meta_cloud_api'
    );
    RAISE EXCEPTION 'NEG-12 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_email_provider' THEN
      RAISE EXCEPTION 'NEG-12 MISMATCH: expected 23514/chk_otp_challenges_email_provider, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-13: otp_challenges invalid delivery_status -> 23514 on chk_otp_challenges_delivery_status
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, otp_hash, purpose, expires_at, resend_available_at, provider, delivery_status
    ) VALUES (
      '__neg13__', '__neg13__', 'email', NULL, v_hash_1, v_hash_2, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s', 'resend', 'unknown_status'
    );
    RAISE EXCEPTION 'NEG-13 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_delivery_status' THEN
      RAISE EXCEPTION 'NEG-13 MISMATCH: expected 23514/chk_otp_challenges_delivery_status, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-14: otp_challenges whitespace-only recipient_masked -> 23514 on chk_otp_challenges_recipient_masked_nonempty
  BEGIN
    INSERT INTO public.otp_challenges (
      id, challenge_id, channel, phone_hash, recipient_hash, recipient_masked, otp_hash, purpose, expires_at, resend_available_at, provider
    ) VALUES (
      '__neg14__', '__neg14__', 'email', NULL, v_hash_1, '   ', v_hash_2, 'report_submission', NOW() + INTERVAL '5m', NOW() + INTERVAL '60s', 'resend'
    );
    RAISE EXCEPTION 'NEG-14 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_otp_challenges_recipient_masked_nonempty' THEN
      RAISE EXCEPTION 'NEG-14 MISMATCH: expected 23514/chk_otp_challenges_recipient_masked_nonempty, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-15: warga_pelapor plaintext email -> 23514 on chk_warga_pelapor_encrypted_email_format
  BEGIN
    INSERT INTO public.warga_pelapor (id_pelapor, nama_pelapor, encrypted_email)
    VALUES ('__neg15__', 'Plaintext Test', 'warga@example.com');
    RAISE EXCEPTION 'NEG-15 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_warga_pelapor_encrypted_email_format' THEN
      RAISE EXCEPTION 'NEG-15 MISMATCH: expected 23514/chk_warga_pelapor_encrypted_email_format, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-16: warga_pelapor invalid normalized_email_hash format -> 23514 on chk_warga_pelapor_normalized_email_hash_format
  BEGIN
    INSERT INTO public.warga_pelapor (id_pelapor, nama_pelapor, encrypted_email, normalized_email_hash, email_verified_at)
    VALUES ('__neg16__', 'Bad Hash Test', v_valid_enc, 'NOT_A_64_HEX_HASH', NOW());
    RAISE EXCEPTION 'NEG-16 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_warga_pelapor_normalized_email_hash_format' THEN
      RAISE EXCEPTION 'NEG-16 MISMATCH: expected 23514/chk_warga_pelapor_normalized_email_hash_format, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-17: warga_pelapor email_verified_at set without normalized_email_hash -> 23514 on chk_warga_pelapor_email_verification_consistency
  BEGIN
    INSERT INTO public.warga_pelapor (id_pelapor, nama_pelapor, encrypted_email, normalized_email_hash, email_verified_at)
    VALUES ('__neg17__', 'Missing Hash Test', v_valid_enc, NULL, NOW());
    RAISE EXCEPTION 'NEG-17 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_warga_pelapor_email_verification_consistency' THEN
      RAISE EXCEPTION 'NEG-17 MISMATCH: expected 23514/chk_warga_pelapor_email_verification_consistency, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-18: warga_pelapor duplicate normalized_email_hash -> 23505 on uq_warga_pelapor_normalized_email_hash
  BEGIN
    INSERT INTO public.warga_pelapor (id_pelapor, nama_pelapor, encrypted_email, normalized_email_hash, email_verified_at)
    VALUES ('__neg18__', 'Dup Email Hash', v_valid_enc, v_hash_1, NOW());
    RAISE EXCEPTION 'NEG-18 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23505' OR v_conname <> 'uq_warga_pelapor_normalized_email_hash' THEN
      RAISE EXCEPTION 'NEG-18 MISMATCH: expected 23505/uq_warga_pelapor_normalized_email_hash, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-19: laporan plaintext email_privat -> 23514 on chk_laporan_email_privat_format
  BEGIN
    INSERT INTO public.laporan (
      id_tiket, judul, deskripsi, kategori, kelurahan, lokasi_alamat, latitude, longitude, nama_pelapor_tampil, email_privat
    ) VALUES (
      '__neg19__', 'T', 'D', 'K', 'Ciputat', 'Addr', -6.31, 106.74, 'Warga', 'plaintext@example.com'
    );
    RAISE EXCEPTION 'NEG-19 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_laporan_email_privat_format' THEN
      RAISE EXCEPTION 'NEG-19 MISMATCH: expected 23514/chk_laporan_email_privat_format, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-20: laporan email_updates_consent=TRUE without email_privat -> 23514 on chk_laporan_email_updates_consent_requires_email
  BEGIN
    INSERT INTO public.laporan (
      id_tiket, judul, deskripsi, kategori, kelurahan, lokasi_alamat, latitude, longitude, nama_pelapor_tampil,
      email_privat, email_updates_consent, email_updates_consent_at
    ) VALUES (
      '__neg20__', 'T', 'D', 'K', 'Ciputat', 'Addr', -6.31, 106.74, 'Warga', NULL, TRUE, NOW()
    );
    RAISE EXCEPTION 'NEG-20 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_laporan_email_updates_consent_requires_email' THEN
      RAISE EXCEPTION 'NEG-20 MISMATCH: expected 23514/chk_laporan_email_updates_consent_requires_email, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-21: laporan email_updates_consent=TRUE without email_updates_consent_at -> 23514 on chk_laporan_email_updates_consent_timestamp
  BEGIN
    INSERT INTO public.laporan (
      id_tiket, judul, deskripsi, kategori, kelurahan, lokasi_alamat, latitude, longitude, nama_pelapor_tampil,
      email_privat, email_updates_consent, email_updates_consent_at
    ) VALUES (
      '__neg21__', 'T', 'D', 'K', 'Ciputat', 'Addr', -6.31, 106.74, 'Warga', v_valid_enc, TRUE, NULL
    );
    RAISE EXCEPTION 'NEG-21 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_laporan_email_updates_consent_timestamp' THEN
      RAISE EXCEPTION 'NEG-21 MISMATCH: expected 23514/chk_laporan_email_updates_consent_timestamp, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-22: laporan email_unsubscribed_at set while email_updates_consent=TRUE -> 23514 on chk_laporan_email_unsubscribed_state
  BEGIN
    INSERT INTO public.laporan (
      id_tiket, judul, deskripsi, kategori, kelurahan, lokasi_alamat, latitude, longitude, nama_pelapor_tampil,
      email_privat, email_updates_consent, email_updates_consent_at, email_unsubscribed_at
    ) VALUES (
      '__neg22__', 'T', 'D', 'K', 'Ciputat', 'Addr', -6.31, 106.74, 'Warga', v_valid_enc, TRUE, NOW() - INTERVAL '1m', NOW()
    );
    RAISE EXCEPTION 'NEG-22 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_laporan_email_unsubscribed_state' THEN
      RAISE EXCEPTION 'NEG-22 MISMATCH: expected 23514/chk_laporan_email_unsubscribed_state, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-23: laporan email_otp_verified without email_privat -> 23514 on chk_laporan_email_otp_verified_requires_email
  BEGIN
    INSERT INTO public.laporan (
      id_tiket, judul, deskripsi, kategori, kelurahan, lokasi_alamat, latitude, longitude, nama_pelapor_tampil,
      reporter_contact_verification_status, contact_verified_at, email_privat
    ) VALUES (
      '__neg23__', 'T', 'D', 'K', 'Ciputat', 'Addr', -6.31, 106.74, 'Warga', 'email_otp_verified', NOW(), NULL
    );
    RAISE EXCEPTION 'NEG-23 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_laporan_email_otp_verified_requires_email' THEN
      RAISE EXCEPTION 'NEG-23 MISMATCH: expected 23514/chk_laporan_email_otp_verified_requires_email, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-24: notifications staff_direct with NULL target_staff_id -> 23514 on chk_notifications_audience_target
  BEGIN
    INSERT INTO public.notifications (id, id_tiket, report_title, status, title, message, audience, target_staff_id)
    VALUES ('__neg24__', '__test_tiket_002__', 'Uji', 'diterima', 'T', 'M', 'staff_direct', NULL);
    RAISE EXCEPTION 'NEG-24 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_notifications_audience_target' THEN
      RAISE EXCEPTION 'NEG-24 MISMATCH: expected 23514/chk_notifications_audience_target, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-25: notifications public with non-NULL target_staff_id -> 23514 on chk_notifications_audience_target
  BEGIN
    INSERT INTO public.notifications (id, id_tiket, report_title, status, title, message, audience, target_staff_id)
    VALUES ('__neg25__', '__test_tiket_002__', 'Uji', 'diterima', 'T', 'M', 'public', '__test_staff_002__');
    RAISE EXCEPTION 'NEG-25 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_notifications_audience_target' THEN
      RAISE EXCEPTION 'NEG-25 MISMATCH: expected 23514/chk_notifications_audience_target, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-26: notifications is_read_by_citizen=FALSE with citizen_read_at NOT NULL -> 23514 on chk_notifications_read_timestamps
  BEGIN
    INSERT INTO public.notifications (
      id, id_tiket, report_title, status, title, message, audience, is_read_by_citizen, citizen_read_at
    ) VALUES (
      '__neg26__', '__test_tiket_002__', 'Uji', 'diterima', 'T', 'M', 'citizen', FALSE, NOW()
    );
    RAISE EXCEPTION 'NEG-26 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_notifications_read_timestamps' THEN
      RAISE EXCEPTION 'NEG-26 MISMATCH: expected 23514/chk_notifications_read_timestamps, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-27: push_subscriptions citizen with both id_tiket and staff_id -> 23514 on chk_push_subscriptions_audience_scope
  BEGIN
    INSERT INTO public.push_subscriptions (id, audience, id_tiket, staff_id, fcm_token, fcm_token_hash)
    VALUES ('__neg27__', 'citizen', '__test_tiket_002__', '__test_staff_002__', 'fcm-bad-scope', repeat('0', 64));
    RAISE EXCEPTION 'NEG-27 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_push_subscriptions_audience_scope' THEN
      RAISE EXCEPTION 'NEG-27 MISMATCH: expected 23514/chk_push_subscriptions_audience_scope, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-28: push_subscriptions duplicate (id_tiket, fcm_token_hash) for citizen -> 23505 on uq_push_subscriptions_citizen_ticket_token
  BEGIN
    INSERT INTO public.push_subscriptions (id, audience, id_tiket, staff_id, fcm_token, fcm_token_hash)
    VALUES ('__neg28__', 'citizen', '__test_tiket_002__', NULL, 'fcm-dup-cit', v_hash_6);
    RAISE EXCEPTION 'NEG-28 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23505' OR v_conname <> 'uq_push_subscriptions_citizen_ticket_token' THEN
      RAISE EXCEPTION 'NEG-28 MISMATCH: expected 23505/uq_push_subscriptions_citizen_ticket_token, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-29: push_subscriptions negative failure_count -> 23514 on chk_push_subscriptions_failure_count_nonneg
  BEGIN
    INSERT INTO public.push_subscriptions (id, audience, id_tiket, staff_id, fcm_token, fcm_token_hash, failure_count)
    VALUES ('__neg29__', 'citizen', '__test_tiket_002__', NULL, 'fcm-neg-fail', repeat('b', 64), -1);
    RAISE EXCEPTION 'NEG-29 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_push_subscriptions_failure_count_nonneg' THEN
      RAISE EXCEPTION 'NEG-29 MISMATCH: expected 23514/chk_push_subscriptions_failure_count_nonneg, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-30: notification_deliveries email channel with valid existing push_subscription_id -> 23514 on chk_notification_deliveries_channel_provider_sub
  BEGIN
    INSERT INTO public.notification_deliveries (
      id, idempotency_key, id_tiket, push_subscription_id, channel, event_type, recipient_hash, provider
    ) VALUES (
      '__neg30__', '__neg30_idem__', '__test_tiket_002__', '__test_push_cit_002__', 'email', 'status_update', v_hash_1, 'resend'
    );
    RAISE EXCEPTION 'NEG-30 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_notification_deliveries_channel_provider_sub' THEN
      RAISE EXCEPTION 'NEG-30 MISMATCH: expected 23514/chk_notification_deliveries_channel_provider_sub, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-31: notification_deliveries invalid recipient_hash -> 23514 on chk_notification_deliveries_recipient_hash_format
  BEGIN
    INSERT INTO public.notification_deliveries (
      id, idempotency_key, id_tiket, channel, event_type, recipient_hash, provider
    ) VALUES (
      '__neg31__', '__neg31_idem__', '__test_tiket_002__', 'email', 'status_update', 'not-64-hex', 'resend'
    );
    RAISE EXCEPTION 'NEG-31 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23514' OR v_conname <> 'chk_notification_deliveries_recipient_hash_format' THEN
      RAISE EXCEPTION 'NEG-31 MISMATCH: expected 23514/chk_notification_deliveries_recipient_hash_format, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-32: notification_deliveries duplicate idempotency_key -> 23505 on uq_notification_deliveries_idempotency_key
  BEGIN
    INSERT INTO public.notification_deliveries (
      id, idempotency_key, id_tiket, channel, event_type, recipient_hash, provider
    ) VALUES (
      '__neg32__', '__test_idem_email_002__', '__test_tiket_002__', 'email', 'status_update', v_hash_1, 'resend'
    );
    RAISE EXCEPTION 'NEG-32 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate <> '23505' OR v_conname <> 'uq_notification_deliveries_idempotency_key' THEN
      RAISE EXCEPTION 'NEG-32 MISMATCH: expected 23505/uq_notification_deliveries_idempotency_key, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- NEG-33: DELETE staff_users targeted by staff_direct notification -> 23001 (RESTRICT) or 23503 (FK violation), exact constraint required.
  BEGIN
    DELETE FROM public.staff_users WHERE id = '__test_staff_restrict_002__';
    RAISE EXCEPTION 'NEG-33 UNEXPECTED PASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_conname = CONSTRAINT_NAME, v_detail = MESSAGE_TEXT;
    IF v_sqlstate NOT IN ('23001', '23503') OR v_conname <> 'fk_notifications_target_staff_id' THEN
      RAISE EXCEPTION 'NEG-33 MISMATCH: expected 23001 or 23503/fk_notifications_target_staff_id, got %/% (%)', v_sqlstate, v_conname, v_detail;
    END IF;
    v_neg_passed := v_neg_passed + 1;
  END;

  -- ===========================================================================
  -- FINAL SUMMARY ASSERTION (7 POS + 33 NEG = 40 TOTAL)
  -- ===========================================================================
  IF v_pos_passed <> 7 OR v_neg_passed <> 33 THEN
    RAISE EXCEPTION 'REGRESSION SUITE COUNT MISMATCH: POS=%/7, NEG=%/33', v_pos_passed, v_neg_passed;
  END IF;

  RAISE NOTICE 'ALL 40 MIGRATION 002 REGRESSION TESTS PASSED (7/7 POS + 33/33 NEG). Executing ROLLBACK...';
END $$;

ROLLBACK;
