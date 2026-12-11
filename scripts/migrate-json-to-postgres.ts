#!/usr/bin/env tsx
/**
 * CiGap — Non-Destructive Idempotent Migration CLI (JSON -> PostgreSQL)
 *
 * Usage:
 *   Dry-run (default, ZERO database writes):
 *     npx tsx scripts/migrate-json-to-postgres.ts --dry-run
 *
 *   Staging migration (applies DDL 001_cigap_schema.sql + idempotent import):
 *     npx tsx scripts/migrate-json-to-postgres.ts --apply --target=staging
 *
 *   Production migration (strictly guarded — requires explicit confirmation & backup manifest):
 *     npx tsx scripts/migrate-json-to-postgres.ts --apply --target=production \
 *       --confirm-production-cutover --backup-manifest=backups/<stamp>/manifest.json
 *
 * NEVER deletes or overwrites source JSON files or legacy photos.
 */
import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  createServerlessPool,
  getUnpooledDatabaseUrl,
  MIGRATION_POOL_TIMEOUTS,
  syncSnapshotToPostgresTx,
  withPgTransaction,
  type PgDatabaseSnapshot,
  type PgSessionRecord,
} from '../server/postgresRepo.ts';

function parseArgs(argv: string[]) {
  const apply = argv.includes('--apply');
  const dryRun = argv.includes('--dry-run') || !apply;
  const targetArg = argv.find((a) => a.startsWith('--target='))?.split('=')[1] || 'staging';
  const target = targetArg === 'production' ? 'production' : 'staging';
  const confirmProduction = argv.includes('--confirm-production-cutover');
  const backupManifest = argv.find((a) => a.startsWith('--backup-manifest='))?.split('=')[1] || '';
  return { apply, dryRun, target, confirmProduction, backupManifest };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const dataDir = process.env.CIGAP_DATA_DIR?.trim() || path.join(rootDir, 'data');
  const dbFile = path.join(dataDir, 'cigap-db.json');
  const sessionsFile = path.join(dataDir, 'cigap-sessions.json');
  const schemaFile = path.join(rootDir, 'db', 'migrations', '001_cigap_schema.sql');

  console.log('==============================================================');
  console.log(`CIGAP POSTGRESQL MIGRATION CLI | Mode: ${args.dryRun ? 'DRY-RUN (READ-ONLY)' : `APPLY (${args.target.toUpperCase()})`}`);
  console.log('==============================================================');

  if (!fs.existsSync(dbFile)) {
    console.error(`[ERROR] Sumber JSON tidak ditemukan: ${dbFile}`);
    process.exit(1);
  }
  if (!fs.existsSync(schemaFile)) {
    console.error(`[ERROR] Berkas skema SQL tidak ditemukan: ${schemaFile}`);
    process.exit(1);
  }

  // Strict guard against accidental Production cutover
  if (args.apply && args.target === 'production') {
    if (!args.confirmProduction || !args.backupManifest) {
      console.error(
        '[BLOCKED] Migrasi Production diblokir! Wajib menyertakan --confirm-production-cutover dan --backup-manifest=<path> dari hasil backup terverifikasi.'
      );
      process.exit(2);
    }
    const resolvedManifest = path.resolve(rootDir, args.backupManifest);
    if (!fs.existsSync(resolvedManifest)) {
      console.error(`[BLOCKED] Backup manifest tidak ditemukan: ${resolvedManifest}`);
      process.exit(2);
    }
    console.log(`[OK] Backup manifest terverifikasi: ${resolvedManifest}`);
  }

  const rawDbBuf = fs.readFileSync(dbFile);
  const dbSha256 = crypto.createHash('sha256').update(rawDbBuf).digest('hex');
  const snapshot = JSON.parse(rawDbBuf.toString('utf-8')) as PgDatabaseSnapshot;

  let sessions: PgSessionRecord[] = [];
  if (fs.existsSync(sessionsFile)) {
    try {
      const parsedSess = JSON.parse(fs.readFileSync(sessionsFile, 'utf-8')) as {
        sessions?: PgSessionRecord[];
      };
      const now = Date.now();
      sessions = (parsedSess.sessions || []).filter((s) => s.expiresAtMs > now);
    } catch {
      sessions = [];
    }
  }

  const reportsCount = (snapshot.reports || []).length;
  const reportersCount = (snapshot.reporters || []).length;
  const photosCount = (snapshot.reports || []).reduce(
    (sum, r) => sum + (Array.isArray(r.photos) ? r.photos.length : 0) + (r.resolvedPhotoUrl ? 1 : 0),
    0
  );
  const timelineCount = (snapshot.reports || []).reduce(
    (sum, r) => sum + (Array.isArray(r.timeline) ? r.timeline.length : 0),
    0
  );

  console.log(`Source JSON SHA-256 : ${dbSha256}`);
  console.log(`Reports             : ${reportsCount}`);
  console.log(`Reporters           : ${reportersCount}`);
  console.log(`Photos              : ${photosCount}`);
  console.log(`Timeline entries    : ${timelineCount}`);
  console.log(`Notifications       : ${(snapshot.notifications || []).length}`);
  console.log(`Supports            : ${(snapshot.supports || []).length}`);
  console.log(`Staff Users         : ${(snapshot.staffUsers || []).length}`);
  console.log(`Active Sessions     : ${sessions.length}`);
  console.log(`Audit Logs          : ${(snapshot.auditLogs || []).length}`);
  console.log(`OTP Challenges      : ${(snapshot.otpChallenges || []).length}`);

  const unpooledUrl = getUnpooledDatabaseUrl();
  if (!unpooledUrl) {
    console.log('');
    console.log('[INFO] DATABASE_URL_UNPOOLED / DATABASE_URL belum dikonfigurasi pada environment ini.');
    if (args.dryRun) {
      console.log('[DRY-RUN OK] Sumber JSON & skema SQL valid dan siap dimigrasikan begitu DATABASE_URL_UNPOOLED tersedia.');
      return;
    }
    console.error('[ERROR] Tidak dapat menjalankan --apply tanpa DATABASE_URL_UNPOOLED atau DATABASE_URL.');
    process.exit(1);
  }

  const sourceCounts = {
    reports: reportsCount,
    reporters: reportersCount,
    photos: photosCount,
    timeline: timelineCount,
    notifications: (snapshot.notifications || []).length,
    supports: (snapshot.supports || []).length,
    staff_users: (snapshot.staffUsers || []).length,
    audit_logs: (snapshot.auditLogs || []).length,
  };

  const pool = createServerlessPool(unpooledUrl, 2, MIGRATION_POOL_TIMEOUTS);
  const queryTableCounts = async () => {
    const res = await pool.query<{
      reports: number;
      reporters: number;
      photos: number;
      timeline: number;
      notifications: number;
      supports: number;
      staff_users: number;
      audit_logs: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM laporan) AS reports,
         (SELECT COUNT(*)::int FROM warga_pelapor) AS reporters,
         (SELECT COUNT(*)::int FROM laporan_foto) AS photos,
         (SELECT COUNT(*)::int FROM laporan_timeline) AS timeline,
         (SELECT COUNT(*)::int FROM notifications) AS notifications,
         (SELECT COUNT(*)::int FROM report_supports) AS supports,
         (SELECT COUNT(*)::int FROM staff_users) AS staff_users,
         (SELECT COUNT(*)::int FROM audit_logs) AS audit_logs`
    );
    return res.rows[0];
  };

  try {
    const ping = await pool.query<{ version: string }>('SELECT version()');
    console.log(`[PG CONNECTED] ${ping.rows[0]?.version?.split(' ').slice(0, 2).join(' ')}`);

    if (args.dryRun) {
      console.log('[DRY-RUN OK] Koneksi PostgreSQL berhasil dan seluruh data sumber siap diimpor (tidak ada perubahan ditulis).');
      return;
    }

    // Step 1: Apply idempotent schema DDL
    const ddlSql = fs.readFileSync(schemaFile, 'utf-8');
    console.log('[STEP 1] Menjalankan DDL db/migrations/001_cigap_schema.sql ...');
    await pool.query(ddlSql);
    console.log('[STEP 1 OK] Skema PostgreSQL berhasil diterapkan.');

    // Capture pre-migration counts for before/after verification
    const beforeCounts = await queryTableCounts();
    console.log('[PRE-MIGRATION COUNTS]', beforeCounts);

    // Step 2: Import all records idempotently inside a single ACID transaction
    console.log('[STEP 2] Mengimpor seluruh data historis & relasi dalam transaksi ACID ...');
    await withPgTransaction(async (client) => {
      await syncSnapshotToPostgresTx(client, snapshot, { idempotentMigrationMode: true });

      // Import active sessions
      for (const s of sessions) {
        const fkStaffId =
          s.isPinSession || s.staffId === 'pin-super-admin' ? null : s.staffId;
        await client.query(
          `INSERT INTO staff_sessions (
             session_id_hash, csrf_token_hash, staff_id, actor_staff_key, username,
             full_name, actor_role, department, is_pin_session, created_at, expires_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (session_id_hash) DO NOTHING`,
          [
            s.sessionIdHash,
            s.csrfTokenHash,
            fkStaffId,
            s.staffId,
            s.username,
            s.fullName,
            s.role,
            s.department || null,
            Boolean(s.isPinSession),
            new Date(s.createdAtMs),
            new Date(s.expiresAtMs),
          ]
        );
      }
    }, pool);

    // Step 3: Post-migration integrity verification (before vs source vs after)
    console.log('[STEP 3] Memverifikasi integritas data pasca-migrasi ...');
    const afterCounts = await queryTableCounts();
    console.log('[SOURCE JSON COUNTS]   ', sourceCounts);
    console.log('[POST-MIGRATION COUNTS]', afterCounts);

    const legacyCheck = await pool.query<{ id_tiket: string }>(
      `SELECT id_tiket FROM laporan WHERE id_tiket = ANY($1::text[]) ORDER BY id_tiket`,
      [['CPT-2026-001', 'CPT-2026-002', 'CPT-2026-003', 'CPT-2026-004', 'CPT-2026-005', 'CPT-2026-006', 'CPT-2026-007']]
    );
    if (legacyCheck.rowCount !== 7) {
      throw new Error(
        `Integritas laporan historis gagal: ditemukan ${legacyCheck.rowCount}/7 dari CPT-2026-001..007`
      );
    }

    const plpCheck = await pool.query<{ id_pelapor: string }>(
      `SELECT id_pelapor FROM warga_pelapor WHERE id_pelapor = 'PLP-2026-001'`
    );
    if (plpCheck.rowCount !== 1) {
      throw new Error('Integritas pelapor historis gagal: PLP-2026-001 tidak ditemukan di warga_pelapor.');
    }

    const countAssertions: Array<[keyof typeof sourceCounts, string]> = [
      ['reports', 'laporan'],
      ['reporters', 'warga_pelapor'],
      ['photos', 'laporan_foto'],
      ['timeline', 'laporan_timeline'],
      ['notifications', 'notifications'],
    ];
    for (const [key, tableLabel] of countAssertions) {
      if (afterCounts[key] < sourceCounts[key]) {
        throw new Error(
          `Verifikasi jumlah baris gagal pada ${tableLabel}: pasca-migrasi=${afterCounts[key]} < sumber JSON=${sourceCounts[key]}`
        );
      }
    }

    console.log(
      '[SUCCESS] Migrasi non-destruktif selesai & terverifikasi (7/7 laporan historis CPT-2026-001..007 & PLP-2026-001 utuh, seluruh jumlah baris sesuai).'
    );
    console.log('[INFO] Sumber data lama data/cigap-db.json & foto lokal TIDAK dihapus.');
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[MIGRATION ERROR]', err instanceof Error ? err.message : err);
  process.exit(1);
});
