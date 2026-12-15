import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { INITIAL_NOTIFICATIONS, INITIAL_REPORTS, STATUS_LABELS, CATEGORY_LABELS } from './src/data/mockReports.ts';
import { verifyReportAuthenticity } from './src/utils/fakeReportVerifier.ts';
import {
  isWithinBufferedMapBounds,
  SERVICE_AREA_OUTSIDE_MESSAGE,
  validateCiputatCoordinate,
} from './src/utils/ciputatGeo.ts';
import {
  hasStaffPermission,
  maskPhoneNumber,
  STAFF_ROLE_LIST,
  type StaffPermission,
} from './src/utils/rbac.ts';
import {
  decryptContactPhone,
  encryptContactPhone,
  hashNormalizedPhone,
  maskE164Phone,
  normalizePhoneToE164,
  timingSafeHexEquals,
} from './server/contactPhone.ts';
import {
  encryptContactEmail,
  hashNormalizedEmail,
  normalizeEmailAddress,
  timingSafeEmailOtpHashEquals,
  verifySignedEmailVerificationGrant,
} from './server/emailOtp.ts';
import { getEmailOtpChallenge, updateEmailOtpChallenge } from './server/emailOtpRepo.ts';
import { registerEmailOtpRoutes } from './server/emailOtpRoutes.ts';
import {
  allocateUniqueReporterIdTx,
  allocateUniqueTicketIdTx,
  checkAndConsumePgRateLimit,
  deleteStaffSessionInPg,
  getActivePgTxClient,
  getLegacyUploadAccessContextFromPg,
  getMediaAccessContextFromPg,
  getStaffSessionFromPg,
  isPostgresDriverEnabled,
  loadSnapshotFromPostgres,
  syncSnapshotToPostgresTx,
  upsertMediaObjectInPg,
  upsertStaffSessionInPg,
  withPgLockedMutationTransaction,
  withPgTransaction,
  type PgDatabaseSnapshot,
  type PgMediaObjectRecord,
  type StoredOtpChallenge,
} from './server/postgresRepo.ts';
import {
  decodeAndValidateDataUrl,
  deletePrivateMediaObject,
  extractMediaIdFromUrl,
  getMediaStorageStatus,
  MAX_IMAGE_MB,
  MediaStorageUnavailableError,
  MediaValidationError,
  processPendingMediaCleanups,
  readPrivateMediaObject,
  storePrivateMediaBuffer,
  toReportPhotoValidationSummary,
  type PendingMediaCleanupRecord,
  type SafePhotoValidationMeta,
} from './server/mediaStorage.ts';
import { analyzeReportDuplicates } from './server/duplicateDetector.ts';
import { runProductionPreflightCheck } from './server/preflightChecker.ts';
import { isHardenedCloudRuntime } from './server/runtimeEnv.ts';
import {
  buildSafePublicRejectionSummary,
  classifyMediaVisibility,
  isMediaIdReferencedOnReport,
  isReportQuarantinedOrRejected,
  sanitizePublicPhotoUrl,
  serializePublicReport,
  serializeStaffReport,
  serializeTrackingReport,
} from './server/reportSerializers.ts';
import {
  buildManualCandidateEntry,
  validateConfirmSupportingGraph,
  validateMarkRelatedGraph,
} from './server/reportRelations.ts';
import type {
  AuditLogEntry,
  CitizenReporterDetail,
  CitizenReporterSummary,
  ContactVerificationStatus,
  DuplicateAnalysisResult,
  DuplicateRiskLevel,
  IdentityMode,
  KelurahanCiputat,
  PhotoValidationStatus,
  PriorityHistoryEntry,
  PublicReportItem,
  ReportCategory,
  ReportItem,
  ReportNotification,
  ReportPhoto,
  ReportPhotoValidationSummary,
  ReportRelationInfo,
  ReportStatus,
  ReportTimelineStep,
  StaffDashboardSummary,
  StaffReportItem,
  StaffRole,
  StaffUser,
  StorageStatusInfo,
  SystemSettings,
  TrackingReportItem,
  UrgencyLevel,
  UserFeedback,
} from './src/types.ts';

interface ReportSupportRecord {
  reportId: string;
  supporterHash: string;
  createdAt: string;
}

interface StoredReportItem extends ReportItem {
  trackingTokenHash?: string;
  /** AES-256-GCM encrypted at rest; never exposed by public/staff report serializers. */
  reporterEmail?: string;
  reporterEmailVerifiedAt?: string;
}

interface StoredCitizenReporter {
  id_pelapor: string;
  nama_pelapor: string;
  no_telepon?: string;
  encrypted_phone?: string;
  normalizedPhoneHash?: string;
  phone_verified_at?: string;
  created_at: string;
  updated_at: string;
}

interface StoredStaffUser {
  id: string;
  username: string;
  fullName: string;
  role: StaffRole;
  department?: string;
  passwordHash: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

interface IdempotencyRecord {
  key: string;
  reportId: string;
  createdAtMs: number;
}

interface CigapDatabase {
  reports: StoredReportItem[];
  notifications: ReportNotification[];
  supports?: ReportSupportRecord[];
  reporters?: StoredCitizenReporter[];
  staffUsers?: StoredStaffUser[];
  auditLogs?: AuditLogEntry[];
  systemSettings?: SystemSettings;
  idempotencyRecords?: IdempotencyRecord[];
  otpChallenges?: StoredOtpChallenge[];
  mediaObjects?: PgMediaObjectRecord[];
  pendingMediaCleanups?: PendingMediaCleanupRecord[];
  webhookEventKeys?: string[];
  lastSequenceByYear?: Record<string, number>;
  lastReporterSeqByYear?: Record<string, number>;
  updatedAt: string;
}

interface StoredAdminSession {
  sessionIdHash: string;
  csrfTokenHash: string;
  staffId: string;
  username: string;
  fullName: string;
  role: StaffRole;
  department?: string;
  isPinSession?: boolean;
  createdAtMs: number;
  expiresAtMs: number;
}

interface LoginAttemptRecord {
  failures: number;
  windowStartMs: number;
  lockedUntilMs: number;
}

interface UpvoteRateRecord {
  count: number;
  windowStartMs: number;
}

const IS_VERCEL = Boolean(process.env.VERCEL);
const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();

function getDataDir(): string {
  const configured = process.env.CIGAP_DATA_DIR?.trim();
  if (configured) return configured;
  return IS_VERCEL ? path.join('/tmp', 'cigap-data') : path.join(ROOT_DIR, 'data');
}

function getUploadsDir(): string {
  return path.join(getDataDir(), 'uploads');
}

function getDbFile(): string {
  return path.join(getDataDir(), 'cigap-db.json');
}

function getSessionsFile(): string {
  return path.join(getDataDir(), 'cigap-sessions.json');
}

function getStorageStatusInfo(): StorageStatusInfo {
  const customDir = Boolean(process.env.CIGAP_DATA_DIR?.trim());
  const pgEnabled = isPostgresDriverEnabled();
  const mediaStatus = getMediaStorageStatus();

  const databaseEngine: StorageStatusInfo['databaseEngine'] = pgEnabled
    ? 'postgres'
    : IS_VERCEL
    ? 'vercel_ephemeral_tmp'
    : 'local_json';

  const photoStorage: StorageStatusInfo['photoStorage'] =
    mediaStatus.driver === 'vercel_blob'
      ? 'vercel_blob_private'
      : mediaStatus.driver === 's3'
      ? 's3_private'
      : IS_VERCEL
      ? 'vercel_ephemeral_tmp'
      : 'local_disk';

  const isPersistentOnVercel = pgEnabled && mediaStatus.isPersistentOnVercel;

  if (pgEnabled) {
    return {
      databaseEngine,
      photoStorage,
      isPersistentOnVercel,
      dataDirLabel: mediaStatus.isPersistentOnVercel
        ? `PostgreSQL (Pooled) + ${mediaStatus.driver === 'vercel_blob' ? 'Vercel Blob Private' : 'S3 Private'}`
        : 'PostgreSQL (Pooled) — Media Storage belum permanen',
      note: isPersistentOnVercel
        ? 'Basis data PostgreSQL persisten dan penyimpanan foto privat telah aktif lintas instance serverless Vercel.'
        : 'PostgreSQL aktif, namun penyimpanan foto masih belum menggunakan Private Blob/S3 permanen. Lengkapi konfigurasi media sebelum Production cutover.',
    };
  }

  if (IS_VERCEL) {
    return {
      databaseEngine,
      photoStorage,
      isPersistentOnVercel: false,
      dataDirLabel: '/tmp/cigap-data (Sementara)',
      note:
        'Lingkungan Vercel serverless masih menggunakan penyimpanan sementara (/tmp). Konfigurasikan DATABASE_URL + CIGAP_STORAGE_DRIVER=postgres dan Vercel Blob Private / S3 (lihat Pemeriksaan Kesiapan Production di bawah).',
    };
  }
  return {
    databaseEngine,
    photoStorage,
    isPersistentOnVercel: false,
    dataDirLabel: customDir ? 'Direktori Terisolasi (CIGAP_DATA_DIR)' : 'data/cigap-db.json (Disk Lokal)',
    note:
      'Data saat ini tersimpan pada file JSON lokal dan direktori /uploads pada server ini. Untuk deployment produksi Vercel yang permanen, gunakan PostgreSQL dan Private Object Storage (lihat docs/MIGRATION_POSTGRES_VERCEL.md).',
  };
}

const ADMIN_SESSION_COOKIE = 'cigap_admin_session';
const SUPPORTER_COOKIE = 'cigap_supporter_id';
const SUPPORTER_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60; // 1 tahun
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 jam
const LOGIN_MAX_FAILURES = 5;
const LOGIN_WINDOW_MS = 5 * 60 * 1000; // 5 menit
const LOGIN_LOCKOUT_MS = 5 * 60 * 1000; // 5 menit
const UPVOTE_RATE_LIMIT_MAX = 30;
const UPVOTE_RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 menit
const TRACKING_RATE_LIMIT_MAX = 30;
const TRACKING_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000; // 5 menit
const UPLOAD_RATE_LIMIT_MAX = 15;
const UPLOAD_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 menit
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000; // 10 menit
const MEDIA_PREVIEW_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 menit (maksimal untuk pratinjau pra-submit)
const MAX_AUDIT_LOGS = 2000;

function isUsingEphemeralVercelTmpStorage(): boolean {
  return Boolean(process.env.VERCEL) && !isPostgresDriverEnabled() && !process.env.CIGAP_DATA_DIR?.trim();
}

function applyNoStoreMediaHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Cookie');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.removeHeader('ETag');
}

function sendNoStoreMediaJson(res: Response, statusCode: number, payload: Record<string, unknown>): void {
  const body = JSON.stringify(payload);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
  applyNoStoreMediaHeaders(res);
  res.status(statusCode).end(body);
}

function isPreviewTokenWithinTtl(createdAt: string | undefined, nowMs: number = Date.now()): boolean {
  if (!createdAt || typeof createdAt !== 'string') return false;
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return false;
  const ageMs = nowMs - createdMs;
  return ageMs >= -60_000 && ageMs <= MEDIA_PREVIEW_TOKEN_TTL_MS;
}

function isLegacyUrlReferencedOnReport(report: StoredReportItem, legacyUrl: string): boolean {
  const stripQuery = (u: string | undefined | null): string =>
    typeof u === 'string' ? u.trim().split('?')[0].split('#')[0] : '';
  if (stripQuery(report.photoUrl) === legacyUrl) return true;
  if (stripQuery(report.resolvedPhotoUrl) === legacyUrl) return true;
  if (Array.isArray(report.photos) && report.photos.some((p) => stripQuery(p?.url) === legacyUrl)) {
    return true;
  }
  if (Array.isArray(report.timeline) && report.timeline.some((t) => stripQuery(t?.photoUrl) === legacyUrl)) {
    return true;
  }
  return false;
}

const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  serviceAreaName: 'Kecamatan Ciputat, Kota Tangerang Selatan',
  autoQuarantineThreshold: 40,
  defaultSlaDays: 3,
  allowAnonymousContact: true,
  updatedAt: new Date().toISOString(),
  updatedBy: 'Sistem CiGap',
};

const BULAN_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatWibNow(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    const day = get('day');
    const monthIdx = Math.max(0, Number(get('month')) - 1);
    const year = get('year');
    const hour = get('hour');
    const minute = get('minute');
    return `${day} ${BULAN_SHORT_ID[monthIdx]} ${year}, ${hour}:${minute} WIB`;
  } catch {
    return `${date.getDate()} ${BULAN_SHORT_ID[date.getMonth()]} ${date.getFullYear()} WIB`;
  }
}

function ensureDirectories(): void {
  const dataDir = getDataDir();
  const uploadsDir = getUploadsDir();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
}

function normalizeReport(r: ReportItem): ReportItem {
  const photos: ReportPhoto[] =
    Array.isArray(r.photos) && r.photos.length > 0
      ? r.photos
      : r.photoUrl && r.photoUrl.trim() !== ''
      ? [{ id: `ph-${r.id}`, url: r.photoUrl, uploadedAt: r.createdAt }]
      : [];

  const { hasSupported: _transientHasSupported, ...rest } = r;
  return {
    ...rest,
    photos,
    photoUrl: photos[0]?.url || r.photoUrl || '',
    updatedAt: r.updatedAt || r.createdAt,
  };
}

function getWibYear(date: Date = new Date()): string {
  try {
    const yearStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
    }).format(date);
    const parsed = Number(yearStr);
    if (Number.isInteger(parsed) && parsed >= 2020) {
      return String(parsed);
    }
  } catch {
    // fallback below
  }
  return String(date.getFullYear());
}

function computeMaxSequenceByYear(
  reports: ReportItem[],
  existingMap?: Record<string, number>
): Record<string, number> {
  const result: Record<string, number> = { ...(existingMap || {}) };
  for (const r of reports) {
    if (!r?.id) continue;
    const match = r.id.match(/^CPT-(\d{4})-(\d+)$/);
    if (match) {
      const yr = match[1];
      const seq = Number(match[2]);
      if (Number.isFinite(seq) && seq > (result[yr] || 0)) {
        result[yr] = seq;
      }
    }
  }
  return result;
}

function generateUniqueReportId(database: CigapDatabase, now: Date = new Date()): string {
  const year = getWibYear(now);
  const seqMap = computeMaxSequenceByYear(database.reports, database.lastSequenceByYear);
  let nextSeq = (seqMap[year] || 0) + 1;
  const existingIds = new Set(database.reports.map((r) => r.id));

  let candidate = `CPT-${year}-${String(nextSeq).padStart(3, '0')}`;
  while (existingIds.has(candidate)) {
    nextSeq += 1;
    candidate = `CPT-${year}-${String(nextSeq).padStart(3, '0')}`;
  }

  database.lastSequenceByYear = {
    ...seqMap,
    [year]: nextSeq,
  };

  return candidate;
}

async function generateUniqueReportIdUnified(
  database: CigapDatabase,
  now: Date = new Date()
): Promise<string> {
  if (!isPostgresDriverEnabled()) {
    return generateUniqueReportId(database, now);
  }
  const year = getWibYear(now);
  const yearNum = Number(year);
  const seqMap = computeMaxSequenceByYear(database.reports, database.lastSequenceByYear);
  const existingIds = new Set(database.reports.map((r) => r.id));
  const activeClient = getActivePgTxClient();
  const allocated = activeClient
    ? await allocateUniqueTicketIdTx(activeClient, yearNum, existingIds, seqMap[year] || 0)
    : await withPgTransaction((client) =>
        allocateUniqueTicketIdTx(client, yearNum, existingIds, seqMap[year] || 0)
      );

  database.lastSequenceByYear = {
    ...seqMap,
    [year]: Math.max(seqMap[year] || 0, allocated.seq),
  };
  return allocated.id;
}

// Single-process write queue serialized with cross-instance PostgreSQL advisory lock
// (pg_advisory_xact_lock inside a single ACID transaction) when CIGAP_STORAGE_DRIVER=postgres.
let dbWriteQueue: Promise<void> = Promise.resolve();

function withDatabaseWriteLock<T>(task: () => Promise<T> | T): Promise<T> {
  const run = dbWriteQueue.then(() =>
    isPostgresDriverEnabled()
      ? withPgLockedMutationTransaction(async () => task())
      : task()
  );
  dbWriteQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function hashSecretToken(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function hashStaffPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyStaffPassword(password: string, storedHash: string): boolean {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

function generateSecretTrackingToken(): string {
  // 9 random bytes = 72 bits of entropy formatted as CGP-XXXXXX-XXXXXX-XXXXXX
  const hex = crypto.randomBytes(9).toString('hex').toUpperCase();
  return `CGP-${hex.slice(0, 6)}-${hex.slice(6, 12)}-${hex.slice(12, 18)}`;
}

function normalizePhoneDigits(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.replace(/[^\d+]/g, '').trim();
  if (!cleaned) return null;
  if (cleaned.startsWith('+62')) cleaned = `0${cleaned.slice(3)}`;
  else if (cleaned.startsWith('62') && cleaned.length >= 10) cleaned = `0${cleaned.slice(2)}`;
  if (cleaned.length < 8) return null;
  return cleaned;
}

function isRealReporterName(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 2) return false;
  const lower = trimmed.toLowerCase();
  const genericNames = [
    'warga anonim',
    'warga ciputat',
    'anonim',
    'tanpa nama',
    'anonymous',
    'warga',
  ];
  return !genericNames.includes(lower);
}

function computeMaxReporterSeqByYear(
  reporters: StoredCitizenReporter[],
  existingMap?: Record<string, number>
): Record<string, number> {
  const result: Record<string, number> = { ...(existingMap || {}) };
  for (const rep of reporters) {
    const match = rep?.id_pelapor?.match(/^PLP-(\d{4})-(\d+)$/);
    if (match) {
      const yr = match[1];
      const seq = Number(match[2]);
      if (Number.isFinite(seq) && seq > (result[yr] || 0)) {
        result[yr] = seq;
      }
    }
  }
  return result;
}

function generateUniqueReporterId(database: CigapDatabase, now: Date = new Date()): string {
  const year = getWibYear(now);
  const reporters = Array.isArray(database.reporters) ? database.reporters : [];
  const seqMap = computeMaxReporterSeqByYear(reporters, database.lastReporterSeqByYear);
  let nextSeq = (seqMap[year] || 0) + 1;
  const existingIds = new Set(reporters.map((r) => r.id_pelapor));
  let candidate = `PLP-${year}-${String(nextSeq).padStart(3, '0')}`;
  while (existingIds.has(candidate)) {
    nextSeq += 1;
    candidate = `PLP-${year}-${String(nextSeq).padStart(3, '0')}`;
  }
  database.lastReporterSeqByYear = {
    ...seqMap,
    [year]: nextSeq,
  };
  return candidate;
}

/**
 * Links a citizen report to an existing or newly created warga_pelapor row ONLY when real identity
 * (real name or phone number) is provided and mode is NOT fully_anonymous.
 *
 * STRICT DEDUPLICATION RULES:
 * 1. fully_anonymous -> NEVER creates/links a profile (returns null).
 * 2. Never auto-merge two citizens solely by matching name.
 * 3. Never auto-merge unverified phone numbers! Profile matching via normalizedPhoneHash
 *    ONLY applies to historical verified phone records (WhatsApp OTP has been removed;
 *    Email OTP is now the sole OTP verification method).
 * 4. Contact phones are normalized to E.164 and encrypted at rest (AES-256-GCM).
 */
function resolveOrCreateCitizenReporter(
  database: CigapDatabase,
  options: {
    rawName?: string;
    rawPhone?: string;
    isAnonymous: boolean;
    identityMode?: IdentityMode;
    contactVerificationStatus?: ContactVerificationStatus;
    phoneVerifiedAt?: string;
    nowIso: string;
    nowDate?: Date;
  }
): string | null {
  const effectiveMode: IdentityMode =
    options.identityMode ||
    (options.isAnonymous
      ? normalizePhoneToE164(options.rawPhone)
        ? 'anonymous_public'
        : 'fully_anonymous'
      : 'identified');

  // Fully anonymous reports MUST keep id_pelapor = NULL and never create fake profiles
  if (effectiveMode === 'fully_anonymous') {
    return null;
  }

  const normalizedE164 = normalizePhoneToE164(options.rawPhone);
  const hasRealName = isRealReporterName(options.rawName);
  const trimmedName = hasRealName ? options.rawName!.trim() : '';

  // Never create fake profiles if neither real name nor contact was provided
  if (!normalizedE164 && !hasRealName) {
    return null;
  }

  if (!Array.isArray(database.reporters)) {
    database.reporters = [];
  }

  const isPhoneOtpVerified =
    Boolean(normalizedE164) && options.contactVerificationStatus === 'whatsapp_otp_verified';
  const verifiedPhoneHash =
    isPhoneOtpVerified && normalizedE164 ? hashNormalizedPhone(normalizedE164) : undefined;

  // Match/reuse existing profile ONLY for verified phone numbers
  if (verifiedPhoneHash) {
    const byVerifiedPhone = database.reporters.find(
      (r) => Boolean(r.phone_verified_at) && r.normalizedPhoneHash === verifiedPhoneHash
    );
    if (byVerifiedPhone) {
      if (
        hasRealName &&
        (!isRealReporterName(byVerifiedPhone.nama_pelapor) ||
          byVerifiedPhone.nama_pelapor === 'Warga Anonim')
      ) {
        byVerifiedPhone.nama_pelapor = trimmedName;
      }
      if (!byVerifiedPhone.encrypted_phone && normalizedE164) {
        byVerifiedPhone.encrypted_phone = encryptContactPhone(normalizedE164);
        byVerifiedPhone.no_telepon = undefined;
      }
      byVerifiedPhone.phone_verified_at =
        options.phoneVerifiedAt || byVerifiedPhone.phone_verified_at || options.nowIso;
      byVerifiedPhone.updated_at = options.nowIso;
      return byVerifiedPhone.id_pelapor;
    }
  }

  // Never merge by name alone and never merge unverified phone numbers into existing profiles.
  const newId = generateUniqueReporterId(database, options.nowDate || new Date());
  const newReporter: StoredCitizenReporter = {
    id_pelapor: newId,
    nama_pelapor: hasRealName ? trimmedName : 'Warga Anonim',
    encrypted_phone: normalizedE164 ? encryptContactPhone(normalizedE164) : undefined,
    normalizedPhoneHash: verifiedPhoneHash,
    phone_verified_at: isPhoneOtpVerified ? options.phoneVerifiedAt || options.nowIso : undefined,
    created_at: options.nowIso,
    updated_at: options.nowIso,
  };
  database.reporters.push(newReporter);
  return newId;
}

async function generateUniqueReporterIdUnified(
  database: CigapDatabase,
  now: Date = new Date()
): Promise<string> {
  if (!isPostgresDriverEnabled()) {
    return generateUniqueReporterId(database, now);
  }
  const year = getWibYear(now);
  const yearNum = Number(year);
  const reporters = Array.isArray(database.reporters) ? database.reporters : [];
  const seqMap = computeMaxReporterSeqByYear(reporters, database.lastReporterSeqByYear);
  const existingIds = new Set(reporters.map((r) => r.id_pelapor));
  const activeClient = getActivePgTxClient();
  const allocated = activeClient
    ? await allocateUniqueReporterIdTx(activeClient, yearNum, existingIds, seqMap[year] || 0)
    : await withPgTransaction((client) =>
        allocateUniqueReporterIdTx(client, yearNum, existingIds, seqMap[year] || 0)
      );

  database.lastReporterSeqByYear = {
    ...seqMap,
    [year]: Math.max(seqMap[year] || 0, allocated.seq),
  };
  return allocated.id;
}

async function resolveOrCreateCitizenReporterUnified(
  database: CigapDatabase,
  options: {
    rawName?: string;
    rawPhone?: string;
    isAnonymous: boolean;
    identityMode?: IdentityMode;
    contactVerificationStatus?: ContactVerificationStatus;
    phoneVerifiedAt?: string;
    nowIso: string;
    nowDate?: Date;
  }
): Promise<string | null> {
  if (!isPostgresDriverEnabled()) {
    return resolveOrCreateCitizenReporter(database, options);
  }

  const effectiveMode: IdentityMode =
    options.identityMode ||
    (options.isAnonymous
      ? normalizePhoneToE164(options.rawPhone)
        ? 'anonymous_public'
        : 'fully_anonymous'
      : 'identified');

  if (effectiveMode === 'fully_anonymous') {
    return null;
  }

  const normalizedE164 = normalizePhoneToE164(options.rawPhone);
  const hasRealName = isRealReporterName(options.rawName);
  const trimmedName = hasRealName ? options.rawName!.trim() : '';

  if (!normalizedE164 && !hasRealName) {
    return null;
  }

  if (!Array.isArray(database.reporters)) {
    database.reporters = [];
  }

  const isPhoneOtpVerified =
    Boolean(normalizedE164) && options.contactVerificationStatus === 'whatsapp_otp_verified';
  const verifiedPhoneHash =
    isPhoneOtpVerified && normalizedE164 ? hashNormalizedPhone(normalizedE164) : undefined;

  if (verifiedPhoneHash) {
    const byVerifiedPhone = database.reporters.find(
      (r) => Boolean(r.phone_verified_at) && r.normalizedPhoneHash === verifiedPhoneHash
    );
    if (byVerifiedPhone) {
      if (
        hasRealName &&
        (!isRealReporterName(byVerifiedPhone.nama_pelapor) ||
          byVerifiedPhone.nama_pelapor === 'Warga Anonim')
      ) {
        byVerifiedPhone.nama_pelapor = trimmedName;
      }
      if (!byVerifiedPhone.encrypted_phone && normalizedE164) {
        byVerifiedPhone.encrypted_phone = encryptContactPhone(normalizedE164);
        byVerifiedPhone.no_telepon = undefined;
      }
      byVerifiedPhone.phone_verified_at =
        options.phoneVerifiedAt || byVerifiedPhone.phone_verified_at || options.nowIso;
      byVerifiedPhone.updated_at = options.nowIso;
      return byVerifiedPhone.id_pelapor;
    }
  }

  const newId = await generateUniqueReporterIdUnified(database, options.nowDate || new Date());
  const newReporter: StoredCitizenReporter = {
    id_pelapor: newId,
    nama_pelapor: hasRealName ? trimmedName : 'Warga Anonim',
    encrypted_phone: normalizedE164 ? encryptContactPhone(normalizedE164) : undefined,
    normalizedPhoneHash: verifiedPhoneHash,
    phone_verified_at: isPhoneOtpVerified ? options.phoneVerifiedAt || options.nowIso : undefined,
    created_at: options.nowIso,
    updated_at: options.nowIso,
  };
  database.reporters.push(newReporter);
  return newId;
}

function toPublicStaffUser(u: StoredStaffUser): StaffUser {
  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role: u.role,
    department: u.department,
    isActive: u.isActive,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    lastLoginAt: u.lastLoginAt,
  };
}

function sessionToStaffUser(s: StoredAdminSession): StaffUser {
  return {
    id: s.staffId,
    username: s.username,
    fullName: s.fullName,
    role: s.role,
    department: s.department,
    isActive: true,
    isPinSession: Boolean(s.isPinSession),
    createdAt: new Date(s.createdAtMs).toISOString(),
    updatedAt: new Date(s.createdAtMs).toISOString(),
  };
}

const AUDIT_SENSITIVE_KEY_RE =
  /(otp|code|token|grant|secret|password|hash|base64|dataurl|phone|telepon|email|exif|gps|lat|lng|device|model|imei)/i;

export function redactAuditText(raw: string): string {
  return raw
    .replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[data-image-redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email-redacted]')
    .replace(/(?:\+62|62|0)8[\d\s-]{7,14}/g, '[phone-redacted]')
    .replace(/\b(?:tok|CIGAP)-[A-Za-z0-9-]{4,}\b/g, '[token-redacted]');
}

export function sanitizeAuditMetadataValue(value: unknown, depth: number = 0): unknown {
  if (depth > 4 || value === undefined) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return typeof value === 'number' && !Number.isFinite(value) ? null : value;
  }
  if (typeof value === 'string') {
    return redactAuditText(value.trim()).slice(0, 300);
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => sanitizeAuditMetadataValue(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (AUDIT_SENSITIVE_KEY_RE.test(key) && key !== 'hasTrackingToken') {
        continue;
      }
      const cleaned = sanitizeAuditMetadataValue(val, depth + 1);
      if (cleaned !== undefined) {
        out[key] = cleaned;
      }
    }
    return out;
  }
  return undefined;
}

export function appendAuditLog(
  database: CigapDatabase,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp' | 'createdAtIso'>
): AuditLogEntry {
  const actorId = typeof entry.actorId === 'string' ? entry.actorId.trim() : '';
  const actorName = typeof entry.actorName === 'string' ? entry.actorName.trim() : '';
  const action = typeof entry.action === 'string' ? entry.action.trim() : '';
  const details = typeof entry.details === 'string' ? redactAuditText(entry.details.trim()) : '';

  if (!actorId || !actorName || !entry.actorRole || !action || !entry.targetType || !details) {
    throw new Error('Entri audit log wajib memiliki actor, role, action, targetType, dan details.');
  }

  const now = new Date();
  const safeReason =
    typeof entry.reason === 'string' && entry.reason.trim()
      ? redactAuditText(entry.reason.trim()).slice(0, 400)
      : undefined;
  const safeMetadataRaw =
    entry.metadata && typeof entry.metadata === 'object'
      ? sanitizeAuditMetadataValue(entry.metadata)
      : undefined;
  const safeMetadata =
    safeMetadataRaw && typeof safeMetadataRaw === 'object' && !Array.isArray(safeMetadataRaw)
      ? (safeMetadataRaw as AuditLogEntry['metadata'])
      : undefined;

  const record: AuditLogEntry = {
    id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
    timestamp: formatWibNow(now),
    createdAtIso: now.toISOString(),
    actorId,
    actorName,
    actorRole: entry.actorRole,
    action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    details: details.slice(0, 1000),
    reason: safeReason,
    metadata: safeMetadata && Object.keys(safeMetadata).length > 0 ? safeMetadata : undefined,
    ip: entry.ip,
  };
  const existing = Array.isArray(database.auditLogs) ? database.auditLogs : [];
  database.auditLogs = [record, ...existing].slice(0, MAX_AUDIT_LOGS);
  return record;
}

function timingSafeMatchString(candidate: string, expected: string): boolean {
  const candidateDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

function getConfiguredAdminPasscodes(): string[] {
  const list = [
    process.env.CIGAP_ADMIN_PASSCODE,
    process.env.CIGAP_ADMIN_BACKUP_PASSCODE,
  ]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter((v) => v.length > 0);
  return list;
}

function verifyAdminPasscode(inputPasscode: string): { configured: boolean; valid: boolean } {
  const configuredPasscodes = getConfiguredAdminPasscodes();
  if (configuredPasscodes.length === 0) {
    return { configured: false, valid: false };
  }

  let matched = false;
  for (const expected of configuredPasscodes) {
    if (timingSafeMatchString(inputPasscode, expected)) {
      matched = true;
    }
  }
  return { configured: true, valid: matched };
}

function loadSessionsFromDisk(): Map<string, StoredAdminSession> {
  ensureDirectories();
  const now = Date.now();
  const map = new Map<string, StoredAdminSession>();
  const sessionsFile = getSessionsFile();
  if (!fs.existsSync(sessionsFile)) {
    return map;
  }

  try {
    const raw = fs.readFileSync(sessionsFile, 'utf-8');
    const parsed = JSON.parse(raw) as { sessions?: Partial<StoredAdminSession>[] };
    if (Array.isArray(parsed.sessions)) {
      for (const s of parsed.sessions) {
        if (
          s &&
          typeof s.sessionIdHash === 'string' &&
          typeof s.csrfTokenHash === 'string' &&
          typeof s.expiresAtMs === 'number' &&
          s.expiresAtMs > now
        ) {
          const role: StaffRole = STAFF_ROLE_LIST.includes(s.role as StaffRole)
            ? (s.role as StaffRole)
            : 'SUPER_ADMIN';
          map.set(s.sessionIdHash, {
            sessionIdHash: s.sessionIdHash,
            csrfTokenHash: s.csrfTokenHash,
            staffId: typeof s.staffId === 'string' && s.staffId ? s.staffId : 'pin-super-admin',
            username: typeof s.username === 'string' && s.username ? s.username : 'posko-pin',
            fullName:
              typeof s.fullName === 'string' && s.fullName
                ? s.fullName
                : 'Koordinator Posko (PIN)',
            role,
            department: typeof s.department === 'string' ? s.department : undefined,
            isPinSession: s.isPinSession !== undefined ? Boolean(s.isPinSession) : true,
            createdAtMs: typeof s.createdAtMs === 'number' ? s.createdAtMs : now,
            expiresAtMs: s.expiresAtMs,
          });
        }
      }
    }
  } catch {
    // Ignore corrupted session cache and start fresh
  }
  return map;
}

function saveSessionsAtomic(sessionsMap: Map<string, StoredAdminSession>): void {
  ensureDirectories();
  const now = Date.now();
  const activeSessions: StoredAdminSession[] = [];
  for (const [key, session] of sessionsMap.entries()) {
    if (session.expiresAtMs > now) {
      activeSessions.push(session);
    } else {
      sessionsMap.delete(key);
    }
  }

  const serialized = JSON.stringify({ sessions: activeSessions }, null, 2);
  const tmpFile = path.join(
    getDataDir(),
    `cigap-sessions.json.tmp-${process.pid}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
  );

  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpFile, 'w');
    fs.writeFileSync(fd, serialized, 'utf-8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpFile, getSessionsFile());
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
    throw err;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header || typeof header !== 'string') return {};
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const xfProto = req.header('x-forwarded-proto');
  if (typeof xfProto === 'string') {
    const firstProto = xfProto.split(',')[0].trim().toLowerCase();
    if (firstProto === 'https') return true;
  }
  return false;
}

function buildAdminSessionCookieHeader(
  rawSessionId: string,
  isHttps: boolean,
  clear = false
): string {
  const maxAge = clear ? 0 : Math.floor(SESSION_TTL_MS / 1000);
  const attrs = ['HttpOnly', 'Path=/', `Max-Age=${maxAge}`];
  if (isHttps) {
    if (IS_VERCEL) {
      // Same-origin HTTPS deployment on Vercel: SameSite=Lax; Secure avoids third-party/CHIPS restrictions
      attrs.push('Secure', 'SameSite=Lax');
    } else {
      // Cloud Run / AI Studio cross-site HTTPS iframe preview requires SameSite=None; Secure (+ Partitioned CHIPS)
      attrs.push('Secure', 'SameSite=None', 'Partitioned');
    }
  } else {
    // Local HTTP development: never set SameSite=None without Secure
    attrs.push('SameSite=Lax');
  }
  const encodedVal = clear ? '' : encodeURIComponent(rawSessionId);
  return `${ADMIN_SESSION_COOKIE}=${encodedVal}; ${attrs.join('; ')}`;
}

function buildSupporterCookieHeader(rawSupporterToken: string, isHttps: boolean): string {
  const attrs = ['HttpOnly', 'Path=/', `Max-Age=${SUPPORTER_COOKIE_MAX_AGE_SECONDS}`];
  if (isHttps) {
    if (IS_VERCEL) {
      attrs.push('Secure', 'SameSite=Lax');
    } else {
      attrs.push('Secure', 'SameSite=None', 'Partitioned');
    }
  } else {
    attrs.push('SameSite=Lax');
  }
  return `${SUPPORTER_COOKIE}=${encodeURIComponent(rawSupporterToken)}; ${attrs.join('; ')}`;
}

function getOrCreateSupporterHash(req: Request, res: Response): string {
  const cookies = parseCookies(req);
  const existingToken = cookies[SUPPORTER_COOKIE];
  if (typeof existingToken === 'string' && /^[a-f0-9]{64}$/i.test(existingToken)) {
    return hashSecretToken(existingToken);
  }
  const freshToken = crypto.randomBytes(32).toString('hex');
  res.append('Set-Cookie', buildSupporterCookieHeader(freshToken, isHttpsRequest(req)));
  return hashSecretToken(freshToken);
}

function getSupportedReportIdSet(
  supports: ReportSupportRecord[] | undefined,
  supporterHash: string
): Set<string> {
  const set = new Set<string>();
  if (!Array.isArray(supports)) return set;
  for (const entry of supports) {
    if (entry && entry.supporterHash === supporterHash && typeof entry.reportId === 'string') {
      set.add(entry.reportId);
    }
  }
  return set;
}

function attachSupportFlag<T extends { id: string; hasSupported?: boolean }>(
  report: T,
  supportedIds: Set<string>
): T {
  return {
    ...report,
    hasSupported: supportedIds.has(report.id),
  };
}

function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const proto = isHttpsRequest(req) ? 'https' : 'http';

  const host = req.get('host');
  if (host) {
    allowed.add(`${proto}://${host.trim()}`);
  }

  const xfHost = req.header('x-forwarded-host');
  if (typeof xfHost === 'string' && xfHost.trim() !== '') {
    const firstHost = xfHost.split(',')[0].trim();
    if (firstHost) {
      allowed.add(`${proto}://${firstHost}`);
    }
  }

  for (const vercelHost of [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    const trimmed = typeof vercelHost === 'string' ? vercelHost.trim() : '';
    if (!trimmed) continue;
    const candidate =
      trimmed.startsWith('http://') || trimmed.startsWith('https://')
        ? trimmed
        : `https://${trimmed}`;
    try {
      allowed.add(new URL(candidate).origin);
    } catch {
      // ignore invalid URL entries
    }
  }

  const extra = [process.env.APP_URL, ...(process.env.CIGAP_ALLOWED_ORIGINS || '').split(',')];
  for (const item of extra) {
    const trimmed = typeof item === 'string' ? item.trim() : '';
    if (!trimmed) continue;
    try {
      allowed.add(new URL(trimmed).origin);
    } catch {
      // ignore invalid URL entries
    }
  }
  return allowed;
}

function isAllowedOrigin(req: Request): boolean {
  const secFetchSite = (req.header('sec-fetch-site') || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return false;
  }

  const allowedOrigins = getAllowedOrigins(req);
  const originHeader = req.header('origin');
  if (typeof originHeader === 'string' && originHeader.trim() !== '') {
    return allowedOrigins.has(originHeader.trim());
  }

  const refererHeader = req.header('referer');
  if (typeof refererHeader === 'string' && refererHeader.trim() !== '') {
    try {
      const refOrigin = new URL(refererHeader).origin;
      return allowedOrigins.has(refOrigin);
    } catch {
      return false;
    }
  }

  // No Origin/Referer header present (e.g., direct same-origin CLI or non-browser client);
  // state-changing admin routes still enforce X-CSRF-Token tied to the HttpOnly session.
  return true;
}

function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function sanitizePublicReport(
  r: StoredReportItem,
  options: {
    hasSupported?: boolean;
    allowedOrigins?: Iterable<string>;
    allReports?: readonly StoredReportItem[];
  } = {}
): PublicReportItem {
  return serializePublicReport(r, options);
}

function sanitizeStaffReport(
  r: StoredReportItem,
  options: { includeInternalNotes?: boolean } = {}
): StaffReportItem {
  const decryptedPhone = decryptContactPhone(r.reporterPhone);
  const maskedPhone = decryptedPhone
    ? maskE164Phone(decryptedPhone) || maskPhoneNumber(decryptedPhone)
    : null;
  return serializeStaffReport(r, {
    maskedPhone,
    hasReporterPhone: Boolean(decryptedPhone && decryptedPhone.trim().length > 0),
    includeInternalNotes: options.includeInternalNotes !== false,
  });
}

function sanitizeTrackingReport(
  r: StoredReportItem,
  options: {
    allowedOrigins?: Iterable<string>;
    allReports?: readonly StoredReportItem[];
  } = {}
): TrackingReportItem {
  return serializeTrackingReport(r, options);
}

function filterPublicNotifications(
  notifications: ReportNotification[],
  reports: StoredReportItem[]
): ReportNotification[] {
  const quarantinedIds = new Set(
    reports.filter((r) => isReportQuarantinedOrRejected(r)).map((r) => r.id)
  );
  return notifications.filter((n) => !quarantinedIds.has(n.reportId));
}

function migrateRelationalReporters(database: CigapDatabase): boolean {
  let changed = false;
  if (!Array.isArray(database.reporters)) {
    database.reporters = [];
    changed = true;
  }
  for (let i = 0; i < database.reports.length; i += 1) {
    const rep = database.reports[i];
    if (rep.reporterId !== undefined) continue;
    const nowIso = rep.createdAtIso || new Date().toISOString();
    const linkedId = resolveOrCreateCitizenReporter(database, {
      rawName: rep.reporterName,
      rawPhone: rep.reporterPhone,
      isAnonymous: Boolean(rep.isAnonymous),
      nowIso,
    });
    database.reports[i] = {
      ...rep,
      reporterId: linkedId,
      submissionSource: rep.submissionSource || 'portal_warga_web',
    };
    changed = true;
  }
  return changed;
}

function loadDatabase(): CigapDatabase {
  ensureDirectories();
  const dbFile = getDbFile();
  if (!fs.existsSync(dbFile)) {
    const initialReports: StoredReportItem[] = INITIAL_REPORTS.map((r) => normalizeReport(r));
    const initial: CigapDatabase = {
      reports: initialReports,
      notifications: INITIAL_NOTIFICATIONS,
      supports: [],
      reporters: [],
      staffUsers: [],
      auditLogs: [],
      systemSettings: { ...DEFAULT_SYSTEM_SETTINGS },
      idempotencyRecords: [],
      lastSequenceByYear: computeMaxSequenceByYear(initialReports),
      lastReporterSeqByYear: {},
      updatedAt: new Date().toISOString(),
    };
    migrateRelationalReporters(initial);
    saveDatabase(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(dbFile, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CigapDatabase>;
    const reports: StoredReportItem[] = Array.isArray(parsed.reports)
      ? parsed.reports.map((r) => normalizeReport(r) as StoredReportItem)
      : INITIAL_REPORTS.map((r) => normalizeReport(r));
    const notifications = Array.isArray(parsed.notifications)
      ? parsed.notifications
      : INITIAL_NOTIFICATIONS;
    const supports = Array.isArray(parsed.supports)
      ? parsed.supports.filter(
          (s): s is ReportSupportRecord =>
            Boolean(s) &&
            typeof s.reportId === 'string' &&
            typeof s.supporterHash === 'string' &&
            typeof s.createdAt === 'string'
        )
      : [];
    const reporters = Array.isArray(parsed.reporters) ? parsed.reporters : undefined;
    const staffUsers = Array.isArray(parsed.staffUsers) ? parsed.staffUsers : [];
    const auditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [];
    const systemSettings: SystemSettings = {
      ...DEFAULT_SYSTEM_SETTINGS,
      ...(parsed.systemSettings || {}),
    };
    const nowMs = Date.now();
    const idempotencyRecords = Array.isArray(parsed.idempotencyRecords)
      ? parsed.idempotencyRecords.filter(
          (rec) =>
            rec &&
            typeof rec.key === 'string' &&
            typeof rec.reportId === 'string' &&
            typeof rec.createdAtMs === 'number' &&
            nowMs - rec.createdAtMs <= IDEMPOTENCY_TTL_MS
        )
      : [];
    const otpChallenges = Array.isArray(parsed.otpChallenges)
      ? parsed.otpChallenges.filter(
          (ch) =>
            ch &&
            typeof ch.challengeId === 'string' &&
            typeof ch.phoneHash === 'string' &&
            nowMs - ch.sentAtMs <= 24 * 60 * 60 * 1000
        )
      : [];
    const mediaObjects = Array.isArray(parsed.mediaObjects) ? parsed.mediaObjects : [];
    const pendingMediaCleanups = Array.isArray(parsed.pendingMediaCleanups)
      ? parsed.pendingMediaCleanups.slice(-500)
      : [];
    const webhookEventKeys = Array.isArray(parsed.webhookEventKeys)
      ? parsed.webhookEventKeys.filter((k): k is string => typeof k === 'string').slice(-2000)
      : [];
    const lastSequenceByYear = computeMaxSequenceByYear(reports, parsed.lastSequenceByYear);
    const loaded: CigapDatabase = {
      reports,
      notifications,
      supports,
      reporters,
      staffUsers,
      auditLogs,
      systemSettings,
      idempotencyRecords,
      otpChallenges,
      mediaObjects,
      pendingMediaCleanups,
      webhookEventKeys,
      lastSequenceByYear,
      lastReporterSeqByYear: parsed.lastReporterSeqByYear || {},
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
    const migrated = migrateRelationalReporters(loaded);
    if (migrated) {
      loaded.lastReporterSeqByYear = computeMaxReporterSeqByYear(
        loaded.reporters || [],
        loaded.lastReporterSeqByYear
      );
      try {
        saveDatabase(loaded);
      } catch {
        // ignore migration save warning if filesystem read-only
      }
    }
    return loaded;
  } catch (err) {
    console.error('Failed to parse cigap-db.json, preserving recovery fallback:', err);
    const fallbackReports: StoredReportItem[] = INITIAL_REPORTS.map((r) => normalizeReport(r));
    const fallback: CigapDatabase = {
      reports: fallbackReports,
      notifications: INITIAL_NOTIFICATIONS,
      supports: [],
      reporters: [],
      staffUsers: [],
      auditLogs: [],
      systemSettings: { ...DEFAULT_SYSTEM_SETTINGS },
      idempotencyRecords: [],
      lastSequenceByYear: computeMaxSequenceByYear(fallbackReports),
      lastReporterSeqByYear: {},
      updatedAt: new Date().toISOString(),
    };
    migrateRelationalReporters(fallback);
    saveDatabase(fallback);
    return fallback;
  }
}

function saveDatabase(database: CigapDatabase): void {
  ensureDirectories();
  database.updatedAt = new Date().toISOString();
  database.reports = database.reports.map((r) => normalizeReport(r) as StoredReportItem);
  database.supports = Array.isArray(database.supports) ? database.supports : [];
  database.reporters = Array.isArray(database.reporters) ? database.reporters : [];
  database.staffUsers = Array.isArray(database.staffUsers) ? database.staffUsers : [];
  database.auditLogs = Array.isArray(database.auditLogs)
    ? database.auditLogs.slice(0, MAX_AUDIT_LOGS)
    : [];
  database.systemSettings = {
    ...DEFAULT_SYSTEM_SETTINGS,
    ...(database.systemSettings || {}),
  };
  const nowMs = Date.now();
  database.idempotencyRecords = Array.isArray(database.idempotencyRecords)
    ? database.idempotencyRecords.filter((rec) => nowMs - rec.createdAtMs <= IDEMPOTENCY_TTL_MS)
    : [];
  database.otpChallenges = Array.isArray(database.otpChallenges)
    ? database.otpChallenges
        .filter((ch) => nowMs - ch.sentAtMs <= 24 * 60 * 60 * 1000)
        .slice(-500)
    : [];
  database.mediaObjects = Array.isArray(database.mediaObjects)
    ? database.mediaObjects.slice(-2000)
    : [];
  database.pendingMediaCleanups = Array.isArray(database.pendingMediaCleanups)
    ? database.pendingMediaCleanups.slice(-500)
    : [];
  database.webhookEventKeys = Array.isArray(database.webhookEventKeys)
    ? database.webhookEventKeys.slice(-2000)
    : [];
  database.lastSequenceByYear = computeMaxSequenceByYear(
    database.reports,
    database.lastSequenceByYear
  );
  database.lastReporterSeqByYear = computeMaxReporterSeqByYear(
    database.reporters,
    database.lastReporterSeqByYear
  );
  const serialized = JSON.stringify(database, null, 2);
  const tmpFile = path.join(
    getDataDir(),
    `cigap-db.json.tmp-${process.pid}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
  );

  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpFile, 'w');
    fs.writeFileSync(fd, serialized, 'utf-8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpFile, getDbFile());
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error during cleanup
      }
    }
    try {
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile);
      }
    } catch {
      // ignore temp cleanup error
    }
    throw err;
  }
}

async function loadDatabaseUnified(): Promise<CigapDatabase> {
  if (isPostgresDriverEnabled()) {
    return loadSnapshotFromPostgres();
  }
  return loadDatabase();
}

async function saveDatabaseUnified(
  database: CigapDatabase,
  options?: { deletedReportId?: string; deletedMediaIds?: string[] }
): Promise<void> {
  if (isPostgresDriverEnabled()) {
    const pgSnapshot: PgDatabaseSnapshot = {
      reports: database.reports,
      notifications: database.notifications,
      supports: database.supports || [],
      reporters: database.reporters || [],
      staffUsers: database.staffUsers || [],
      auditLogs: (database.auditLogs || []).slice(0, MAX_AUDIT_LOGS),
      systemSettings: database.systemSettings || { ...DEFAULT_SYSTEM_SETTINGS },
      idempotencyRecords: database.idempotencyRecords || [],
      otpChallenges: database.otpChallenges || [],
      mediaObjects: database.mediaObjects || [],
      webhookEventKeys: database.webhookEventKeys || [],
      lastSequenceByYear: computeMaxSequenceByYear(database.reports, database.lastSequenceByYear),
      lastReporterSeqByYear: computeMaxReporterSeqByYear(
        database.reporters || [],
        database.lastReporterSeqByYear
      ),
      updatedAt: new Date().toISOString(),
    };
    const activeClient = getActivePgTxClient();
    if (activeClient) {
      await syncSnapshotToPostgresTx(activeClient, pgSnapshot, options);
    } else {
      await withPgLockedMutationTransaction(async (client) => {
        await syncSnapshotToPostgresTx(client, pgSnapshot, options);
      });
    }
    return;
  }
  saveDatabase(database);
}

class InlineMediaStorageError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'InlineMediaStorageError';
    this.statusCode = statusCode;
  }
}

function aggregateReportPhotoValidationSummary(
  summaries: readonly (ReportPhotoValidationSummary | undefined | null)[]
): ReportPhotoValidationSummary | undefined {
  const validList = summaries.filter((s): s is ReportPhotoValidationSummary => Boolean(s));
  if (validList.length === 0) return undefined;

  let status: PhotoValidationStatus = 'valid';
  if (validList.some((s) => s.status === 'invalid')) {
    status = 'invalid';
  } else if (validList.some((s) => s.status === 'needs_review')) {
    status = 'needs_review';
  }

  const reasons = Array.from(
    new Set(validList.flatMap((s) => (Array.isArray(s.reasons) ? s.reasons : [])))
  );
  const primary =
    validList.find((s) => s.status === status) || validList[0];

  return {
    status,
    detectedMime: primary.detectedMime,
    width: primary.width,
    height: primary.height,
    sizeBytes: primary.sizeBytes,
    exifStatus: primary.exifStatus,
    reasons,
    userMessage: primary.userMessage,
    checkedAt: primary.checkedAt || new Date().toISOString(),
  };
}

async function persistInlineDataUrlUnified(
  dataUrl: string,
  options: {
    prefix: string;
    kind: 'bukti_pelapor' | 'hasil_penanganan';
    uploadedBy: string;
    reportId?: string | null;
    originalFilename?: string | null;
    declaredMimeType?: string | null;
  }
): Promise<{
  url: string;
  mediaRecord: PgMediaObjectRecord;
  validation: SafePhotoValidationMeta;
  validationSummary: ReportPhotoValidationSummary;
}> {
  const mediaStatus = getMediaStorageStatus();
  const isRuntimeVercel = Boolean(process.env.VERCEL);
  if (isRuntimeVercel && mediaStatus.driver === 'local_disk') {
    throw new InlineMediaStorageError(
      'Penyimpanan foto privat (Vercel Blob / S3) belum dikonfigurasi pada environment serverless. Unggah foto langsung ditolak agar tidak menulis file sementara ke /tmp.',
      503
    );
  }

  let validated: ReturnType<typeof decodeAndValidateDataUrl>;
  try {
    validated = decodeAndValidateDataUrl(dataUrl, {
      originalFilename: options.originalFilename,
      declaredMimeType: options.declaredMimeType,
    });
  } catch (valErr) {
    if (valErr instanceof MediaValidationError) {
      throw new InlineMediaStorageError(valErr.message, valErr.statusCode);
    }
    throw new InlineMediaStorageError(
      valErr instanceof Error
        ? valErr.message
        : 'Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.',
      400
    );
  }

  try {
    const stored = await storePrivateMediaBuffer({
      buffer: validated.buffer,
      mimeType: validated.mimeType,
      ext: validated.ext,
      sha256: validated.sha256,
      kind: options.kind,
      prefix: options.prefix,
      reportId: options.reportId || null,
      uploadsDir: getUploadsDir(),
      uploadedBy: options.uploadedBy,
      validation: validated.validation,
    });

    return {
      url: `/api/media/${stored.record.id}`,
      mediaRecord: stored.record,
      validation: validated.validation,
      validationSummary: toReportPhotoValidationSummary(validated.validation),
    };
  } catch (err) {
    if (err instanceof MediaValidationError) {
      throw new InlineMediaStorageError(err.message, err.statusCode);
    }
    if (err instanceof MediaStorageUnavailableError) {
      throw new InlineMediaStorageError(err.message, 503);
    }
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal menyimpan foto bukti ke penyimpanan privat.';
    throw new InlineMediaStorageError(message, 503);
  }
}

async function persistInlineReportPhotosUnified(
  input: {
    photoUrl?: string;
    photos?: ReportPhoto[];
    resolvedPhotoUrl?: string;
  },
  options: {
    prefixSeed: string;
    uploadedBy: string;
    reportId?: string | null;
    defaultUploadedAt?: string;
  }
): Promise<{
  photoUrl: string;
  photos: ReportPhoto[];
  resolvedPhotoUrl?: string;
  createdMediaRecords: PgMediaObjectRecord[];
  photoValidationSummary?: ReportPhotoValidationSummary;
}> {
  const createdMediaRecords: PgMediaObjectRecord[] = [];
  const dedupCache = new Map<
    string,
    { url: string; validationSummary: ReportPhotoValidationSummary }
  >();

  const storeOnce = async (
    rawDataUrl: string,
    prefix: string,
    kind: 'bukti_pelapor' | 'hasil_penanganan'
  ): Promise<{ url: string; validationSummary: ReportPhotoValidationSummary }> => {
    const cached = dedupCache.get(rawDataUrl);
    if (cached) return cached;
    const stored = await persistInlineDataUrlUnified(rawDataUrl, {
      prefix,
      kind,
      uploadedBy: options.uploadedBy,
      reportId: options.reportId || null,
    });
    const entry = {
      url: stored.url,
      validationSummary: stored.validationSummary,
    };
    dedupCache.set(rawDataUrl, entry);
    createdMediaRecords.push(stored.mediaRecord);
    return entry;
  };

  try {
    let primaryPhotoUrl = input.photoUrl || '';
    let primaryValidation: ReportPhotoValidationSummary | undefined;
    if (primaryPhotoUrl.startsWith('data:image/')) {
      const persisted = await storeOnce(
        primaryPhotoUrl,
        `rep-${options.prefixSeed}`,
        'bukti_pelapor'
      );
      primaryPhotoUrl = persisted.url;
      primaryValidation = persisted.validationSummary;
    }

    const incomingPhotos = Array.isArray(input.photos) ? input.photos : [];
    const photos: ReportPhoto[] = [];
    for (let idx = 0; idx < incomingPhotos.length; idx += 1) {
      const p = incomingPhotos[idx];
      if (p?.url && p.url.startsWith('data:image/')) {
        const persisted = await storeOnce(
          p.url,
          `rep-${options.prefixSeed}-${idx + 1}`,
          'bukti_pelapor'
        );
        photos.push({
          ...p,
          url: persisted.url,
          validationStatus: persisted.validationSummary.status,
          validationSummary: persisted.validationSummary,
        });
      } else if (p) {
        photos.push(p);
      }
    }

    if (photos.length === 0 && primaryPhotoUrl) {
      photos.push({
        id: `ph-${options.prefixSeed}-1`,
        url: primaryPhotoUrl,
        uploadedAt: options.defaultUploadedAt || formatWibNow(),
        validationStatus: primaryValidation?.status,
        validationSummary: primaryValidation,
      });
    } else if (photos.length > 0 && !primaryPhotoUrl) {
      primaryPhotoUrl = photos[0].url;
    }

    let resolvedPhotoUrl = input.resolvedPhotoUrl;
    if (resolvedPhotoUrl && resolvedPhotoUrl.startsWith('data:image/')) {
      const persistedResolved = await storeOnce(
        resolvedPhotoUrl,
        `resolved-${options.prefixSeed}`,
        'hasil_penanganan'
      );
      resolvedPhotoUrl = persistedResolved.url;
    }

    const photoValidationSummary = aggregateReportPhotoValidationSummary([
      primaryValidation,
      ...photos.map((p) => p.validationSummary),
    ]);

    return {
      photoUrl: primaryPhotoUrl,
      photos,
      resolvedPhotoUrl,
      createdMediaRecords,
      photoValidationSummary,
    };
  } catch (err) {
    // Zero orphan media invariant: clean up any previously stored objects if a later photo fails validation
    for (const rec of createdMediaRecords) {
      await deletePrivateMediaObject(rec, getUploadsDir(), {
        maxRetries: 1,
        retryDelayMs: 50,
      }).catch(() => {});
    }
    throw err;
  }
}

function buildStatusNotificationMessage(
  status: ReportStatus,
  assignedDept?: string,
  rejectionReason?: string,
  isDelayed?: boolean
): { title: string; message: string; type: ReportNotification['type'] } {
  if (isDelayed && status !== 'selesai' && status !== 'ditolak') {
    return {
      title: 'Pembaruan Estimasi Penanganan',
      message: 'Penanganan membutuhkan waktu tambahan. Estimasi penyelesaian telah diperbarui.',
      type: 'delay',
    };
  }

  switch (status) {
    case 'diterima':
      return {
        title: 'Pengaduan Diterima',
        message: 'Pengaduan Anda berhasil diterima oleh sistem CiGap.',
        type: 'created',
      };
    case 'diverifikasi':
      return {
        title: 'Sedang Diverifikasi',
        message: 'Laporan Anda sedang dalam proses verifikasi oleh petugas.',
        type: 'status_update',
      };
    case 'dalam_peninjauan':
      return {
        title: 'Dalam Peninjauan Dinas',
        message: 'Laporan Anda sedang ditinjau oleh Dinas terkait.',
        type: 'status_update',
      };
    case 'diteruskan_ke_dinas':
      return {
        title: 'Disposisi Internal ke Dinas',
        message: `Laporan ditugaskan secara internal kepada ${assignedDept || 'unit pelaksana terkait'}.`,
        type: 'status_update',
      };
    case 'tindak_lanjut':
      return {
        title: 'Petugas di Lokasi',
        message: 'Petugas sedang melakukan penanganan di lokasi.',
        type: 'status_update',
      };
    case 'menunggu_tindak_lanjut':
      return {
        title: 'Menunggu Tindak Lanjut',
        message: 'Pengaduan membutuhkan koordinasi atau material lanjutan dari dinas.',
        type: 'status_update',
      };
    case 'selesai':
      return {
        title: 'Penanganan Selesai',
        message: 'Penanganan laporan telah selesai. Silakan periksa hasil tindak lanjut.',
        type: 'resolved',
      };
    case 'ditolak':
      return {
        title: 'Laporan Ditolak',
        message: rejectionReason
          ? `Laporan tidak dapat diproses: ${rejectionReason}`
          : 'Laporan tidak dapat diproses oleh petugas verifikasi.',
        type: 'status_update',
      };
    default:
      return {
        title: 'Pembaruan Status Laporan',
        message: STATUS_LABELS[status]?.defaultNotifMessage || 'Status laporan Anda telah diperbarui.',
        type: 'status_update',
      };
  }
}

export function createCigapServerApp(): express.Express {
  if (!isPostgresDriverEnabled()) {
    ensureDirectories();
  }
  let db: CigapDatabase = isPostgresDriverEnabled()
    ? {
        reports: [],
        notifications: [],
        supports: [],
        reporters: [],
        staffUsers: [],
        auditLogs: [],
        systemSettings: { ...DEFAULT_SYSTEM_SETTINGS },
        idempotencyRecords: [],
        otpChallenges: [],
        mediaObjects: [],
        webhookEventKeys: [],
        lastSequenceByYear: {},
        lastReporterSeqByYear: {},
        updatedAt: new Date().toISOString(),
      }
    : loadDatabase();
  const adminSessions = isPostgresDriverEnabled()
    ? new Map<string, StoredAdminSession>()
    : loadSessionsFromDisk();
  const loginAttempts = new Map<string, LoginAttemptRecord>();
  const upvoteRateLimits = new Map<string, UpvoteRateRecord>();
  const trackingRateLimits = new Map<string, UpvoteRateRecord>();
  const uploadRateLimits = new Map<string, UpvoteRateRecord>();

  // Periodic cleanup of expired sessions & stale rate-limit records (long-running server only)
  if (!IS_VERCEL) {
    setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [hash, sess] of adminSessions.entries()) {
        if (sess.expiresAtMs <= now) {
          adminSessions.delete(hash);
          changed = true;
        }
      }
      if (changed) {
        try {
          saveSessionsAtomic(adminSessions);
        } catch {
          // ignore cleanup error
        }
      }
      for (const [ip, rec] of loginAttempts.entries()) {
        if (rec.lockedUntilMs <= now && now - rec.windowStartMs > LOGIN_WINDOW_MS) {
          loginAttempts.delete(ip);
        }
      }
      for (const [key, rec] of upvoteRateLimits.entries()) {
        if (now - rec.windowStartMs > UPVOTE_RATE_LIMIT_WINDOW_MS) {
          upvoteRateLimits.delete(key);
        }
      }
      for (const [key, rec] of trackingRateLimits.entries()) {
        if (now - rec.windowStartMs > TRACKING_RATE_LIMIT_WINDOW_MS) {
          trackingRateLimits.delete(key);
        }
      }
      for (const [key, rec] of uploadRateLimits.entries()) {
        if (now - rec.windowStartMs > UPLOAD_RATE_LIMIT_WINDOW_MS) {
          uploadRateLimits.delete(key);
        }
      }
    }, 10 * 60 * 1000).unref();
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(
    express.json({
      limit: '30mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    })
  );

  // Register Email OTP routes (sole OTP identity verification method) after JSON parsing
  // middleware, reusing the server's same-origin and client-IP policies.
  registerEmailOtpRoutes(app, {
    isAllowedOrigin,
    getClientIp,
  });

  const getValidAdminSession = async (req: Request): Promise<StoredAdminSession | null> => {
    const cookies = parseCookies(req);
    const rawSessionId = cookies[ADMIN_SESSION_COOKIE];
    if (!rawSessionId) return null;

    const sessionHash = hashSecretToken(rawSessionId);
    let existing = adminSessions.get(sessionHash);

    if (isPostgresDriverEnabled()) {
      const fromPg = await getStaffSessionFromPg(sessionHash);
      if (!fromPg) {
        adminSessions.delete(sessionHash);
        return null;
      }
      existing = fromPg;
      adminSessions.set(sessionHash, fromPg);
    } else if (!existing) {
      const diskSessions = loadSessionsFromDisk();
      const fromDisk = diskSessions.get(sessionHash);
      if (fromDisk) {
        adminSessions.set(sessionHash, fromDisk);
        existing = fromDisk;
      }
    }
    if (!existing) return null;

    if (existing.expiresAtMs <= Date.now()) {
      adminSessions.delete(sessionHash);
      if (isPostgresDriverEnabled()) {
        await deleteStaffSessionInPg(sessionHash).catch(() => {});
      } else {
        try {
          saveSessionsAtomic(adminSessions);
        } catch {
          // ignore
        }
      }
      return null;
    }

    // If individual staff account, verify account is still active and sync latest role/name
    if (!existing.isPinSession && existing.staffId !== 'pin-super-admin') {
      const currentDb = await loadDatabaseUnified();
      const staff = (currentDb.staffUsers || []).find((u) => u.id === existing!.staffId);
      if (!staff || !staff.isActive) {
        adminSessions.delete(sessionHash);
        if (isPostgresDriverEnabled()) {
          await deleteStaffSessionInPg(sessionHash).catch(() => {});
        } else {
          try {
            saveSessionsAtomic(adminSessions);
          } catch {
            // ignore
          }
        }
        return null;
      }
      existing.role = staff.role;
      existing.fullName = staff.fullName;
      existing.department = staff.department;
    }

    return existing;
  };

  const requireStaffAuth = (requiredPermission?: StaffPermission) => {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        const session = await getValidAdminSession(req);
        if (!session) {
          const cookies = parseCookies(req);
          if (cookies[ADMIN_SESSION_COOKIE]) {
            res.setHeader(
              'Set-Cookie',
              buildAdminSessionCookieHeader('', isHttpsRequest(req), true)
            );
          }
          res.status(401).json({
            error: 'Sesi petugas tidak valid atau telah kedaluwarsa. Silakan masuk kembali.',
          });
          return;
        }

        const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
        if (isMutating) {
          if (!isAllowedOrigin(req)) {
            res.status(403).json({ error: 'Origin permintaan tidak diizinkan.' });
            return;
          }

          const csrfHeader = req.header('x-csrf-token');
          if (
            typeof csrfHeader !== 'string' ||
            !csrfHeader.trim() ||
            !timingSafeMatchString(hashSecretToken(csrfHeader.trim()), session.csrfTokenHash)
          ) {
            res.status(403).json({
              error: 'Token keamanan CSRF tidak valid. Muat ulang halaman dan coba lagi.',
            });
            return;
          }
        }

        if (requiredPermission && !hasStaffPermission(session.role, requiredPermission)) {
          res.status(403).json({
            error: `Akses ditolak. Peran Anda (${session.role}) tidak memiliki izin untuk aksi ini.`,
          });
          return;
        }

        (req as Request & { staffSession?: StoredAdminSession }).staffSession = session;
        next();
      } catch (err) {
        console.error('Auth verification error:', err);
        res.status(500).json({ error: 'Gagal memverifikasi sesi petugas.' });
      }
    };
  };

  const requireAdminAuth = requireStaffAuth();

  // Authorized legacy /uploads handler: prevents unauthenticated bypass of private media files
  // stored in local uploads directory (e.g., med-* private objects or quarantined/unlinked files).
  app.get('/uploads/:fileName', async (req: Request, res: Response) => {
    applyNoStoreMediaHeaders(res);
    const rawFileName = typeof req.params.fileName === 'string' ? req.params.fileName.trim() : '';
    if (
      !rawFileName ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(rawFileName) ||
      rawFileName.includes('..') ||
      rawFileName.includes('/') ||
      rawFileName.includes('\\')
    ) {
      sendNoStoreMediaJson(res, 400, { error: 'Nama berkas unggahan tidak valid.' });
      return;
    }

    const uploadsBaseDir = path.resolve(getUploadsDir());
    const resolvedFilePath = path.resolve(uploadsBaseDir, rawFileName);
    if (!resolvedFilePath.startsWith(uploadsBaseDir + path.sep)) {
      sendNoStoreMediaJson(res, 400, { error: 'Path berkas tidak valid.' });
      return;
    }

    try {
      const legacyUrl = `/uploads/${rawFileName}`;
      let matchingMediaObjects: PgMediaObjectRecord[] = [];
      let referencedReports: StoredReportItem[] = [];

      if (isPostgresDriverEnabled()) {
        try {
          const ctx = await getLegacyUploadAccessContextFromPg(legacyUrl, rawFileName);
          matchingMediaObjects = ctx.matchingMediaObjects;
          referencedReports = ctx.referencedReports;
        } catch (pgErr) {
          console.error('Legacy upload PG authorization query failed (fail-closed):', pgErr);
          sendNoStoreMediaJson(res, 503, {
            error: 'Gagal memverifikasi otorisasi berkas pada basis data.',
          });
          return;
        }
      } else {
        const snapshot = await loadDatabaseUnified();
        matchingMediaObjects = (snapshot.mediaObjects || []).filter(
          (m) =>
            m.blobPathname === rawFileName ||
            path.basename(m.blobPathname || '') === rawFileName ||
            rawFileName.startsWith(`${m.id}.`)
        );
        const mediaReportIds = new Set(
          matchingMediaObjects
            .map((m) => m.reportId)
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        );
        referencedReports = snapshot.reports.filter(
          (r) => mediaReportIds.has(r.id) || isLegacyUrlReferencedOnReport(r, legacyUrl)
        );
      }

      // Private mediaObjects stored on local disk (e.g., med-*) MUST NEVER bypass /api/media/:id auth
      if (matchingMediaObjects.length > 0 || rawFileName.startsWith('med-')) {
        const staffSession = await getValidAdminSession(req);
        const staffAllowed = Boolean(
          staffSession &&
            (!hasStaffPermission(staffSession.role, 'onlyAssignedReports') ||
              matchingMediaObjects.some((m) => m.uploadedBy && m.uploadedBy === staffSession.staffId) ||
              referencedReports.some((r) => isReportAssignedToStaff(r, staffSession)))
        );
        if (!staffAllowed) {
          sendNoStoreMediaJson(res, 403, {
            error: 'Akses langsung ke berkas media privat ditolak. Gunakan endpoint terotorisasi.',
          });
          return;
        }
      } else {
        // Legacy /uploads/<file> (non-mediaObject): allowed publicly ONLY if ALL referencing reports
        // are active (non-rejected/non-quarantined) and NOT relying on ephemeral Vercel /tmp JSON.
        const hasAnyRejectedOrQuarantined = referencedReports.some((r) =>
          isReportQuarantinedOrRejected(r)
        );
        const isPublicLegacyPhoto = Boolean(
          !isUsingEphemeralVercelTmpStorage() &&
            referencedReports.length > 0 &&
            !hasAnyRejectedOrQuarantined
        );

        if (!isPublicLegacyPhoto) {
          const staffSession = await getValidAdminSession(req);
          const staffAllowed = Boolean(
            staffSession &&
              (!hasStaffPermission(staffSession.role, 'onlyAssignedReports') ||
                referencedReports.some((r) => isReportAssignedToStaff(r, staffSession)))
          );
          if (!staffAllowed) {
            sendNoStoreMediaJson(res, 403, {
              error: 'Akses berkas ditolak. Berkas bersifat privat atau tidak terhubung ke laporan publik.',
            });
            return;
          }
        }
      }

      if (!fs.existsSync(resolvedFilePath) || !fs.statSync(resolvedFilePath).isFile()) {
        sendNoStoreMediaJson(res, 404, { error: 'Berkas unggahan tidak ditemukan.' });
        return;
      }

      const ext = path.extname(rawFileName).toLowerCase();
      const mimeByExt: Record<string, string> = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
      };
      const contentType = mimeByExt[ext] || 'application/octet-stream';
      const fileBuf = fs.readFileSync(resolvedFilePath);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(fileBuf.length));
      applyNoStoreMediaHeaders(res);
      res.status(200).end(fileBuf);
    } catch (err) {
      console.error('Legacy upload access error:', err);
      sendNoStoreMediaJson(res, 500, { error: 'Gagal memuat berkas unggahan.' });
    }
  });

  app.use('/uploads', (_req: Request, res: Response) => {
    sendNoStoreMediaJson(res, 403, { error: 'Akses direktori unggahan ditolak.' });
  });

  // SSE Clients for real-time updates
  const sseClients = new Set<Response>();

  const broadcastEvent = (eventName: string, payload: unknown) => {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(data);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  // Real-time SSE endpoint
  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestamp: new Date().toISOString() })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: heartbeat\n\n`);
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  const issueStaffSession = async (
    req: Request,
    res: Response,
    staffInfo: {
      staffId: string;
      username: string;
      fullName: string;
      role: StaffRole;
      department?: string;
      isPinSession?: boolean;
    }
  ): Promise<{ expiresAtMs: number; rawCsrfToken: string; user: StaffUser } | null> => {
    const now = Date.now();
    const rawSessionId = crypto.randomBytes(32).toString('hex');
    const rawCsrfToken = crypto.randomBytes(32).toString('hex');
    const expiresAtMs = now + SESSION_TTL_MS;

    const sessionRecord: StoredAdminSession = {
      sessionIdHash: hashSecretToken(rawSessionId),
      csrfTokenHash: hashSecretToken(rawCsrfToken),
      staffId: staffInfo.staffId,
      username: staffInfo.username,
      fullName: staffInfo.fullName,
      role: staffInfo.role,
      department: staffInfo.department,
      isPinSession: Boolean(staffInfo.isPinSession),
      createdAtMs: now,
      expiresAtMs,
    };

    adminSessions.set(sessionRecord.sessionIdHash, sessionRecord);
    try {
      if (isPostgresDriverEnabled()) {
        await upsertStaffSessionInPg({
          sessionIdHash: sessionRecord.sessionIdHash,
          csrfTokenHash: sessionRecord.csrfTokenHash,
          staffId: sessionRecord.staffId,
          username: sessionRecord.username,
          fullName: sessionRecord.fullName,
          role: sessionRecord.role,
          department: sessionRecord.department,
          isPinSession: sessionRecord.isPinSession,
          createdAtMs: sessionRecord.createdAtMs,
          expiresAtMs: sessionRecord.expiresAtMs,
        });
      } else {
        saveSessionsAtomic(adminSessions);
      }
    } catch (err) {
      console.error('Failed to persist admin session:', err);
      res.status(500).json({ error: 'Gagal membuat sesi petugas.' });
      return null;
    }

    res.setHeader(
      'Set-Cookie',
      buildAdminSessionCookieHeader(rawSessionId, isHttpsRequest(req), false)
    );
    return {
      expiresAtMs,
      rawCsrfToken,
      user: sessionToStaffUser(sessionRecord),
    };
  };

  // Setup status for initial admin configuration (supports PIN OR first-run Super Admin bootstrap)
  app.get('/api/admin/setup-status', async (_req: Request, res: Response) => {
    try {
      const currentDb = await loadDatabaseUnified();
      const pinConfigured = getConfiguredAdminPasscodes().length > 0;
      const staffCount = (currentDb.staffUsers || []).length;
      res.json({
        pinConfigured,
        staffCount,
        needsBootstrap: !pinConfigured && staffCount === 0,
      });
    } catch (err) {
      console.error('Setup status error:', err);
      res.status(500).json({ error: 'Gagal memeriksa status konfigurasi awal server.' });
    }
  });

  // One-time Super Admin bootstrap when neither PIN env nor any staff account exists yet
  app.post('/api/admin/bootstrap-super-admin', async (req: Request, res: Response) => {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: 'Origin permintaan tidak diizinkan.' });
      return;
    }
    const { username, fullName, password, department } = req.body as {
      username?: string;
      fullName?: string;
      password?: string;
      department?: string;
    };
    const cleanUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';
    const cleanFullName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      res.status(400).json({ error: 'Username harus 3-32 karakter (huruf kecil, angka, titik, garis bawah, atau strip).' });
      return;
    }
    if (cleanFullName.length < 2) {
      res.status(400).json({ error: 'Nama lengkap petugas minimal 2 karakter.' });
      return;
    }
    if (cleanPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
      return;
    }

    const outcome = await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const pinConfigured = getConfiguredAdminPasscodes().length > 0;
      if (pinConfigured || (currentDb.staffUsers || []).length > 0) {
        return { locked: true as const };
      }

      const nowIso = new Date().toISOString();
      const newAdmin: StoredStaffUser = {
        id: `stf-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
        username: cleanUsername,
        fullName: cleanFullName,
        role: 'SUPER_ADMIN',
        department: typeof department === 'string' && department.trim() ? department.trim() : 'Posko Kecamatan Ciputat',
        passwordHash: hashStaffPassword(cleanPassword),
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastLoginAt: nowIso,
      };
      currentDb.staffUsers = [newAdmin];
      appendAuditLog(currentDb, {
        actorId: newAdmin.id,
        actorName: newAdmin.fullName,
        actorRole: newAdmin.role,
        action: 'BOOTSTRAP_SUPER_ADMIN',
        targetType: 'staff',
        targetId: newAdmin.id,
        details: `Akun Super Admin pertama (${newAdmin.username}) dibuat melalui inisialisasi awal.`,
        ip: getClientIp(req),
      });
      await saveDatabaseUnified(currentDb);
      db = currentDb;
      return { locked: false as const, admin: newAdmin };
    });

    if (outcome.locked) {
      res.status(409).json({
        error: 'Inisialisasi awal Super Admin sudah terkunci karena autentikasi petugas telah dikonfigurasi.',
      });
      return;
    }

    const issued = await issueStaffSession(req, res, {
      staffId: outcome.admin.id,
      username: outcome.admin.username,
      fullName: outcome.admin.fullName,
      role: outcome.admin.role,
      department: outcome.admin.department,
      isPinSession: false,
    });
    if (!issued) return;

    res.status(201).json({
      authenticated: true,
      user: issued.user,
      expiresAt: new Date(issued.expiresAtMs).toISOString(),
      csrfToken: issued.rawCsrfToken,
      storageInfo: getStorageStatusInfo(),
    });
  });

  // Staff Authentication Endpoint (supports BOTH individual username/password AND legacy 6-digit PIN)
  app.post('/api/admin/login', async (req: Request, res: Response) => {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: 'Origin permintaan login tidak diizinkan.' });
      return;
    }

    const clientIp = getClientIp(req);
    const now = Date.now();
    const existingAttempt = loginAttempts.get(clientIp);

    if (existingAttempt && existingAttempt.lockedUntilMs > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existingAttempt.lockedUntilMs - now) / 1000)
      );
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: `Terlalu banyak percobaan login gagal. Tunggu ${retryAfterSeconds} detik sebelum mencoba lagi.`,
        retryAfterSeconds,
      });
      return;
    }

    const recordLoginFailure = (messagePrefix: string) => {
      let failures = 1;
      let windowStartMs = now;
      if (existingAttempt && now - existingAttempt.windowStartMs <= LOGIN_WINDOW_MS) {
        failures = existingAttempt.failures + 1;
        windowStartMs = existingAttempt.windowStartMs;
      }

      if (failures >= LOGIN_MAX_FAILURES) {
        const lockedUntilMs = now + LOGIN_LOCKOUT_MS;
        loginAttempts.set(clientIp, { failures, windowStartMs, lockedUntilMs });
        const retryAfterSeconds = Math.ceil(LOGIN_LOCKOUT_MS / 1000);
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error: `Terlalu banyak percobaan login gagal. Sistem dikunci selama ${retryAfterSeconds} detik.`,
          retryAfterSeconds,
        });
        return;
      }

      loginAttempts.set(clientIp, { failures, windowStartMs, lockedUntilMs: 0 });
      const remainingAttempts = LOGIN_MAX_FAILURES - failures;
      res.status(401).json({
        error: `${messagePrefix} (${remainingAttempts} kesempatan tersisa).`,
        remainingAttempts,
      });
    };

    const body = req.body as { passcode?: unknown; username?: unknown; password?: unknown };
    const usernameInput = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const passwordInput = typeof body?.password === 'string' ? body.password : '';
    const passcodeInput = typeof body?.passcode === 'string' ? body.passcode.trim() : '';

    // Mode 1: Individual Staff Account Login (username + password)
    if (usernameInput || passwordInput) {
      if (!usernameInput || !passwordInput) {
        res.status(400).json({ error: 'Username dan kata sandi petugas wajib diisi.' });
        return;
      }

      const currentDb = await loadDatabaseUnified();
      const matchedUser = (currentDb.staffUsers || []).find(
        (u) => u.username.toLowerCase() === usernameInput
      );

      if (!matchedUser || !verifyStaffPassword(passwordInput, matchedUser.passwordHash)) {
        recordLoginFailure('Username atau kata sandi petugas tidak valid');
        return;
      }

      if (!matchedUser.isActive) {
        res.status(403).json({
          error: 'Akun petugas ini sedang dinonaktifkan. Hubungi Super Admin Posko CiGap.',
        });
        return;
      }

      loginAttempts.delete(clientIp);
      await withDatabaseWriteLock(async () => {
        const latestDb = await loadDatabaseUnified();
        const uIdx = (latestDb.staffUsers || []).findIndex((u) => u.id === matchedUser.id);
        if (uIdx !== -1 && latestDb.staffUsers) {
          latestDb.staffUsers[uIdx].lastLoginAt = new Date().toISOString();
        }
        appendAuditLog(latestDb, {
          actorId: matchedUser.id,
          actorName: matchedUser.fullName,
          actorRole: matchedUser.role,
          action: 'STAFF_LOGIN',
          targetType: 'session',
          targetId: matchedUser.id,
          details: `Login akun petugas ${matchedUser.username} (${matchedUser.role}).`,
          ip: clientIp,
        });
        await saveDatabaseUnified(latestDb);
        db = latestDb;
      });

      const issued = await issueStaffSession(req, res, {
        staffId: matchedUser.id,
        username: matchedUser.username,
        fullName: matchedUser.fullName,
        role: matchedUser.role,
        department: matchedUser.department,
        isPinSession: false,
      });
      if (!issued) return;

      res.json({
        authenticated: true,
        user: issued.user,
        expiresAt: new Date(issued.expiresAtMs).toISOString(),
        csrfToken: issued.rawCsrfToken,
        storageInfo: getStorageStatusInfo(),
      });
      return;
    }

    // Mode 2: Backwards-compatible 6-digit PIN login (SUPER_ADMIN)
    const verification = verifyAdminPasscode(passcodeInput);
    if (!verification.configured) {
      console.error('Admin login rejected: CIGAP_ADMIN_PASSCODE environment variable is not configured.');
      res.status(503).json({
        error: 'Layanan login PIN belum dikonfigurasi pada server (CIGAP_ADMIN_PASSCODE belum diset). Gunakan login Akun Petugas.',
      });
      return;
    }

    if (!/^\d{6}$/.test(passcodeInput)) {
      res.status(400).json({
        error: 'Format PIN petugas harus berupa 6 digit angka.',
      });
      return;
    }

    if (!verification.valid) {
      recordLoginFailure('PIN petugas tidak valid');
      return;
    }

    loginAttempts.delete(clientIp);
    await withDatabaseWriteLock(async () => {
      const latestDb = await loadDatabaseUnified();
      appendAuditLog(latestDb, {
        actorId: 'pin-super-admin',
        actorName: 'Koordinator Posko (PIN)',
        actorRole: 'SUPER_ADMIN',
        action: 'STAFF_LOGIN_PIN',
        targetType: 'session',
        targetId: 'pin-super-admin',
        details: 'Login petugas melalui PIN Posko 6 digit (SUPER_ADMIN).',
        ip: clientIp,
      });
      await saveDatabaseUnified(latestDb);
      db = latestDb;
    });

    const issued = await issueStaffSession(req, res, {
      staffId: 'pin-super-admin',
      username: 'posko-pin',
      fullName: 'Koordinator Posko (PIN)',
      role: 'SUPER_ADMIN',
      department: 'Posko Kecamatan Ciputat',
      isPinSession: true,
    });
    if (!issued) return;

    res.json({
      authenticated: true,
      user: issued.user,
      expiresAt: new Date(issued.expiresAtMs).toISOString(),
      csrfToken: issued.rawCsrfToken,
      storageInfo: getStorageStatusInfo(),
    });
  });

  app.get('/api/admin/session', async (req: Request, res: Response) => {
    const session = await getValidAdminSession(req);
    if (!session) {
      const cookies = parseCookies(req);
      if (cookies[ADMIN_SESSION_COOKIE]) {
        res.setHeader(
          'Set-Cookie',
          buildAdminSessionCookieHeader('', isHttpsRequest(req), true)
        );
      }
      res.json({ authenticated: false });
      return;
    }

    // Rotate CSRF token on session check so reloads receive a fresh in-memory CSRF token
    const freshCsrfToken = crypto.randomBytes(32).toString('hex');
    session.csrfTokenHash = hashSecretToken(freshCsrfToken);
    adminSessions.set(session.sessionIdHash, session);
    try {
      if (isPostgresDriverEnabled()) {
        await upsertStaffSessionInPg({
          sessionIdHash: session.sessionIdHash,
          csrfTokenHash: session.csrfTokenHash,
          staffId: session.staffId,
          username: session.username,
          fullName: session.fullName,
          role: session.role,
          department: session.department,
          isPinSession: session.isPinSession,
          createdAtMs: session.createdAtMs,
          expiresAtMs: session.expiresAtMs,
        });
      } else {
        saveSessionsAtomic(adminSessions);
      }
    } catch {
      // keep in-memory session active even if persistence sync warns
    }

    res.json({
      authenticated: true,
      user: sessionToStaffUser(session),
      expiresAt: new Date(session.expiresAtMs).toISOString(),
      csrfToken: freshCsrfToken,
      storageInfo: getStorageStatusInfo(),
    });
  });

  app.post('/api/admin/logout', async (req: Request, res: Response) => {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: 'Origin permintaan logout tidak diizinkan.' });
      return;
    }

    const cookies = parseCookies(req);
    const rawSessionId = cookies[ADMIN_SESSION_COOKIE];
    const activeSession = await getValidAdminSession(req);

    if (activeSession) {
      const csrfHeader = req.header('x-csrf-token');
      if (
        typeof csrfHeader !== 'string' ||
        !csrfHeader.trim() ||
        !timingSafeMatchString(hashSecretToken(csrfHeader.trim()), activeSession.csrfTokenHash)
      ) {
        res.status(403).json({ error: 'Token keamanan CSRF logout tidak valid.' });
        return;
      }

      await withDatabaseWriteLock(async () => {
        const latestDb = await loadDatabaseUnified();
        appendAuditLog(latestDb, {
          actorId: activeSession.staffId,
          actorName: activeSession.fullName,
          actorRole: activeSession.role,
          action: 'STAFF_LOGOUT',
          targetType: 'session',
          targetId: activeSession.staffId,
          details: `Petugas ${activeSession.fullName} keluar dari sesi CiGap Posko.`,
          ip: getClientIp(req),
        });
        await saveDatabaseUnified(latestDb);
        db = latestDb;
      });
    }

    if (rawSessionId) {
      const sessionHash = hashSecretToken(rawSessionId);
      adminSessions.delete(sessionHash);
      try {
        if (isPostgresDriverEnabled()) {
          await deleteStaffSessionInPg(sessionHash);
        } else {
          saveSessionsAtomic(adminSessions);
        }
      } catch {
        // ignore cleanup error
      }
    }

    res.setHeader(
      'Set-Cookie',
      buildAdminSessionCookieHeader('', isHttpsRequest(req), true)
    );
    res.json({ ok: true });
  });

  // Helper to persist uploaded media metadata + audit log atomically in PG or JSON
  const persistUploadedMediaAndAudit = async (
    record: PgMediaObjectRecord,
    auditEntry: Omit<AuditLogEntry, 'id' | 'timestamp' | 'createdAtIso'>
  ): Promise<void> => {
    if (isPostgresDriverEnabled()) {
      await withPgLockedMutationTransaction(async (client) => {
        const snap = await loadSnapshotFromPostgres();
        const existingList = Array.isArray(snap.mediaObjects) ? [...snap.mediaObjects] : [];
        const idx = existingList.findIndex((m) => m.id === record.id);
        if (idx >= 0) {
          existingList[idx] = record;
        } else {
          existingList.push(record);
        }
        snap.mediaObjects = existingList;
        appendAuditLog(snap, auditEntry);
        await syncSnapshotToPostgresTx(client, snap);
        db = snap;
      });
      return;
    }
    await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const existingList = Array.isArray(currentDb.mediaObjects) ? [...currentDb.mediaObjects] : [];
      const idx = existingList.findIndex((m) => m.id === record.id);
      if (idx >= 0) {
        existingList[idx] = record;
      } else {
        existingList.push(record);
      }
      currentDb.mediaObjects = existingList;
      appendAuditLog(currentDb, auditEntry);
      await saveDatabaseUnified(currentDb);
      db = currentDb;
    });
  };

  const recordRejectedUploadAuditSafely = async (
    auditEntry: Omit<AuditLogEntry, 'id' | 'timestamp' | 'createdAtIso'>
  ): Promise<void> => {
    try {
      if (isPostgresDriverEnabled()) {
        await withPgLockedMutationTransaction(async (client) => {
          const snap = await loadSnapshotFromPostgres();
          appendAuditLog(snap, auditEntry);
          await syncSnapshotToPostgresTx(client, snap);
          db = snap;
        });
        return;
      }
      await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        appendAuditLog(currentDb, auditEntry);
        await saveDatabaseUnified(currentDb);
        db = currentDb;
      });
    } catch {
      // Never mask deterministic 400/413 validation error if audit recording warns
    }
  };

  const checkGuestUploadRateLimit = async (
    clientIp: string
  ): Promise<{ allowed: boolean; retryAfterSeconds: number }> => {
    const rawOverride = Number(process.env.CIGAP_UPLOAD_RATE_LIMIT_MAX || '');
    const maxAllowed =
      Number.isInteger(rawOverride) && rawOverride >= 1 && rawOverride <= 200
        ? rawOverride
        : UPLOAD_RATE_LIMIT_MAX;

    if (isPostgresDriverEnabled()) {
      const pgResult = await checkAndConsumePgRateLimit({
        rateKey: `upload_ip:${clientIp}`,
        windowMs: UPLOAD_RATE_LIMIT_WINDOW_MS,
        maxRequests: maxAllowed,
      });
      return {
        allowed: pgResult.allowed,
        retryAfterSeconds: Math.max(1, pgResult.retryAfterSeconds || 60),
      };
    }

    const nowMs = Date.now();
    const existing = uploadRateLimits.get(clientIp);
    if (!existing || nowMs - existing.windowStartMs >= UPLOAD_RATE_LIMIT_WINDOW_MS) {
      uploadRateLimits.set(clientIp, { count: 1, windowStartMs: nowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (existing.count >= maxAllowed) {
      const remainingMs = Math.max(1000, UPLOAD_RATE_LIMIT_WINDOW_MS - (nowMs - existing.windowStartMs));
      return { allowed: false, retryAfterSeconds: Math.ceil(remainingMs / 1000) };
    }
    existing.count += 1;
    uploadRateLimits.set(clientIp, existing);
    return { allowed: true, retryAfterSeconds: 0 };
  };

  // Upload image file for citizen report evidence (public guest reporting -> private storage + signed preview URL)
  app.post('/api/uploads', async (req: Request, res: Response) => {
    try {
      if (!isAllowedOrigin(req)) {
        res.status(403).json({ error: 'Origin permintaan unggahan foto tidak diizinkan.' });
        return;
      }

      const rateStatus = await checkGuestUploadRateLimit(getClientIp(req));
      if (!rateStatus.allowed) {
        res.setHeader('Retry-After', String(rateStatus.retryAfterSeconds));
        res.status(429).json({
          error:
            'Terlalu banyak permintaan unggahan foto dalam waktu singkat. Silakan tunggu beberapa menit sebelum mencoba lagi.',
        });
        return;
      }

      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ error: 'Payload unggahan foto tidak valid.' });
        return;
      }

      const {
        dataUrl,
        caption,
        originalFilename,
        fileName,
        declaredMimeType,
        mimeType,
      } = req.body as {
        dataUrl?: unknown;
        caption?: unknown;
        originalFilename?: unknown;
        fileName?: unknown;
        declaredMimeType?: unknown;
        mimeType?: unknown;
      };
      if (!dataUrl || typeof dataUrl !== 'string') {
        res.status(400).json({ error: 'Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.' });
        return;
      }
      if (caption !== undefined && typeof caption !== 'string') {
        res.status(400).json({ error: 'Keterangan foto (caption) harus berupa teks.' });
        return;
      }
      const rawFilename = originalFilename !== undefined ? originalFilename : fileName;
      if (rawFilename !== undefined && rawFilename !== null && typeof rawFilename !== 'string') {
        res.status(400).json({ error: 'Nama berkas foto harus berupa teks.' });
        return;
      }
      const rawDeclaredMime = declaredMimeType !== undefined ? declaredMimeType : mimeType;
      if (rawDeclaredMime !== undefined && rawDeclaredMime !== null && typeof rawDeclaredMime !== 'string') {
        res.status(400).json({ error: 'Tipe MIME berkas foto harus berupa teks.' });
        return;
      }
      const safeCaption = typeof caption === 'string' ? caption.trim().slice(0, 300) || undefined : undefined;
      const safeFilename = typeof rawFilename === 'string' ? rawFilename.trim().slice(0, 180) || null : null;
      const safeDeclaredMime =
        typeof rawDeclaredMime === 'string' ? rawDeclaredMime.trim().slice(0, 80) || null : null;

      let validated: ReturnType<typeof decodeAndValidateDataUrl>;
      try {
        validated = decodeAndValidateDataUrl(dataUrl, {
          originalFilename: safeFilename,
          declaredMimeType: safeDeclaredMime,
        });
      } catch (valErr) {
        const statusCode = valErr instanceof MediaValidationError ? valErr.statusCode : 400;
        const valMeta = valErr instanceof MediaValidationError ? valErr.validation : undefined;
        const rejectMsg =
          valErr instanceof Error
            ? valErr.message
            : 'Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.';
        await recordRejectedUploadAuditSafely({
          actorId: 'citizen-guest',
          actorName: 'Warga (Unggahan Bukti)',
          actorRole: 'SYSTEM',
          action: 'PHOTO_VALIDATION_REJECTED',
          targetType: 'media',
          details: `Unggahan foto bukti ditolak oleh validasi teknis backend.`,
          reason: rejectMsg,
          metadata: {
            kind: 'bukti_pelapor',
            validationStatus: 'invalid',
            detectedMime: valMeta?.detectedMime ?? null,
            declaredMime: valMeta?.declaredMime ?? null,
            extension: valMeta?.declaredExtension ?? valMeta?.ext ?? null,
            sizeBytes: valMeta?.sizeBytes ?? null,
            exifStatus: valMeta?.exifStatus ?? 'absent',
          },
          ip: getClientIp(req),
        });
        res.status(statusCode).json({
          error: rejectMsg,
          code: 'PHOTO_VALIDATION_REJECTED',
          validationStatus: 'invalid',
          validation: valMeta,
        });
        return;
      }

      const stored = await storePrivateMediaBuffer({
        buffer: validated.buffer,
        mimeType: validated.mimeType,
        ext: validated.ext,
        sha256: validated.sha256,
        kind: 'bukti_pelapor',
        prefix: 'citizen-evidence',
        uploadsDir: getUploadsDir(),
        uploadedBy: 'citizen-guest',
        validation: validated.validation,
      });

      const auditAction =
        validated.status === 'needs_review'
          ? 'PHOTO_VALIDATION_NEEDS_REVIEW'
          : 'PHOTO_VALIDATION_PASSED';

      try {
        await persistUploadedMediaAndAudit(stored.record, {
          actorId: 'citizen-guest',
          actorName: 'Warga (Unggahan Bukti)',
          actorRole: 'SYSTEM',
          action: auditAction,
          targetType: 'media',
          targetId: stored.record.id,
          details:
            validated.status === 'needs_review'
              ? `Foto ${stored.record.id} lolos validasi teknis dasar dan ditandai perlu pemeriksaan petugas.`
              : `Foto ${stored.record.id} lolos validasi teknis (${validated.mimeType}, ${validated.validation.width ?? '?'}x${validated.validation.height ?? '?'}).`,
          reason: validated.validation.userMessage,
          metadata: {
            mediaId: stored.record.id,
            kind: 'bukti_pelapor',
            validationStatus: validated.status,
            detectedMime: validated.mimeType,
            width: validated.validation.width,
            height: validated.validation.height,
            sizeBytes: validated.validation.sizeBytes,
            exifStatus: validated.validation.exifStatus,
            exifStripped: validated.validation.exifStripped,
          },
          ip: getClientIp(req),
        });
      } catch (metaErr) {
        // Prevent half-written/orphaned object if metadata or audit persistence fails
        await deletePrivateMediaObject(stored.record, getUploadsDir(), {
          maxRetries: 1,
          retryDelayMs: 50,
        }).catch(() => {});
        console.error('Upload metadata persistence error:', metaErr);
        res.status(503).json({
          error: 'Gagal menyimpan metadata foto ke server. Unggahan dibatalkan, silakan coba kembali.',
        });
        return;
      }

      res.status(201).json({
        id: stored.record.id,
        url: stored.proxyUrl,
        caption: safeCaption,
        uploadedAt: formatWibNow(),
        storageProvider: stored.record.storageProvider,
        isPrivate: true,
        validationStatus: validated.status,
        validation: validated.validation,
      });
    } catch (err) {
      if (err instanceof MediaValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (err instanceof MediaStorageUnavailableError) {
        res.status(503).json({ error: err.message });
        return;
      }
      console.error('Upload error:', err);
      res.status(503).json({
        error: 'Layanan penyimpanan foto bukti sedang tidak tersedia. Silakan coba kembali.',
      });
    }
  });

  // Upload image file for officer resolution/edit evidence (staff RBAC + assigned-scope protected -> private storage)
  app.post(
    '/api/admin/uploads',
    requireStaffAuth('canUploadFieldPhoto'),
    async (req: Request, res: Response) => {
      try {
        const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
          res.status(400).json({ error: 'Payload unggahan foto petugas tidak valid.' });
          return;
        }
        const {
          dataUrl,
          caption,
          reportId,
          originalFilename,
          fileName,
          declaredMimeType,
          mimeType,
        } = req.body as {
          dataUrl?: unknown;
          caption?: unknown;
          reportId?: unknown;
          originalFilename?: unknown;
          fileName?: unknown;
          declaredMimeType?: unknown;
          mimeType?: unknown;
        };
        if (!dataUrl || typeof dataUrl !== 'string') {
          res.status(400).json({ error: 'Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.' });
          return;
        }
        if (caption !== undefined && typeof caption !== 'string') {
          res.status(400).json({ error: 'Keterangan foto harus berupa teks.' });
          return;
        }
        if (reportId !== undefined && reportId !== null && typeof reportId !== 'string') {
          res.status(400).json({ error: 'ID laporan tidak valid.' });
          return;
        }
        const rawFilename = originalFilename !== undefined ? originalFilename : fileName;
        if (rawFilename !== undefined && rawFilename !== null && typeof rawFilename !== 'string') {
          res.status(400).json({ error: 'Nama berkas foto harus berupa teks.' });
          return;
        }
        const rawDeclaredMime = declaredMimeType !== undefined ? declaredMimeType : mimeType;
        if (rawDeclaredMime !== undefined && rawDeclaredMime !== null && typeof rawDeclaredMime !== 'string') {
          res.status(400).json({ error: 'Tipe MIME berkas foto harus berupa teks.' });
          return;
        }
        const safeCaption =
          typeof caption === 'string' ? caption.trim().slice(0, 300) || undefined : undefined;
        const normalizedReportId =
          typeof reportId === 'string' && reportId.trim() ? reportId.trim() : null;
        const safeFilename = typeof rawFilename === 'string' ? rawFilename.trim().slice(0, 180) || null : null;
        const safeDeclaredMime =
          typeof rawDeclaredMime === 'string' ? rawDeclaredMime.trim().slice(0, 80) || null : null;

        // PETUGAS_LAPANGAN (onlyAssignedReports) MUST target a report explicitly assigned to them
        if (hasStaffPermission(session.role, 'onlyAssignedReports') && !normalizedReportId) {
          res.status(400).json({
            error: 'Nomor tiket laporan wajib disertakan saat petugas lapangan mengunggah foto hasil.',
          });
          return;
        }

        if (normalizedReportId) {
          const currentDb = await loadDatabaseUnified();
          const targetReport = currentDb.reports.find((r) => r.id === normalizedReportId);
          if (!targetReport) {
            res.status(404).json({ error: `Laporan #${normalizedReportId} tidak ditemukan.` });
            return;
          }
          if (
            hasStaffPermission(session.role, 'onlyAssignedReports') &&
            !isReportAssignedToStaff(targetReport, session)
          ) {
            res.status(403).json({
              error:
                'Akses ditolak. Petugas lapangan hanya dapat mengunggah foto pada laporan yang ditugaskan kepada Anda.',
            });
            return;
          }
        }

        let validated: ReturnType<typeof decodeAndValidateDataUrl>;
        try {
          validated = decodeAndValidateDataUrl(dataUrl, {
            originalFilename: safeFilename,
            declaredMimeType: safeDeclaredMime,
          });
        } catch (valErr) {
          const statusCode = valErr instanceof MediaValidationError ? valErr.statusCode : 400;
          const valMeta = valErr instanceof MediaValidationError ? valErr.validation : undefined;
          const rejectMsg =
            valErr instanceof Error
              ? valErr.message
              : 'Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.';
          await recordRejectedUploadAuditSafely({
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: 'PHOTO_VALIDATION_REJECTED',
            targetType: 'media',
            targetId: normalizedReportId || undefined,
            details: `Unggahan foto petugas ditolak oleh validasi teknis backend.`,
            reason: rejectMsg,
            metadata: {
              kind: 'hasil_penanganan',
              reportId: normalizedReportId,
              validationStatus: 'invalid',
              detectedMime: valMeta?.detectedMime ?? null,
              declaredMime: valMeta?.declaredMime ?? null,
              extension: valMeta?.declaredExtension ?? valMeta?.ext ?? null,
              sizeBytes: valMeta?.sizeBytes ?? null,
              exifStatus: valMeta?.exifStatus ?? 'absent',
            },
            ip: getClientIp(req),
          });
          res.status(statusCode).json({
            error: rejectMsg,
            code: 'PHOTO_VALIDATION_REJECTED',
            validationStatus: 'invalid',
            validation: valMeta,
          });
          return;
        }

        const stored = await storePrivateMediaBuffer({
          buffer: validated.buffer,
          mimeType: validated.mimeType,
          ext: validated.ext,
          sha256: validated.sha256,
          kind: 'hasil_penanganan',
          prefix: 'officer-resolved',
          uploadsDir: getUploadsDir(),
          reportId: normalizedReportId,
          uploadedBy: session.staffId || 'staff',
          validation: validated.validation,
        });

        // Once bound to a specific report, revoke preview token immediately and return clean internal path
        if (normalizedReportId) {
          stored.record.accessTokenHash = null;
        }

        const auditAction =
          validated.status === 'needs_review'
            ? 'PHOTO_VALIDATION_NEEDS_REVIEW'
            : 'PHOTO_VALIDATION_PASSED';

        try {
          await persistUploadedMediaAndAudit(stored.record, {
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: auditAction,
            targetType: 'media',
            targetId: stored.record.id,
            details: `Foto penanganan petugas ${stored.record.id} lolos validasi teknis (${validated.status}).`,
            reason: validated.validation.userMessage,
            metadata: {
              mediaId: stored.record.id,
              reportId: normalizedReportId,
              kind: 'hasil_penanganan',
              validationStatus: validated.status,
              detectedMime: validated.mimeType,
              width: validated.validation.width,
              height: validated.validation.height,
              sizeBytes: validated.validation.sizeBytes,
              exifStatus: validated.validation.exifStatus,
              exifStripped: validated.validation.exifStripped,
            },
            ip: getClientIp(req),
          });
        } catch (metaErr) {
          await deletePrivateMediaObject(stored.record, getUploadsDir(), {
            maxRetries: 1,
            retryDelayMs: 50,
          }).catch(() => {});
          console.error('Admin upload metadata persistence error:', metaErr);
          res.status(503).json({
            error: 'Gagal menyimpan metadata foto petugas. Unggahan dibatalkan.',
          });
          return;
        }

        res.status(201).json({
          id: stored.record.id,
          url: normalizedReportId ? `/api/media/${stored.record.id}` : stored.proxyUrl,
          caption: safeCaption,
          uploadedAt: formatWibNow(),
          storageProvider: stored.record.storageProvider,
          isPrivate: true,
          validationStatus: validated.status,
          validation: validated.validation,
        });
      } catch (err) {
        if (err instanceof MediaValidationError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        if (err instanceof MediaStorageUnavailableError) {
          res.status(503).json({ error: err.message });
          return;
        }
        console.error('Admin upload error:', err);
        res.status(503).json({ error: 'Layanan penyimpanan foto hasil petugas sedang tidak tersedia.' });
      }
    }
  );

  // Authorized backend media proxy for private Vercel Blob / S3 / local disk photos
  // Enforces fail-closed relational authorization:
  // 1. Direct relational PostgreSQL query across media_objects, laporan_foto, laporan, and laporan_timeline.
  // 2. Staff RBAC check.
  // 3. Report status & quarantine check across ALL referencing reports BEFORE any preview token check.
  // 4. Short-lived (<= 30m) preview token (?t=) valid ONLY while strictly unlinked to any report.
  // 5. Strict no-store cache headers (browser + CDN + Vercel Edge) and no ETag.
  app.get('/api/media/:mediaId', async (req: Request, res: Response) => {
    applyNoStoreMediaHeaders(res);
    const mediaId = typeof req.params.mediaId === 'string' ? req.params.mediaId.trim() : '';
    if (!/^med-[a-zA-Z0-9_-]{4,64}$/.test(mediaId)) {
      sendNoStoreMediaJson(res, 400, { error: 'ID media tidak valid.' });
      return;
    }

    try {
      let record: PgMediaObjectRecord | null = null;
      let linkedReports: StoredReportItem[] = [];

      if (isPostgresDriverEnabled()) {
        try {
          const ctx = await getMediaAccessContextFromPg(mediaId);
          record = ctx.record;
          linkedReports = ctx.linkedReports;
        } catch (pgErr) {
          console.error('Media proxy PG authorization query failed (fail-closed):', pgErr);
          sendNoStoreMediaJson(res, 503, {
            error: 'Gagal memverifikasi otorisasi media pada basis data.',
          });
          return;
        }
      } else {
        const snapshot = await loadDatabaseUnified();
        record = (snapshot.mediaObjects || []).find((m) => m.id === mediaId) || null;
        if (record) {
          const ownerReportId = record.reportId?.trim() || null;
          linkedReports = snapshot.reports.filter(
            (r) =>
              (ownerReportId !== null && r.id === ownerReportId) ||
              isMediaIdReferencedOnReport(r, mediaId)
          );
        }
      }

      if (!record) {
        sendNoStoreMediaJson(res, 404, { error: 'Media tidak ditemukan.' });
        return;
      }

      let authorized = false;
      const staffSession = await getValidAdminSession(req);

      if (staffSession) {
        if (!hasStaffPermission(staffSession.role, 'onlyAssignedReports')) {
          authorized = true;
        } else if (record.uploadedBy && record.uploadedBy === staffSession.staffId) {
          authorized = true;
        } else if (linkedReports.some((rep) => isReportAssignedToStaff(rep, staffSession))) {
          authorized = true;
        }
      }

      // Always evaluate ALL linked report statuses BEFORE evaluating preview token (?t=)
      const visibility = classifyMediaVisibility(record, linkedReports);
      const isLinkedToAnyReport = Boolean(
        (record.reportId && record.reportId.trim()) || linkedReports.length > 0
      );

      if (!authorized) {
        if (!isLinkedToAnyReport && visibility.classification === 'private_unlinked') {
          // Preview token (?t=) is valid ONLY for unlinked pre-submit uploads within 30 minutes
          const previewToken = typeof req.query.t === 'string' ? req.query.t.trim() : '';
          const hasValidUnlinkedPreviewToken = Boolean(
            previewToken &&
              record.accessTokenHash &&
              isPreviewTokenWithinTtl(record.createdAt) &&
              timingSafeHexEquals(
                crypto.createHash('sha256').update(previewToken, 'utf8').digest('hex'),
                record.accessTokenHash
              )
          );
          if (hasValidUnlinkedPreviewToken) {
            authorized = true;
          }
        } else if (visibility.isPubliclyAccessible && !isUsingEphemeralVercelTmpStorage()) {
          authorized = true;
        }
      }

      if (!authorized) {
        sendNoStoreMediaJson(res, 403, {
          error: 'Akses media ditolak. Media ini bersifat privat atau berada pada laporan terkarantina.',
        });
        return;
      }

      const loaded = await readPrivateMediaObject(record, getUploadsDir());
      if (!loaded) {
        sendNoStoreMediaJson(res, 404, { error: 'Berkas media tidak ditemukan pada penyimpanan privat.' });
        return;
      }

      res.setHeader('Content-Type', loaded.mimeType);
      res.setHeader('Content-Length', String(loaded.buffer.length));
      applyNoStoreMediaHeaders(res);
      res.status(200).end(loaded.buffer);
    } catch (err) {
      if (err instanceof MediaStorageUnavailableError) {
        sendNoStoreMediaJson(res, 503, { error: err.message });
        return;
      }
      console.error('Media proxy error:', err);
      sendNoStoreMediaJson(res, 500, { error: 'Gagal memuat media dari penyimpanan privat.' });
    }
  });

  // Reverse geocoding proxy for Kecamatan Ciputat map picker (strictly bounded, cached & rate-limited)
  const reverseGeocodeCache = new Map<
    string,
    { roadName: string | null; areaName: string | null; formattedAddress: string | null; expiresAt: number }
  >();
  const reverseGeocodeRateMap = new Map<string, { count: number; windowStartMs: number }>();

  app.get('/api/geo/reverse', async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'Koordinat lat/lng tidak valid.' });
      return;
    }

    const boundaryCheck = validateCiputatCoordinate(lat, lng);

    // Restrict upstream geocoding calls to Ciputat buffered bounds to avoid abuse
    if (!isWithinBufferedMapBounds(lat, lng)) {
      res.json({
        roadName: null,
        areaName: null,
        formattedAddress: null,
        source: 'fallback',
        boundaryCheck,
      });
      return;
    }

    const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const now = Date.now();
    const cached = reverseGeocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res.json({
        roadName: cached.roadName,
        areaName: cached.areaName,
        formattedAddress: cached.formattedAddress,
        source: 'nominatim',
        boundaryCheck,
      });
      return;
    }

    const clientIp = getClientIp(req);
    const rate = reverseGeocodeRateMap.get(clientIp);
    if (rate && now - rate.windowStartMs <= 60_000) {
      if (rate.count >= 45) {
        res.json({
          roadName: null,
          areaName: boundaryCheck.kelurahan ? `Kel. ${boundaryCheck.kelurahan}` : null,
          formattedAddress: null,
          source: 'fallback',
          boundaryCheck,
        });
        return;
      }
      rate.count += 1;
    } else {
      reverseGeocodeRateMap.set(clientIp, { count: 1, windowStartMs: now });
    }

    try {
      const upstreamUrl = new URL('https://nominatim.openstreetmap.org/reverse');
      upstreamUrl.searchParams.set('format', 'jsonv2');
      upstreamUrl.searchParams.set('lat', lat.toFixed(6));
      upstreamUrl.searchParams.set('lon', lng.toFixed(6));
      upstreamUrl.searchParams.set('zoom', '18');
      upstreamUrl.searchParams.set('addressdetails', '1');
      upstreamUrl.searchParams.set('accept-language', 'id');

      const upstreamRes = await fetch(upstreamUrl.toString(), {
        headers: {
          'User-Agent': 'CiGap-Ciputat-Sigap/1.0 (Pemerintah Kecamatan Ciputat)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      });

      if (!upstreamRes.ok) {
        throw new Error(`Upstream HTTP ${upstreamRes.status}`);
      }

      const payload = (await upstreamRes.json()) as {
        display_name?: string;
        address?: Record<string, string | undefined>;
      };

      const addr = payload.address || {};
      const roadName =
        addr.road ||
        addr.pedestrian ||
        addr.residential ||
        addr.footway ||
        addr.path ||
        addr.amenity ||
        addr.building ||
        null;
      const areaName =
        addr.suburb || addr.village || addr.neighbourhood || addr.quarter || addr.city_district || null;
      const formattedParts = [roadName, areaName].filter(Boolean);
      const formattedAddress =
        formattedParts.length > 0
          ? formattedParts.join(', ')
          : typeof payload.display_name === 'string'
          ? payload.display_name.split(',').slice(0, 2).join(', ').trim()
          : null;

      if (reverseGeocodeCache.size > 500) {
        reverseGeocodeCache.clear();
      }
      reverseGeocodeCache.set(cacheKey, {
        roadName,
        areaName,
        formattedAddress,
        expiresAt: now + 10 * 60 * 1000,
      });

      res.json({
        roadName,
        areaName,
        formattedAddress,
        source: 'nominatim',
        boundaryCheck,
      });
    } catch {
      res.json({
        roadName: null,
        areaName: boundaryCheck.kelurahan ? `Kel. ${boundaryCheck.kelurahan}` : null,
        formattedAddress: null,
        source: 'fallback',
        boundaryCheck,
      });
    }
  });

  // List all published reports + public notifications (strict allowlist, excludes quarantined/rejected)
  app.get('/api/reports', async (req: Request, res: Response) => {
    try {
      db = await loadDatabaseUnified();
      const supporterHash = getOrCreateSupporterHash(req, res);
      const supportedIds = getSupportedReportIdSet(db.supports, supporterHash);
      const allowedOrigins = getAllowedOrigins(req);
      const publicReports = db.reports
        .filter((r) => !isReportQuarantinedOrRejected(r))
        .map((r) =>
          sanitizePublicReport(r, {
            hasSupported: supportedIds.has(r.id),
            allowedOrigins,
            allReports: db.reports,
          })
        );
      res.json({
        reports: publicReports,
        notifications: filterPublicNotifications(db.notifications, db.reports),
        updatedAt: db.updatedAt,
      });
    } catch (err) {
      console.error('List reports error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar laporan dari basis data.' });
    }
  });

  // Get single published report by ID (strict allowlist; quarantined/rejected reports are hidden from public)
  app.get('/api/reports/:id', async (req: Request, res: Response) => {
    try {
      db = await loadDatabaseUnified();
      const report = db.reports.find((r) => r.id === req.params.id);
      if (!report || isReportQuarantinedOrRejected(report)) {
        res.status(404).json({ error: `Laporan #${req.params.id} tidak ditemukan.` });
        return;
      }
      const supporterHash = getOrCreateSupporterHash(req, res);
      const supportedIds = getSupportedReportIdSet(db.supports, supporterHash);
      const reportNotifications = db.notifications.filter((n) => n.reportId === report.id);
      res.json({
        report: sanitizePublicReport(report, {
          hasSupported: supportedIds.has(report.id),
          allowedOrigins: getAllowedOrigins(req),
          allReports: db.reports,
        }),
        notifications: reportNotifications,
      });
    } catch (err) {
      console.error('Get report error:', err);
      res.status(500).json({ error: 'Gagal memuat rincian laporan.' });
    }
  });

  // Secret tracking token lookup for Guest Reporting (rate-limited, timing-safe, citizen-safe output)
  app.get('/api/tracking/lookup', async (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const now = Date.now();
    const rate = trackingRateLimits.get(clientIp);
    if (rate && now - rate.windowStartMs <= TRACKING_RATE_LIMIT_WINDOW_MS) {
      if (rate.count >= TRACKING_RATE_LIMIT_MAX) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((TRACKING_RATE_LIMIT_WINDOW_MS - (now - rate.windowStartMs)) / 1000)
        );
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error: 'Terlalu banyak percobaan pelacakan. Silakan coba beberapa saat lagi.',
          retryAfterSeconds,
        });
        return;
      }
      rate.count += 1;
      trackingRateLimits.set(clientIp, rate);
    } else {
      trackingRateLimits.set(clientIp, { count: 1, windowStartMs: now });
    }

    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket.trim().toUpperCase() : '';
    const token = typeof req.query.token === 'string' ? req.query.token.trim().toUpperCase() : '';

    if (!ticket || !token) {
      res.status(400).json({ error: 'Nomor tiket dan token pelacakan rahasia wajib diisi.' });
      return;
    }

    const currentDb = await loadDatabaseUnified();
    const report = currentDb.reports.find((r) => r.id.toUpperCase() === ticket);
    if (!report || !report.trackingTokenHash) {
      res.status(404).json({ error: 'Kombinasi nomor tiket dan token pelacakan tidak ditemukan.' });
      return;
    }

    const candidateHash = hashSecretToken(token);
    if (!timingSafeMatchString(candidateHash, report.trackingTokenHash)) {
      res.status(403).json({ error: 'Token pelacakan rahasia tidak cocok dengan nomor tiket tersebut.' });
      return;
    }

    const safeNotifications = currentDb.notifications
      .filter((n) => n.reportId === report.id)
      .map((n) =>
        n.status === 'ditolak'
          ? {
              ...n,
              message:
                buildSafePublicRejectionSummary(report) ||
                'Laporan tidak dapat diproses lebih lanjut setelah pemeriksaan petugas.',
            }
          : n
      );

    res.json({
      verifiedByToken: true,
      report: sanitizeTrackingReport(report, {
        allowedOrigins: getAllowedOrigins(req),
        allReports: currentDb.reports,
      }),
      notifications: safeNotifications,
    });
  });

  // Helper: check whether a report is overdue past estimatedCompletionDate or flagged delayed
  const isReportOverdue = (r: StoredReportItem): boolean => {
    if (r.status === 'selesai' || r.status === 'ditolak') return false;
    if (r.isDelayed) return true;
    if (r.estimatedCompletionDate) {
      const estMs = Date.parse(`${r.estimatedCompletionDate}T23:59:59+07:00`);
      if (Number.isFinite(estMs) && estMs < Date.now()) return true;
    }
    return false;
  };

  // Helper: check if a report is assigned to a specific field officer
  const isReportAssignedToStaff = (r: StoredReportItem, session: StoredAdminSession): boolean => {
    if (r.assignedStaffId && r.assignedStaffId === session.staffId) return true;
    if (
      !r.assignedStaffId &&
      r.officerName &&
      session.fullName &&
      r.officerName.trim().toLowerCase() === session.fullName.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  };

  const getScopedReportsForSession = (
    database: CigapDatabase,
    session: StoredAdminSession
  ): StoredReportItem[] => {
    if (hasStaffPermission(session.role, 'onlyAssignedReports')) {
      return database.reports.filter((r) => isReportAssignedToStaff(r, session));
    }
    return database.reports;
  };

  // Staff Operational Dashboard Summary (real backend aggregations, role-scoped)
  app.get('/api/admin/dashboard/summary', requireStaffAuth('canViewDashboard'), async (req: Request, res: Response) => {
    const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
    const currentDb = await loadDatabaseUnified();
    const scopedReports = getScopedReportsForSession(currentDb, session);

    const counts = {
      total: scopedReports.length,
      baru: scopedReports.filter((r) => r.status === 'diterima').length,
      menungguVerifikasi: scopedReports.filter(
        (r) => r.status === 'diterima' || r.status === 'diverifikasi' || r.status === 'dalam_peninjauan'
      ).length,
      disposisiDinas: scopedReports.filter((r) => r.status === 'diteruskan_ke_dinas').length,
      dalamPenanganan: scopedReports.filter((r) => r.status === 'tindak_lanjut').length,
      menungguTindakLanjut: scopedReports.filter((r) => r.status === 'menunggu_tindak_lanjut').length,
      terlambat: scopedReports.filter(isReportOverdue).length,
      selesai: scopedReports.filter((r) => r.status === 'selesai').length,
      karantina: scopedReports.filter((r) => r.status === 'ditolak' || r.verification?.isSuspectedFake).length,
      unreadNotifications: currentDb.notifications.filter((n) => !n.isRead).length,
      totalPelaporTerdaftar: hasStaffPermission(session.role, 'canViewReporters')
        ? (currentDb.reporters || []).length
        : 0,
      totalLaporanAnonimTanpaIdentitas: hasStaffPermission(session.role, 'canViewReporters')
        ? currentDb.reports.filter((r) => !r.reporterId).length
        : 0,
    };

    // Monthly statistics (last 6 months based on createdAtIso or fallback current year)
    const monthBuckets = new Map<string, { month: string; label: string; count: number; resolved: number }>();
    for (const r of scopedReports) {
      const parsedDate = r.createdAtIso ? new Date(r.createdAtIso) : new Date();
      const yr = Number.isNaN(parsedDate.getTime()) ? new Date().getFullYear() : parsedDate.getFullYear();
      const mo = Number.isNaN(parsedDate.getTime()) ? new Date().getMonth() : parsedDate.getMonth();
      const key = `${yr}-${String(mo + 1).padStart(2, '0')}`;
      const label = `${BULAN_SHORT_ID[mo]} ${yr}`;
      const existingBucket = monthBuckets.get(key) || { month: key, label, count: 0, resolved: 0 };
      existingBucket.count += 1;
      if (r.status === 'selesai') existingBucket.resolved += 1;
      monthBuckets.set(key, existingBucket);
    }
    const monthlyStats = Array.from(monthBuckets.values()).sort((a, b) => a.month.localeCompare(b.month));

    // Category statistics
    const catMap = new Map<ReportCategory, number>();
    for (const r of scopedReports) {
      catMap.set(r.category, (catMap.get(r.category) || 0) + 1);
    }
    const categoryStats = Array.from(catMap.entries())
      .map(([category, count]) => ({
        category,
        label: CATEGORY_LABELS[category]?.label || category.replace(/_/g, ' '),
        count,
      }))
      .sort((a, b) => b.count - a.count);

    // 7 Kelurahan distribution
    const allKelurahan: KelurahanCiputat[] = [
      'Ciputat',
      'Cipayung',
      'Serua',
      'Serua Indah',
      'Sawah Baru',
      'Sawah',
      'Jombang',
    ];
    const kelurahanStats = allKelurahan.map((kel) => {
      const list = scopedReports.filter((r) => r.kelurahan === kel);
      return {
        kelurahan: kel,
        count: list.length,
        resolved: list.filter((r) => r.status === 'selesai').length,
      };
    });

    // Average resolution time (hours) from createdAtIso to completed timeline step
    const resolutionHoursList: number[] = [];
    for (const r of scopedReports) {
      if (r.status !== 'selesai' || !r.createdAtIso) continue;
      const startMs = Date.parse(r.createdAtIso);
      const doneStep = [...(r.timeline || [])].reverse().find((t) => t.status === 'selesai' && t.createdAtIso);
      const endMs = doneStep?.createdAtIso ? Date.parse(doneStep.createdAtIso) : NaN;
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
        resolutionHoursList.push((endMs - startMs) / (1000 * 60 * 60));
      }
    }
    const averageResolutionHours =
      resolutionHoursList.length > 0
        ? Math.round((resolutionHoursList.reduce((acc, v) => acc + v, 0) / resolutionHoursList.length) * 10) / 10
        : null;

    const sortedRecent = [...scopedReports]
      .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''))
      .slice(0, 6)
      .map((r) => sanitizeStaffReport(r));

    const verificationQueue = scopedReports
      .filter((r) => r.status === 'diterima' || r.status === 'diverifikasi')
      .slice(0, 6)
      .map((r) => sanitizeStaffReport(r));

    const overdueReports = scopedReports
      .filter(isReportOverdue)
      .slice(0, 6)
      .map((r) => sanitizeStaffReport(r));

    const recentActivities = hasStaffPermission(session.role, 'canViewAudit')
      ? (currentDb.auditLogs || []).slice(0, 10)
      : (currentDb.auditLogs || [])
          .filter((a) => a.actorId === session.staffId)
          .slice(0, 8);

    const summary: StaffDashboardSummary = {
      counts,
      monthlyStats,
      categoryStats,
      kelurahanStats,
      averageResolutionHours,
      recentReports: sortedRecent,
      verificationQueue,
      overdueReports,
      recentActivities,
      storageStatus: getStorageStatusInfo(),
      generatedAt: new Date().toISOString(),
    };
    res.json(summary);
  });

  // Staff-scoped report list (masked phones by default, role-scoped for PETUGAS_LAPANGAN)
  app.get('/api/admin/reports', requireStaffAuth('canViewDashboard'), async (req: Request, res: Response) => {
    const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
    const currentDb = await loadDatabaseUnified();
    const scoped = getScopedReportsForSession(currentDb, session);
    res.json({
      reports: scoped.map((r) => sanitizeStaffReport(r)),
      notifications: currentDb.notifications,
      updatedAt: currentDb.updatedAt,
    });
  });

  // Staff-scoped single report detail (masked phone by default)
  app.get('/api/admin/reports/:id', requireStaffAuth('canViewDashboard'), async (req: Request, res: Response) => {
    const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
    const currentDb = await loadDatabaseUnified();
    const report = currentDb.reports.find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: `Laporan #${req.params.id} tidak ditemukan.` });
      return;
    }
    if (
      hasStaffPermission(session.role, 'onlyAssignedReports') &&
      !isReportAssignedToStaff(report, session)
    ) {
      res.status(403).json({
        error: 'Akses ditolak. Petugas lapangan hanya dapat membuka laporan yang ditugaskan kepadanya.',
      });
      return;
    }
    res.json({
      report: sanitizeStaffReport(report),
      notifications: currentDb.notifications.filter((n) => n.reportId === report.id),
    });
  });

  // Role-gated & audit-logged contact reveal from report detail (SUPER_ADMIN & ADMIN_POSKO only)
  app.post(
    '/api/admin/reports/:id/reveal-contact',
    requireStaffAuth('canRevealPhone'),
    async (req: Request, res: Response) => {
      const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
      const reportId = req.params.id;
      const reason =
        typeof (req.body as { reason?: unknown })?.reason === 'string' &&
        (req.body as { reason: string }).reason.trim()
          ? (req.body as { reason: string }).reason.trim().slice(0, 200)
          : 'Klarifikasi penanganan pengaduan';

      const outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const report = currentDb.reports.find((r) => r.id === reportId);
        if (!report) return { notFound: true as const };

        const linkedReporter = report.reporterId
          ? (currentDb.reporters || []).find((rep) => rep.id_pelapor === report.reporterId)
          : undefined;
        const rawPhone =
          decryptContactPhone(report.reporterPhone) ||
          decryptContactPhone(linkedReporter?.encrypted_phone) ||
          decryptContactPhone(linkedReporter?.no_telepon) ||
          null;

        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: 'REVEAL_CITIZEN_CONTACT',
          targetType: 'report',
          targetId: report.id,
          details: `Membuka kontak pelapor pada laporan #${report.id} (Alasan: ${reason}).`,
          ip: getClientIp(req),
        });
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return {
          notFound: false as const,
          reportId: report.id,
          reporterId: report.reporterId ?? null,
          reporterName: linkedReporter?.nama_pelapor || report.reporterName,
          reporterPhone: rawPhone,
          maskedPhone: rawPhone ? maskE164Phone(rawPhone) : null,
        };
      });

      if (outcome.notFound) {
        res.status(404).json({ error: `Laporan #${reportId} tidak ditemukan.` });
        return;
      }

      res.json(outcome);
    }
  );

  // Build CitizenReporterSummary list dynamically from relational warga_pelapor + laporan
  const buildReporterSummaries = (currentDb: CigapDatabase): {
    summaries: CitizenReporterSummary[];
    anonymousWithoutProfileReports: StoredReportItem[];
  } => {
    const reporters = Array.isArray(currentDb.reporters) ? currentDb.reporters : [];
    const summaries: CitizenReporterSummary[] = reporters.map((rep) => {
      const linkedReports = currentDb.reports
        .filter((r) => r.reporterId === rep.id_pelapor)
        .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
      const latest = linkedReports[0];
      const kelSet = new Set<KelurahanCiputat>();
      const catSet = new Set<ReportCategory>();
      for (const r of linkedReports) {
        kelSet.add(r.kelurahan);
        catSet.add(r.category);
      }
      const plainPhone =
        decryptContactPhone(rep.encrypted_phone) || decryptContactPhone(rep.no_telepon);
      const hasPhone = Boolean(plainPhone && plainPhone.trim().length > 0);
      const contactStatus: ContactVerificationStatus = rep.phone_verified_at
        ? 'whatsapp_otp_verified'
        : hasPhone
        ? 'unverified'
        : 'none';
      return {
        id_pelapor: rep.id_pelapor,
        nama_pelapor: rep.nama_pelapor,
        is_anonymous_profile:
          rep.nama_pelapor === 'Warga Anonim' ||
          (linkedReports.length > 0 && linkedReports.every((r) => r.isAnonymous)),
        no_telepon_masked: plainPhone ? maskE164Phone(plainPhone) : null,
        has_phone: hasPhone,
        phone_verified_at: rep.phone_verified_at || null,
        contact_verification_status: contactStatus,
        jumlah_laporan: linkedReports.length,
        laporan_terakhir_id: latest?.id || null,
        laporan_terakhir_judul: latest?.title || null,
        laporan_terakhir_at: latest?.createdAt || null,
        laporan_terakhir_iso: latest?.createdAtIso || null,
        kelurahan_list: Array.from(kelSet),
        kategori_list: Array.from(catSet),
        created_at: rep.created_at,
        updated_at: rep.updated_at,
      };
    });

    const anonymousWithoutProfileReports = currentDb.reports
      .filter((r) => !r.reporterId)
      .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));

    return { summaries, anonymousWithoutProfileReports };
  };

  // Data Pelapor Masyarakat list (SUPER_ADMIN, ADMIN_POSKO, VERIFIKATOR; masked contacts, search, filters, pagination)
  app.get('/api/admin/reporters', requireStaffAuth('canViewReporters'), async (req: Request, res: Response) => {
    const currentDb = await loadDatabaseUnified();
    const { summaries, anonymousWithoutProfileReports } = buildReporterSummaries(currentDb);

    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const kelurahanFilter = typeof req.query.kelurahan === 'string' ? req.query.kelurahan.trim() : '';
    const categoryFilter = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const anonymousFilter = typeof req.query.anonymous === 'string' ? req.query.anonymous.trim() : 'all';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 15));

    // Include a read-only grouped view row for anonymous reports without identity (never creates a fake DB profile)
    const combinedList: CitizenReporterSummary[] = [...summaries];
    if (anonymousWithoutProfileReports.length > 0) {
      const latestAnon = anonymousWithoutProfileReports[0];
      const anonKel = Array.from(new Set(anonymousWithoutProfileReports.map((r) => r.kelurahan)));
      const anonCat = Array.from(new Set(anonymousWithoutProfileReports.map((r) => r.category)));
      const oldestAnon = anonymousWithoutProfileReports[anonymousWithoutProfileReports.length - 1];
      combinedList.push({
        id_pelapor: 'ANON-TANPA-IDENTITAS',
        nama_pelapor: 'Warga Anonim (Tanpa Identitas)',
        is_anonymous_profile: true,
        no_telepon_masked: null,
        has_phone: false,
        phone_verified_at: null,
        contact_verification_status: 'none',
        jumlah_laporan: anonymousWithoutProfileReports.length,
        laporan_terakhir_id: latestAnon.id,
        laporan_terakhir_judul: latestAnon.title,
        laporan_terakhir_at: latestAnon.createdAt,
        laporan_terakhir_iso: latestAnon.createdAtIso || null,
        kelurahan_list: anonKel,
        kategori_list: anonCat,
        created_at: oldestAnon.createdAtIso || currentDb.updatedAt,
        updated_at: latestAnon.createdAtIso || currentDb.updatedAt,
      });
    }

    const filtered = combinedList.filter((item) => {
      if (anonymousFilter === 'yes' && !item.is_anonymous_profile) return false;
      if (anonymousFilter === 'no' && item.is_anonymous_profile) return false;
      if (kelurahanFilter && kelurahanFilter !== 'all' && !item.kelurahan_list.includes(kelurahanFilter as KelurahanCiputat)) {
        return false;
      }
      if (categoryFilter && categoryFilter !== 'all' && !item.kategori_list.includes(categoryFilter as ReportCategory)) {
        return false;
      }
      if (dateFrom) {
        const refDate = (item.laporan_terakhir_iso || item.created_at || '').slice(0, 10);
        if (refDate && refDate < dateFrom) return false;
      }
      if (dateTo) {
        const refDate = (item.laporan_terakhir_iso || item.created_at || '').slice(0, 10);
        if (refDate && refDate > dateTo) return false;
      }
      if (search) {
        const linkedIds =
          item.id_pelapor === 'ANON-TANPA-IDENTITAS'
            ? anonymousWithoutProfileReports.map((r) => r.id.toLowerCase())
            : currentDb.reports
                .filter((r) => r.reporterId === item.id_pelapor)
                .map((r) => r.id.toLowerCase());
        const matchesMeta =
          item.id_pelapor.toLowerCase().includes(search) ||
          item.nama_pelapor.toLowerCase().includes(search) ||
          (item.laporan_terakhir_judul || '').toLowerCase().includes(search) ||
          linkedIds.some((id) => id.includes(search));
        if (!matchesMeta) return false;
      }
      return true;
    });

    filtered.sort((a, b) => (b.laporan_terakhir_iso || b.updated_at).localeCompare(a.laporan_terakhir_iso || a.updated_at));

    const totalMatches = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalMatches / limit));
    const safePage = Math.min(page, totalPages);
    const items = filtered.slice((safePage - 1) * limit, safePage * limit);

    res.json({
      items,
      pagination: {
        page: safePage,
        limit,
        totalMatches,
        totalPages,
      },
      totals: {
        registeredReporters: summaries.length,
        anonymousWithoutProfileReports: anonymousWithoutProfileReports.length,
        totalReports: currentDb.reports.length,
      },
    });
  });

  // Data Pelapor detail + report history (masked contact by default)
  app.get('/api/admin/reporters/:id', requireStaffAuth('canViewReporters'), async (req: Request, res: Response) => {
    const currentDb = await loadDatabaseUnified();
    const targetId = req.params.id;
    const { summaries, anonymousWithoutProfileReports } = buildReporterSummaries(currentDb);

    if (targetId === 'ANON-TANPA-IDENTITAS') {
      const latestAnon = anonymousWithoutProfileReports[0];
      const oldestAnon = anonymousWithoutProfileReports[anonymousWithoutProfileReports.length - 1];
      const detail: CitizenReporterDetail = {
        id_pelapor: 'ANON-TANPA-IDENTITAS',
        nama_pelapor: 'Warga Anonim (Tanpa Identitas)',
        is_anonymous_profile: true,
        no_telepon_masked: null,
        has_phone: false,
        phone_verified_at: null,
        contact_verification_status: 'none',
        jumlah_laporan: anonymousWithoutProfileReports.length,
        laporan_terakhir_id: latestAnon?.id || null,
        laporan_terakhir_judul: latestAnon?.title || null,
        laporan_terakhir_at: latestAnon?.createdAt || null,
        laporan_terakhir_iso: latestAnon?.createdAtIso || null,
        kelurahan_list: Array.from(new Set(anonymousWithoutProfileReports.map((r) => r.kelurahan))),
        kategori_list: Array.from(new Set(anonymousWithoutProfileReports.map((r) => r.category))),
        created_at: oldestAnon?.createdAtIso || currentDb.updatedAt,
        updated_at: latestAnon?.createdAtIso || currentDb.updatedAt,
        reports: anonymousWithoutProfileReports.map((r) => sanitizeStaffReport(r)),
      };
      res.json({ reporter: detail });
      return;
    }

    const summary = summaries.find((s) => s.id_pelapor === targetId);
    if (!summary) {
      res.status(404).json({ error: `Data pelapor ${targetId} tidak ditemukan.` });
      return;
    }

    const linkedReports = currentDb.reports
      .filter((r) => r.reporterId === targetId)
      .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''))
      .map((r) => sanitizeStaffReport(r));

    const detail: CitizenReporterDetail = {
      ...summary,
      reports: linkedReports,
    };
    res.json({ reporter: detail });
  });

  // Role-gated & audit-logged contact reveal from Data Pelapor (SUPER_ADMIN & ADMIN_POSKO only)
  app.post(
    '/api/admin/reporters/:id/reveal-contact',
    requireStaffAuth('canRevealPhone'),
    async (req: Request, res: Response) => {
      const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
      const reporterId = req.params.id;
      const reason =
        typeof (req.body as { reason?: unknown })?.reason === 'string' &&
        (req.body as { reason: string }).reason.trim()
          ? (req.body as { reason: string }).reason.trim().slice(0, 200)
          : 'Verifikasi kontak pelapor di Data Pelapor';

      const outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const reporter = (currentDb.reporters || []).find((r) => r.id_pelapor === reporterId);
        if (!reporter) return { notFound: true as const };

        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: 'REVEAL_CITIZEN_CONTACT',
          targetType: 'reporter',
          targetId: reporter.id_pelapor,
          details: `Membuka nomor kontak lengkap pelapor ${reporter.id_pelapor} (Alasan: ${reason}).`,
          ip: getClientIp(req),
        });
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        const plainPhone =
          decryptContactPhone(reporter.encrypted_phone) ||
          decryptContactPhone(reporter.no_telepon) ||
          null;
        return {
          notFound: false as const,
          id_pelapor: reporter.id_pelapor,
          nama_pelapor: reporter.nama_pelapor,
          no_telepon: plainPhone,
          no_telepon_masked: plainPhone ? maskE164Phone(plainPhone) : null,
        };
      });

      if (outcome.notFound) {
        res.status(404).json({ error: `Pelapor ${reporterId} tidak ditemukan atau tidak memiliki data kontak.` });
        return;
      }
      res.json(outcome);
    }
  );

  // Assignable field staff list for ADMIN_POSKO and SUPER_ADMIN
  app.get('/api/admin/staff/assignable', requireStaffAuth('canAssignDept'), async (_req: Request, res: Response) => {
    const currentDb = await loadDatabaseUnified();
    const assignable = (currentDb.staffUsers || [])
      .filter((u) => u.isActive && (u.role === 'PETUGAS_LAPANGAN' || u.role === 'ADMIN_POSKO'))
      .map(toPublicStaffUser);
    res.json({ staff: assignable });
  });

  // Staff Management CRUD (SUPER_ADMIN only)
  app.get('/api/admin/staff', requireStaffAuth('canManageStaff'), async (_req: Request, res: Response) => {
    const currentDb = await loadDatabaseUnified();
    res.json({
      staff: (currentDb.staffUsers || []).map(toPublicStaffUser),
    });
  });

  app.post('/api/admin/staff', requireStaffAuth('canManageStaff'), async (req: Request, res: Response) => {
    const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
    const { username, fullName, role, department, password } = req.body as {
      username?: string;
      fullName?: string;
      role?: StaffRole;
      department?: string;
      password?: string;
    };

    const cleanUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';
    const cleanFullName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      res.status(400).json({ error: 'Username harus 3-32 karakter (huruf kecil, angka, titik, garis bawah, atau strip).' });
      return;
    }
    if (cleanFullName.length < 2) {
      res.status(400).json({ error: 'Nama lengkap petugas minimal 2 karakter.' });
      return;
    }
    if (!role || !STAFF_ROLE_LIST.includes(role)) {
      res.status(400).json({ error: 'Role petugas tidak valid.' });
      return;
    }
    if (cleanPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi petugas minimal 8 karakter.' });
      return;
    }

    const outcome = await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const staffUsers = Array.isArray(currentDb.staffUsers) ? currentDb.staffUsers : [];
      if (staffUsers.some((u) => u.username.toLowerCase() === cleanUsername)) {
        return { duplicate: true as const };
      }

      const nowIso = new Date().toISOString();
      const created: StoredStaffUser = {
        id: `stf-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
        username: cleanUsername,
        fullName: cleanFullName,
        role,
        department: typeof department === 'string' && department.trim() ? department.trim() : undefined,
        passwordHash: hashStaffPassword(cleanPassword),
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      currentDb.staffUsers = [...staffUsers, created];
      appendAuditLog(currentDb, {
        actorId: session.staffId,
        actorName: session.fullName,
        actorRole: session.role,
        action: 'STAFF_CREATED',
        targetType: 'staff',
        targetId: created.id,
        details: `Menambahkan akun petugas ${created.fullName} (@${created.username}) dengan role ${created.role}.`,
        ip: getClientIp(req),
      });
      await saveDatabaseUnified(currentDb);
      db = currentDb;
      return { duplicate: false as const, created };
    });

    if (outcome.duplicate) {
      res.status(409).json({ error: `Username "@${cleanUsername}" sudah digunakan.` });
      return;
    }

    res.status(201).json({ staff: toPublicStaffUser(outcome.created) });
  });

  app.patch('/api/admin/staff/:id', requireStaffAuth('canManageStaff'), async (req: Request, res: Response) => {
    const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
    const staffId = req.params.id;
    const { fullName, role, department, isActive, newPassword } = req.body as {
      fullName?: string;
      role?: StaffRole;
      department?: string;
      isActive?: boolean;
      newPassword?: string;
    };

    if (role !== undefined && !STAFF_ROLE_LIST.includes(role)) {
      res.status(400).json({ error: 'Role petugas tidak valid.' });
      return;
    }
    if (newPassword !== undefined && newPassword !== '' && newPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }

    const outcome = await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const staffUsers = Array.isArray(currentDb.staffUsers) ? currentDb.staffUsers : [];
      const idx = staffUsers.findIndex((u) => u.id === staffId);
      if (idx === -1) return { status: 'not_found' as const };

      const target = staffUsers[idx];
      const nextRole = role ?? target.role;
      const nextActive = isActive !== undefined ? Boolean(isActive) : target.isActive;

      // Prevent disabling or demoting the last active SUPER_ADMIN when PIN is not configured
      if (target.role === 'SUPER_ADMIN' && (nextRole !== 'SUPER_ADMIN' || !nextActive)) {
        const otherActiveSuperAdmins = staffUsers.filter(
          (u) => u.id !== target.id && u.role === 'SUPER_ADMIN' && u.isActive
        ).length;
        if (otherActiveSuperAdmins === 0 && getConfiguredAdminPasscodes().length === 0) {
          return { status: 'last_super_admin' as const };
        }
      }

      const updated: StoredStaffUser = {
        ...target,
        fullName: typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim() : target.fullName,
        role: nextRole,
        department: department !== undefined ? department.trim() || undefined : target.department,
        isActive: nextActive,
        passwordHash:
          typeof newPassword === 'string' && newPassword.length >= 8
            ? hashStaffPassword(newPassword)
            : target.passwordHash,
        updatedAt: new Date().toISOString(),
      };
      staffUsers[idx] = updated;
      currentDb.staffUsers = staffUsers;

      appendAuditLog(currentDb, {
        actorId: session.staffId,
        actorName: session.fullName,
        actorRole: session.role,
        action: 'STAFF_UPDATED',
        targetType: 'staff',
        targetId: updated.id,
        details: `Memperbarui petugas @${updated.username}: role=${updated.role}, aktif=${updated.isActive}${newPassword ? ', password direset' : ''}.`,
        ip: getClientIp(req),
      });
      await saveDatabaseUnified(currentDb);
      db = currentDb;
      return { status: 'ok' as const, updated };
    });

    if (outcome.status === 'not_found') {
      res.status(404).json({ error: 'Akun petugas tidak ditemukan.' });
      return;
    }
    if (outcome.status === 'last_super_admin') {
      res.status(400).json({ error: 'Tidak dapat menonaktifkan atau menurunkan role Super Admin terakhir.' });
      return;
    }
    res.json({ staff: toPublicStaffUser(outcome.updated) });
  });

  // Audit logs (SUPER_ADMIN only, structured anti-fraud filters)
  app.get('/api/admin/audit-logs', requireStaffAuth('canViewAudit'), async (req: Request, res: Response) => {
    const currentDb = await loadDatabaseUnified();
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim().toUpperCase() : '';
    const ticketIdFilter = typeof req.query.ticketId === 'string' ? req.query.ticketId.trim().toLowerCase() : '';
    const actorFilter = typeof req.query.actor === 'string' ? req.query.actor.trim().toLowerCase() : '';
    const targetStatusFilter =
      typeof req.query.targetStatus === 'string' ? req.query.targetStatus.trim().toLowerCase() : '';
    const dateFromRaw = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const dateToRaw = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));

    const dateFromMs = dateFromRaw ? Date.parse(`${dateFromRaw}T00:00:00+07:00`) : NaN;
    const dateToMs = dateToRaw ? Date.parse(`${dateToRaw}T23:59:59.999+07:00`) : NaN;

    let logs = Array.isArray(currentDb.auditLogs) ? currentDb.auditLogs : [];
    if (actionFilter && actionFilter !== 'ALL') {
      logs = logs.filter((l) => l.action.toUpperCase() === actionFilter);
    }
    if (ticketIdFilter) {
      logs = logs.filter((l) => {
        const metaReportId =
          typeof l.metadata?.reportId === 'string' ? l.metadata.reportId.toLowerCase() : '';
        const metaRelatedId =
          typeof l.metadata?.relatedReportId === 'string' ? l.metadata.relatedReportId.toLowerCase() : '';
        return (
          (l.targetId || '').toLowerCase().includes(ticketIdFilter) ||
          metaReportId.includes(ticketIdFilter) ||
          metaRelatedId.includes(ticketIdFilter) ||
          l.details.toLowerCase().includes(ticketIdFilter)
        );
      });
    }
    if (actorFilter) {
      logs = logs.filter(
        (l) =>
          l.actorName.toLowerCase().includes(actorFilter) ||
          l.actorId.toLowerCase().includes(actorFilter) ||
          l.actorRole.toLowerCase().includes(actorFilter)
      );
    }
    if (targetStatusFilter && targetStatusFilter !== 'all') {
      logs = logs.filter((l) => {
        const statusVal =
          typeof l.metadata?.toStatus === 'string'
            ? l.metadata.toStatus
            : typeof l.metadata?.status === 'string'
            ? l.metadata.status
            : typeof l.metadata?.validationStatus === 'string'
            ? l.metadata.validationStatus
            : typeof l.metadata?.overallRisk === 'string'
            ? l.metadata.overallRisk
            : '';
        return (
          statusVal.toLowerCase() === targetStatusFilter ||
          l.details.toLowerCase().includes(targetStatusFilter)
        );
      });
    }
    if (Number.isFinite(dateFromMs)) {
      logs = logs.filter((l) => {
        const ms = Date.parse(l.createdAtIso);
        return Number.isFinite(ms) && ms >= dateFromMs;
      });
    }
    if (Number.isFinite(dateToMs)) {
      logs = logs.filter((l) => {
        const ms = Date.parse(l.createdAtIso);
        return Number.isFinite(ms) && ms <= dateToMs;
      });
    }
    if (search) {
      logs = logs.filter(
        (l) =>
          l.actorName.toLowerCase().includes(search) ||
          l.action.toLowerCase().includes(search) ||
          l.details.toLowerCase().includes(search) ||
          (l.reason || '').toLowerCase().includes(search) ||
          (l.targetId || '').toLowerCase().includes(search)
      );
    }
    res.json({
      logs: logs.slice(0, limit),
      total: logs.length,
    });
  });

  // System Settings (SUPER_ADMIN only)
  app.get('/api/admin/settings', requireStaffAuth('canManageSettings'), async (_req: Request, res: Response) => {
    const currentDb = await loadDatabaseUnified();
    res.json({
      settings: currentDb.systemSettings || DEFAULT_SYSTEM_SETTINGS,
      storageStatus: getStorageStatusInfo(),
    });
  });

  // Production Preflight Checker (SUPER_ADMIN only — NEVER exposes secrets/tokens)
  app.get('/api/admin/preflight', requireStaffAuth('canManageSettings'), async (_req: Request, res: Response) => {
    try {
      const report = await runProductionPreflightCheck({
        dataDir: getDataDir(),
        rootDir: ROOT_DIR,
      });
      res.json(report);
    } catch (err) {
      console.error('Preflight check error:', err);
      res.status(500).json({ error: 'Gagal menjalankan pemeriksaan kesiapan Production.' });
    }
  });

  app.patch('/api/admin/settings', requireStaffAuth('canManageSettings'), async (req: Request, res: Response) => {
    const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
    const body = req.body as Partial<SystemSettings>;

    const updatedSettings = await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const prev = currentDb.systemSettings || DEFAULT_SYSTEM_SETTINGS;
      const next: SystemSettings = {
        serviceAreaName:
          typeof body.serviceAreaName === 'string' && body.serviceAreaName.trim()
            ? body.serviceAreaName.trim().slice(0, 120)
            : prev.serviceAreaName,
        autoQuarantineThreshold:
          typeof body.autoQuarantineThreshold === 'number' &&
          body.autoQuarantineThreshold >= 10 &&
          body.autoQuarantineThreshold <= 80
            ? Math.round(body.autoQuarantineThreshold)
            : prev.autoQuarantineThreshold,
        defaultSlaDays:
          typeof body.defaultSlaDays === 'number' &&
          body.defaultSlaDays >= 1 &&
          body.defaultSlaDays <= 30
            ? Math.round(body.defaultSlaDays)
            : prev.defaultSlaDays,
        allowAnonymousContact:
          typeof body.allowAnonymousContact === 'boolean'
            ? body.allowAnonymousContact
            : prev.allowAnonymousContact,
        updatedAt: new Date().toISOString(),
        updatedBy: session.fullName,
      };
      currentDb.systemSettings = next;
      appendAuditLog(currentDb, {
        actorId: session.staffId,
        actorName: session.fullName,
        actorRole: session.role,
        action: 'SETTINGS_UPDATED',
        targetType: 'system',
        details: `Memperbarui pengaturan sistem (SLA=${next.defaultSlaDays} hari, ambang karantina=${next.autoQuarantineThreshold}%).`,
        ip: getClientIp(req),
      });
      await saveDatabaseUnified(currentDb);
      db = currentDb;
      return next;
    });

    res.json({
      settings: updatedSettings,
      storageStatus: getStorageStatusInfo(),
    });
  });

  // Create new report (Guest Reporting; idempotent against double-submit; links warga_pelapor when identity given; generates one-time secret tracking token)
  app.post('/api/reports', async (req: Request, res: Response) => {
    try {
      const incoming = req.body as Partial<ReportItem> & {
        honestyDeclared?: unknown;
        clientSubmissionKey?: unknown;
        identityMode?: unknown;
        reporterEmail?: unknown;
        emailVerificationGrant?: unknown;
        whatsappUpdatesConsent?: unknown;
      };
      if (
        !incoming ||
        typeof incoming.title !== 'string' ||
        !incoming.title.trim() ||
        typeof incoming.locationName !== 'string' ||
        !incoming.locationName.trim()
      ) {
        res.status(400).json({ error: 'Judul laporan dan lokasi kejadian wajib diisi.' });
        return;
      }

      if (incoming.honestyDeclared === false) {
        res.status(400).json({
          error: 'Mohon centang pernyataan komitmen kebenaran laporan sebelum mengirim.',
        });
        return;
      }

      const rawIdemKey =
        req.header('idempotency-key') ||
        (typeof incoming.clientSubmissionKey === 'string' ? incoming.clientSubmissionKey : '');
      const idempotencyKey = rawIdemKey.trim().slice(0, 128);

      const validCategories: ReportCategory[] = [
        'infrastruktur_fasilitas',
        'lingkungan',
        'pelayanan_publik',
        'ketertiban_keamanan',
        'jalan_rusak',
        'lampu_mati',
        'sampah_menumpuk',
        'drainase_tersumbat',
        'fasilitas_rusak',
      ];
      const validKelurahan: KelurahanCiputat[] = [
        'Ciputat',
        'Cipayung',
        'Serua',
        'Serua Indah',
        'Sawah Baru',
        'Sawah',
        'Jombang',
      ];

      const normalizedCategory: ReportCategory = validCategories.includes(
        incoming.category as ReportCategory
      )
        ? (incoming.category as ReportCategory)
        : 'infrastruktur_fasilitas';
      const normalizedKelurahan: KelurahanCiputat = validKelurahan.includes(
        incoming.kelurahan as KelurahanCiputat
      )
        ? (incoming.kelurahan as KelurahanCiputat)
        : 'Ciputat';
      const normalizedTitle = incoming.title.trim();
      const normalizedLocation = incoming.locationName.trim();
      const normalizedSubtype =
        typeof incoming.subtype === 'string' && incoming.subtype.trim()
          ? incoming.subtype.trim()
          : undefined;
      const normalizedDescription =
        typeof incoming.description === 'string' && incoming.description.trim()
          ? incoming.description.trim()
          : `Laporan keluhan warga terkait masalah ${normalizedCategory.replace(/_/g, ' ')} (${normalizedSubtype || 'Umum'}) di wilayah ${normalizedLocation}, Ciputat.`;

      const rawNameInput =
        typeof incoming.reporterName === 'string' ? incoming.reporterName.trim() : '';
      const rawPhoneInput =
        typeof incoming.reporterPhone === 'string' ? incoming.reporterPhone.trim() : '';
      const rawEmailInput =
        typeof incoming.reporterEmail === 'string' ? incoming.reporterEmail.trim() : '';
      const rawEmailGrantInput =
        typeof incoming.emailVerificationGrant === 'string'
          ? incoming.emailVerificationGrant.trim()
          : '';

      if (
        (incoming.reporterEmail !== undefined && typeof incoming.reporterEmail !== 'string') ||
        (incoming.emailVerificationGrant !== undefined &&
          typeof incoming.emailVerificationGrant !== 'string')
      ) {
        res.status(400).json({ error: 'Data Email atau bukti verifikasi Email tidak valid.' });
        return;
      }

      // Determine explicit 3-mode identity policy (backwards compatible with legacy isAnonymous boolean)
      const explicitMode = incoming.identityMode;
      const normalizedIdentityMode: IdentityMode =
        explicitMode === 'identified' ||
        explicitMode === 'anonymous_public' ||
        explicitMode === 'fully_anonymous'
          ? explicitMode
          : incoming.isAnonymous
          ? rawPhoneInput || isRealReporterName(rawNameInput)
            ? 'anonymous_public'
            : 'fully_anonymous'
          : 'identified';

      const normalizedIsAnonymous =
        normalizedIdentityMode === 'anonymous_public' ||
        normalizedIdentityMode === 'fully_anonymous';

      // Fully anonymous mode collects NO personal name, NO phone, NO Email, NO OTP, and NO WhatsApp updates consent
      const effectiveRawName =
        normalizedIdentityMode === 'fully_anonymous' ? '' : rawNameInput;
      const normalizedE164Phone =
        normalizedIdentityMode === 'fully_anonymous'
          ? null
          : normalizePhoneToE164(rawPhoneInput);
      const normalizedReporterEmail =
        normalizedIdentityMode === 'fully_anonymous' ? null : normalizeEmailAddress(rawEmailInput);

      if (
        normalizedIdentityMode !== 'fully_anonymous' &&
        rawEmailInput &&
        !normalizedReporterEmail
      ) {
        res.status(400).json({ error: 'Format alamat Email pelapor tidak valid.' });
        return;
      }

      // Validate the signed grant and bind it to the submitted normalized email
      // before any media is persisted. The challenge is reloaded and consumed
      // atomically inside the report write transaction below.
      const emailGrantCheck = rawEmailGrantInput
        ? verifySignedEmailVerificationGrant(rawEmailGrantInput)
        : null;
      if (rawEmailGrantInput) {
        const expectedEmailHash = normalizedReporterEmail
          ? hashNormalizedEmail(normalizedReporterEmail)
          : null;
        if (
          !normalizedReporterEmail ||
          !emailGrantCheck?.valid ||
          !emailGrantCheck.challengeId ||
          !emailGrantCheck.recipientHash ||
          !emailGrantCheck.grantTokenHash ||
          typeof emailGrantCheck.expiresAtMs !== 'number' ||
          emailGrantCheck.purpose !== 'report_submission' ||
          !expectedEmailHash ||
          !timingSafeEmailOtpHashEquals(emailGrantCheck.recipientHash, expectedEmailHash)
        ) {
          res.status(400).json({
            error:
              'Bukti verifikasi Email tidak valid, tidak sesuai dengan alamat Email, atau sudah kedaluwarsa. Silakan verifikasi ulang.',
          });
          return;
        }
      }

      if (normalizedIdentityMode !== 'fully_anonymous' && rawPhoneInput && !normalizedE164Phone) {
        res.status(400).json({
          error:
            'Format nomor telepon tidak valid. Gunakan format Indonesia aktif (misal 0812xxxxxxxx atau +62812xxxxxxxx), atau kosongkan jika tidak ingin mencantumkan kontak.',
        });
        return;
      }

      // Public/stored display name:
      // - fully_anonymous & anonymous_public -> 'Warga Anonim' on public surfaces
      // - identified -> citizen name if given, else 'Warga Ciputat'
      const normalizedReporterName = normalizedIsAnonymous
        ? 'Warga Anonim'
        : isRealReporterName(effectiveRawName)
        ? effectiveRawName
        : 'Warga Ciputat';
      const normalizedReporterPhone = normalizedE164Phone || undefined;
      const whatsappUpdatesConsent =
        normalizedIdentityMode !== 'fully_anonymous' &&
        Boolean(normalizedE164Phone) &&
        incoming.whatsappUpdatesConsent === true;

      const rawLat = Number(incoming.coordinates?.lat);
      const rawLng = Number(incoming.coordinates?.lng);
      if (
        !Number.isFinite(rawLat) ||
        !Number.isFinite(rawLng) ||
        rawLat < -90 ||
        rawLat > 90 ||
        rawLng < -180 ||
        rawLng > 180
      ) {
        res.status(400).json({ error: 'Koordinat lokasi kejadian tidak valid.' });
        return;
      }

      // Authoritative server-side point-in-polygon service-area check (shared GeoJSON with frontend)
      const boundaryCheck = validateCiputatCoordinate(rawLat, rawLng);
      if (boundaryCheck.status === 'outside') {
        res.status(400).json({
          error: SERVICE_AREA_OUTSIDE_MESSAGE,
          code: 'OUTSIDE_SERVICE_AREA',
          boundaryCheck,
        });
        return;
      }

      const resolvedKelurahan: KelurahanCiputat =
        boundaryCheck.kelurahan && validKelurahan.includes(boundaryCheck.kelurahan)
          ? boundaryCheck.kelurahan
          : normalizedKelurahan;

      const normalizedCoords = { lat: rawLat, lng: rawLng };

      const sanitizePhotoUrl = (rawUrl: unknown): string => {
        if (typeof rawUrl !== 'string') return '';
        const trimmed = rawUrl.trim();
        if (!trimmed) return '';
        // Strip transient preview tokens (?t=...) when persisting private /api/media/ URLs on reports
        if (trimmed.startsWith('/api/media/')) {
          const cleanMediaId = extractMediaIdFromUrl(trimmed);
          return cleanMediaId ? `/api/media/${cleanMediaId}` : '';
        }
        if (
          trimmed.startsWith('/uploads/') ||
          trimmed.startsWith('/assets/') ||
          /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed) ||
          /^https?:\/\//i.test(trimmed)
        ) {
          return trimmed;
        }
        return '';
      };

      const incomingPhotos: ReportPhoto[] = Array.isArray(incoming.photos)
        ? incoming.photos
            .slice(0, 5)
            .map((p, idx) => ({
              id: typeof p?.id === 'string' && p.id.trim() ? p.id.trim() : `ph-${Date.now()}-${idx + 1}`,
              url: sanitizePhotoUrl(p?.url),
              caption: typeof p?.caption === 'string' && p.caption.trim() ? p.caption.trim() : undefined,
              uploadedAt: typeof p?.uploadedAt === 'string' && p.uploadedAt.trim() ? p.uploadedAt.trim() : undefined,
            }))
            .filter((p) => p.url !== '')
        : [];
      const incomingPrimaryPhotoUrl = sanitizePhotoUrl(incoming.photoUrl) || incomingPhotos[0]?.url || '';

      const prePersistedInline = await persistInlineReportPhotosUnified(
        {
          photoUrl: incomingPrimaryPhotoUrl,
          photos: incomingPhotos,
        },
        {
          prefixSeed: `citizen-${Date.now()}`,
          uploadedBy: 'citizen-guest',
          reportId: null,
        }
      );

      const cleanupPrePersistedInline = async () => {
        for (const rec of prePersistedInline.createdMediaRecords) {
          await deletePrivateMediaObject(rec, getUploadsDir(), {
            maxRetries: 1,
            retryDelayMs: 50,
          }).catch(() => {});
        }
      };

      let result:
        | { mode: 'idempotent'; prepared: StoredReportItem; newNotification: ReportNotification | null }
        | { mode: 'conflict'; officialId: string }
        | { mode: 'invalid_grant'; error: string }
        | { mode: 'invalid_media'; error: string }
        | {
            mode: 'created';
            prepared: StoredReportItem;
            newNotification: ReportNotification;
            rawTrackingToken: string;
          };

      try {
        result = await withDatabaseWriteLock(async () => {
          const currentDb = await loadDatabaseUnified();
          const now = new Date();
          const nowMs = now.getTime();
          const nowWib = formatWibNow(now);
          const nowIso = now.toISOString();

          // Idempotency guard against double-click / duplicate submission
          if (idempotencyKey) {
            const existingIdem = (currentDb.idempotencyRecords || []).find(
              (rec) => rec.key === idempotencyKey && nowMs - rec.createdAtMs <= IDEMPOTENCY_TTL_MS
            );
            if (existingIdem) {
              const existingReport = currentDb.reports.find((r) => r.id === existingIdem.reportId);
              if (existingReport) {
                const existingNotif = currentDb.notifications.find(
                  (n) => n.reportId === existingReport.id
                );
                return {
                  mode: 'idempotent' as const,
                  prepared: existingReport,
                  newNotification: existingNotif || null,
                };
              }
            }
          }

          // Always ignore client-supplied ID and generate official CPT-YYYY-NNN ID atomically on server
          const officialId = await generateUniqueReportIdUnified(currentDb, now);
          if (currentDb.reports.some((r) => r.id === officialId)) {
            return { mode: 'conflict' as const, officialId };
          }

          // Verify any pre-uploaded /api/media/med-... URLs BEFORE linking or saving
          const inlineCreatedById = new Map(
            prePersistedInline.createdMediaRecords.map((rec) => [rec.id, rec])
          );
          const resolvedMediaById = new Map<string, PgMediaObjectRecord>();
          const candidateMediaIds = new Set<string>();
          const prePrimaryMid = extractMediaIdFromUrl(prePersistedInline.photoUrl);
          if (prePrimaryMid) candidateMediaIds.add(prePrimaryMid);
          for (const p of prePersistedInline.photos) {
            const mid = extractMediaIdFromUrl(p.url);
            if (mid) candidateMediaIds.add(mid);
          }

          for (const mid of candidateMediaIds) {
            let mediaRec = inlineCreatedById.get(mid) || null;
            if (!mediaRec) {
              mediaRec = (currentDb.mediaObjects || []).find((m) => m.id === mid) || null;
              if (!mediaRec && isPostgresDriverEnabled()) {
                const pgCtx = await getMediaAccessContextFromPg(mid);
                mediaRec = pgCtx.record;
              }
            }
            if (!mediaRec) {
              return {
                mode: 'invalid_media' as const,
                error: 'Foto bukti yang direferensikan tidak ditemukan pada penyimpanan internal server.',
              };
            }
            if (mediaRec.kind !== 'bukti_pelapor') {
              return {
                mode: 'invalid_media' as const,
                error: 'Media foto yang dilampirkan tidak sesuai untuk bukti laporan warga.',
              };
            }
            if (mediaRec.validationStatus === 'invalid') {
              return {
                mode: 'invalid_media' as const,
                error: 'Foto bukti tidak lolos pemeriksaan teknis dan tidak dapat digunakan.',
              };
            }
            if (mediaRec.reportId && mediaRec.reportId !== officialId) {
              return {
                mode: 'invalid_media' as const,
                error: 'Foto bukti ini sudah terhubung ke laporan lain dan tidak dapat digunakan ulang.',
              };
            }
            resolvedMediaById.set(mid, mediaRec);
          }

          // Phone contact is optional & unverified (Email OTP is the sole OTP verification method).
          const contactVerificationStatus: ContactVerificationStatus = normalizedReporterPhone
            ? 'unverified'
            : 'none';
          const contactVerifiedAt: string | undefined = undefined;

          let reporterEmailVerifiedAt: string | undefined;
          if (emailGrantCheck) {
            // The signature was checked before media persistence. Bind it again to
            // the challenge row and use compare-and-set consumption to prevent replay.
            const emailChallenge = await getEmailOtpChallenge(
              emailGrantCheck.challengeId!,
              emailGrantCheck.recipientHash!
            );
            if (
              !emailChallenge ||
              emailChallenge.purpose !== 'report_submission' ||
              !emailChallenge.verifiedAt ||
              emailChallenge.consumedAt ||
              !emailChallenge.grantTokenHash ||
              typeof emailChallenge.grantExpiresAtMs !== 'number' ||
              emailChallenge.grantExpiresAtMs <= nowMs ||
              emailChallenge.grantExpiresAtMs !== emailGrantCheck.expiresAtMs ||
              emailChallenge.verifiedAt !== emailGrantCheck.verifiedAt ||
              !timingSafeEmailOtpHashEquals(
                emailChallenge.grantTokenHash,
                emailGrantCheck.grantTokenHash!
              )
            ) {
              return {
                mode: 'invalid_grant' as const,
                error:
                  'Bukti verifikasi Email sudah digunakan, tidak ditemukan, atau kedaluwarsa. Silakan minta kode verifikasi baru.',
              };
            }

            const expectedEmailState = {
              attempts: emailChallenge.attempts,
              verifiedAt: emailChallenge.verifiedAt,
              consumedAt: emailChallenge.consumedAt,
              grantTokenHash: emailChallenge.grantTokenHash,
            };
            const consumedEmailChallenge = {
              ...emailChallenge,
              consumedAt: nowIso,
            };
            const emailGrantConsumed = await updateEmailOtpChallenge(
              consumedEmailChallenge,
              expectedEmailState
            );
            if (!emailGrantConsumed) {
              return {
                mode: 'invalid_grant' as const,
                error:
                  'Bukti verifikasi Email sedang digunakan atau sudah tidak berlaku. Silakan verifikasi ulang.',
              };
            }
            reporterEmailVerifiedAt = emailChallenge.verifiedAt;
          }

          // Link to warga_pelapor strictly per anonymity & OTP-verified deduplication policy
          const linkedReporterId = await resolveOrCreateCitizenReporterUnified(currentDb, {
            rawName: effectiveRawName,
            rawPhone: normalizedReporterPhone,
            isAnonymous: normalizedIsAnonymous,
            identityMode: normalizedIdentityMode,
            contactVerificationStatus,
            phoneVerifiedAt: contactVerifiedAt,
            nowIso,
            nowDate: now,
          });

          const rawTrackingToken = generateSecretTrackingToken();
          const trackingTokenHash = hashSecretToken(rawTrackingToken);

          const createdAtValue = nowWib;
          const encryptedReportPhone = normalizedReporterPhone
            ? encryptContactPhone(normalizedReporterPhone)
            : undefined;
          const encryptedReporterEmail = normalizedReporterEmail
            ? encryptContactEmail(normalizedReporterEmail)
            : undefined;

          const enrichPhotoValidation = (photo: ReportPhoto): ReportPhoto => {
            const mid = extractMediaIdFromUrl(photo.url);
            const mediaRec = mid ? resolvedMediaById.get(mid) : undefined;
            const validationSummary = photo.validationSummary ?? mediaRec?.validationSummary;
            const validationStatus =
              photo.validationStatus ??
              validationSummary?.status ??
              mediaRec?.validationStatus;
            return {
              ...photo,
              validationStatus,
              validationSummary,
            };
          };

          const finalPhotos: ReportPhoto[] =
            prePersistedInline.photos.length > 0
              ? prePersistedInline.photos.map((p, idx) =>
                  enrichPhotoValidation({
                    ...p,
                    id: p.id || `ph-${officialId}-${idx + 1}`,
                    uploadedAt: p.uploadedAt || createdAtValue,
                  })
                )
              : prePersistedInline.photoUrl
              ? [
                  enrichPhotoValidation({
                    id: `ph-${officialId}-1`,
                    url: prePersistedInline.photoUrl,
                    uploadedAt: createdAtValue,
                  }),
                ]
              : [];

          const photoValidationSummary = aggregateReportPhotoValidationSummary([
            prePersistedInline.photoValidationSummary,
            ...finalPhotos.map((p) => p.validationSummary),
          ]);

          const withPersistedPhotos: ReportItem = {
            id: officialId,
            title: normalizedTitle,
            description: normalizedDescription,
            category: normalizedCategory,
            subtype: normalizedSubtype,
            status: 'diterima',
            kelurahan: resolvedKelurahan,
            locationName: normalizedLocation,
            coordinates: normalizedCoords,
            reporterName: normalizedReporterName,
            reporterPhone: encryptedReportPhone,
            reporterId: linkedReporterId,
            isAnonymous: normalizedIsAnonymous,
            identityMode: normalizedIdentityMode,
            contactVerificationStatus,
            contactVerifiedAt,
            whatsappUpdatesConsent,
            whatsappUpdatesConsentAt: whatsappUpdatesConsent ? nowIso : undefined,
            submissionSource: 'portal_warga_web',
            hasTrackingToken: true,
            photoUrl: prePersistedInline.photoUrl || finalPhotos[0]?.url || '',
            photos: finalPhotos,
            photoValidationSummary,
            createdAt: createdAtValue,
            createdAtIso: nowIso,
            updatedAt: nowWib,
            upvotes: 1,
            timeline: [],
          };

          // Modul B: Deterministic Smart Duplicate Detection (never auto-deletes, never auto-merges, never auto-upvotes)
          const duplicateAnalysis = analyzeReportDuplicates({
            reportId: officialId,
            title: normalizedTitle,
            description: normalizedDescription,
            category: normalizedCategory,
            subtype: normalizedSubtype,
            locationName: normalizedLocation,
            coordinates: normalizedCoords,
            submittedAtIso: nowIso,
            existingReports: currentDb.reports,
          });

          // Authoritative server-side Trust Index computation (never trust client-supplied verification/status)
          const serverVerification = verifyReportAuthenticity({
            title: normalizedTitle,
            description: normalizedDescription,
            category: normalizedCategory,
            kelurahan: resolvedKelurahan,
            coordinates: normalizedCoords,
            photoUrl: withPersistedPhotos.photoUrl,
            photoValidationStatus: photoValidationSummary?.status,
            reporterPhone: normalizedReporterPhone,
            reporterEmailVerified: Boolean(reporterEmailVerifiedAt),
            isAnonymous: normalizedIsAnonymous,
            existingReports: currentDb.reports,
            duplicateAnalysis,
          });

          const isFlagged = serverVerification.isSuspectedFake;
          const initialStatus: ReportStatus = isFlagged ? 'ditolak' : 'diterima';

          const baseTimeline: ReportTimelineStep[] = [
            {
              id: `t-init-${Date.now()}`,
              status: initialStatus,
              title: isFlagged ? 'Laporan Ditolak (Karantina Audit)' : 'Laporan Diterima',
              description: isFlagged
                ? 'Laporan dikarantina untuk pemeriksaan petugas karena indikasi ketidaksesuaian data.'
                : `Laporan Anda telah berhasil masuk ke basis data CIGAP dengan tiket resmi #${officialId}.`,
              timestamp: createdAtValue,
              createdAtIso: nowIso,
              actor: 'Sistem Portal CIGAP',
            },
          ];

          const internalAuditNote = isFlagged
            ? `PERINGATAN SISTEM: Terdeteksi skor validitas rendah (${serverVerification.trustScore}%). Laporan dikarantina untuk audit posko. Alasan: ${serverVerification.reasons.join('; ')}`
            : `Laporan baru diterima dari kanal warga. Pemeriksaan awal sistem (Skor Indikator: ${serverVerification.trustScore}%, Verdict: ${serverVerification.verdict}).`;

          const cleanPublicAdminNote = isFlagged
            ? 'Laporan tidak memenuhi ketentuan verifikasi dan sedang dalam pemeriksaan petugas.'
            : 'Laporan baru telah diterima dari kanal warga dan sedang menunggu verifikasi petugas.';

          const prepared: StoredReportItem = {
            ...withPersistedPhotos,
            trackingTokenHash,
            reporterEmail: encryptedReporterEmail,
            reporterEmailVerifiedAt,
            status: initialStatus,
            urgency: undefined,
            priorityUpdatedAt: undefined,
            priorityAssignedBy: undefined,
            priorityHistory: undefined,
            assignedDepartment: isFlagged
              ? 'Tim Audit Anti-Fraud Posko CIGAP'
              : 'Posko Pelayanan Cepat Tanggap Ciputat',
            officerName: undefined,
            resolvedPhotoUrl: undefined,
            estimatedCompletion: isFlagged ? 'Dibatalkan (Karantina Audit)' : undefined,
            rejectionReason: isFlagged ? serverVerification.reasons.join('; ') : undefined,
            publicStatusNote: cleanPublicAdminNote,
            adminNotes: cleanPublicAdminNote,
            internalNotes: internalAuditNote,
            verification: serverVerification,
            duplicateAnalysis,
            reportRelation: {
              relationRole: null,
              primaryReportId: null,
              supportingReportIds: [],
              relationStatus: 'none',
            },
            supportingReportCount: 0,
            primaryReportId: null,
            timeline: baseTimeline,
          };

          if (currentDb.reports.some((r) => r.id === prepared.id)) {
            return { mode: 'conflict' as const, officialId: prepared.id };
          }

          const notifMeta = buildStatusNotificationMessage(
            prepared.status,
            prepared.assignedDepartment,
            isFlagged ? buildSafePublicRejectionSummary(prepared) : undefined,
            false
          );

          const newNotification: ReportNotification = {
            id: `notif-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`,
            reportId: prepared.id,
            reportTitle: prepared.title,
            status: prepared.status,
            title: notifMeta.title,
            message: notifMeta.message,
            timestamp: nowWib,
            createdAtIso: nowIso,
            isRead: false,
            type: notifMeta.type,
          };

          currentDb.reports = [prepared, ...currentDb.reports];
          currentDb.notifications = [newNotification, ...currentDb.notifications];

          // Merge newly created inline media records, link all /api/media/med-... IDs to this official report,
          // and immediately revoke pre-submit preview tokens (accessTokenHash = null).
          if (prePersistedInline.createdMediaRecords.length > 0) {
            const existingMedia = Array.isArray(currentDb.mediaObjects)
              ? [...currentDb.mediaObjects]
              : [];
            const existingIds = new Set(existingMedia.map((m) => m.id));
            for (const rec of prePersistedInline.createdMediaRecords) {
              const linkedRec: PgMediaObjectRecord = {
                ...rec,
                reportId: prepared.id,
                accessTokenHash: null,
              };
              if (!existingIds.has(linkedRec.id)) {
                existingMedia.push(linkedRec);
                existingIds.add(linkedRec.id);
              }
            }
            currentDb.mediaObjects = existingMedia;
          }

          const linkedMediaIds = new Set<string>();
          const primaryMid = extractMediaIdFromUrl(prepared.photoUrl);
          if (primaryMid) linkedMediaIds.add(primaryMid);
          for (const p of prepared.photos || []) {
            const mid = extractMediaIdFromUrl(p.url);
            if (mid) linkedMediaIds.add(mid);
          }
          if (linkedMediaIds.size > 0) {
            currentDb.mediaObjects = (currentDb.mediaObjects || []).map((m) =>
              linkedMediaIds.has(m.id)
                ? { ...m, reportId: prepared.id, accessTokenHash: null }
                : m
            );
          }

          // Modul C: Mandatory atomic audit events inside same DB transaction
          appendAuditLog(currentDb, {
            actorId: 'citizen-portal',
            actorName: normalizedIsAnonymous ? 'Warga Anonim' : 'Portal Warga CiGap',
            actorRole: 'SYSTEM',
            action: 'REPORT_CREATED',
            targetType: 'report',
            targetId: prepared.id,
            details: `Laporan #${prepared.id} berhasil dibuat (${prepared.category}, Kel. ${prepared.kelurahan}, status awal: ${prepared.status}).`,
            reason: isFlagged ? 'Laporan masuk karantina audit awal' : 'Pengaduan warga diterima sistem',
            metadata: {
              reportId: prepared.id,
              category: prepared.category,
              kelurahan: prepared.kelurahan,
              status: prepared.status,
              identityMode: normalizedIdentityMode,
              photoCount: finalPhotos.length,
            },
            ip: getClientIp(req),
          });

          appendAuditLog(currentDb, {
            actorId: 'system-ticketing',
            actorName: 'Sistem Tiket CiGap',
            actorRole: 'SYSTEM',
            action: 'TICKET_ISSUED',
            targetType: 'report',
            targetId: prepared.id,
            details: `Nomor tiket resmi ${prepared.id} dan token pelacakan privat diterbitkan.`,
            metadata: {
              reportId: prepared.id,
              hasTrackingToken: true,
              status: prepared.status,
            },
            ip: getClientIp(req),
          });

          const loggedMediaAuditIds = new Set<string>();
          for (const photo of finalPhotos) {
            const mid = extractMediaIdFromUrl(photo.url);
            if (mid && loggedMediaAuditIds.has(mid)) continue;
            if (mid) loggedMediaAuditIds.add(mid);
            if (!photo.validationSummary) continue;
            const photoAuditAction =
              photo.validationSummary.status === 'needs_review'
                ? 'PHOTO_VALIDATION_NEEDS_REVIEW'
                : 'PHOTO_VALIDATION_PASSED';
            appendAuditLog(currentDb, {
              actorId: 'system-media-validator',
              actorName: 'Validator Teknis Foto CiGap',
              actorRole: 'SYSTEM',
              action: photoAuditAction,
              targetType: 'media',
              targetId: mid || prepared.id,
              details: `Pemeriksaan foto bukti untuk laporan #${prepared.id}: ${photo.validationSummary.status}.`,
              reason: photo.validationSummary.userMessage,
              metadata: {
                reportId: prepared.id,
                mediaId: mid,
                validationStatus: photo.validationSummary.status,
                detectedMime: photo.validationSummary.detectedMime ?? null,
                width: photo.validationSummary.width ?? null,
                height: photo.validationSummary.height ?? null,
                sizeBytes: photo.validationSummary.sizeBytes ?? null,
                exifStatus: photo.validationSummary.exifStatus ?? 'absent',
              },
              ip: getClientIp(req),
            });
          }

          if (duplicateAnalysis.candidates.length > 0) {
            appendAuditLog(currentDb, {
              actorId: 'system-duplicate-detector',
              actorName: 'Detektor Laporan Serupa CiGap',
              actorRole: 'SYSTEM',
              action: 'DUPLICATE_CANDIDATES_DETECTED',
              targetType: 'relation',
              targetId: prepared.id,
              details: `Ditemukan ${duplicateAnalysis.candidates.length} kandidat laporan serupa untuk #${prepared.id} (risiko: ${duplicateAnalysis.overallRisk}, skor tertinggi: ${duplicateAnalysis.topScore}/100).`,
              reason: 'Pemeriksaan kemiripan spasial 250m & konten untuk tinjauan petugas',
              metadata: {
                reportId: prepared.id,
                overallRisk: duplicateAnalysis.overallRisk,
                topScore: duplicateAnalysis.topScore,
                candidateCount: duplicateAnalysis.candidates.length,
                candidateIds: duplicateAnalysis.candidates.map((c) => c.candidateReportId),
              },
              ip: getClientIp(req),
            });
          }

          if (idempotencyKey) {
            currentDb.idempotencyRecords = [
              ...(currentDb.idempotencyRecords || []),
              { key: idempotencyKey, reportId: prepared.id, createdAtMs: nowMs },
            ];
          }
          await saveDatabaseUnified(currentDb);
          db = currentDb;

          return {
            mode: 'created' as const,
            prepared,
            newNotification,
            rawTrackingToken,
          };
        });
      } catch (txErr) {
        await cleanupPrePersistedInline();
        throw txErr;
      }

      if (result.mode === 'invalid_grant') {
        await cleanupPrePersistedInline();
        res.status(400).json({ error: result.error });
        return;
      }

      if (result.mode === 'invalid_media') {
        await cleanupPrePersistedInline();
        res.status(400).json({ error: result.error });
        return;
      }

      if (result.mode === 'conflict') {
        await cleanupPrePersistedInline();
        res.status(409).json({
          error: `Konflik ID laporan #${result.officialId} terdeteksi. Silakan kirim ulang laporan Anda.`,
        });
        return;
      }

      if (result.mode === 'idempotent') {
        await cleanupPrePersistedInline();
        res.status(200).json({
          report: sanitizeTrackingReport(result.prepared),
          notification: result.newNotification,
          idempotentReplay: true,
        });
        return;
      }

      if (!isReportQuarantinedOrRejected(result.prepared)) {
        const publicReport = sanitizePublicReport(result.prepared);
        broadcastEvent('report_created', {
          report: publicReport,
          notification: result.newNotification,
        });
      }

      res.status(201).json({
        report: sanitizeTrackingReport(result.prepared),
        notification: result.newNotification,
        trackingToken: result.rawTrackingToken,
      });
    } catch (err) {
      if (err instanceof InlineMediaStorageError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Create report error:', err);
      res.status(500).json({ error: 'Gagal menyimpan laporan baru ke basis data.' });
    }
  });

  // Update status, estimation, department, field assignment, and notes (role-enforced + audit-logged)
  app.patch('/api/reports/:id/status', requireStaffAuth('canViewDashboard'), async (req: Request, res: Response) => {
    try {
      const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
      const reportId = req.params.id;
      const {
        status,
        publicStatusNote,
        adminNote,
        internalNote,
        assignedDepartment,
        assignedStaffId,
        officerName,
        resolvedPhotoUrl,
        estimatedCompletionDate,
        isDelayed,
        delayReason,
        rejectionReason,
        urgency,
        priorityReason,
      } = req.body as {
        status: ReportStatus;
        publicStatusNote?: string;
        adminNote?: string;
        internalNote?: string;
        assignedDepartment?: string;
        assignedStaffId?: string | null;
        officerName?: string;
        resolvedPhotoUrl?: string;
        estimatedCompletionDate?: string;
        isDelayed?: boolean;
        delayReason?: string;
        rejectionReason?: string;
        urgency?: UrgencyLevel | null;
        priorityReason?: string;
      };

      const validStatuses: ReportStatus[] = [
        'diterima',
        'diverifikasi',
        'dalam_peninjauan',
        'diteruskan_ke_dinas',
        'tindak_lanjut',
        'menunggu_tindak_lanjut',
        'selesai',
        'ditolak',
      ];
      if (!status || !validStatuses.includes(status)) {
        res.status(400).json({ error: 'Status laporan tidak valid.' });
        return;
      }

      // Role-specific transition & capability enforcement
      if (session.role === 'VERIFIKATOR') {
        const allowedForVerifikator: ReportStatus[] = ['diverifikasi', 'dalam_peninjauan', 'ditolak'];
        if (!allowedForVerifikator.includes(status)) {
          res.status(403).json({
            error: 'Verifikator hanya diizinkan melakukan verifikasi, peninjauan, atau karantina/penolakan laporan.',
          });
          return;
        }
        if (assignedStaffId !== undefined || urgency !== undefined) {
          res.status(403).json({
            error: 'Verifikator tidak memiliki izin untuk mengubah penugasan petugas lapangan atau prioritas.',
          });
          return;
        }
      } else if (session.role === 'PETUGAS_LAPANGAN') {
        const allowedForField: ReportStatus[] = [
          'tindak_lanjut',
          'menunggu_tindak_lanjut',
          'selesai',
        ];
        if (!allowedForField.includes(status)) {
          res.status(403).json({
            error: 'Petugas lapangan hanya dapat memperbarui progres penanganan (Dalam Penanganan, Menunggu Tindak Lanjut, atau Selesai).',
          });
          return;
        }
        if (assignedDepartment !== undefined || assignedStaffId !== undefined || urgency !== undefined) {
          res.status(403).json({
            error: 'Petugas lapangan tidak memiliki izin untuk mengubah disposisi dinas, penugasan, atau prioritas.',
          });
          return;
        }
      }

      // Role-level permission check for setting/clearing resolution photo
      if (resolvedPhotoUrl !== undefined && !hasStaffPermission(session.role, 'canUploadFieldPhoto')) {
        res.status(403).json({
          error: 'Peran Anda tidak memiliki izin untuk mengunggah atau mengubah foto hasil penanganan.',
        });
        return;
      }

      const trimmedIncomingResolvedPhoto =
        typeof resolvedPhotoUrl === 'string' ? resolvedPhotoUrl.trim() : undefined;
      const requestAllowedOrigins = getAllowedOrigins(req);

      let validatedIncomingResolvedPhoto: string | undefined;
      if (
        trimmedIncomingResolvedPhoto &&
        !trimmedIncomingResolvedPhoto.startsWith('data:image/')
      ) {
        const sanitized = sanitizePublicPhotoUrl(trimmedIncomingResolvedPhoto, {
          allowedOrigins: requestAllowedOrigins,
        });
        if (!sanitized) {
          res.status(400).json({
            error:
              'URL foto hasil penyelesaian tidak valid. Unggah foto melalui form resmi atau gunakan aset internal CiGap.',
          });
          return;
        }
        validatedIncomingResolvedPhoto = sanitized;
      }

      // Persist any inline resolved photo via private media storage BEFORE acquiring DB lock
      let prePersistedResolvedPhoto: { url: string; mediaRecord: PgMediaObjectRecord } | null = null;
      if (trimmedIncomingResolvedPhoto && trimmedIncomingResolvedPhoto.startsWith('data:image/')) {
        prePersistedResolvedPhoto = await persistInlineDataUrlUnified(trimmedIncomingResolvedPhoto, {
          prefix: `resolved-${reportId}`,
          kind: 'hasil_penanganan',
          uploadedBy: session.staffId || 'staff',
          reportId,
        });
      }

      const cleanupResolvedMedia = async () => {
        if (prePersistedResolvedPhoto?.mediaRecord) {
          await deletePrivateMediaObject(prePersistedResolvedPhoto.mediaRecord, getUploadsDir(), {
            maxRetries: 1,
            retryDelayMs: 50,
          }).catch(() => {});
        }
      };

      let outcome;
      try {
        outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const idx = currentDb.reports.findIndex((r) => r.id === reportId);
        if (idx === -1) {
          return { status: 'not_found' as const };
        }

        const existing = currentDb.reports[idx];

        // Field officers may ONLY update reports assigned to them
        if (
          hasStaffPermission(session.role, 'onlyAssignedReports') &&
          !isReportAssignedToStaff(existing, session)
        ) {
          return { status: 'forbidden_unassigned' as const };
        }

        const now = new Date();
        const nowWib = formatWibNow(now);
        const nowIso = now.toISOString();

        let finalResolvedPhoto: string | undefined;
        if (prePersistedResolvedPhoto) {
          finalResolvedPhoto = `/api/media/${prePersistedResolvedPhoto.mediaRecord.id}`;
        } else if (validatedIncomingResolvedPhoto) {
          finalResolvedPhoto = validatedIncomingResolvedPhoto;
        } else if (trimmedIncomingResolvedPhoto === '') {
          finalResolvedPhoto = undefined;
        } else {
          finalResolvedPhoto = existing.resolvedPhotoUrl;
        }

        if (prePersistedResolvedPhoto) {
          const existingMedia = Array.isArray(currentDb.mediaObjects)
            ? [...currentDb.mediaObjects]
            : [];
          if (!existingMedia.some((m) => m.id === prePersistedResolvedPhoto!.mediaRecord.id)) {
            existingMedia.push({
              ...prePersistedResolvedPhoto.mediaRecord,
              reportId,
              accessTokenHash: null,
            });
          } else {
            for (let mi = 0; mi < existingMedia.length; mi += 1) {
              if (existingMedia[mi].id === prePersistedResolvedPhoto!.mediaRecord.id) {
                existingMedia[mi] = { ...existingMedia[mi], reportId, accessTokenHash: null };
              }
            }
          }
          currentDb.mediaObjects = existingMedia;
        } else if (
          validatedIncomingResolvedPhoto &&
          validatedIncomingResolvedPhoto.startsWith('/api/media/')
        ) {
          const cleanMediaId = extractMediaIdFromUrl(validatedIncomingResolvedPhoto);
          if (!cleanMediaId) {
            return { status: 'invalid_media' as const };
          }
          let mediaRecord =
            (currentDb.mediaObjects || []).find((m) => m.id === cleanMediaId) || null;
          if (!mediaRecord && isPostgresDriverEnabled()) {
            const pgCtx = await getMediaAccessContextFromPg(cleanMediaId);
            mediaRecord = pgCtx.record;
          }
          if (!mediaRecord) {
            return { status: 'invalid_media' as const };
          }
          // Cross-report isolation: prevent attaching media owned by another citizen's report
          if (mediaRecord.reportId && mediaRecord.reportId !== reportId) {
            return { status: 'forbidden_media_cross_report' as const };
          }
          if (
            hasStaffPermission(session.role, 'onlyAssignedReports') &&
            !mediaRecord.reportId &&
            mediaRecord.uploadedBy &&
            mediaRecord.uploadedBy !== session.staffId
          ) {
            return { status: 'forbidden_media_cross_report' as const };
          }

          finalResolvedPhoto = `/api/media/${cleanMediaId}`;
          const nextMediaList = Array.isArray(currentDb.mediaObjects)
            ? [...currentDb.mediaObjects]
            : [];
          const existingIdx = nextMediaList.findIndex((m) => m.id === cleanMediaId);
          const linkedRecord: PgMediaObjectRecord = {
            ...mediaRecord,
            reportId,
            accessTokenHash: null,
          };
          if (existingIdx >= 0) {
            nextMediaList[existingIdx] = linkedRecord;
          } else {
            nextMediaList.push(linkedRecord);
          }
          currentDb.mediaObjects = nextMediaList;
        }

        // Resolve assigned staff if provided by ADMIN_POSKO or SUPER_ADMIN
        let nextAssignedStaffId = existing.assignedStaffId;
        let nextAssignedStaffName = existing.assignedStaffName;
        let nextOfficerName =
          officerName !== undefined ? officerName.trim() || undefined : existing.officerName;

        if (assignedStaffId !== undefined && hasStaffPermission(session.role, 'canAssignDept')) {
          if (!assignedStaffId) {
            nextAssignedStaffId = undefined;
            nextAssignedStaffName = undefined;
          } else {
            const staffTarget = (currentDb.staffUsers || []).find(
              (u) => u.id === assignedStaffId && u.isActive
            );
            if (!staffTarget) {
              return { status: 'invalid_assignee' as const };
            }
            nextAssignedStaffId = staffTarget.id;
            nextAssignedStaffName = staffTarget.fullName;
            if (!nextOfficerName) {
              nextOfficerName = staffTarget.fullName;
            }
          }
        }

        const nextAssignedDept =
          hasStaffPermission(session.role, 'canAssignDept') && assignedDepartment
            ? assignedDepartment
            : existing.assignedDepartment;

        const statusInfo = STATUS_LABELS[status];
        const defaultDescription =
          status === 'diteruskan_ke_dinas'
            ? `Laporan telah diteruskan kepada ${nextAssignedDept || 'dinas terkait'} untuk ditindaklanjuti.`
            : status === 'ditolak'
            ? 'Laporan tidak dapat diproses lebih lanjut setelah pemeriksaan petugas.'
            : statusInfo?.description || `Status diperbarui menjadi ${statusInfo?.label || status}.`;

        const requestedPublicNote =
          typeof publicStatusNote === 'string' && publicStatusNote.trim()
            ? publicStatusNote.trim()
            : typeof adminNote === 'string' && adminNote.trim()
            ? adminNote.trim()
            : '';
        const noteText = requestedPublicNote || defaultDescription;

        const actorLabel = `${session.fullName} (${session.department || nextAssignedDept || 'Posko CiGap'})`;

        const newStep: ReportTimelineStep = {
          id: `t-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`,
          status,
          title: statusInfo?.label || status,
          description: noteText,
          timestamp: nowWib,
          createdAtIso: nowIso,
          actor: actorLabel,
          photoUrl: finalResolvedPhoto && status === 'selesai' ? finalResolvedPhoto : undefined,
        };

        const validUrgencies: UrgencyLevel[] = ['rendah', 'sedang', 'tinggi', 'darurat'];
        const hasPriorityPayload = urgency !== undefined && hasStaffPermission(session.role, 'canSetPriority');
        const normalizedNextUrgency: UrgencyLevel | undefined =
          urgency === null || (urgency as unknown as string) === ''
            ? undefined
            : validUrgencies.includes(urgency as UrgencyLevel)
            ? (urgency as UrgencyLevel)
            : existing.urgency;

        const priorityChanged = hasPriorityPayload && normalizedNextUrgency !== existing.urgency;
        const nextPriorityHistory: PriorityHistoryEntry[] = Array.isArray(existing.priorityHistory)
          ? [...existing.priorityHistory]
          : [];

        if (priorityChanged) {
          nextPriorityHistory.push({
            id: `prio-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`,
            previousPriority: existing.urgency,
            newPriority: normalizedNextUrgency,
            reason: priorityReason?.trim() || undefined,
            actor: actorLabel,
            timestamp: nowWib,
            createdAtIso: nowIso,
          });
        }

        const estimateChanged =
          Boolean(estimatedCompletionDate) && estimatedCompletionDate !== existing.estimatedCompletionDate;
        const delayTriggered = Boolean(isDelayed) || (estimateChanged && Boolean(existing.estimatedCompletionDate));

        const nextInternalNotes =
          typeof internalNote === 'string' && internalNote.trim()
            ? `${existing.internalNotes ? `${existing.internalNotes}\n` : ''}[${nowWib} - ${session.fullName}]: ${internalNote.trim()}`
            : existing.internalNotes;

        let updated: StoredReportItem = {
          ...existing,
          status,
          urgency: hasPriorityPayload ? normalizedNextUrgency : existing.urgency,
          priorityUpdatedAt: priorityChanged ? nowWib : existing.priorityUpdatedAt,
          priorityAssignedBy: priorityChanged ? actorLabel : existing.priorityAssignedBy,
          priorityHistory: nextPriorityHistory.length > 0 ? nextPriorityHistory : existing.priorityHistory,
          publicStatusNote: noteText,
          adminNotes: noteText,
          internalNotes: nextInternalNotes,
          assignedDepartment: nextAssignedDept,
          assignedStaffId: nextAssignedStaffId,
          assignedStaffName: nextAssignedStaffName,
          officerName: nextOfficerName,
          resolvedPhotoUrl: finalResolvedPhoto,
          estimatedCompletionDate:
            estimatedCompletionDate !== undefined ? estimatedCompletionDate || undefined : existing.estimatedCompletionDate,
          estimatedUpdatedAt:
            estimatedCompletionDate !== undefined || delayTriggered ? nowWib : existing.estimatedUpdatedAt,
          isDelayed: isDelayed !== undefined ? isDelayed : existing.isDelayed,
          delayReason: delayReason !== undefined ? delayReason.trim() || undefined : existing.delayReason,
          rejectionReason:
            status === 'ditolak'
              ? rejectionReason?.trim() || noteText
              : existing.rejectionReason,
          verification: existing.verification
            ? {
                ...existing.verification,
                reviewedByAdmin:
                  status === 'diverifikasi' || status === 'dalam_peninjauan' || status === 'ditolak'
                    ? true
                    : existing.verification.reviewedByAdmin,
                fraudAction:
                  status === 'ditolak'
                    ? 'ditolak_hoaks'
                    : status === 'diverifikasi' || status === 'dalam_peninjauan'
                    ? 'lolos'
                    : existing.verification.fraudAction,
              }
            : existing.verification,
          updatedAt: nowWib,
          timeline: [...existing.timeline, newStep],
        };

        currentDb.reports[idx] = updated;

        // Always revoke any residual preview token on media linked to a rejected/quarantined report
        if (status === 'ditolak' || isReportQuarantinedOrRejected(updated)) {
          currentDb.mediaObjects = (currentDb.mediaObjects || []).map((m) =>
            m.reportId === updated.id || isMediaIdReferencedOnReport(updated, m.id)
              ? { ...m, accessTokenHash: null }
              : m
          );

          // Non-destructive detachment: if a rejected report had active primary/supporting/pending relations, unlink them cleanly
          const hadActiveRelation =
            Boolean(updated.primaryReportId) ||
            (updated.reportRelation?.supportingReportIds?.length ?? 0) > 0 ||
            updated.reportRelation?.relationStatus === 'confirmed_supporting' ||
            updated.reportRelation?.relationStatus === 'related_pending';

          if (hadActiveRelation) {
            currentDb.reports = currentDb.reports.map((rep) => {
              if (rep.id === updated.id) {
                return {
                  ...rep,
                  primaryReportId: null,
                  supportingReportCount: 0,
                  reportRelation: {
                    relationRole: null,
                    primaryReportId: null,
                    supportingReportIds: [],
                    relationStatus: 'none',
                    relationUpdatedAt: nowIso,
                    relationUpdatedBy: session.fullName,
                    relationReason: 'Relasi dinonaktifkan karena laporan berstatus ditolak',
                  },
                  duplicateAnalysis: rep.duplicateAnalysis
                    ? {
                        ...rep.duplicateAnalysis,
                        candidates: rep.duplicateAnalysis.candidates.map((c) =>
                          c.reviewStatus === 'confirmed_related'
                            ? {
                                ...c,
                                reviewStatus: 'unlinked' as const,
                                reviewedBy: session.fullName,
                                reviewedAt: nowIso,
                              }
                            : c
                        ),
                      }
                    : rep.duplicateAnalysis,
                };
              }

              const rel = rep.reportRelation;
              const pointsToRejected =
                rep.primaryReportId === updated.id || rel?.primaryReportId === updated.id;
              const listsRejectedChild = Boolean(rel?.supportingReportIds?.includes(updated.id));
              const hasPendingCand = Boolean(
                rep.duplicateAnalysis?.candidates?.some(
                  (c) => c.candidateReportId === updated.id && c.reviewStatus === 'confirmed_related'
                )
              );

              if (!pointsToRejected && !listsRejectedChild && !hasPendingCand) {
                return rep;
              }

              const nextSupporting = (rel?.supportingReportIds || []).filter(
                (id) => id !== updated.id
              );
              const nextPrimary = pointsToRejected
                ? null
                : rep.primaryReportId ?? rel?.primaryReportId ?? null;

              let nextRel: ReportRelationInfo = rel || {
                relationRole: null,
                primaryReportId: null,
                supportingReportIds: [],
                relationStatus: 'none',
              };
              if (nextSupporting.length > 0) {
                nextRel = {
                  relationRole: 'primary',
                  primaryReportId: null,
                  supportingReportIds: nextSupporting,
                  relationStatus: 'confirmed_supporting',
                  relationUpdatedAt: nowIso,
                  relationUpdatedBy: session.fullName,
                  relationReason: rel?.relationReason,
                };
              } else if (nextPrimary) {
                nextRel = {
                  relationRole: 'supporting',
                  primaryReportId: nextPrimary,
                  supportingReportIds: [],
                  relationStatus: 'confirmed_supporting',
                  relationUpdatedAt: nowIso,
                  relationUpdatedBy: session.fullName,
                  relationReason: rel?.relationReason,
                };
              } else {
                nextRel = {
                  relationRole: null,
                  primaryReportId: null,
                  supportingReportIds: [],
                  relationStatus: 'none',
                  relationUpdatedAt: nowIso,
                  relationUpdatedBy: session.fullName,
                  relationReason: 'Relasi dinonaktifkan karena laporan terkait ditolak',
                };
              }

              return {
                ...rep,
                primaryReportId: nextPrimary,
                supportingReportCount: nextSupporting.length,
                reportRelation: nextRel,
                duplicateAnalysis: rep.duplicateAnalysis
                  ? {
                      ...rep.duplicateAnalysis,
                      candidates: rep.duplicateAnalysis.candidates.map((c) =>
                        c.candidateReportId === updated.id && c.reviewStatus === 'confirmed_related'
                          ? {
                              ...c,
                              reviewStatus: 'unlinked' as const,
                              reviewedBy: session.fullName,
                              reviewedAt: nowIso,
                            }
                          : c
                      ),
                    }
                  : rep.duplicateAnalysis,
              };
            });
            updated = currentDb.reports[idx];
          }
        }

        const notifMeta = buildStatusNotificationMessage(
          status,
          updated.assignedDepartment,
          status === 'ditolak' ? buildSafePublicRejectionSummary(updated) : undefined,
          delayTriggered && status === existing.status
        );

        const createdNotifications: ReportNotification[] = [];
        const mainNotif: ReportNotification = {
          id: `notif-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`,
          reportId: updated.id,
          reportTitle: updated.title,
          status: updated.status,
          title: notifMeta.title,
          message: notifMeta.message,
          timestamp: nowWib,
          createdAtIso: nowIso,
          isRead: false,
          type: notifMeta.type,
        };
        createdNotifications.push(mainNotif);

        if (delayTriggered && status !== existing.status) {
          createdNotifications.push({
            id: `notif-delay-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`,
            reportId: updated.id,
            reportTitle: updated.title,
            status: updated.status,
            title: 'Pembaruan Estimasi Penanganan',
            message: 'Penanganan membutuhkan waktu tambahan. Estimasi penyelesaian telah diperbarui.',
            timestamp: nowWib,
            createdAtIso: nowIso,
            isRead: false,
            type: 'delay',
          });
        }

        currentDb.notifications = [...createdNotifications, ...currentDb.notifications];

        const isVerificationDecision =
          status === 'diverifikasi' ||
          status === 'dalam_peninjauan' ||
          status === 'ditolak' ||
          (existing.status === 'diterima' && status !== existing.status);

        if (isVerificationDecision) {
          appendAuditLog(currentDb, {
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: 'OFFICER_VERIFICATION_DECISION',
            targetType: 'report',
            targetId: updated.id,
            details: `Keputusan verifikasi petugas pada #${updated.id}: status=${updated.status}${updated.verification?.fraudAction ? ` (${updated.verification.fraudAction})` : ''}.`,
            reason: rejectionReason?.trim() || noteText,
            metadata: {
              reportId: updated.id,
              fromStatus: existing.status,
              toStatus: updated.status,
              fraudAction: updated.verification?.fraudAction ?? null,
            },
            ip: getClientIp(req),
          });
        }

        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: 'REPORT_STATUS_UPDATED',
          targetType: 'report',
          targetId: updated.id,
          details: `Memperbarui laporan #${updated.id}: ${existing.status} -> ${updated.status}${updated.assignedStaffName ? ` (Petugas: ${updated.assignedStaffName})` : ''}.`,
          reason: delayReason?.trim() || rejectionReason?.trim() || noteText,
          metadata: {
            reportId: updated.id,
            fromStatus: existing.status,
            toStatus: updated.status,
            assignedDepartment: updated.assignedDepartment ?? null,
            assignedStaffId: updated.assignedStaffId ?? null,
          },
          ip: getClientIp(req),
        });
        await saveDatabaseUnified(currentDb);
        db = currentDb;

        return { status: 'ok' as const, updated, createdNotifications };
        });
      } catch (txErr) {
        await cleanupResolvedMedia();
        throw txErr;
      }

      if (outcome.status === 'not_found') {
        await cleanupResolvedMedia();
        res.status(404).json({ error: `Laporan #${reportId} tidak ditemukan.` });
        return;
      }
      if (outcome.status === 'forbidden_unassigned') {
        await cleanupResolvedMedia();
        res.status(403).json({
          error: 'Akses ditolak. Anda hanya dapat memperbarui laporan yang ditugaskan kepada Anda.',
        });
        return;
      }
      if (outcome.status === 'invalid_assignee') {
        await cleanupResolvedMedia();
        res.status(400).json({ error: 'Petugas yang ditugaskan tidak ditemukan atau tidak aktif.' });
        return;
      }
      if (outcome.status === 'invalid_media') {
        await cleanupResolvedMedia();
        res.status(400).json({
          error: 'Media foto hasil tidak ditemukan pada penyimpanan internal.',
        });
        return;
      }
      if (outcome.status === 'forbidden_media_cross_report') {
        await cleanupResolvedMedia();
        res.status(403).json({
          error: 'Media foto ini sudah terhubung dengan laporan lain dan tidak dapat digunakan ulang.',
        });
        return;
      }

      if (isReportQuarantinedOrRejected(outcome.updated)) {
        broadcastEvent('report_deleted', { reportId: outcome.updated.id });
      } else {
        const publicReport = sanitizePublicReport(outcome.updated, {
          allowedOrigins: requestAllowedOrigins,
        });
        broadcastEvent('report_updated', {
          report: publicReport,
          notifications: outcome.createdNotifications,
        });
      }

      res.json({
        report: sanitizeStaffReport(outcome.updated),
        notifications: outcome.createdNotifications,
      });
    } catch (err) {
      if (err instanceof InlineMediaStorageError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Update status error:', err);
      res.status(500).json({ error: 'Gagal memperbarui status laporan.' });
    }
  });

  // Modul B: Review duplicate candidate / confirm primary-supporting relation (VERIFIKATOR, ADMIN_POSKO, SUPER_ADMIN)
  // NEVER auto-deletes reports, NEVER auto-merges citizen tickets, NEVER modifies tracking tokens, NEVER adds upvotes.
  app.post(
    '/api/admin/reports/:id/relations',
    requireStaffAuth('canVerify'),
    async (req: Request, res: Response) => {
      try {
        const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
        const reportId = req.params.id;
        const body = req.body as {
          action?: unknown;
          relatedReportId?: unknown;
          primaryReportId?: unknown;
          reason?: unknown;
        };

        const action = typeof body?.action === 'string' ? body.action.trim() : '';
        const relatedReportId =
          typeof body?.relatedReportId === 'string' ? body.relatedReportId.trim() : '';
        const requestedPrimaryId =
          typeof body?.primaryReportId === 'string' && body.primaryReportId.trim()
            ? body.primaryReportId.trim()
            : undefined;
        const safeReason =
          typeof body?.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 300)
            : undefined;

        const validActions = new Set([
          'mark_related',
          'confirm_supporting',
          'mark_not_duplicate',
          'unlink_relation',
        ]);
        if (!validActions.has(action)) {
          res.status(400).json({ error: 'Aksi relasi laporan tidak valid.' });
          return;
        }
        if (!relatedReportId) {
          res.status(400).json({ error: 'ID laporan terkait (relatedReportId) wajib diisi.' });
          return;
        }
        if (relatedReportId === reportId) {
          res.status(400).json({ error: 'Laporan tidak dapat dihubungkan dengan dirinya sendiri.' });
          return;
        }
        if (
          action === 'confirm_supporting' &&
          requestedPrimaryId &&
          requestedPrimaryId !== reportId &&
          requestedPrimaryId !== relatedReportId
        ) {
          res.status(400).json({
            error: 'Laporan utama harus merupakan salah satu dari kedua laporan yang ditinjau.',
          });
          return;
        }

        const outcome = await withDatabaseWriteLock(async () => {
          const currentDb = await loadDatabaseUnified();
          const idxA = currentDb.reports.findIndex((r) => r.id === reportId);
          const idxB = currentDb.reports.findIndex((r) => r.id === relatedReportId);
          if (idxA === -1 || idxB === -1) {
            return { status: 'not_found' as const };
          }

          const reportA = currentDb.reports[idxA];
          const reportB = currentDb.reports[idxB];
          const nowIso = new Date().toISOString();

          const upsertCandidateReview = (
            owner: StoredReportItem,
            other: StoredReportItem,
            reviewStatus: 'confirmed_related' | 'not_duplicate' | 'unlinked'
          ): DuplicateAnalysisResult => {
            const existingAnalysis = owner.duplicateAnalysis;
            const manualEntry = buildManualCandidateEntry(owner, other, reviewStatus, {
              reviewedBy: session.fullName,
              reviewedAt: nowIso,
              reviewNote: safeReason,
            });
            if (!existingAnalysis) {
              return {
                overallRisk: reviewStatus === 'confirmed_related' ? 'medium' : 'low',
                topScore: reviewStatus === 'confirmed_related' ? 60 : 0,
                radiusMeters: 250,
                checkedAt: nowIso,
                candidates: [manualEntry],
              };
            }

            let found = false;
            const nextCandidates = existingAnalysis.candidates.map((cand) => {
              if (cand.candidateReportId !== other.id) return cand;
              found = true;
              return {
                ...cand,
                reviewStatus,
                reviewedBy: session.fullName,
                reviewedAt: nowIso,
                reviewNote: safeReason,
              };
            });

            if (!found) {
              nextCandidates.push(manualEntry);
            }

            return {
              ...existingAnalysis,
              candidates: nextCandidates,
            };
          };

          const baseRelation = (rep: StoredReportItem): ReportRelationInfo => ({
            relationRole: rep.reportRelation?.relationRole ?? null,
            primaryReportId: rep.primaryReportId ?? rep.reportRelation?.primaryReportId ?? null,
            supportingReportIds: Array.isArray(rep.reportRelation?.supportingReportIds)
              ? [...rep.reportRelation!.supportingReportIds]
              : [],
            relationStatus: rep.reportRelation?.relationStatus ?? 'none',
            relationUpdatedAt: rep.reportRelation?.relationUpdatedAt,
            relationUpdatedBy: rep.reportRelation?.relationUpdatedBy,
            relationReason: rep.reportRelation?.relationReason,
          });

          let nextA: StoredReportItem = { ...reportA };
          let nextB: StoredReportItem = { ...reportB };
          let auditAction = 'REPORT_RELATION_CREATED';
          let primaryReportIdForMeta: string | null = null;
          let supportingCountForMeta = 0;

          if (action === 'mark_related') {
            const validation = validateMarkRelatedGraph(
              currentDb.reports,
              reportA.id,
              reportB.id
            );
            if (!validation.ok && 'error' in validation) {
              return {
                status: validation.statusCode === 409 ? ('conflict_chain' as const) : ('invalid_state' as const),
                error: validation.error,
              };
            }
            const relA = baseRelation(reportA);
            const relB = baseRelation(reportB);
            nextA.duplicateAnalysis = upsertCandidateReview(reportA, reportB, 'confirmed_related');
            nextB.duplicateAnalysis = upsertCandidateReview(reportB, reportA, 'confirmed_related');
            nextA.reportRelation = {
              ...relA,
              relationStatus:
                relA.relationStatus === 'confirmed_supporting'
                  ? 'confirmed_supporting'
                  : 'related_pending',
              relationUpdatedAt: nowIso,
              relationUpdatedBy: session.fullName,
              relationReason: safeReason || 'Ditandai laporan terkait oleh petugas',
            };
            nextB.reportRelation = {
              ...relB,
              relationStatus:
                relB.relationStatus === 'confirmed_supporting'
                  ? 'confirmed_supporting'
                  : 'related_pending',
              relationUpdatedAt: nowIso,
              relationUpdatedBy: session.fullName,
              relationReason: safeReason || 'Ditandai laporan terkait oleh petugas',
            };
            auditAction = 'REPORT_RELATION_CREATED';
          } else if (action === 'confirm_supporting') {
            const primaryId = requestedPrimaryId || relatedReportId;
            const primaryOrig = primaryId === reportA.id ? reportA : reportB;
            const supportingOrig = primaryId === reportA.id ? reportB : reportA;

            const graphCheck = validateConfirmSupportingGraph(
              currentDb.reports,
              primaryOrig.id,
              supportingOrig.id
            );
            if (!graphCheck.ok && 'error' in graphCheck) {
              return {
                status:
                  graphCheck.statusCode === 409
                    ? ('conflict_chain' as const)
                    : ('invalid_state' as const),
                error: graphCheck.error,
              };
            }

            const relPrimary = baseRelation(primaryOrig);
            const nextSupportingIds = Array.from(
              new Set([
                ...relPrimary.supportingReportIds.filter((id) => id !== primaryOrig.id),
                supportingOrig.id,
              ])
            );

            const updatedPrimary: StoredReportItem = {
              ...primaryOrig,
              primaryReportId: null,
              supportingReportCount: nextSupportingIds.length,
              duplicateAnalysis: upsertCandidateReview(primaryOrig, supportingOrig, 'confirmed_related'),
              reportRelation: {
                relationRole: 'primary',
                primaryReportId: null,
                supportingReportIds: nextSupportingIds,
                relationStatus: 'confirmed_supporting',
                relationUpdatedAt: nowIso,
                relationUpdatedBy: session.fullName,
                relationReason: safeReason || 'Dikonfirmasi sebagai laporan utama',
              },
            };

            const updatedSupporting: StoredReportItem = {
              ...supportingOrig,
              primaryReportId: primaryOrig.id,
              supportingReportCount: 0,
              duplicateAnalysis: upsertCandidateReview(supportingOrig, primaryOrig, 'confirmed_related'),
              reportRelation: {
                relationRole: 'supporting',
                primaryReportId: primaryOrig.id,
                supportingReportIds: [],
                relationStatus: 'confirmed_supporting',
                relationUpdatedAt: nowIso,
                relationUpdatedBy: session.fullName,
                relationReason: safeReason || `Dikonfirmasi sebagai laporan pendukung #${primaryOrig.id}`,
              },
            };

            nextA = updatedPrimary.id === reportA.id ? updatedPrimary : updatedSupporting;
            nextB = updatedPrimary.id === reportB.id ? updatedPrimary : updatedSupporting;
            auditAction = 'REPORT_RELATION_CONFIRMED';
            primaryReportIdForMeta = updatedPrimary.id;
            supportingCountForMeta = nextSupportingIds.length;
          } else {
            // mark_not_duplicate or unlink_relation: cleanly detach any relation between A and B
            const candidateStatus = action === 'mark_not_duplicate' ? 'not_duplicate' : 'unlinked';
            const relA = baseRelation(reportA);
            const relB = baseRelation(reportB);

            const nextSupportingA = relA.supportingReportIds.filter((id) => id !== reportB.id);
            const nextSupportingB = relB.supportingReportIds.filter((id) => id !== reportA.id);
            const currentPrimaryA = reportA.primaryReportId ?? relA.primaryReportId ?? null;
            const currentPrimaryB = reportB.primaryReportId ?? relB.primaryReportId ?? null;
            const nextPrimaryA = currentPrimaryA === reportB.id ? null : currentPrimaryA;
            const nextPrimaryB = currentPrimaryB === reportA.id ? null : currentPrimaryB;

            const buildDetachedState = (
              prev: ReportRelationInfo,
              remainingSupporting: string[],
              remainingPrimary: string | null | undefined
            ): ReportRelationInfo => {
              if (remainingSupporting.length > 0) {
                return {
                  relationRole: 'primary',
                  primaryReportId: null,
                  supportingReportIds: remainingSupporting,
                  relationStatus: 'confirmed_supporting',
                  relationUpdatedAt: nowIso,
                  relationUpdatedBy: session.fullName,
                  relationReason: safeReason || prev.relationReason,
                };
              }
              if (remainingPrimary) {
                return {
                  relationRole: 'supporting',
                  primaryReportId: remainingPrimary,
                  supportingReportIds: [],
                  relationStatus: 'confirmed_supporting',
                  relationUpdatedAt: nowIso,
                  relationUpdatedBy: session.fullName,
                  relationReason: safeReason || prev.relationReason,
                };
              }
              return {
                relationRole: null,
                primaryReportId: null,
                supportingReportIds: [],
                relationStatus: action === 'mark_not_duplicate' ? 'not_duplicate' : 'none',
                relationUpdatedAt: nowIso,
                relationUpdatedBy: session.fullName,
                relationReason:
                  safeReason ||
                  (action === 'mark_not_duplicate'
                    ? 'Ditandai bukan duplikat oleh petugas'
                    : 'Relasi laporan dibatalkan oleh petugas'),
              };
            };

            nextA = {
              ...reportA,
              primaryReportId: nextPrimaryA ?? null,
              supportingReportCount: nextSupportingA.length,
              duplicateAnalysis: upsertCandidateReview(reportA, reportB, candidateStatus),
              reportRelation: buildDetachedState(relA, nextSupportingA, nextPrimaryA),
            };
            nextB = {
              ...reportB,
              primaryReportId: nextPrimaryB ?? null,
              supportingReportCount: nextSupportingB.length,
              duplicateAnalysis: upsertCandidateReview(reportB, reportA, candidateStatus),
              reportRelation: buildDetachedState(relB, nextSupportingB, nextPrimaryB),
            };
            auditAction =
              action === 'mark_not_duplicate'
                ? 'REPORT_RELATION_NOT_DUPLICATE'
                : 'REPORT_RELATION_CANCELLED';
            supportingCountForMeta = Math.max(nextSupportingA.length, nextSupportingB.length);
          }

          currentDb.reports[idxA] = nextA;
          currentDb.reports[idxB] = nextB;

          appendAuditLog(currentDb, {
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: auditAction,
            targetType: 'relation',
            targetId: reportA.id,
            details: `Aksi relasi laporan (${action}) antara #${reportA.id} dan #${reportB.id}${primaryReportIdForMeta ? ` (Utama: #${primaryReportIdForMeta})` : ''}.`,
            reason: safeReason || `Tindakan petugas posko: ${action}`,
            metadata: {
              reportId: reportA.id,
              relatedReportId: reportB.id,
              relationAction: action,
              primaryReportId: primaryReportIdForMeta,
              supportingReportCount: supportingCountForMeta,
            },
            ip: getClientIp(req),
          });

          await saveDatabaseUnified(currentDb);
          db = currentDb;

          return {
            status: 'ok' as const,
            report: nextA,
            relatedReport: nextB,
            allReports: currentDb.reports,
          };
        });

        if (outcome.status === 'not_found') {
          res.status(404).json({ error: 'Salah satu atau kedua laporan tidak ditemukan.' });
          return;
        }
        if (outcome.status === 'invalid_state') {
          res.status(400).json({ error: outcome.error });
          return;
        }
        if (outcome.status === 'conflict_chain') {
          res.status(409).json({ error: outcome.error });
          return;
        }

        const reqOrigins = getAllowedOrigins(req);
        if (!isReportQuarantinedOrRejected(outcome.report)) {
          broadcastEvent('report_updated', {
            report: sanitizePublicReport(outcome.report, {
              allowedOrigins: reqOrigins,
              allReports: outcome.allReports,
            }),
            notifications: [],
          });
        }
        if (!isReportQuarantinedOrRejected(outcome.relatedReport)) {
          broadcastEvent('report_updated', {
            report: sanitizePublicReport(outcome.relatedReport, {
              allowedOrigins: reqOrigins,
              allReports: outcome.allReports,
            }),
            notifications: [],
          });
        }

        res.json({
          report: sanitizeStaffReport(outcome.report),
          relatedReport: sanitizeStaffReport(outcome.relatedReport),
        });
      } catch (err) {
        console.error('Review report relation error:', err);
        res.status(500).json({ error: 'Gagal memperbarui relasi laporan.' });
      }
    }
  );

  // Update report fields (EditReportModal - SUPER_ADMIN & ADMIN_POSKO only)
  // Strictly validates an allowlist of editable fields (zero `{ ...existing, ...body }` mass assignment).
  app.put('/api/reports/:id', requireStaffAuth('canEditReport'), async (req: Request, res: Response) => {
    try {
      const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
      const reportId = req.params.id;
      const rawBody = req.body;

      if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        res.status(400).json({ error: 'Payload pembaruan laporan harus berupa objek JSON yang valid.' });
        return;
      }

      const ALLOWED_PUT_REPORT_KEYS = new Set([
        'title',
        'description',
        'category',
        'subtype',
        'kelurahan',
        'locationName',
        'coordinates',
        'urgency',
        'isAnonymous',
        'reporterName',
        'photoUrl',
        'photos',
        'resolvedPhotoUrl',
        'publicStatusNote',
        'internalNotes',
        'assignedDepartment',
        'officerName',
        'estimatedCompletionDate',
        'isDelayed',
        'delayReason',
      ]);

      const incomingKeys = Object.keys(rawBody as Record<string, unknown>);
      const disallowedKeys = incomingKeys.filter((k) => !ALLOWED_PUT_REPORT_KEYS.has(k));
      if (disallowedKeys.length > 0) {
        res.status(400).json({
          error: `Properti tidak diizinkan pada pembaruan laporan: ${disallowedKeys.slice(0, 8).join(', ')}.`,
          disallowedFields: disallowedKeys,
        });
        return;
      }

      const body = rawBody as {
        title?: unknown;
        description?: unknown;
        category?: unknown;
        subtype?: unknown;
        kelurahan?: unknown;
        locationName?: unknown;
        coordinates?: unknown;
        urgency?: unknown;
        isAnonymous?: unknown;
        reporterName?: unknown;
        photoUrl?: unknown;
        photos?: unknown;
        resolvedPhotoUrl?: unknown;
        publicStatusNote?: unknown;
        internalNotes?: unknown;
        assignedDepartment?: unknown;
        officerName?: unknown;
        estimatedCompletionDate?: unknown;
        isDelayed?: unknown;
        delayReason?: unknown;
      };

      // Role-level field authorization checks
      if (body.urgency !== undefined && !hasStaffPermission(session.role, 'canSetPriority')) {
        res.status(403).json({ error: 'Peran Anda tidak memiliki izin untuk mengubah prioritas laporan.' });
        return;
      }
      if (body.assignedDepartment !== undefined && !hasStaffPermission(session.role, 'canAssignDept')) {
        res.status(403).json({ error: 'Peran Anda tidak memiliki izin untuk mengubah disposisi dinas.' });
        return;
      }
      if (body.resolvedPhotoUrl !== undefined && !hasStaffPermission(session.role, 'canUploadFieldPhoto')) {
        res.status(403).json({ error: 'Peran Anda tidak memiliki izin untuk mengubah foto hasil penanganan.' });
        return;
      }

      const validKelurahans: KelurahanCiputat[] = [
        'Ciputat',
        'Cipayung',
        'Serua',
        'Serua Indah',
        'Sawah Baru',
        'Sawah',
        'Jombang',
      ];
      const validUrgencies: UrgencyLevel[] = ['rendah', 'sedang', 'tinggi', 'darurat'];

      if (body.kelurahan !== undefined && !validKelurahans.includes(body.kelurahan as KelurahanCiputat)) {
        res.status(400).json({ error: 'Kelurahan yang dipilih tidak valid untuk wilayah Ciputat.' });
        return;
      }
      if (
        body.urgency !== undefined &&
        body.urgency !== null &&
        body.urgency !== '' &&
        !validUrgencies.includes(body.urgency as UrgencyLevel)
      ) {
        res.status(400).json({ error: 'Tingkat prioritas tidak valid.' });
        return;
      }
      if (body.coordinates !== undefined) {
        const c = body.coordinates as { lat?: unknown; lng?: unknown } | null;
        if (
          !c ||
          typeof c !== 'object' ||
          typeof c.lat !== 'number' ||
          !Number.isFinite(c.lat) ||
          typeof c.lng !== 'number' ||
          !Number.isFinite(c.lng)
        ) {
          res.status(400).json({ error: 'Koordinat lokasi tidak valid.' });
          return;
        }
      }

      // Normalize validated photo array before persistence
      const normalizedIncomingPhotos: ReportPhoto[] | undefined = Array.isArray(body.photos)
        ? body.photos
            .filter(
              (p): p is { id?: unknown; url: string; caption?: unknown; uploadedAt?: unknown } =>
                Boolean(p && typeof p === 'object' && typeof (p as { url?: unknown }).url === 'string')
            )
            .slice(0, 10)
            .map((p, idx) => ({
              id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `ph-edit-${Date.now()}-${idx}`,
              url: p.url.trim(),
              caption: typeof p.caption === 'string' && p.caption.trim() ? p.caption.trim() : undefined,
              uploadedAt:
                typeof p.uploadedAt === 'string' && p.uploadedAt.trim()
                  ? p.uploadedAt.trim()
                  : formatWibNow(),
            }))
        : undefined;

      const putAllowedOrigins = getAllowedOrigins(req);
      let validatedPutResolvedPhoto: string | undefined;
      if (
        typeof body.resolvedPhotoUrl === 'string' &&
        body.resolvedPhotoUrl.trim() !== '' &&
        !body.resolvedPhotoUrl.trim().startsWith('data:image/')
      ) {
        const sanitizedPutResolved = sanitizePublicPhotoUrl(body.resolvedPhotoUrl.trim(), {
          allowedOrigins: putAllowedOrigins,
        });
        if (!sanitizedPutResolved) {
          res.status(400).json({
            error:
              'URL foto hasil penyelesaian tidak valid. Unggah foto melalui form resmi atau gunakan aset internal CiGap.',
          });
          return;
        }
        validatedPutResolvedPhoto = sanitizedPutResolved;
      }

      // Persist any inline data:image/* payloads via private media storage BEFORE acquiring DB lock
      const hasInlinePhoto =
        (typeof body.photoUrl === 'string' && body.photoUrl.startsWith('data:image/')) ||
        (typeof body.resolvedPhotoUrl === 'string' && body.resolvedPhotoUrl.startsWith('data:image/')) ||
        Boolean(normalizedIncomingPhotos?.some((p) => p.url.startsWith('data:image/')));

      const prePersistedEditPhotos = hasInlinePhoto
        ? await persistInlineReportPhotosUnified(
            {
              photoUrl: typeof body.photoUrl === 'string' ? body.photoUrl : undefined,
              photos: normalizedIncomingPhotos,
              resolvedPhotoUrl:
                typeof body.resolvedPhotoUrl === 'string' ? body.resolvedPhotoUrl : undefined,
            },
            {
              prefixSeed: reportId,
              uploadedBy: session.staffId || 'staff',
              reportId,
            }
          )
        : null;

      const cleanupEditMedia = async () => {
        if (prePersistedEditPhotos?.createdMediaRecords?.length) {
          for (const rec of prePersistedEditPhotos.createdMediaRecords) {
            await deletePrivateMediaObject(rec, getUploadsDir(), {
              maxRetries: 1,
              retryDelayMs: 50,
            }).catch(() => {});
          }
        }
      };

      let outcome;
      try {
        outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const idx = currentDb.reports.findIndex((r) => r.id === reportId);
        if (idx === -1) {
          return { status: 'not_found' as const };
        }

        const existing = currentDb.reports[idx];
        const now = new Date();
        const nowWib = formatWibNow(now);
        const nowIso = now.toISOString();

        const nextUrgency: UrgencyLevel | undefined =
          body.urgency === undefined
            ? existing.urgency
            : body.urgency === null || body.urgency === ''
            ? undefined
            : (body.urgency as UrgencyLevel);

        const priorityChanged = body.urgency !== undefined && nextUrgency !== existing.urgency;
        const actorLabel = `${session.fullName} (${session.department || 'Posko CiGap'})`;
        const nextPriorityHistory: PriorityHistoryEntry[] = Array.isArray(existing.priorityHistory)
          ? [...existing.priorityHistory]
          : [];
        if (priorityChanged) {
          nextPriorityHistory.push({
            id: `prio-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`,
            previousPriority: existing.urgency,
            newPriority: nextUrgency,
            reason: 'Penyesuaian melalui menu Edit Laporan petugas',
            actor: actorLabel,
            timestamp: nowWib,
            createdAtIso: nowIso,
          });
        }

        const nextPublicNote =
          typeof body.publicStatusNote === 'string'
            ? body.publicStatusNote.trim() || existing.publicStatusNote || existing.adminNotes
            : existing.publicStatusNote || existing.adminNotes;

        const nextInternalNotes =
          typeof body.internalNotes === 'string'
            ? body.internalNotes.trim() || undefined
            : existing.internalNotes;

        const nextIsAnonymous =
          typeof body.isAnonymous === 'boolean' ? body.isAnonymous : existing.isAnonymous;
        const nextIdentityMode: IdentityMode = nextIsAnonymous
          ? existing.identityMode === 'fully_anonymous'
            ? 'fully_anonymous'
            : 'anonymous_public'
          : 'identified';

        const nextPhotoUrl = prePersistedEditPhotos
          ? prePersistedEditPhotos.photoUrl || existing.photoUrl
          : typeof body.photoUrl === 'string'
          ? body.photoUrl.trim()
          : existing.photoUrl;
        const nextPhotos = prePersistedEditPhotos
          ? prePersistedEditPhotos.photos
          : normalizedIncomingPhotos ?? existing.photos;
        const rawNextResolved = prePersistedEditPhotos
          ? prePersistedEditPhotos.resolvedPhotoUrl ?? existing.resolvedPhotoUrl
          : validatedPutResolvedPhoto !== undefined
          ? validatedPutResolvedPhoto
          : typeof body.resolvedPhotoUrl === 'string'
          ? body.resolvedPhotoUrl.trim() || undefined
          : existing.resolvedPhotoUrl;
        const nextResolvedPhotoUrl =
          rawNextResolved && rawNextResolved.startsWith('/api/media/')
            ? sanitizePublicPhotoUrl(rawNextResolved, { allowedOrigins: putAllowedOrigins })
            : rawNextResolved;

        const editStep: ReportTimelineStep = {
          id: `t-edit-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`,
          status: existing.status,
          title: 'Informasi Laporan Diperbarui',
          description: 'Perubahan data laporan disimpan oleh Posko Terpadu CiGap.',
          timestamp: nowWib,
          createdAtIso: nowIso,
          actor: actorLabel,
        };

        // Explicit field-by-field construction (NO `{ ...existing, ...body }` mass assignment)
        const prepared: StoredReportItem = {
          id: existing.id,
          title:
            typeof body.title === 'string' && body.title.trim().length >= 3
              ? body.title.trim()
              : existing.title,
          description:
            typeof body.description === 'string' && body.description.trim().length >= 5
              ? body.description.trim()
              : existing.description,
          category:
            typeof body.category === 'string' && body.category.trim()
              ? (body.category.trim() as ReportCategory)
              : existing.category,
          subtype:
            typeof body.subtype === 'string'
              ? body.subtype.trim() || undefined
              : existing.subtype,
          status: existing.status,
          urgency: nextUrgency,
          priorityUpdatedAt: priorityChanged ? nowWib : existing.priorityUpdatedAt,
          priorityAssignedBy: priorityChanged ? actorLabel : existing.priorityAssignedBy,
          priorityHistory:
            nextPriorityHistory.length > 0 ? nextPriorityHistory : existing.priorityHistory,
          kelurahan:
            body.kelurahan !== undefined
              ? (body.kelurahan as KelurahanCiputat)
              : existing.kelurahan,
          locationName:
            typeof body.locationName === 'string' && body.locationName.trim()
              ? body.locationName.trim()
              : existing.locationName,
          coordinates:
            body.coordinates !== undefined
              ? {
                  lat: Number((body.coordinates as { lat: number; lng: number }).lat),
                  lng: Number((body.coordinates as { lat: number; lng: number }).lng),
                }
              : existing.coordinates,
          reporterName:
            typeof body.reporterName === 'string' && body.reporterName.trim()
              ? body.reporterName.trim()
              : existing.reporterName,
          reporterPhone: existing.reporterPhone,
          reporterId: existing.reporterId,
          isAnonymous: nextIsAnonymous,
          identityMode: nextIdentityMode,
          contactVerificationStatus: existing.contactVerificationStatus,
          contactVerifiedAt: existing.contactVerifiedAt,
          whatsappUpdatesConsent: existing.whatsappUpdatesConsent,
          whatsappUpdatesConsentAt: existing.whatsappUpdatesConsentAt,
          submissionSource: existing.submissionSource,
          hasTrackingToken: existing.hasTrackingToken,
          trackingTokenHash: existing.trackingTokenHash,
          photoUrl: nextPhotoUrl,
          photos: nextPhotos,
          resolvedPhotoUrl: nextResolvedPhotoUrl,
          createdAt: existing.createdAt,
          createdAtIso: existing.createdAtIso,
          updatedAt: nowWib,
          estimatedCompletion: existing.estimatedCompletion,
          estimatedCompletionDate:
            typeof body.estimatedCompletionDate === 'string'
              ? body.estimatedCompletionDate.trim() || undefined
              : existing.estimatedCompletionDate,
          estimatedUpdatedAt:
            body.estimatedCompletionDate !== undefined ? nowWib : existing.estimatedUpdatedAt,
          isDelayed: typeof body.isDelayed === 'boolean' ? body.isDelayed : existing.isDelayed,
          delayReason:
            typeof body.delayReason === 'string'
              ? body.delayReason.trim() || undefined
              : existing.delayReason,
          rejectionReason: existing.rejectionReason,
          assignedDepartment:
            typeof body.assignedDepartment === 'string'
              ? body.assignedDepartment.trim() || undefined
              : existing.assignedDepartment,
          assignedStaffId: existing.assignedStaffId,
          assignedStaffName: existing.assignedStaffName,
          officerName:
            typeof body.officerName === 'string'
              ? body.officerName.trim() || undefined
              : existing.officerName,
          publicStatusNote: nextPublicNote,
          adminNotes: nextPublicNote,
          internalNotes: nextInternalNotes,
          timeline: [...(existing.timeline || []), editStep],
          feedback: existing.feedback,
          upvotes: existing.upvotes,
          verification: existing.verification,
          photoValidationSummary:
            prePersistedEditPhotos?.photoValidationSummary ?? existing.photoValidationSummary,
          duplicateAnalysis: existing.duplicateAnalysis,
          reportRelation: existing.reportRelation,
          supportingReportCount: existing.supportingReportCount,
          primaryReportId: existing.primaryReportId,
        };

        if (prePersistedEditPhotos && prePersistedEditPhotos.createdMediaRecords.length > 0) {
          const existingMedia = Array.isArray(currentDb.mediaObjects)
            ? [...currentDb.mediaObjects]
            : [];
          const existingIds = new Set(existingMedia.map((m) => m.id));
          for (const rec of prePersistedEditPhotos.createdMediaRecords) {
            if (!existingIds.has(rec.id)) {
              existingMedia.push({ ...rec, reportId, accessTokenHash: null });
              existingIds.add(rec.id);
            }
          }
          currentDb.mediaObjects = existingMedia;
        }

        // Link any /api/media/med-... URLs referenced on the edited report, enforce cross-report isolation, and revoke preview tokens
        const editMediaIds = new Set<string>();
        const editPrimaryMid = extractMediaIdFromUrl(prepared.photoUrl);
        if (editPrimaryMid) editMediaIds.add(editPrimaryMid);
        const editResolvedMid = extractMediaIdFromUrl(prepared.resolvedPhotoUrl);
        if (editResolvedMid) editMediaIds.add(editResolvedMid);
        for (const p of prepared.photos || []) {
          const mid = extractMediaIdFromUrl(p.url);
          if (mid) editMediaIds.add(mid);
        }
        if (editMediaIds.size > 0) {
          const nextMediaList = Array.isArray(currentDb.mediaObjects)
            ? [...currentDb.mediaObjects]
            : [];
          for (const mid of editMediaIds) {
            let mediaRecord = nextMediaList.find((m) => m.id === mid) || null;
            if (!mediaRecord && isPostgresDriverEnabled()) {
              const pgCtx = await getMediaAccessContextFromPg(mid);
              mediaRecord = pgCtx.record;
            }
            if (mid === editResolvedMid && validatedPutResolvedPhoto && !mediaRecord) {
              return { status: 'invalid_media' as const };
            }
            if (mediaRecord && mediaRecord.reportId && mediaRecord.reportId !== reportId) {
              return { status: 'forbidden_media_cross_report' as const };
            }
            if (mediaRecord) {
              const linkedRecord: PgMediaObjectRecord = {
                ...mediaRecord,
                reportId,
                accessTokenHash: null,
              };
              const existingIdx = nextMediaList.findIndex((m) => m.id === mid);
              if (existingIdx >= 0) {
                nextMediaList[existingIdx] = linkedRecord;
              } else {
                nextMediaList.push(linkedRecord);
              }
            }
          }
          currentDb.mediaObjects = nextMediaList;
        }

        currentDb.reports[idx] = prepared;
        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: 'REPORT_EDITED',
          targetType: 'report',
          targetId: reportId,
          details: `Menyunting data laporan #${reportId}.`,
          ip: getClientIp(req),
        });
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return { status: 'ok' as const, prepared };
        });
      } catch (txErr) {
        await cleanupEditMedia();
        throw txErr;
      }

      if (outcome.status === 'not_found') {
        await cleanupEditMedia();
        res.status(404).json({ error: `Laporan #${reportId} tidak ditemukan.` });
        return;
      }
      if (outcome.status === 'invalid_media') {
        await cleanupEditMedia();
        res.status(400).json({
          error: 'Media foto hasil tidak ditemukan pada penyimpanan internal.',
        });
        return;
      }
      if (outcome.status === 'forbidden_media_cross_report') {
        await cleanupEditMedia();
        res.status(403).json({
          error: 'Media foto ini sudah terhubung dengan laporan lain dan tidak dapat digunakan ulang.',
        });
        return;
      }

      if (isReportQuarantinedOrRejected(outcome.prepared)) {
        broadcastEvent('report_deleted', { reportId: outcome.prepared.id });
      } else {
        const publicReport = sanitizePublicReport(outcome.prepared, {
          allowedOrigins: putAllowedOrigins,
        });
        broadcastEvent('report_updated', { report: publicReport, notifications: [] });
      }
      res.json({ report: sanitizeStaffReport(outcome.prepared) });
    } catch (err) {
      if (err instanceof InlineMediaStorageError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Update report error:', err);
      res.status(500).json({ error: 'Gagal memperbarui data laporan.' });
    }
  });

  // Delete report (SUPER_ADMIN only + audit log + safe post-commit single-object Blob cleanup)
  app.delete('/api/reports/:id', requireStaffAuth('canDeleteReport'), async (req: Request, res: Response) => {
    try {
      const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
      const reportId = req.params.id;

      const collectReportMediaIds = (r: StoredReportItem): string[] => {
        const ids: string[] = [];
        const pMid = extractMediaIdFromUrl(r.photoUrl);
        if (pMid) ids.push(pMid);
        const rMid = extractMediaIdFromUrl(r.resolvedPhotoUrl);
        if (rMid) ids.push(rMid);
        for (const p of r.photos || []) {
          const mid = extractMediaIdFromUrl(p?.url);
          if (mid) ids.push(mid);
        }
        for (const step of r.timeline || []) {
          const mid = extractMediaIdFromUrl(step?.photoUrl);
          if (mid) ids.push(mid);
        }
        return ids;
      };

      const outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const targetReport = currentDb.reports.find((r) => r.id === reportId);
        if (!targetReport) {
          return { found: false as const, unreferencedMedia: [] as PgMediaObjectRecord[] };
        }

        const remainingReports = currentDb.reports.filter((r) => r.id !== reportId);

        // 1. Identify media IDs owned/referenced by targetReport
        const targetMediaIds = new Set<string>(collectReportMediaIds(targetReport));
        for (const m of currentDb.mediaObjects || []) {
          if (m.reportId === reportId) {
            targetMediaIds.add(m.id);
          }
        }

        // 2. Cross-reference ALL remaining reports so shared media is NEVER deleted
        const referencedByOtherReports = new Set<string>();
        for (const other of remainingReports) {
          for (const mid of collectReportMediaIds(other)) {
            referencedByOtherReports.add(mid);
          }
        }

        // 3. Only delete metadata & physical objects strictly unreferenced by any other report
        const unreferencedMedia = (currentDb.mediaObjects || []).filter(
          (m) =>
            targetMediaIds.has(m.id) &&
            !referencedByOtherReports.has(m.id) &&
            m.storageProvider !== 'static_asset'
        );
        const deletedMediaIdSet = new Set(unreferencedMedia.map((m) => m.id));
        const deletedMediaIds = Array.from(deletedMediaIdSet);

        // 4. Commit database mutation FIRST before touching external object storage
        // Clean stale relation pointers to deleted reportId across remaining reports
        const deleteNowIso = new Date().toISOString();
        currentDb.reports = remainingReports.map((rem) => {
          const rel = rem.reportRelation;
          const hadDeletedPrimary = rem.primaryReportId === reportId || rel?.primaryReportId === reportId;
          const hadDeletedSupporting = Boolean(rel?.supportingReportIds?.includes(reportId));
          const hadDeletedCandidate = Boolean(
            rem.duplicateAnalysis?.candidates?.some((c) => c.candidateReportId === reportId)
          );
          if (!hadDeletedPrimary && !hadDeletedSupporting && !hadDeletedCandidate) {
            return rem;
          }
          const nextSupporting = (rel?.supportingReportIds || []).filter((id) => id !== reportId);
          const nextPrimary = hadDeletedPrimary ? null : rem.primaryReportId ?? rel?.primaryReportId ?? null;
          let nextRel = rel;
          if (hadDeletedPrimary || hadDeletedSupporting) {
            nextRel =
              nextSupporting.length > 0
                ? {
                    relationRole: 'primary',
                    primaryReportId: null,
                    supportingReportIds: nextSupporting,
                    relationStatus: 'confirmed_supporting',
                    relationUpdatedAt: deleteNowIso,
                    relationUpdatedBy: session.fullName,
                    relationReason: rel?.relationReason,
                  }
                : nextPrimary
                ? {
                    relationRole: 'supporting',
                    primaryReportId: nextPrimary,
                    supportingReportIds: [],
                    relationStatus: 'confirmed_supporting',
                    relationUpdatedAt: deleteNowIso,
                    relationUpdatedBy: session.fullName,
                    relationReason: rel?.relationReason,
                  }
                : {
                    relationRole: null,
                    primaryReportId: null,
                    supportingReportIds: [],
                    relationStatus: 'none',
                    relationUpdatedAt: deleteNowIso,
                    relationUpdatedBy: session.fullName,
                    relationReason: 'Relasi dibersihkan setelah laporan terkait dihapus',
                  };
          }
          return {
            ...rem,
            primaryReportId: nextPrimary,
            supportingReportCount: nextSupporting.length,
            reportRelation: nextRel,
            duplicateAnalysis: rem.duplicateAnalysis
              ? {
                  ...rem.duplicateAnalysis,
                  candidates: rem.duplicateAnalysis.candidates.filter(
                    (c) => c.candidateReportId !== reportId
                  ),
                }
              : rem.duplicateAnalysis,
          };
        });
        currentDb.notifications = currentDb.notifications.filter((n) => n.reportId !== reportId);
        currentDb.supports = (currentDb.supports || []).filter((s) => s.reportId !== reportId);
        currentDb.mediaObjects = (currentDb.mediaObjects || [])
          .filter((m) => !deletedMediaIdSet.has(m.id))
          .map((m) => {
            if (m.reportId !== reportId) return m;
            const nextOwner = remainingReports.find((other) =>
              isMediaIdReferencedOnReport(other, m.id)
            );
            return {
              ...m,
              reportId: nextOwner ? nextOwner.id : null,
              accessTokenHash: null,
            };
          });

        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: 'REPORT_DELETED',
          targetType: 'report',
          targetId: reportId,
          details: `Menghapus laporan #${reportId}${
            deletedMediaIds.length > 0
              ? ` (${deletedMediaIds.length} objek media terkait dijadwalkan bersih)`
              : ''
          }.`,
          ip: getClientIp(req),
        });

        await saveDatabaseUnified(currentDb, {
          deletedReportId: reportId,
          deletedMediaIds,
        });
        db = currentDb;
        return { found: true as const, unreferencedMedia };
      });

      if (!outcome.found) {
        res.status(404).json({ error: `Laporan #${reportId} tidak ditemukan.` });
        return;
      }

      // 5. Post-commit physical single-object cleanup (external failures NEVER break report deletion)
      let deletedCount = 0;
      const retryQueueAdditions: PendingMediaCleanupRecord[] = [];
      const uploadsDir = getUploadsDir();

      for (const mediaRec of outcome.unreferencedMedia) {
        const cleanupRes = await deletePrivateMediaObject(mediaRec, uploadsDir, {
          maxRetries: 2,
          retryDelayMs: 100,
        });
        if (cleanupRes.deleted) {
          deletedCount += 1;
        } else if (cleanupRes.retryable && mediaRec.storageProvider !== 'static_asset') {
          const target =
            mediaRec.storageProvider === 'vercel_blob'
              ? mediaRec.originalUrl || mediaRec.blobPathname
              : mediaRec.blobPathname;
          retryQueueAdditions.push({
            id: mediaRec.id,
            storageProvider: mediaRec.storageProvider,
            target,
            reportId,
            attempts: cleanupRes.attempts,
            maxAttempts: 5,
            lastError: cleanupRes.error || 'Gagal menghapus objek eksternal.',
            queuedAt: new Date().toISOString(),
            nextRetryAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
          });
        }
      }

      // Persist failed external cleanups into retry queue (and opportunistically drain due retries)
      if (retryQueueAdditions.length > 0) {
        console.warn(
          `[MediaCleanup] ${retryQueueAdditions.length} objek media dari laporan #${reportId} dijadwalkan untuk percobaan ulang penghapusan.`
        );
        if (!isPostgresDriverEnabled()) {
          await withDatabaseWriteLock(async () => {
            const latestDb = await loadDatabaseUnified();
            const existingQueue = Array.isArray(latestDb.pendingMediaCleanups)
              ? [...latestDb.pendingMediaCleanups]
              : [];
            const existingIds = new Set(existingQueue.map((q) => q.id));
            for (const entry of retryQueueAdditions) {
              if (!existingIds.has(entry.id)) {
                existingQueue.push(entry);
                existingIds.add(entry.id);
              }
            }
            latestDb.pendingMediaCleanups = existingQueue;
            await saveDatabaseUnified(latestDb);
            db = latestDb;
          }).catch(() => {});
        }
      } else if (!isPostgresDriverEnabled()) {
        // Opportunistically process any previously queued due cleanups (non-blocking)
        void withDatabaseWriteLock(async () => {
          const latestDb = await loadDatabaseUnified();
          if (!latestDb.pendingMediaCleanups || latestDb.pendingMediaCleanups.length === 0) {
            return;
          }
          const processed = await processPendingMediaCleanups(
            latestDb.pendingMediaCleanups,
            uploadsDir,
            { maxBatch: 5, retryDelayMs: 50 }
          );
          if (processed.succeededIds.length > 0 || processed.failedIds.length > 0) {
            latestDb.pendingMediaCleanups = processed.remaining;
            await saveDatabaseUnified(latestDb);
            db = latestDb;
          }
        }).catch(() => {});
      }

      broadcastEvent('report_deleted', { reportId });
      res.json({
        ok: true,
        reportId,
        mediaCleanup: {
          attempted: outcome.unreferencedMedia.length,
          deleted: deletedCount,
          queuedForRetry: retryQueueAdditions.length,
        },
      });
    } catch (err) {
      console.error('Delete report error:', err);
      res.status(500).json({ error: 'Gagal menghapus laporan.' });
    }
  });

  // Upvote / Support report (one-time per anonymous HttpOnly supporter identity per report)
  app.post('/api/reports/:id/upvote', async (req: Request, res: Response) => {
    try {
      if (!isAllowedOrigin(req)) {
        res.status(403).json({ error: 'Origin permintaan dukungan tidak diizinkan.' });
        return;
      }

      const reportId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!reportId || reportId.length > 64) {
        res.status(400).json({ error: 'ID laporan tidak valid.' });
        return;
      }

      const supporterHash = getOrCreateSupporterHash(req, res);

      // Rate limiting per client IP + supporter identity (IP is NOT used as supporter identity)
      const rateKey = `${getClientIp(req)}:${supporterHash.slice(0, 16)}`;
      const now = Date.now();
      const existingRate = upvoteRateLimits.get(rateKey);
      if (existingRate && now - existingRate.windowStartMs <= UPVOTE_RATE_LIMIT_WINDOW_MS) {
        if (existingRate.count >= UPVOTE_RATE_LIMIT_MAX) {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((UPVOTE_RATE_LIMIT_WINDOW_MS - (now - existingRate.windowStartMs)) / 1000)
          );
          res.setHeader('Retry-After', String(retryAfterSeconds));
          res.status(429).json({
            error: 'Terlalu banyak permintaan dukungan dalam waktu singkat. Coba lagi sebentar lagi.',
            retryAfterSeconds,
          });
          return;
        }
        existingRate.count += 1;
        upvoteRateLimits.set(rateKey, existingRate);
      } else {
        upvoteRateLimits.set(rateKey, { count: 1, windowStartMs: now });
      }

      const outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const idx = currentDb.reports.findIndex((r) => r.id === reportId);
        if (idx === -1 || isReportQuarantinedOrRejected(currentDb.reports[idx])) {
          return { notFound: true as const };
        }

        const supports = Array.isArray(currentDb.supports) ? currentDb.supports : [];
        const alreadySupported = supports.some(
          (s) => s.reportId === reportId && s.supporterHash === supporterHash
        );

        if (alreadySupported) {
          return {
            notFound: false as const,
            alreadySupported: true as const,
            report: currentDb.reports[idx],
          };
        }

        const updatedReport: ReportItem = {
          ...currentDb.reports[idx],
          upvotes: (currentDb.reports[idx].upvotes || 0) + 1,
        };
        currentDb.reports[idx] = updatedReport;
        currentDb.supports = [
          ...supports,
          {
            reportId,
            supporterHash,
            createdAt: new Date().toISOString(),
          },
        ];

        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return {
          notFound: false as const,
          alreadySupported: false as const,
          report: updatedReport,
        };
      });

      if (outcome.notFound) {
        res.status(404).json({ error: 'Laporan tidak ditemukan.' });
        return;
      }

      const baseReport = sanitizePublicReport(outcome.report);
      const responseReport: ReportItem = {
        ...baseReport,
        hasSupported: true,
      };

      if (outcome.alreadySupported) {
        res.status(200).json({
          report: responseReport,
          upvotes: outcome.report.upvotes,
          alreadySupported: true,
          message: 'Anda sudah memberikan dukungan pada laporan ini.',
        });
        return;
      }

      // Broadcast updated public count without exposing supporter status or creating fake status-change notifications
      const publicReport = sanitizePublicReport(outcome.report);
      broadcastEvent('report_updated', { report: publicReport });

      res.status(201).json({
        report: responseReport,
        upvotes: outcome.report.upvotes,
        alreadySupported: false,
        message: `Laporan ${reportId} berhasil mendapatkan dukungan dari Anda.`,
      });
    } catch (err) {
      console.error('Upvote report error:', err);
      res.status(500).json({ error: 'Dukungan belum berhasil diberikan. Silakan coba kembali.' });
    }
  });

  // Submit citizen feedback
  app.post('/api/reports/:id/feedback', async (req: Request, res: Response) => {
    try {
      const reportId = req.params.id;
      const feedback = req.body as UserFeedback;
      const updated = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const idx = currentDb.reports.findIndex((r) => r.id === reportId);
        if (idx === -1 || isReportQuarantinedOrRejected(currentDb.reports[idx])) return null;

        currentDb.reports[idx] = {
          ...currentDb.reports[idx],
          feedback,
        };
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return currentDb.reports[idx];
      });

      if (!updated) {
        res.status(404).json({ error: 'Laporan tidak ditemukan.' });
        return;
      }

      const publicReport = sanitizePublicReport(updated);
      broadcastEvent('report_updated', { report: publicReport });
      res.json({ report: publicReport });
    } catch (err) {
      console.error('Feedback error:', err);
      res.status(500).json({ error: 'Gagal mengirim ulasan.' });
    }
  });

  // Reset reports to initial seed data — STRICTLY BLOCKED in Production/Vercel and disabled by default
  app.post('/api/reports/reset', requireStaffAuth('canResetData'), async (req: Request, res: Response) => {
    const session = (req as Request & { staffSession: StoredAdminSession }).staffSession;
    const isHardenedEnv = isHardenedCloudRuntime();
    const allowResetFlag = process.env.CIGAP_ALLOW_SAMPLE_RESET === 'true';

    if (isHardenedEnv || !allowResetFlag) {
      await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: 'SYSTEM_DATA_RESET_BLOCKED',
          targetType: 'system',
          details: 'Permintaan reset data sampel ditolak karena dinonaktifkan untuk melindungi data pengaduan operasional.',
          ip: getClientIp(req),
        });
        await saveDatabaseUnified(currentDb);
        db = currentDb;
      });
      res.status(403).json({
        error:
          'Reset sampel dinonaktifkan pada server untuk melindungi data pengaduan masyarakat. Operasi ini tidak diizinkan pada lingkungan operasional/Production.',
      });
      return;
    }

    try {
      const nextDb = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const seededReports: StoredReportItem[] = INITIAL_REPORTS.map((r) => normalizeReport(r));
        const preservedSeq = computeMaxSequenceByYear(
          seededReports,
          currentDb.lastSequenceByYear
        );
        const resetDb: CigapDatabase = {
          reports: seededReports,
          notifications: INITIAL_NOTIFICATIONS,
          supports: [],
          reporters: [],
          staffUsers: currentDb.staffUsers || [],
          auditLogs: currentDb.auditLogs || [],
          systemSettings: currentDb.systemSettings || { ...DEFAULT_SYSTEM_SETTINGS },
          idempotencyRecords: [],
          mediaObjects: currentDb.mediaObjects || [],
          webhookEventKeys: currentDb.webhookEventKeys || [],
          lastSequenceByYear: preservedSeq,
          lastReporterSeqByYear: currentDb.lastReporterSeqByYear || {},
          updatedAt: new Date().toISOString(),
        };
        migrateRelationalReporters(resetDb);
        appendAuditLog(resetDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: 'SYSTEM_DATA_RESET',
          targetType: 'system',
          details: 'Mereset daftar pengaduan ke 7 laporan awal (CPT-2026-001 s.d. CPT-2026-007).',
          ip: getClientIp(req),
        });
        await saveDatabaseUnified(resetDb);
        db = resetDb;
        return resetDb;
      });

      const publicReports = nextDb.reports
        .filter((r) => !isReportQuarantinedOrRejected(r))
        .map((r) => sanitizePublicReport(r));
      broadcastEvent('reports_reset', {
        reports: publicReports,
        notifications: filterPublicNotifications(nextDb.notifications, nextDb.reports),
      });
      res.json({
        reports: nextDb.reports.map((r) => sanitizeStaffReport(r)),
        notifications: nextDb.notifications,
      });
    } catch (err) {
      console.error('Reset error:', err);
      res.status(500).json({ error: 'Gagal mereset data.' });
    }
  });

  // Notifications endpoints (public view filters out quarantined/rejected report notifications)
  app.get('/api/notifications', async (_req: Request, res: Response) => {
    db = await loadDatabaseUnified();
    res.json({ notifications: filterPublicNotifications(db.notifications, db.reports) });
  });

  app.patch('/api/notifications/:id/read', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const notifId = req.params.id;
      const notifications = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        currentDb.notifications = currentDb.notifications.map((n) =>
          n.id === notifId ? { ...n, isRead: true } : n
        );
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return currentDb.notifications;
      });
      res.json({ notifications });
    } catch (err) {
      console.error('Mark notification read error:', err);
      res.status(500).json({ error: 'Gagal menandai notifikasi.' });
    }
  });

  app.patch('/api/notifications/read-all', requireAdminAuth, async (_req: Request, res: Response) => {
    try {
      const notifications = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        currentDb.notifications = currentDb.notifications.map((n) => ({ ...n, isRead: true }));
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return currentDb.notifications;
      });
      res.json({ notifications });
    } catch (err) {
      console.error('Mark all notifications read error:', err);
      res.status(500).json({ error: 'Gagal menandai semua notifikasi.' });
    }
  });

  // Ensure unknown /api/* routes always return JSON 404 (never HTML fallback)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      error: `Endpoint API ${req.method} ${req.path} tidak ditemukan.`,
    });
  });

  // Ensure JSON parse / payload errors on /api/* return structured JSON
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    if (err instanceof SyntaxError && status === 400) {
      res.status(400).json({ error: 'Format JSON permintaan tidak valid.' });
      return;
    }
    if ((err as { type?: string })?.type === 'entity.too.large') {
      res.status(413).json({
        error: `Ukuran file atau payload melebihi batas server (maksimal ${MAX_IMAGE_MB} MB per foto). Silakan kompres atau pilih foto yang lebih kecil.`,
      });
      return;
    }
    console.error('Unhandled API error:', err);
    res.status(status >= 400 ? status : 500).json({
      error: 'Terjadi kesalahan internal pada server API.',
    });
  });

  return app;
}

export async function startServer() {
  const app = createCigapServerApp();

  // Vite middleware in dev, static dist in production
  if (!IS_VERCEL && process.env.NODE_ENV !== 'production') {
    const viteModuleName = 'vite';
    const { createServer: createViteServer } = await import(viteModuleName);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CIGAP Server running at http://0.0.0.0:${PORT}`);
  });
}

const isMainModule = (() => {
  try {
    return path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (!IS_VERCEL && isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start CIGAP server:', err);
    process.exit(1);
  });
}
