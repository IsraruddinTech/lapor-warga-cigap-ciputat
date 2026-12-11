-- =============================================================================
-- CiGap (Ciputat Sigap) — Production PostgreSQL Schema Migration 001 (Audited)
-- Non-destructive DDL aligned 1:1 with server.ts, src/types.ts & cigap-db.json
-- Target: Managed PostgreSQL on Vercel (Neon / Supabase)
-- =============================================================================
-- Key Integrity & Privacy Guarantees:
--   1. Guest Reporting preserved: no citizen accounts/passwords required.
--   2. Anonymous/no-identity reports keep id_pelapor = NULL (no fake profiles).
--   3. Two citizens with the same name and NO phone are NEVER auto-merged;
--      matching only occurs on normalized_phone_hash (nullable UNIQUE).
--   4. Staff sessions store SHA-256 hashes (session_id_hash, csrf_token_hash),
--      never raw session cookies or raw CSRF tokens; supports both individual
--      staff accounts AND backup SUPER_ADMIN PIN sessions (nullable staff_id).
--   5. Citizen & officer photos record storage_provider, blob_pathname, and
--      is_private for authorized backend proxy streaming on private Blob/S3.
--   6. Atomic ticket_sequences prevent duplicate CPT-YYYY-NNN / PLP-YYYY-NNN
--      across concurrent Vercel serverless invocations.
-- =============================================================================

BEGIN;

-- 1. Tabel Akun Petugas Posko & Satgas Lapangan (petugas_admin / staff_users)
CREATE TABLE IF NOT EXISTS staff_users (
  id                TEXT PRIMARY KEY,
  username          TEXT NOT NULL UNIQUE,
  full_name         TEXT NOT NULL,
  role              TEXT NOT NULL CHECK (
                      role IN ('SUPER_ADMIN', 'ADMIN_POSKO', 'VERIFIKATOR', 'PETUGAS_LAPANGAN')
                    ),
  department        TEXT,
  password_hash     TEXT NOT NULL,          -- format: scrypt$<salt>$<hash>
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_staff_users_role_active
  ON staff_users (role, is_active);

-- 2. Tabel Sesi Petugas Persisten Lintas-Instance Serverless (sesi / staff_sessions)
-- Diselaraskan dengan StoredAdminSession pada server.ts
CREATE TABLE IF NOT EXISTS staff_sessions (
  session_id_hash   TEXT PRIMARY KEY,       -- SHA-256 hex dari cookie cigap_admin_session
  csrf_token_hash   TEXT NOT NULL,          -- SHA-256 hex dari CSRF token sesi
  staff_id          TEXT REFERENCES staff_users(id) ON DELETE CASCADE, -- NULL bila is_pin_session = TRUE
  actor_staff_key   TEXT NOT NULL,          -- ID akun petugas atau 'pin-super-admin'
  username          TEXT NOT NULL,
  full_name         TEXT NOT NULL,
  actor_role        TEXT NOT NULL CHECK (
                      actor_role IN ('SUPER_ADMIN', 'ADMIN_POSKO', 'VERIFIKATOR', 'PETUGAS_LAPANGAN')
                    ),
  department        TEXT,
  is_pin_session    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at        TIMESTAMPTZ NOT NULL,
  revoked_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_staff_sessions_expires
  ON staff_sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_staff_sessions_staff_id
  ON staff_sessions (staff_id);

-- 3. Tabel Data Pelapor Masyarakat (warga_pelapor)
-- Hanya diisi bila pelapor menyertakan nama nyata atau nomor kontak nyata (bukan fully_anonymous).
-- Dua warga bernama sama tanpa nomor terverifikasi TETAP mendapat baris id_pelapor berbeda.
-- normalized_phone_hash HANYA diisi untuk nomor yang telah terverifikasi WhatsApp OTP.
CREATE TABLE IF NOT EXISTS warga_pelapor (
  id_pelapor            TEXT PRIMARY KEY,   -- Contoh: PLP-2026-001
  nama_pelapor          TEXT NOT NULL,
  encrypted_phone       TEXT,               -- AES-256-GCM (enc:v1:iv:tag:cipher); dibuka role berwenang + audit log
  normalized_phone_hash TEXT UNIQUE,        -- HMAC-SHA256 E.164 (KHUSUS nomor terverifikasi OTP; NULL diperbolehkan ganda)
  phone_verified_at     TIMESTAMPTZ,        -- Terisi hanya bila kepemilikan nomor WhatsApp terverifikasi OTP
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_warga_pelapor_nama
  ON warga_pelapor (LOWER(nama_pelapor));

-- 4. Tabel Laporan Pengaduan Masyarakat (laporan)
-- Diselaraskan penuh dengan StoredReportItem & ReportItem
CREATE TABLE IF NOT EXISTS laporan (
  id_tiket                  TEXT PRIMARY KEY,              -- Contoh: CPT-2026-001 (historis dipertahankan)
  id_pelapor                TEXT REFERENCES warga_pelapor(id_pelapor) ON DELETE SET NULL,
  judul                     TEXT NOT NULL,
  deskripsi                 TEXT NOT NULL,
  kategori                  TEXT NOT NULL,
  subkategori               TEXT,
  status                    TEXT NOT NULL CHECK (
                              status IN (
                                'diterima',
                                'diverifikasi',
                                'dalam_peninjauan',
                                'diteruskan_ke_dinas',
                                'tindak_lanjut',
                                'menunggu_tindak_lanjut',
                                'selesai',
                                'ditolak'
                              )
                            ) DEFAULT 'diterima',
  prioritas                 TEXT CHECK (
                              prioritas IS NULL OR prioritas IN ('rendah', 'sedang', 'tinggi', 'darurat')
                            ),
  priority_updated_at       TEXT,
  priority_assigned_by      TEXT,
  kelurahan                 TEXT NOT NULL CHECK (
                              kelurahan IN ('Ciputat', 'Cipayung', 'Serua', 'Serua Indah', 'Sawah Baru', 'Sawah', 'Jombang')
                            ),
  lokasi_alamat             TEXT NOT NULL,
  latitude                  DOUBLE PRECISION NOT NULL,
  longitude                 DOUBLE PRECISION NOT NULL,
  nama_pelapor_tampil                 TEXT NOT NULL, -- 'Warga Anonim' jika anonymous_public atau fully_anonymous
  kontak_privat                       TEXT,          -- AES-256-GCM privat; tidak pernah diekspos publik
  is_anonim                           BOOLEAN NOT NULL DEFAULT FALSE,
  identity_mode                       TEXT NOT NULL DEFAULT 'identified' CHECK (
                                        identity_mode IN ('identified', 'anonymous_public', 'fully_anonymous')
                                      ),
  reporter_contact_verification_status TEXT NOT NULL DEFAULT 'none' CHECK (
                                        reporter_contact_verification_status IN ('none', 'unverified', 'whatsapp_otp_verified')
                                      ),
  contact_verified_at                 TIMESTAMPTZ,
  whatsapp_updates_consent            BOOLEAN NOT NULL DEFAULT FALSE, -- Opt-in terpisah dari OTP
  whatsapp_updates_consent_at         TIMESTAMPTZ,
  sumber_pengiriman                   TEXT NOT NULL DEFAULT 'portal_warga_web',
  tracking_token_hash       TEXT,                          -- SHA-256 hex dari token rahasia 1x tampil
  primary_photo_url         TEXT NOT NULL DEFAULT '',      -- URL/proxy endpoint foto utama pelapor
  resolved_photo_url        TEXT,                          -- URL/proxy endpoint foto hasil penanganan
  dinas_disposisi           TEXT,
  assigned_staff_id         TEXT REFERENCES staff_users(id) ON DELETE SET NULL,
  assigned_staff_name       TEXT,
  nama_koordinator          TEXT,
  estimated_completion_text TEXT,                          -- Label human-readable, mis. "20 November 2026"
  estimasi_selesai          DATE,                          -- ISO YYYY-MM-DD
  estimated_updated_at      TEXT,
  is_terlambat              BOOLEAN NOT NULL DEFAULT FALSE,
  alasan_terlambat          TEXT,
  alasan_penolakan          TEXT,
  catatan_publik            TEXT,
  catatan_internal          TEXT,                          -- Privat petugas, tidak pernah diekspos ke warga
  trust_index_score         INTEGER CHECK (trust_index_score BETWEEN 0 AND 100),
  verification_json         JSONB,
  priority_history_json     JSONB DEFAULT '[]'::JSONB,
  feedback_json             JSONB,
  upvotes_count             INTEGER NOT NULL DEFAULT 0,
  created_at_label          TEXT,                          -- Label WIB, mis. "15 Nov 2026, 08:30 WIB"
  updated_at_label          TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_laporan_status
  ON laporan (status);
CREATE INDEX IF NOT EXISTS idx_laporan_kelurahan
  ON laporan (kelurahan);
CREATE INDEX IF NOT EXISTS idx_laporan_pelapor
  ON laporan (id_pelapor);
CREATE INDEX IF NOT EXISTS idx_laporan_assigned_staff
  ON laporan (assigned_staff_id);
CREATE INDEX IF NOT EXISTS idx_laporan_created_at
  ON laporan (created_at DESC);

-- 5. Tabel Foto Laporan & Dokumentasi Penanganan (foto_laporan / laporan_foto)
-- Mendukung migrasi bertahap dari static/local_disk ke private Vercel Blob / S3
CREATE TABLE IF NOT EXISTS laporan_foto (
  id                TEXT PRIMARY KEY,
  id_tiket          TEXT NOT NULL REFERENCES laporan(id_tiket) ON DELETE CASCADE,
  jenis_foto        TEXT NOT NULL CHECK (jenis_foto IN ('bukti_pelapor', 'hasil_penanganan')),
  storage_provider  TEXT NOT NULL DEFAULT 'local_disk' CHECK (
                      storage_provider IN ('static_asset', 'local_disk', 'vercel_blob', 's3')
                    ),
  blob_pathname     TEXT,                   -- Path/key objek pada private Blob/S3 untuk akses proxy backend
  url               TEXT NOT NULL,          -- URL atau endpoint proxy backend (/api/media/:id)
  is_private        BOOLEAN NOT NULL DEFAULT FALSE,
  is_primary        BOOLEAN NOT NULL DEFAULT FALSE,
  mime_type         TEXT,
  size_bytes        INTEGER,
  caption           TEXT,
  uploaded_by       TEXT,
  uploaded_at_label TEXT,
  uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_laporan_foto_tiket
  ON laporan_foto (id_tiket, jenis_foto);

-- 6. Tabel Riwayat Status Laporan (riwayat_status / laporan_timeline)
CREATE TABLE IF NOT EXISTS laporan_timeline (
  id                TEXT PRIMARY KEY,
  id_tiket          TEXT NOT NULL REFERENCES laporan(id_tiket) ON DELETE CASCADE,
  status            TEXT NOT NULL,
  title             TEXT NOT NULL,
  description       TEXT NOT NULL,
  actor             TEXT NOT NULL,
  photo_url         TEXT,
  timestamp_label   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_laporan_timeline_tiket
  ON laporan_timeline (id_tiket, created_at ASC);

-- 7. Tabel Dukungan / Upvote Warga (report_supports)
CREATE TABLE IF NOT EXISTS report_supports (
  id_tiket          TEXT NOT NULL REFERENCES laporan(id_tiket) ON DELETE CASCADE,
  supporter_hash    TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (id_tiket, supporter_hash)
);

-- 8. Tabel Notifikasi In-App (notifikasi / notifications)
CREATE TABLE IF NOT EXISTS notifications (
  id                TEXT PRIMARY KEY,
  id_tiket          TEXT NOT NULL REFERENCES laporan(id_tiket) ON DELETE CASCADE,
  report_title      TEXT NOT NULL,
  status            TEXT NOT NULL,
  title             TEXT NOT NULL,
  message           TEXT NOT NULL,
  type              TEXT NOT NULL DEFAULT 'status_update',
  is_read           BOOLEAN NOT NULL DEFAULT FALSE,
  timestamp_label   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_created
  ON notifications (created_at DESC);

-- 9. Tabel Idempotency Pengiriman Laporan (anti double-submit TTL)
CREATE TABLE IF NOT EXISTS idempotency_records (
  idempotency_key   TEXT PRIMARY KEY,
  id_tiket          TEXT NOT NULL REFERENCES laporan(id_tiket) ON DELETE CASCADE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_idempotency_created
  ON idempotency_records (created_at);

-- 10. Tabel Sekuens Nomor Tiket & ID Pelapor Atomik (Anti Race-Condition Serverless)
CREATE TABLE IF NOT EXISTS ticket_sequences (
  entity_type       TEXT NOT NULL CHECK (entity_type IN ('report', 'reporter')),
  year              INTEGER NOT NULL,
  last_seq          INTEGER NOT NULL DEFAULT 0,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (entity_type, year)
);

-- 11. Tabel OTP Challenges WhatsApp Persisten (otp_challenges)
-- Tidak pernah menyimpan kode OTP mentah (hanya HMAC-SHA256 ber-secret).
-- Wajib persisten di PostgreSQL sebelum WhatsApp OTP Production diaktifkan.
CREATE TABLE IF NOT EXISTS otp_challenges (
  id                    TEXT PRIMARY KEY,
  challenge_id          TEXT NOT NULL UNIQUE,
  phone_hash            TEXT NOT NULL,          -- HMAC-SHA256 nomor E.164
  otp_hash              TEXT NOT NULL,          -- HMAC-SHA256 terikat challenge_id + phone_hash + purpose + otp
  purpose               TEXT NOT NULL CHECK (purpose IN ('report_submission', 'contact_verification')),
  expires_at            TIMESTAMPTZ NOT NULL,
  attempts              INTEGER NOT NULL DEFAULT 0,
  max_attempts          INTEGER NOT NULL DEFAULT 5,
  sent_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resend_available_at   TIMESTAMPTZ NOT NULL,
  verified_at           TIMESTAMPTZ,
  consumed_at           TIMESTAMPTZ,            -- Single-use consumption saat laporan dikirim
  grant_token_hash      TEXT,                   -- SHA-256 verification grant berumur pendek
  grant_expires_at      TIMESTAMPTZ,
  provider              TEXT NOT NULL DEFAULT 'meta_cloud_api',
  provider_message_id   TEXT,
  delivery_status       TEXT NOT NULL DEFAULT 'sent' CHECK (
                          delivery_status IN ('sent', 'delivered', 'read', 'failed', 'simulated_dev')
                        ),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone_sent
  ON otp_challenges (phone_hash, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_expires
  ON otp_challenges (expires_at);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_provider_msg
  ON otp_challenges (provider_message_id);

-- 12. Tabel Log Audit Aktivitas Petugas & OTP (audit_logs)
-- Tanpa kode OTP, tanpa token akses, tanpa nomor telepon lengkap.
CREATE TABLE IF NOT EXISTS audit_logs (
  id                TEXT PRIMARY KEY,
  actor_id          TEXT NOT NULL,
  actor_name        TEXT NOT NULL,
  actor_role        TEXT NOT NULL,
  action            TEXT NOT NULL,
  target_type       TEXT NOT NULL CHECK (target_type IN ('report', 'reporter', 'staff', 'system', 'session', 'otp')),
  target_id         TEXT,
  details           TEXT NOT NULL,
  ip_address        TEXT,
  timestamp_label   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created
  ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action
  ON audit_logs (action, created_at DESC);

-- 13. Tabel Pengaturan Sistem Posko (system_settings)
CREATE TABLE IF NOT EXISTS system_settings (
  id                          INTEGER PRIMARY KEY CHECK (id = 1),
  service_area_name           TEXT NOT NULL DEFAULT 'Kecamatan Ciputat, Kota Tangerang Selatan',
  auto_quarantine_threshold   INTEGER NOT NULL DEFAULT 40 CHECK (auto_quarantine_threshold BETWEEN 10 AND 85),
  default_sla_days            INTEGER NOT NULL DEFAULT 3 CHECK (default_sla_days BETWEEN 1 AND 60),
  allow_anonymous_contact     BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by                  TEXT NOT NULL DEFAULT 'Sistem CiGap'
);

INSERT INTO system_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 14. Tabel Metadata Objek Media Privat (media_objects)
-- Menyimpan metadata foto warga & petugas pada private Vercel Blob / S3 untuk proxy otorisasi /api/media/:id
CREATE TABLE IF NOT EXISTS media_objects (
  id                TEXT PRIMARY KEY,
  storage_provider  TEXT NOT NULL CHECK (
                      storage_provider IN ('static_asset', 'local_disk', 'vercel_blob', 's3')
                    ),
  blob_pathname     TEXT NOT NULL,
  original_url      TEXT,
  is_private        BOOLEAN NOT NULL DEFAULT TRUE,
  mime_type         TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL DEFAULT 0,
  sha256_hash       TEXT,
  kind              TEXT NOT NULL CHECK (kind IN ('bukti_pelapor', 'hasil_penanganan')),
  report_id         TEXT REFERENCES laporan(id_tiket) ON DELETE SET NULL,
  access_token_hash TEXT,
  uploaded_by       TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_media_objects_report
  ON media_objects (report_id);

-- 15. Tabel Deduplikasi Event Webhook Meta WhatsApp (webhook_events)
CREATE TABLE IF NOT EXISTS webhook_events (
  event_key         TEXT PRIMARY KEY,
  provider          TEXT NOT NULL DEFAULT 'meta_cloud_api',
  message_id        TEXT,
  delivery_status   TEXT,
  received_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_received
  ON webhook_events (received_at DESC);

-- 16. Tabel Rate Limiting Serverless Persisten (otp_rate_limits)
CREATE TABLE IF NOT EXISTS otp_rate_limits (
  rate_key          TEXT PRIMARY KEY,
  window_start      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  request_count     INTEGER NOT NULL DEFAULT 1,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_rate_limits_updated
  ON otp_rate_limits (updated_at);

-- 17. Tabel Pencatatan Versi Skema (schema_migrations)
CREATE TABLE IF NOT EXISTS schema_migrations (
  version           TEXT PRIMARY KEY,
  description       TEXT NOT NULL,
  applied_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations (version, description)
VALUES ('001_cigap_schema', 'CiGap Production PostgreSQL schema: Guest Reporting, 3-mode anonymity, WhatsApp OTP, Private Media, RBAC & Audit')
ON CONFLICT (version) DO NOTHING;

COMMIT;
