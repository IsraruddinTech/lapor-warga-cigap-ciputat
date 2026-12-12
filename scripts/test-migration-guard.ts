#!/usr/bin/env tsx
/**
 * CiGap — Unit Test Suite for Hardened Neon Staging Migration Guard & Schema-Only Mode
 *
 * ZERO real database connections, ZERO real passwords, ZERO SQL executed against Neon/Production.
 * Covers all 10 mandatory guard & mode assertions:
 *  1. Exact verified staging host accepted
 *  2. Different PostgreSQL host rejected
 *  3. Pooler host (-pooler) rejected
 *  4. Empty DATABASE_URL_UNPOOLED rejected
 *  5. Zero fallback to DATABASE_URL when DATABASE_URL_UNPOOLED is empty
 *  6. Wrong database pathname rejected
 *  7. Target production rejected across all modes
 *  8. Schema-only dry-run executes ZERO SQL, opens ZERO connections, reads ZERO JSON, logs ZERO credentials
 *  9. Schema-only apply executes DDL transactionally and NEVER calls JSON data import
 * 10. Data migration rejects cleanly when JSON source is missing (creates ZERO fake data, opens ZERO connections)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Pool } from 'pg';
import {
  ALLOWED_STAGING_DATABASE_PATHNAME,
  ALLOWED_STAGING_HOSTNAME,
  extractSchemaTableNames,
  MigrationGuardError,
  prepareTransactionalDdlSql,
  redactSensitiveUrls,
  runMigrationCli,
  validateStagingTargetDatabase,
} from './migrate-json-to-postgres.ts';
import { REQUIRED_POSTGRES_TABLES } from '../server/postgresRepo.ts';

// Strictly synthetic placeholder credentials — NEVER a real password
const DUMMY_USER = 'test_role';
const DUMMY_PASS = 'placeholder_not_real_pwd';
const VALID_STAGING_UNPOOLED_URL = `postgresql://${DUMMY_USER}:${DUMMY_PASS}@${ALLOWED_STAGING_HOSTNAME}${ALLOWED_STAGING_DATABASE_PATHNAME}?sslmode=require`;

interface TestCaseResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestCaseResult[] = [];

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

function createStrictMockPool() {
  let endCalled = 0;
  const mockPool = {
    end: async () => {
      endCalled += 1;
    },
  } as unknown as Pool;
  return {
    mockPool,
    getEndCalled: () => endCalled,
  };
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP NEON STAGING MIGRATION GUARD — UNIT TEST SUITE');
  console.log('==============================================================');

  // 1. Exact verified staging host accepted
  await runTest('1. Host staging yang tepat + /neondb diterima', () => {
    const validated = validateStagingTargetDatabase({
      target: 'staging',
      env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
    });
    assert.equal(validated.target, 'staging');
    assert.equal(validated.hostname, ALLOWED_STAGING_HOSTNAME);
    assert.equal(validated.databasePathname, ALLOWED_STAGING_DATABASE_PATHNAME);
    assert.equal(validated.databaseName, 'neondb');
  });

  // 2. Different PostgreSQL host rejected
  await runTest('2. Host PostgreSQL yang berbeda ditolak', () => {
    const badHosts = [
      `postgresql://${DUMMY_USER}:${DUMMY_PASS}@ep-other-project-9999.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`,
      `postgresql://${DUMMY_USER}:${DUMMY_PASS}@localhost:5432/neondb`,
      `postgresql://${DUMMY_USER}:${DUMMY_PASS}@prod-db.cigap.internal/neondb`,
      `postgresql://${DUMMY_USER}:${DUMMY_PASS}@${ALLOWED_STAGING_HOSTNAME}.evil.example/neondb`,
    ];
    for (const url of badHosts) {
      assert.throws(
        () =>
          validateStagingTargetDatabase({
            target: 'staging',
            env: { DATABASE_URL_UNPOOLED: url },
          }),
        (err: unknown) => {
          assert.ok(err instanceof MigrationGuardError);
          assert.ok(!err.message.includes(DUMMY_PASS), 'Error message must NEVER leak password');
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
        validateStagingTargetDatabase({
          target: 'staging',
          env: { DATABASE_URL_UNPOOLED: poolerUrl },
        }),
      (err: unknown) => {
        assert.ok(err instanceof MigrationGuardError);
        assert.match(err.message, /pooler/i);
        assert.ok(!err.message.includes(DUMMY_PASS), 'Error message must NEVER leak password');
        return true;
      }
    );
  });

  // 4. Empty DATABASE_URL_UNPOOLED rejected (plus malformed URL)
  await runTest('4. DATABASE_URL_UNPOOLED kosong atau malformed URL ditolak', () => {
    for (const raw of ['', '   ', undefined]) {
      assert.throws(
        () =>
          validateStagingTargetDatabase({
            target: 'staging',
            env: { DATABASE_URL_UNPOOLED: raw },
          }),
        (err: unknown) => {
          assert.ok(err instanceof MigrationGuardError);
          assert.match(err.message, /DATABASE_URL_UNPOOLED/);
          return true;
        }
      );
    }

    assert.throws(
      () =>
        validateStagingTargetDatabase({
          target: 'staging',
          env: { DATABASE_URL_UNPOOLED: `not-a-valid-url://${DUMMY_PASS}` },
        }),
      (err: unknown) => {
        assert.ok(err instanceof MigrationGuardError);
        assert.ok(!err.message.includes(DUMMY_PASS), 'Malformed URL error must NEVER leak raw input');
        return true;
      }
    );
  });

  // 5. No fallback to DATABASE_URL
  await runTest('5. Tidak ada fallback ke DATABASE_URL saat DATABASE_URL_UNPOOLED kosong', async () => {
    let poolCreated = false;
    await assert.rejects(
      () =>
        runMigrationCli({
          argv: ['--target=staging', '--schema-only', '--dry-run'],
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
    assert.equal(poolCreated, false, 'createPool must never be called when DATABASE_URL_UNPOOLED is missing');
  });

  // 6. Wrong database pathname rejected
  await runTest('6. Database name/pathname yang salah ditolak', () => {
    const wrongDbPaths = ['/postgres', '/cigap_prod', '/', '/neondb_backup', '/NEONDB'];
    for (const badPath of wrongDbPaths) {
      const url = `postgresql://${DUMMY_USER}:${DUMMY_PASS}@${ALLOWED_STAGING_HOSTNAME}${badPath}?sslmode=require`;
      assert.throws(
        () =>
          validateStagingTargetDatabase({
            target: 'staging',
            env: { DATABASE_URL_UNPOOLED: url },
          }),
        (err: unknown) => {
          assert.ok(err instanceof MigrationGuardError);
          assert.match(err.message, /pathname|\/neondb/i);
          assert.ok(!err.message.includes(DUMMY_PASS), 'Error message must NEVER leak password');
          return true;
        }
      );
    }
  });

  // 7. Target production rejected across all modes (including duplicate --target flag attempts)
  await runTest('7. Target production (dan target non-staging) ditolak di semua mode', async () => {
    const blockedArgvs = [
      ['--target=production', '--dry-run'],
      ['--target=production', '--apply'],
      ['--target=production', '--schema-only', '--dry-run'],
      ['--target=production', '--schema-only', '--apply'],
      ['--target=prod', '--dry-run'],
      ['--target=staging', '--target=production', '--dry-run'],
    ];

    for (const argv of blockedArgvs) {
      let poolCreated = false;
      await assert.rejects(
        () =>
          runMigrationCli({
            argv,
            env: { DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL },
            deps: {
              createPool: () => {
                poolCreated = true;
                throw new Error('createPool must never be called for production target');
              },
              log: () => {},
            },
          }),
        (err: unknown) => {
          assert.ok(err instanceof MigrationGuardError);
          return true;
        }
      );
      assert.equal(poolCreated, false);
    }
  });

  // 8. Schema-only dry-run executes ZERO SQL, opens ZERO DB connections, reads ZERO JSON, logs ZERO credentials
  await runTest('8. Schema-only dry-run tidak menjalankan SQL, tidak membuka koneksi DB, dan tidak membocorkan kredensial', async () => {
    const emptyDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-schema-dryrun-'));
    try {
      const logs: string[] = [];
      let createPoolCalls = 0;
      let runSchemaCalls = 0;
      let runDataImportCalls = 0;

      const res = await runMigrationCli({
        argv: ['--target=staging', '--schema-only', '--dry-run'],
        env: {
          DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL,
          CIGAP_DATA_DIR: emptyDataDir, // Intentionally empty — schema-only must NOT require JSON source
        },
        deps: {
          createPool: () => {
            createPoolCalls += 1;
            throw new Error('Dry-run must NOT create a database pool');
          },
          runSchemaTx: async () => {
            runSchemaCalls += 1;
          },
          runDataImportTx: async () => {
            runDataImportCalls += 1;
          },
          log: (line) => logs.push(line),
        },
      });

      assert.equal(res.mode, 'schema-only-dry-run');
      assert.equal(res.targetHostname, ALLOWED_STAGING_HOSTNAME);
      assert.equal(res.databasePathname, ALLOWED_STAGING_DATABASE_PATHNAME);
      assert.equal(res.schemaTablesCount, 17);
      assert.equal(res.sqlExecuted, false);
      assert.equal(res.dataImportExecuted, false);
      assert.equal(res.sourceJsonRead, false);
      assert.equal(createPoolCalls, 0);
      assert.equal(runSchemaCalls, 0);
      assert.equal(runDataImportCalls, 0);

      const joinedLogs = logs.join('\n');
      assert.ok(joinedLogs.includes(ALLOWED_STAGING_HOSTNAME), 'Logs should safely display target hostname');
      assert.ok(joinedLogs.includes('/neondb'), 'Logs should safely display target database pathname');
      assert.ok(joinedLogs.includes('17 tabel'), 'Logs should display exact table count');
      assert.ok(!joinedLogs.includes(DUMMY_USER), 'Logs must NEVER contain database username');
      assert.ok(!joinedLogs.includes(DUMMY_PASS), 'Logs must NEVER contain database password');
      assert.ok(!joinedLogs.includes('postgresql://'), 'Logs must NEVER contain raw connection string');
    } finally {
      fs.rmSync(emptyDataDir, { recursive: true, force: true });
    }
  });

  // 9. Schema-only apply executes DDL transactionally and NEVER calls JSON data import
  await runTest('9. Schema-only apply menjalankan DDL transaksional dan TIDAK memanggil fungsi import JSON', async () => {
    const emptyDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-schema-apply-'));
    try {
      const logs: string[] = [];
      const { mockPool, getEndCalled } = createStrictMockPool();
      let createPoolUrl = '';
      let runSchemaCalls = 0;
      let capturedDdl = '';
      let runDataImportCalls = 0;

      const res = await runMigrationCli({
        argv: ['--target=staging', '--schema-only', '--apply'],
        env: {
          DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL,
          CIGAP_DATA_DIR: emptyDataDir, // Intentionally has NO cigap-db.json
        },
        deps: {
          createPool: (url) => {
            createPoolUrl = url;
            return mockPool;
          },
          runSchemaTx: async (_pool, ddlSql) => {
            runSchemaCalls += 1;
            capturedDdl = ddlSql;
          },
          runDataImportTx: async () => {
            runDataImportCalls += 1;
            throw new Error('Schema-only apply MUST NEVER call runDataImportTx');
          },
          queryCreatedTables: async () => [...REQUIRED_POSTGRES_TABLES],
          log: (line) => logs.push(line),
        },
      });

      assert.equal(res.mode, 'schema-only-apply');
      assert.equal(res.sqlExecuted, true);
      assert.equal(res.dataImportExecuted, false);
      assert.equal(res.sourceJsonRead, false);
      assert.equal(createPoolUrl, VALID_STAGING_UNPOOLED_URL);
      assert.equal(runSchemaCalls, 1);
      assert.equal(runDataImportCalls, 0);
      assert.equal(getEndCalled(), 1, 'Pool must be cleanly closed in finally');

      const extractedTables = extractSchemaTableNames(capturedDdl);
      assert.equal(extractedTables.length, 17);
      const txBody = prepareTransactionalDdlSql(capturedDdl);
      assert.ok(!/^\s*BEGIN\s*;\s*$/im.test(txBody), 'Outer BEGIN; stripped for clean withPgTransaction lifecycle');
      assert.ok(!/^\s*COMMIT\s*;\s*$/im.test(txBody), 'Outer COMMIT; stripped for clean withPgTransaction lifecycle');

      const joinedLogs = logs.join('\n');
      assert.ok(!joinedLogs.includes(DUMMY_USER), 'Logs must NEVER contain database username');
      assert.ok(!joinedLogs.includes(DUMMY_PASS), 'Logs must NEVER contain database password');
      assert.equal(fs.existsSync(path.join(emptyDataDir, 'cigap-db.json')), false, 'Must NEVER create JSON files');
    } finally {
      fs.rmSync(emptyDataDir, { recursive: true, force: true });
    }
  });

  // 10. Data migration rejects cleanly when JSON source is missing (creates ZERO fake data, opens ZERO connections)
  await runTest('10. Migrasi data menolak jika sumber JSON tidak ditemukan & tidak membuat data palsu', async () => {
    const emptyDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-missing-json-'));
    try {
      for (const modeFlag of ['--dry-run', '--apply']) {
        let createPoolCalls = 0;
        let runSchemaCalls = 0;
        let runDataImportCalls = 0;

        await assert.rejects(
          () =>
            runMigrationCli({
              argv: ['--target=staging', modeFlag],
              env: {
                DATABASE_URL_UNPOOLED: VALID_STAGING_UNPOOLED_URL,
                CIGAP_DATA_DIR: emptyDataDir,
              },
              deps: {
                createPool: () => {
                  createPoolCalls += 1;
                  throw new Error('createPool must NOT be called when JSON source is missing');
                },
                runSchemaTx: async () => {
                  runSchemaCalls += 1;
                },
                runDataImportTx: async () => {
                  runDataImportCalls += 1;
                },
                log: () => {},
              },
            }),
          (err: unknown) => {
            assert.ok(err instanceof MigrationGuardError);
            assert.match(err.message, /cigap-db\.json/);
            assert.match(err.message, /tidak ditemukan/i);
            return true;
          }
        );

        assert.equal(createPoolCalls, 0);
        assert.equal(runSchemaCalls, 0);
        assert.equal(runDataImportCalls, 0);
        assert.equal(
          fs.existsSync(path.join(emptyDataDir, 'cigap-db.json')),
          false,
          'Script must NEVER generate fake/seed cigap-db.json when source is missing'
        );
      }

      // Bonus check: redactSensitiveUrls strips credentials from unexpected error text
      const sanitized = redactSensitiveUrls(`Connection error for ${VALID_STAGING_UNPOOLED_URL} timeout`);
      assert.ok(!sanitized.includes(DUMMY_PASS));
      assert.ok(!sanitized.includes(DUMMY_USER));
      assert.ok(sanitized.includes('[REDACTED_DATABASE_URL]'));
    } finally {
      fs.rmSync(emptyDataDir, { recursive: true, force: true });
    }
  });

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
