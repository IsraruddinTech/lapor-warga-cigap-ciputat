# Audit Kesiapan Production & Rencana Migrasi Database CiGap (PostgreSQL + Private Blob/S3)

Dokumen ini berisi hasil audit menyeluruh terhadap kondisi penyimpanan CiGap saat ini serta rencana migrasi non-destruktif menuju **Managed PostgreSQL (Neon / Supabase)** dan **Vercel Blob / S3-Compatible Object Storage** pada lingkungan Production Vercel.

> **Status Eksekusi Saat Ini:** Tahap Implementasi & Kesiapan Staging Selesai. **Belum ada perubahan Production yang dijalankan**, berkas `data/cigap-db.json` dan foto lokal tetap utuh, dan seluruh 7 laporan historis (`CPT-2026-001` s.d. `CPT-2026-007`) tidak diubah.

---

## 1. Audit Kondisi Penyimpanan Saat Ini

| Komponen | Lokasi Lokal Saat Ini | Lokasi Vercel Saat Ini | Persisten Lintas Instance / Redeploy? |
| :--- | :--- | :--- | :--- |
| Basis data utama (`reports`, `reporters`, `staffUsers`, `auditLogs`, `notifications`, `supports`, `systemSettings`, `idempotencyRecords`, sequence) | `data/cigap-db.json` | `/tmp/cigap-data/cigap-db.json` | **TIDAK** (`/tmp` bersifat ephemeral pada Vercel Serverless) |
| Sesi petugas (`StoredAdminSession`) | `data/cigap-sessions.json` + memori proses | `/tmp/cigap-data/cigap-sessions.json` + memori proses | **TIDAK** (setiap instance serverless memiliki memori & `/tmp` terpisah) |
| Foto unggahan warga & hasil petugas | `data/uploads/` (disajikan di `/uploads/...`) | `/tmp/cigap-data/uploads/` | **TIDAK** (hilang saat cold start / redeploy) |
| Foto sampel awal (`CPT-2026-001`..`005`) | `public/assets/images/*.jpg` | Static bundle CDN Vercel | **YA** (aset statis dalam deployment) |

---

## 2. Daftar Perubahan Skema yang Dibutuhkan (Diselaraskan di `db/migrations/001_cigap_schema.sql`)

Hasil perbandingan langsung antara `server.ts`, `src/types.ts`, `data/cigap-db.json`, dan skema SQL sebelumnya menemukan 6 penyesuaian wajib yang kini telah diselaraskan pada `db/migrations/001_cigap_schema.sql`:

1. **`staff_sessions` (Persistensi Sesi Serverless):**
   - Menyimpan `session_id_hash` (PK) dan `csrf_token_hash` (SHA-256 hex, bukan token mentah) agar identik dengan `StoredAdminSession` pada `server.ts`.
   - Menjadikan `staff_id` nullable (`REFERENCES staff_users(id)`) + menambahkan `actor_staff_key`, `username`, `full_name`, `department`, `is_pin_session` sehingga sesi akun individual maupun sesi cadangan PIN (`pin-super-admin`) sama-sama persisten lintas instance Vercel.
2. **`warga_pelapor` (Anti Salah-Gabung Warga Bernama Sama):**
   - Menggunakan `normalized_phone_hash TEXT UNIQUE` (nullable). Dua warga bernama sama tanpa nomor kontak **tidak pernah digabung otomatis** dan masing-masing menerima `id_pelapor` unik (`PLP-YYYY-NNN`).
3. **`laporan` (Penyelarasan Field Lengkap):**
   - Menambahkan kolom `primary_photo_url`, `resolved_photo_url`, `priority_updated_at`, `priority_assigned_by`, `assigned_staff_name`, `estimated_completion_text`, `estimated_updated_at`, `created_at_label`, `updated_at_label`, serta menyamakan default `sumber_pengiriman = 'portal_warga_web'`.
4. **`laporan_foto` (Dukungan Private Storage + Proxy Otorisasi):**
   - Menambahkan `storage_provider` (`static_asset`, `local_disk`, `vercel_blob`, `s3`), `blob_pathname`, `is_private`, `is_primary`, `mime_type`, `size_bytes`, dan `uploaded_at_label`.
5. **`idempotency_records` & `ticket_sequences` (Anti Race-Condition Serverless):**
   - Tabel `idempotency_records` (TTL 10 menit) dan `ticket_sequences (entity_type, year, last_seq)` menggantikan `lastSequenceByYear` / `lastReporterSeqByYear` di JSON agar penerbitan `CPT-YYYY-NNN` dan `PLP-YYYY-NNN` atomik di PostgreSQL (`INSERT ... ON CONFLICT DO UPDATE RETURNING last_seq`).
6. **`system_settings`:**
   - Menyamakan default `auto_quarantine_threshold = 40` agar cocok dengan `DEFAULT_SYSTEM_SETTINGS` di `server.ts`.

---

## 3. Pemetaan JSON (`data/cigap-db.json` & `cigap-sessions.json`) ke PostgreSQL

| Sumber JSON | Tabel PostgreSQL | Pemetaan Kunci & Relasi |
| :--- | :--- | :--- |
| `reporters[]` | `warga_pelapor` | `id_pelapor` (PK, mempertahankan `PLP-2026-001`..`005`), `nama_pelapor`, `no_telepon`, `normalized_phone_hash`, `created_at`, `updated_at` |
| `staffUsers[]` | `staff_users` | `id` (PK), `username` (UNIQUE), `full_name`, `role`, `department`, `password_hash` (`scrypt$...` dipertahankan apa adanya), `is_active`, `last_login_at` |
| `reports[]` | `laporan` | `id` → `id_tiket` (PK, mempertahankan `CPT-2026-001`..`007`), `reporterId` → `id_pelapor` (FK nullable), `upvotes` → `upvotes_count`, `trackingTokenHash` → `tracking_token_hash`, `adminNotes` → `catatan_publik`, `internalNotes` → `catatan_internal`, `verification` → `verification_json`, `priorityHistory` → `priority_history_json`, `feedback` → `feedback_json` |
| `reports[].photos[]` & `resolvedPhotoUrl` | `laporan_foto` | Tiap foto pelapor masuk dengan `jenis_foto = 'bukti_pelapor'`; `resolvedPhotoUrl` masuk dengan `jenis_foto = 'hasil_penanganan'`, terkait via `id_tiket` |
| `reports[].timeline[]` | `laporan_timeline` | `id` (PK), `id_tiket` (FK), `status`, `title`, `description`, `actor`, `photo_url`, `timestamp_label`, `created_at` |
| `supports[]` | `report_supports` | `(reportId, supporterHash)` → PK komposit `(id_tiket, supporter_hash)` |
| `notifications[]` | `notifications` | `id` (PK), `reportId` → `id_tiket` (FK), `report_title`, `status`, `title`, `message`, `type`, `is_read`, `timestamp_label`, `created_at` |
| `auditLogs[]` | `audit_logs` | `id` (PK), `actorId`, `actorName`, `actorRole`, `action`, `targetType`, `targetId`, `details`, `ip`, `timestamp_label`, `created_at` |
| `idempotencyRecords[]` | `idempotency_records` | `key` → `idempotency_key` (PK), `reportId` → `id_tiket` (FK), `createdAtMs` → `created_at` |
| `lastSequenceByYear` & `lastReporterSeqByYear` | `ticket_sequences` | `('report', 2026, max_seq)` & `('reporter', 2026, max_seq)` |
| `systemSettings` | `system_settings` | Baris tunggal `id = 1` |
| `cigap-sessions.json` (`sessions[]`) | `staff_sessions` | `sessionIdHash` → `session_id_hash` (PK), `csrfTokenHash` → `csrf_token_hash`, `staffId`, `role`, `isPinSession`, `expiresAtMs` → `expires_at` |

---

## 4. Pemetaan File Upload ke Object Storage (Vercel Blob / S3) & Akses Privat

| Sumber Foto | Kategori | Kebijakan Akses & Path Target |
| :--- | :--- | :--- |
| `public/assets/images/*.jpg` (foto 7 sampel awal) | `static_asset` | Tetap di `public/assets/images/` (`storage_provider = 'static_asset'`, `is_private = FALSE`). |
| `POST /api/uploads` (foto bukti pelapor baru) | `bukti_pelapor` | Disimpan di **private Blob/S3** dengan pathname `cigap/evidence/<YYYY>/<id_tiket_or_pending>/<uuid>.<ext>` (`is_private = TRUE`). Akses melalui endpoint proxy backend `GET /api/media/:photoId` yang memverifikasi: (a) petugas terautentikasi sesuai RBAC (`PETUGAS_LAPANGAN` hanya untuk laporan tugasnya), atau (b) warga dengan status publik laporan yang diizinkan (bukan laporan karantina/ditolak dan bukan foto ditandai sensitif). |
| `POST /api/admin/uploads` (foto hasil penanganan petugas) | `hasil_penanganan` | Disimpan di Blob/S3 dengan pathname `cigap/resolved/<YYYY>/<id_tiket>/<uuid>.<ext>`. Ditampilkan di pelacakan publik hanya bila status laporan sudah dipublikasikan dan bukan dokumentasi internal. |
| File lama di `data/uploads/*` (bila ada saat migrasi) | `bukti_pelapor` / `hasil_penanganan` | Diunggah ke Blob/S3 melalui skrip migrasi non-destruktif; baris `laporan_foto` diperbarui ke `storage_provider = 'vercel_blob'` setelah checksum/HTTP check berhasil. **Berkas lokal lama tidak dihapus sebelum seluruh URL baru terverifikasi 100%.** |

---

## 5. Environment Variables Kanonis (Vercel Staging & Production)

Satu fungsi hanya memiliki **satu nama variabel kanonis** (tidak ada duplikasi seperti `CIGAP_ADMIN_PIN` atau `DATABASE_DIRECT_URL`). Verifikasi OTP kini menggunakan **Email OTP** secara eksklusif (variabel `WHATSAPP_*` dan `META_GRAPH_API_VERSION` tidak lagi digunakan):

| Variabel Kanonis | Wajib? | Fungsi | Catatan Keamanan |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Wajib | Pooled PostgreSQL connection string (Neon / Supabase) untuk runtime Serverless | Server-side only, jangan pernah diawali `VITE_` |
| `DATABASE_URL_UNPOOLED` | Wajib | Direct/unpooled PostgreSQL URL khusus DDL & skrip migrasi | Server-side only |
| `CIGAP_STORAGE_DRIVER` | Wajib | Nilai: `json` (dev lokal) atau `postgres` (Staging/Production) | Memungkinkan rollback instan |
| `CIGAP_MEDIA_DRIVER` | Wajib | Driver penyimpanan foto privat: `vercel_blob` atau `s3` | Server-side only |
| `BLOB_READ_WRITE_TOKEN` | Wajib (jika `vercel_blob`) | Token Private Store Vercel Blob | Server-side only |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Wajib (jika `s3`) | Kredensial bucket privat S3-compatible (R2/S3/MinIO) | Server-side only |
| `EMAIL_OTP_PROVIDER` | Wajib | Nilai kanonis tunggal: `gmail_smtp` (mode simulasi dan provider lama telah dihapus sepenuhnya) | Server-side only |
| `GMAIL_SMTP_HOST` | Wajib | Host SMTP Gmail: `smtp.gmail.com` | Server-side only |
| `GMAIL_SMTP_PORT` | Wajib | Port SMTPS Gmail: `465` | Server-side only |
| `GMAIL_SMTP_SECURE` | Wajib | Wajib `true` (TLS langsung pada port 465) | Server-side only |
| `GMAIL_SMTP_USER` | Wajib | Alamat akun Gmail khusus aplikasi CiGap (juga dipakai sebagai pengirim `CiGap <email>`) | Server-side only |
| `GMAIL_SMTP_APP_PASSWORD` | Wajib | Google App Password 16 karakter milik akun Gmail khusus CiGap | Server-side only, jangan pernah disimpan di source/GitHub/log |
| `CIGAP_EMAIL_ENCRYPTION_KEY` | Wajib | Kunci acak ≥ 32 karakter terpisah untuk enkripsi AES-256-GCM alamat email pelapor | Wajib berbeda dari `OTP_HASH_SECRET` dan `CIGAP_PHONE_ENCRYPTION_KEY` |
| `OTP_HASH_SECRET` | Wajib | Kunci acak ≥ 32 karakter (`openssl rand -hex 32`) untuk HMAC Email OTP & grant verifikasi | Server-side only |
| `CIGAP_PHONE_ENCRYPTION_KEY` | Wajib | Kunci acak ≥ 32 karakter terpisah untuk enkripsi AES-256-GCM kontak telepon warga | Wajib berbeda dari `OTP_HASH_SECRET` |
| `CIGAP_ADMIN_PASSCODE` | Opsional (cadangan) | PIN cadangan `SUPER_ADMIN` (opsional: `CIGAP_ADMIN_BACKUP_PASSCODE`) | Jangan gunakan `CIGAP_ADMIN_PIN`; akun petugas individual tetap utama |
| `VITE_CIGAP_OFFICIAL_WHATSAPP` | Opsional | Nomor WhatsApp tujuan resmi untuk berbagi konfirmasi laporan manual (`wa.me`) | Publik client-side; kosongkan agar warga memilih kontak sendiri |
| `NODE_ENV` | Otomatis di Vercel | `production` (memblokir `POST /api/reports/reset` pada runtime cloud) | Jangan aktifkan `CIGAP_ALLOW_SAMPLE_RESET` di Production |

---

## 6. Urutan Backup & Migrasi Non-Destruktif

1. **Tahap 0 — Freeze & Backup Penuh (Zero Data Loss):**
   - Jalankan `npm run backup:legacy` untuk menyalin `data/cigap-db.json`, `data/cigap-sessions.json`, dan `data/uploads/` ke arsip backup bertanggal dengan checksum `sha256`.
2. **Tahap 1 — Provisioning & DDL Schema (Staging terlebih dahulu):**
   - Hubungkan database Neon/Supabase ke Vercel Staging (`DATABASE_URL` + `DATABASE_URL_UNPOOLED`), jalankan `npm run migrate:dry-run`, lalu jalankan `npm run migrate:staging` (menerapkan `db/migrations/001_cigap_schema.sql` dan mengimpor data historis secara idempoten).
3. **Tahap 2 — Implementasi Repository Adapter (`StorageAdapter`: JSON vs PostgreSQL) + Private Media Proxy (`/api/media/:photoId`):**
   - Pertahankan seluruh kontrak API, format cookie `HttpOnly; Secure`, CSRF token, dan matriks RBAC 4 role yang sudah berjalan tanpa mengubah autentikasi secara destruktif.
   - Ganti `loadSessionsFromDisk` / `saveSessionsAtomic` dengan query ke tabel `staff_sessions` saat `CIGAP_STORAGE_DRIVER=postgres`.
4. **Tahap 3 — Skrip Migrasi Idempoten (`scripts/migrate-json-to-postgres.ts`):**
   - Baca backup JSON, sisipkan data menggunakan `INSERT ... ON CONFLICT DO NOTHING` secara berurutan: `staff_users` → `warga_pelapor` → `laporan` → `laporan_foto` → `laporan_timeline` → `report_supports` → `notifications` → `audit_logs` → `ticket_sequences` → `system_settings`.
   - Unggah berkas `data/uploads/*` ke Blob/S3 dan verifikasi status baca masing-masing objek.
5. **Tahap 4 — Verifikasi End-to-End di Staging (15 Skenario + Redeploy Test):**
   - Uji kirim laporan warga (anonim, identitas, kontak), uji dua warga bernama sama tidak digabung, uji RBAC 4 role, uji foto privat & publik, lalu lakukan **redeploy Vercel Staging** dan pastikan seluruh data, sesi, audit log, dan foto tetap utuh.
6. **Tahap 5 — Cutover Production Terkontrol:**
   - Jalankan langkah 1–4 pada database Production, pasang `CIGAP_STORAGE_DRIVER=postgres`, lakukan smoke test non-destruktif, dan pantau log selama 24 jam sebelum mengarsipkan berkas JSON lokal (jangan hapus backup).

---

## 7. Risiko & Rencana Rollback

| Risiko | Mitigasi | Rencana Rollback |
| :--- | :--- | :--- |
| Koneksi pool habis pada Vercel Serverless | Gunakan Neon/Supabase pooled `DATABASE_URL` (`pgbouncer` / Neon HTTP/serverless driver) dengan `max: 5` per instance | Kembalikan `CIGAP_STORAGE_DRIVER=json` dan redeploy revision Vercel sebelumnya (zero data loss pada backup JSON) |
| Konflik nomor tiket paralel (`CPT-YYYY-NNN`) | Gunakan `INSERT ... ON CONFLICT (entity_type, year) DO UPDATE SET last_seq = ticket_sequences.last_seq + 1 RETURNING last_seq` dalam transaksi | Validasi sekuens terhadap `MAX(id_tiket)` saat startup/migrasi |
| Foto lama tidak terbuka pasca migrasi Blob | Simpan `storage_provider` per baris di `laporan_foto`; fallback ke `static_asset` untuk `/assets/images/*` dan pertahankan file lama sampai seluruh URL Blob terverifikasi HTTP 200 | Arahkan kembali resolver media ke berkas backup/local sementara |
| Sesi petugas terputus saat cutover | Migrasikan baris `staff_sessions` aktif yang belum kadaluarsa dari `cigap-sessions.json` | Petugas cukup login ulang menggunakan akun individual (`staff_users` sudah termigrasi dengan hash `scrypt` yang sama) |
| Penghapusan data operasional akibat tombol Reset | Tombol Reset Sampel telah dihapus dari halaman operasional dan `POST /api/reports/reset` diblokir keras (403) di Production | Restore instan dari snapshot PITR Neon/Supabase atau backup JSON |

---

## 8. Estimasi Pekerjaan per Tahap

| Tahap | Ruang Lingkup | Estimasi |
| :--- | :--- | :--- |
| **Tahap 1** | Provisioning Neon/Supabase + Vercel Blob, pasang env vars Staging, jalankan DDL `001_cigap_schema.sql` | 0,5 hari |
| **Tahap 2** | Implementasi `PostgresStorageAdapter` (laporan, pelapor, petugas, sesi, audit, notifikasi, dukungan, sekuens atomik) | 1,5 – 2 hari |
| **Tahap 3** | Implementasi integrasi private Blob/S3 + proxy otorisasi `/api/media/:photoId` | 0,5 – 1 hari |
| **Tahap 4** | Pembuatan & pengujian skrip migrasi idempoten + backup checksum + 15 uji E2E Staging (termasuk uji redeploy) | 1 hari |
| **Tahap 5** | Cutover Production, verifikasi pasca-migrasi, dan pemantauan 24 jam | 0,5 hari |
| **Total** | **Kesiapan Penuh Production Vercel (PostgreSQL + Private Blob)** | **± 4 – 5 hari kerja** |

---

## 9. Kesiapan Email OTP (Gmail SMTP), WhatsApp Report Sharing, & Kebijakan 3 Mode Identitas

### 9.1 Tiga Mode Identitas Guest Reporting (Tanpa Akun Warga)
1. **`identified` (Lapor dengan Identitas)**: nama, email, & nomor kontak opsional; verifikasi identitas berbasis OTP menggunakan **Email OTP** sebagai satu-satunya metode OTP.
2. **`anonymous_public` (Rahasiakan Identitas dari Publik)**: tampilan publik & pelacakan selalu **`Warga Anonim`**; kontak privat tetap terenkripsi (`encrypted_phone` & `email_privat` AES-256-GCM) dan hanya dapat dibuka oleh `SUPER_ADMIN` / `ADMIN_POSKO` dengan alasan yang tercatat di `audit_logs`.
3. **`fully_anonymous` (Lapor Tanpa Identitas)**: nama, email, & kontak tidak dikumpulkan, tidak perlu OTP, `id_pelapor = NULL`, tidak pernah membuat profil palsu; warga tetap menerima Nomor Tiket & Token Pelacakan Rahasia.

### 9.2 Prasyarat Wajib Aktivasi Email OTP Sungguhan (Gmail SMTP Only)
Mode simulasi Email OTP dan provider lama telah dihapus sepenuhnya. Sistem hanya memiliki dua mode runtime: `real_gmail_smtp` dan `unconfigured_blocked`. Email OTP sungguhan **tidak pernah aktif** (selalu fail-closed HTTP 503) apabila salah satu prasyarat berikut belum dipenuhi:
- `EMAIL_OTP_PROVIDER=gmail_smtp`
- `GMAIL_SMTP_HOST=smtp.gmail.com`, `GMAIL_SMTP_PORT=465`, `GMAIL_SMTP_SECURE=true`
- `GMAIL_SMTP_USER` (alamat Gmail khusus aplikasi CiGap) & `GMAIL_SMTP_APP_PASSWORD` (Google App Password 16 karakter; spasi pemisah dinormalisasi otomatis di backend, hanya di server env)
- `OTP_HASH_SECRET` (minimal 32 karakter acak), `CIGAP_EMAIL_ENCRYPTION_KEY` (minimal 32 karakter acak terpisah), & `CIGAP_PHONE_ENCRYPTION_KEY` (minimal 32 karakter acak terpisah)
- **Penyimpanan `otp_challenges` & `otp_rate_limits` persisten di PostgreSQL aktif** (`DATABASE_URL` + `CIGAP_STORAGE_DRIVER=postgres`) agar rate-limit, cooldown, single-use, dan replay protection konsisten lintas-instance serverless.
- **Migrasi 003 (Final Gmail SMTP Only)**: Jalankan `db/migrations/003_gmail_smtp_email_otp_provider.sql` pada Neon Staging terlebih dahulu (kemudian Production saat cutover) setelah Migration 002 agar `otp_challenges.chk_otp_challenges_email_provider` dan `notification_deliveries.chk_notification_deliveries_channel_provider_sub` mengunci kanal `email` secara eksklusif ke `provider = 'gmail_smtp'` (tanpa mengizinkan `resend` maupun `simulated_dev`, dengan `push_subscription_id IS NULL` pada `notification_deliveries`, sambil mempertahankan `web_push`/`'fcm'`, tanpa mengubah Migration 001/002).

### 9.3 WhatsApp Report Sharing (Manual Client-Side) & Retensi Non-Destruktif Database
- WhatsApp OTP dan seluruh integrasi Meta WhatsApp Cloud API/Webhook telah dihapus.
- WhatsApp tetap digunakan di sisi klien (`wa.me` + `encodeURIComponent`) untuk membagikan format konfirmasi laporan aktual setelah laporan benar-benar tersimpan dan nomor tiket CPT diterbitkan; pengguna meninjau pesan dan menekan tombol kirim secara manual.
- **Catatan Database (Non-Destruktif)**: Tabel `otp_challenges` tetap digunakan oleh Email OTP (dengan kolom `channel = 'email'` dari Migration 002) dan tetap menyimpan riwayat historis secara non-destruktif. Baris/nilai historis `whatsapp_otp_verified` tidak dihapus agar riwayat pelapor lama tetap utuh.

---

## 10. Perintah Operasional & Checklist Manual Pengguna (Tahap 1–6)

### 10.1 Perintah CLI yang Sudah Siap Dijalankan
```bash
# 1. Backup non-destruktif JSON + sesi + uploads dengan checksum SHA-256
npm run backup:legacy

# 2. Simulasi migrasi JSON -> PostgreSQL (tanpa mengubah DB)
npm run migrate:dry-run

# 3. Terapkan skema tabel + migrasi idempoten ke Staging PostgreSQL
# (membutuhkan DATABASE_URL_UNPOOLED Staging)
npm run migrate:staging

# 4. Simulasi migrasi foto ke Private Vercel Blob / S3
npm run migrate:photos:dry-run

# 5. Jalankan Production Preflight Checker dari terminal
npm run preflight:cli
# (atau cek dari Posko -> Pengaturan Sistem -> Production Preflight Checker)

# 6. Verifikasi konektivitas end-to-end pada URL Vercel Staging
npm run verify:staging -- --url=https://<domain-staging-anda>.vercel.app
```

### 10.2 Langkah Manual di Gmail, Neon, & Vercel (Terpisah untuk Preview/Staging dan Production)
1. **Neon PostgreSQL (Staging & Production Terpisah)**:
   - Gunakan database/branch Neon terpisah antara **Vercel Preview (Staging)** dan **Vercel Production**.
   - Terapkan `db/migrations/003_gmail_smtp_email_otp_provider.sql` setelah Migration 002 di Neon Staging terlebih dahulu agar `otp_challenges` dan `notification_deliveries` mengunci kanal `email` secara eksklusif ke `provider = 'gmail_smtp'` (dengan `web_push` tetap `'fcm'`, serta fail-closed bila ditemukan data email non-`gmail_smtp`).
   - Pasang *pooled* `DATABASE_URL`, *direct* `DATABASE_URL_UNPOOLED`, dan `CIGAP_STORAGE_DRIVER=postgres` pada scope Vercel masing-masing (Preview vs Production).
2. **Vercel Blob (Private) / S3**:
   - Buat Private Blob Store terpisah untuk Staging dan Production (`BLOB_READ_WRITE_TOKEN` + `CIGAP_MEDIA_DRIVER=vercel_blob`), atau gunakan bucket S3 privat.
3. **Gmail SMTP (Email OTP)**:
   - Aktifkan 2-Step Verification pada akun Gmail khusus aplikasi CiGap, lalu buat Google App Password 16 karakter khusus aplikasi.
   - **Vercel Preview / Staging**: Pasang `EMAIL_OTP_PROVIDER=gmail_smtp`, `GMAIL_SMTP_HOST=smtp.gmail.com`, `GMAIL_SMTP_PORT=465`, `GMAIL_SMTP_SECURE=true`, `GMAIL_SMTP_USER=<akun-gmail-khusus-cigap>`, dan `GMAIL_SMTP_APP_PASSWORD=<app-password-staging>` (scope: **Preview**).
   - **Vercel Production**: Setelah live test di Staging terverifikasi masuk inbox asli, pasang set variabel yang sama pada scope **Production** (disarankan membuat App Password tersendiri untuk Production agar mudah dirotasi).
4. **Kunci Kriptografi Server**:
   - Pertahankan kunci `OTP_HASH_SECRET`, `CIGAP_EMAIL_ENCRYPTION_KEY`, dan `CIGAP_PHONE_ENCRYPTION_KEY` yang sudah digunakan untuk data historis (jangan mengganti kunci existing agar data terenkripsi tetap dapat didekripsi).
5. **Verifikasi Preflight & Live SMTP Test di Staging**:
   - Jalankan `npm run preflight:cli` atau buka **Posko → Pengaturan Sistem → Production Preflight Checker**, pastikan konfigurasi berstatus **`READY`**, lalu lakukan pengujian kirim Email OTP sungguhan ke alamat email asli yang dapat diakses penguji sebelum cutover Production.


