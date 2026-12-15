#!/usr/bin/env tsx
/**
 * CiGap — Real PostgreSQL 19 Integration Test Suite for Anti-Fraud Report Relations
 *
 * Strictly locked to local PostgreSQL 19 integration target:
 *   - Host: 127.0.0.1
 *   - Port: 5432
 *   - Database: cigap_migration_chain_test_20261215
 *   - User: postgres
 *
 * Opt-in execution:
 *   CIGAP_RUN_REAL_PG_TEST=1
 *   CIGAP_LOCAL_PG_PASSWORD=<password>
 *
 * Preflight guard self-check (no DB connection opened):
 *   tsx scripts/test-antifraud-postgres-real.ts --self-check-guard
 *
 * Prohibitions enforced:
 * - No automatic .env file imports, no external cloud hosts, no pool mocks/simulators.
 * - Rejects execution if current_database(), inet_server_addr(), port, PG 19.x, or
 *   migrations 001..004 do not match strictly before any write occurs.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import {
  loadSnapshotFromPostgres,
  setPostgresPoolOverrideForTesting,
  syncSnapshotToPostgresTx,
  withPgLockedMutationTransaction,
  type PgDatabaseSnapshot,
} from '../server/postgresRepo.ts';
import { appendAuditLog } from '../server/auditLog.ts';
import type { ReportItem, SystemSettings } from '../src/types.ts';

const { Pool } = pg;

export const LOCKED_TARGET = {
  host: '127.0.0.1',
  port: 5432,
  database: 'cigap_migration_chain_test_20261215',
  user: 'postgres',
  majorVersion: 19,
} as const;

export const EXPECTED_MIGRATION_CHAIN = [
  '001_cigap_schema',
  '002_email_otp_and_notifications',
  '003_gmail_smtp_email_otp_provider',
  '004_antifraud_photo_duplicate_audit',
] as const;

export const FIXTURE_STATIC_PREFIX = 'CIGAP_PG_IT_';

export interface PreflightServerInfo {
  dbName: string;
  serverAddr: string | null;
  serverPort: number | null;
  serverVersion: string;
  serverVersionNum: number;
  dbUser: string;
  hasLaporanTable: boolean;
  hasReportRelationsTable: boolean;
  hasAuditLogsTable: boolean;
}

export interface MigrationRow {
  version: string;
  applied_at: Date | string | null;
}

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    const msg = formatPgError(err);
    results.push({ name, passed: false, error: msg });
    console.error(`[FAIL] ${name}\n       ${msg}`);
  }
}

function formatPgError(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err);
  const e = err as Error & {
    code?: string;
    detail?: string;
    constraint?: string;
    table?: string;
    column?: string;
  };
  const parts = [e.message || String(err)];
  if (e.code) parts.push(`SQLSTATE=${e.code}`);
  if (e.constraint) parts.push(`constraint=${e.constraint}`);
  if (e.table) parts.push(`table=${e.table}`);
  if (e.detail) parts.push(`detail=${e.detail}`);
  return parts.join(' | ');
}

export function createLockedLocalPgPool(password: string): pg.Pool {
  if (!password) {
    throw new Error(
      'CIGAP_LOCAL_PG_PASSWORD wajib diisi untuk menjalankan pengujian PostgreSQL 19 lokal.'
    );
  }
  return new Pool({
    host: LOCKED_TARGET.host,
    port: LOCKED_TARGET.port,
    database: LOCKED_TARGET.database,
    user: LOCKED_TARGET.user,
    password,
    max: 5,
    connectionTimeoutMillis: 8_000,
    idleTimeoutMillis: 10_000,
    query_timeout: 15_000,
    statement_timeout: 15_000,
    ssl: false,
  });
}

export function validateLocalPgPreflightMetadata(
  info: PreflightServerInfo,
  migrations: readonly MigrationRow[]
): void {
  if (info.dbName !== LOCKED_TARGET.database) {
    throw new Error(
      `PREFLIGHT DITOLAK: current_database() adalah "${info.dbName}", wajib tepat "${LOCKED_TARGET.database}".`
    );
  }

  const normalizedAddr = (info.serverAddr || '').trim();
  if (normalizedAddr !== '127.0.0.1' && normalizedAddr !== '::1') {
    throw new Error(
      `PREFLIGHT DITOLAK: inet_server_addr() adalah "${normalizedAddr || '<null>'}", wajib koneksi lokal loopback (127.0.0.1 atau ::1).`
    );
  }

  if (Number(info.serverPort) !== LOCKED_TARGET.port) {
    throw new Error(
      `PREFLIGHT DITOLAK: inet_server_port() adalah ${String(info.serverPort)}, wajib ${LOCKED_TARGET.port}.`
    );
  }

  const majorFromNum = Math.floor(Number(info.serverVersionNum || 0) / 10_000);
  const majorMatchesText = /^19(\.|beta|rc|devel|\s|$)/i.test((info.serverVersion || '').trim());
  if (majorFromNum !== LOCKED_TARGET.majorVersion || !majorMatchesText) {
    throw new Error(
      `PREFLIGHT DITOLAK: Versi PostgreSQL adalah "${info.serverVersion}" (version_num=${info.serverVersionNum}), wajib PostgreSQL 19.x.`
    );
  }

  if (info.dbUser !== LOCKED_TARGET.user) {
    throw new Error(
      `PREFLIGHT DITOLAK: current_user adalah "${info.dbUser}", wajib "${LOCKED_TARGET.user}".`
    );
  }

  if (!info.hasLaporanTable || !info.hasReportRelationsTable || !info.hasAuditLogsTable) {
    throw new Error(
      `PREFLIGHT DITOLAK: Tabel inti Migration 001-004 belum lengkap (laporan=${info.hasLaporanTable}, report_relations=${info.hasReportRelationsTable}, audit_logs=${info.hasAuditLogsTable}).`
    );
  }

  const byVersion = new Map<string, number>();
  for (const row of migrations) {
    if (!row.applied_at) {
      throw new Error(
        `PREFLIGHT DITOLAK: schema_migrations "${row.version}" memiliki applied_at NULL.`
      );
    }
    const ts = new Date(row.applied_at).getTime();
    if (!Number.isFinite(ts)) {
      throw new Error(
        `PREFLIGHT DITOLAK: schema_migrations "${row.version}" memiliki applied_at tidak valid.`
      );
    }
    byVersion.set(row.version, ts);
  }

  for (const expected of EXPECTED_MIGRATION_CHAIN) {
    if (!byVersion.has(expected)) {
      throw new Error(
        `PREFLIGHT DITOLAK: Migration "${expected}" belum tercatat di public.schema_migrations.`
      );
    }
  }

  const t1 = byVersion.get(EXPECTED_MIGRATION_CHAIN[0])!;
  const t2 = byVersion.get(EXPECTED_MIGRATION_CHAIN[1])!;
  const t3 = byVersion.get(EXPECTED_MIGRATION_CHAIN[2])!;
  const t4 = byVersion.get(EXPECTED_MIGRATION_CHAIN[3])!;
  if (t2 < t1 || t3 < t2 || t4 < t3) {
    throw new Error(
      `PREFLIGHT DITOLAK: Urutan applied_at schema_migrations 001->002->003->004 tidak kronologis.`
    );
  }
}

async function runDatabasePreflight(pool: pg.Pool): Promise<PreflightServerInfo> {
  const infoRes = await pool.query<{
    db_name: string;
    server_addr: string | null;
    server_port: number | null;
    server_version: string;
    server_version_num: number;
    db_user: string;
    has_laporan: string | null;
    has_report_relations: string | null;
    has_audit_logs: string | null;
  }>(
    `SELECT
       current_database()                       AS db_name,
       host(inet_server_addr())                 AS server_addr,
       inet_server_port()                       AS server_port,
       current_setting('server_version')        AS server_version,
       current_setting('server_version_num')::int AS server_version_num,
       current_user                             AS db_user,
       to_regclass('public.laporan')::text          AS has_laporan,
       to_regclass('public.report_relations')::text AS has_report_relations,
       to_regclass('public.audit_logs')::text       AS has_audit_logs`
  );
  const raw = infoRes.rows[0];
  const info: PreflightServerInfo = {
    dbName: String(raw?.db_name || ''),
    serverAddr: raw?.server_addr ?? null,
    serverPort: raw?.server_port !== null && raw?.server_port !== undefined ? Number(raw.server_port) : null,
    serverVersion: String(raw?.server_version || ''),
    serverVersionNum: Number(raw?.server_version_num || 0),
    dbUser: String(raw?.db_user || ''),
    hasLaporanTable: Boolean(raw?.has_laporan),
    hasReportRelationsTable: Boolean(raw?.has_report_relations),
    hasAuditLogsTable: Boolean(raw?.has_audit_logs),
  };

  const migRes = await pool.query<MigrationRow>(
    `SELECT version, applied_at
     FROM public.schema_migrations
     ORDER BY applied_at ASC, version ASC`
  );

  validateLocalPgPreflightMetadata(info, migRes.rows);
  return info;
}

function buildFixtureReport(
  id: string,
  title: string,
  overrides: Partial<ReportItem & { trackingTokenHash?: string }> = {}
): ReportItem & { trackingTokenHash?: string } {
  const nowIso = new Date().toISOString();
  return {
    id,
    reporterId: null,
    title,
    description: `${title} — laporan uji integrasi PostgreSQL 19 terisolasi.`,
    category: 'jalan_rusak',
    subtype: 'Aspal Berlubang',
    status: 'diterima',
    kelurahan: 'Ciputat',
    locationName: 'Jl. Dewi Sartika Ciputat',
    coordinates: { lat: -6.3145, lng: 106.7472 },
    reporterName: 'Warga Anonim',
    isAnonymous: true,
    identityMode: 'fully_anonymous',
    contactVerificationStatus: 'none',
    whatsappUpdatesConsent: false,
    submissionSource: 'portal_warga_web',
    photoUrl: '',
    photos: [],
    createdAt: '15/12/2026, 02:30 WIB',
    createdAtIso: nowIso,
    updatedAt: '15/12/2026, 02:30 WIB',
    upvotes: 1,
    timeline: [],
    ...overrides,
  };
}

function buildScopedSnapshot(
  reports: Array<ReportItem & { trackingTokenHash?: string }>,
  auditLogs: PgDatabaseSnapshot['auditLogs'] = []
): PgDatabaseSnapshot {
  return {
    reports,
    notifications: [],
    supports: [],
    reporters: [],
    staffUsers: [],
    auditLogs,
    systemSettings: undefined as unknown as SystemSettings,
    idempotencyRecords: [],
    otpChallenges: [],
    mediaObjects: [],
    webhookEventKeys: [],
    lastSequenceByYear: {},
    lastReporterSeqByYear: {},
    updatedAt: new Date().toISOString(),
  };
}

function runPreflightGuardSelfCheck(): void {
  console.log('==============================================================');
  console.log('CIGAP REAL PG19 TEST — PREFLIGHT GUARD STATIC SELF-CHECK');
  console.log('==============================================================');

  const validInfo: PreflightServerInfo = {
    dbName: LOCKED_TARGET.database,
    serverAddr: '127.0.0.1',
    serverPort: 5432,
    serverVersion: '19.0',
    serverVersionNum: 190000,
    dbUser: 'postgres',
    hasLaporanTable: true,
    hasReportRelationsTable: true,
    hasAuditLogsTable: true,
  };
  const validMigs: MigrationRow[] = [
    { version: '001_cigap_schema', applied_at: new Date('2026-12-15T00:00:00Z') },
    { version: '002_email_otp_and_notifications', applied_at: new Date('2026-12-15T00:01:00Z') },
    { version: '003_gmail_smtp_email_otp_provider', applied_at: new Date('2026-12-15T00:02:00Z') },
    { version: '004_antifraud_photo_duplicate_audit', applied_at: new Date('2026-12-15T00:03:00Z') },
  ];

  // 1. Valid local PG 19 target passes
  validateLocalPgPreflightMetadata(validInfo, validMigs);
  console.log('[PASS] Self-check 1: Target lokal PostgreSQL 19 + 001..004 diterima.');

  // 2. Reject wrong database name
  assert.throws(
    () => validateLocalPgPreflightMetadata({ ...validInfo, dbName: 'wrong_database_target' }, validMigs),
    /PREFLIGHT DITOLAK: current_database/
  );
  console.log('[PASS] Self-check 2: Database bukan cigap_migration_chain_test_20261215 ditolak.');

  // 3. Reject remote/non-loopback server addr
  assert.throws(
    () => validateLocalPgPreflightMetadata({ ...validInfo, serverAddr: '34.120.10.5' }, validMigs),
    /PREFLIGHT DITOLAK: inet_server_addr/
  );
  console.log('[PASS] Self-check 3: Alamat server non-lokal ditolak.');

  // 4. Reject non-5432 port
  assert.throws(
    () => validateLocalPgPreflightMetadata({ ...validInfo, serverPort: 5433 }, validMigs),
    /PREFLIGHT DITOLAK: inet_server_port/
  );
  console.log('[PASS] Self-check 4: Port selain 5432 ditolak.');

  // 5. Reject non-PostgreSQL 19.x
  assert.throws(
    () =>
      validateLocalPgPreflightMetadata(
        { ...validInfo, serverVersion: '16.4', serverVersionNum: 160004 },
        validMigs
      ),
    /PREFLIGHT DITOLAK: Versi PostgreSQL/
  );
  console.log('[PASS] Self-check 5: PostgreSQL selain 19.x ditolak.');

  // 6. Reject missing or out-of-order migration
  assert.throws(
    () => validateLocalPgPreflightMetadata(validInfo, validMigs.slice(0, 3)),
    /PREFLIGHT DITOLAK: Migration "004_antifraud_photo_duplicate_audit"/
  );
  assert.throws(
    () =>
      validateLocalPgPreflightMetadata(validInfo, [
        validMigs[0],
        validMigs[1],
        { version: '003_gmail_smtp_email_otp_provider', applied_at: new Date('2026-12-15T00:05:00Z') },
        { version: '004_antifraud_photo_duplicate_audit', applied_at: new Date('2026-12-15T00:04:00Z') },
      ]),
    /PREFLIGHT DITOLAK: Urutan applied_at/
  );
  console.log('[PASS] Self-check 6: Migration hilang atau urutan tidak kronologis ditolak.');
}

async function main() {
  if (process.argv.includes('--self-check-guard')) {
    runPreflightGuardSelfCheck();
    return;
  }

  console.log('==============================================================');
  console.log('CIGAP — REAL POSTGRESQL 19 REPORT RELATIONS INTEGRATION SUITE');
  console.log('==============================================================');

  if (process.env.CIGAP_RUN_REAL_PG_TEST !== '1') {
    console.error(
      '[ABORTED] Pengujian PostgreSQL nyata bersifat opt-in. Set CIGAP_RUN_REAL_PG_TEST=1 dan CIGAP_LOCAL_PG_PASSWORD sebelum menjalankan skrip ini.'
    );
    process.exitCode = 1;
    return;
  }

  const localPgPassword = process.env.CIGAP_LOCAL_PG_PASSWORD || '';
  if (!localPgPassword) {
    console.error(
      '[ABORTED] Environment variable CIGAP_LOCAL_PG_PASSWORD kosong. Tidak membuka koneksi PostgreSQL.'
    );
    process.exitCode = 1;
    return;
  }

  const pool = createLockedLocalPgPool(localPgPassword);
  const runUuid = crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  const runPrefix = `${FIXTURE_STATIC_PREFIX}${runUuid}`;
  const R1 = `${runPrefix}_R1`;
  const R2 = `${runPrefix}_R2`;
  const R3 = `${runPrefix}_R3`;
  const RB_R1 = `${runPrefix}_RB_R1`;
  const RB_R2 = `${runPrefix}_RB_R2`;
  const RB_AUD_1 = `${runPrefix}_RB_AUD_1`;
  const AUD_1 = `${runPrefix}_AUD_1`;

  const prevOverrideEnv = process.env.CIGAP_ALLOW_PG_TEST_OVERRIDE;
  let preflightPassed = false;
  let preflightInfo: PreflightServerInfo | null = null;

  try {
    // =========================================================================
    // Test A — Connection & Migration Preflight (strictly BEFORE any writes)
    // =========================================================================
    await runTest('Test A — Connection & Migration Preflight (PG 19 lokal + 001..004)', async () => {
      preflightInfo = await runDatabasePreflight(pool);
      preflightPassed = true;
      console.log(
        `       Connected: db=${preflightInfo.dbName} addr=${preflightInfo.serverAddr}:${preflightInfo.serverPort} version=${preflightInfo.serverVersion} user=${preflightInfo.dbUser}`
      );
    });

    if (!preflightPassed) {
      console.error('[STOPPED] Preflight gagal. Tidak ada INSERT, UPDATE, atau DELETE yang dijalankan.');
      process.exitCode = 1;
      return;
    }

    // Activate pool override pointing strictly to our locked local PostgreSQL 19 pool
    process.env.CIGAP_ALLOW_PG_TEST_OVERRIDE = '1';
    setPostgresPoolOverrideForTesting(pool);

    // Non-destructive inspection for any prior CIGAP_PG_IT_% rows
    const priorCheck = await pool.query<{ reports: number; relations: number; audits: number }>(
      `SELECT
         (SELECT COUNT(*)::int FROM public.laporan WHERE id_tiket LIKE $1) AS reports,
         (SELECT COUNT(*)::int FROM public.report_relations WHERE primary_report_id LIKE $1 OR related_report_id LIKE $1) AS relations,
         (SELECT COUNT(*)::int FROM public.audit_logs WHERE id LIKE $1) AS audits`,
      [`${FIXTURE_STATIC_PREFIX}%`]
    );
    const prior = priorCheck.rows[0];
    console.log(
      `[INFO] Pre-test fixture prefix scan (${FIXTURE_STATIC_PREFIX}%): laporan=${prior.reports}, report_relations=${prior.relations}, audit_logs=${prior.audits}`
    );

    // =========================================================================
    // Test B — Relation Persistence
    // =========================================================================
    await runTest('Test B — Relation Persistence & PostgreSQL UNIQUE Pair Enforcement', async () => {
      const nowIso = new Date().toISOString();
      const rep1 = buildFixtureReport(R1, 'Jalan berlubang utama Pasar Ciputat', {
        primaryReportId: null,
        supportingReportCount: 1,
        reportRelation: {
          relationRole: 'primary',
          primaryReportId: null,
          supportingReportIds: [R2],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Tiket utama titik Pasar Ciputat',
        },
      });
      const rep2 = buildFixtureReport(R2, 'Lubang aspal pendukung Pasar Ciputat', {
        primaryReportId: R1,
        supportingReportCount: 0,
        reportRelation: {
          relationRole: 'supporting',
          primaryReportId: R1,
          supportingReportIds: [],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Laporan pendukung satu titik',
        },
      });

      // Pass supporting BEFORE primary intentionally to test real PostgreSQL FK ordering safety
      await withPgLockedMutationTransaction(async (client) => {
        await syncSnapshotToPostgresTx(client, buildScopedSnapshot([rep2, rep1]));
      }, pool);

      const relRes = await pool.query<{
        id: string;
        primary_report_id: string;
        related_report_id: string;
        relation_status: string;
        updated_by: string;
        reason: string | null;
      }>(
        `SELECT id, primary_report_id, related_report_id, relation_status, updated_by, reason
         FROM public.report_relations
         WHERE primary_report_id = $1 AND related_report_id = $2`,
        [R1, R2]
      );
      assert.equal(relRes.rowCount, 1);
      const row = relRes.rows[0];
      assert.equal(row.primary_report_id, R1);
      assert.equal(row.related_report_id, R2);
      assert.equal(row.relation_status, 'confirmed_supporting');
      assert.equal(row.updated_by, 'Verifikator PG19 Test');
      assert.equal(row.reason, 'Laporan pendukung satu titik');

      // Verify PostgreSQL enforces uq_report_relations_pair (SQLSTATE 23505)
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SAVEPOINT sp_unique_pair');
        await assert.rejects(
          async () =>
            client.query(
              `INSERT INTO public.report_relations (id, primary_report_id, related_report_id, relation_status, updated_by)
               VALUES ($1, $2, $3, 'confirmed_supporting', 'Tester')`,
              [`${runPrefix}_DUP_REL`, R1, R2]
            ),
          (err: unknown) => {
            const pgErr = err as { code?: string; constraint?: string };
            return pgErr.code === '23505' && pgErr.constraint === 'uq_report_relations_pair';
          }
        );
        await client.query('ROLLBACK TO SAVEPOINT sp_unique_pair');
        await client.query('ROLLBACK');
      } finally {
        client.release();
      }
    });

    // =========================================================================
    // Test C — Snapshot Read (reading authoritatively from public.report_relations)
    // =========================================================================
    await runTest('Test C — Snapshot Read via loadSnapshotFromPostgres() dari public.report_relations', async () => {
      // Corrupt laporan JSON/cached summary deliberately in DB to prove loadSnapshotFromPostgres()
      // reads relation truth from public.report_relations rather than stale laporan.report_relation_json
      await pool.query(
        `UPDATE public.laporan
         SET report_relation_json = NULL, supporting_report_count = 77
         WHERE id_tiket = $1`,
        [R1]
      );

      // Call both explicit pool overload AND pool-override overload
      const snapExplicit = await loadSnapshotFromPostgres(pool);
      const snapOverride = await loadSnapshotFromPostgres();

      for (const snap of [snapExplicit, snapOverride]) {
        const fetchedR1 = snap.reports.find((r) => r.id === R1);
        const fetchedR2 = snap.reports.find((r) => r.id === R2);
        assert.ok(fetchedR1, 'Fixture R1 must be loaded from PostgreSQL');
        assert.ok(fetchedR2, 'Fixture R2 must be loaded from PostgreSQL');
        assert.equal(fetchedR1.supportingReportCount, 1);
        assert.equal(fetchedR1.reportRelation?.relationStatus, 'confirmed_supporting');
        assert.equal(fetchedR1.reportRelation?.relationRole, 'primary');
        assert.deepEqual(fetchedR1.reportRelation?.supportingReportIds, [R2]);
        assert.equal(fetchedR2.primaryReportId, R1);
        assert.equal(fetchedR2.supportingReportCount, 0);
        assert.equal(fetchedR2.reportRelation?.relationRole, 'supporting');
        assert.equal(fetchedR2.reportRelation?.primaryReportId, R1);
      }
    });

    // =========================================================================
    // Test D — Relation Update & Idempotency
    // =========================================================================
    await runTest('Test D — Relation Update & Idempotency (tanpa duplikasi pasangan)', async () => {
      const t2Iso = new Date(Date.now() + 1000).toISOString();
      const updatedR1 = buildFixtureReport(R1, 'Jalan berlubang utama Pasar Ciputat', {
        primaryReportId: null,
        supportingReportCount: 1,
        reportRelation: {
          relationRole: 'primary',
          primaryReportId: null,
          supportingReportIds: [R2],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: t2Iso,
          relationUpdatedBy: 'Admin Posko PG19',
          relationReason: 'Alasan diperbarui idempoten',
        },
      });
      const updatedR2 = buildFixtureReport(R2, 'Lubang aspal pendukung Pasar Ciputat', {
        primaryReportId: R1,
        supportingReportCount: 0,
        reportRelation: {
          relationRole: 'supporting',
          primaryReportId: R1,
          supportingReportIds: [],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: t2Iso,
          relationUpdatedBy: 'Admin Posko PG19',
          relationReason: 'Alasan diperbarui idempoten',
        },
      });

      // Execute twice identically (idempotency)
      for (let i = 0; i < 2; i += 1) {
        await withPgLockedMutationTransaction(async (client) => {
          await syncSnapshotToPostgresTx(client, buildScopedSnapshot([updatedR1, updatedR2]));
        }, pool);
      }

      const pairCountRes = await pool.query<{ cnt: number; relation_status: string; reason: string | null }>(
        `SELECT COUNT(*)::int AS cnt, MIN(relation_status) AS relation_status, MIN(reason) AS reason
         FROM public.report_relations
         WHERE primary_report_id = $1 AND related_report_id = $2`,
        [R1, R2]
      );
      assert.equal(pairCountRes.rows[0].cnt, 1);
      assert.equal(pairCountRes.rows[0].relation_status, 'confirmed_supporting');
      assert.equal(pairCountRes.rows[0].reason, 'Alasan diperbarui idempoten');

      // Swap direction after unlinking R1 -> R2 (transition: unlinked -> confirmed_supporting R2 -> R1)
      const t3Iso = new Date(Date.now() + 2000).toISOString();
      const swappedR2 = buildFixtureReport(R2, 'Lubang aspal pendukung Pasar Ciputat', {
        primaryReportId: null,
        supportingReportCount: 1,
        reportRelation: {
          relationRole: 'primary',
          primaryReportId: null,
          supportingReportIds: [R1],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: t3Iso,
          relationUpdatedBy: 'Admin Posko PG19',
          relationReason: 'Ditukar menjadi laporan utama',
        },
      });
      const swappedR1 = buildFixtureReport(R1, 'Jalan berlubang utama Pasar Ciputat', {
        primaryReportId: R2,
        supportingReportCount: 0,
        reportRelation: {
          relationRole: 'supporting',
          primaryReportId: R2,
          supportingReportIds: [],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: t3Iso,
          relationUpdatedBy: 'Admin Posko PG19',
          relationReason: 'Ditukar menjadi laporan pendukung',
        },
      });

      await withPgLockedMutationTransaction(async (client) => {
        await syncSnapshotToPostgresTx(client, buildScopedSnapshot([swappedR1, swappedR2]));
      }, pool);

      const allPairRes = await pool.query<{
        primary_report_id: string;
        related_report_id: string;
        relation_status: string;
      }>(
        `SELECT primary_report_id, related_report_id, relation_status
         FROM public.report_relations
         WHERE (primary_report_id = $1 AND related_report_id = $2)
            OR (primary_report_id = $2 AND related_report_id = $1)
         ORDER BY primary_report_id ASC`,
        [R1, R2]
      );
      const oldDir = allPairRes.rows.find((r) => r.primary_report_id === R1 && r.related_report_id === R2);
      const newDir = allPairRes.rows.find((r) => r.primary_report_id === R2 && r.related_report_id === R1);
      assert.equal(oldDir?.relation_status, 'unlinked', 'Arah lama harus berstatus unlinked');
      assert.equal(newDir?.relation_status, 'confirmed_supporting', 'Arah baru harus aktif');

      const reloaded = await loadSnapshotFromPostgres(pool);
      assert.equal(reloaded.reports.find((r) => r.id === R2)?.supportingReportCount, 1);
      assert.equal(reloaded.reports.find((r) => r.id === R1)?.primaryReportId, R2);
      assert.equal(reloaded.reports.find((r) => r.id === R1)?.supportingReportCount, 0);
    });

    // =========================================================================
    // Test E — Derived Report Consistency (supporting_report_count & primary_report_id)
    // =========================================================================
    await runTest('Test E — Derived Report Consistency (recompute di DB bukan nilai manual test)', async () => {
      const nowIso = new Date().toISOString();
      // Pass deliberately WRONG supportingReportCount = 99 on R2 to prove PostgreSQL SQL recomputation corrects it to 2
      const rep2 = buildFixtureReport(R2, 'Lubang aspal utama Pasar Ciputat', {
        primaryReportId: null,
        supportingReportCount: 99,
        reportRelation: {
          relationRole: 'primary',
          primaryReportId: null,
          supportingReportIds: [R1, R3],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Klaster 2 laporan pendukung',
        },
      });
      const rep1 = buildFixtureReport(R1, 'Jalan berlubang pendukung 1', {
        primaryReportId: R2,
        supportingReportCount: 44, // Deliberately wrong manual count
        reportRelation: {
          relationRole: 'supporting',
          primaryReportId: R2,
          supportingReportIds: [],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Pendukung 1',
        },
      });
      const rep3 = buildFixtureReport(R3, 'Jalan berlubang pendukung 2', {
        primaryReportId: R2,
        supportingReportCount: 12, // Deliberately wrong manual count
        reportRelation: {
          relationRole: 'supporting',
          primaryReportId: R2,
          supportingReportIds: [],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Pendukung 2',
        },
      });

      await withPgLockedMutationTransaction(async (client) => {
        await syncSnapshotToPostgresTx(client, buildScopedSnapshot([rep1, rep3, rep2]));
      }, pool);

      const dbLaporan = await pool.query<{
        id_tiket: string;
        supporting_report_count: number;
        primary_report_id: string | null;
      }>(
        `SELECT id_tiket, supporting_report_count, primary_report_id
         FROM public.laporan
         WHERE id_tiket = ANY($1::text[])
         ORDER BY id_tiket ASC`,
        [[R1, R2, R3]]
      );
      const byId = new Map(dbLaporan.rows.map((r) => [r.id_tiket, r]));
      assert.equal(byId.get(R2)?.supporting_report_count, 2);
      assert.equal(byId.get(R2)?.primary_report_id, null);
      assert.equal(byId.get(R1)?.supporting_report_count, 0);
      assert.equal(byId.get(R1)?.primary_report_id, R2);
      assert.equal(byId.get(R3)?.supporting_report_count, 0);
      assert.equal(byId.get(R3)?.primary_report_id, R2);

      // Now unlink R1 and verify supporting_report_count drops to 1 and R1.primary_report_id becomes NULL
      const unlinkedR1 = buildFixtureReport(R1, 'Jalan berlubang pendukung 1', {
        primaryReportId: null,
        supportingReportCount: 0,
        reportRelation: {
          relationRole: null,
          primaryReportId: null,
          supportingReportIds: [],
          relationStatus: 'none',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Batalkan relasi R1',
        },
      });
      const stillPrimaryR2 = buildFixtureReport(R2, 'Lubang aspal utama Pasar Ciputat', {
        primaryReportId: null,
        supportingReportCount: 99,
        reportRelation: {
          relationRole: 'primary',
          primaryReportId: null,
          supportingReportIds: [R3],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Tersisa R3',
        },
      });

      await withPgLockedMutationTransaction(async (client) => {
        await syncSnapshotToPostgresTx(client, buildScopedSnapshot([unlinkedR1, stillPrimaryR2, rep3]));
      }, pool);

      const afterUnlink = await pool.query<{
        id_tiket: string;
        supporting_report_count: number;
        primary_report_id: string | null;
      }>(
        `SELECT id_tiket, supporting_report_count, primary_report_id
         FROM public.laporan
         WHERE id_tiket = ANY($1::text[])`,
        [[R1, R2, R3]]
      );
      const afterMap = new Map(afterUnlink.rows.map((r) => [r.id_tiket, r]));
      assert.equal(afterMap.get(R2)?.supporting_report_count, 1);
      assert.equal(afterMap.get(R1)?.primary_report_id, null);
      assert.equal(afterMap.get(R3)?.primary_report_id, R2);
    });

    // =========================================================================
    // Test F — Audit Persistence & Redaction Verification
    // =========================================================================
    await runTest('Test F — Audit Persistence (target_type=relation, reason, metadata_json, bebas rahasia/PII)', async () => {
      const dummyDb = { auditLogs: [] as PgDatabaseSnapshot['auditLogs'] };
      const generatedAudit = appendAuditLog(
        dummyDb as Parameters<typeof appendAuditLog>[0],
        {
          actorId: 'staff-pg-it',
          actorName: 'Verifikator PG19 Test',
          actorRole: 'VERIFIKATOR',
          action: 'REPORT_RELATION_CONFIRMED',
          targetType: 'relation',
          targetId: R2,
          details: `Konfirmasi relasi #${R3} ke utama #${R2} (kontak 081234567890 warga@example.com tok-secret-9999)`,
          reason: 'Konfirmasi klaster Pasar Ciputat warga@example.com',
          metadata: {
            reportId: R2,
            relatedReportId: R3,
            relationAction: 'confirm_supporting',
            primaryReportId: R2,
            supportingReportCount: 1,
            otpCode: '123456',
            trackingToken: 'tok-secret-9999',
            passwordHash: 'PasswordUjiPg123!',
            reporterEmail: 'warga@example.com',
            reporterPhone: '081234567890',
          } as unknown as Record<string, string | number | boolean | null | string[]>,
          ip: '127.0.0.1',
        }
      );
      // Tag ID with isolated run prefix so cleanup targets strictly fixture audit rows
      generatedAudit.id = AUD_1;

      await withPgLockedMutationTransaction(async (client) => {
        await syncSnapshotToPostgresTx(client, buildScopedSnapshot([], [generatedAudit]));
      }, pool);

      const audRes = await pool.query<{
        id: string;
        target_type: string;
        target_id: string | null;
        reason: string | null;
        metadata_json: Record<string, unknown> | null;
        details: string;
        created_at: Date;
      }>(
        `SELECT id, target_type, target_id, reason, metadata_json, details, created_at
         FROM public.audit_logs
         WHERE id = $1`,
        [AUD_1]
      );
      assert.equal(audRes.rowCount, 1);
      const row = audRes.rows[0];
      assert.equal(row.target_type, 'relation');
      assert.equal(row.target_id, R2);
      assert.ok(row.reason && row.reason.length > 0);
      assert.ok(row.created_at instanceof Date && !Number.isNaN(row.created_at.getTime()));
      assert.ok(row.metadata_json && typeof row.metadata_json === 'object');
      assert.equal(row.metadata_json.reportId, R2);
      assert.equal(row.metadata_json.relatedReportId, R3);
      assert.equal(row.metadata_json.relationAction, 'confirm_supporting');
      assert.equal(row.metadata_json.primaryReportId, R2);
      assert.equal(row.metadata_json.supportingReportCount, 1);
      assert.equal(row.metadata_json.otpCode, undefined);
      assert.equal(row.metadata_json.trackingToken, undefined);
      assert.equal(row.metadata_json.passwordHash, undefined);
      assert.equal(row.metadata_json.reporterEmail, undefined);
      assert.equal(row.metadata_json.reporterPhone, undefined);

      const reloaded = await loadSnapshotFromPostgres(pool);
      const reloadedAudit = reloaded.auditLogs.find((a) => a.id === AUD_1);
      assert.ok(reloadedAudit, 'Audit log yang disimpan wajib terbaca kembali oleh loadSnapshotFromPostgres()');
      assert.equal(reloadedAudit.targetType, 'relation');
      assert.equal(reloadedAudit.targetId, R2);
      assert.equal(reloadedAudit.metadata?.relatedReportId, R3);
      assert.equal(reloadedAudit.metadata?.relationAction, 'confirm_supporting');

      const serialized = JSON.stringify(row);
      for (const secretSentinel of [
        '123456',
        'tok-secret-9999',
        'PasswordUjiPg123!',
        '081234567890',
        'warga@example.com',
      ]) {
        assert.ok(
          !serialized.includes(secretSentinel),
          `Audit record di PostgreSQL membocorkan data sensitif: ${secretSentinel}`
        );
      }
    });

    // =========================================================================
    // Test G — Real Transaction Rollback (via real PostgreSQL CHECK constraint violation)
    // =========================================================================
    await runTest('Test G — Real PostgreSQL Transaction Rollback saat SQL CHECK constraint gagal', async () => {
      const nowIso = new Date().toISOString();
      const rbRep1 = buildFixtureReport(RB_R1, 'Laporan Rollback Primary', {
        primaryReportId: null,
        supportingReportCount: 1,
        reportRelation: {
          relationRole: 'primary',
          primaryReportId: null,
          supportingReportIds: [RB_R2],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Harus rollback saat gagal',
        },
      });
      const rbRep2 = buildFixtureReport(RB_R2, 'Laporan Rollback Supporting', {
        primaryReportId: RB_R1,
        supportingReportCount: 0,
        reportRelation: {
          relationRole: 'supporting',
          primaryReportId: RB_R1,
          supportingReportIds: [],
          relationStatus: 'confirmed_supporting',
          relationUpdatedAt: nowIso,
          relationUpdatedBy: 'Verifikator PG19 Test',
          relationReason: 'Harus rollback saat gagal',
        },
      });

      let capturedSqlError: unknown = null;
      try {
        await withPgLockedMutationTransaction(async (client) => {
          // 1. Real writes via repository inside active PostgreSQL transaction
          await syncSnapshotToPostgresTx(client, buildScopedSnapshot([rbRep1, rbRep2]));

          // Verify inside active uncommitted tx that rows are provisionally present
          const inTxRes = await client.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM public.report_relations WHERE primary_report_id = $1`,
            [RB_R1]
          );
          assert.equal(inTxRes.rows[0].cnt, 1);

          // 2. Deterministic REAL SQL failure: violate public.audit_logs.chk_audit_logs_target_type
          await client.query(
            `INSERT INTO public.audit_logs (
               id, actor_id, actor_name, actor_role, action, target_type, target_id, details
             ) VALUES ($1, 'staff-pg-it', 'Tester', 'VERIFIKATOR', 'TEST_ROLLBACK', 'invalid_target_type_for_rollback', $2, 'Trigger real PG CHECK failure')`,
            [RB_AUD_1, RB_R1]
          );
        }, pool);
      } catch (err) {
        capturedSqlError = err;
      }

      assert.ok(capturedSqlError, 'Transaksi wajib gagal ketika melanggar chk_audit_logs_target_type');
      const pgErr = capturedSqlError as { code?: string; constraint?: string };
      assert.equal(pgErr.code, '23514', `Expected SQLSTATE 23514 check_violation, got ${String(pgErr.code)}`);
      assert.equal(pgErr.constraint, 'chk_audit_logs_target_type');
      console.log(`       Verified real PostgreSQL rollback trigger: ${formatPgError(capturedSqlError)}`);

      // Query again from a SEPARATE independent PostgreSQL connection to prove zero partial commit
      const verifyPool = createLockedLocalPgPool(localPgPassword);
      try {
        const verifyRes = await verifyPool.query<{ laporan_cnt: number; rel_cnt: number; aud_cnt: number }>(
          `SELECT
             (SELECT COUNT(*)::int FROM public.laporan WHERE id_tiket IN ($1, $2)) AS laporan_cnt,
             (SELECT COUNT(*)::int FROM public.report_relations WHERE primary_report_id IN ($1, $2) OR related_report_id IN ($1, $2)) AS rel_cnt,
             (SELECT COUNT(*)::int FROM public.audit_logs WHERE id = $3) AS aud_cnt`,
          [RB_R1, RB_R2, RB_AUD_1]
        );
        const v = verifyRes.rows[0];
        assert.equal(v.laporan_cnt, 0, 'Zero partial laporan rows may survive ROLLBACK');
        assert.equal(v.rel_cnt, 0, 'Zero partial report_relations rows may survive ROLLBACK');
        assert.equal(v.aud_cnt, 0, 'Zero partial audit_logs rows may survive ROLLBACK');
      } finally {
        await verifyPool.end();
      }
    });
  } finally {
    try {
      setPostgresPoolOverrideForTesting(null);
      if (prevOverrideEnv === undefined) {
        delete process.env.CIGAP_ALLOW_PG_TEST_OVERRIDE;
      } else {
        process.env.CIGAP_ALLOW_PG_TEST_OVERRIDE = prevOverrideEnv;
      }

      if (preflightPassed) {
        const cleanAudit = await pool.query(
          `DELETE FROM public.audit_logs WHERE id LIKE $1`,
          [`${runPrefix}_%`]
        );
        const cleanRel = await pool.query(
          `DELETE FROM public.report_relations WHERE primary_report_id LIKE $1 OR related_report_id LIKE $1`,
          [`${runPrefix}_%`]
        );
        await pool.query(
          `UPDATE public.laporan SET primary_report_id = NULL WHERE id_tiket LIKE $1`,
          [`${runPrefix}_%`]
        );
        const cleanLaporan = await pool.query(
          `DELETE FROM public.laporan WHERE id_tiket LIKE $1`,
          [`${runPrefix}_%`]
        );
        console.log(
          `[CLEANUP] Prefix ${runPrefix}_% dibersihkan: audit_logs=${cleanAudit.rowCount ?? 0}, report_relations=${cleanRel.rowCount ?? 0}, laporan=${cleanLaporan.rowCount ?? 0}`
        );
      }
    } finally {
      await pool.end().catch(() => {});
    }
  }

  const failed = results.filter((r) => !r.passed);
  console.log('--------------------------------------------------------------');
  console.log(`TOTAL: ${results.length} | PASS: ${results.length - failed.length} | FAIL: ${failed.length}`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal real PG integration test error:', formatPgError(err));
  process.exit(1);
});
