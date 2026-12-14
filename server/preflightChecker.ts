import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  checkPostgresHealthAndSchema,
  getConfiguredStorageDriver,
  isPostgresDriverEnabled,
  REQUIRED_POSTGRES_TABLES,
  type PostgresHealthReport,
} from './postgresRepo.ts';
import {
  getMediaStorageStatus,
  probeMediaStorageConnectivity,
  type MediaStorageStatus,
} from './mediaStorage.ts';
import { getEmailOtpRuntimeStatus } from './emailOtp.ts';
import {
  getDeploymentEnvironmentDetails,
  isHardenedCloudRuntime,
  type DeploymentEnvironment,
} from './runtimeEnv.ts';
import {
  STATIC_ASSETS_MANIFEST,
  type StaticAssetsManifest,
} from './generated/staticAssetsManifest.ts';
import { INITIAL_REPORTS } from '../src/data/mockReports.ts';

export type PreflightItemStatus = 'READY' | 'NOT CONFIGURED' | 'INVALID' | 'NEEDS REVIEW';

export type StaticAssetVerificationSource = 'build_manifest' | 'local_filesystem';

export interface StaticAssetVerificationOptions {
  rootDir: string;
  isVercel?: boolean;
  staticManifest?: StaticAssetsManifest;
}

export interface StaticAssetVerificationResult {
  source: StaticAssetVerificationSource;
  manifestGenerated: boolean;
  expectedUniqueCount: number;
  verifiedCount: number;
  missingCount: number;
  missingAssets: string[];
  invalidPaths: string[];
}

export interface ReportStaticPhotoSource {
  photoUrl?: string | null;
  resolvedPhotoUrl?: string | null;
  photos?: Array<{ url?: string | null }> | null;
}

const STATIC_IMAGE_PUBLIC_PREFIX = '/assets/images/';
const SAFE_STATIC_IMAGE_BASENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * Strictly validates a static image filename (basename only, zero path separators or traversal).
 */
export function isValidStaticImageBasename(fileName: string): boolean {
  if (!fileName || typeof fileName !== 'string') return false;
  if (/[\x00-\x1f\x7f]/.test(fileName)) return false;
  if (
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('..') ||
    fileName.includes('%') ||
    fileName.includes('?') ||
    fileName.includes('#')
  ) {
    return false;
  }
  if (path.posix.basename(fileName) !== fileName || path.win32.basename(fileName) !== fileName) {
    return false;
  }
  return SAFE_STATIC_IMAGE_BASENAME_RE.test(fileName);
}

/**
 * Extracts and validates the basename from a `/assets/images/<file>` URL.
 * Returns `null` for any non-matching prefix, nested path, encoded sequence, or path traversal attempt.
 */
export function extractSafeStaticImageBasename(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  if (!rawUrl.startsWith(STATIC_IMAGE_PUBLIC_PREFIX)) return null;
  const remainder = rawUrl.slice(STATIC_IMAGE_PUBLIC_PREFIX.length);
  if (!isValidStaticImageBasename(remainder)) return null;
  return remainder;
}

function isStaticImageCandidateUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  const value = rawUrl.trim();
  if (!value) return false;
  if (value.startsWith(STATIC_IMAGE_PUBLIC_PREFIX)) return true;
  // Also capture malformed traversal attempts targeting assets/images/ so they are explicitly flagged,
  // while skipping external HTTP(S), data URLs, and private /api/media/ proxy URLs.
  if (
    value.includes('assets/images/') &&
    !value.startsWith('http://') &&
    !value.startsWith('https://') &&
    !value.startsWith('data:') &&
    !value.startsWith('/api/media/')
  ) {
    return true;
  }
  return false;
}

/**
 * Collects unique static image asset references across `photoUrl`, `resolvedPhotoUrl`, and `photos[].url`.
 */
export function collectStaticImageUrlsFromReports(
  reports: readonly ReportStaticPhotoSource[]
): string[] {
  const uniqueUrls = new Set<string>();
  for (const report of reports) {
    if (isStaticImageCandidateUrl(report.photoUrl)) {
      uniqueUrls.add(report.photoUrl);
    }
    if (isStaticImageCandidateUrl(report.resolvedPhotoUrl)) {
      uniqueUrls.add(report.resolvedPhotoUrl);
    }
    for (const photo of report.photos || []) {
      if (isStaticImageCandidateUrl(photo?.url)) {
        uniqueUrls.add(photo.url);
      }
    }
  }
  return Array.from(uniqueUrls);
}

function buildValidManifestFileNameSet(manifest: StaticAssetsManifest | undefined): {
  generated: boolean;
  fileNames: Set<string>;
} {
  const fileNames = new Set<string>();
  if (!manifest || manifest.generated !== true || !Array.isArray(manifest.entries)) {
    return { generated: false, fileNames };
  }
  for (const entry of manifest.entries) {
    if (!entry || typeof entry.fileName !== 'string' || typeof entry.publicPath !== 'string') {
      continue;
    }
    if (!isValidStaticImageBasename(entry.fileName)) continue;
    if (entry.publicPath !== `${STATIC_IMAGE_PUBLIC_PREFIX}${entry.fileName}`) continue;
    if (typeof entry.sizeBytes !== 'number' || !Number.isFinite(entry.sizeBytes) || entry.sizeBytes <= 0) {
      continue;
    }
    fileNames.add(entry.fileName);
  }
  return { generated: true, fileNames };
}

function existsAsSafeRegularFileInDir(baseDir: string, safeFileName: string): boolean {
  const resolvedDir = path.resolve(baseDir);
  const resolvedFile = path.resolve(resolvedDir, safeFileName);
  if (!resolvedFile.startsWith(resolvedDir + path.sep)) {
    return false;
  }
  try {
    return fs.statSync(resolvedFile).isFile();
  } catch {
    return false;
  }
}

/**
 * Unified static image verifier shared by both PostgreSQL and JSON preflight paths:
 * - On Vercel Serverless (`isVercel === true`): verifies strictly against the build-time
 *   `STATIC_ASSETS_MANIFEST` generated from `dist/assets/images` (NEVER touches `public/assets/images` on disk).
 * - Locally / CLI (`isVercel === false`): checks real regular files under `public/assets/images`
 *   and `dist/assets/images` with strict basename & path-traversal containment.
 * - Counts each unique asset strictly once; empty/un-generated manifest never claims availability.
 */
export function verifyStaticImageAssets(
  rawUrls: Iterable<string>,
  options: StaticAssetVerificationOptions
): StaticAssetVerificationResult {
  const isVercel =
    typeof options.isVercel === 'boolean'
      ? options.isVercel
      : getDeploymentEnvironmentDetails().isVercel;

  // Deduplicate inputs (valid URLs by canonical safe basename, invalid URLs by exact string)
  const uniqueTargets = new Map<string, { rawUrl: string; safeBasename: string | null }>();
  for (const rawUrl of rawUrls) {
    if (typeof rawUrl !== 'string' || rawUrl.length === 0) continue;
    const safeBasename = extractSafeStaticImageBasename(rawUrl);
    const dedupeKey = safeBasename ? `valid:${safeBasename}` : `invalid:${rawUrl}`;
    if (!uniqueTargets.has(dedupeKey)) {
      uniqueTargets.set(dedupeKey, { rawUrl, safeBasename });
    }
  }

  const missingAssets: string[] = [];
  const invalidPaths: string[] = [];

  if (isVercel) {
    const manifest = options.staticManifest ?? STATIC_ASSETS_MANIFEST;
    const { generated, fileNames } = buildValidManifestFileNameSet(manifest);

    for (const target of uniqueTargets.values()) {
      if (!target.safeBasename) {
        invalidPaths.push(target.rawUrl);
        missingAssets.push(target.rawUrl);
        continue;
      }
      if (!generated || !fileNames.has(target.safeBasename)) {
        missingAssets.push(`${STATIC_IMAGE_PUBLIC_PREFIX}${target.safeBasename}`);
      }
    }

    const expectedUniqueCount = uniqueTargets.size;
    return {
      source: 'build_manifest',
      manifestGenerated: generated,
      expectedUniqueCount,
      verifiedCount: Math.max(0, expectedUniqueCount - missingAssets.length),
      missingCount: missingAssets.length,
      missingAssets,
      invalidPaths,
    };
  }

  const publicImagesDir = path.join(options.rootDir, 'public', 'assets', 'images');
  const distImagesDir = path.join(options.rootDir, 'dist', 'assets', 'images');

  for (const target of uniqueTargets.values()) {
    if (!target.safeBasename) {
      invalidPaths.push(target.rawUrl);
      missingAssets.push(target.rawUrl);
      continue;
    }
    const foundLocally =
      existsAsSafeRegularFileInDir(publicImagesDir, target.safeBasename) ||
      existsAsSafeRegularFileInDir(distImagesDir, target.safeBasename);

    if (!foundLocally) {
      missingAssets.push(`${STATIC_IMAGE_PUBLIC_PREFIX}${target.safeBasename}`);
    }
  }

  const expectedUniqueCount = uniqueTargets.size;
  return {
    source: 'local_filesystem',
    manifestGenerated: false,
    expectedUniqueCount,
    verifiedCount: Math.max(0, expectedUniqueCount - missingAssets.length),
    missingCount: missingAssets.length,
    missingAssets,
    invalidPaths,
  };
}

export interface PreflightCheckItem {
  id:
    | 'postgresql_connection'
    | 'database_schema'
    | 'migration_status'
    | 'legacy_data_integrity'
    | 'photo_storage'
    | 'email_otp_provider'
    | 'email_encryption_key'
    | 'otp_hash_secret'
    | 'phone_encryption_key'
    | 'rate_limit_storage';
  order: number;
  label: string;
  category: 'database' | 'media' | 'email_otp' | 'security';
  status: PreflightItemStatus;
  summary: string;
  actionHint?: string;
  meta?: Record<string, string | number | boolean | null>;
}

export interface ProductionPreflightReport {
  checkedAt: string;
  environment: DeploymentEnvironment;
  isVercel: boolean;
  runtimeHardening: {
    isHardenedCloudRuntime: boolean;
    label: 'hardened_cloud' | 'local_development';
  };
  deploymentInfo: {
    vercelEnv: string | null;
    nodeEnv: string | null;
    gitBranch: string | null;
  };
  overall: {
    databaseReady: boolean;
    mediaReady: boolean;
    emailOtpProductionReady: boolean;
    canCutoverProduction: boolean;
    readyCount: number;
    totalCount: number;
    countsByStatus: Record<PreflightItemStatus, number>;
  };
  items: PreflightCheckItem[];
  requiredEnvChecklist: Array<{
    name: string;
    group: 'database' | 'media' | 'email_otp' | 'security';
    configured: boolean;
    requiredForProduction: boolean;
    purpose: string;
  }>;
}

export interface LegacyIntegrityCheckOptions {
  isVercel?: boolean;
  staticManifest?: StaticAssetsManifest;
}

export function inspectLegacyJsonIntegrity(
  dataDir: string,
  rootDir: string,
  options: LegacyIntegrityCheckOptions = {}
): {
  status: PreflightItemStatus;
  summary: string;
  actionHint?: string;
  meta: Record<string, string | number | boolean | null>;
} {
  const dbPath = path.join(dataDir, 'cigap-db.json');
  const uploadsDir = path.join(dataDir, 'uploads');

  if (!fs.existsSync(dbPath)) {
    return {
      status: 'NEEDS REVIEW',
      summary: 'File sumber lama data/cigap-db.json tidak ditemukan di direktori kerja saat ini.',
      actionHint: 'Pastikan arsip backup JSON lama tetap tersimpan aman sebelum cutover.',
      meta: { fileExists: false },
    };
  }

  try {
    const rawBuf = fs.readFileSync(dbPath);
    const sha256Short = crypto.createHash('sha256').update(rawBuf).digest('hex').slice(0, 16);
    const parsed = JSON.parse(rawBuf.toString('utf-8')) as {
      reports?: Array<{
        id: string;
        photoUrl?: string;
        resolvedPhotoUrl?: string;
        photos?: Array<{ url?: string }>;
      }>;
      reporters?: Array<{ id_pelapor: string }>;
      auditLogs?: unknown[];
    };
    const reports = Array.isArray(parsed.reports) ? parsed.reports : [];
    const reporters = Array.isArray(parsed.reporters) ? parsed.reporters : [];
    const expectedIds = [
      'CPT-2026-001',
      'CPT-2026-002',
      'CPT-2026-003',
      'CPT-2026-004',
      'CPT-2026-005',
      'CPT-2026-006',
      'CPT-2026-007',
    ];
    const idSet = new Set(reports.map((r) => r.id));
    const presentLegacyCount = expectedIds.filter((id) => idSet.has(id)).length;
    const hasPlp001 = reporters.some((r) => r.id_pelapor === 'PLP-2026-001');

    const uniqueStaticUrls = collectStaticImageUrlsFromReports(reports);
    const staticCheck = verifyStaticImageAssets(uniqueStaticUrls, {
      rootDir,
      isVercel: options.isVercel,
      staticManifest: options.staticManifest,
    });
    const missingStaticAssets = staticCheck.missingCount;

    const localUploadCount = fs.existsSync(uploadsDir)
      ? fs.readdirSync(uploadsDir, { withFileTypes: true }).filter((e) => e.isFile()).length
      : 0;

    if (presentLegacyCount === 7 && hasPlp001 && missingStaticAssets === 0) {
      return {
        status: 'READY',
        summary: `Sumber data lama utuh: ${reports.length} laporan (7/7 CPT-2026-001..007), ${reporters.length} pelapor (PLP-2026-001 ada), ${localUploadCount} unggahan lokal, 0 foto statis hilang.`,
        meta: {
          reportsCount: reports.length,
          reportersCount: reporters.length,
          legacySevenComplete: true,
          hasPlp001,
          localUploadCount,
          sha256Prefix: sha256Short,
          missingStaticAssets: 0,
          staticAssetSource: staticCheck.source,
          expectedStaticAssets: staticCheck.expectedUniqueCount,
          invalidStaticAssetPaths: staticCheck.invalidPaths.length,
        },
      };
    }

    return {
      status: 'NEEDS REVIEW',
      summary: `Integritas data lama perlu diperiksa: ${presentLegacyCount}/7 laporan awal, PLP-2026-001=${hasPlp001 ? 'ada' : 'tidak ada'}, foto statis hilang=${missingStaticAssets}.`,
      actionHint:
        staticCheck.source === 'build_manifest' && !staticCheck.manifestGenerated && missingStaticAssets > 0
          ? 'Build-time static asset manifest belum terbentuk. Jalankan "npm run build" agar dist/assets/images terverifikasi sebelum bundle API.'
          : 'Jalankan backup & verifikasi data/cigap-db.json sebelum migrasi.',
      meta: {
        reportsCount: reports.length,
        reportersCount: reporters.length,
        legacySevenComplete: presentLegacyCount === 7,
        hasPlp001,
        missingStaticAssets,
        staticAssetSource: staticCheck.source,
        expectedStaticAssets: staticCheck.expectedUniqueCount,
        invalidStaticAssetPaths: staticCheck.invalidPaths.length,
      },
    };
  } catch {
    return {
      status: 'INVALID',
      summary: 'File data/cigap-db.json gagal dibaca atau format JSON rusak.',
      actionHint: 'Pulihkan data/cigap-db.json dari arsip backup sebelum menjalankan migrasi.',
      meta: { fileExists: true, parseError: true },
    };
  }
}

export function inspectLegacyPostgresIntegrity(
  pgHealth: PostgresHealthReport,
  rootDir: string,
  options: LegacyIntegrityCheckOptions = {}
): {
  status: PreflightItemStatus;
  summary: string;
  actionHint?: string;
  meta: Record<string, string | number | boolean | null>;
} {
  if (!pgHealth.connected) {
    return {
      status: 'INVALID',
      summary: 'Integritas data historis di PostgreSQL tidak dapat diperiksa karena koneksi database gagal.',
      actionHint: 'Periksa DATABASE_URL dan status koneksi PostgreSQL sebelum memeriksa data historis.',
      meta: {
        source: 'postgresql',
        connected: false,
        legacySevenComplete: false,
        hasPlp001: false,
      },
    };
  }

  if (!pgHealth.schemaValid) {
    const presentTablesCount = Math.max(
      0,
      REQUIRED_POSTGRES_TABLES.length - pgHealth.missingTables.length
    );
    return {
      status: 'NEEDS REVIEW',
      summary: `Skema PostgreSQL belum lengkap (${presentTablesCount}/${REQUIRED_POSTGRES_TABLES.length} tabel), sehingga baseline CPT-2026-001..007 belum dapat diverifikasi.`,
      actionHint: 'Jalankan migrasi skema & data (npm run migrate:staging) menggunakan DATABASE_URL_UNPOOLED.',
      meta: {
        source: 'postgresql',
        connected: true,
        schemaValid: false,
        legacySevenComplete: false,
        hasPlp001: false,
      },
    };
  }

  const hasCpt001To007 = Boolean(pgHealth.legacyBaselinePresent?.hasCpt001To007);
  const hasPlp001 = Boolean(pgHealth.legacyBaselinePresent?.hasPlp001);
  const expectedSeedStaticUrls = collectStaticImageUrlsFromReports(INITIAL_REPORTS);
  const staticCheck = verifyStaticImageAssets(expectedSeedStaticUrls, {
    rootDir,
    isVercel: options.isVercel,
    staticManifest: options.staticManifest,
  });
  const missingStaticAssets = staticCheck.missingCount;
  const reportsCount = pgHealth.counts?.reports ?? 0;
  const reportersCount = pgHealth.counts?.reporters ?? 0;

  if (hasCpt001To007 && hasPlp001 && missingStaticAssets === 0) {
    return {
      status: 'READY',
      summary: `Baseline data historis PostgreSQL utuh: ${reportsCount} laporan (7/7 CPT-2026-001..007), ${reportersCount} pelapor (PLP-2026-001 ada), 0 foto statis hilang.`,
      meta: {
        source: 'postgresql',
        reportsCount,
        reportersCount,
        legacySevenComplete: true,
        hasPlp001: true,
        missingStaticAssets: 0,
        staticAssetSource: staticCheck.source,
        expectedStaticAssets: staticCheck.expectedUniqueCount,
        invalidStaticAssetPaths: staticCheck.invalidPaths.length,
      },
    };
  }

  return {
    status: 'NEEDS REVIEW',
    summary: `Baseline data historis PostgreSQL belum lengkap: CPT-2026-001..007=${hasCpt001To007 ? 'lengkap (7/7)' : 'TIDAK LENGKAP'}, PLP-2026-001=${hasPlp001 ? 'ada' : 'tidak ada'}, foto statis hilang=${missingStaticAssets}.`,
    actionHint:
      hasCpt001To007 && hasPlp001 && missingStaticAssets > 0
        ? staticCheck.source === 'build_manifest' && !staticCheck.manifestGenerated
          ? 'Build-time static asset manifest belum terbentuk. Jalankan "npm run build" agar dist/assets/images terverifikasi sebelum bundle API.'
          : 'Pastikan seluruh 8 gambar statis laporan awal tersedia di dist/assets/images saat build.'
        : 'Jalankan skrip migrasi idempoten (scripts/migrate-json-to-postgres.ts) agar 7 laporan awal CPT-2026-001..007 dan PLP-2026-001 terimpor utuh ke PostgreSQL.',
    meta: {
      source: 'postgresql',
      reportsCount,
      reportersCount,
      legacySevenComplete: hasCpt001To007,
      hasPlp001,
      missingStaticAssets,
      staticAssetSource: staticCheck.source,
      expectedStaticAssets: staticCheck.expectedUniqueCount,
      invalidStaticAssetPaths: staticCheck.invalidPaths.length,
    },
  };
}

/**
 * Runs the CiGap Production Preflight Check.
 * NEVER exposes secret values, connection strings, passwords, or tokens.
 */
export async function runProductionPreflightCheck(options: {
  dataDir?: string;
  rootDir?: string;
  fetchImpl?: typeof fetch;
  staticManifest?: StaticAssetsManifest;
} = {}): Promise<ProductionPreflightReport> {
  const checkedAt = new Date().toISOString();
  // Explicitly separate deployment environment label from runtime security hardening
  const envDetails = getDeploymentEnvironmentDetails();
  const isHardenedRuntime = isHardenedCloudRuntime();
  const isVercel = envDetails.isVercel;
  const rootDir = options.rootDir || process.cwd();
  const dataDir =
    options.dataDir ||
    process.env.CIGAP_DATA_DIR?.trim() ||
    (isVercel ? path.join('/tmp', 'cigap-data') : path.join(rootDir, 'data'));

  // Run independent live checks concurrently
  const [pgHealth, mediaProbe]: [
    PostgresHealthReport,
    { ok: boolean; detail: string }
  ] = await Promise.all([
    checkPostgresHealthAndSchema(),
    probeMediaStorageConnectivity(),
  ]);

  const mediaStatus: MediaStorageStatus = getMediaStorageStatus();
  const emailOtpRuntime = getEmailOtpRuntimeStatus();
  const storageDriver = getConfiguredStorageDriver();
  const legacyCheck = isPostgresDriverEnabled()
    ? inspectLegacyPostgresIntegrity(pgHealth, rootDir, {
        isVercel,
        staticManifest: options.staticManifest,
      })
    : inspectLegacyJsonIntegrity(dataDir, rootDir, {
        isVercel,
        staticManifest: options.staticManifest,
      });
  const pgActive = isPostgresDriverEnabled() && pgHealth.connected && pgHealth.schemaValid;

  const items: PreflightCheckItem[] = [];

  // 1. PostgreSQL Connection
  {
    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary =
      'DATABASE_URL belum dikonfigurasi dan CIGAP_STORAGE_DRIVER masih "json".';
    let actionHint: string | undefined =
      'Siapkan PostgreSQL Neon/Supabase, pasang DATABASE_URL (pooled), DATABASE_URL_UNPOOLED (migrasi), dan CIGAP_STORAGE_DRIVER=postgres di Vercel Environment Variables.';

    if (pgHealth.configured) {
      if (!pgHealth.connected) {
        status = 'INVALID';
        summary = `Koneksi ke PostgreSQL gagal: ${pgHealth.errorMessage || 'periksa DATABASE_URL dan SSL.'}`;
      } else if (!pgHealth.driverActive) {
        status = 'NEEDS REVIEW';
        summary = `PostgreSQL terhubung (${pgHealth.serverVersion}, ${pgHealth.latencyMs}ms), tetapi CIGAP_STORAGE_DRIVER masih "${storageDriver}" (belum "postgres").`;
        actionHint = 'Aktifkan CIGAP_STORAGE_DRIVER=postgres setelah migrasi Staging terverifikasi.';
      } else if (!pgHealth.unpooledUrlConfigured) {
        status = 'NEEDS REVIEW';
        summary = `PostgreSQL pooled terhubung (${pgHealth.serverVersion}, ${pgHealth.latencyMs}ms), tetapi DATABASE_URL_UNPOOLED belum diset untuk migrasi DDL.`;
        actionHint = 'Tambahkan DATABASE_URL_UNPOOLED (direct connection) untuk menjalankan skrip migrasi.';
      } else {
        status = 'READY';
        summary = `PostgreSQL pooled & unpooled aktif (${pgHealth.serverVersion}, latensi ${pgHealth.latencyMs}ms, driver=postgres).`;
        actionHint = undefined;
      }
    }

    items.push({
      id: 'postgresql_connection',
      order: 1,
      label: 'PostgreSQL Connection',
      category: 'database',
      status,
      summary,
      actionHint,
      meta: {
        driver: storageDriver,
        pooledConfigured: pgHealth.pooledUrlConfigured,
        unpooledConfigured: pgHealth.unpooledUrlConfigured,
        connected: pgHealth.connected,
        latencyMs: pgHealth.latencyMs,
      },
    });
  }

  // 2. Database Schema
  {
    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary = 'Skema PostgreSQL belum dapat diperiksa karena DATABASE_URL belum aktif.';
    let actionHint: string | undefined =
      'Jalankan db/migrations/001_cigap_schema.sql melalui scripts/migrate-json-to-postgres.ts --apply --target=staging.';

    if (pgHealth.configured && !pgHealth.connected) {
      status = 'INVALID';
      summary = 'Gagal memeriksa tabel PostgreSQL karena koneksi database gagal.';
    } else if (pgHealth.connected) {
      if (pgHealth.schemaValid) {
        status = 'READY';
        summary = `Seluruh 17 tabel skema CiGap tersedia (${pgHealth.appliedMigrations.join(', ') || '001_cigap_schema'}).`;
        actionHint = undefined;
      } else {
        status = 'NEEDS REVIEW';
        summary = `${pgHealth.missingTables.length} tabel wajib belum ditemukan di PostgreSQL: ${pgHealth.missingTables.slice(0, 5).join(', ')}${pgHealth.missingTables.length > 5 ? ', ...' : ''}.`;
      }
    }

    items.push({
      id: 'database_schema',
      order: 2,
      label: 'Database Schema',
      category: 'database',
      status,
      summary,
      actionHint,
      meta: {
        schemaValid: pgHealth.schemaValid,
        missingTablesCount: pgHealth.missingTables.length,
      },
    });
  }

  // 3. Migration Status
  {
    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary =
      'Data operasional masih berada di penyimpanan JSON lokal; migrasi ke PostgreSQL belum dijalankan.';
    let actionHint: string | undefined =
      'Jalankan backup (npm run backup:legacy), dry-run (npm run migrate:dry-run), lalu migrasi Staging (npm run migrate:staging).';

    if (pgHealth.connected && pgHealth.schemaValid && pgHealth.counts) {
      if (
        pgHealth.legacyBaselinePresent?.hasCpt001To007 &&
        pgHealth.legacyBaselinePresent?.hasPlp001
      ) {
        status = pgHealth.driverActive ? 'READY' : 'NEEDS REVIEW';
        summary = pgHealth.driverActive
          ? `Migrasi terverifikasi: ${pgHealth.counts.reports} laporan (termasuk CPT-2026-001..007), ${pgHealth.counts.reporters} pelapor (termasuk PLP-2026-001), ${pgHealth.counts.photos} foto, ${pgHealth.counts.auditLogs} audit log.`
          : `Data historis sudah ada di PostgreSQL (${pgHealth.counts.reports} laporan), namun runtime masih memakai driver "${storageDriver}".`;
        actionHint = pgHealth.driverActive
          ? undefined
          : 'Ubah CIGAP_STORAGE_DRIVER=postgres setelah seluruh pemeriksaan Staging lulus.';
      } else if (pgHealth.counts.reports === 0) {
        status = 'NOT CONFIGURED';
        summary =
          'Skema PostgreSQL sudah siap tetapi tabel laporan masih kosong (belum diimpor dari backup JSON).';
      } else {
        status = 'NEEDS REVIEW';
        summary = `PostgreSQL berisi ${pgHealth.counts.reports} laporan, namun kelengkapan 7 laporan awal (${pgHealth.legacyBaselinePresent?.foundLegacyReportIds.length || 0}/7) atau PLP-2026-001 perlu diverifikasi.`;
      }
    } else if (pgHealth.configured && !pgHealth.connected) {
      status = 'INVALID';
      summary = 'Status migrasi tidak dapat diverifikasi karena koneksi PostgreSQL gagal.';
    }

    items.push({
      id: 'migration_status',
      order: 3,
      label: 'Migration Status',
      category: 'database',
      status,
      summary,
      actionHint,
      meta: {
        pgReports: pgHealth.counts?.reports ?? null,
        pgReporters: pgHealth.counts?.reporters ?? null,
        legacyCompleteInPg: pgHealth.legacyBaselinePresent?.hasCpt001To007 ?? false,
      },
    });
  }

  // 4. Legacy Data Integrity
  items.push({
    id: 'legacy_data_integrity',
    order: 4,
    label: 'Legacy Data Integrity',
    category: 'database',
    status: legacyCheck.status,
    summary: legacyCheck.summary,
    actionHint: legacyCheck.actionHint,
    meta: legacyCheck.meta,
  });

  // 5. Photo Storage
  {
    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary = mediaStatus.statusMessage;
    let actionHint: string | undefined =
      'Konfigurasikan CIGAP_MEDIA_DRIVER=vercel_blob + BLOB_READ_WRITE_TOKEN (private store) atau S3 Private Bucket di Vercel Environment Variables.';

    if (mediaStatus.driver === 'vercel_blob' || mediaStatus.driver === 's3') {
      if (!mediaStatus.readyForProduction) {
        status = 'NOT CONFIGURED';
      } else if (mediaProbe.ok) {
        status = 'READY';
        summary = `${mediaProbe.detail} Akses foto privat dilayani melalui proxy backend /api/media/:id.`;
        actionHint = undefined;
      } else {
        status = 'INVALID';
        summary = mediaProbe.detail;
      }
    } else {
      status = 'NOT CONFIGURED';
    }

    items.push({
      id: 'photo_storage',
      order: 5,
      label: 'Photo Storage',
      category: 'media',
      status,
      summary,
      actionHint,
      meta: {
        driver: mediaStatus.driver,
        isPrivateByDefault: mediaStatus.isPrivateByDefault,
        isPersistentOnVercel: mediaStatus.isPersistentOnVercel,
      },
    });
  }

  // 6. Email OTP Provider (Gmail SMTP Only — Real Email Delivery)
  {
    const configuredProvider = (process.env.EMAIL_OTP_PROVIDER || '')
      .trim()
      .toLowerCase();
    const smtpHostConfigured =
      (process.env.GMAIL_SMTP_HOST || '').trim().toLowerCase() === 'smtp.gmail.com';
    const smtpPortConfigured = (process.env.GMAIL_SMTP_PORT || '').trim() === '465';
    const smtpSecureConfigured =
      (process.env.GMAIL_SMTP_SECURE || '').trim().toLowerCase() === 'true';
    const smtpUserConfigured = emailOtpRuntime.smtpUserConfigured;
    const smtpAppPasswordConfigured =
      (process.env.GMAIL_SMTP_APP_PASSWORD || '').replace(/\s+/g, '').length >= 16;

    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary = '';
    let actionHint: string | undefined;

    if (configuredProvider && configuredProvider !== 'gmail_smtp') {
      status = 'INVALID';
      summary = `EMAIL_OTP_PROVIDER="${configuredProvider}" tidak didukung. Sistem mewajibkan EMAIL_OTP_PROVIDER=gmail_smtp (mode simulasi dan provider lama telah dihapus).`;
      actionHint =
        'Set EMAIL_OTP_PROVIDER=gmail_smtp beserta GMAIL_SMTP_HOST, GMAIL_SMTP_PORT, GMAIL_SMTP_SECURE, GMAIL_SMTP_USER, dan GMAIL_SMTP_APP_PASSWORD di Environment Variables server.';
    } else if (!configuredProvider) {
      status = 'NOT CONFIGURED';
      summary =
        'EMAIL_OTP_PROVIDER belum dikonfigurasi (wajib "gmail_smtp"). Pengiriman Email OTP berada pada status fail-closed (unconfigured_blocked).';
      actionHint =
        'Lengkapi EMAIL_OTP_PROVIDER=gmail_smtp, GMAIL_SMTP_HOST=smtp.gmail.com, GMAIL_SMTP_PORT=465, GMAIL_SMTP_SECURE=true, GMAIL_SMTP_USER, dan GMAIL_SMTP_APP_PASSWORD di server.';
    } else if (!pgActive) {
      status = 'NEEDS REVIEW';
      summary = `Provider Email OTP diset ke gmail_smtp (mode runtime: ${emailOtpRuntime.mode}), namun pengiriman OTP Email tetap diblokir sampai PostgreSQL persisten aktif.`;
      actionHint =
        'Aktifkan PostgreSQL persisten (DATABASE_URL + CIGAP_STORAGE_DRIVER=postgres) sebelum mengaktifkan Email OTP Gmail SMTP.';
    } else if (emailOtpRuntime.mode === 'real_gmail_smtp') {
      status = 'READY';
      summary =
        'Konfigurasi Email OTP Gmail SMTP dan PostgreSQL persisten tersedia di server (status ini menandakan kesiapan konfigurasi, bukan bukti penerimaan inbox).';
    } else {
      status = 'NOT CONFIGURED';
      summary =
        emailOtpRuntime.missingRequirements.length > 0
          ? `Konfigurasi Gmail SMTP belum lengkap: ${emailOtpRuntime.missingRequirements.join(' ')}`
          : 'Konfigurasi Gmail SMTP Email OTP belum lengkap. Pelaporan warga tanpa OTP tetap berjalan normal.';
      actionHint =
        'Lengkapi EMAIL_OTP_PROVIDER=gmail_smtp, GMAIL_SMTP_HOST=smtp.gmail.com, GMAIL_SMTP_PORT=465, GMAIL_SMTP_SECURE=true, GMAIL_SMTP_USER, GMAIL_SMTP_APP_PASSWORD, OTP_HASH_SECRET, dan CIGAP_EMAIL_ENCRYPTION_KEY di environment server.';
    }

    items.push({
      id: 'email_otp_provider',
      order: 6,
      label: 'Email OTP Provider (Gmail SMTP)',
      category: 'email_otp',
      status,
      summary,
      actionHint,
      meta: {
        configuredProvider: configuredProvider || '(unset)',
        runtimeMode: emailOtpRuntime.mode,
        smtpHostConfigured,
        smtpPortConfigured,
        smtpSecureConfigured,
        smtpUserConfigured,
        smtpAppPasswordConfigured,
        realGmailSmtpReady: emailOtpRuntime.realGmailSmtpReady,
      },
    });
  }

  // 7. Email Encryption Key (NEVER reveals secret value)
  {
    const encKey = process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim() || '';
    const otpSecret = process.env.OTP_HASH_SECRET?.trim() || '';
    const phoneKey = process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() || '';
    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary =
      'CIGAP_EMAIL_ENCRYPTION_KEY belum dikonfigurasi (enkripsi AES-256-GCM alamat email pelapor masih memakai fallback sementara).';
    let actionHint: string | undefined =
      'Generate kunci acak terpisah minimal 32 karakter (openssl rand -hex 32) untuk CIGAP_EMAIL_ENCRYPTION_KEY di environment server.';

    if (encKey.length > 0 && encKey.length < 32) {
      status = encKey.length >= 16 ? 'NEEDS REVIEW' : 'INVALID';
      summary = `CIGAP_EMAIL_ENCRYPTION_KEY terlalu pendek (${encKey.length} karakter). Minimal 32 karakter acak untuk Production.`;
    } else if (
      encKey.length >= 32 &&
      ((otpSecret && encKey === otpSecret) || (phoneKey && encKey === phoneKey))
    ) {
      status = 'NEEDS REVIEW';
      summary =
        'CIGAP_EMAIL_ENCRYPTION_KEY sama dengan kunci rahasia lain. Pisahkan kunci untuk isolasi kriptografi.';
    } else if (encKey.length >= 32) {
      status = 'READY';
      summary =
        'CIGAP_EMAIL_ENCRYPTION_KEY terkonfigurasi kuat & terpisah untuk enkripsi AES-256-GCM alamat email pelapor.';
      actionHint = undefined;
    }

    items.push({
      id: 'email_encryption_key',
      order: 7,
      label: 'Email Encryption Key',
      category: 'security',
      status,
      summary,
      actionHint,
      meta: { configured: encKey.length > 0, meetsProductionLength: encKey.length >= 32 },
    });
  }

  // 8. OTP Hash Secret (NEVER reveals secret value)
  {
    const secret = process.env.OTP_HASH_SECRET?.trim() || '';
    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary =
      'OTP_HASH_SECRET belum dikonfigurasi (saat ini menggunakan kunci sementara per-proses).';
    let actionHint: string | undefined =
      'Generate secret acak minimal 32 karakter (openssl rand -hex 32) dan pasang di Vercel Environment Variables sebagai OTP_HASH_SECRET.';

    if (secret.length > 0 && secret.length < 32) {
      status = secret.length >= 16 ? 'NEEDS REVIEW' : 'INVALID';
      summary = `OTP_HASH_SECRET terlalu pendek (${secret.length} karakter). Disarankan minimal 32 karakter acak untuk Production.`;
    } else if (secret.length >= 32) {
      status = 'READY';
      summary =
        'OTP_HASH_SECRET terkonfigurasi kuat (≥ 32 karakter) untuk HMAC Email OTP dan verifikasi grant.';
      actionHint = undefined;
    }

    items.push({
      id: 'otp_hash_secret',
      order: 8,
      label: 'OTP Hash Secret',
      category: 'security',
      status,
      summary,
      actionHint,
      meta: { configured: secret.length > 0, meetsProductionLength: secret.length >= 32 },
    });
  }

  // 9. Phone Encryption Key (NEVER reveals secret value)
  {
    const encKey = process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() || '';
    const otpSecret = process.env.OTP_HASH_SECRET?.trim() || '';
    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary =
      'CIGAP_PHONE_ENCRYPTION_KEY belum dikonfigurasi (enkripsi AES-256-GCM masih menggunakan fallback sementara).';
    let actionHint: string | undefined =
      'Generate kunci acak terpisah minimal 32 karakter (openssl rand -hex 32) untuk CIGAP_PHONE_ENCRYPTION_KEY agar kontak warga terenkripsi persisten lintas redeploy.';

    if (encKey.length > 0 && encKey.length < 32) {
      status = encKey.length >= 16 ? 'NEEDS REVIEW' : 'INVALID';
      summary = `CIGAP_PHONE_ENCRYPTION_KEY terlalu pendek (${encKey.length} karakter). Minimal 32 karakter untuk Production.`;
    } else if (encKey.length >= 32 && otpSecret && encKey === otpSecret) {
      status = 'NEEDS REVIEW';
      summary =
        'CIGAP_PHONE_ENCRYPTION_KEY sama dengan OTP_HASH_SECRET. Pisahkan kedua kunci untuk isolasi kriptografi.';
    } else if (encKey.length >= 32) {
      status = 'READY';
      summary =
        'CIGAP_PHONE_ENCRYPTION_KEY terkonfigurasi kuat & terpisah untuk enkripsi AES-256-GCM kontak warga.';
      actionHint = undefined;
    }

    items.push({
      id: 'phone_encryption_key',
      order: 9,
      label: 'Phone Encryption Key',
      category: 'security',
      status,
      summary,
      actionHint,
      meta: { configured: encKey.length > 0, meetsProductionLength: encKey.length >= 32 },
    });
  }

  // 10. Rate Limit Storage
  {
    let status: PreflightItemStatus = 'NOT CONFIGURED';
    let summary =
      'Rate limiter Email OTP masih menggunakan memori proses lokal (tidak konsisten lintas instance Vercel Serverless).';
    let actionHint: string | undefined =
      'Aktifkan PostgreSQL (CIGAP_STORAGE_DRIVER=postgres) agar tabel otp_rate_limits & otp_challenges menyimpan rate limit lintas instance.';

    if (pgActive) {
      status = 'READY';
      summary =
        'Rate limiting Email OTP (per-email, per-IP, cooldown 60 detik, batas 3/15 menit) tersimpan persisten di PostgreSQL (otp_rate_limits & otp_challenges).';
      actionHint = undefined;
    } else if (pgHealth.connected && pgHealth.schemaValid) {
      status = 'NEEDS REVIEW';
      summary =
        'Tabel otp_rate_limits sudah ada di PostgreSQL, tetapi runtime belum memakai CIGAP_STORAGE_DRIVER=postgres.';
    }

    items.push({
      id: 'rate_limit_storage',
      order: 10,
      label: 'Rate Limit Storage',
      category: 'security',
      status,
      summary,
      actionHint,
      meta: { persistent: pgActive },
    });
  }

  const countsByStatus: Record<PreflightItemStatus, number> = {
    READY: 0,
    'NOT CONFIGURED': 0,
    INVALID: 0,
    'NEEDS REVIEW': 0,
  };
  for (const it of items) {
    countsByStatus[it.status] += 1;
  }

  const byId = new Map(items.map((it) => [it.id, it.status]));
  const databaseReady =
    byId.get('postgresql_connection') === 'READY' &&
    byId.get('database_schema') === 'READY' &&
    byId.get('migration_status') === 'READY';
  const mediaReady = byId.get('photo_storage') === 'READY';
  const emailOtpProductionReady =
    databaseReady &&
    byId.get('email_otp_provider') === 'READY' &&
    byId.get('email_encryption_key') === 'READY' &&
    byId.get('otp_hash_secret') === 'READY' &&
    byId.get('rate_limit_storage') === 'READY';

  const canCutoverProduction = databaseReady && mediaReady && countsByStatus.INVALID === 0;

  const requiredEnvChecklist: ProductionPreflightReport['requiredEnvChecklist'] = [
    {
      name: 'DATABASE_URL',
      group: 'database',
      configured: Boolean(process.env.DATABASE_URL?.trim()),
      requiredForProduction: true,
      purpose: 'Pooled PostgreSQL URL (Neon/Supabase) untuk runtime serverless Vercel',
    },
    {
      name: 'DATABASE_URL_UNPOOLED',
      group: 'database',
      configured: Boolean(process.env.DATABASE_URL_UNPOOLED?.trim()),
      requiredForProduction: true,
      purpose: 'Direct/unpooled PostgreSQL URL khusus menjalankan DDL & skrip migrasi',
    },
    {
      name: 'CIGAP_STORAGE_DRIVER',
      group: 'database',
      configured: process.env.CIGAP_STORAGE_DRIVER?.trim().toLowerCase() === 'postgres',
      requiredForProduction: true,
      purpose: 'Switch penyimpanan: "json" (dev) atau "postgres" (Staging/Production)',
    },
    {
      name: 'CIGAP_MEDIA_DRIVER',
      group: 'media',
      configured: ['vercel_blob', 's3'].includes(
        (process.env.CIGAP_MEDIA_DRIVER || '').trim().toLowerCase()
      ),
      requiredForProduction: true,
      purpose: 'Driver media privat: "vercel_blob" atau "s3"',
    },
    {
      name: 'BLOB_READ_WRITE_TOKEN',
      group: 'media',
      configured:
        mediaStatus.driver === 's3'
          ? mediaStatus.s3Configured
          : Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim()),
      requiredForProduction: mediaStatus.driver !== 's3',
      purpose:
        mediaStatus.driver === 's3'
          ? 'Opsional (aktif memakai S3_ENDPOINT/S3_BUCKET/S3_REGION/S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY)'
          : 'Token private store Vercel Blob (atau gunakan set variabel S3_* dengan CIGAP_MEDIA_DRIVER=s3)',
    },
    {
      name: 'EMAIL_OTP_PROVIDER',
      group: 'email_otp',
      configured: (process.env.EMAIL_OTP_PROVIDER || '').trim().toLowerCase() === 'gmail_smtp',
      requiredForProduction: true,
      purpose: 'Wajib "gmail_smtp" untuk pengiriman Email OTP nyata melalui Gmail SMTP',
    },
    {
      name: 'GMAIL_SMTP_HOST',
      group: 'email_otp',
      configured: (process.env.GMAIL_SMTP_HOST || '').trim().toLowerCase() === 'smtp.gmail.com',
      requiredForProduction: true,
      purpose: 'Host SMTP Gmail (wajib smtp.gmail.com)',
    },
    {
      name: 'GMAIL_SMTP_PORT',
      group: 'email_otp',
      configured: (process.env.GMAIL_SMTP_PORT || '').trim() === '465',
      requiredForProduction: true,
      purpose: 'Port SMTPS Gmail (wajib 465)',
    },
    {
      name: 'GMAIL_SMTP_SECURE',
      group: 'email_otp',
      configured: (process.env.GMAIL_SMTP_SECURE || '').trim().toLowerCase() === 'true',
      requiredForProduction: true,
      purpose: 'Wajib "true" untuk koneksi TLS langsung pada port 465',
    },
    {
      name: 'GMAIL_SMTP_USER',
      group: 'email_otp',
      configured: emailOtpRuntime.smtpUserConfigured,
      requiredForProduction: true,
      purpose: 'Alamat akun Gmail khusus aplikasi CiGap (juga digunakan sebagai pengirim CiGap <email>)',
    },
    {
      name: 'GMAIL_SMTP_APP_PASSWORD',
      group: 'email_otp',
      configured: (process.env.GMAIL_SMTP_APP_PASSWORD || '').replace(/\s+/g, '').length >= 16,
      requiredForProduction: true,
      purpose: 'Google App Password 16 karakter (server-side only, tidak pernah ditampilkan atau dicatat ke log)',
    },
    {
      name: 'CIGAP_EMAIL_ENCRYPTION_KEY',
      group: 'security',
      configured: (process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim().length || 0) >= 32,
      requiredForProduction: true,
      purpose: 'Kunci rahasia ≥ 32 karakter terpisah untuk enkripsi AES-256-GCM alamat email pelapor',
    },
    {
      name: 'OTP_HASH_SECRET',
      group: 'security',
      configured: (process.env.OTP_HASH_SECRET?.trim().length || 0) >= 32,
      requiredForProduction: true,
      purpose: 'Kunci rahasia ≥ 32 karakter untuk HMAC Email OTP, grant verifikasi, & phone hash',
    },
    {
      name: 'CIGAP_PHONE_ENCRYPTION_KEY',
      group: 'security',
      configured: (process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim().length || 0) >= 32,
      requiredForProduction: true,
      purpose: 'Kunci rahasia ≥ 32 karakter terpisah untuk enkripsi AES-256-GCM kontak telepon warga',
    },
    {
      name: 'CIGAP_ADMIN_PASSCODE',
      group: 'security',
      configured: Boolean(process.env.CIGAP_ADMIN_PASSCODE?.trim()),
      requiredForProduction: false,
      purpose: 'Opsional: PIN cadangan SUPER_ADMIN (nama kanonis tunggal; akun petugas individual tetap utama)',
    },
  ];

  return {
    checkedAt,
    environment: envDetails.environment,
    isVercel,
    runtimeHardening: {
      isHardenedCloudRuntime: isHardenedRuntime,
      label: isHardenedRuntime ? 'hardened_cloud' : 'local_development',
    },
    deploymentInfo: {
      vercelEnv: envDetails.vercelEnv,
      nodeEnv: envDetails.nodeEnv,
      gitBranch: envDetails.gitBranch,
    },
    overall: {
      databaseReady,
      mediaReady,
      emailOtpProductionReady,
      canCutoverProduction,
      readyCount: countsByStatus.READY,
      totalCount: items.length,
      countsByStatus,
    },
    items,
    requiredEnvChecklist,
  };
}
