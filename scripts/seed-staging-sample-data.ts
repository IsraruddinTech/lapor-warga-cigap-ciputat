#!/usr/bin/env tsx
/**
 * CiGap — Hardened Non-Destructive Neon Staging Sample Data Seeder CLI
 *
 * Seeds Neon PostgreSQL Staging (`cigap-staging` / `/neondb`) strictly using
 * official backend sample constants from `src/data/mockReports.ts`
 * (`INITIAL_REPORTS` & `INITIAL_NOTIFICATIONS`).
 *
 * SECURITY & INTEGRITY GUARANTEES:
 * - Strictly requires explicit `--target=staging`. Rejects production, main, omitted, or unknown targets.
 * - Default mode is `--dry-run` (ZERO database connections, ZERO SQL executed).
 * - Requires `DATABASE_URL_UNPOOLED` explicitly (ZERO fallback to `DATABASE_URL`).
 * - Exact hostname allowlist: `ep-young-darkness-bivxf6up.c-5.ap-southeast-1.aws.neon.tech`
 * - Exact database pathname allowlist: `/neondb`
 * - Rejects any `-pooler` hostname, malformed URLs, or Vercel Production runtime.
 * - NEVER logs username, password, token, secret, or raw connection string.
 * - NEVER reads Production DB, `/tmp`, or local JSON backups.
 * - NEVER uploads photos to Vercel Blob or creates fake `media_objects` rows.
 * - NEVER creates hardcoded `staff_users`, OTP challenges, webhook events, or sessions.
 * - NEVER runs `DELETE` or `TRUNCATE`; preserves all additional existing staging test records.
 * - Pre-write conflict check aborts & rolls back the entire ACID transaction if any existing
 *   row with a seed ID has conflicting critical values (without exposing personal data).
 * - Post-seed verification runs inside the SAME ACID transaction so any failure triggers ROLLBACK.
 *
 * Usage:
 *   Dry-run (default, ZERO DB connections, ZERO SQL):
 *     npm run seed:staging:dry-run
 *     npx tsx scripts/seed-staging-sample-data.ts --target=staging --dry-run
 *
 *   Apply seed (transactional, idempotent, non-destructive):
 *     npm run seed:staging:apply
 *     npx tsx scripts/seed-staging-sample-data.ts --target=staging --apply
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { INITIAL_NOTIFICATIONS, INITIAL_REPORTS } from '../src/data/mockReports.ts';
import type { ReportItem, ReportPhoto, SystemSettings } from '../src/types.ts';
import {
  createServerlessPool,
  MIGRATION_POOL_TIMEOUTS,
  normalizeTimelineStepId,
  REQUIRED_POSTGRES_TABLES,
  resolvePhotoStorageMetadata,
  syncSnapshotToPostgresTx,
  withPgTransaction,
  type PgDatabaseSnapshot,
} from '../server/postgresRepo.ts';
import {
  ALLOWED_STAGING_DATABASE_PATHNAME,
  ALLOWED_STAGING_HOSTNAME,
  ALLOWED_STAGING_PROJECT_LABEL,
  MigrationGuardError,
  redactSensitiveUrls,
  validateStagingTargetDatabase,
  type ValidatedStagingTarget,
} from './migrate-json-to-postgres.ts';

export const EXPECTED_SEED_REPORT_IDS = [
  'CPT-2026-001',
  'CPT-2026-002',
  'CPT-2026-003',
  'CPT-2026-004',
  'CPT-2026-005',
  'CPT-2026-006',
  'CPT-2026-007',
] as const;

export const EXPECTED_SEED_REPORTER_IDS = [
  'PLP-2026-001',
  'PLP-2026-002',
  'PLP-2026-003',
  'PLP-2026-004',
  'PLP-2026-005',
] as const;

export const EXPECTED_ANONYMOUS_REPORT_IDS = ['CPT-2026-002', 'CPT-2026-007'] as const;

export const EXPECTED_SEED_STATIC_ASSET_FILES = 8;
export const EXPECTED_SEED_PHOTO_ROWS = 11;
export const EXPECTED_SEED_TIMELINE_ROWS = 25;
export const EXPECTED_SEED_NOTIFICATION_ROWS = 5;
export const EXPECTED_SEED_YEAR = 2026;
export const EXPECTED_MIN_REPORT_SEQ = 7;
export const EXPECTED_MIN_REPORTER_SEQ = 5;

const GENERIC_REPORTER_NAMES = new Set([
  'warga anonim',
  'warga ciputat',
  'anonim',
  'tanpa nama',
  'anonymous',
  'warga',
]);

const DEFAULT_SEED_SYSTEM_SETTINGS: SystemSettings = {
  serviceAreaName: 'Kecamatan Ciputat, Kota Tangerang Selatan',
  autoQuarantineThreshold: 40,
  defaultSlaDays: 3,
  allowAnonymousContact: true,
  updatedAt: '2026-11-17T09:20:00.000Z',
  updatedBy: 'Sistem CiGap',
};

export class SeedConflictError extends Error {
  conflicts: string[];
  exitCode: number;

  constructor(conflicts: string[]) {
    super(
      `[ABORTED] Terdeteksi ${conflicts.length} konflik nilai pada ID data existing. Seluruh transaksi dibatalkan (ROLLBACK): ${conflicts.join('; ')}`
    );
    this.name = 'SeedConflictError';
    this.conflicts = conflicts;
    this.exitCode = 3;
  }
}

export class SeedVerificationError extends Error {
  exitCode: number;

  constructor(message: string) {
    super(`[VERIFICATION FAILED] ${message}`);
    this.name = 'SeedVerificationError';
    this.exitCode = 4;
  }
}

export interface ParsedSeedArgs {
  apply: boolean;
  dryRun: boolean;
  target: string;
}

export interface StaticPhotoAssetValidation {
  uniqueFiles: string[];
  photoReferences: Array<{
    id: string;
    reportId: string;
    kind: 'bukti_pelapor' | 'hasil_penanganan';
    url: string;
    storageProvider: 'static_asset';
    isPrivate: false;
  }>;
}

export interface StagingSeedCounts {
  reports: number;
  reporters: number;
  anonymousReports: number;
  staticPhotos: number;
  timeline: number;
  notifications: number;
  reportSequence2026: number;
  reporterSequence2026: number;
  otpChallenges: number;
  webhookEvents: number;
  mediaObjects: number;
}

export interface StagingSeedCliDeps {
  createPool: (connectionUrl: string) => Pool;
  log: (line: string) => void;
}

export interface StagingSeedCliResult {
  mode: 'seed-dry-run' | 'seed-apply';
  targetHostname: string;
  databasePathname: string;
  dbConnected: boolean;
  sqlExecuted: boolean;
  plannedCounts: {
    reports: number;
    reporters: number;
    anonymousReports: number;
    uniqueStaticFiles: number;
    photos: number;
    timeline: number;
    notifications: number;
    reportSequence2026: number;
    reporterSequence2026: number;
  };
  verifiedCounts?: StagingSeedCounts;
}

export function sanitizeSeedErrorText(raw: string): string {
  return redactSensitiveUrls(raw)
    .replace(/([?&](?:password|pwd|token|secret|key)=)[^&\s'"]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]');
}

/**
 * Strictly parses CLI arguments for staging seeding.
 * - Explicit `--target=staging` (or `--target staging`) is MANDATORY.
 * - Default without `--apply` is dry-run.
 * - Rejects `--apply` combined with `--dry-run`, duplicate `--target`, or unknown flags.
 */
export function parseSeedArgs(argv: string[]): ParsedSeedArgs {
  const apply = argv.includes('--apply');
  const explicitDryRun = argv.includes('--dry-run');
  if (apply && explicitDryRun) {
    throw new MigrationGuardError(
      '[BLOCKED] Flag --apply dan --dry-run tidak boleh digunakan bersamaan. Pilih salah satu mode.',
      2
    );
  }

  let targetCount = 0;
  let target = '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply' || arg === '--dry-run') {
      continue;
    }
    if (arg === '--target') {
      targetCount += 1;
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new MigrationGuardError(
          '[BLOCKED] Flag --target memerlukan nilai eksplisit (--target=staging).',
          2
        );
      }
      target = next.trim();
      i += 1;
      continue;
    }
    if (arg.startsWith('--target=')) {
      targetCount += 1;
      target = arg.slice('--target='.length).trim();
      continue;
    }
    throw new MigrationGuardError(
      `[BLOCKED] Parameter CLI tidak dikenal: "${arg}". Flag yang diizinkan hanya --target=staging, --dry-run, atau --apply.`,
      2
    );
  }

  if (targetCount === 0) {
    throw new MigrationGuardError(
      '[BLOCKED] Flag --target=staging wajib disertakan secara eksplisit.',
      2
    );
  }
  if (targetCount > 1) {
    throw new MigrationGuardError(
      '[BLOCKED] Flag --target tidak boleh diberikan lebih dari satu kali.',
      2
    );
  }

  const normalizedTarget = target.toLowerCase();
  if (normalizedTarget !== 'staging') {
    throw new MigrationGuardError(
      `[BLOCKED] Target "${target || '(kosong)'}" ditolak. Skrip seed hanya mengizinkan --target=staging (production, main, dan target lain diblokir permanen).`,
      2
    );
  }

  return {
    apply,
    dryRun: explicitDryRun || !apply,
    target: normalizedTarget,
  };
}

/**
 * Validates target database & runtime environment fail-closed BEFORE any DB pool is created.
 * Reuses `validateStagingTargetDatabase()` from `scripts/migrate-json-to-postgres.ts`
 * and additionally blocks Vercel Production / branch `main` environments.
 */
export function validateStagingSeedTarget(options: {
  target: string;
  env?: Record<string, string | undefined>;
}): ValidatedStagingTarget {
  const env = options.env ?? process.env;

  const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  if (vercelEnv === 'production') {
    throw new MigrationGuardError(
      '[BLOCKED] Eksekusi seed ditolak pada VERCEL_ENV=production. Skrip ini khusus Neon Staging.',
      2
    );
  }

  const gitBranch = (env.VERCEL_GIT_COMMIT_REF || env.GIT_BRANCH || '').trim().toLowerCase();
  if (gitBranch === 'main' || gitBranch === 'master') {
    throw new MigrationGuardError(
      `[BLOCKED] Eksekusi seed ditolak pada branch "${gitBranch}". Skrip ini khusus branch staging.`,
      2
    );
  }

  return validateStagingTargetDatabase({
    target: options.target,
    env,
  });
}

function isRealReporterName(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 2) return false;
  return !GENERIC_REPORTER_NAMES.has(trimmed.toLowerCase());
}

function normalizeSampleReport(r: ReportItem): ReportItem {
  const photos: ReportPhoto[] =
    Array.isArray(r.photos) && r.photos.length > 0
      ? r.photos.map((p) => ({ ...p }))
      : r.photoUrl && r.photoUrl.trim() !== ''
      ? [{ id: `ph-${r.id}`, url: r.photoUrl, uploadedAt: r.createdAt }]
      : [];

  const { hasSupported: _transientHasSupported, ...rest } = r;
  return {
    ...rest,
    coordinates: { ...r.coordinates },
    photos,
    photoUrl: photos[0]?.url || r.photoUrl || '',
    updatedAt: r.updatedAt || r.createdAt,
    timeline: Array.isArray(r.timeline) ? r.timeline.map((step) => ({ ...step })) : [],
    verification: r.verification
      ? {
          ...r.verification,
          reasons: [...r.verification.reasons],
          checks: { ...r.verification.checks },
        }
      : undefined,
    feedback: r.feedback ? { ...r.feedback } : undefined,
    priorityHistory: Array.isArray(r.priorityHistory)
      ? r.priorityHistory.map((p) => ({ ...p }))
      : undefined,
  };
}

function resolveReportYear(report: ReportItem): string {
  const ticketMatch = report.id.match(/^CPT-(\d{4})-\d+$/);
  if (ticketMatch) return ticketMatch[1];
  if (report.createdAtIso && /^\d{4}-/.test(report.createdAtIso)) {
    return report.createdAtIso.slice(0, 4);
  }
  return String(EXPECTED_SEED_YEAR);
}

/**
 * Validates all static photo URLs in INITIAL_REPORTS against `public/assets/images/`
 * with strict path traversal protection and confirms all map to `static_asset`.
 */
export function validateStaticSamplePhotoAssets(
  reports: ReportItem[],
  rootDir: string
): StaticPhotoAssetValidation {
  const staticAssetsDir = path.resolve(rootDir, 'public', 'assets', 'images');
  const uniqueFiles = new Set<string>();
  const photoReferences: StaticPhotoAssetValidation['photoReferences'] = [];
  const emptyMediaMap = new Map();

  const assertSafeStaticAssetUrl = (
    url: string,
    reportId: string,
    photoId: string,
    kind: 'bukti_pelapor' | 'hasil_penanganan'
  ) => {
    const trimmed = url.trim();
    if (!trimmed.startsWith('/assets/images/')) {
      throw new MigrationGuardError(
        `[BLOCKED] Referensi foto seed tidak diizinkan pada ${reportId} (${photoId}): wajib berada di bawah /assets/images/.`,
        2
      );
    }
    if (
      trimmed.includes('\0') ||
      trimmed.includes('\\') ||
      trimmed.includes('..') ||
      /%2e/i.test(trimmed) ||
      /%2f/i.test(trimmed) ||
      /%5c/i.test(trimmed)
    ) {
      throw new MigrationGuardError(
        `[BLOCKED] Path traversal terdeteksi pada referensi foto seed ${reportId} (${photoId}).`,
        2
      );
    }

    const relativeName = trimmed.slice('/assets/images/'.length);
    if (!relativeName || relativeName.includes('/') || !/^[a-zA-Z0-9._-]+$/.test(relativeName)) {
      throw new MigrationGuardError(
        `[BLOCKED] Nama berkas foto statis tidak valid pada ${reportId} (${photoId}).`,
        2
      );
    }

    const resolvedFile = path.resolve(staticAssetsDir, relativeName);
    const allowedPrefix = staticAssetsDir.endsWith(path.sep)
      ? staticAssetsDir
      : `${staticAssetsDir}${path.sep}`;
    if (!resolvedFile.startsWith(allowedPrefix)) {
      throw new MigrationGuardError(
        `[BLOCKED] Path berkas foto keluar dari folder public/assets/images/ pada ${reportId} (${photoId}).`,
        2
      );
    }

    if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
      throw new MigrationGuardError(
        `[ERROR] Berkas foto statis tidak ditemukan di public/assets/images/${relativeName} (dirujuk oleh ${reportId}).`,
        1
      );
    }

    const meta = resolvePhotoStorageMetadata(trimmed, emptyMediaMap, 'local_disk');
    if (meta.storageProvider !== 'static_asset' || meta.isPrivate !== false) {
      throw new MigrationGuardError(
        `[ERROR] Metadata foto ${reportId} (${photoId}) tidak berstatus static_asset publik.`,
        1
      );
    }

    uniqueFiles.add(relativeName);
    photoReferences.push({
      id: photoId,
      reportId,
      kind,
      url: trimmed,
      storageProvider: 'static_asset',
      isPrivate: false,
    });
  };

  for (const r of reports) {
    const photos = Array.isArray(r.photos) ? r.photos : [];
    for (let idx = 0; idx < photos.length; idx += 1) {
      const p = photos[idx];
      if (!p?.url) continue;
      assertSafeStaticAssetUrl(p.url, r.id, p.id || `ph-${r.id}-${idx + 1}`, 'bukti_pelapor');
    }
    if (r.photoUrl && r.photoUrl.trim() !== '') {
      // Ensure primary photoUrl is also inside /assets/images/ with zero traversal
      const primaryMatchesList = photos.some((p) => p?.url === r.photoUrl);
      if (!primaryMatchesList) {
        assertSafeStaticAssetUrl(r.photoUrl, r.id, `ph-${r.id}-primary`, 'bukti_pelapor');
      }
    }
    if (r.resolvedPhotoUrl && r.resolvedPhotoUrl.trim() !== '') {
      assertSafeStaticAssetUrl(
        r.resolvedPhotoUrl,
        r.id,
        `ph-resolved-${r.id}`,
        'hasil_penanganan'
      );
    }
  }

  return {
    uniqueFiles: Array.from(uniqueFiles).sort(),
    photoReferences,
  };
}

/**
 * Builds the deterministic PgDatabaseSnapshot from `INITIAL_REPORTS` & `INITIAL_NOTIFICATIONS`
 * following the exact relational reporter policy of `migrateRelationalReporters()` in `server.ts`.
 */
export function buildStagingSampleSnapshot(): PgDatabaseSnapshot {
  const normalizedReports = INITIAL_REPORTS.map((r) => normalizeSampleReport(r));
  const reporters: PgDatabaseSnapshot['reporters'] = [];
  const lastReporterSeqByYear: Record<string, number> = {};
  const lastSequenceByYear: Record<string, number> = {};

  const reports: PgDatabaseSnapshot['reports'] = normalizedReports.map((rep) => {
    const year = resolveReportYear(rep);
    const ticketMatch = rep.id.match(/^CPT-(\d{4})-(\d+)$/);
    if (ticketMatch) {
      const seqNum = Number(ticketMatch[2]);
      if (Number.isFinite(seqNum) && seqNum > (lastSequenceByYear[ticketMatch[1]] || 0)) {
        lastSequenceByYear[ticketMatch[1]] = seqNum;
      }
    }

    const isAnonymous = Boolean(rep.isAnonymous);
    const hasRealName = isRealReporterName(rep.reporterName);
    const identityMode = isAnonymous ? 'fully_anonymous' : 'identified';
    const createdIso = rep.createdAtIso || '2026-11-17T09:20:00.000Z';

    let linkedReporterId: string | null = null;
    if (identityMode !== 'fully_anonymous' && hasRealName) {
      const nextRepSeq = (lastReporterSeqByYear[year] || 0) + 1;
      lastReporterSeqByYear[year] = nextRepSeq;
      linkedReporterId = `PLP-${year}-${String(nextRepSeq).padStart(3, '0')}`;
      reporters.push({
        id_pelapor: linkedReporterId,
        nama_pelapor: rep.reporterName.trim(),
        // Explicitly NO phone / NO hash / NO verification timestamp for sample citizens
        encrypted_phone: undefined,
        normalizedPhoneHash: undefined,
        phone_verified_at: undefined,
        created_at: createdIso,
        updated_at: createdIso,
      });
    }

    return {
      ...rep,
      reporterId: linkedReporterId,
      reporterPhone: undefined,
      isAnonymous,
      identityMode,
      contactVerificationStatus: 'none',
      contactVerifiedAt: undefined,
      whatsappUpdatesConsent: false,
      whatsappUpdatesConsentAt: undefined,
      submissionSource: 'portal_warga_web',
      trackingTokenHash: undefined,
      assignedStaffId: undefined,
    };
  });

  const notifications = INITIAL_NOTIFICATIONS.map((n) => ({ ...n }));

  return {
    reports,
    notifications,
    supports: [],
    reporters,
    staffUsers: [],
    auditLogs: [],
    systemSettings: { ...DEFAULT_SEED_SYSTEM_SETTINGS },
    idempotencyRecords: [],
    otpChallenges: [],
    mediaObjects: [],
    webhookEventKeys: [],
    lastSequenceByYear,
    lastReporterSeqByYear,
    updatedAt: '2026-11-17T09:20:00.000Z',
  };
}

function buildExpectedPhotoEntries(snapshot: PgDatabaseSnapshot) {
  const entries: Array<{
    id: string;
    reportId: string;
    jenisFoto: 'bukti_pelapor' | 'hasil_penanganan';
    url: string;
  }> = [];

  for (const r of snapshot.reports) {
    const photos = Array.isArray(r.photos) ? r.photos : [];
    for (let idx = 0; idx < photos.length; idx += 1) {
      const p = photos[idx];
      if (!p?.url) continue;
      entries.push({
        id: p.id || `ph-${r.id}-${idx + 1}`,
        reportId: r.id,
        jenisFoto: 'bukti_pelapor',
        url: p.url,
      });
    }
    if (r.resolvedPhotoUrl) {
      entries.push({
        id: `ph-resolved-${r.id}`,
        reportId: r.id,
        jenisFoto: 'hasil_penanganan',
        url: r.resolvedPhotoUrl,
      });
    }
  }
  return entries;
}

function buildExpectedTimelineEntries(snapshot: PgDatabaseSnapshot) {
  const entries: Array<{
    id: string;
    reportId: string;
    status: string;
    title: string;
    actor: string;
  }> = [];

  for (const r of snapshot.reports) {
    const timeline = Array.isArray(r.timeline) ? r.timeline : [];
    for (let tIdx = 0; tIdx < timeline.length; tIdx += 1) {
      const step = timeline[tIdx];
      entries.push({
        id: normalizeTimelineStepId(r.id, step.id, tIdx),
        reportId: r.id,
        status: step.status,
        title: step.title,
        actor: step.actor,
      });
    }
  }
  return entries;
}

/**
 * Inspects all 17 required tables exist BEFORE reading/writing inside the transaction.
 */
async function assertAllRequiredTablesExistTx(client: PoolClient): Promise<void> {
  const res = await client.query<{ table_name: string }>(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name`
  );
  const existing = new Set(res.rows.map((r) => r.table_name));
  const missing = REQUIRED_POSTGRES_TABLES.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    throw new SeedVerificationError(
      `Skema belum lengkap (${existing.size}/${REQUIRED_POSTGRES_TABLES.length} tabel). Tabel belum tersedia: ${missing.join(', ')}`
    );
  }
}

/**
 * Pre-write conflict check inside the ACID transaction.
 * Rejects & rolls back if any existing row with a seed ID differs in critical fields
 * from the canonical seed snapshot. NEVER exposes personal data (names, phones, descriptions).
 */
export async function detectExistingSeedConflictsTx(
  client: PoolClient,
  snapshot: PgDatabaseSnapshot
): Promise<void> {
  const conflicts: string[] = [];

  // 1. Check laporan conflicts
  const reportIds = snapshot.reports.map((r) => r.id);
  const existingReportsRes = await client.query<{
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
  }>(
    `SELECT id_tiket, id_pelapor, judul, kategori, status, prioritas, kelurahan,
            lokasi_alamat, latitude, longitude, is_anonim, identity_mode,
            primary_photo_url, resolved_photo_url, kontak_privat
       FROM laporan
      WHERE id_tiket = ANY($1::text[])`,
    [reportIds]
  );

  const reportMap = new Map(snapshot.reports.map((r) => [r.id, r]));
  for (const row of existingReportsRes.rows) {
    const expected = reportMap.get(row.id_tiket);
    if (!expected) continue;
    const diffCols: string[] = [];
    if ((row.id_pelapor ?? null) !== (expected.reporterId ?? null)) diffCols.push('id_pelapor');
    if (row.judul !== expected.title) diffCols.push('judul');
    if (row.kategori !== expected.category) diffCols.push('kategori');
    if (row.status !== expected.status) diffCols.push('status');
    if ((row.prioritas ?? null) !== (expected.urgency ?? null)) diffCols.push('prioritas');
    if (row.kelurahan !== expected.kelurahan) diffCols.push('kelurahan');
    if (row.lokasi_alamat !== expected.locationName) diffCols.push('lokasi_alamat');
    if (Math.abs(Number(row.latitude) - expected.coordinates.lat) > 1e-6) diffCols.push('latitude');
    if (Math.abs(Number(row.longitude) - expected.coordinates.lng) > 1e-6) diffCols.push('longitude');
    if (Boolean(row.is_anonim) !== Boolean(expected.isAnonymous)) diffCols.push('is_anonim');
    if (row.identity_mode !== (expected.identityMode || 'identified')) diffCols.push('identity_mode');
    if ((row.primary_photo_url || '') !== (expected.photoUrl || '')) diffCols.push('primary_photo_url');
    if ((row.resolved_photo_url ?? null) !== (expected.resolvedPhotoUrl ?? null)) {
      diffCols.push('resolved_photo_url');
    }
    if (row.kontak_privat !== null && row.kontak_privat !== '') {
      diffCols.push('kontak_privat');
    }
    if (diffCols.length > 0) {
      conflicts.push(`laporan:${row.id_tiket} (kolom berbeda: ${diffCols.join(', ')})`);
    }
  }

  // 2. Check warga_pelapor conflicts (NEVER expose personal name or phone in conflict details)
  const reporterIds = snapshot.reporters.map((rep) => rep.id_pelapor);
  const existingReportersRes = await client.query<{
    id_pelapor: string;
    nama_pelapor: string;
    encrypted_phone: string | null;
    normalized_phone_hash: string | null;
    phone_verified_at: string | Date | null;
  }>(
    `SELECT id_pelapor, nama_pelapor, encrypted_phone, normalized_phone_hash, phone_verified_at
       FROM warga_pelapor
      WHERE id_pelapor = ANY($1::text[])`,
    [reporterIds]
  );

  const reporterMap = new Map(snapshot.reporters.map((rep) => [rep.id_pelapor, rep]));
  for (const row of existingReportersRes.rows) {
    const expected = reporterMap.get(row.id_pelapor);
    if (!expected) continue;
    const diffCols: string[] = [];
    if (row.nama_pelapor !== expected.nama_pelapor) diffCols.push('nama_pelapor');
    if (row.encrypted_phone !== null && row.encrypted_phone !== '') diffCols.push('encrypted_phone');
    if (row.normalized_phone_hash !== null && row.normalized_phone_hash !== '') {
      diffCols.push('normalized_phone_hash');
    }
    if (row.phone_verified_at !== null) diffCols.push('phone_verified_at');
    if (diffCols.length > 0) {
      conflicts.push(`warga_pelapor:${row.id_pelapor} (kolom berbeda: ${diffCols.join(', ')})`);
    }
  }

  // 3. Check laporan_foto conflicts
  const expectedPhotos = buildExpectedPhotoEntries(snapshot);
  const photoIds = expectedPhotos.map((p) => p.id);
  const existingPhotosRes = await client.query<{
    id: string;
    id_tiket: string;
    jenis_foto: string;
    storage_provider: string;
    url: string;
    is_private: boolean;
  }>(
    `SELECT id, id_tiket, jenis_foto, storage_provider, url, is_private
       FROM laporan_foto
      WHERE id = ANY($1::text[])`,
    [photoIds]
  );

  const photoMap = new Map(expectedPhotos.map((p) => [p.id, p]));
  for (const row of existingPhotosRes.rows) {
    const expected = photoMap.get(row.id);
    if (!expected) continue;
    const diffCols: string[] = [];
    if (row.id_tiket !== expected.reportId) diffCols.push('id_tiket');
    if (row.jenis_foto !== expected.jenisFoto) diffCols.push('jenis_foto');
    if (row.storage_provider !== 'static_asset') diffCols.push('storage_provider');
    if (row.url !== expected.url) diffCols.push('url');
    if (Boolean(row.is_private) !== false) diffCols.push('is_private');
    if (diffCols.length > 0) {
      conflicts.push(`laporan_foto:${row.id} (kolom berbeda: ${diffCols.join(', ')})`);
    }
  }

  // 4. Check laporan_timeline conflicts
  const expectedTimelines = buildExpectedTimelineEntries(snapshot);
  const timelineIds = expectedTimelines.map((t) => t.id);
  const existingTimelinesRes = await client.query<{
    id: string;
    id_tiket: string;
    status: string;
    title: string;
    actor: string;
  }>(
    `SELECT id, id_tiket, status, title, actor
       FROM laporan_timeline
      WHERE id = ANY($1::text[])`,
    [timelineIds]
  );

  const timelineMap = new Map(expectedTimelines.map((t) => [t.id, t]));
  for (const row of existingTimelinesRes.rows) {
    const expected = timelineMap.get(row.id);
    if (!expected) continue;
    const diffCols: string[] = [];
    if (row.id_tiket !== expected.reportId) diffCols.push('id_tiket');
    if (row.status !== expected.status) diffCols.push('status');
    if (row.title !== expected.title) diffCols.push('title');
    if (row.actor !== expected.actor) diffCols.push('actor');
    if (diffCols.length > 0) {
      conflicts.push(`laporan_timeline:${row.id} (kolom berbeda: ${diffCols.join(', ')})`);
    }
  }

  // 5. Check notifications conflicts
  const notifIds = snapshot.notifications.map((n) => n.id);
  const existingNotifsRes = await client.query<{
    id: string;
    id_tiket: string;
    status: string;
    title: string;
    type: string;
  }>(
    `SELECT id, id_tiket, status, title, type
       FROM notifications
      WHERE id = ANY($1::text[])`,
    [notifIds]
  );

  const notifMap = new Map(snapshot.notifications.map((n) => [n.id, n]));
  for (const row of existingNotifsRes.rows) {
    const expected = notifMap.get(row.id);
    if (!expected) continue;
    const diffCols: string[] = [];
    if (row.id_tiket !== expected.reportId) diffCols.push('id_tiket');
    if (row.status !== expected.status) diffCols.push('status');
    if (row.title !== expected.title) diffCols.push('title');
    if (row.type !== (expected.type || 'status_update')) diffCols.push('type');
    if (diffCols.length > 0) {
      conflicts.push(`notifications:${row.id} (kolom berbeda: ${diffCols.join(', ')})`);
    }
  }

  if (conflicts.length > 0) {
    throw new SeedConflictError(conflicts);
  }
}

async function querySideEffectBaselineTx(client: PoolClient): Promise<{
  otpChallenges: number;
  webhookEvents: number;
  mediaObjects: number;
}> {
  const res = await client.query<{
    otp_challenges: number;
    webhook_events: number;
    media_objects: number;
  }>(
    `SELECT
       (SELECT COUNT(*)::int FROM otp_challenges) AS otp_challenges,
       (SELECT COUNT(*)::int FROM webhook_events) AS webhook_events,
       (SELECT COUNT(*)::int FROM media_objects) AS media_objects`
  );
  const row = res.rows[0] || { otp_challenges: 0, webhook_events: 0, media_objects: 0 };
  return {
    otpChallenges: Number(row.otp_challenges || 0),
    webhookEvents: Number(row.webhook_events || 0),
    mediaObjects: Number(row.media_objects || 0),
  };
}

/**
 * Post-seed verification executed INSIDE the same ACID transaction before COMMIT.
 * Any failed check throws `SeedVerificationError` so `withPgTransaction` rolls back cleanly.
 */
export async function verifyPostSeedIntegrityTx(
  client: PoolClient,
  snapshot: PgDatabaseSnapshot,
  preSideEffects: { otpChallenges: number; webhookEvents: number; mediaObjects: number }
): Promise<StagingSeedCounts> {
  const expectedPhotos = buildExpectedPhotoEntries(snapshot);
  const expectedTimelines = buildExpectedTimelineEntries(snapshot);

  // 1. Verify 7/7 reports and their reporter relations (5 linked + 2 anonymous NULL)
  const reportsRes = await client.query<{ id_tiket: string; id_pelapor: string | null }>(
    `SELECT id_tiket, id_pelapor
       FROM laporan
      WHERE id_tiket = ANY($1::text[])
      ORDER BY id_tiket ASC`,
    [[...EXPECTED_SEED_REPORT_IDS]]
  );
  if (reportsRes.rows.length !== EXPECTED_SEED_REPORT_IDS.length) {
    throw new SeedVerificationError(
      `Laporan seed tidak lengkap: ditemukan ${reportsRes.rows.length}/${EXPECTED_SEED_REPORT_IDS.length}.`
    );
  }

  const expectedReporterByReport = new Map(
    snapshot.reports.map((r) => [r.id, r.reporterId ?? null])
  );
  let anonymousCount = 0;
  for (const row of reportsRes.rows) {
    const expectedRep = expectedReporterByReport.get(row.id_tiket) ?? null;
    if ((row.id_pelapor ?? null) !== expectedRep) {
      throw new SeedVerificationError(
        `Relasi laporan-pelapor tidak konsisten pada ${row.id_tiket}.`
      );
    }
    if (EXPECTED_ANONYMOUS_REPORT_IDS.includes(row.id_tiket as (typeof EXPECTED_ANONYMOUS_REPORT_IDS)[number])) {
      if (row.id_pelapor !== null) {
        throw new SeedVerificationError(
          `Laporan anonim ${row.id_tiket} harus memiliki id_pelapor NULL.`
        );
      }
      anonymousCount += 1;
    }
  }
  if (anonymousCount !== EXPECTED_ANONYMOUS_REPORT_IDS.length) {
    throw new SeedVerificationError(
      `Jumlah laporan anonim NULL tidak sesuai: ${anonymousCount}/${EXPECTED_ANONYMOUS_REPORT_IDS.length}.`
    );
  }

  // 2. Verify 5/5 reporters
  const reportersRes = await client.query<{ id_pelapor: string }>(
    `SELECT id_pelapor
       FROM warga_pelapor
      WHERE id_pelapor = ANY($1::text[])
      ORDER BY id_pelapor ASC`,
    [[...EXPECTED_SEED_REPORTER_IDS]]
  );
  if (reportersRes.rows.length !== EXPECTED_SEED_REPORTER_IDS.length) {
    throw new SeedVerificationError(
      `Pelapor seed tidak lengkap: ditemukan ${reportersRes.rows.length}/${EXPECTED_SEED_REPORTER_IDS.length}.`
    );
  }

  // 3. Verify >= 11 static_asset photos for seed reports
  const photosRes = await client.query<{ id: string; storage_provider: string; is_private: boolean }>(
    `SELECT id, storage_provider, is_private
       FROM laporan_foto
      WHERE id_tiket = ANY($1::text[]) AND storage_provider = 'static_asset'`,
    [[...EXPECTED_SEED_REPORT_IDS]]
  );
  const foundPhotoIds = new Set(photosRes.rows.map((p) => p.id));
  for (const ep of expectedPhotos) {
    if (!foundPhotoIds.has(ep.id)) {
      throw new SeedVerificationError(`Referensi foto static_asset hilang: ${ep.id}.`);
    }
  }
  if (photosRes.rows.length < EXPECTED_SEED_PHOTO_ROWS) {
    throw new SeedVerificationError(
      `Jumlah foto static_asset kurang dari batas minimum: ${photosRes.rows.length}/${EXPECTED_SEED_PHOTO_ROWS}.`
    );
  }

  // 4. Verify >= 25 timeline rows & zero duplicate / double-prefixed timeline IDs
  const timelineRes = await client.query<{ id: string; id_tiket: string }>(
    `SELECT id, id_tiket
       FROM laporan_timeline
      WHERE id_tiket = ANY($1::text[])`,
    [[...EXPECTED_SEED_REPORT_IDS]]
  );
  const uniqueTimelineIds = new Set<string>();
  for (const row of timelineRes.rows) {
    if (uniqueTimelineIds.has(row.id)) {
      throw new SeedVerificationError(`Duplikasi timeline ID terdeteksi: ${row.id}.`);
    }
    const doublePrefix = `${row.id_tiket}:${row.id_tiket}:`;
    if (row.id.startsWith(doublePrefix)) {
      throw new SeedVerificationError(`Timeline ID memiliki prefiks ganda: ${row.id}.`);
    }
    uniqueTimelineIds.add(row.id);
  }
  for (const et of expectedTimelines) {
    if (!uniqueTimelineIds.has(et.id)) {
      throw new SeedVerificationError(`Timeline seed hilang: ${et.id}.`);
    }
  }
  if (timelineRes.rows.length < EXPECTED_SEED_TIMELINE_ROWS) {
    throw new SeedVerificationError(
      `Jumlah timeline kurang dari batas minimum: ${timelineRes.rows.length}/${EXPECTED_SEED_TIMELINE_ROWS}.`
    );
  }

  // 5. Verify >= 5 notifications with valid laporan FK relation
  const notifsRes = await client.query<{ id: string; id_tiket: string }>(
    `SELECT n.id, n.id_tiket
       FROM notifications n
       INNER JOIN laporan l ON l.id_tiket = n.id_tiket
      WHERE n.id = ANY($1::text[])`,
    [snapshot.notifications.map((n) => n.id)]
  );
  if (notifsRes.rows.length < EXPECTED_SEED_NOTIFICATION_ROWS) {
    throw new SeedVerificationError(
      `Notifikasi valid tidak lengkap: ditemukan ${notifsRes.rows.length}/${EXPECTED_SEED_NOTIFICATION_ROWS}.`
    );
  }

  // 6. Verify ticket_sequences floor (>= 7 for report/2026, >= 5 for reporter/2026)
  const seqRes = await client.query<{ entity_type: string; year: number; last_seq: number }>(
    `SELECT entity_type, year, last_seq
       FROM ticket_sequences
      WHERE year = $1 AND entity_type IN ('report', 'reporter')`,
    [EXPECTED_SEED_YEAR]
  );
  const reportSeqRow = seqRes.rows.find((s) => s.entity_type === 'report');
  const reporterSeqRow = seqRes.rows.find((s) => s.entity_type === 'reporter');
  const reportSequence2026 = Number(reportSeqRow?.last_seq || 0);
  const reporterSequence2026 = Number(reporterSeqRow?.last_seq || 0);

  if (reportSequence2026 < EXPECTED_MIN_REPORT_SEQ) {
    throw new SeedVerificationError(
      `ticket_sequences report/${EXPECTED_SEED_YEAR} = ${reportSequence2026} (minimal ${EXPECTED_MIN_REPORT_SEQ}).`
    );
  }
  if (reporterSequence2026 < EXPECTED_MIN_REPORTER_SEQ) {
    throw new SeedVerificationError(
      `ticket_sequences reporter/${EXPECTED_SEED_YEAR} = ${reporterSequence2026} (minimal ${EXPECTED_MIN_REPORTER_SEQ}).`
    );
  }

  // 7. Verify zero side-effects on otp_challenges, webhook_events, and media_objects
  const postSideEffects = await querySideEffectBaselineTx(client);
  if (postSideEffects.otpChallenges !== preSideEffects.otpChallenges) {
    throw new SeedVerificationError(
      `Proses seed tidak boleh mengubah jumlah otp_challenges (${preSideEffects.otpChallenges} -> ${postSideEffects.otpChallenges}).`
    );
  }
  if (postSideEffects.webhookEvents !== preSideEffects.webhookEvents) {
    throw new SeedVerificationError(
      `Proses seed tidak boleh mengubah jumlah webhook_events (${preSideEffects.webhookEvents} -> ${postSideEffects.webhookEvents}).`
    );
  }
  if (postSideEffects.mediaObjects !== preSideEffects.mediaObjects) {
    throw new SeedVerificationError(
      `Proses seed tidak boleh membuat baris media_objects palsu untuk foto statis (${preSideEffects.mediaObjects} -> ${postSideEffects.mediaObjects}).`
    );
  }

  // 8. Query overall table totals for transparent summary
  const totalsRes = await client.query<{
    reports: number;
    reporters: number;
    static_photos: number;
    timeline: number;
    notifications: number;
  }>(
    `SELECT
       (SELECT COUNT(*)::int FROM laporan) AS reports,
       (SELECT COUNT(*)::int FROM warga_pelapor) AS reporters,
       (SELECT COUNT(*)::int FROM laporan_foto WHERE storage_provider = 'static_asset') AS static_photos,
       (SELECT COUNT(*)::int FROM laporan_timeline) AS timeline,
       (SELECT COUNT(*)::int FROM notifications) AS notifications`
  );
  const totals = totalsRes.rows[0] || {
    reports: reportsRes.rows.length,
    reporters: reportersRes.rows.length,
    static_photos: photosRes.rows.length,
    timeline: timelineRes.rows.length,
    notifications: notifsRes.rows.length,
  };

  return {
    reports: Number(totals.reports),
    reporters: Number(totals.reporters),
    anonymousReports: anonymousCount,
    staticPhotos: Number(totals.static_photos),
    timeline: Number(totals.timeline),
    notifications: Number(totals.notifications),
    reportSequence2026,
    reporterSequence2026,
    otpChallenges: postSideEffects.otpChallenges,
    webhookEvents: postSideEffects.webhookEvents,
    mediaObjects: postSideEffects.mediaObjects,
  };
}

function createDefaultSeedDeps(): StagingSeedCliDeps {
  return {
    createPool: (connectionUrl: string) =>
      createServerlessPool(connectionUrl, 2, MIGRATION_POOL_TIMEOUTS),
    log: (line: string) => console.log(line),
  };
}

export async function runStagingSeedCli(options: {
  argv?: string[];
  env?: Record<string, string | undefined>;
  rootDir?: string;
  deps?: Partial<StagingSeedCliDeps>;
} = {}): Promise<StagingSeedCliResult> {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const rootDir = options.rootDir ?? process.cwd();
  const deps: StagingSeedCliDeps = {
    ...createDefaultSeedDeps(),
    ...(options.deps || {}),
  };

  // GATE 1: Strict CLI argument validation (--target=staging mandatory)
  const args = parseSeedArgs(argv);

  // GATE 2: Strict fail-closed target database validation BEFORE any pool/connection
  const validatedTarget = validateStagingSeedTarget({
    target: args.target,
    env,
  });

  // GATE 3: Build canonical sample snapshot & validate all 8 unique static image files
  const snapshot = buildStagingSampleSnapshot();
  const photoValidation = validateStaticSamplePhotoAssets(snapshot.reports, rootDir);

  if (photoValidation.uniqueFiles.length !== EXPECTED_SEED_STATIC_ASSET_FILES) {
    throw new MigrationGuardError(
      `[ERROR] Jumlah file gambar statis unik tidak sesuai: ditemukan ${photoValidation.uniqueFiles.length}, diharapkan ${EXPECTED_SEED_STATIC_ASSET_FILES}.`,
      1
    );
  }
  if (photoValidation.photoReferences.length !== EXPECTED_SEED_PHOTO_ROWS) {
    throw new MigrationGuardError(
      `[ERROR] Jumlah referensi foto statis tidak sesuai: ditemukan ${photoValidation.photoReferences.length}, diharapkan ${EXPECTED_SEED_PHOTO_ROWS}.`,
      1
    );
  }

  const timelineEntries = buildExpectedTimelineEntries(snapshot);
  const anonymousReportsCount = snapshot.reports.filter((r) => r.reporterId === null).length;

  const plannedCounts = {
    reports: snapshot.reports.length,
    reporters: snapshot.reporters.length,
    anonymousReports: anonymousReportsCount,
    uniqueStaticFiles: photoValidation.uniqueFiles.length,
    photos: photoValidation.photoReferences.length,
    timeline: timelineEntries.length,
    notifications: snapshot.notifications.length,
    reportSequence2026: snapshot.lastSequenceByYear[String(EXPECTED_SEED_YEAR)] || 0,
    reporterSequence2026: snapshot.lastReporterSeqByYear[String(EXPECTED_SEED_YEAR)] || 0,
  };

  const modeLabel = args.dryRun
    ? 'DRY-RUN (READ-ONLY, ZERO DB CONNECTION, ZERO SQL)'
    : 'APPLY (ACID TRANSACTION, IDEMPOTENT & NON-DESTRUCTIVE)';

  deps.log('==============================================================');
  deps.log(`CIGAP NEON STAGING SEED CLI | Mode: ${modeLabel}`);
  deps.log('==============================================================');
  deps.log(`Target Project       : ${ALLOWED_STAGING_PROJECT_LABEL}`);
  deps.log(`Target Direct Host   : ${validatedTarget.hostname}`);
  deps.log(`Target Database      : ${validatedTarget.databasePathname}`);
  deps.log(`Connection Pooling   : OFF (DATABASE_URL_UNPOOLED direct)`);
  deps.log(`Sumber Data          : src/data/mockReports.ts (INITIAL_REPORTS & INITIAL_NOTIFICATIONS)`);
  deps.log(`Laporan Contoh       : ${plannedCounts.reports} (CPT-2026-001 s.d. CPT-2026-007)`);
  deps.log(`Pelapor Teridentifikasi: ${plannedCounts.reporters} (PLP-2026-001 s.d. PLP-2026-005)`);
  deps.log(`Laporan Anonim (NULL): ${plannedCounts.anonymousReports} (CPT-2026-002 & CPT-2026-007)`);
  deps.log(`Foto Statis          : ${plannedCounts.photos} referensi (${plannedCounts.uniqueStaticFiles} berkas unik di public/assets/images/)`);
  deps.log(`Riwayat Timeline     : ${plannedCounts.timeline} langkah`);
  deps.log(`Notifikasi           : ${plannedCounts.notifications} entri`);
  deps.log(`Ticket Sequences     : report/2026 >= ${plannedCounts.reportSequence2026}, reporter/2026 >= ${plannedCounts.reporterSequence2026}`);
  deps.log(`Staff / OTP / Blob   : TIDAK dibuat / TIDAK disentuh`);

  if (args.dryRun) {
    deps.log(
      '[DRY-RUN OK] Target Neon staging, data contoh, relasi pelapor, dan 8 berkas gambar statis terverifikasi. Tidak ada koneksi PostgreSQL dan tidak ada SQL yang dijalankan.'
    );
    return {
      mode: 'seed-dry-run',
      targetHostname: validatedTarget.hostname,
      databasePathname: validatedTarget.databasePathname,
      dbConnected: false,
      sqlExecuted: false,
      plannedCounts,
    };
  }

  // APPLY MODE: Single ACID transaction covering 17-table check, conflict detection,
  // idempotent non-destructive write, and post-seed verification.
  const pool = deps.createPool(validatedTarget.connectionUrl);
  try {
    const verifiedCounts = await withPgTransaction(async (client) => {
      deps.log('[STEP 1] Memeriksa keberadaan 17 tabel skema CiGap ...');
      await assertAllRequiredTablesExistTx(client);

      deps.log('[STEP 2] Memeriksa potensi konflik nilai pada ID existing ...');
      const preSideEffects = await querySideEffectBaselineTx(client);
      await detectExistingSeedConflictsTx(client, snapshot);

      deps.log('[STEP 3] Menyisipkan data contoh secara idempoten (ON CONFLICT DO NOTHING, tanpa DELETE/TRUNCATE) ...');
      await syncSnapshotToPostgresTx(client, snapshot, { idempotentMigrationMode: true });

      deps.log('[STEP 4] Memverifikasi konsistensi relasi, sequence, dan isolasi pasca-seed ...');
      return verifyPostSeedIntegrityTx(client, snapshot, preSideEffects);
    }, pool);

    deps.log(
      `[SUCCESS] Seed Neon Staging selesai & terverifikasi: laporan=${verifiedCounts.reports}, pelapor=${verifiedCounts.reporters}, anonim_null=${verifiedCounts.anonymousReports}, foto_static=${verifiedCounts.staticPhotos}, timeline=${verifiedCounts.timeline}, notifikasi=${verifiedCounts.notifications}, seq_report_2026=${verifiedCounts.reportSequence2026}, seq_reporter_2026=${verifiedCounts.reporterSequence2026}.`
    );

    return {
      mode: 'seed-apply',
      targetHostname: validatedTarget.hostname,
      databasePathname: validatedTarget.databasePathname,
      dbConnected: true,
      sqlExecuted: true,
      plannedCounts,
      verifiedCounts,
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

export {
  ALLOWED_STAGING_DATABASE_PATHNAME,
  ALLOWED_STAGING_HOSTNAME,
  ALLOWED_STAGING_PROJECT_LABEL,
  MigrationGuardError,
  redactSensitiveUrls,
};

const isDirectEntry =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  runStagingSeedCli().catch((err) => {
    const rawMsg = err instanceof Error ? err.message : String(err);
    console.error('[STAGING SEED ERROR]', sanitizeSeedErrorText(rawMsg));
    const exitCode =
      err instanceof MigrationGuardError ||
      err instanceof SeedConflictError ||
      err instanceof SeedVerificationError
        ? err.exitCode
        : 1;
    process.exit(exitCode);
  });
}
