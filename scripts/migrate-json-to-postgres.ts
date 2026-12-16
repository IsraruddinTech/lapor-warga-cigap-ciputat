#!/usr/bin/env tsx
/**
 * CiGap — Hardened Non-Destructive Neon Staging Migration CLI
 *
 * SECURITY GUARANTEES:
 * - Strictly allows ONLY --target=staging. Rejects production and any unknown target.
 * - Requires DATABASE_URL_UNPOOLED explicitly (ZERO fallback to DATABASE_URL).
 * - Validates URL strictly via `new URL(...)`:
 *     * exact hostname === ep-young-darkness-bivxf6up.c-5.ap-southeast-1.aws.neon.tech
 *     * exact pathname === /neondb
 *     * rejects any hostname containing "-pooler", malformed URLs, or empty values
 * - NEVER logs username, password, or raw connection string.
 * - Supports isolated schema-only setup separately from JSON data import.
 * - NEVER creates fake/mock data if JSON source is missing and NEVER deletes/modifies JSON source.
 *
 * Usage:
 *   Schema-only dry-run (ZERO DB connections, ZERO SQL, ZERO JSON reads):
 *     npx tsx scripts/migrate-json-to-postgres.ts --target=staging --schema-only --dry-run
 *
 *   Schema-only apply (transactional DDL only, NO JSON data import):
 *     npx tsx scripts/migrate-json-to-postgres.ts --target=staging --schema-only --apply
 *
 *   Data migration dry-run (validates target + JSON source, ZERO DB writes):
 *     npx tsx scripts/migrate-json-to-postgres.ts --target=staging --dry-run
 *
 *   Data migration apply (transactional DDL + idempotent JSON import):
 *     npx tsx scripts/migrate-json-to-postgres.ts --target=staging --apply
 */
import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import type { Pool, PoolClient } from 'pg';
import {
  createServerlessPool,
  MIGRATION_POOL_TIMEOUTS,
  REQUIRED_POSTGRES_TABLES,
  syncSnapshotToPostgresTx,
  withPgTransaction,
  type PgDatabaseSnapshot,
  type PgSessionRecord,
} from '../server/postgresRepo.ts';

export const ALLOWED_STAGING_HOSTNAME =
  'ep-young-darkness-bivxf6up.c-5.ap-southeast-1.aws.neon.tech';
export const ALLOWED_STAGING_DATABASE_PATHNAME = '/neondb';
export const ALLOWED_STAGING_PROJECT_LABEL =
  'cigap-staging-clean (AWS Asia Pacific 1 / Singapore)';

export class MigrationGuardError extends Error {
  exitCode: number;

  constructor(message: string, exitCode = 2) {
    super(message);
    this.name = 'MigrationGuardError';
    this.exitCode = exitCode;
  }
}

export interface ParsedMigrationArgs {
  apply: boolean;
  dryRun: boolean;
  schemaOnly: boolean;
  target: string;
}

export interface ValidatedStagingTarget {
  target: 'staging';
  connectionUrl: string;
  hostname: string;
  databasePathname: string;
  databaseName: string;
  protocol: string;
  port: string;
}

export interface MigrationTableCounts {
  reports: number;
  reporters: number;
  photos: number;
  timeline: number;
  notifications: number;
  supports: number;
  staff_users: number;
  audit_logs: number;
}

export interface MigrationCliDeps {
  createPool: (connectionUrl: string) => Pool;
  runSchemaTx: (pool: Pool, ddlSql: string) => Promise<void>;
  runDataImportTx: (
    pool: Pool,
    snapshot: PgDatabaseSnapshot,
    sessions: PgSessionRecord[]
  ) => Promise<void>;
  queryTableCounts: (pool: Pool) => Promise<MigrationTableCounts>;
  queryCreatedTables: (pool: Pool) => Promise<string[]>;
  queryLegacyIntegrity: (pool: Pool) => Promise<{
    legacyReportsFound: number;
    hasPlp001: boolean;
  }>;
  log: (line: string) => void;
}

export interface MigrationCliResult {
  mode: 'schema-only-dry-run' | 'schema-only-apply' | 'data-dry-run' | 'data-apply';
  targetHostname: string;
  databasePathname: string;
  schemaTablesCount: number;
  schemaTables: string[];
  sqlExecuted: boolean;
  dataImportExecuted: boolean;
  sourceJsonRead: boolean;
}

export function redactSensitiveUrls(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DATABASE_URL]');
}

export function parseMigrationArgs(argv: string[]): ParsedMigrationArgs {
  const apply = argv.includes('--apply');
  const explicitDryRun = argv.includes('--dry-run');
  if (apply && explicitDryRun) {
    throw new MigrationGuardError(
      '[BLOCKED] Flag --apply dan --dry-run tidak boleh digunakan bersamaan. Pilih salah satu mode.',
      2
    );
  }
  const dryRun = explicitDryRun || !apply;
  const schemaOnly = argv.includes('--schema-only');

  const targetFlags = argv.filter((a) => a === '--target' || a.startsWith('--target='));
  if (targetFlags.length > 1) {
    throw new MigrationGuardError(
      '[BLOCKED] Flag --target tidak boleh diberikan lebih dari satu kali.',
      2
    );
  }

  let target = 'staging';
  if (targetFlags.length === 1) {
    const flag = targetFlags[0];
    if (flag === '--target') {
      const idx = argv.indexOf('--target');
      target = (argv[idx + 1] || '').trim();
    } else {
      target = flag.slice('--target='.length).trim();
    }
  }

  return {
    apply,
    dryRun,
    schemaOnly,
    target,
  };
}

/**
 * Strict fail-closed target database guard for Neon Staging.
 * MUST execute before ANY database connection, SQL execution, or data migration path.
 * NEVER falls back to DATABASE_URL and NEVER exposes credentials in errors/logs.
 */
export function validateStagingTargetDatabase(options: {
  target: string;
  env?: Record<string, string | undefined>;
}): ValidatedStagingTarget {
  const normalizedTarget = (options.target || '').trim().toLowerCase();
  if (normalizedTarget !== 'staging') {
    throw new MigrationGuardError(
      `[BLOCKED] Target "${options.target || '(kosong)'}" ditolak. Skrip migrasi staging hanya mengizinkan --target=staging (target production diblokir permanen di skrip ini).`,
      2
    );
  }

  const env = options.env ?? process.env;
  const rawUnpooledUrl = (env.DATABASE_URL_UNPOOLED || '').trim();
  if (!rawUnpooledUrl) {
    throw new MigrationGuardError(
      '[BLOCKED] DATABASE_URL_UNPOOLED kosong atau belum dikonfigurasi. Fallback ke DATABASE_URL dilarang untuk migrasi staging.',
      2
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUnpooledUrl);
  } catch {
    throw new MigrationGuardError(
      '[BLOCKED] Format DATABASE_URL_UNPOOLED tidak valid (malformed URL).',
      2
    );
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new MigrationGuardError(
      `[BLOCKED] Protokol DATABASE_URL_UNPOOLED tidak valid ("${parsed.protocol}"). Wajib postgres: atau postgresql:.`,
      2
    );
  }

  const hostname = parsed.hostname.trim().toLowerCase();
  if (!hostname) {
    throw new MigrationGuardError(
      '[BLOCKED] Hostname pada DATABASE_URL_UNPOOLED kosong.',
      2
    );
  }

  if (hostname.includes('-pooler')) {
    throw new MigrationGuardError(
      `[BLOCKED] Hostname pooler ("${hostname}") ditolak. Migrasi wajib menggunakan direct connection (non-pooler).`,
      2
    );
  }

  if (hostname !== ALLOWED_STAGING_HOSTNAME) {
    throw new MigrationGuardError(
      `[BLOCKED] Hostname "${hostname}" tidak cocok dengan direct host Neon staging yang diizinkan (${ALLOWED_STAGING_HOSTNAME}).`,
      2
    );
  }

  const databasePathname = parsed.pathname;
  if (databasePathname !== ALLOWED_STAGING_DATABASE_PATHNAME) {
    throw new MigrationGuardError(
      `[BLOCKED] Database pathname "${databasePathname || '(kosong)'}" ditolak. Hanya "${ALLOWED_STAGING_DATABASE_PATHNAME}" yang diizinkan untuk Neon staging.`,
      2
    );
  }

  return {
    target: 'staging',
    connectionUrl: rawUnpooledUrl,
    hostname,
    databasePathname,
    databaseName: databasePathname.replace(/^\//, ''),
    protocol: parsed.protocol,
    port: parsed.port || '5432',
  };
}

export function extractSchemaTableNames(ddlSql: string): string[] {
  const tables: string[] = [];
  const regex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-zA-Z0-9_]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(ddlSql)) !== null) {
    const name = match[1].toLowerCase();
    if (!tables.includes(name)) {
      tables.push(name);
    }
  }
  return tables;
}

/**
 * Strips top-level standalone BEGIN;/COMMIT; wrappers from a DDL file so
 * withPgTransaction owns a single authoritative ACID transaction without nesting warnings.
 */
export function prepareTransactionalDdlSql(ddlSql: string): string {
  return ddlSql
    .replace(/^\s*BEGIN\s*;\s*$/gim, '')
    .replace(/^\s*COMMIT\s*;\s*$/gim, '')
    .trim();
}

function createDefaultDeps(): MigrationCliDeps {
  return {
    createPool: (connectionUrl: string) =>
      createServerlessPool(connectionUrl, 2, MIGRATION_POOL_TIMEOUTS),

    runSchemaTx: async (pool: Pool, ddlSql: string) => {
      const txBodySql = prepareTransactionalDdlSql(ddlSql);
      await withPgTransaction(async (client: PoolClient) => {
        await client.query(txBodySql);
      }, pool);
    },

    runDataImportTx: async (
      pool: Pool,
      snapshot: PgDatabaseSnapshot,
      sessions: PgSessionRecord[]
    ) => {
      await withPgTransaction(async (client: PoolClient) => {
        await syncSnapshotToPostgresTx(client, snapshot, { idempotentMigrationMode: true });

        for (const s of sessions) {
          if (
            s.isPinSession ||
            !s.staffId ||
            s.staffId === 'pin-super-admin' ||
            (s.username || '').trim().toLowerCase() === 'posko-pin'
          ) {
            continue;
          }
          await client.query(
            `INSERT INTO staff_sessions (
               session_id_hash, csrf_token_hash, staff_id, actor_staff_key, username,
               full_name, actor_role, department, is_pin_session, created_at, expires_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
             ON CONFLICT (session_id_hash) DO NOTHING`,
            [
              s.sessionIdHash,
              s.csrfTokenHash,
              s.staffId,
              s.staffId,
              s.username,
              s.fullName,
              s.role,
              s.department || null,
              false,
              new Date(s.createdAtMs),
              new Date(s.expiresAtMs),
            ]
          );
        }
      }, pool);
    },

    queryTableCounts: async (pool: Pool) => {
      const res = await pool.query<MigrationTableCounts>(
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
    },

    queryCreatedTables: async (pool: Pool) => {
      const res = await pool.query<{ table_name: string }>(
        `SELECT table_name
           FROM information_schema.tables
          WHERE table_schema = 'public'
          ORDER BY table_name`
      );
      return res.rows.map((r) => r.table_name);
    },

    queryLegacyIntegrity: async (pool: Pool) => {
      const legacyCheck = await pool.query<{ id_tiket: string }>(
        `SELECT id_tiket FROM laporan WHERE id_tiket = ANY($1::text[]) ORDER BY id_tiket`,
        [
          [
            'CPT-2026-001',
            'CPT-2026-002',
            'CPT-2026-003',
            'CPT-2026-004',
            'CPT-2026-005',
            'CPT-2026-006',
            'CPT-2026-007',
          ],
        ]
      );
      const plpCheck = await pool.query<{ id_pelapor: string }>(
        `SELECT id_pelapor FROM warga_pelapor WHERE id_pelapor = 'PLP-2026-001'`
      );
      return {
        legacyReportsFound: legacyCheck.rowCount ?? legacyCheck.rows.length,
        hasPlp001: (plpCheck.rowCount ?? plpCheck.rows.length) === 1,
      };
    },

    log: (line: string) => console.log(line),
  };
}

export async function runMigrationCli(options: {
  argv?: string[];
  env?: Record<string, string | undefined>;
  rootDir?: string;
  deps?: Partial<MigrationCliDeps>;
} = {}): Promise<MigrationCliResult> {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const rootDir = options.rootDir ?? process.cwd();
  const deps: MigrationCliDeps = {
    ...createDefaultDeps(),
    ...(options.deps || {}),
  };

  const args = parseMigrationArgs(argv);

  // MANDATORY FIRST GATE: Target database guard MUST run before ANY DB or file mutation path.
  const validatedTarget = validateStagingTargetDatabase({
    target: args.target,
    env,
  });

  const schemaFile = path.join(rootDir, 'db', 'migrations', '001_cigap_schema.sql');
  if (!fs.existsSync(schemaFile)) {
    throw new MigrationGuardError(
      `[ERROR] Berkas skema SQL tidak ditemukan: ${schemaFile}`,
      1
    );
  }

  const ddlSql = fs.readFileSync(schemaFile, 'utf-8');
  const ddlSha256 = crypto.createHash('sha256').update(ddlSql, 'utf-8').digest('hex');
  const schemaTables = extractSchemaTableNames(ddlSql);

  const modeLabel = args.schemaOnly
    ? args.dryRun
      ? 'SCHEMA-ONLY DRY-RUN (READ-ONLY, ZERO DB CONNECTION)'
      : 'SCHEMA-ONLY APPLY (TRANSACTIONAL DDL ONLY)'
    : args.dryRun
    ? 'DATA MIGRATION DRY-RUN (READ-ONLY, ZERO DB CONNECTION)'
    : 'DATA MIGRATION APPLY (DDL + IDEMPOTENT JSON IMPORT)';

  deps.log('==============================================================');
  deps.log(`CIGAP NEON STAGING MIGRATION CLI | Mode: ${modeLabel}`);
  deps.log('==============================================================');
  deps.log(`Target Project      : ${ALLOWED_STAGING_PROJECT_LABEL}`);
  deps.log(`Target Direct Host  : ${validatedTarget.hostname}`);
  deps.log(`Target Database     : ${validatedTarget.databasePathname}`);
  deps.log(`Connection Pooling  : OFF (DATABASE_URL_UNPOOLED direct)`);
  deps.log(`Schema SQL File     : db/migrations/001_cigap_schema.sql`);
  deps.log(`Schema SQL SHA-256  : ${ddlSha256}`);
  deps.log(`Tables in Schema    : ${schemaTables.length} tabel`);

  // =========================================================================
  // MODE A: SCHEMA-ONLY (--schema-only)
  // =========================================================================
  if (args.schemaOnly) {
    if (args.dryRun) {
      deps.log(`Daftar Tabel (${schemaTables.length})   : ${schemaTables.join(', ')}`);
      deps.log(
        '[DRY-RUN OK] Target Neon staging dan file skema SQL terverifikasi. Tidak ada koneksi database, tidak ada SQL dijalankan, dan tidak ada data warga dibaca/diimpor.'
      );
      return {
        mode: 'schema-only-dry-run',
        targetHostname: validatedTarget.hostname,
        databasePathname: validatedTarget.databasePathname,
        schemaTablesCount: schemaTables.length,
        schemaTables,
        sqlExecuted: false,
        dataImportExecuted: false,
        sourceJsonRead: false,
      };
    }

    const pool = deps.createPool(validatedTarget.connectionUrl);
    try {
      deps.log('[STEP 1] Menjalankan DDL db/migrations/001_cigap_schema.sql dalam transaksi ACID ...');
      await deps.runSchemaTx(pool, ddlSql);
      deps.log('[STEP 1 OK] Skema PostgreSQL berhasil diterapkan secara transaksional.');

      const existingTables = await deps.queryCreatedTables(pool);
      const missingTables = REQUIRED_POSTGRES_TABLES.filter((t) => !existingTables.includes(t));
      if (missingTables.length > 0) {
        throw new Error(
          `Verifikasi tabel pasca-DDL gagal. Tabel belum ditemukan: ${missingTables.join(', ')}`
        );
      }

      deps.log(
        `[SUCCESS] Schema-only apply selesai (${existingTables.length} tabel aktif di ${validatedTarget.databasePathname}). Tidak ada impor JSON yang dijalankan.`
      );
      return {
        mode: 'schema-only-apply',
        targetHostname: validatedTarget.hostname,
        databasePathname: validatedTarget.databasePathname,
        schemaTablesCount: schemaTables.length,
        schemaTables,
        sqlExecuted: true,
        dataImportExecuted: false,
        sourceJsonRead: false,
      };
    } finally {
      await pool.end().catch(() => {});
    }
  }

  // =========================================================================
  // MODE B: DATA MIGRATION (requires validated JSON source — NEVER fakes data)
  // =========================================================================
  const dataDir = (env.CIGAP_DATA_DIR || '').trim() || path.join(rootDir, 'data');
  const dbFile = path.join(dataDir, 'cigap-db.json');
  const sessionsFile = path.join(dataDir, 'cigap-sessions.json');

  if (!fs.existsSync(dbFile)) {
    throw new MigrationGuardError(
      `[ERROR] Sumber data JSON tidak ditemukan: ${dbFile}. Migrasi data dibatalkan (skrip tidak membuat data palsu/seed).`,
      1
    );
  }

  const rawDbBuf = fs.readFileSync(dbFile);
  const dbSha256 = crypto.createHash('sha256').update(rawDbBuf).digest('hex');

  let snapshot: PgDatabaseSnapshot;
  try {
    const parsed = JSON.parse(rawDbBuf.toString('utf-8')) as Partial<PgDatabaseSnapshot>;
    if (!parsed || !Array.isArray(parsed.reports)) {
      throw new Error('Struktur cigap-db.json tidak memiliki array reports yang valid.');
    }
    snapshot = parsed as PgDatabaseSnapshot;
  } catch (err) {
    throw new MigrationGuardError(
      `[ERROR] Gagal mem-parse sumber JSON (${dbFile}): ${err instanceof Error ? err.message : 'format tidak valid'}`,
      1
    );
  }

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
    (sum, r) =>
      sum + (Array.isArray(r.photos) ? r.photos.length : 0) + (r.resolvedPhotoUrl ? 1 : 0),
    0
  );
  const timelineCount = (snapshot.reports || []).reduce(
    (sum, r) => sum + (Array.isArray(r.timeline) ? r.timeline.length : 0),
    0
  );

  const sourceCounts: MigrationTableCounts = {
    reports: reportsCount,
    reporters: reportersCount,
    photos: photosCount,
    timeline: timelineCount,
    notifications: (snapshot.notifications || []).length,
    supports: (snapshot.supports || []).length,
    staff_users: (snapshot.staffUsers || []).length,
    audit_logs: (snapshot.auditLogs || []).length,
  };

  deps.log(`Source JSON SHA-256 : ${dbSha256}`);
  deps.log(`Reports             : ${sourceCounts.reports}`);
  deps.log(`Reporters           : ${sourceCounts.reporters}`);
  deps.log(`Photos              : ${sourceCounts.photos}`);
  deps.log(`Timeline entries    : ${sourceCounts.timeline}`);
  deps.log(`Notifications       : ${sourceCounts.notifications}`);
  deps.log(`Supports            : ${sourceCounts.supports}`);
  deps.log(`Staff Users         : ${sourceCounts.staff_users}`);
  deps.log(`Active Sessions     : ${sessions.length}`);
  deps.log(`Audit Logs          : ${sourceCounts.audit_logs}`);
  deps.log(`OTP Challenges      : ${(snapshot.otpChallenges || []).length}`);

  if (args.dryRun) {
    deps.log(
      '[DRY-RUN OK] Target Neon staging, skema SQL, dan sumber JSON terverifikasi. Tidak ada koneksi tulis dan tidak ada perubahan yang ditulis ke database.'
    );
    return {
      mode: 'data-dry-run',
      targetHostname: validatedTarget.hostname,
      databasePathname: validatedTarget.databasePathname,
      schemaTablesCount: schemaTables.length,
      schemaTables,
      sqlExecuted: false,
      dataImportExecuted: false,
      sourceJsonRead: true,
    };
  }

  const pool = deps.createPool(validatedTarget.connectionUrl);
  try {
    deps.log('[STEP 1] Menjalankan DDL db/migrations/001_cigap_schema.sql secara transaksional ...');
    await deps.runSchemaTx(pool, ddlSql);
    deps.log('[STEP 1 OK] Skema PostgreSQL berhasil diterapkan.');

    const beforeCounts = await deps.queryTableCounts(pool);
    deps.log(`[PRE-MIGRATION COUNTS]  ${JSON.stringify(beforeCounts)}`);

    deps.log('[STEP 2] Mengimpor seluruh data historis secara idempoten dalam transaksi ACID ...');
    await deps.runDataImportTx(pool, snapshot, sessions);

    deps.log('[STEP 3] Memverifikasi integritas data pasca-migrasi ...');
    const afterCounts = await deps.queryTableCounts(pool);
    deps.log(`[SOURCE JSON COUNTS]    ${JSON.stringify(sourceCounts)}`);
    deps.log(`[POST-MIGRATION COUNTS] ${JSON.stringify(afterCounts)}`);

    const legacy = await deps.queryLegacyIntegrity(pool);
    if (legacy.legacyReportsFound !== 7) {
      throw new Error(
        `Integritas laporan historis gagal: ditemukan ${legacy.legacyReportsFound}/7 dari CPT-2026-001..007`
      );
    }
    if (!legacy.hasPlp001) {
      throw new Error(
        'Integritas pelapor historis gagal: PLP-2026-001 tidak ditemukan di warga_pelapor.'
      );
    }

    const countAssertions: Array<[keyof MigrationTableCounts, string]> = [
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

    deps.log(
      '[SUCCESS] Migrasi non-destruktif staging selesai & terverifikasi (7/7 CPT-2026-001..007 & PLP-2026-001 utuh).'
    );
    deps.log('[INFO] Sumber data JSON lokal TIDAK diubah atau dihapus.');

    return {
      mode: 'data-apply',
      targetHostname: validatedTarget.hostname,
      databasePathname: validatedTarget.databasePathname,
      schemaTablesCount: schemaTables.length,
      schemaTables,
      sqlExecuted: true,
      dataImportExecuted: true,
      sourceJsonRead: true,
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  runMigrationCli().catch((err) => {
    const rawMsg = err instanceof Error ? err.message : String(err);
    console.error('[MIGRATION ERROR]', redactSensitiveUrls(rawMsg));
    const exitCode = err instanceof MigrationGuardError ? err.exitCode : 1;
    process.exit(exitCode);
  });
}
