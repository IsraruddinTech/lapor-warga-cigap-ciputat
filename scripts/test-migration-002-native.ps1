#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$ProjectRoot = (Get-Location).Path,
    [string]$PgBin = 'D:\Program Files\PostgreSQL\19\bin',
    [string]$PgHost = '127.0.0.1',
    [int]$PgPort = 5432,
    [string]$PgUser = 'postgres',
    [switch]$ConfirmCreateDatabases
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# =============================================================================
# CiGap — PostgreSQL Native Clone A & Clone B Verification Runner (PS 5.1)
# STRICT LOCAL ONLY (loopback). Tidak menyentuh Neon, Vercel, atau Production.
# =============================================================================

# -----------------------------------------------------------------------------
# 0. Snapshot Environment Variables (CLONE_A_URL & CLONE_B_URL) untuk restorasi
# -----------------------------------------------------------------------------
$TrackedEnvVars = @('CLONE_A_URL', 'CLONE_B_URL')
$SavedEnv = @{}
foreach ($VarName in $TrackedEnvVars) {
    $EnvPath = "Env:$VarName"
    $Existed = Test-Path -LiteralPath $EnvPath
    $OldVal  = if ($Existed) { (Get-Item -LiteralPath $EnvPath).Value } else { $null }
    $SavedEnv[$VarName] = @{
        Existed = $Existed
        Value   = $OldVal
    }
}

$PsqlExe = Join-Path $PgBin 'psql.exe'
$PgIsReadyExe = Join-Path $PgBin 'pg_isready.exe'
$TempPassFile = $null
$SavedPgpassFile = if (Test-Path Env:PGPASSFILE) { $env:PGPASSFILE } else { $null }
$HadPgpassFile = Test-Path Env:PGPASSFILE
$RunId = [System.Guid]::NewGuid().ToString('N').Substring(0, 12)
$DbA = "cigap_a_$RunId"
$DbB = "cigap_b_$RunId"
$AdminUrl = "postgresql://${PgUser}@${PgHost}:${PgPort}/postgres?sslmode=disable"
$CloneAUrl = "postgresql://${PgUser}@${PgHost}:${PgPort}/${DbA}?sslmode=disable"
$CloneBUrl = "postgresql://${PgUser}@${PgHost}:${PgPort}/${DbB}?sslmode=disable"

function Invoke-PsqlFile {
    param(
        [Parameter(Mandatory = $true)][string]$ConnUrl,
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][string]$Label
    )
    Write-Host "  -> $Label" -ForegroundColor Cyan
    $PrevEap = $ErrorActionPreference
    try {
        # PS 5.1: psql mengirim RAISE NOTICE ke stderr; gunakan Continue sementara + cek $LASTEXITCODE
        $ErrorActionPreference = 'Continue'
        & $PsqlExe -w -X -v ON_ERROR_STOP=1 -d $ConnUrl -f $FilePath
        $ExitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $PrevEap
    }
    if ($ExitCode -ne 0) {
        throw "GAGAL pada langkah '$Label' (psql exit code: $ExitCode)."
    }
}

function Invoke-PsqlStdin {
    param(
        [Parameter(Mandatory = $true)][string]$ConnUrl,
        [Parameter(Mandatory = $true)][string]$SqlText,
        [Parameter(Mandatory = $true)][string]$Label
    )
    Write-Host "  -> $Label" -ForegroundColor Cyan
    $PrevEap = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $SqlText | & $PsqlExe -w -X -v ON_ERROR_STOP=1 -d $ConnUrl -f -
        $ExitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $PrevEap
    }
    if ($ExitCode -ne 0) {
        throw "GAGAL pada langkah '$Label' (psql exit code: $ExitCode)."
    }
}

function Invoke-PsqlScalar {
    param(
        [Parameter(Mandatory = $true)][string]$ConnUrl,
        [Parameter(Mandatory = $true)][string]$SqlText
    )
    $PrevEap = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $Out = $SqlText | & $PsqlExe -w -X -t -A -v ON_ERROR_STOP=1 -d $ConnUrl -f -
        $ExitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $PrevEap
    }
    if ($ExitCode -ne 0) {
        throw "GAGAL menjalankan query scalar psql (exit code: $ExitCode)."
    }
    if ($null -eq $Out) { return '' }
    return (($Out | Out-String).Trim())
}

# -----------------------------------------------------------------------------
# Inline SQL Blocks (Pure ASCII untuk menghindari isu encoding PS 5.1)
# -----------------------------------------------------------------------------
$SqlVerify001Catalog = @'
BEGIN;

CREATE TEMP TABLE _ref001_src_verify (
  reporter_contact_verification_status TEXT
    CONSTRAINT ref001_laporan_rcvs CHECK (
      reporter_contact_verification_status IN ('none', 'unverified', 'whatsapp_otp_verified')
    ),
  delivery_status TEXT
    CONSTRAINT ref001_otp_delivery CHECK (
      delivery_status IN ('sent', 'delivered', 'read', 'failed', 'simulated_dev')
    ),
  target_type TEXT
    CONSTRAINT ref001_audit_target CHECK (
      target_type IN ('report', 'reporter', 'staff', 'system', 'session', 'otp')
    )
) ON COMMIT DROP;

DO $$
DECLARE
  v_spec   RECORD;
  v_refdef TEXT;
  v_cnt    INTEGER;
  v_act    RECORD;
BEGIN
  FOR v_spec IN
    SELECT * FROM (VALUES
      ('laporan',        'reporter_contact_verification_status', 'laporan_reporter_contact_verification_status_check', 'ref001_laporan_rcvs'),
      ('otp_challenges', 'delivery_status',                      'otp_challenges_delivery_status_check',               'ref001_otp_delivery'),
      ('audit_logs',     'target_type',                          'audit_logs_target_type_check',                       'ref001_audit_target')
    ) AS t(tbl_name, col_name, expected_conname, ref_conname)
  LOOP
    SELECT pg_get_constraintdef(c.oid, true)
      INTO v_refdef
      FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid
     WHERE r.relname = '_ref001_src_verify'
       AND r.relnamespace = pg_my_temp_schema()
       AND c.contype = 'c'
       AND c.conname = v_spec.ref_conname;

    IF v_refdef IS NULL THEN
      RAISE EXCEPTION 'FAIL-CLOSED 001 VERIFY: canonical reference % not found', v_spec.ref_conname;
    END IF;

    SELECT COUNT(*)
      INTO v_cnt
      FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = r.relnamespace
      JOIN pg_attribute a ON a.attrelid = r.oid AND a.attnum = ANY(c.conkey)
     WHERE n.nspname = 'public'
       AND r.relname = v_spec.tbl_name
       AND c.contype = 'c'
       AND a.attname = v_spec.col_name;

    IF v_cnt <> 1 THEN
      RAISE EXCEPTION 'FAIL-CLOSED 001 VERIFY: %.% expected 1 CHECK constraint from 001, found %',
        v_spec.tbl_name, v_spec.col_name, v_cnt;
    END IF;

    SELECT c.conname,
           c.convalidated,
           pg_get_constraintdef(c.oid, true) AS condef
      INTO v_act
      FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = r.relnamespace
      JOIN pg_attribute a ON a.attrelid = r.oid AND a.attnum = ANY(c.conkey)
     WHERE n.nspname = 'public'
       AND r.relname = v_spec.tbl_name
       AND c.contype = 'c'
       AND a.attname = v_spec.col_name;

    IF v_act.conname <> v_spec.expected_conname THEN
      RAISE EXCEPTION 'FAIL-CLOSED 001 VERIFY: %.% actual CHECK name [%] != expected [%]',
        v_spec.tbl_name, v_spec.col_name, v_act.conname, v_spec.expected_conname;
    END IF;

    IF v_act.convalidated IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'FAIL-CLOSED 001 VERIFY: % is not validated', v_act.conname;
    END IF;

    IF v_act.condef IS DISTINCT FROM v_refdef THEN
      RAISE EXCEPTION 'FAIL-CLOSED 001 VERIFY: % definition mismatch. Actual=[%] Expected=[%]',
        v_act.conname, v_act.condef, v_refdef;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS 001 CATALOG VERIFY: 3/3 auto-generated CHECK names & canonical definitions match 001_cigap_schema.sql.';
END $$;

ROLLBACK;
'@

$SqlCloneAPostAssert = @'
DO $$
DECLARE
  v_mig_cnt INTEGER;
  v_cnt     INTEGER;
  v_tbl     TEXT;
BEGIN
  SELECT COUNT(*) INTO v_mig_cnt
    FROM public.schema_migrations
   WHERE version IN ('001_cigap_schema', '002_email_otp_and_notifications');

  IF v_mig_cnt <> 2 THEN
    RAISE EXCEPTION 'CLONE A ASSERT FAIL: expected 2 schema_migrations rows, found %', v_mig_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.system_settings WHERE id = 1;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'CLONE A ASSERT FAIL: expected 1 system_settings row (id=1), found %', v_cnt;
  END IF;

  FOREACH v_tbl IN ARRAY ARRAY[
    'staff_users',
    'warga_pelapor',
    'laporan',
    'notifications',
    'otp_challenges',
    'audit_logs',
    'push_subscriptions',
    'notification_deliveries',
    'email_suppression_list'
  ]
  LOOP
    EXECUTE format('SELECT COUNT(*) FROM public.%I', v_tbl) INTO v_cnt;
    IF v_cnt <> 0 THEN
      RAISE EXCEPTION 'CLONE A ASSERT FAIL: table % has % leftover rows after ROLLBACK test', v_tbl, v_cnt;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS CLONE A POST-ASSERT: 2 schema_migrations verified, 0 leftover test rows across all target tables.';
END $$;
'@

$SqlCloneBLegacySeed = @'
BEGIN;

INSERT INTO public.staff_users (id, username, full_name, role, password_hash)
VALUES ('legacy-staff-01', 'legacy_posko', 'Petugas Legacy', 'ADMIN_POSKO', 'scrypt$legacysalt$legacyhash');

INSERT INTO public.warga_pelapor (id_pelapor, nama_pelapor, encrypted_phone, normalized_phone_hash, phone_verified_at)
VALUES ('PLP-2026-901', 'Warga Legacy', 'enc:v1:iv:tag:cipher', repeat('a', 64), NOW() - INTERVAL '1 day');

INSERT INTO public.laporan (
  id_tiket, id_pelapor, judul, deskripsi, kategori, kelurahan, lokasi_alamat,
  latitude, longitude, nama_pelapor_tampil, reporter_contact_verification_status,
  contact_verified_at, assigned_staff_id
)
VALUES (
  'CPT-2026-901', 'PLP-2026-901', 'Jalan rusak legacy', 'Deskripsi laporan legacy sebelum 002',
  'Jalan & Drainase', 'Ciputat', 'Jl. Aria Putra No. 1',
  -6.3145, 106.7470, 'Warga Legacy', 'whatsapp_otp_verified',
  NOW() - INTERVAL '1 day', 'legacy-staff-01'
);

INSERT INTO public.notifications (id, id_tiket, report_title, status, title, message, type, is_read)
VALUES
  ('notif-legacy-read-01',   'CPT-2026-901', 'Jalan rusak legacy', 'diverifikasi', 'Laporan Diverifikasi', 'Status berubah (sudah dibaca)', 'status_update', TRUE),
  ('notif-legacy-unread-01', 'CPT-2026-901', 'Jalan rusak legacy', 'diterima',     'Laporan Diterima',     'Laporan masuk (belum dibaca)',  'status_update', FALSE);

-- Dua record legacy WhatsApp OTP pada skema 001 (kolom channel belum ada sebelum 002):
-- 1. cid-legacy-wa-sent     : belum diverifikasi & belum dikonsumsi (delivery_status = 'sent')
-- 2. cid-legacy-wa-consumed : sudah diverifikasi & dikonsumsi dengan grant_token_hash (delivery_status = 'delivered')
INSERT INTO public.otp_challenges (
  id, challenge_id, phone_hash, otp_hash, purpose,
  sent_at, expires_at, resend_available_at,
  verified_at, consumed_at, grant_token_hash, grant_expires_at,
  provider, delivery_status
)
VALUES
  (
    'otp-legacy-wa-sent-01',
    'cid-legacy-wa-sent',
    'legacy-wa-hash-01',
    repeat('c', 64),
    'report_submission',
    NOW(),
    NOW() + INTERVAL '5 minutes',
    NOW() + INTERVAL '60 seconds',
    NULL,
    NULL,
    NULL,
    NULL,
    'meta_cloud_api',
    'sent'
  ),
  (
    'otp-legacy-wa-consumed-02',
    'cid-legacy-wa-consumed',
    'legacy-wa-hash-02',
    repeat('d', 64),
    'contact_verification',
    NOW() - INTERVAL '2 minutes',
    NOW() + INTERVAL '3 minutes',
    NOW() - INTERVAL '1 minute',
    NOW(),
    NOW(),
    repeat('9', 64),
    NOW() + INTERVAL '15 minutes',
    'meta_cloud_api',
    'delivered'
  );

INSERT INTO public.audit_logs (id, actor_id, actor_name, actor_role, action, target_type, target_id, details)
VALUES (
  'audit-legacy-01', 'legacy-staff-01', 'Petugas Legacy', 'ADMIN_POSKO',
  'LEGACY_WHATSAPP_OTP_SENT', 'otp', 'cid-legacy-wa-sent', 'Legacy WhatsApp OTP audit entry'
);

COMMIT;
'@

$SqlCloneBPostAssert = @'
DO $$
DECLARE
  v_mig_cnt  INTEGER;
  v_cnt      INTEGER;
  v_otp_sent RECORD;
  v_otp_cons RECORD;
  v_n_read   RECORD;
  v_n_unrd   RECORD;
  v_lap      RECORD;
  v_warga    RECORD;
  v_audit    RECORD;
BEGIN
  SELECT COUNT(*) INTO v_mig_cnt
    FROM public.schema_migrations
   WHERE version IN ('001_cigap_schema', '002_email_otp_and_notifications');
  IF v_mig_cnt <> 2 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: expected 2 schema_migrations rows, found %', v_mig_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.system_settings WHERE id = 1;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: expected 1 system_settings row (id=1), found %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.staff_users;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: staff_users expected 1 legacy row, found %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.warga_pelapor;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: warga_pelapor expected 1 legacy row, found %', v_cnt;
  END IF;

  SELECT encrypted_email, normalized_email_hash, email_verified_at
    INTO v_warga
    FROM public.warga_pelapor
   WHERE id_pelapor = 'PLP-2026-901';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy warga_pelapor PLP-2026-901 not found';
  END IF;
  IF v_warga.encrypted_email IS NOT NULL
     OR v_warga.normalized_email_hash IS NOT NULL
     OR v_warga.email_verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy warga_pelapor email columns must remain NULL';
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.laporan;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: laporan expected 1 legacy row, found %', v_cnt;
  END IF;

  SELECT reporter_contact_verification_status, email_privat, email_updates_consent, push_updates_consent, email_unsubscribed_at
    INTO v_lap
    FROM public.laporan
   WHERE id_tiket = 'CPT-2026-901';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy laporan CPT-2026-901 not found';
  END IF;
  IF v_lap.reporter_contact_verification_status <> 'whatsapp_otp_verified'
     OR v_lap.email_privat IS NOT NULL
     OR v_lap.email_updates_consent IS DISTINCT FROM FALSE
     OR v_lap.push_updates_consent IS DISTINCT FROM FALSE
     OR v_lap.email_unsubscribed_at IS NOT NULL THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy laporan row mutated unexpectedly';
  END IF;

  -- Verifikasi tepat 2 legacy WhatsApp OTP
  SELECT COUNT(*) INTO v_cnt FROM public.otp_challenges;
  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: otp_challenges expected 2 legacy rows, found %', v_cnt;
  END IF;

  -- Legacy OTP #1: cid-legacy-wa-sent (belum diverifikasi & belum dikonsumsi)
  SELECT channel, phone_hash, recipient_hash, recipient_masked,
         verified_at, consumed_at, grant_token_hash, grant_expires_at, delivery_status
    INTO v_otp_sent
    FROM public.otp_challenges
   WHERE challenge_id = 'cid-legacy-wa-sent';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy otp_challenges cid-legacy-wa-sent not found';
  END IF;
  IF v_otp_sent.channel <> 'whatsapp'
     OR v_otp_sent.phone_hash <> 'legacy-wa-hash-01'
     OR v_otp_sent.recipient_hash IS DISTINCT FROM v_otp_sent.phone_hash
     OR v_otp_sent.recipient_masked IS NOT NULL
     OR v_otp_sent.verified_at IS NOT NULL
     OR v_otp_sent.consumed_at IS NOT NULL
     OR v_otp_sent.grant_token_hash IS NOT NULL
     OR v_otp_sent.grant_expires_at IS NOT NULL
     OR v_otp_sent.delivery_status <> 'sent' THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: cid-legacy-wa-sent backfill/state mismatch';
  END IF;

  -- Legacy OTP #2: cid-legacy-wa-consumed (terverifikasi & terkonsumsi dengan grant_token_hash)
  SELECT channel, phone_hash, recipient_hash, recipient_masked,
         verified_at, consumed_at, grant_token_hash, grant_expires_at, delivery_status
    INTO v_otp_cons
    FROM public.otp_challenges
   WHERE challenge_id = 'cid-legacy-wa-consumed';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy otp_challenges cid-legacy-wa-consumed not found';
  END IF;
  IF v_otp_cons.channel <> 'whatsapp'
     OR v_otp_cons.phone_hash <> 'legacy-wa-hash-02'
     OR v_otp_cons.recipient_hash IS DISTINCT FROM v_otp_cons.phone_hash
     OR v_otp_cons.recipient_masked IS NOT NULL
     OR v_otp_cons.verified_at IS NULL
     OR v_otp_cons.consumed_at IS NULL
     OR v_otp_cons.grant_token_hash IS DISTINCT FROM repeat('9', 64)
     OR v_otp_cons.grant_expires_at IS NULL
     OR v_otp_cons.grant_expires_at <= v_otp_cons.verified_at
     OR v_otp_cons.delivery_status <> 'delivered' THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: cid-legacy-wa-consumed backfill/state mismatch';
  END IF;

  -- Verifikasi tepat 2 legacy notifications
  SELECT COUNT(*) INTO v_cnt FROM public.notifications;
  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: notifications expected 2 legacy rows, found %', v_cnt;
  END IF;

  SELECT audience, target_staff_id, is_read, is_read_by_staff, staff_read_at, is_read_by_citizen, citizen_read_at
    INTO v_n_read
    FROM public.notifications
   WHERE id = 'notif-legacy-read-01';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy notification notif-legacy-read-01 not found';
  END IF;
  IF v_n_read.audience <> 'public'
     OR v_n_read.target_staff_id IS NOT NULL
     OR v_n_read.is_read IS DISTINCT FROM TRUE
     OR v_n_read.is_read_by_staff IS DISTINCT FROM TRUE
     OR v_n_read.staff_read_at IS NOT NULL
     OR v_n_read.is_read_by_citizen IS DISTINCT FROM FALSE
     OR v_n_read.citizen_read_at IS NOT NULL THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy read notification backfill mismatch (staff_read_at must stay NULL)';
  END IF;

  SELECT audience, target_staff_id, is_read, is_read_by_staff, staff_read_at, is_read_by_citizen, citizen_read_at
    INTO v_n_unrd
    FROM public.notifications
   WHERE id = 'notif-legacy-unread-01';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy notification notif-legacy-unread-01 not found';
  END IF;
  IF v_n_unrd.audience <> 'public'
     OR v_n_unrd.target_staff_id IS NOT NULL
     OR v_n_unrd.is_read IS DISTINCT FROM FALSE
     OR v_n_unrd.is_read_by_staff IS DISTINCT FROM FALSE
     OR v_n_unrd.staff_read_at IS NOT NULL
     OR v_n_unrd.is_read_by_citizen IS DISTINCT FROM FALSE
     OR v_n_unrd.citizen_read_at IS NOT NULL THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy unread notification backfill mismatch';
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.audit_logs;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: audit_logs expected 1 legacy row, found %', v_cnt;
  END IF;

  SELECT target_type, target_id
    INTO v_audit
    FROM public.audit_logs
   WHERE id = 'audit-legacy-01';
  IF NOT FOUND OR v_audit.target_type <> 'otp' OR v_audit.target_id <> 'cid-legacy-wa-sent' THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: legacy audit_logs row mismatch';
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.push_subscriptions;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: push_subscriptions expected 0 leftover rows, found %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.notification_deliveries;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: notification_deliveries expected 0 leftover rows, found %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.email_suppression_list;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'CLONE B ASSERT FAIL: email_suppression_list expected 0 leftover rows, found %', v_cnt;
  END IF;

  RAISE NOTICE 'PASS CLONE B POST-ASSERT: 2 legacy WA OTPs (cid-legacy-wa-sent & cid-legacy-wa-consumed) + 2 notifications (staff_read_at IS NULL) + warga/laporan/staff/audit verified, 0 leftover test rows.';
END $$;
'@

try {
    Write-Host '=== [1/6] FILE PATH PREFLIGHT ===' -ForegroundColor Yellow
    if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) {
        throw "PREFLIGHT GAGAL: Folder proyek tidak ditemukan: $ProjectRoot"
    }
    $ResolvedRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path

    $Sql001      = Join-Path $ResolvedRoot 'db\migrations\001_cigap_schema.sql'
    $Sql002      = Join-Path $ResolvedRoot 'db\migrations\002_email_otp_and_notifications.sql'
    $SqlRollback = Join-Path $ResolvedRoot 'db\tests\test_002_rollback.sql'

    $RequiredFiles = @(
        @{ Name = 'Migration 001'; Path = $Sql001 },
        @{ Name = 'Migration 002'; Path = $Sql002 },
        @{ Name = 'Rollback Test'; Path = $SqlRollback }
    )

    $MissingFiles = @()
    foreach ($FileSpec in $RequiredFiles) {
        if (-not (Test-Path -LiteralPath $FileSpec.Path -PathType Leaf)) {
            $MissingFiles += "$($FileSpec.Name): $($FileSpec.Path)"
        } elseif ((Get-Item -LiteralPath $FileSpec.Path).Length -le 0) {
            $MissingFiles += "$($FileSpec.Name) (file kosong): $($FileSpec.Path)"
        } else {
            Write-Host "  [OK] $($FileSpec.Name) -> $($FileSpec.Path)" -ForegroundColor Green
        }
    }

    if ($MissingFiles.Count -gt 0) {
        throw ("PREFLIGHT GAGAL sebelum pembuatan container. File wajib tidak ditemukan/kosong:`n - " + ($MissingFiles -join "`n - "))
    }

    Write-Host '=== [2/6] VERIFIKASI STATIS SUMBER 001_cigap_schema.sql (FAIL-CLOSED) ===' -ForegroundColor Yellow
    $Sql001Raw = Get-Content -LiteralPath $Sql001 -Raw -Encoding UTF8
    $Sql001Norm = $Sql001Raw -replace '\s+', ' '

    $SourceChecks001 = @(
        @{
            Label   = 'laporan_reporter_contact_verification_status_check'
            Pattern = "reporter_contact_verification_status TEXT NOT NULL DEFAULT 'none' CHECK \(\s*reporter_contact_verification_status IN \('none', 'unverified', 'whatsapp_otp_verified'\)\s*\)"
        },
        @{
            Label   = 'otp_challenges_delivery_status_check'
            Pattern = "delivery_status TEXT NOT NULL DEFAULT 'sent' CHECK \(\s*delivery_status IN \('sent', 'delivered', 'read', 'failed', 'simulated_dev'\)\s*\)"
        },
        @{
            Label   = 'audit_logs_target_type_check'
            Pattern = "target_type TEXT NOT NULL CHECK \(\s*target_type IN \('report', 'reporter', 'staff', 'system', 'session', 'otp'\)\s*\)"
        }
    )

    foreach ($Chk in $SourceChecks001) {
        if ($Sql001Norm -notmatch $Chk.Pattern) {
            throw "FAIL-CLOSED 001 SOURCE CHECK: Definisi inline CHECK untuk '$($Chk.Label)' pada $Sql001 tidak cocok dengan spesifikasi Migration 001 aktual. Hentikan proses sebelum membuat database uji."
        }
        Write-Host "  [OK] Source 001 cocok untuk auto-generated CHECK: $($Chk.Label)" -ForegroundColor Green
    }

    Write-Host "=== [3/6] PRE-RUN CHECK (PostgreSQL Native, $PgHost`:$PgPort) ===" -ForegroundColor Yellow
    if (-not (Test-Path -LiteralPath $PsqlExe -PathType Leaf)) {
        throw "PRE-RUN CHECK GAGAL: psql.exe tidak ditemukan: $PsqlExe"
    }
    if (-not (Test-Path -LiteralPath $PgIsReadyExe -PathType Leaf)) {
        throw "PRE-RUN CHECK GAGAL: pg_isready.exe tidak ditemukan: $PgIsReadyExe"
    }
    if ($PgHost -ne '127.0.0.1' -and $PgHost -ne 'localhost') {
        throw "LOCAL-ONLY GUARD GAGAL: host harus 127.0.0.1 atau localhost, bukan $PgHost"
    }
    $ReadyProbe = & $PgIsReadyExe -h $PgHost -p $PgPort -U $PgUser -d postgres 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "PRE-RUN CHECK GAGAL: PostgreSQL Native tidak siap pada ${PgHost}:$PgPort. $ReadyProbe"
    }
    Write-Host "  [OK] PostgreSQL Native menerima koneksi di ${PgHost}:$PgPort" -ForegroundColor Green
    Write-Host "  [OK] psql: $PsqlExe" -ForegroundColor Green

    if (-not $ConfirmCreateDatabases) {
        throw "SAFETY STOP: belum ada database dibuat. Nama target pada eksekusi ini: $DbA dan $DbB. Jalankan ulang dengan -ConfirmCreateDatabases jika setuju membuat keduanya."
    }

    # Password diminta secara interaktif; tidak disimpan dalam skrip/argumen command line.
    $SecurePgPassword = Read-Host "Masukkan password PostgreSQL untuk role '$PgUser' (tidak akan ditampilkan)" -AsSecureString
    $Bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePgPassword)
    try {
        $PlainPgPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Bstr)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)
        $SecurePgPassword.Dispose()
    }
    # PGPASSFILE sementara agar psql -w dapat berjalan non-interaktif. File dihapus saat finally.
    $TempPassFile = Join-Path ([System.IO.Path]::GetTempPath()) ("cigap-pgpass-" + $RunId)
    if ($PlainPgPassword -match '[\r\n]') { throw 'Password tidak boleh mengandung baris baru.' }
    $EscapedPassword = $PlainPgPassword.Replace('\', '\\').Replace(':', '\:')
    [System.IO.File]::WriteAllText($TempPassFile, "$PgHost`:$PgPort`:*`:$PgUser`:$EscapedPassword`r`n", [System.Text.Encoding]::ASCII)
    $PlainPgPassword = $null
    try {
        $Acl = New-Object System.Security.AccessControl.FileSecurity
        $Identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
        $Acl.SetOwner([System.Security.Principal.NTAccount]::new($Identity))
        $Acl.SetAccessRuleProtection($true, $false)
        $Rule = New-Object System.Security.AccessControl.FileSystemAccessRule($Identity, 'FullControl', 'Allow')
        $Acl.AddAccessRule($Rule)
        Set-Acl -LiteralPath $TempPassFile -AclObject $Acl
    } catch {
        Remove-Item -LiteralPath $TempPassFile -Force -ErrorAction SilentlyContinue
        $TempPassFile = $null
        throw "GAGAL mengamankan file kredensial sementara: $($_.Exception.Message)"
    }
    $env:PGPASSFILE = $TempPassFile

    # Guardrail: URL harus loopback dan port native yang telah diperiksa.
    foreach ($CheckUrl in @($AdminUrl, $CloneAUrl, $CloneBUrl)) {
        $ParsedUri = [System.Uri]$CheckUrl
        if (($ParsedUri.Host -ne '127.0.0.1' -and $ParsedUri.Host -ne 'localhost') -or $ParsedUri.Port -ne $PgPort) {
            throw "LOCAL-ONLY GUARD GAGAL: URL bukan loopback ${PgHost}:$PgPort."
        }
    }

    # Pastikan autentikasi berhasil dan target unik belum ada.
    $ServerIdentity = Invoke-PsqlScalar -ConnUrl $AdminUrl -SqlText "SELECT current_user || '|' || inet_server_addr()::text || '|' || inet_server_port()::text;"
    if ([string]::IsNullOrWhiteSpace($ServerIdentity)) {
        throw 'PRE-RUN CHECK GAGAL: autentikasi PostgreSQL tidak menghasilkan identitas server.'
    }
    Write-Host "  [OK] Koneksi terautentikasi: $ServerIdentity" -ForegroundColor Green
    $ExistingDbs = Invoke-PsqlScalar -ConnUrl $AdminUrl -SqlText "SELECT COUNT(*) FROM pg_database WHERE datname IN ('$DbA', '$DbB');"
    if ($ExistingDbs -ne '0') {
        throw "ANTI-OVERWRITE GAGAL: Database target $DbA/$DbB sudah ada ($ExistingDbs)."
    }
    Write-Host "  [OK] Nama database baru lolos anti-overwrite: $DbA dan $DbB" -ForegroundColor Green

    Write-Host '=== [4/6] CREATE TWO ISOLATED LOCAL TEST DATABASES ===' -ForegroundColor Yellow
    Invoke-PsqlStdin -ConnUrl $AdminUrl -SqlText "CREATE DATABASE `"$DbA`";" -Label "CREATE DATABASE $DbA"
    Invoke-PsqlStdin -ConnUrl $AdminUrl -SqlText "CREATE DATABASE `"$DbB`";" -Label "CREATE DATABASE $DbB"

    # Set env sementara untuk kompatibilitas skrip/sesi uji (dipulihkan penuh di finally)
    $env:CLONE_A_URL = $CloneAUrl
    $env:CLONE_B_URL = $CloneBUrl

    Write-Host '=== [5/6] SKENARIO CLONE A (Fresh 001 -> Verify 001 -> 002 x2 -> 40 Tests ROLLBACK -> Post-Assert) ===' -ForegroundColor Yellow
    Invoke-PsqlFile  -ConnUrl $env:CLONE_A_URL -FilePath $Sql001              -Label 'Clone A: Apply 001_cigap_schema.sql'
    Invoke-PsqlStdin -ConnUrl $env:CLONE_A_URL -SqlText  $SqlVerify001Catalog -Label 'Clone A: Fail-closed 001 CHECK provenance verify'
    Invoke-PsqlFile  -ConnUrl $env:CLONE_A_URL -FilePath $Sql002              -Label 'Clone A: Apply 002_email_otp_and_notifications.sql (Run #1)'
    Invoke-PsqlFile  -ConnUrl $env:CLONE_A_URL -FilePath $Sql002              -Label 'Clone A: Re-apply 002_email_otp_and_notifications.sql (Run #2 Idempotency)'
    Invoke-PsqlFile  -ConnUrl $env:CLONE_A_URL -FilePath $SqlRollback         -Label 'Clone A: Run test_002_rollback.sql (7 POS + 33 NEG = 40 Tests, ROLLBACK)'
    Invoke-PsqlStdin -ConnUrl $env:CLONE_A_URL -SqlText  $SqlCloneAPostAssert -Label 'Clone A: Automated Post-Test Assertion'

    Write-Host '=== [6/6] SKENARIO CLONE B (001 -> Verify 001 -> Legacy Seed [2 WA OTP] -> 002 x2 -> 40 Tests ROLLBACK -> Post-Assert) ===' -ForegroundColor Yellow
    Invoke-PsqlFile  -ConnUrl $env:CLONE_B_URL -FilePath $Sql001              -Label 'Clone B: Apply 001_cigap_schema.sql'
    Invoke-PsqlStdin -ConnUrl $env:CLONE_B_URL -SqlText  $SqlVerify001Catalog -Label 'Clone B: Fail-closed 001 CHECK provenance verify'
    Invoke-PsqlStdin -ConnUrl $env:CLONE_B_URL -SqlText  $SqlCloneBLegacySeed -Label 'Clone B: Seed legacy 001 data (2 WA OTPs: sent & consumed + 2 Notifs + Laporan)'
    Invoke-PsqlFile  -ConnUrl $env:CLONE_B_URL -FilePath $Sql002              -Label 'Clone B: Apply 002_email_otp_and_notifications.sql (Run #1 + Backfill)'
    Invoke-PsqlFile  -ConnUrl $env:CLONE_B_URL -FilePath $Sql002              -Label 'Clone B: Re-apply 002_email_otp_and_notifications.sql (Run #2 Idempotency)'
    Invoke-PsqlFile  -ConnUrl $env:CLONE_B_URL -FilePath $SqlRollback         -Label 'Clone B: Run test_002_rollback.sql (7 POS + 33 NEG = 40 Tests, ROLLBACK)'
    Invoke-PsqlStdin -ConnUrl $env:CLONE_B_URL -SqlText  $SqlCloneBPostAssert -Label 'Clone B: Automated Post-Test Assertion'

    Write-Host ''
    Write-Host '=============================================================================' -ForegroundColor Green
    Write-Host 'SELURUH VERIFIKASI LOKAL CLONE A & CLONE B SELESAI TANPA ERROR (EXIT 0).' -ForegroundColor Green
    Write-Host '=============================================================================' -ForegroundColor Green
}
finally {
    Write-Host '=== CLEANUP & ENVIRONMENT RESTORATION ===' -ForegroundColor DarkGray

    # Hapus hanya file kredensial sementara; database test dipertahankan untuk inspeksi.
    if (-not [string]::IsNullOrWhiteSpace($TempPassFile) -and (Test-Path -LiteralPath $TempPassFile)) {
        Remove-Item -LiteralPath $TempPassFile -Force -ErrorAction SilentlyContinue
        Write-Host '  [OK] File kredensial sementara dihapus.' -ForegroundColor DarkGray
    }
    if ($HadPgpassFile) {
        $env:PGPASSFILE = $SavedPgpassFile
    } elseif (Test-Path Env:PGPASSFILE) {
        Remove-Item Env:PGPASSFILE -ErrorAction SilentlyContinue
    }
    Write-Host "  [INFO] Database uji dipertahankan (tidak dihapus): $DbA dan $DbB" -ForegroundColor DarkGray

    # Pulihkan CLONE_A_URL & CLONE_B_URL persis seperti kondisi awal pengguna
    foreach ($VarName in $TrackedEnvVars) {
        if ($SavedEnv.ContainsKey($VarName)) {
            $EnvPath = "Env:$VarName"
            if ($SavedEnv[$VarName].Existed) {
                Set-Item -LiteralPath $EnvPath -Value $SavedEnv[$VarName].Value
            } elseif (Test-Path -LiteralPath $EnvPath) {
                Remove-Item -LiteralPath $EnvPath -ErrorAction SilentlyContinue
            }
        }
    }
    Write-Host '  [OK] Environment variables CLONE_A_URL & CLONE_B_URL dipulihkan ke kondisi semula.' -ForegroundColor DarkGray
}
