#!/usr/bin/env tsx
/**
 * CiGap — PostgreSQL Staging Audit Fixes Regression Test Suite (Isolated, Zero External DB Writes)
 *
 * Covers Audit Items B through K:
 *  1. Timeline ID normalization & multi-cycle save/load idempotency (no CPT-2026-001:CPT-2026-001 duplication)
 *  2. Cross-instance PostgreSQL advisory lock (pg_advisory_xact_lock) & atomic ticket/reporter sequences
 *  3. Photo storage metadata resolution (no hardcoded 'vercel_blob') & runtime ON CONFLICT DO UPDATE
 *  4. Inline base64 photo persistence (private media in local JSON mode, safe HTTP 503 block on Vercel without Blob/S3)
 *  5. Preflight checker legacy_data_integrity in PostgreSQL mode (CPT-2026-001..007 + PLP-2026-001)
 *  6. PostgreSQL serverless pool timeout configuration (runtime vs migration timeouts)
 *  7. JSON Production mode end-to-end compatibility & /api/uploads response contract (id + url)
 *
 * SAFETY:
 * - NEVER connects to Neon or Production databases.
 * - NEVER modifies workspace data/cigap-db.json (verified via SHA-256 before & after).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import {
  allocateUniqueReporterIdTx,
  allocateUniqueTicketIdTx,
  CIGAP_PG_MUTATION_ADVISORY_LOCK_KEY,
  createServerlessPool,
  DEFAULT_RUNTIME_POOL_TIMEOUTS,
  getActivePgTxClient,
  MIGRATION_POOL_TIMEOUTS,
  normalizeTimelineStepId,
  resolvePhotoStorageMetadata,
  syncSnapshotToPostgresTx,
  withPgLockedMutationTransaction,
  type PgDatabaseSnapshot,
  type PgMediaObjectRecord,
  type PostgresHealthReport,
} from '../server/postgresRepo.ts';
import { inspectLegacyPostgresIntegrity } from '../server/preflightChecker.ts';

const VALID_1X1_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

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
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ name, passed: false, detail: msg });
    console.error(`[FAIL] ${name}\n  ${msg}`);
  }
}

/**
 * In-memory transactional PostgreSQL Pool mock supporting:
 * - Real async mutex for pg_advisory_xact_lock($1) released on COMMIT/ROLLBACK
 * - Atomic ticket_sequences upsert + RETURNING
 * - laporan_timeline upsert tracking (for multi-cycle save/load duplication regression test)
 * - SQL log capture for inspecting laporan_foto ON CONFLICT behavior
 */
function createInMemoryTxPgMock() {
  let advisoryHeld = false;
  const advisoryWaiters: Array<() => void> = [];
  const sequences = new Map<string, number>();
  const timelineRows = new Map<
    string,
    { id: string; id_tiket: string; status: string; title: string }
  >();
  const executedSql: Array<{ sql: string; params: unknown[] }> = [];

  const acquireAdvisory = async (): Promise<void> => {
    if (!advisoryHeld) {
      advisoryHeld = true;
      return;
    }
    await new Promise<void>((resolve) => {
      advisoryWaiters.push(resolve);
    });
    advisoryHeld = true;
  };

  const releaseAdvisory = (): void => {
    if (!advisoryHeld) return;
    advisoryHeld = false;
    const next = advisoryWaiters.shift();
    if (next) next();
  };

  const mockPool = {
    connect: async (): Promise<PoolClient> => {
      let holdsLock = false;
      const client = {
        query: async (sql: string, params: unknown[] = []) => {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          executedSql.push({ sql: normalized, params });

          if (normalized === 'BEGIN') {
            return { rows: [], rowCount: 0 };
          }
          if (normalized === 'COMMIT' || normalized === 'ROLLBACK') {
            if (holdsLock) {
              holdsLock = false;
              releaseAdvisory();
            }
            return { rows: [], rowCount: 0 };
          }
          if (normalized.startsWith('SELECT pg_advisory_xact_lock')) {
            assert.equal(params[0], CIGAP_PG_MUTATION_ADVISORY_LOCK_KEY);
            await acquireAdvisory();
            holdsLock = true;
            return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
          }
          if (normalized.startsWith('INSERT INTO ticket_sequences') && normalized.includes('RETURNING last_seq')) {
            const scope = String(params[0]);
            const year = String(params[1]);
            const floor = Number(params[2] || 0);
            const key = `${scope}:${year}`;
            const prev = sequences.get(key) ?? 0;
            const nextVal = Math.max(prev, floor) + 1;
            sequences.set(key, nextVal);
            return { rows: [{ last_seq: nextVal }], rowCount: 1 };
          }
          if (normalized.startsWith('INSERT INTO ticket_sequences')) {
            const scope = String(params[0]);
            const year = String(params[1]);
            const seq = Number(params[2] || 0);
            const key = `${scope}:${year}`;
            sequences.set(key, Math.max(sequences.get(key) ?? 0, seq));
            return { rows: [], rowCount: 1 };
          }
          if (normalized.startsWith('INSERT INTO laporan_timeline')) {
            const id = String(params[0]);
            const id_tiket = String(params[1]);
            const status = String(params[2]);
            const title = String(params[3]);
            timelineRows.set(id, { id, id_tiket, status, title });
            return { rows: [], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        },
        release: () => {
          if (holdsLock) {
            holdsLock = false;
            releaseAdvisory();
          }
        },
      };
      return client as unknown as PoolClient;
    },
  } as unknown as Pool;

  return { mockPool, timelineRows, sequences, executedSql };
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function main() {
  const rootDir = process.cwd();
  const workspaceDbFile = path.join(rootDir, 'data', 'cigap-db.json');
  // Legacy JSON is intentionally excluded from Git. On a clean clone this file
  // may not exist; in that case the safety check verifies that the test suite
  // does not create it. If it exists, preserve its exact SHA-256 hash.
  const workspaceDbExistedBefore = fs.existsSync(workspaceDbFile);
  const initialWorkspaceDbSha = workspaceDbExistedBefore ? sha256File(workspaceDbFile) : null;

  console.log('==============================================================');
  console.log('CIGAP POSTGRESQL AUDIT FIXES — REGRESSION TEST SUITE');
  console.log('==============================================================');

  // -------------------------------------------------------------------------
  // TEST 1: Audit B — Timeline ID Normalization & Multi-Cycle Save/Load Test
  // -------------------------------------------------------------------------
  await runTest('Audit B: Timeline ID normalization & multi-cycle save->load->save has zero duplication', async () => {
    assert.equal(normalizeTimelineStepId('CPT-2026-001', 't1', 0), 'CPT-2026-001:t1');
    assert.equal(normalizeTimelineStepId('CPT-2026-001', 'CPT-2026-001:t1', 0), 'CPT-2026-001:t1');
    assert.equal(
      normalizeTimelineStepId('CPT-2026-001', 'CPT-2026-001:CPT-2026-001:t1', 0),
      'CPT-2026-001:t1'
    );
    assert.equal(normalizeTimelineStepId('CPT-2026-001', '', 2), 'CPT-2026-001:tl-3');
    assert.equal(normalizeTimelineStepId('CPT-2026-001', undefined, 0), 'CPT-2026-001:tl-1');

    // Simulate 3 consecutive save -> load -> save cycles on a report with 2 timeline steps
    const { mockPool, timelineRows } = createInMemoryTxPgMock();
    const baseSnapshot: PgDatabaseSnapshot = {
      reports: [
        {
          id: 'CPT-2026-001',
          title: 'Jalan Berlubang Jl. Dewi Sartika',
          description: 'Kerusakan aspal cukup dalam dan membahayakan pengendara.',
          category: 'jalan_rusak',
          status: 'tindak_lanjut',
          kelurahan: 'Ciputat',
          locationName: 'Jl. Dewi Sartika No. 12',
          coordinates: { lat: -6.314, lng: 106.747 },
          reporterName: 'Warga Ciputat',
          isAnonymous: false,
          photoUrl: '/assets/images/jalan-rusak.jpg',
          photos: [{ id: 'ph-1', url: '/assets/images/jalan-rusak.jpg', uploadedAt: '2026-03-01' }],
          createdAt: '01 Mar 2026, 09:00 WIB',
          createdAtIso: '2026-03-01T02:00:00.000Z',
          updatedAt: '01 Mar 2026, 10:00 WIB',
          upvotes: 10,
          timeline: [
            {
              id: 't1',
              status: 'diterima',
              title: 'Laporan Diterima',
              description: 'Masuk sistem',
              timestamp: '01 Mar 2026, 09:00 WIB',
            },
            {
              id: 'CPT-2026-001:t2',
              status: 'tindak_lanjut',
              title: 'Dalam Penanganan',
              description: 'Tim lapangan turun',
              timestamp: '01 Mar 2026, 10:00 WIB',
            },
          ],
        },
      ],
      notifications: [],
      supports: [],
      reporters: [],
      staffUsers: [],
      auditLogs: [],
      systemSettings: {},
      idempotencyRecords: [],
      otpChallenges: [],
      mediaObjects: [],
      webhookEventKeys: [],
      lastSequenceByYear: { '2026': 7 },
      lastReporterSeqByYear: { '2026': 1 },
      updatedAt: new Date().toISOString(),
    };

    let currentSnapshot = structuredClone(baseSnapshot);
    for (let cycle = 1; cycle <= 3; cycle += 1) {
      await withPgLockedMutationTransaction(async (client) => {
        await syncSnapshotToPostgresTx(client, currentSnapshot);
      }, mockPool);

      // Simulate loadSnapshotFromPostgres returning stored timeline IDs (which already have CPT-2026-001: prefix)
      const loadedTimeline = Array.from(timelineRows.values()).map((row, idx) => ({
        id: row.id,
        status: row.status as 'diterima' | 'tindak_lanjut',
        title: row.title,
        description: `cycle-${cycle}-${idx}`,
        timestamp: '01 Mar 2026, 10:00 WIB',
      }));
      currentSnapshot = {
        ...currentSnapshot,
        reports: [{ ...currentSnapshot.reports[0], timeline: loadedTimeline }],
      };
    }

    assert.equal(timelineRows.size, 2, `Expected exactly 2 timeline rows after 3 save cycles, got ${timelineRows.size}`);
    const ids = Array.from(timelineRows.keys()).sort();
    assert.deepEqual(ids, ['CPT-2026-001:t1', 'CPT-2026-001:t2']);
    for (const id of ids) {
      assert.ok(!id.includes('CPT-2026-001:CPT-2026-001:'), `Double prefix detected in ${id}`);
    }
  });

  // -------------------------------------------------------------------------
  // TEST 2: Audit C & D — Cross-Instance Advisory Lock & Atomic Sequence Allocation
  // -------------------------------------------------------------------------
  await runTest('Audit C & D: Cross-instance pg_advisory_xact_lock serializes mutations & atomic sequences produce zero duplicates', async () => {
    const { mockPool } = createInMemoryTxPgMock();

    // 2a. Verify 2 overlapping cross-instance transactions serialize cleanly without lost updates
    let sharedCounter = 0;
    const timelineEvents: string[] = [];

    const txTask = (workerId: string, delayMs: number) =>
      withPgLockedMutationTransaction(async (client) => {
        assert.equal(getActivePgTxClient(), client, 'AsyncLocalStorage must expose active PG transaction client');
        timelineEvents.push(`${workerId}:enter`);
        const readVal = sharedCounter;
        await new Promise((r) => setTimeout(r, delayMs));
        sharedCounter = readVal + 1;
        timelineEvents.push(`${workerId}:commit`);
        return sharedCounter;
      }, mockPool);

    const [r1, r2] = await Promise.all([txTask('instance-A', 30), txTask('instance-B', 10)]);
    assert.equal(sharedCounter, 2, 'Concurrent transactions must not lose updates');
    assert.deepEqual([r1, r2].sort(), [1, 2]);
    assert.deepEqual(
      timelineEvents,
      ['instance-A:enter', 'instance-A:commit', 'instance-B:enter', 'instance-B:commit'],
      'Second serverless instance must wait until first commits advisory lock'
    );
    assert.equal(getActivePgTxClient(), undefined, 'Active client context must clear after commit');

    // 2b. 10 concurrent atomic ticket ID allocations -> 10 unique sequential IDs
    const existingTickets = new Set(['CPT-2026-001', 'CPT-2026-007']);
    const allocatedTickets = await Promise.all(
      Array.from({ length: 10 }, () =>
        withPgLockedMutationTransaction(async (client) => {
          const res = await allocateUniqueTicketIdTx(client, 2026, existingTickets, 7);
          existingTickets.add(res.id);
          return res.id;
        }, mockPool)
      )
    );
    assert.equal(new Set(allocatedTickets).size, 10, 'All 10 concurrent ticket IDs must be unique');
    assert.deepEqual(allocatedTickets.sort(), [
      'CPT-2026-008',
      'CPT-2026-009',
      'CPT-2026-010',
      'CPT-2026-011',
      'CPT-2026-012',
      'CPT-2026-013',
      'CPT-2026-014',
      'CPT-2026-015',
      'CPT-2026-016',
      'CPT-2026-017',
    ]);

    // 2c. 10 concurrent atomic reporter ID allocations -> 10 unique sequential IDs
    const existingReporters = new Set(['PLP-2026-001', 'PLP-2026-005']);
    const allocatedReporters = await Promise.all(
      Array.from({ length: 10 }, () =>
        withPgLockedMutationTransaction(async (client) => {
          const res = await allocateUniqueReporterIdTx(client, 2026, existingReporters, 5);
          existingReporters.add(res.id);
          return res.id;
        }, mockPool)
      )
    );
    assert.equal(new Set(allocatedReporters).size, 10, 'All 10 concurrent reporter IDs must be unique');
    assert.deepEqual(allocatedReporters.sort(), [
      'PLP-2026-006',
      'PLP-2026-007',
      'PLP-2026-008',
      'PLP-2026-009',
      'PLP-2026-010',
      'PLP-2026-011',
      'PLP-2026-012',
      'PLP-2026-013',
      'PLP-2026-014',
      'PLP-2026-015',
    ]);
  });

  // -------------------------------------------------------------------------
  // TEST 3: Audit E — Photo Storage Metadata & Runtime ON CONFLICT DO UPDATE
  // -------------------------------------------------------------------------
  await runTest('Audit E: Photo metadata resolves real storage_provider & runtime updates hasil_penanganan via ON CONFLICT DO UPDATE', async () => {
    const mediaMap = new Map<string, PgMediaObjectRecord>([
      [
        'med-s3-123',
        {
          id: 'med-s3-123',
          reportId: 'CPT-2026-010',
          kind: 'bukti_pelapor',
          storageProvider: 's3',
          blobPathname: 'cigap-private/bukti/med-s3-123.png',
          mimeType: 'image/png',
          sizeBytes: 2048,
          sha256: 'abc',
          isPrivate: true,
          createdAt: new Date().toISOString(),
        },
      ],
      [
        'med-blob-456',
        {
          id: 'med-blob-456',
          reportId: 'CPT-2026-010',
          kind: 'hasil_penanganan',
          storageProvider: 'vercel_blob',
          blobPathname: 'cigap-private/hasil/med-blob-456.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 4096,
          sha256: 'def',
          isPrivate: true,
          createdAt: new Date().toISOString(),
        },
      ],
      [
        'med-local-789',
        {
          id: 'med-local-789',
          reportId: 'CPT-2026-010',
          kind: 'bukti_pelapor',
          storageProvider: 'local_disk',
          blobPathname: 'med-local-789.webp',
          mimeType: 'image/webp',
          sizeBytes: 1024,
          sha256: 'ghi',
          isPrivate: true,
          createdAt: new Date().toISOString(),
        },
      ],
    ]);

    const staticMeta = resolvePhotoStorageMetadata('/assets/images/jalan-rusak.jpg', mediaMap, 'vercel_blob');
    assert.equal(staticMeta.storageProvider, 'static_asset');
    assert.equal(staticMeta.isPrivate, false);

    const s3Meta = resolvePhotoStorageMetadata('/api/media/med-s3-123', mediaMap, 'vercel_blob');
    assert.equal(s3Meta.storageProvider, 's3');
    assert.equal(s3Meta.blobPathname, 'cigap-private/bukti/med-s3-123.png');
    assert.equal(s3Meta.mimeType, 'image/png');
    assert.equal(s3Meta.sizeBytes, 2048);

    const blobMeta = resolvePhotoStorageMetadata('/api/media/med-blob-456', mediaMap, 'local_disk');
    assert.equal(blobMeta.storageProvider, 'vercel_blob');

    const localMeta = resolvePhotoStorageMetadata('/api/media/med-local-789', mediaMap, 'vercel_blob');
    assert.equal(localMeta.storageProvider, 'local_disk');

    const fallbackS3 = resolvePhotoStorageMetadata('/api/media/med-unknown', mediaMap, 's3');
    assert.equal(fallbackS3.storageProvider, 's3', 'Fallback must honor configured driver instead of hardcoding vercel_blob');

    const legacyUpload = resolvePhotoStorageMetadata('/uploads/old-photo.jpg', mediaMap, 'vercel_blob');
    assert.equal(legacyUpload.storageProvider, 'local_disk');
    assert.equal(legacyUpload.isPrivate, true);

    // Check SQL emitted by syncSnapshotToPostgresTx in runtime mode vs idempotentMigrationMode
    const { mockPool, executedSql } = createInMemoryTxPgMock();
    const snap: PgDatabaseSnapshot = {
      reports: [
        {
          id: 'CPT-2026-010',
          title: 'Uji Sinkronisasi Foto',
          description: 'Menguji upsert hasil_penanganan di PostgreSQL.',
          category: 'jalan_rusak',
          status: 'selesai',
          kelurahan: 'Ciputat',
          locationName: 'Jl. Aria Putra',
          coordinates: { lat: -6.314, lng: 106.747 },
          reporterName: 'Budi',
          isAnonymous: false,
          photoUrl: '/api/media/med-s3-123',
          photos: [{ id: 'ph-10-1', url: '/api/media/med-s3-123', uploadedAt: '2026-03-02' }],
          resolvedPhotoUrl: '/api/media/med-blob-456',
          createdAt: '02 Mar 2026',
          createdAtIso: '2026-03-02T02:00:00.000Z',
          updatedAt: '02 Mar 2026',
          upvotes: 1,
          timeline: [],
        },
      ],
      notifications: [],
      supports: [],
      reporters: [],
      staffUsers: [],
      auditLogs: [],
      systemSettings: {},
      idempotencyRecords: [],
      otpChallenges: [],
      mediaObjects: Array.from(mediaMap.values()),
      webhookEventKeys: [],
      lastSequenceByYear: { '2026': 10 },
      lastReporterSeqByYear: { '2026': 1 },
      updatedAt: new Date().toISOString(),
    };

    await withPgLockedMutationTransaction(async (client) => {
      await syncSnapshotToPostgresTx(client, snap, { idempotentMigrationMode: false });
    }, mockPool);

    const runtimePhotoSqls = executedSql.filter((e) => e.sql.startsWith('INSERT INTO laporan_foto'));
    assert.equal(runtimePhotoSqls.length, 2, 'Expected 1 bukti_pelapor + 1 hasil_penanganan upsert');
    assert.ok(runtimePhotoSqls[0].sql.includes('ON CONFLICT (id) DO UPDATE'), 'Runtime bukti_pelapor must DO UPDATE');
    assert.equal(runtimePhotoSqls[0].params[2], 's3', 'bukti_pelapor must persist actual s3 provider');
    assert.equal(runtimePhotoSqls[0].params[3], 'cigap-private/bukti/med-s3-123.png');
    assert.ok(runtimePhotoSqls[1].sql.includes('ON CONFLICT (id) DO UPDATE'), 'Runtime hasil_penanganan must DO UPDATE');
    assert.equal(runtimePhotoSqls[1].params[2], 'vercel_blob', 'hasil_penanganan must persist actual vercel_blob provider');
    assert.equal(runtimePhotoSqls[1].params[3], 'cigap-private/hasil/med-blob-456.jpg');

    const prevLen = executedSql.length;
    await withPgLockedMutationTransaction(async (client) => {
      await syncSnapshotToPostgresTx(client, snap, { idempotentMigrationMode: true });
    }, mockPool);
    const migPhotoSqls = executedSql.slice(prevLen).filter((e) => e.sql.startsWith('INSERT INTO laporan_foto'));
    assert.ok(migPhotoSqls.every((e) => e.sql.includes('ON CONFLICT (id) DO NOTHING')), 'Migration mode must preserve DO NOTHING');
  });

  // -------------------------------------------------------------------------
  // TEST 4: Audit G — Preflight Checker PostgreSQL Legacy Baseline Integrity
  // -------------------------------------------------------------------------
  await runTest('Audit G: Preflight checker verifies PostgreSQL baseline (CPT-2026-001..007 + PLP-2026-001) without local JSON', () => {
    const basePgHealth: PostgresHealthReport = {
      configured: true,
      driverActive: true,
      connected: true,
      latencyMs: 12,
      serverVersion: 'PostgreSQL 16.4',
      pooledUrlConfigured: true,
      unpooledUrlConfigured: true,
      schemaValid: true,
      missingTables: [],
      appliedMigrations: ['001_cigap_schema.sql'],
      counts: {
        reports: 7,
        reporters: 1,
        staffUsers: 4,
        photos: 9,
        timeline: 14,
        notifications: 7,
        supports: 0,
        auditLogs: 0,
        otpChallenges: 0,
        mediaObjects: 0,
      },
      legacyBaselinePresent: {
        hasCpt001To007: true,
        foundLegacyReportIds: [
          'CPT-2026-001',
          'CPT-2026-002',
          'CPT-2026-003',
          'CPT-2026-004',
          'CPT-2026-005',
          'CPT-2026-006',
          'CPT-2026-007',
        ],
        hasPlp001: true,
      },
    };

    // Disconnected -> INVALID
    const resDisconnected = inspectLegacyPostgresIntegrity({ ...basePgHealth, connected: false }, rootDir);
    assert.equal(resDisconnected.status, 'INVALID');

    // Schema incomplete -> NEEDS REVIEW
    const resNoSchema = inspectLegacyPostgresIntegrity(
      { ...basePgHealth, schemaValid: false, missingTables: ['laporan_foto'] },
      rootDir
    );
    assert.equal(resNoSchema.status, 'NEEDS REVIEW');

    // Missing PLP-2026-001 -> NEEDS REVIEW (NEVER READY!)
    const resMissingPlp = inspectLegacyPostgresIntegrity(
      {
        ...basePgHealth,
        legacyBaselinePresent: {
          ...basePgHealth.legacyBaselinePresent!,
          hasPlp001: false,
        },
      },
      rootDir
    );
    assert.equal(resMissingPlp.status, 'NEEDS REVIEW');

    // Missing one of CPT-2026-001..007 -> NEEDS REVIEW
    const resMissingCpt = inspectLegacyPostgresIntegrity(
      {
        ...basePgHealth,
        legacyBaselinePresent: {
          ...basePgHealth.legacyBaselinePresent!,
          hasCpt001To007: false,
        },
      },
      rootDir
    );
    assert.equal(resMissingCpt.status, 'NEEDS REVIEW');

    // Complete 7/7 + PLP-2026-001 + static seed images -> READY
    const resReady = inspectLegacyPostgresIntegrity(basePgHealth, rootDir);
    assert.equal(resReady.status, 'READY');
    assert.equal(resReady.meta.source, 'postgresql');
    assert.equal(resReady.meta.legacySevenComplete, true);
    assert.equal(resReady.meta.hasPlp001, true);
  });

  // -------------------------------------------------------------------------
  // TEST 5: Audit J — DB Pool Timeout Configuration
  // -------------------------------------------------------------------------
  await runTest('Audit J: PostgreSQL serverless pool configures query_timeout, statement_timeout, and migration timeouts', async () => {
    assert.equal(DEFAULT_RUNTIME_POOL_TIMEOUTS.connectionTimeoutMs, 8_000);
    assert.equal(DEFAULT_RUNTIME_POOL_TIMEOUTS.idleTimeoutMs, 10_000);
    assert.equal(DEFAULT_RUNTIME_POOL_TIMEOUTS.queryTimeoutMs, 15_000);
    assert.equal(DEFAULT_RUNTIME_POOL_TIMEOUTS.statementTimeoutMs, 15_000);
    assert.equal(MIGRATION_POOL_TIMEOUTS.queryTimeoutMs, 60_000);
    assert.equal(MIGRATION_POOL_TIMEOUTS.statementTimeoutMs, 60_000);

    const runtimePool = createServerlessPool('postgresql://user:pass@localhost:5432/cigap_test', 3);
    const migrationPool = createServerlessPool(
      'postgresql://user:pass@localhost:5432/cigap_test',
      2,
      MIGRATION_POOL_TIMEOUTS
    );
    try {
      const rtOpts = (runtimePool as unknown as { options: Record<string, unknown> }).options;
      assert.equal(rtOpts.connectionTimeoutMillis, 8_000);
      assert.equal(rtOpts.idleTimeoutMillis, 10_000);
      assert.equal(rtOpts.query_timeout, 15_000);
      assert.equal(rtOpts.statement_timeout, 15_000);
      assert.equal(rtOpts.allowExitOnIdle, true);

      const migOpts = (migrationPool as unknown as { options: Record<string, unknown> }).options;
      assert.equal(migOpts.connectionTimeoutMillis, 15_000);
      assert.equal(migOpts.query_timeout, 60_000);
      assert.equal(migOpts.statement_timeout, 60_000);
    } finally {
      await runtimePool.end();
      await migrationPool.end();
    }
  });

  // -------------------------------------------------------------------------
  // TEST 6 & 7: Audit F, I & JSON Production Compatibility (Isolated Temp Dir)
  // -------------------------------------------------------------------------
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-audit-test-'));
  if (workspaceDbExistedBefore) {
    // When a real local legacy snapshot is available, copy it into the isolated
    // test directory. Never mutate the source snapshot.
    fs.copyFileSync(workspaceDbFile, path.join(tmpDataDir, 'cigap-db.json'));
  }
  // On a clean Git clone, data/cigap-db.json is intentionally absent because
  // /data is gitignored. Leave the temp directory empty: createCigapServerApp()
  // -> loadDatabase() will initialize its isolated test database from the
  // application's seven INITIAL_REPORTS seed fixtures. This tests JSON-mode
  // initialization and API compatibility, not the existence of Production data.

  const prevDataDir = process.env.CIGAP_DATA_DIR;
  const prevStorageDriver = process.env.CIGAP_STORAGE_DRIVER;
  const prevMediaDriver = process.env.CIGAP_MEDIA_DRIVER;
  const prevVercel = process.env.VERCEL;

  process.env.CIGAP_DATA_DIR = tmpDataDir;
  process.env.CIGAP_STORAGE_DRIVER = 'json';
  process.env.CIGAP_MEDIA_DRIVER = 'local_disk';
  delete process.env.VERCEL;

  let server: http.Server | null = null;
  try {
    const { createCigapServerApp } = await import('../server.ts');
    const app = createCigapServerApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const jsonCompatibilityTestName = workspaceDbExistedBefore
      ? 'Audit I & JSON Compat: 7 legacy reports intact, /api/uploads returns { id, url } with 403/200 proxy auth'
      : 'Audit I & JSON Compat: 7 seed baseline reports initialize in isolated JSON mode, /api/uploads returns { id, url } with 403/200 proxy auth';
    await runTest(jsonCompatibilityTestName, async () => {
      const listRes = await fetch(`${baseUrl}/api/reports`);
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as { reports: Array<{ id: string }> };
      const ids = new Set(listJson.reports.map((r) => r.id));
      for (let i = 1; i <= 7; i += 1) {
        assert.ok(ids.has(`CPT-2026-00${i}`), `Missing legacy report CPT-2026-00${i}`);
      }

      const upRes = await fetch(`${baseUrl}/api/uploads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
      });
      assert.equal(upRes.status, 201);
      const upData = (await upRes.json()) as { id?: string; url?: string; isPrivate?: boolean };
      assert.ok(typeof upData.id === 'string' && upData.id.startsWith('med-'), 'Response must include id');
      assert.ok(typeof upData.url === 'string' && upData.url.startsWith('/api/media/'), 'Response must include proxy url');

      const bareRes = await fetch(`${baseUrl}/api/media/${upData.id}`);
      assert.equal(bareRes.status, 403, 'Bare private media URL without token must return 403');
      const signedRes = await fetch(`${baseUrl}${upData.url}`);
      assert.equal(signedRes.status, 200, 'Signed preview URL must return 200');
    });

    await runTest('Audit F (Local JSON Mode): Inline base64 photo persists via private media storage & links to report', async () => {
      const createRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Saluran air tersumbat di Jalan Aria Putra Ciputat',
          description: 'Drainase tersumbat sampah dan menyebabkan genangan air setiap hujan turun sejak kemarin sore.',
          category: 'drainase_banjir',
          kelurahan: 'Serua Indah',
          locationName: 'Jl. Aria Putra RT 03/02 Serua Indah',
          coordinates: { lat: -6.3065, lng: 106.7315 },
          identityMode: 'fully_anonymous',
          isAnonymous: true,
          photoUrl: VALID_1X1_PNG_DATA_URL,
          photos: [{ id: 'tmp-1', url: VALID_1X1_PNG_DATA_URL, uploadedAt: 'now' }],
        }),
      });
      assert.equal(createRes.status, 201, `Expected HTTP 201, got ${createRes.status}`);
      const payload = (await createRes.json()) as {
        report: { id: string; photoUrl: string; status: string };
        trackingToken?: string;
      };
      assert.ok(payload.report.id.startsWith('CPT-'), 'Server must assign official CPT ID');
      assert.ok(
        payload.report.photoUrl.startsWith('/api/media/med-'),
        `Inline base64 must be persisted via /api/media/med-*, got: ${payload.report.photoUrl}`
      );
      assert.ok(Boolean(payload.trackingToken), 'Tracking token must be returned');

      // Tracking token verification works
      const trackRes = await fetch(
        `${baseUrl}/api/tracking/lookup?ticket=${encodeURIComponent(payload.report.id)}&token=${encodeURIComponent(payload.trackingToken!)}`
      );
      assert.equal(trackRes.status, 200, 'Guest tracking token must verify cleanly');

      // Public non-quarantined report photo accessible via proxy
      if (payload.report.status !== 'ditolak') {
        const mediaRes = await fetch(`${baseUrl}${payload.report.photoUrl}`);
        assert.equal(mediaRes.status, 200, 'Linked non-quarantined report photo must stream via /api/media/:id');
      }
    });

    await runTest('Audit F (Simulated Vercel Serverless): Inline base64 without Blob/S3 returns safe HTTP 503 without /tmp write', async () => {
      process.env.VERCEL = '1';
      process.env.CIGAP_MEDIA_DRIVER = 'local_disk';
      try {
        const res = await fetch(`${baseUrl}/api/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Lampu penerangan jalan padam di dekat Pasar Ciputat',
            description: 'Tiga titik lampu PJU padam total sepanjang 100 meter di sisi selatan pasar sejak dua malam lalu.',
            category: 'lampu_pju',
            kelurahan: 'Ciputat',
            locationName: 'Jl. Dewi Sartika Pasar Ciputat',
            coordinates: { lat: -6.3145, lng: 106.7472 },
            identityMode: 'fully_anonymous',
            isAnonymous: true,
            photoUrl: VALID_1X1_PNG_DATA_URL,
          }),
        });
        assert.equal(res.status, 503, `Expected HTTP 503 on Vercel without Blob/S3, got ${res.status}`);
        const errBody = (await res.json()) as { error?: string };
        assert.ok(
          typeof errBody.error === 'string' && errBody.error.includes('/tmp'),
          `Expected clear error mentioning /tmp safeguard, got: ${errBody.error}`
        );
      } finally {
        delete process.env.VERCEL;
      }
    });
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (prevDataDir === undefined) delete process.env.CIGAP_DATA_DIR;
    else process.env.CIGAP_DATA_DIR = prevDataDir;
    if (prevStorageDriver === undefined) delete process.env.CIGAP_STORAGE_DRIVER;
    else process.env.CIGAP_STORAGE_DRIVER = prevStorageDriver;
    if (prevMediaDriver === undefined) delete process.env.CIGAP_MEDIA_DRIVER;
    else process.env.CIGAP_MEDIA_DRIVER = prevMediaDriver;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;

    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }

  // Final safeguard assertion: never create or modify the workspace legacy JSON.
  await runTest(
    workspaceDbExistedBefore
      ? 'Safety Guarantee: Workspace data/cigap-db.json SHA-256 is 100% unchanged'
      : 'Safety Guarantee: Missing workspace legacy JSON remains absent',
    () => {
      if (!workspaceDbExistedBefore) {
        assert.equal(
          fs.existsSync(workspaceDbFile),
          false,
          'Workspace data/cigap-db.json MUST NOT be created by isolated tests when it was absent!'
        );
        return;
      }

      assert.equal(
        fs.existsSync(workspaceDbFile),
        true,
        'Workspace historical JSON file MUST remain present!'
      );
      const finalSha = sha256File(workspaceDbFile);
      assert.equal(finalSha, initialWorkspaceDbSha, 'Workspace historical JSON file MUST NOT be modified!');
    }
  );

  const failed = results.filter((r) => !r.passed);
  console.log('==============================================================');
  console.log(`TOTAL: ${results.length} tests | PASS: ${results.length - failed.length} | FAIL: ${failed.length}`);
  console.log('==============================================================');

  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[FATAL TEST ERROR]', err);
  process.exit(1);
});
