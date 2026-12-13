#!/usr/bin/env tsx
/**
 * CiGap — Isolated Unit Test Suite for Neon Staging Sample Data Seed CLI
 *
 * ZERO real database connections, ZERO real passwords, ZERO SQL executed against Neon/Production.
 * Uses a faithful in-memory transactional PostgreSQL mock (BEGIN/COMMIT/ROLLBACK + real SQL handling)
 * so the actual `withPgTransaction()`, `syncSnapshotToPostgresTx()`, `detectExistingSeedConflictsTx()`,
 * and `verifyPostSeedIntegrityTx()` paths are exercised end-to-end.
 *
 * Covers all 13 mandatory assertions + extra hardening checks:
 *  1.  --target=production (and main/missing/unknown target) rejected
 *  2.  Different Neon / PostgreSQL host rejected
 *  3.  Pooler host (-pooler) rejected
 *  4.  DATABASE_URL alone rejected (zero fallback when DATABASE_URL_UNPOOLED is empty)
 *  5.  Different database pathname rejected
 *  6.  Dry-run (default & explicit) opens ZERO DB connections & executes ZERO SQL
 *  7.  Exact counts of reports (7), reporters (5), static_asset photos (11 / 8 files),
 *      timeline (25), notifications (5), and sequences (report/2026>=7, reporter/2026>=5)
 *  8.  Exact report-reporter links (PLP-2026-001..005) & zero phone/PII fields
 *  9.  Two anonymous reports (CPT-2026-002 & CPT-2026-007) keep id_pelapor = NULL
 *  10. Existing data conflict aborts & rolls back entire transaction without leaking PII
 *  11. Running seed twice is 100% idempotent (zero duplicate rows or timeline IDs)
 *  12. Existing extra staging records (reports, reporters, staff, media, OTP, webhook, higher sequences)
 *      are preserved untouched & zero DELETE/TRUNCATE issued
 *  13. Zero credentials/secrets printed in logs or errors (+ path traversal & prod env guard)
 */
import assert from 'node:assert/strict';
import type { Pool, PoolClient, QueryResult } from 'pg';
import {
  ALLOWED_STAGING_DATABASE_PATHNAME,
  ALLOWED_STAGING_HOSTNAME,
  buildStagingSampleSnapshot,
  MigrationGuardError,
  parseSeedArgs,
  runStagingSeedCli,
  sanitizeSeedErrorText,
  SeedConflictError,
  SeedVerificationError,
  validateStagingSeedTarget,
  validateStaticSamplePhotoAssets,
} from './seed-staging-sample-data.ts';
import { REQUIRED_POSTGRES_TABLES } from '../server/postgresRepo.ts';

// Strictly synthetic placeholder credentials — NEVER a real password
const DUMMY_USER = 'mock_seed_role';
const DUMMY_PASS = 'synthetic_placeholder_secret_9911';
const VALID_STAGING_UNPOOLED_URL = `postgresql://${DUMMY_USER}:${DUMMY_PASS}@${ALLOWED_STAGING_HOSTNAME}${ALLOWED_STAGING_DATABASE_PATHNAME}?sslmode=require`;

interface MockReportRow {
  id_tiket: string;
  id_pelapor: string | null;
  judul: string;
  kategori: string;
  status: string;
  prioritas: string | null;
  kelurahan: string;
  lokasi_alamat: string;
  latitude: number;
  longitude: number;
  is_anonim: boolean;
  identity_mode: string;
  primary_photo_url: string;
  resolved_photo_url: string | null;
  kontak_privat: string | null;
}

interface MockReporterRow {
  id_pelapor: string;
  nama_pelapor: string;
  encrypted_phone: string | null;
  normalized_phone_hash: string | null;
  phone_verified_at: string | null;
}

interface MockPhotoRow {
  id: string;
  id_tiket: string;
  jenis_foto: string;
  storage_provider: string;
  blob_pathname: string | null;
  url: string;
  is_private: boolean;
}

interface MockTimelineRow {
  id: string;
  id_tiket: string;
  status: string;
  title: string;
  actor: string;
}

interface MockNotificationRow {
  id: string;
  id_tiket: string;
  status: string;
  title: string;
  type: string;
}

interface MockDbState {
  tables: string[];
  staff_users: Map<string, { id: string; username: string }>;
  warga_pelapor: Map<string, MockReporterRow>;
  laporan: Map<string, MockReportRow>;
  laporan_foto: Map<string, MockPhotoRow>;
  laporan_timeline: Map<string, MockTimelineRow>;
  notifications: Map<string, MockNotificationRow>;
  ticket_sequences: Map<string, { entity_type: string; year: number; last_seq: number }>;
  otp_challenges: Map<string, { id: string }>;
  webhook_events: Map<string, { event_key: string }>;
  media_objects: Map<string, { id: string }>;
  system_settings: Map<number, { id: number; service_area_name: string }>;
}

function cloneState(s: MockDbState): MockDbState {
  return {
    tables: [...s.tables],
    staff_users: new Map(Array.from(s.staff_users.entries()).map(([k, v]) => [k, { ...v }])),
    warga_pelapor: new Map(Array.from(s.warga_pelapor.entries()).map(([k, v]) => [k, { ...v }])),
    laporan: new Map(Array.from(s.laporan.entries()).map(([k, v]) => [k, { ...v }])),
    laporan_foto: new Map(Array.from(s.laporan_foto.entries()).map(([k, v]) => [k, { ...v }])),
    laporan_timeline: new Map(
      Array.from(s.laporan_timeline.entries()).map(([k, v]) => [k, { ...v }])
    ),
    notifications: new Map(Array.from(s.notifications.entries()).map(([k, v]) => [k, { ...v }])),
    ticket_sequences: new Map(
      Array.from(s.ticket_sequences.entries()).map(([k, v]) => [k, { ...v }])
    ),
    otp_challenges: new Map(Array.from(s.otp_challenges.entries()).map(([k, v]) => [k, { ...v }])),
    webhook_events: new Map(Array.from(s.webhook_events.entries()).map(([k, v]) => [k, { ...v }])),
    media_objects: new Map(Array.from(s.media_objects.entries()).map(([k, v]) => [k, { ...v }])),
    system_settings: new Map(
      Array.from(s.system_settings.entries()).map(([k, v]) => [k, { ...v }])
    ),
  };
}

function createEmptyMockState(tables: string[] = [...REQUIRED_POSTGRES_TABLES]): MockDbState {
  const state: MockDbState = {
    tables,
    staff_users: new Map(),
    warga_pelapor: new Map(),
    laporan: new Map(),
    laporan_foto: new Map(),
    laporan_timeline: new Map(),
    notifications: new Map(),
    ticket_sequences: new Map(),
    otp_challenges: new Map(),
    webhook_events: new Map(),
    media_objects: new Map(),
    system_settings: new Map([[1, { id: 1, service_area_name: 'Kecamatan Ciputat, Kota Tangerang Selatan' }]]),
  };
  return state;
}

function createStatefulMockPgPool(initialState: MockDbState) {
  let committedState = cloneState(initialState);
  let txState: MockDbState | null = null;
  let beginCount = 0;
  let commitCount = 0;
  let rollbackCount = 0;
  let endCount = 0;
  const executedSql: string[] = [];

  const active = () => txState ?? committedState;

  const clientQuery = async (
    sqlRaw: string,
    params: unknown[] = []
  ): Promise<QueryResult<Record<string, unknown>>> => {
    const sql = sqlRaw.replace(/\s+/g, ' ').trim();
    executedSql.push(sql);

    // Strictly forbid destructive SQL in seed workflow
    if (/^\s*(DELETE|TRUNCATE|DROP)\b/i.test(sql)) {
      throw new Error(`Destructive SQL forbidden in staging seed: ${sql}`);
    }

    if (sql === 'BEGIN') {
      beginCount += 1;
      txState = cloneState(committedState);
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Record<string, unknown>>;
    }
    if (sql === 'COMMIT') {
      commitCount += 1;
      if (txState) {
        committedState = txState;
        txState = null;
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Record<string, unknown>>;
    }
    if (sql === 'ROLLBACK') {
      rollbackCount += 1;
      txState = null;
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Record<string, unknown>>;
    }

    const db = active();

    // 1. information_schema.tables
    if (sql.includes('FROM information_schema.tables')) {
      const rows = db.tables.map((table_name) => ({ table_name }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 2. Side-effect baseline query
    if (sql.includes('AS otp_challenges') && sql.includes('AS webhook_events')) {
      const rows = [
        {
          otp_challenges: db.otp_challenges.size,
          webhook_events: db.webhook_events.size,
          media_objects: db.media_objects.size,
        },
      ];
      return { rows, rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 3. Totals query
    if (sql.includes('AS static_photos') && sql.includes('AS timeline')) {
      let staticPhotos = 0;
      for (const p of db.laporan_foto.values()) {
        if (p.storage_provider === 'static_asset') staticPhotos += 1;
      }
      const rows = [
        {
          reports: db.laporan.size,
          reporters: db.warga_pelapor.size,
          static_photos: staticPhotos,
          timeline: db.laporan_timeline.size,
          notifications: db.notifications.size,
        },
      ];
      return { rows, rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 4. SELECT FROM laporan WHERE id_tiket = ANY($1::text[])
    if (sql.startsWith('SELECT') && sql.includes('FROM laporan WHERE id_tiket = ANY')) {
      const ids = new Set((params[0] as string[]) || []);
      const rows = Array.from(db.laporan.values())
        .filter((r) => ids.has(r.id_tiket))
        .sort((a, b) => a.id_tiket.localeCompare(b.id_tiket))
        .map((r) => ({ ...r }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 5. SELECT FROM warga_pelapor WHERE id_pelapor = ANY($1::text[])
    if (sql.startsWith('SELECT') && sql.includes('FROM warga_pelapor WHERE id_pelapor = ANY')) {
      const ids = new Set((params[0] as string[]) || []);
      const rows = Array.from(db.warga_pelapor.values())
        .filter((r) => ids.has(r.id_pelapor))
        .sort((a, b) => a.id_pelapor.localeCompare(b.id_pelapor))
        .map((r) => ({ ...r }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 6. SELECT FROM laporan_foto WHERE id = ANY($1::text[])
    if (sql.startsWith('SELECT') && sql.includes('FROM laporan_foto WHERE id = ANY')) {
      const ids = new Set((params[0] as string[]) || []);
      const rows = Array.from(db.laporan_foto.values())
        .filter((p) => ids.has(p.id))
        .map((p) => ({ ...p }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 7. SELECT FROM laporan_foto WHERE id_tiket = ANY($1::text[]) AND storage_provider = 'static_asset'
    if (
      sql.startsWith('SELECT') &&
      sql.includes("FROM laporan_foto WHERE id_tiket = ANY($1::text[]) AND storage_provider = 'static_asset'")
    ) {
      const ids = new Set((params[0] as string[]) || []);
      const rows = Array.from(db.laporan_foto.values())
        .filter((p) => ids.has(p.id_tiket) && p.storage_provider === 'static_asset')
        .map((p) => ({ ...p }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 8. SELECT FROM laporan_timeline WHERE id = ANY($1::text[])
    if (sql.startsWith('SELECT') && sql.includes('FROM laporan_timeline WHERE id = ANY')) {
      const ids = new Set((params[0] as string[]) || []);
      const rows = Array.from(db.laporan_timeline.values())
        .filter((t) => ids.has(t.id))
        .map((t) => ({ ...t }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 9. SELECT FROM laporan_timeline WHERE id_tiket = ANY($1::text[])
    if (sql.startsWith('SELECT') && sql.includes('FROM laporan_timeline WHERE id_tiket = ANY')) {
      const ids = new Set((params[0] as string[]) || []);
      const rows = Array.from(db.laporan_timeline.values())
        .filter((t) => ids.has(t.id_tiket))
        .map((t) => ({ ...t }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 10. SELECT FROM notifications WHERE id = ANY($1::text[])
    if (sql.startsWith('SELECT') && sql.includes('FROM notifications WHERE id = ANY')) {
      const ids = new Set((params[0] as string[]) || []);
      const rows = Array.from(db.notifications.values())
        .filter((n) => ids.has(n.id))
        .map((n) => ({ ...n }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 11. SELECT FROM notifications n INNER JOIN laporan l
    if (sql.startsWith('SELECT') && sql.includes('FROM notifications n INNER JOIN laporan l')) {
      const ids = new Set((params[0] as string[]) || []);
      const rows = Array.from(db.notifications.values())
        .filter((n) => ids.has(n.id) && db.laporan.has(n.id_tiket))
        .map((n) => ({ id: n.id, id_tiket: n.id_tiket }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 12. SELECT FROM ticket_sequences
    if (sql.startsWith('SELECT') && sql.includes('FROM ticket_sequences')) {
      const year = Number(params[0]);
      const rows = Array.from(db.ticket_sequences.values())
        .filter((s) => s.year === year)
        .map((s) => ({ ...s }));
      return { rows, rowCount: rows.length } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 13. INSERT INTO warga_pelapor ... ON CONFLICT (id_pelapor) DO NOTHING
    if (sql.startsWith('INSERT INTO warga_pelapor')) {
      const id = String(params[0]);
      if (!db.warga_pelapor.has(id)) {
        db.warga_pelapor.set(id, {
          id_pelapor: id,
          nama_pelapor: String(params[1]),
          encrypted_phone: (params[2] as string | null) ?? null,
          normalized_phone_hash: (params[3] as string | null) ?? null,
          phone_verified_at: params[4] ? new Date(params[4] as Date).toISOString() : null,
        });
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 14. INSERT INTO laporan ... ON CONFLICT (id_tiket) DO NOTHING
    if (sql.startsWith('INSERT INTO laporan (')) {
      const id = String(params[0]);
      if (!db.laporan.has(id)) {
        const repId = (params[1] as string | null) ?? null;
        if (repId !== null && !db.warga_pelapor.has(repId)) {
          throw new Error(`FK violation: laporan.id_pelapor=${repId} not found in warga_pelapor`);
        }
        db.laporan.set(id, {
          id_tiket: id,
          id_pelapor: repId,
          judul: String(params[2]),
          kategori: String(params[4]),
          status: String(params[6]),
          prioritas: (params[7] as string | null) ?? null,
          kelurahan: String(params[10]),
          lokasi_alamat: String(params[11]),
          latitude: Number(params[12]),
          longitude: Number(params[13]),
          kontak_privat: (params[15] as string | null) ?? null,
          is_anonim: Boolean(params[16]),
          identity_mode: String(params[17]),
          primary_photo_url: String(params[24] ?? ''),
          resolved_photo_url: (params[25] as string | null) ?? null,
        });
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 15. INSERT INTO laporan_foto ... ON CONFLICT (id) DO NOTHING
    if (sql.startsWith('INSERT INTO laporan_foto')) {
      const id = String(params[0]);
      const reportId = String(params[1]);
      if (!db.laporan.has(reportId)) {
        throw new Error(`FK violation: laporan_foto.id_tiket=${reportId} not found in laporan`);
      }
      const isResolved = sql.includes("'hasil_penanganan'");
      if (!db.laporan_foto.has(id)) {
        db.laporan_foto.set(id, {
          id,
          id_tiket: reportId,
          jenis_foto: isResolved ? 'hasil_penanganan' : 'bukti_pelapor',
          storage_provider: String(params[2]),
          blob_pathname: (params[3] as string | null) ?? null,
          url: String(params[4]),
          is_private: Boolean(params[5]),
        });
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 16. INSERT INTO laporan_timeline ... ON CONFLICT (id) DO NOTHING
    if (sql.startsWith('INSERT INTO laporan_timeline')) {
      const id = String(params[0]);
      const reportId = String(params[1]);
      if (!db.laporan.has(reportId)) {
        throw new Error(`FK violation: laporan_timeline.id_tiket=${reportId} not found in laporan`);
      }
      if (!db.laporan_timeline.has(id)) {
        db.laporan_timeline.set(id, {
          id,
          id_tiket: reportId,
          status: String(params[2]),
          title: String(params[3]),
          actor: String(params[5]),
        });
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 17. INSERT INTO notifications ... ON CONFLICT (id) DO NOTHING
    if (sql.startsWith('INSERT INTO notifications')) {
      const id = String(params[0]);
      const reportId = String(params[1]);
      if (!db.laporan.has(reportId)) {
        throw new Error(`FK violation: notifications.id_tiket=${reportId} not found in laporan`);
      }
      if (!db.notifications.has(id)) {
        db.notifications.set(id, {
          id,
          id_tiket: reportId,
          status: String(params[3]),
          title: String(params[4]),
          type: String(params[6]),
        });
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 18. INSERT INTO ticket_sequences ... GREATEST(last_seq, EXCLUDED.last_seq)
    if (sql.startsWith('INSERT INTO ticket_sequences')) {
      const entityType = sql.includes("'reporter'") ? 'reporter' : 'report';
      const year = Number(params[0]);
      const seq = Number(params[1]);
      const key = `${entityType}:${year}`;
      const existing = db.ticket_sequences.get(key);
      db.ticket_sequences.set(key, {
        entity_type: entityType,
        year,
        last_seq: existing ? Math.max(existing.last_seq, seq) : seq,
      });
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    // 19. INSERT INTO system_settings ... ON CONFLICT (id) DO NOTHING
    if (sql.startsWith('INSERT INTO system_settings')) {
      if (!db.system_settings.has(1)) {
        db.system_settings.set(1, { id: 1, service_area_name: String(params[0]) });
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Record<string, unknown>>;
    }

    throw new Error(`Unexpected SQL in mock PG pool: ${sql}`);
  };

  const mockPool = {
    connect: async (): Promise<PoolClient> =>
      ({
        query: clientQuery,
        release: () => {},
      }) as unknown as PoolClient,
    query: clientQuery,
    end: async () => {
      endCount += 1;
    },
  } as unknown as Pool;

  return {
    mockPool,
    getState: () => committedState,
    getStats: () => ({
      beginCount,
      commitCount,
      rollbackCount,
      endCount,
      executedSql: [...executedSql],
    }),
  };
}

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    results.push({ name, passed: true, detail: 'OK' });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ name, passed: false, detail });
    console.error(`[FAIL] ${name}\n  ${detail}`);
  }
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP NEON STAGING SAMPLE SEED — ISOLATED UNIT TEST SUITE');
  console.log('==============================================================');

  // 1. --target=production (plus main, omitted, duplicate, unknown) rejected
  await runTest('1. --target=production, main, hilang, duplikat, & unknown flag ditolak', async () => {
    const blockedArgvs = [
      ['--target=production', '--dry-run'],
      ['--target=production', '--apply'],
      ['--target=main', '--dry-run'],
      ['--target=main', '--apply'],
      ['--target=prod', '--apply'],
      ['--dry-run'], // Missing explicit --target=staging
      ['--apply'], // Missing explicit --target=staging
      ['--target=staging', '--target=production'],
      ['--target=staging', '--apply', '--dry-run'],
      ['--target=staging', '--force'],
    ];

    for (const argv of blockedArgvs) {
      let poolCreated = false;
      await assert.rejects(
        () =>
          runStagingSeedCli({
            argv,
            env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
            deps: {
              createPool: () => {
                poolCreated = true;
                throw new Error('createPool must never be called');
              },
              log: () => {},
            },
          }),
        (err: unknown) => err instanceof MigrationGuardError
      );
      assert.equal(poolCreated, false, `createPool should not run for argv: ${argv.join(' ')}`);
    }

    // Also block VERCEL_ENV=production and branch main even if --target=staging
    assert.throws(
      () =>
        validateStagingSeedTarget({
          target: 'staging',
          env: {
            DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL,
            VERCEL_ENV: 'production',
          },
        }),
      (err: unknown) => err instanceof MigrationGuardError
    );
    assert.throws(
      () =>
        validateStagingSeedTarget({
          target: 'staging',
          env: {
            DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL,
            VERCEL_GIT_COMMIT_REF: 'main',
          },
        }),
      (err: unknown) => err instanceof MigrationGuardError
    );
  });

  // 2. Different Neon / PostgreSQL host rejected
  await runTest('2. Host Neon lain & host PostgreSQL non-staging ditolak', () => {
    const badHosts = [
      `postgresql://${DUMMY_USER}:${DUMMY_PASS}@ep-prod-cigap-1234.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`,
      `postgresql://${DUMMY_USER}:${DUMMY_PASS}@localhost:5432/neondb`,
      `postgresql://${DUMMY_USER}:${DUMMY_PASS}@${ALLOWED_STAGING_HOSTNAME}.attacker.example/neondb`,
    ];
    for (const url of badHosts) {
      assert.throws(
        () =>
          validateStagingSeedTarget({
            target: 'staging',
            env: { DATABASE_URL_UNPOOLED: url },
          }),
        (err: unknown) => {
          assert.ok(err instanceof MigrationGuardError);
          assert.ok(!err.message.includes(DUMMY_PASS));
          return true;
        }
      );
    }
  });

  // 3. Pooler host (-pooler) rejected
  await runTest('3. Host pooler (-pooler) ditolak', () => {
    const poolerUrl = `postgresql://${DUMMY_USER}:${DUMMY_PASS}@ep-autumn-grass-bi67ubq5-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`;
    assert.throws(
      () =>
        validateStagingSeedTarget({
          target: 'staging',
          env: { DATABASE_URL_UNPOOLED: poolerUrl },
        }),
      (err: unknown) => {
        assert.ok(err instanceof MigrationGuardError);
        assert.match(err.message, /pooler/i);
        assert.ok(!err.message.includes(DUMMY_PASS));
        return true;
      }
    );
  });

  // 4. DATABASE_URL alone rejected (zero fallback)
  await runTest('4. DATABASE_URL saja ditolak (tanpa fallback dari DATABASE_URL_UNPOOLED)', async () => {
    let poolCreated = false;
    await assert.rejects(
      () =>
        runStagingSeedCli({
          argv: ['--target=staging', '--apply'],
          env: {
            DATABASE_URL: VALID_STAGING_UNPOOLED_URL,
            DATABASE_URL_UNPOOLED: '',
          },
          deps: {
            createPool: () => {
              poolCreated = true;
              throw new Error('createPool must never be called');
            },
            log: () => {},
          },
        }),
      (err: unknown) => {
        assert.ok(err instanceof MigrationGuardError);
        assert.match(err.message, /DATABASE_URL_UNPOOLED/);
        return true;
      }
    );
    assert.equal(poolCreated, false);
  });

  // 5. Different database pathname rejected
  await runTest('5. Pathname database selain /neondb ditolak', () => {
    for (const badPath of ['/postgres', '/cigap_prod', '/', '/neondb_copy', '/NEONDB']) {
      const url = `postgresql://${DUMMY_USER}:${DUMMY_PASS}@${ALLOWED_STAGING_HOSTNAME}${badPath}?sslmode=require`;
      assert.throws(
        () =>
          validateStagingSeedTarget({
            target: 'staging',
            env: { DATABASE_URL_UNPOOLED: url },
          }),
        (err: unknown) => {
          assert.ok(err instanceof MigrationGuardError);
          assert.match(err.message, /pathname|\/neondb/i);
          assert.ok(!err.message.includes(DUMMY_PASS));
          return true;
        }
      );
    }
  });

  // 6. Dry-run (default without --apply AND explicit --dry-run) opens ZERO DB connections
  await runTest('6. Mode dry-run (default & eksplisit) tidak membuka koneksi DB dan tidak menjalankan SQL', async () => {
    for (const argv of [['--target=staging'], ['--target=staging', '--dry-run']]) {
      let createPoolCalls = 0;
      const logs: string[] = [];

      const parsed = parseSeedArgs(argv);
      assert.equal(parsed.dryRun, true);
      assert.equal(parsed.apply, false);

      const res = await runStagingSeedCli({
        argv,
        env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
        deps: {
          createPool: () => {
            createPoolCalls += 1;
            throw new Error('Dry-run must NEVER open DB pool');
          },
          log: (line) => logs.push(line),
        },
      });

      assert.equal(res.mode, 'seed-dry-run');
      assert.equal(res.dbConnected, false);
      assert.equal(res.sqlExecuted, false);
      assert.equal(createPoolCalls, 0);
      assert.equal(res.plannedCounts.reports, 7);
      assert.equal(res.plannedCounts.reporters, 5);
      assert.equal(res.plannedCounts.anonymousReports, 2);
      assert.equal(res.plannedCounts.uniqueStaticFiles, 8);
      assert.equal(res.plannedCounts.photos, 11);
      assert.equal(res.plannedCounts.timeline, 25);
      assert.equal(res.plannedCounts.notifications, 5);
      assert.equal(res.plannedCounts.reportSequence2026, 7);
      assert.equal(res.plannedCounts.reporterSequence2026, 5);

      const joined = logs.join('\n');
      assert.ok(!joined.includes(DUMMY_USER));
      assert.ok(!joined.includes(DUMMY_PASS));
      assert.ok(!joined.includes('postgresql://'));
    }
  });

  // 7. Exact counts of reports, reporters, static_asset photos, timeline, notifications, sequences
  await runTest('7. Jumlah laporan (7), pelapor (5), foto static_asset (11/8 file), timeline (25), notifikasi (5), & sequence sesuai', async () => {
    const mock = createStatefulMockPgPool(createEmptyMockState());
    const logs: string[] = [];

    const res = await runStagingSeedCli({
      argv: ['--target=staging', '--apply'],
      env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
      deps: {
        createPool: () => mock.mockPool,
        log: (line) => logs.push(line),
      },
    });

    assert.equal(res.mode, 'seed-apply');
    assert.equal(res.dbConnected, true);
    assert.equal(res.sqlExecuted, true);
    assert.ok(res.verifiedCounts);
    assert.equal(res.verifiedCounts.reports, 7);
    assert.equal(res.verifiedCounts.reporters, 5);
    assert.equal(res.verifiedCounts.anonymousReports, 2);
    assert.equal(res.verifiedCounts.staticPhotos, 11);
    assert.equal(res.verifiedCounts.timeline, 25);
    assert.equal(res.verifiedCounts.notifications, 5);
    assert.equal(res.verifiedCounts.reportSequence2026, 7);
    assert.equal(res.verifiedCounts.reporterSequence2026, 5);
    assert.equal(res.verifiedCounts.otpChallenges, 0);
    assert.equal(res.verifiedCounts.webhookEvents, 0);
    assert.equal(res.verifiedCounts.mediaObjects, 0);

    const state = mock.getState();
    assert.equal(state.staff_users.size, 0, 'Must NEVER seed hardcoded staff_users');
    assert.equal(state.media_objects.size, 0, 'Must NEVER create fake media_objects for static assets');
    assert.equal(state.otp_challenges.size, 0, 'Must NEVER create fake OTP challenges');
    assert.equal(state.webhook_events.size, 0, 'Must NEVER create fake webhook events');

    for (const photo of state.laporan_foto.values()) {
      assert.equal(photo.storage_provider, 'static_asset');
      assert.equal(photo.is_private, false);
      assert.ok(photo.url.startsWith('/assets/images/'));
    }

    const stats = mock.getStats();
    assert.equal(stats.beginCount, 1);
    assert.equal(stats.commitCount, 1);
    assert.equal(stats.rollbackCount, 0);
    assert.equal(stats.endCount, 1);
  });

  // 8. Report-reporter relationship mapping & zero phone/PII fields
  await runTest('8. Relasi laporan-pelapor (PLP-2026-001..005) tepat & tanpa nomor HP/hash', () => {
    const snapshot = buildStagingSampleSnapshot();
    const expectedMapping: Array<[string, string, string]> = [
      ['CPT-2026-001', 'PLP-2026-001', 'Bambang Sudarsono'],
      ['CPT-2026-003', 'PLP-2026-002', 'Siti Rahmawati'],
      ['CPT-2026-004', 'PLP-2026-003', 'H. Suwandi (Ketua RT 03)'],
      ['CPT-2026-005', 'PLP-2026-004', 'Ananda Putri (Mahasiswi)'],
      ['CPT-2026-006', 'PLP-2026-005', 'Drs. Supardi'],
    ];

    const reportById = new Map(snapshot.reports.map((r) => [r.id, r]));
    const reporterById = new Map(snapshot.reporters.map((p) => [p.id_pelapor, p]));

    assert.equal(snapshot.reporters.length, 5);
    for (const [ticketId, expectedPlpId, expectedName] of expectedMapping) {
      const report = reportById.get(ticketId);
      assert.ok(report, `Missing report ${ticketId}`);
      assert.equal(report.reporterId, expectedPlpId);
      assert.equal(report.reporterPhone, undefined);
      assert.equal(report.contactVerificationStatus, 'none');

      const reporter = reporterById.get(expectedPlpId);
      assert.ok(reporter, `Missing reporter ${expectedPlpId}`);
      assert.equal(reporter.nama_pelapor, expectedName);
      assert.equal(reporter.encrypted_phone, undefined);
      assert.equal(reporter.normalizedPhoneHash, undefined);
      assert.equal(reporter.phone_verified_at, undefined);
    }
  });

  // 9. Two anonymous reports remain id_pelapor = NULL
  await runTest('9. Dua laporan anonim (CPT-2026-002 & CPT-2026-007) tetap id_pelapor NULL', async () => {
    const mock = createStatefulMockPgPool(createEmptyMockState());
    await runStagingSeedCli({
      argv: ['--target=staging', '--apply'],
      env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
      deps: { createPool: () => mock.mockPool, log: () => {} },
    });

    const state = mock.getState();
    const r002 = state.laporan.get('CPT-2026-002');
    const r007 = state.laporan.get('CPT-2026-007');
    assert.ok(r002);
    assert.ok(r007);
    assert.equal(r002.id_pelapor, null);
    assert.equal(r002.is_anonim, true);
    assert.equal(r002.identity_mode, 'fully_anonymous');
    assert.equal(r007.id_pelapor, null);
    assert.equal(r007.is_anonim, true);
    assert.equal(r007.identity_mode, 'fully_anonymous');
  });

  // 10. Existing data conflict aborts & rolls back entire transaction WITHOUT leaking PII
  await runTest('10. Konflik data existing membatalkan seluruh transaksi (ROLLBACK) tanpa membocorkan PII', async () => {
    // Case A: Existing CPT-2026-001 has different title / citizen data
    const conflictStateA = createEmptyMockState();
    conflictStateA.laporan.set('CPT-2026-001', {
      id_tiket: 'CPT-2026-001',
      id_pelapor: null,
      judul: 'Laporan Uji Konflik Berbeda',
      kategori: 'jalan_rusak',
      status: 'diterima',
      prioritas: 'rendah',
      kelurahan: 'Ciputat',
      lokasi_alamat: 'Jl. Uji Berbeda',
      latitude: -6.3115,
      longitude: 106.7452,
      is_anonim: false,
      identity_mode: 'identified',
      primary_photo_url: '',
      resolved_photo_url: null,
      kontak_privat: 'enc:v1:fake:tag:cipher',
    });
    const mockA = createStatefulMockPgPool(conflictStateA);

    await assert.rejects(
      () =>
        runStagingSeedCli({
          argv: ['--target=staging', '--apply'],
          env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
          deps: { createPool: () => mockA.mockPool, log: () => {} },
        }),
      (err: unknown) => {
        assert.ok(err instanceof SeedConflictError);
        assert.match(err.message, /laporan:CPT-2026-001/);
        assert.ok(!err.message.includes('Laporan Uji Konflik Berbeda'), 'Must not leak existing title');
        assert.ok(!err.message.includes('enc:v1:fake:tag:cipher'), 'Must not leak kontak_privat');
        return true;
      }
    );

    const statsA = mockA.getStats();
    assert.equal(statsA.beginCount, 1);
    assert.equal(statsA.commitCount, 0);
    assert.equal(statsA.rollbackCount, 1);
    assert.equal(mockA.getState().laporan.size, 1, 'Rollback must leave zero newly inserted reports');
    assert.equal(mockA.getState().warga_pelapor.size, 0, 'Rollback must leave zero newly inserted reporters');

    // Case B: Existing PLP-2026-001 holds real citizen name + phone (must abort & never expose PII)
    const conflictStateB = createEmptyMockState();
    const secretCitizenName = 'Nama Rahasia Warga Asli';
    const secretEncryptedPhone = 'enc:v1:001122:334455:667788';
    conflictStateB.warga_pelapor.set('PLP-2026-001', {
      id_pelapor: 'PLP-2026-001',
      nama_pelapor: secretCitizenName,
      encrypted_phone: secretEncryptedPhone,
      normalized_phone_hash: 'abcdef1234567890',
      phone_verified_at: '2026-11-18T00:00:00.000Z',
    });
    const mockB = createStatefulMockPgPool(conflictStateB);

    await assert.rejects(
      () =>
        runStagingSeedCli({
          argv: ['--target=staging', '--apply'],
          env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
          deps: { createPool: () => mockB.mockPool, log: () => {} },
        }),
      (err: unknown) => {
        assert.ok(err instanceof SeedConflictError);
        assert.match(err.message, /warga_pelapor:PLP-2026-001/);
        assert.ok(!err.message.includes(secretCitizenName), 'Must NEVER leak citizen name');
        assert.ok(!err.message.includes(secretEncryptedPhone), 'Must NEVER leak encrypted phone');
        assert.ok(!err.message.includes('abcdef1234567890'), 'Must NEVER leak phone hash');
        return true;
      }
    );
    assert.equal(mockB.getStats().rollbackCount, 1);
    assert.equal(mockB.getStats().commitCount, 0);

    // Case C: Missing required schema table causes rollback
    const incompleteSchemaState = createEmptyMockState(
      REQUIRED_POSTGRES_TABLES.filter((t) => t !== 'ticket_sequences')
    );
    const mockC = createStatefulMockPgPool(incompleteSchemaState);
    await assert.rejects(
      () =>
        runStagingSeedCli({
          argv: ['--target=staging', '--apply'],
          env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
          deps: { createPool: () => mockC.mockPool, log: () => {} },
        }),
      (err: unknown) => {
        assert.ok(err instanceof SeedVerificationError);
        assert.match(err.message, /ticket_sequences/);
        return true;
      }
    );
    assert.equal(mockC.getStats().rollbackCount, 1);
    assert.equal(mockC.getStats().commitCount, 0);
  });

  // 11. Running seed twice is 100% idempotent (zero duplicate rows or double-prefixed timeline IDs)
  await runTest('11. Menjalankan seed dua kali berturut-turut tidak menggandakan data', async () => {
    const mock = createStatefulMockPgPool(createEmptyMockState());

    const first = await runStagingSeedCli({
      argv: ['--target=staging', '--apply'],
      env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
      deps: { createPool: () => mock.mockPool, log: () => {} },
    });

    const second = await runStagingSeedCli({
      argv: ['--target=staging', '--apply'],
      env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
      deps: { createPool: () => mock.mockPool, log: () => {} },
    });

    assert.deepEqual(second.verifiedCounts, first.verifiedCounts);
    const state = mock.getState();
    assert.equal(state.laporan.size, 7);
    assert.equal(state.warga_pelapor.size, 5);
    assert.equal(state.laporan_foto.size, 11);
    assert.equal(state.laporan_timeline.size, 25);
    assert.equal(state.notifications.size, 5);

    for (const tl of state.laporan_timeline.values()) {
      assert.ok(
        !tl.id.startsWith(`${tl.id_tiket}:${tl.id_tiket}:`),
        `Timeline ID must not double-prefix: ${tl.id}`
      );
    }
  });

  // 12. Existing extra staging data is preserved untouched & higher ticket sequences are never lowered
  await runTest('12. Data tambahan yang sudah ada tetap utuh & sequence lebih tinggi tidak diturunkan', async () => {
    const preExisting = createEmptyMockState();
    preExisting.staff_users.set('stf-existing-1', { id: 'stf-existing-1', username: 'admin_staging' });
    preExisting.warga_pelapor.set('PLP-2026-009', {
      id_pelapor: 'PLP-2026-009',
      nama_pelapor: 'Pelapor Uji Tambahan',
      encrypted_phone: null,
      normalized_phone_hash: null,
      phone_verified_at: null,
    });
    preExisting.laporan.set('CPT-2026-012', {
      id_tiket: 'CPT-2026-012',
      id_pelapor: 'PLP-2026-009',
      judul: 'Laporan Uji Staging Tambahan',
      kategori: 'lingkungan',
      status: 'diterima',
      prioritas: 'sedang',
      kelurahan: 'Serua',
      lokasi_alamat: 'Jl. Uji Staging',
      latitude: -6.3092,
      longitude: 106.71435,
      is_anonim: false,
      identity_mode: 'identified',
      primary_photo_url: '/api/media/med-existing-1',
      resolved_photo_url: null,
      kontak_privat: null,
    });
    preExisting.media_objects.set('med-existing-1', { id: 'med-existing-1' });
    preExisting.otp_challenges.set('otp-existing-1', { id: 'otp-existing-1' });
    preExisting.webhook_events.set('wh-existing-1', { event_key: 'wh-existing-1' });
    preExisting.ticket_sequences.set('report:2026', {
      entity_type: 'report',
      year: 2026,
      last_seq: 12,
    });
    preExisting.ticket_sequences.set('reporter:2026', {
      entity_type: 'reporter',
      year: 2026,
      last_seq: 9,
    });

    const mock = createStatefulMockPgPool(preExisting);
    const res = await runStagingSeedCli({
      argv: ['--target=staging', '--apply'],
      env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
      deps: { createPool: () => mock.mockPool, log: () => {} },
    });

    const state = mock.getState();
    assert.equal(state.laporan.size, 8, '7 seed + 1 existing extra report');
    assert.ok(state.laporan.has('CPT-2026-012'));
    assert.equal(state.warga_pelapor.size, 6, '5 seed + 1 existing extra reporter');
    assert.ok(state.warga_pelapor.has('PLP-2026-009'));
    assert.equal(state.staff_users.size, 1);
    assert.ok(state.staff_users.has('stf-existing-1'));
    assert.equal(state.media_objects.size, 1);
    assert.equal(state.otp_challenges.size, 1);
    assert.equal(state.webhook_events.size, 1);
    assert.equal(state.ticket_sequences.get('report:2026')?.last_seq, 12, 'Higher report sequence preserved');
    assert.equal(state.ticket_sequences.get('reporter:2026')?.last_seq, 9, 'Higher reporter sequence preserved');
    assert.equal(res.verifiedCounts?.reportSequence2026, 12);
    assert.equal(res.verifiedCounts?.reporterSequence2026, 9);

    const destructiveQueries = mock
      .getStats()
      .executedSql.filter((q) => /\b(DELETE|TRUNCATE|DROP)\b/i.test(q));
    assert.equal(destructiveQueries.length, 0, 'Zero DELETE/TRUNCATE/DROP queries allowed');
  });

  // 13. Zero credentials/secrets leaked in logs or errors + static photo path traversal protection
  await runTest('13. Tidak ada kredensial/secret tercetak & path traversal foto statis ditolak', async () => {
    const logs: string[] = [];
    const mock = createStatefulMockPgPool(createEmptyMockState());

    await runStagingSeedCli({
      argv: ['--target=staging', '--apply'],
      env: {
        DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL,
        BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_synthetic_secret_token_999',
        OTP_HASH_SECRET: 'synthetic_otp_hash_secret_value_should_never_log',
      },
      deps: {
        createPool: () => mock.mockPool,
        log: (line) => logs.push(line),
      },
    });

    const allLogs = logs.join('\n');
    assert.ok(!allLogs.includes(DUMMY_USER), 'Username must never appear in logs');
    assert.ok(!allLogs.includes(DUMMY_PASS), 'Password must never appear in logs');
    assert.ok(!allLogs.includes('postgresql://'), 'Raw connection URL must never appear in logs');
    assert.ok(!allLogs.includes('vercel_blob_rw_synthetic'), 'Blob token must never appear in logs');
    assert.ok(!allLogs.includes('synthetic_otp_hash_secret'), 'OTP secret must never appear in logs');

    const redacted = sanitizeSeedErrorText(
      `Failed connecting to ${VALID_STAGING_UNPOOLED_URL} with Bearer secret_jwt_xyz and ?token=abc123`
    );
    assert.ok(!redacted.includes(DUMMY_PASS));
    assert.ok(!redacted.includes(DUMMY_USER));
    assert.ok(!redacted.includes('secret_jwt_xyz'));
    assert.ok(!redacted.includes('abc123'));
    assert.ok(redacted.includes('[REDACTED_DATABASE_URL]'));

    // Path traversal protection on static photos
    const baseSnapshot = buildStagingSampleSnapshot();
    const tamperedReports = baseSnapshot.reports.map((r, idx) =>
      idx === 0
        ? {
            ...r,
            photos: [{ id: 'ph-bad', url: '/assets/images/../../package.json', uploadedAt: r.createdAt }],
          }
        : r
    );
    assert.throws(
      () => validateStaticSamplePhotoAssets(tamperedReports, process.cwd()),
      (err: unknown) => {
        assert.ok(err instanceof MigrationGuardError);
        assert.match(err.message, /traversal/i);
        return true;
      }
    );
  });

  const failed = results.filter((r) => !r.passed);
  console.log('==============================================================');
  console.log(
    `TOTAL: ${results.length} tests | PASS: ${results.length - failed.length} | FAIL: ${failed.length}`
  );
  console.log('==============================================================');

  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[FATAL TEST ERROR]', sanitizeSeedErrorText(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
