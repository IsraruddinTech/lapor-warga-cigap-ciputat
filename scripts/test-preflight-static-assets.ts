#!/usr/bin/env tsx
/**
 * CiGap — Preflight Static Assets Verification Regression Test Suite (Isolated, Zero External Connections)
 *
 * Covers:
 *  1. Build-time manifest generator (`scripts/generate-static-assets-manifest.ts`):
 *     - Fails loudly when `dist/assets/images` does not exist
 *     - Reads actual files, records accurate sizeBytes & SHA-256, writes valid TS module
 *  2. Vercel Serverless mode WITHOUT `public/` or `dist/` directory + 8-asset manifest => missing=0 (READY)
 *     for BOTH PostgreSQL and JSON modes (and proves zero fs.existsSync/fs.statSync calls on public/assets/images)
 *  3. One asset missing from manifest (7/8) => missing=1 (NEEDS REVIEW) for BOTH PostgreSQL and JSON modes
 *  4. Local filesystem mode (`isVercel=false`):
 *     - Complete assets in `public/assets/images` only => missing=0 (READY) for BOTH PostgreSQL and JSON
 *     - Complete assets in `dist/assets/images` only => missing=0 (READY) for BOTH PostgreSQL and JSON
 *     - Missing 1 asset locally => missing=1 (NEEDS REVIEW)
 *  5. Deduplication: repeated references to the same static asset are counted strictly ONCE
 *  6. Path traversal & invalid basename rejection (both Vercel & local, PostgreSQL & JSON)
 *  7. Empty / un-generated fallback manifest NEVER falsely claims assets exist (missing=8, NEEDS REVIEW)
 *  8. Full `runProductionPreflightCheck` API contract preservation on simulated Vercel Preview
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  collectStaticAssetsManifestFromDir,
  generateStaticAssetsManifest,
} from './generate-static-assets-manifest.ts';
import {
  collectStaticImageUrlsFromReports,
  extractSafeStaticImageBasename,
  inspectLegacyJsonIntegrity,
  inspectLegacyPostgresIntegrity,
  isValidStaticImageBasename,
  runProductionPreflightCheck,
  verifyStaticImageAssets,
} from '../server/preflightChecker.ts';
import type { StaticAssetsManifest } from '../server/generated/staticAssetsManifest.ts';
import type { PostgresHealthReport } from '../server/postgresRepo.ts';
import { INITIAL_REPORTS } from '../src/data/mockReports.ts';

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

const EXPECTED_8_SEED_STATIC_FILES = [
  'drainage.jpg',
  'drainage_canal_evidence_1789879710573.jpg',
  'pothole.jpg',
  'road_pothole_evidence_1789879667430.jpg',
  'streetlight.jpg',
  'streetlight_pju_evidence_1789879679606.jpg',
  'waste.jpg',
  'waste_cleanup_evidence_1789879692850.jpg',
] as const;

function buildManifestForFiles(
  fileNames: readonly string[],
  generated = true
): StaticAssetsManifest {
  return {
    version: 1,
    generated,
    generatedAt: generated ? '2026-12-12T12:00:00.000Z' : null,
    sourceDir: 'dist/assets/images',
    entries: fileNames.map((fileName) => {
      const dummyBytes = Buffer.from(`fake-jpeg-bytes:${fileName}`, 'utf-8');
      return {
        fileName,
        publicPath: `/assets/images/${fileName}`,
        sizeBytes: dummyBytes.byteLength,
        sha256: crypto.createHash('sha256').update(dummyBytes).digest('hex'),
      };
    }),
  };
}

function createHealthyPgReport(): PostgresHealthReport {
  return {
    configured: true,
    driverActive: true,
    connected: true,
    latencyMs: 9,
    serverVersion: 'PostgreSQL 16.4',
    pooledUrlConfigured: true,
    unpooledUrlConfigured: true,
    schemaValid: true,
    missingTables: [],
    appliedMigrations: ['001_cigap_schema.sql'],
    counts: {
      reports: 7,
      reporters: 5,
      staffUsers: 4,
      photos: 11,
      timeline: 22,
      notifications: 5,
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
}

function writeJsonDbFixture(
  dataDir: string,
  reportsOverride?: Array<{
    id: string;
    photoUrl?: string;
    resolvedPhotoUrl?: string;
    photos?: Array<{ id?: string; url?: string }>;
  }>
): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const reports = reportsOverride ?? INITIAL_REPORTS;
  const payload = {
    reports,
    reporters: [{ id_pelapor: 'PLP-2026-001', nama: 'Bambang Sudarsono' }],
    auditLogs: [],
  };
  fs.writeFileSync(path.join(dataDir, 'cigap-db.json'), JSON.stringify(payload, null, 2), 'utf-8');
}

function populateImageFiles(dirPath: string, fileNames: readonly string[]): void {
  fs.mkdirSync(dirPath, { recursive: true });
  for (const name of fileNames) {
    // Write minimal JPEG SOI/EOI header bytes
    fs.writeFileSync(path.join(dirPath, name), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]));
  }
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP PREFLIGHT STATIC ASSETS — REGRESSION TEST SUITE');
  console.log('==============================================================');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-static-manifest-test-'));

  try {
    // -----------------------------------------------------------------------
    // TEST 1: Expected baseline seed URL count is exactly 8 unique assets
    // -----------------------------------------------------------------------
    await runTest('Seed baseline extracts exactly 8 unique static image URLs from INITIAL_REPORTS', () => {
      const urls = collectStaticImageUrlsFromReports(INITIAL_REPORTS);
      assert.equal(urls.length, 8, `Expected 8 unique seed static images, got ${urls.length}`);
      const extracted = urls.map((u) => extractSafeStaticImageBasename(u)).sort();
      assert.deepEqual(extracted, [...EXPECTED_8_SEED_STATIC_FILES].sort());
    });

    // -----------------------------------------------------------------------
    // TEST 2: Manifest generator fails when dist/assets/images does not exist,
    //         and writes accurate size + SHA-256 when it exists
    // -----------------------------------------------------------------------
    await runTest('Manifest generator fails loudly if dist/assets/images is missing and generates accurate size + SHA-256 when present', () => {
      const missingDir = path.join(tmpRoot, 'no-dist', 'dist', 'assets', 'images');
      assert.throws(
        () => collectStaticAssetsManifestFromDir(missingDir),
        /tidak ditemukan/i,
        'Generator must throw when dist/assets/images does not exist'
      );

      const genProjectDir = path.join(tmpRoot, 'gen-project');
      const distImagesDir = path.join(genProjectDir, 'dist', 'assets', 'images');
      populateImageFiles(distImagesDir, EXPECTED_8_SEED_STATIC_FILES);
      // Subdirectories must be ignored safely
      fs.mkdirSync(path.join(distImagesDir, 'nested-dir'), { recursive: true });

      const outFile = path.join(genProjectDir, 'server', 'generated', 'staticAssetsManifest.ts');
      const manifest = generateStaticAssetsManifest({
        rootDir: genProjectDir,
        sourceDir: distImagesDir,
        outputFile: outFile,
      });

      assert.equal(manifest.generated, true);
      assert.equal(manifest.sourceDir, 'dist/assets/images');
      assert.equal(manifest.entries.length, 8);
      assert.ok(fs.existsSync(outFile), 'Generated TS manifest file must be written');

      const potholeEntry = manifest.entries.find((e) => e.fileName === 'pothole.jpg');
      assert.ok(potholeEntry, 'pothole.jpg must be present in manifest');
      assert.equal(potholeEntry.publicPath, '/assets/images/pothole.jpg');
      assert.equal(potholeEntry.sizeBytes, 8);
      const expectedSha = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(distImagesDir, 'pothole.jpg')))
        .digest('hex');
      assert.equal(potholeEntry.sha256, expectedSha);

      const generatedTs = fs.readFileSync(outFile, 'utf-8');
      assert.ok(generatedTs.includes('export const STATIC_ASSETS_MANIFEST: StaticAssetsManifest'));
      assert.ok(generatedTs.includes('generated: true'));
      assert.ok(generatedTs.includes(expectedSha));
    });

    // -----------------------------------------------------------------------
    // TEST 3: Vercel without `public/` directory + 8-asset manifest => missing=0 (READY)
    //         for BOTH PostgreSQL and JSON, with zero fs calls to public/assets/images
    // -----------------------------------------------------------------------
    await runTest('Vercel mode without public/ folder + 8-asset manifest yields missing=0 (READY) in BOTH PostgreSQL and JSON modes', () => {
      const vercelEmptyRoot = path.join(tmpRoot, 'vercel-no-public');
      fs.mkdirSync(vercelEmptyRoot, { recursive: true });
      assert.equal(fs.existsSync(path.join(vercelEmptyRoot, 'public')), false);
      assert.equal(fs.existsSync(path.join(vercelEmptyRoot, 'dist')), false);

      const fullManifest = buildManifestForFiles(EXPECTED_8_SEED_STATIC_FILES, true);
      const pgHealth = createHealthyPgReport();

      // Verify zero fs.existsSync / fs.statSync calls targeting public/assets/images in Vercel mode
      const origExistsSync = fs.existsSync;
      const origStatSync = fs.statSync;
      const checkedStaticPaths: string[] = [];
      (fs as unknown as { existsSync: typeof fs.existsSync }).existsSync = ((p: fs.PathLike) => {
        const s = String(p);
        if (s.includes('assets' + path.sep + 'images') || s.includes('assets/images')) {
          checkedStaticPaths.push(s);
        }
        return origExistsSync(p);
      }) as typeof fs.existsSync;
      (fs as unknown as { statSync: typeof fs.statSync }).statSync = ((...args: Parameters<typeof fs.statSync>) => {
        const s = String(args[0]);
        if (s.includes('assets' + path.sep + 'images') || s.includes('assets/images')) {
          checkedStaticPaths.push(s);
        }
        return origStatSync(...args);
      }) as typeof fs.statSync;

      try {
        // PostgreSQL mode on Vercel
        const pgResult = inspectLegacyPostgresIntegrity(pgHealth, vercelEmptyRoot, {
          isVercel: true,
          staticManifest: fullManifest,
        });
        assert.equal(pgResult.status, 'READY');
        assert.equal(pgResult.meta.missingStaticAssets, 0);
        assert.equal(pgResult.meta.staticAssetSource, 'build_manifest');
        assert.equal(pgResult.meta.expectedStaticAssets, 8);
        assert.ok(pgResult.summary.includes('0 foto statis hilang'));

        // JSON mode on Vercel
        const vercelTmpDataDir = path.join(tmpRoot, 'vercel-json-data');
        writeJsonDbFixture(vercelTmpDataDir);
        const jsonResult = inspectLegacyJsonIntegrity(vercelTmpDataDir, vercelEmptyRoot, {
          isVercel: true,
          staticManifest: fullManifest,
        });
        assert.equal(jsonResult.status, 'READY');
        assert.equal(jsonResult.meta.missingStaticAssets, 0);
        assert.equal(jsonResult.meta.staticAssetSource, 'build_manifest');
        assert.equal(jsonResult.meta.expectedStaticAssets, 8);
        assert.ok(jsonResult.summary.includes('0 foto statis hilang'));

        assert.equal(
          checkedStaticPaths.length,
          0,
          `Vercel mode must NEVER call fs.existsSync/fs.statSync on assets/images, saw: ${checkedStaticPaths.join(', ')}`
        );
      } finally {
        (fs as unknown as { existsSync: typeof fs.existsSync }).existsSync = origExistsSync;
        (fs as unknown as { statSync: typeof fs.statSync }).statSync = origStatSync;
      }
    });

    // -----------------------------------------------------------------------
    // TEST 4: One asset missing from manifest (7/8) => missing=1 (NEEDS REVIEW)
    //         for BOTH PostgreSQL and JSON modes
    // -----------------------------------------------------------------------
    await runTest('Vercel mode with 1 missing asset in manifest (7/8) yields missing=1 (NEEDS REVIEW) in PostgreSQL and JSON', () => {
      const vercelEmptyRoot = path.join(tmpRoot, 'vercel-missing-one');
      fs.mkdirSync(vercelEmptyRoot, { recursive: true });
      const partialFiles = EXPECTED_8_SEED_STATIC_FILES.filter((f) => f !== 'pothole.jpg');
      assert.equal(partialFiles.length, 7);
      const partialManifest = buildManifestForFiles(partialFiles, true);

      const pgResult = inspectLegacyPostgresIntegrity(createHealthyPgReport(), vercelEmptyRoot, {
        isVercel: true,
        staticManifest: partialManifest,
      });
      assert.equal(pgResult.status, 'NEEDS REVIEW');
      assert.equal(pgResult.meta.missingStaticAssets, 1);
      assert.equal(pgResult.meta.staticAssetSource, 'build_manifest');
      assert.ok(pgResult.summary.includes('foto statis hilang=1'));

      const jsonDataDir = path.join(tmpRoot, 'vercel-json-missing-one');
      writeJsonDbFixture(jsonDataDir);
      const jsonResult = inspectLegacyJsonIntegrity(jsonDataDir, vercelEmptyRoot, {
        isVercel: true,
        staticManifest: partialManifest,
      });
      assert.equal(jsonResult.status, 'NEEDS REVIEW');
      assert.equal(jsonResult.meta.missingStaticAssets, 1);
      assert.equal(jsonResult.meta.staticAssetSource, 'build_manifest');
      assert.ok(jsonResult.summary.includes('foto statis hilang=1'));
    });

    // -----------------------------------------------------------------------
    // TEST 5: Local filesystem mode supports BOTH `public` and `dist`
    //         and detects missing files accurately
    // -----------------------------------------------------------------------
    await runTest('Local filesystem mode supports public/assets/images and dist/assets/images and detects missing files', () => {
      const pgHealth = createHealthyPgReport();

      // 5a. Complete in public/assets/images only (no dist/)
      const publicOnlyRoot = path.join(tmpRoot, 'local-public-only');
      populateImageFiles(path.join(publicOnlyRoot, 'public', 'assets', 'images'), EXPECTED_8_SEED_STATIC_FILES);
      const publicDataDir = path.join(tmpRoot, 'local-public-data');
      writeJsonDbFixture(publicDataDir);

      const pgPublic = inspectLegacyPostgresIntegrity(pgHealth, publicOnlyRoot, { isVercel: false });
      assert.equal(pgPublic.status, 'READY');
      assert.equal(pgPublic.meta.missingStaticAssets, 0);
      assert.equal(pgPublic.meta.staticAssetSource, 'local_filesystem');

      const jsonPublic = inspectLegacyJsonIntegrity(publicDataDir, publicOnlyRoot, { isVercel: false });
      assert.equal(jsonPublic.status, 'READY');
      assert.equal(jsonPublic.meta.missingStaticAssets, 0);
      assert.equal(jsonPublic.meta.staticAssetSource, 'local_filesystem');

      // 5b. Complete in dist/assets/images only (no public/)
      const distOnlyRoot = path.join(tmpRoot, 'local-dist-only');
      populateImageFiles(path.join(distOnlyRoot, 'dist', 'assets', 'images'), EXPECTED_8_SEED_STATIC_FILES);

      const pgDist = inspectLegacyPostgresIntegrity(pgHealth, distOnlyRoot, { isVercel: false });
      assert.equal(pgDist.status, 'READY');
      assert.equal(pgDist.meta.missingStaticAssets, 0);
      assert.equal(pgDist.meta.staticAssetSource, 'local_filesystem');

      const jsonDist = inspectLegacyJsonIntegrity(publicDataDir, distOnlyRoot, { isVercel: false });
      assert.equal(jsonDist.status, 'READY');
      assert.equal(jsonDist.meta.missingStaticAssets, 0);
      assert.equal(jsonDist.meta.staticAssetSource, 'local_filesystem');

      // 5c. Missing 1 asset locally in both public/ and dist/
      const partialLocalRoot = path.join(tmpRoot, 'local-missing-one');
      populateImageFiles(
        path.join(partialLocalRoot, 'public', 'assets', 'images'),
        EXPECTED_8_SEED_STATIC_FILES.filter((f) => f !== 'waste.jpg')
      );
      const pgLocalMissing = inspectLegacyPostgresIntegrity(pgHealth, partialLocalRoot, { isVercel: false });
      assert.equal(pgLocalMissing.status, 'NEEDS REVIEW');
      assert.equal(pgLocalMissing.meta.missingStaticAssets, 1);

      const jsonLocalMissing = inspectLegacyJsonIntegrity(publicDataDir, partialLocalRoot, { isVercel: false });
      assert.equal(jsonLocalMissing.status, 'NEEDS REVIEW');
      assert.equal(jsonLocalMissing.meta.missingStaticAssets, 1);
    });

    // -----------------------------------------------------------------------
    // TEST 6: Duplicate static image references are counted strictly ONCE
    // -----------------------------------------------------------------------
    await runTest('Duplicate static asset references across reports/fields are counted strictly once', () => {
      const emptyRoot = path.join(tmpRoot, 'dedupe-empty');
      fs.mkdirSync(emptyRoot, { recursive: true });

      const duplicatedUrls = [
        '/assets/images/pothole.jpg',
        '/assets/images/pothole.jpg',
        '/assets/images/pothole.jpg',
        '/assets/images/waste.jpg',
        '/assets/images/waste.jpg',
      ];

      // Local check with only waste.jpg present -> pothole.jpg repeated 3 times must count as missing=1
      populateImageFiles(path.join(emptyRoot, 'public', 'assets', 'images'), ['waste.jpg']);
      const localRes = verifyStaticImageAssets(duplicatedUrls, { rootDir: emptyRoot, isVercel: false });
      assert.equal(localRes.expectedUniqueCount, 2);
      assert.equal(localRes.verifiedCount, 1);
      assert.equal(localRes.missingCount, 1);
      assert.deepEqual(localRes.missingAssets, ['/assets/images/pothole.jpg']);

      // Vercel check with only waste.jpg in manifest -> pothole.jpg repeated 3 times must count as missing=1
      const manifestOnlyWaste = buildManifestForFiles(['waste.jpg'], true);
      const vercelRes = verifyStaticImageAssets(duplicatedUrls, {
        rootDir: emptyRoot,
        isVercel: true,
        staticManifest: manifestOnlyWaste,
      });
      assert.equal(vercelRes.expectedUniqueCount, 2);
      assert.equal(vercelRes.verifiedCount, 1);
      assert.equal(vercelRes.missingCount, 1);
      assert.deepEqual(vercelRes.missingAssets, ['/assets/images/pothole.jpg']);

      // JSON mode: CPT-2026-001 and CPT-2026-005 both reference /assets/images/pothole.jpg (3 total refs in INITIAL_REPORTS)
      const jsonDir = path.join(tmpRoot, 'dedupe-json');
      writeJsonDbFixture(jsonDir);
      const jsonCheck = inspectLegacyJsonIntegrity(jsonDir, emptyRoot, {
        isVercel: true,
        staticManifest: buildManifestForFiles(
          EXPECTED_8_SEED_STATIC_FILES.filter((f) => f !== 'pothole.jpg'),
          true
        ),
      });
      assert.equal(jsonCheck.status, 'NEEDS REVIEW');
      assert.equal(jsonCheck.meta.expectedStaticAssets, 8);
      assert.equal(
        jsonCheck.meta.missingStaticAssets,
        1,
        'pothole.jpg referenced in both CPT-2026-001 and CPT-2026-005 must count as missing=1, not 2 or 3'
      );
    });

    // -----------------------------------------------------------------------
    // TEST 7: Path traversal & invalid basenames are strictly rejected
    // -----------------------------------------------------------------------
    await runTest('Path traversal and unsafe basenames are strictly rejected in both Vercel and local modes', () => {
      const traversalCases = [
        '/assets/images/../pothole.jpg',
        '/assets/images/..\\pothole.jpg',
        '/assets/images/%2e%2e/pothole.jpg',
        '/assets/images/sub/pothole.jpg',
        '/assets/images/.env',
        '/assets/images/..',
        '/assets/images/',
        '/assets/images/pothole.jpg?download=1',
        '/assets/images/pothole.jpg#frag',
        '/assets/images/pothole.jpg\0.png',
        '../assets/images/pothole.jpg',
        '../../etc/passwd',
      ];

      for (const bad of traversalCases) {
        assert.equal(
          extractSafeStaticImageBasename(bad),
          null,
          `Expected traversal/unsafe path to be rejected: ${JSON.stringify(bad)}`
        );
      }

      assert.equal(isValidStaticImageBasename('pothole.jpg'), true);
      assert.equal(isValidStaticImageBasename('road_pothole_evidence_1789879667430.jpg'), true);
      assert.equal(isValidStaticImageBasename('../pothole.jpg'), false);
      assert.equal(isValidStaticImageBasename('sub/pothole.jpg'), false);

      // Even when pothole.jpg actually exists on disk AND in manifest, `/assets/images/../pothole.jpg` MUST be rejected
      const localRoot = path.join(tmpRoot, 'traversal-local');
      populateImageFiles(path.join(localRoot, 'public', 'assets', 'images'), ['pothole.jpg']);
      // Also create a decoy file in parent dir (`public/assets/pothole.jpg`) to verify traversal cannot read it
      fs.writeFileSync(path.join(localRoot, 'public', 'assets', 'pothole.jpg'), 'decoy');

      const manifestWithPothole = buildManifestForFiles(['pothole.jpg'], true);

      const localTraversal = verifyStaticImageAssets(
        ['/assets/images/../pothole.jpg', '/assets/images/sub/pothole.jpg'],
        { rootDir: localRoot, isVercel: false }
      );
      assert.equal(localTraversal.missingCount, 2);
      assert.equal(localTraversal.invalidPaths.length, 2);

      const vercelTraversal = verifyStaticImageAssets(
        ['/assets/images/../pothole.jpg', '/assets/images/%2e%2e/pothole.jpg'],
        { rootDir: localRoot, isVercel: true, staticManifest: manifestWithPothole }
      );
      assert.equal(vercelTraversal.missingCount, 2);
      assert.equal(vercelTraversal.invalidPaths.length, 2);

      // JSON mode containing a traversal path in a report must NOT return READY
      const traversalJsonDir = path.join(tmpRoot, 'traversal-json');
      const reportsWithTraversal = INITIAL_REPORTS.map((r, idx) =>
        idx === 0
          ? {
              ...r,
              photos: [...(r.photos || []), { id: 'bad-1', url: '/assets/images/../secret.jpg' }],
            }
          : r
      );
      writeJsonDbFixture(traversalJsonDir, reportsWithTraversal);
      const jsonTraversalRes = inspectLegacyJsonIntegrity(traversalJsonDir, localRoot, {
        isVercel: true,
        staticManifest: buildManifestForFiles(EXPECTED_8_SEED_STATIC_FILES, true),
      });
      assert.equal(jsonTraversalRes.status, 'NEEDS REVIEW');
      assert.equal(jsonTraversalRes.meta.missingStaticAssets, 1);
      assert.equal(jsonTraversalRes.meta.invalidStaticAssetPaths, 1);
    });

    // -----------------------------------------------------------------------
    // TEST 8: Empty or un-generated fallback manifest NEVER claims assets exist
    // -----------------------------------------------------------------------
    await runTest('Empty or un-generated fallback manifest never claims static assets exist (PostgreSQL and JSON)', () => {
      const vercelRoot = path.join(tmpRoot, 'empty-manifest-root');
      fs.mkdirSync(vercelRoot, { recursive: true });
      const jsonDir = path.join(tmpRoot, 'empty-manifest-json');
      writeJsonDbFixture(jsonDir);
      const pgHealth = createHealthyPgReport();

      const fallbackManifest: StaticAssetsManifest = {
        version: 1,
        generated: false,
        generatedAt: null,
        sourceDir: 'dist/assets/images',
        entries: [],
      };

      const emptyGeneratedManifest: StaticAssetsManifest = {
        version: 1,
        generated: true,
        generatedAt: '2026-12-12T12:00:00.000Z',
        sourceDir: 'dist/assets/images',
        entries: [],
      };

      for (const manifest of [fallbackManifest, emptyGeneratedManifest]) {
        const pgRes = inspectLegacyPostgresIntegrity(pgHealth, vercelRoot, {
          isVercel: true,
          staticManifest: manifest,
        });
        assert.equal(pgRes.status, 'NEEDS REVIEW');
        assert.equal(pgRes.meta.missingStaticAssets, 8);
        assert.equal(pgRes.meta.staticAssetSource, 'build_manifest');

        const jsonRes = inspectLegacyJsonIntegrity(jsonDir, vercelRoot, {
          isVercel: true,
          staticManifest: manifest,
        });
        assert.equal(jsonRes.status, 'NEEDS REVIEW');
        assert.equal(jsonRes.meta.missingStaticAssets, 8);
        assert.equal(jsonRes.meta.staticAssetSource, 'build_manifest');
      }
    });

    // -----------------------------------------------------------------------
    // TEST 9: End-to-end `runProductionPreflightCheck` preserves API contract
    //         on simulated Vercel Preview without public/ directory
    // -----------------------------------------------------------------------
    await runTest('runProductionPreflightCheck preserves API response contract on simulated Vercel Preview', async () => {
      const prevEnv = {
        VERCEL: process.env.VERCEL,
        VERCEL_ENV: process.env.VERCEL_ENV,
        CIGAP_STORAGE_DRIVER: process.env.CIGAP_STORAGE_DRIVER,
        DATABASE_URL: process.env.DATABASE_URL,
      };

      const vercelRoot = path.join(tmpRoot, 'e2e-vercel-root');
      const vercelDataDir = path.join(tmpRoot, 'e2e-vercel-data');
      fs.mkdirSync(vercelRoot, { recursive: true });
      writeJsonDbFixture(vercelDataDir);

      try {
        process.env.VERCEL = '1';
        process.env.VERCEL_ENV = 'preview';
        process.env.CIGAP_STORAGE_DRIVER = 'json';
        delete process.env.DATABASE_URL;

        const report = await runProductionPreflightCheck({
          rootDir: vercelRoot,
          dataDir: vercelDataDir,
          staticManifest: buildManifestForFiles(EXPECTED_8_SEED_STATIC_FILES, true),
        });

        assert.equal(report.environment, 'preview');
        assert.equal(report.isVercel, true);
        assert.equal(report.items.length, 10);
        assert.equal(report.items.some((i) => i.id.startsWith('whatsapp_')), false);

        const legacyItem = report.items.find((i) => i.id === 'legacy_data_integrity');
        assert.ok(legacyItem, 'legacy_data_integrity item must exist');
        assert.equal(legacyItem.order, 4);
        assert.equal(legacyItem.category, 'database');
        assert.equal(legacyItem.status, 'READY');
        assert.equal(legacyItem.meta?.missingStaticAssets, 0);
        assert.equal(legacyItem.meta?.staticAssetSource, 'build_manifest');

        // Contract check: all meta values must strictly be primitive (string | number | boolean | null)
        for (const [key, value] of Object.entries(legacyItem.meta || {})) {
          const validPrimitive =
            value === null ||
            typeof value === 'string' ||
            typeof value === 'number' ||
            typeof value === 'boolean';
          assert.ok(validPrimitive, `meta.${key} must be primitive, got ${typeof value}`);
        }
      } finally {
        if (prevEnv.VERCEL === undefined) delete process.env.VERCEL;
        else process.env.VERCEL = prevEnv.VERCEL;
        if (prevEnv.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV;
        else process.env.VERCEL_ENV = prevEnv.VERCEL_ENV;
        if (prevEnv.CIGAP_STORAGE_DRIVER === undefined) delete process.env.CIGAP_STORAGE_DRIVER;
        else process.env.CIGAP_STORAGE_DRIVER = prevEnv.CIGAP_STORAGE_DRIVER;
        if (prevEnv.DATABASE_URL === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = prevEnv.DATABASE_URL;
      }
    });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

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
