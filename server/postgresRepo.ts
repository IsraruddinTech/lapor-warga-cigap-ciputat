import { AsyncLocalStorage } from 'async_hooks';
import crypto from 'crypto';
import pg from 'pg';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import { resolveConfiguredMediaDriver } from './mediaStorage.ts';
import {
  buildDesiredReportRelationSyncPlan,
  hydrateReportsWithPgRelations,
  type PgReportRelationRow,
} from './reportRelations.ts';
import type {
  AuditLogEntry,
  ContactVerificationStatus,
  DuplicateAnalysisResult,
  IdentityMode,
  KelurahanCiputat,
  PhotoValidationStatus,
  PriorityHistoryEntry,
  ReportCategory,
  ReportItem,
  ReportNotification,
  ReportPhoto,
  ReportPhotoValidationSummary,
  ReportRelationInfo,
  ReportStatus,
  ReportTimelineStep,
  StaffRole,
  SystemSettings,
  UrgencyLevel,
  UserFeedback,
  FakeReportVerification,
} from '../src/types.ts';

export type { PgReportRelationRow } from './reportRelations.ts';
/**
 * Legacy record shape retained for non-destructive read/migration compatibility
 * with historical rows in `otp_challenges` and legacy JSON backups.
 */
export interface StoredOtpChallenge {
  id: string;
  challengeId: string;
  phoneHash: string;
  phoneMasked: string;
  otpHash: string;
  purpose: 'report_submission' | 'contact_verification';
  expiresAtMs: number;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
  sentAtMs: number;
  sentAt: string;
  resendAvailableAtMs: number;
  resendAvailableAt: string;
  verifiedAt?: string;
  consumedAt?: string;
  grantTokenHash?: string;
  grantExpiresAtMs?: number;
  provider: string;
  providerMessageId?: string;
  deliveryStatus: string;
  createdAt: string;
}

const { Pool: PgPool } = pg;

export const REQUIRED_POSTGRES_TABLES = [
  'staff_users',
  'staff_sessions',
  'warga_pelapor',
  'laporan',
  'laporan_foto',
  'laporan_timeline',
  'report_supports',
  'notifications',
  'idempotency_records',
  'ticket_sequences',
  'otp_challenges',
  'push_subscriptions',
  'notification_deliveries',
  'email_suppression_list',
  'audit_logs',
  'system_settings',
  'media_objects',
  'webhook_events',
  'otp_rate_limits',
  'schema_migrations',
] as const;

export interface PgMediaObjectRecord {
  id: string;
  storageProvider: 'static_asset' | 'local_disk' | 'vercel_blob' | 's3';
  blobPathname: string;
  originalUrl?: string;
  isPrivate: boolean;
  mimeType: string;
  sizeBytes: number;
  sha256Hash?: string;
  kind: 'bukti_pelapor' | 'hasil_penanganan';
  reportId?: string | null;
  accessTokenHash?: string | null;
  uploadedBy?: string | null;
  validationStatus?: PhotoValidationStatus;
  validationSummary?: ReportPhotoValidationSummary;
  createdAt: string;
}

export interface PgSessionRecord {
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

export interface PgDatabaseSnapshot {
  reports: Array<ReportItem & { trackingTokenHash?: string }>;
  notifications: ReportNotification[];
  supports: Array<{ reportId: string; supporterHash: string; createdAt: string }>;
  reporters: Array<{
    id_pelapor: string;
    nama_pelapor: string;
    no_telepon?: string;
    encrypted_phone?: string;
    normalizedPhoneHash?: string;
    phone_verified_at?: string;
    created_at: string;
    updated_at: string;
  }>;
  staffUsers: Array<{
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
  }>;
  auditLogs: AuditLogEntry[];
  systemSettings: SystemSettings;
  idempotencyRecords: Array<{ key: string; reportId: string; createdAtMs: number }>;
  otpChallenges: StoredOtpChallenge[];
  mediaObjects: PgMediaObjectRecord[];
  webhookEventKeys: string[];
  lastSequenceByYear: Record<string, number>;
  lastReporterSeqByYear: Record<string, number>;
  updatedAt: string;
}

export interface PostgresHealthReport {
  configured: boolean;
  driverActive: boolean;
  pooledUrlConfigured: boolean;
  unpooledUrlConfigured: boolean;
  connected: boolean;
  latencyMs: number | null;
  serverVersion: string | null;
  schemaValid: boolean;
  missingTables: string[];
  appliedMigrations: string[];
  counts: {
    reports: number;
    reporters: number;
    staffUsers: number;
    photos: number;
    timeline: number;
    notifications: number;
    supports: number;
    auditLogs: number;
    otpChallenges: number;
    mediaObjects: number;
  } | null;
  legacyBaselinePresent: {
    hasCpt001To007: boolean;
    foundLegacyReportIds: string[];
    hasPlp001: boolean;
  } | null;
  errorMessage?: string;
}

let cachedPool: Pool | null = null;
let cachedPoolUrl: string | null = null;

/**
 * Transaction-scoped PoolClient context (AsyncLocalStorage) so nested read/allocate/write
 * calls inside withPgLockedMutationTransaction share a SINGLE locked PostgreSQL transaction.
 * Compatible with Neon PgBouncer transaction-pooling mode.
 */
const activePgTxClientStorage = new AsyncLocalStorage<PoolClient>();

/** Dedicated 64-bit integer advisory lock namespace for CiGap snapshot mutation serialization. */
export const CIGAP_PG_MUTATION_ADVISORY_LOCK_KEY = 420260711;

export interface PgPoolTimeoutOptions {
  connectionTimeoutMs?: number;
  idleTimeoutMs?: number;
  queryTimeoutMs?: number;
  statementTimeoutMs?: number;
}

export const DEFAULT_RUNTIME_POOL_TIMEOUTS: Required<PgPoolTimeoutOptions> = {
  connectionTimeoutMs: 8_000,
  idleTimeoutMs: 10_000,
  queryTimeoutMs: 15_000,
  statementTimeoutMs: 15_000,
};

export const MIGRATION_POOL_TIMEOUTS: Required<PgPoolTimeoutOptions> = {
  connectionTimeoutMs: 15_000,
  idleTimeoutMs: 10_000,
  queryTimeoutMs: 60_000,
  statementTimeoutMs: 60_000,
};

export function getActivePgTxClient(): PoolClient | undefined {
  return activePgTxClientStorage.getStore();
}

export function getConfiguredStorageDriver(): 'postgres' | 'json' {
  const raw = (process.env.CIGAP_STORAGE_DRIVER || 'json').trim().toLowerCase();
  return raw === 'postgres' ? 'postgres' : 'json';
}

export function getPooledDatabaseUrl(): string {
  return process.env.DATABASE_URL?.trim() || '';
}

export function getUnpooledDatabaseUrl(): string {
  return process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim() || '';
}

export function isPostgresDriverEnabled(): boolean {
  return getConfiguredStorageDriver() === 'postgres' && Boolean(getPooledDatabaseUrl());
}

export function shouldUseSslForConnectionString(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return true;
}

export function createServerlessPool(
  connectionString: string,
  maxConnections = 5,
  timeoutOptions: PgPoolTimeoutOptions = {}
): Pool {
  const useSsl = shouldUseSslForConnectionString(connectionString);
  const timeouts = { ...DEFAULT_RUNTIME_POOL_TIMEOUTS, ...timeoutOptions };
  try {
    return new PgPool({
      connectionString,
      max: maxConnections,
      idleTimeoutMillis: timeouts.idleTimeoutMs,
      connectionTimeoutMillis: timeouts.connectionTimeoutMs,
      query_timeout: timeouts.queryTimeoutMs,
      statement_timeout: timeouts.statementTimeoutMs,
      allowExitOnIdle: true,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    });
  } catch {
    console.warn('[AI Studio] PostgreSQL pool unavailable — using mock fallback');
    return {
      query: async () => ({ rows: [], rowCount: 0 }),
      connect: async () => ({
        query: async () => ({ rows: [], rowCount: 0 }),
        release: () => {},
      }),
      end: async () => {},
    } as unknown as Pool;
  }
}

let testPoolOverride: Pool | null = null;

export function setPostgresPoolOverrideForTesting(pool: Pool | null): void {
  if (process.env.NODE_ENV !== 'test' && process.env.CIGAP_ALLOW_PG_TEST_OVERRIDE !== '1') {
    throw new Error('setPostgresPoolOverrideForTesting hanya diizinkan pada environment test.');
  }
  testPoolOverride = pool;
}

export function getPostgresPool(): Pool | null {
  if (testPoolOverride) {
    return testPoolOverride;
  }
  const url = getPooledDatabaseUrl();
  if (!url) return null;
  if (cachedPool && cachedPoolUrl === url) {
    return cachedPool;
  }
  if (cachedPool) {
    void cachedPool.end().catch(() => {});
  }
  cachedPool = createServerlessPool(url, 5);
  cachedPoolUrl = url;
  return cachedPool;
}

export async function closePostgresPool(): Promise<void> {
  if (cachedPool) {
    const target = cachedPool;
    cachedPool = null;
    cachedPoolUrl = null;
    await target.end().catch(() => {});
  }
}

/**
 * Runs an ACID PostgreSQL transaction (BEGIN ... COMMIT / ROLLBACK).
 */
export async function withPgTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  overridePool?: Pool
): Promise<T> {
  const pool = overridePool || getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL pool belum dikonfigurasi (DATABASE_URL kosong).');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback secondary failure
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Acquires a PostgreSQL transaction-level advisory lock (pg_advisory_xact_lock)
 * BEFORE reading any snapshot and holds it until COMMIT/ROLLBACK on the SAME PoolClient.
 *
 * Cross-instance safe on Vercel Serverless + Neon PgBouncer transaction pooling:
 * - Prevents two serverless instances from reading stale snapshots and overwriting each other.
 * - Automatically releases on COMMIT, ROLLBACK, error, or timeout (no orphaned session locks).
 * - Re-entrant if already executing inside an active locked transaction.
 */
export async function withPgLockedMutationTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  overridePool?: Pool
): Promise<T> {
  const existingClient = activePgTxClientStorage.getStore();
  if (existingClient) {
    return fn(existingClient);
  }
  return withPgTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [CIGAP_PG_MUTATION_ADVISORY_LOCK_KEY]);
    return activePgTxClientStorage.run(client, () => fn(client));
  }, overridePool);
}

/**
 * Atomic sequence allocator inside a PostgreSQL transaction for CPT-YYYY-NNN & PLP-YYYY-NNN.
 */
export async function allocateNextSequenceTx(
  client: PoolClient,
  entityType: 'report' | 'reporter',
  year: number,
  minimumFloor = 0
): Promise<number> {
  const res = await client.query<{ last_seq: number }>(
    `INSERT INTO ticket_sequences (entity_type, year, last_seq, updated_at)
     VALUES ($1, $2, GREATEST($3::integer, 0) + 1, NOW())
     ON CONFLICT (entity_type, year)
     DO UPDATE SET
       last_seq = GREATEST(ticket_sequences.last_seq, $3::integer) + 1,
       updated_at = NOW()
     RETURNING last_seq`,
    [entityType, year, minimumFloor]
  );
  return Number(res.rows[0]?.last_seq || 1);
}

/**
 * Allocates a collision-free official ticket ID (CPT-YYYY-NNN) atomically in PostgreSQL.
 */
export async function allocateUniqueTicketIdTx(
  client: PoolClient,
  year: number,
  existingIds: Set<string>,
  minimumFloor = 0
): Promise<{ id: string; seq: number }> {
  let seq = await allocateNextSequenceTx(client, 'report', year, minimumFloor);
  let candidate = `CPT-${year}-${String(seq).padStart(3, '0')}`;
  while (existingIds.has(candidate)) {
    seq = await allocateNextSequenceTx(client, 'report', year, seq);
    candidate = `CPT-${year}-${String(seq).padStart(3, '0')}`;
  }
  return { id: candidate, seq };
}

/**
 * Allocates a collision-free citizen reporter ID (PLP-YYYY-NNN) atomically in PostgreSQL.
 */
export async function allocateUniqueReporterIdTx(
  client: PoolClient,
  year: number,
  existingIds: Set<string>,
  minimumFloor = 0
): Promise<{ id: string; seq: number }> {
  let seq = await allocateNextSequenceTx(client, 'reporter', year, minimumFloor);
  let candidate = `PLP-${year}-${String(seq).padStart(3, '0')}`;
  while (existingIds.has(candidate)) {
    seq = await allocateNextSequenceTx(client, 'reporter', year, seq);
    candidate = `PLP-${year}-${String(seq).padStart(3, '0')}`;
  }
  return { id: candidate, seq };
}

/**
 * Idempotent normalizer for laporan_timeline primary keys.
 * Prevents duplicate reportId prefixing (e.g. "CPT-2026-001:CPT-2026-001:t1") across save -> load -> save cycles.
 */
export function normalizeTimelineStepId(
  reportId: string,
  rawStepId: string | undefined,
  index: number
): string {
  const prefix = `${reportId}:`;
  let clean = typeof rawStepId === 'string' ? rawStepId.trim() : '';
  while (clean.startsWith(prefix)) {
    clean = clean.slice(prefix.length);
  }
  if (!clean) {
    return `${prefix}tl-${index + 1}`;
  }
  return `${prefix}${clean}`;
}

/**
 * Resolves accurate storage_provider & metadata for laporan_foto from actual media_objects
 * or active media driver (never hardcodes 'vercel_blob' for S3 or local_disk drivers).
 */
export function resolvePhotoStorageMetadata(
  photoUrl: string,
  mediaById: Map<string, PgMediaObjectRecord>,
  fallbackPrivateDriver: 'local_disk' | 'vercel_blob' | 's3'
): {
  storageProvider: 'static_asset' | 'local_disk' | 'vercel_blob' | 's3';
  blobPathname: string;
  isPrivate: boolean;
  mimeType: string | null;
  sizeBytes: number | null;
} {
  if (photoUrl.startsWith('/assets/')) {
    return {
      storageProvider: 'static_asset',
      blobPathname: photoUrl,
      isPrivate: false,
      mimeType: null,
      sizeBytes: null,
    };
  }

  const mediaMatch = photoUrl.match(/^\/api\/media\/(med-[a-zA-Z0-9_-]+)/);
  if (mediaMatch) {
    const mediaId = mediaMatch[1];
    const mediaObj = mediaById.get(mediaId);
    if (mediaObj) {
      return {
        storageProvider: mediaObj.storageProvider,
        blobPathname: mediaObj.blobPathname,
        isPrivate: Boolean(mediaObj.isPrivate),
        mimeType: mediaObj.mimeType || null,
        sizeBytes: typeof mediaObj.sizeBytes === 'number' ? mediaObj.sizeBytes : null,
      };
    }
    return {
      storageProvider: fallbackPrivateDriver,
      blobPathname: photoUrl,
      isPrivate: true,
      mimeType: null,
      sizeBytes: null,
    };
  }

  return {
    storageProvider: 'local_disk',
    blobPathname: photoUrl,
    isPrivate: true,
    mimeType: null,
    sizeBytes: null,
  };
}

function getFallbackMediaDriverFromEnv(): 'local_disk' | 'vercel_blob' | 's3' {
  // Single authoritative driver rule shared with server/mediaStorage.ts:
  // Vercel Blob or S3 is ONLY active when explicitly set in CIGAP_MEDIA_DRIVER.
  return resolveConfiguredMediaDriver(process.env);
}

/**
 * Persistent fixed-window rate limiter in PostgreSQL (safe across serverless instances).
 */
export async function checkAndConsumePgRateLimit(params: {
  rateKey: string;
  maxRequests: number;
  windowMs: number;
}): Promise<{ allowed: boolean; count: number; retryAfterSeconds: number }> {
  if (
    typeof params.rateKey !== 'string' ||
    !params.rateKey.trim() ||
    params.rateKey.length > 512 ||
    !Number.isInteger(params.maxRequests) ||
    params.maxRequests < 1 ||
    !Number.isFinite(params.windowMs) ||
    params.windowMs <= 0
  ) {
    throw new Error('Parameter PostgreSQL rate limit tidak valid.');
  }

  const pool = getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL rate limiter tidak tersedia; permintaan ditolak (fail-closed).');
  }

  return withPgTransaction(async (client) => {
    const now = new Date();

    // Lock the key even when its row does not exist yet, preventing concurrent first-insert races.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [params.rateKey]);

    const res = await client.query<{ window_start: Date; request_count: number }>(
      `SELECT window_start, request_count
       FROM otp_rate_limits
       WHERE rate_key = $1
       FOR UPDATE`,
      [params.rateKey]
    );

    if (res.rowCount === 0) {
      await client.query(
        `INSERT INTO otp_rate_limits (rate_key, window_start, request_count, updated_at)
         VALUES ($1, $2, 1, $2)`,
        [params.rateKey, now]
      );
      return { allowed: true, count: 1, retryAfterSeconds: 0 };
    }

    const row = res.rows[0];
    const windowStartMs = new Date(row.window_start).getTime();
    const elapsedMs = now.getTime() - windowStartMs;
    const currentCount = Number(row.request_count);

    if (elapsedMs >= params.windowMs) {
      await client.query(
        `UPDATE otp_rate_limits
         SET window_start = $2, request_count = 1, updated_at = $2
         WHERE rate_key = $1`,
        [params.rateKey, now]
      );
      return { allowed: true, count: 1, retryAfterSeconds: 0 };
    }

    if (currentCount >= params.maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((windowStartMs + params.windowMs - now.getTime()) / 1000)
      );
      return { allowed: false, count: currentCount, retryAfterSeconds };
    }

    const nextCount = currentCount + 1;
    await client.query(
      `UPDATE otp_rate_limits
       SET request_count = $2, updated_at = $3
       WHERE rate_key = $1`,
      [params.rateKey, nextCount, now]
    );
    return { allowed: true, count: nextCount, retryAfterSeconds: 0 };
  }, pool);
}

/**
 * Persistent Staff Session CRUD for Vercel Serverless cross-instance continuity.
 */
export async function getStaffSessionFromPg(sessionIdHash: string): Promise<PgSessionRecord | null> {
  const pool = getPostgresPool();
  if (!pool) return null;
  const res = await pool.query<{
    session_id_hash: string;
    csrf_token_hash: string;
    staff_id: string | null;
    actor_staff_key: string;
    username: string;
    full_name: string;
    actor_role: StaffRole;
    department: string | null;
    is_pin_session: boolean;
    created_at: Date;
    expires_at: Date;
  }>(
    `SELECT session_id_hash, csrf_token_hash, staff_id, actor_staff_key, username, full_name,
            actor_role, department, is_pin_session, created_at, expires_at
     FROM staff_sessions
     WHERE session_id_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
    [sessionIdHash]
  );
  if (res.rowCount === 0) return null;
  const r = res.rows[0];
  const isLegacyPin = Boolean(
    r.is_pin_session ||
      !r.staff_id ||
      r.actor_staff_key === 'pin-super-admin' ||
      (r.username || '').trim().toLowerCase() === 'posko-pin'
  );
  return {
    sessionIdHash: r.session_id_hash,
    csrfTokenHash: r.csrf_token_hash,
    staffId: r.staff_id || '',
    username: r.username,
    fullName: r.full_name,
    role: r.actor_role,
    department: r.department || undefined,
    isPinSession: isLegacyPin,
    createdAtMs: new Date(r.created_at).getTime(),
    expiresAtMs: new Date(r.expires_at).getTime(),
  };
}

export async function upsertStaffSessionInPg(session: PgSessionRecord): Promise<void> {
  const pool = getPostgresPool();
  if (!pool) return;
  const cleanStaffId = typeof session.staffId === 'string' ? session.staffId.trim() : '';
  const cleanUsername = typeof session.username === 'string' ? session.username.trim().toLowerCase() : '';
  if (
    session.isPinSession === true ||
    !cleanStaffId ||
    cleanStaffId === 'pin-super-admin' ||
    cleanUsername === 'posko-pin'
  ) {
    throw new Error('Legacy PIN sessions are disabled and cannot be persisted.');
  }
  await pool.query(
    `INSERT INTO staff_sessions (
       session_id_hash, csrf_token_hash, staff_id, actor_staff_key, username,
       full_name, actor_role, department, is_pin_session, created_at, expires_at, revoked_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NULL)
     ON CONFLICT (session_id_hash) DO UPDATE SET
       csrf_token_hash = EXCLUDED.csrf_token_hash,
       actor_role = EXCLUDED.actor_role,
       full_name = EXCLUDED.full_name,
       department = EXCLUDED.department,
       expires_at = EXCLUDED.expires_at,
       revoked_at = NULL`,
    [
      session.sessionIdHash,
      session.csrfTokenHash,
      cleanStaffId,
      cleanStaffId,
      session.username,
      session.fullName,
      session.role,
      session.department || null,
      false,
      new Date(session.createdAtMs),
      new Date(session.expiresAtMs),
    ]
  );
}

export async function deleteStaffSessionInPg(sessionIdHash: string): Promise<void> {
  const pool = getPostgresPool();
  if (!pool) return;
  await pool.query(
    `UPDATE staff_sessions SET revoked_at = NOW() WHERE session_id_hash = $1`,
    [sessionIdHash]
  );
}

/**
 * Media object registry CRUD in PostgreSQL.
 */
export async function upsertMediaObjectInPg(
  record: PgMediaObjectRecord,
  overrideTarget?: Pool | PoolClient
): Promise<void> {
  const pool = overrideTarget || activePgTxClientStorage.getStore() || getPostgresPool();
  if (!pool) return;
  await pool.query(
    `INSERT INTO media_objects (
       id, storage_provider, blob_pathname, original_url, is_private,
       mime_type, size_bytes, sha256_hash, kind, report_id, access_token_hash, uploaded_by,
       validation_status, validation_summary_json, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (id) DO UPDATE SET
       storage_provider = EXCLUDED.storage_provider,
       blob_pathname = EXCLUDED.blob_pathname,
       original_url = COALESCE(EXCLUDED.original_url, media_objects.original_url),
       is_private = EXCLUDED.is_private,
       report_id = EXCLUDED.report_id,
       access_token_hash = EXCLUDED.access_token_hash,
       validation_status = COALESCE(EXCLUDED.validation_status, media_objects.validation_status),
       validation_summary_json = COALESCE(EXCLUDED.validation_summary_json, media_objects.validation_summary_json)`,
    [
      record.id,
      record.storageProvider,
      record.blobPathname,
      record.originalUrl || null,
      record.isPrivate,
      record.mimeType,
      record.sizeBytes,
      record.sha256Hash || null,
      record.kind,
      record.reportId || null,
      record.accessTokenHash ?? null,
      record.uploadedBy || null,
      record.validationStatus || null,
      record.validationSummary ? JSON.stringify(record.validationSummary) : null,
      new Date(record.createdAt || Date.now()),
    ]
  );
}

interface RawPgMediaObjectRow {
  id: string;
  storage_provider: PgMediaObjectRecord['storageProvider'];
  blob_pathname: string;
  original_url: string | null;
  is_private: boolean;
  mime_type: string;
  size_bytes: number;
  sha256_hash: string | null;
  kind: PgMediaObjectRecord['kind'];
  report_id: string | null;
  access_token_hash: string | null;
  uploaded_by: string | null;
  validation_status?: PhotoValidationStatus | null;
  validation_summary_json?: ReportPhotoValidationSummary | null;
  created_at: Date | string;
}

function mapPgMediaObjectRow(r: RawPgMediaObjectRow): PgMediaObjectRecord {
  return {
    id: r.id,
    storageProvider: r.storage_provider,
    blobPathname: r.blob_pathname,
    originalUrl: r.original_url || undefined,
    isPrivate: Boolean(r.is_private),
    mimeType: r.mime_type,
    sizeBytes: Number(r.size_bytes || 0),
    sha256Hash: r.sha256_hash || undefined,
    kind: r.kind,
    reportId: r.report_id,
    accessTokenHash: r.access_token_hash,
    uploadedBy: r.uploaded_by,
    validationStatus: r.validation_status || undefined,
    validationSummary: r.validation_summary_json || undefined,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hydratePgReportRows(
  reportRows: any[],
  photoRows: any[],
  timelineRows: any[],
  relationRows?: readonly PgReportRelationRow[]
): Array<ReportItem & { trackingTokenHash?: string }> {
  const photosByReport = new Map<string, ReportPhoto[]>();
  for (const row of photoRows) {
    if (row.jenis_foto !== 'bukti_pelapor') continue;
    const list = photosByReport.get(row.id_tiket) || [];
    list.push({
      id: row.id,
      url: row.url,
      caption: row.caption || undefined,
      uploadedAt: row.uploaded_at_label || new Date(row.uploaded_at).toISOString(),
    });
    photosByReport.set(row.id_tiket, list);
  }

  const timelineByReport = new Map<string, ReportTimelineStep[]>();
  for (const row of timelineRows) {
    const list = timelineByReport.get(row.id_tiket) || [];
    list.push({
      id: row.id,
      status: row.status as ReportStatus,
      title: row.title,
      description: row.description,
      actor: row.actor,
      photoUrl: row.photo_url || undefined,
      timestamp: row.timestamp_label || new Date(row.created_at).toISOString(),
      createdAtIso: new Date(row.created_at).toISOString(),
    });
    timelineByReport.set(row.id_tiket, list);
  }

  const mappedReports: Array<ReportItem & { trackingTokenHash?: string }> = reportRows.map((r) => {
    const photos = photosByReport.get(r.id_tiket) || [];
    const primaryUrl = r.primary_photo_url || photos[0]?.url || '';
    return {
      id: r.id_tiket,
      reporterId: r.id_pelapor ?? null,
      title: r.judul,
      description: r.deskripsi,
      category: r.kategori as ReportCategory,
      subtype: r.subkategori || undefined,
      status: r.status as ReportStatus,
      urgency: (r.prioritas as UrgencyLevel | null) || undefined,
      priorityUpdatedAt: r.priority_updated_at || undefined,
      priorityAssignedBy: r.priority_assigned_by || undefined,
      priorityHistory: Array.isArray(r.priority_history_json)
        ? (r.priority_history_json as PriorityHistoryEntry[])
        : undefined,
      kelurahan: r.kelurahan as KelurahanCiputat,
      locationName: r.lokasi_alamat,
      coordinates: { lat: Number(r.latitude), lng: Number(r.longitude) },
      reporterName: r.nama_pelapor_tampil,
      reporterPhone: r.kontak_privat || undefined,
      isAnonymous: Boolean(r.is_anonim),
      identityMode: (r.identity_mode as IdentityMode) || 'identified',
      contactVerificationStatus:
        (r.reporter_contact_verification_status as ContactVerificationStatus) || 'none',
      contactVerifiedAt: r.contact_verified_at
        ? new Date(r.contact_verified_at).toISOString()
        : undefined,
      whatsappUpdatesConsent: Boolean(r.whatsapp_updates_consent),
      whatsappUpdatesConsentAt: r.whatsapp_updates_consent_at
        ? new Date(r.whatsapp_updates_consent_at).toISOString()
        : undefined,
      submissionSource: r.sumber_pengiriman || 'portal_warga_web',
      trackingTokenHash: r.tracking_token_hash || undefined,
      hasTrackingToken: Boolean(r.tracking_token_hash),
      photoUrl: primaryUrl,
      photos,
      resolvedPhotoUrl: r.resolved_photo_url || undefined,
      assignedDepartment: r.dinas_disposisi || undefined,
      assignedStaffId: r.assigned_staff_id || undefined,
      assignedStaffName: r.assigned_staff_name || undefined,
      officerName: r.nama_koordinator || undefined,
      estimatedCompletion: r.estimated_completion_text || undefined,
      estimatedCompletionDate: r.estimasi_selesai
        ? new Date(r.estimasi_selesai).toISOString().slice(0, 10)
        : undefined,
      estimatedUpdatedAt: r.estimated_updated_at || undefined,
      isDelayed: Boolean(r.is_terlambat),
      delayReason: r.alasan_terlambat || undefined,
      rejectionReason: r.alasan_penolakan || undefined,
      publicStatusNote: r.catatan_publik || undefined,
      adminNotes: r.catatan_publik || undefined,
      internalNotes: r.catatan_internal || undefined,
      verification: (r.verification_json as FakeReportVerification | null) || undefined,
      photoValidationSummary:
        (r.photo_validation_summary_json as ReportPhotoValidationSummary | null) || undefined,
      duplicateAnalysis: (r.duplicate_analysis_json as DuplicateAnalysisResult | null) || undefined,
      reportRelation: (r.report_relation_json as ReportRelationInfo | null) || undefined,
      supportingReportCount:
        typeof r.supporting_report_count === 'number' ? Number(r.supporting_report_count) : undefined,
      primaryReportId: r.primary_report_id || undefined,
      feedback: (r.feedback_json as UserFeedback | null) || undefined,
      upvotes: Number(r.upvotes_count || 0),
      createdAt: r.created_at_label || new Date(r.created_at).toISOString(),
      createdAtIso: new Date(r.created_at).toISOString(),
      updatedAt: r.updated_at_label || new Date(r.updated_at).toISOString(),
      timeline: timelineByReport.get(r.id_tiket) || [],
    };
  });

  if (relationRows !== undefined) {
    return hydrateReportsWithPgRelations(mappedReports, relationRows);
  }
  return mappedReports;
}

export interface PgMediaAccessContext {
  record: PgMediaObjectRecord | null;
  linkedReports: Array<ReportItem & { trackingTokenHash?: string }>;
}

export interface PgLegacyUploadAccessContext {
  matchingMediaObjects: PgMediaObjectRecord[];
  referencedReports: Array<ReportItem & { trackingTokenHash?: string }>;
}

/**
 * Direct relational PostgreSQL query for GET /api/media/:mediaId authorization.
 * Checks ALL referencing reports across:
 *   1. media_objects.report_id
 *   2. laporan_foto.url
 *   3. laporan.primary_photo_url
 *   4. laporan.resolved_photo_url
 *   5. laporan_timeline.photo_url
 * Avoids full-snapshot loading and LIMIT 2000 truncation. Throws on DB failure (caller fails closed).
 */
export async function getMediaAccessContextFromPg(
  mediaId: string,
  overrideTarget?: Pool | PoolClient
): Promise<PgMediaAccessContext> {
  const pool = overrideTarget || activePgTxClientStorage.getStore() || getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL tidak dikonfigurasi untuk pemeriksaan akses media.');
  }

  const mediaRes = await pool.query<RawPgMediaObjectRow>(
    `SELECT * FROM media_objects WHERE id = $1`,
    [mediaId]
  );

  if (mediaRes.rowCount === 0 || mediaRes.rows.length === 0) {
    return { record: null, linkedReports: [] };
  }

  const record = mapPgMediaObjectRow(mediaRes.rows[0]);
  const exactProxyUrl = `/api/media/${mediaId}`;
  const queryProxyPattern = `${escapeSqlLikePattern(exactProxyUrl)}?%`;

  const relRes = await pool.query<{ id_tiket: string }>(
    `SELECT DISTINCT id_tiket
     FROM (
       SELECT report_id AS id_tiket
       FROM media_objects
       WHERE id = $1 AND report_id IS NOT NULL
       UNION
       SELECT id_tiket
       FROM laporan_foto
       WHERE url = $2 OR url LIKE $3 ESCAPE '\\'
       UNION
       SELECT id_tiket
       FROM laporan
       WHERE primary_photo_url = $2
          OR primary_photo_url LIKE $3 ESCAPE '\\'
          OR resolved_photo_url = $2
          OR resolved_photo_url LIKE $3 ESCAPE '\\'
       UNION
       SELECT id_tiket
       FROM laporan_timeline
       WHERE photo_url = $2 OR photo_url LIKE $3 ESCAPE '\\'
     ) rel
     WHERE id_tiket IS NOT NULL AND id_tiket <> ''`,
    [mediaId, exactProxyUrl, queryProxyPattern]
  );

  const reportIds = Array.from(
    new Set(
      relRes.rows
        .map((r) => (typeof r.id_tiket === 'string' ? r.id_tiket.trim() : ''))
        .filter((id) => id.length > 0)
    )
  );

  if (reportIds.length === 0) {
    return { record, linkedReports: [] };
  }

  const [reportsRes, photosRes, timelineRes] = await Promise.all([
    pool.query('SELECT * FROM laporan WHERE id_tiket = ANY($1::text[])', [reportIds]),
    pool.query(
      'SELECT * FROM laporan_foto WHERE id_tiket = ANY($1::text[]) ORDER BY uploaded_at ASC',
      [reportIds]
    ),
    pool.query(
      'SELECT * FROM laporan_timeline WHERE id_tiket = ANY($1::text[]) ORDER BY created_at ASC',
      [reportIds]
    ),
  ]);

  return {
    record,
    linkedReports: hydratePgReportRows(reportsRes.rows, photosRes.rows, timelineRes.rows),
  };
}

/**
 * Direct relational PostgreSQL query for GET /uploads/:fileName authorization.
 * Checks matching media_objects AND ALL reports referencing /uploads/<fileName>.
 */
export async function getLegacyUploadAccessContextFromPg(
  legacyUrl: string,
  rawFileName: string,
  overrideTarget?: Pool | PoolClient
): Promise<PgLegacyUploadAccessContext> {
  const pool = overrideTarget || activePgTxClientStorage.getStore() || getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL tidak dikonfigurasi untuk pemeriksaan berkas unggahan.');
  }

  const fileSuffixPattern = `%/${escapeSqlLikePattern(rawFileName)}`;
  const stem = rawFileName.includes('.') ? rawFileName.slice(0, rawFileName.indexOf('.')) : rawFileName;
  const queryLegacyPattern = `${escapeSqlLikePattern(legacyUrl)}?%`;

  const [mediaRes, relRes] = await Promise.all([
    pool.query<RawPgMediaObjectRow>(
      `SELECT *
       FROM media_objects
       WHERE blob_pathname = $1
          OR blob_pathname LIKE $2 ESCAPE '\\'
          OR id = $3`,
      [rawFileName, fileSuffixPattern, stem]
    ),
    pool.query<{ id_tiket: string }>(
      `SELECT DISTINCT id_tiket
       FROM (
         SELECT id_tiket
         FROM laporan_foto
         WHERE url = $1 OR url LIKE $2 ESCAPE '\\'
         UNION
         SELECT id_tiket
         FROM laporan
         WHERE primary_photo_url = $1
            OR primary_photo_url LIKE $2 ESCAPE '\\'
            OR resolved_photo_url = $1
            OR resolved_photo_url LIKE $2 ESCAPE '\\'
         UNION
         SELECT id_tiket
         FROM laporan_timeline
         WHERE photo_url = $1 OR photo_url LIKE $2 ESCAPE '\\'
       ) rel
       WHERE id_tiket IS NOT NULL AND id_tiket <> ''`,
      [legacyUrl, queryLegacyPattern]
    ),
  ]);

  const matchingMediaObjects = mediaRes.rows.map(mapPgMediaObjectRow);
  const reportIdSet = new Set<string>();
  for (const row of relRes.rows) {
    if (typeof row.id_tiket === 'string' && row.id_tiket.trim()) {
      reportIdSet.add(row.id_tiket.trim());
    }
  }
  for (const m of matchingMediaObjects) {
    if (m.reportId && m.reportId.trim()) {
      reportIdSet.add(m.reportId.trim());
    }
  }

  const reportIds = Array.from(reportIdSet);
  if (reportIds.length === 0) {
    return { matchingMediaObjects, referencedReports: [] };
  }

  const [reportsRes, photosRes, timelineRes] = await Promise.all([
    pool.query('SELECT * FROM laporan WHERE id_tiket = ANY($1::text[])', [reportIds]),
    pool.query(
      'SELECT * FROM laporan_foto WHERE id_tiket = ANY($1::text[]) ORDER BY uploaded_at ASC',
      [reportIds]
    ),
    pool.query(
      'SELECT * FROM laporan_timeline WHERE id_tiket = ANY($1::text[]) ORDER BY created_at ASC',
      [reportIds]
    ),
  ]);

  return {
    matchingMediaObjects,
    referencedReports: hydratePgReportRows(reportsRes.rows, photosRes.rows, timelineRes.rows),
  };
}

export async function getMediaObjectFromPg(mediaId: string): Promise<PgMediaObjectRecord | null> {
  const pool = getPostgresPool();
  if (!pool) return null;
  const res = await pool.query<RawPgMediaObjectRow>(
    `SELECT * FROM media_objects WHERE id = $1`,
    [mediaId]
  );
  if (res.rowCount === 0) return null;
  return mapPgMediaObjectRow(res.rows[0]);
}

export async function loadReportRelationsFromPg(
  overrideTarget?: Pool | PoolClient
): Promise<PgReportRelationRow[]> {
  const pool = overrideTarget || activePgTxClientStorage.getStore() || getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL tidak dikonfigurasi.');
  }
  const res = await pool.query<PgReportRelationRow>(
    `SELECT id, primary_report_id, related_report_id, relation_status,
            updated_by, reason, created_at, updated_at
     FROM report_relations
     ORDER BY updated_at ASC, created_at ASC`
  );
  return res.rows;
}

export async function recomputeLaporanRelationSummaryFromPgTx(
  client: PoolClient
): Promise<void> {
  await client.query(
    `UPDATE laporan l
     SET supporting_report_count = COALESCE(rel_counts.cnt, 0),
         primary_report_id = rel_primary.primary_id,
         updated_at = NOW()
     FROM (
       SELECT id_tiket FROM laporan
     ) all_l
     LEFT JOIN (
       SELECT primary_report_id AS id_tiket, COUNT(*)::int AS cnt
       FROM report_relations
       WHERE relation_status = 'confirmed_supporting'
       GROUP BY primary_report_id
     ) rel_counts ON rel_counts.id_tiket = all_l.id_tiket
     LEFT JOIN (
       SELECT DISTINCT ON (related_report_id)
         related_report_id AS id_tiket,
         primary_report_id AS primary_id
       FROM report_relations
       WHERE relation_status = 'confirmed_supporting'
       ORDER BY related_report_id, updated_at DESC, created_at DESC
     ) rel_primary ON rel_primary.id_tiket = all_l.id_tiket
     WHERE l.id_tiket = all_l.id_tiket
       AND (
         l.supporting_report_count IS DISTINCT FROM COALESCE(rel_counts.cnt, 0)
         OR l.primary_report_id IS DISTINCT FROM rel_primary.primary_id
       )`
  );
}

/**
 * Loads full relational CiGap snapshot from PostgreSQL (used when CIGAP_STORAGE_DRIVER=postgres).
 * Automatically reuses the active locked transaction PoolClient when called inside withPgLockedMutationTransaction.
 */
export async function loadSnapshotFromPostgres(
  overrideTarget?: Pool | PoolClient
): Promise<PgDatabaseSnapshot> {
  const pool = overrideTarget || activePgTxClientStorage.getStore() || getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL tidak dikonfigurasi.');
  }

  const [
    staffRes,
    reportersRes,
    reportsRes,
    photosRes,
    timelineRes,
    relationsRes,
    supportsRes,
    notifsRes,
    auditRes,
    idemRes,
    otpRes,
    seqRes,
    settingsRes,
    mediaRes,
    webhookRes,
  ] = await Promise.all([
    pool.query('SELECT * FROM staff_users ORDER BY created_at ASC'),
    pool.query('SELECT * FROM warga_pelapor ORDER BY created_at ASC'),
    pool.query('SELECT * FROM laporan ORDER BY created_at DESC'),
    pool.query('SELECT * FROM laporan_foto ORDER BY uploaded_at ASC'),
    pool.query('SELECT * FROM laporan_timeline ORDER BY created_at ASC'),
    pool.query<PgReportRelationRow>(
      `SELECT id, primary_report_id, related_report_id, relation_status,
              updated_by, reason, created_at, updated_at
       FROM report_relations
       ORDER BY updated_at ASC, created_at ASC`
    ),
    pool.query('SELECT id_tiket, supporter_hash, created_at FROM report_supports'),
    pool.query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 500'),
    pool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 2000'),
    pool.query(
      `SELECT idempotency_key, id_tiket, created_at FROM idempotency_records
       WHERE created_at >= NOW() - INTERVAL '15 minutes'`
    ),
    pool.query(
      `SELECT * FROM otp_challenges
       WHERE channel = 'whatsapp'
         AND sent_at >= NOW() - INTERVAL '24 hours'
       ORDER BY sent_at ASC`
    ),
    pool.query('SELECT entity_type, year, last_seq FROM ticket_sequences'),
    pool.query('SELECT * FROM system_settings WHERE id = 1'),
    pool.query('SELECT * FROM media_objects ORDER BY created_at DESC LIMIT 2000'),
    pool.query(
      `SELECT event_key FROM webhook_events
       WHERE received_at >= NOW() - INTERVAL '48 hours'
       ORDER BY received_at DESC LIMIT 2000`
    ),
  ]);

  const reports = hydratePgReportRows(
    reportsRes.rows,
    photosRes.rows,
    timelineRes.rows,
    relationsRes.rows
  );

  const lastSequenceByYear: Record<string, number> = {};
  const lastReporterSeqByYear: Record<string, number> = {};
  for (const row of seqRes.rows) {
    if (row.entity_type === 'report') {
      lastSequenceByYear[String(row.year)] = Number(row.last_seq);
    } else if (row.entity_type === 'reporter') {
      lastReporterSeqByYear[String(row.year)] = Number(row.last_seq);
    }
  }

  const sRow = settingsRes.rows[0];
  const systemSettings: SystemSettings = sRow
    ? {
        serviceAreaName: sRow.service_area_name,
        autoQuarantineThreshold: Number(sRow.auto_quarantine_threshold),
        defaultSlaDays: Number(sRow.default_sla_days),
        allowAnonymousContact: Boolean(sRow.allow_anonymous_contact),
        updatedAt: new Date(sRow.updated_at).toISOString(),
        updatedBy: sRow.updated_by,
      }
    : {
        serviceAreaName: 'Kecamatan Ciputat, Kota Tangerang Selatan',
        autoQuarantineThreshold: 40,
        defaultSlaDays: 3,
        allowAnonymousContact: true,
        updatedAt: new Date().toISOString(),
        updatedBy: 'Sistem CiGap',
      };

  return {
    reports,
    notifications: notifsRes.rows.map((n) => ({
      id: n.id,
      reportId: n.id_tiket,
      reportTitle: n.report_title,
      status: n.status as ReportStatus,
      title: n.title,
      message: n.message,
      type: (n.type || 'status_update') as ReportNotification['type'],
      isRead: Boolean(n.is_read),
      timestamp: n.timestamp_label || new Date(n.created_at).toISOString(),
      createdAtIso: new Date(n.created_at).toISOString(),
    })),
    supports: supportsRes.rows.map((s) => ({
      reportId: s.id_tiket,
      supporterHash: s.supporter_hash,
      createdAt: new Date(s.created_at).toISOString(),
    })),
    reporters: reportersRes.rows.map((rep) => ({
      id_pelapor: rep.id_pelapor,
      nama_pelapor: rep.nama_pelapor,
      encrypted_phone: rep.encrypted_phone || undefined,
      normalizedPhoneHash: rep.normalized_phone_hash || undefined,
      phone_verified_at: rep.phone_verified_at
        ? new Date(rep.phone_verified_at).toISOString()
        : undefined,
      created_at: new Date(rep.created_at).toISOString(),
      updated_at: new Date(rep.updated_at).toISOString(),
    })),
    staffUsers: staffRes.rows.map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.full_name,
      role: u.role as StaffRole,
      department: u.department || undefined,
      passwordHash: u.password_hash,
      isActive: Boolean(u.is_active),
      createdAt: new Date(u.created_at).toISOString(),
      updatedAt: new Date(u.updated_at).toISOString(),
      lastLoginAt: u.last_login_at ? new Date(u.last_login_at).toISOString() : undefined,
    })),
    auditLogs: auditRes.rows.map((a) => ({
      id: a.id,
      actorId: a.actor_id,
      actorName: a.actor_name,
      actorRole: a.actor_role as AuditLogEntry['actorRole'],
      action: a.action,
      targetType: a.target_type as AuditLogEntry['targetType'],
      targetId: a.target_id || undefined,
      details: a.details,
      reason: a.reason || undefined,
      metadata: (a.metadata_json as AuditLogEntry['metadata']) || undefined,
      ip: a.ip_address || undefined,
      timestamp: a.timestamp_label || new Date(a.created_at).toISOString(),
      createdAtIso: new Date(a.created_at).toISOString(),
    })),
    systemSettings,
    idempotencyRecords: idemRes.rows.map((rec) => ({
      key: rec.idempotency_key,
      reportId: rec.id_tiket,
      createdAtMs: new Date(rec.created_at).getTime(),
    })),
    otpChallenges: otpRes.rows.map((ch) => ({
      id: ch.id,
      challengeId: ch.challenge_id,
      phoneHash: ch.phone_hash,
      phoneMasked: '***',
      otpHash: ch.otp_hash,
      purpose: ch.purpose,
      expiresAtMs: new Date(ch.expires_at).getTime(),
      expiresAt: new Date(ch.expires_at).toISOString(),
      attempts: Number(ch.attempts),
      maxAttempts: Number(ch.max_attempts),
      sentAtMs: new Date(ch.sent_at).getTime(),
      sentAt: new Date(ch.sent_at).toISOString(),
      resendAvailableAtMs: new Date(ch.resend_available_at).getTime(),
      resendAvailableAt: new Date(ch.resend_available_at).toISOString(),
      verifiedAt: ch.verified_at ? new Date(ch.verified_at).toISOString() : undefined,
      consumedAt: ch.consumed_at ? new Date(ch.consumed_at).toISOString() : undefined,
      grantTokenHash: ch.grant_token_hash || undefined,
      grantExpiresAtMs: ch.grant_expires_at ? new Date(ch.grant_expires_at).getTime() : undefined,
      provider: ch.provider,
      providerMessageId: ch.provider_message_id || undefined,
      deliveryStatus: ch.delivery_status,
      createdAt: new Date(ch.created_at).toISOString(),
    })),
    mediaObjects: mediaRes.rows.map((m) => mapPgMediaObjectRow(m as RawPgMediaObjectRow)),
    webhookEventKeys: webhookRes.rows.map((w) => String(w.event_key)),
    lastSequenceByYear,
    lastReporterSeqByYear,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Transactional upsert of full CiGap state delta into PostgreSQL (ACID, parameterized, serverless-safe).
 * Used by both runtime PostgreSQL driver and idempotent migration script.
 */
export async function syncSnapshotToPostgresTx(
  client: PoolClient,
  snapshot: PgDatabaseSnapshot,
  options: {
    deletedReportId?: string;
    deletedMediaIds?: string[];
    idempotentMigrationMode?: boolean;
  } = {}
): Promise<void> {
  const onConflictMode = options.idempotentMigrationMode ? 'DO NOTHING' : 'DO UPDATE';

  // 1. staff_users
  for (const u of snapshot.staffUsers || []) {
    await client.query(
      `INSERT INTO staff_users (
         id, username, full_name, role, department, password_hash, is_active,
         created_at, updated_at, last_login_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) ${
         onConflictMode === 'DO NOTHING'
           ? 'DO NOTHING'
           : `DO UPDATE SET
               full_name = EXCLUDED.full_name,
               role = EXCLUDED.role,
               department = EXCLUDED.department,
               password_hash = EXCLUDED.password_hash,
               is_active = EXCLUDED.is_active,
               updated_at = EXCLUDED.updated_at,
               last_login_at = EXCLUDED.last_login_at`
       }`,
      [
        u.id,
        u.username,
        u.fullName,
        u.role,
        u.department || null,
        u.passwordHash,
        u.isActive,
        new Date(u.createdAt || Date.now()),
        new Date(u.updatedAt || Date.now()),
        u.lastLoginAt ? new Date(u.lastLoginAt) : null,
      ]
    );
  }

  // 2. warga_pelapor
  for (const rep of snapshot.reporters || []) {
    await client.query(
      `INSERT INTO warga_pelapor (
         id_pelapor, nama_pelapor, encrypted_phone, normalized_phone_hash,
         phone_verified_at, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id_pelapor) ${
         onConflictMode === 'DO NOTHING'
           ? 'DO NOTHING'
           : `DO UPDATE SET
               nama_pelapor = EXCLUDED.nama_pelapor,
               encrypted_phone = EXCLUDED.encrypted_phone,
               normalized_phone_hash = EXCLUDED.normalized_phone_hash,
               phone_verified_at = EXCLUDED.phone_verified_at,
               updated_at = EXCLUDED.updated_at`
       }`,
      [
        rep.id_pelapor,
        rep.nama_pelapor,
        rep.encrypted_phone || rep.no_telepon || null,
        rep.phone_verified_at && rep.normalizedPhoneHash ? rep.normalizedPhoneHash : null,
        rep.phone_verified_at ? new Date(rep.phone_verified_at) : null,
        new Date(rep.created_at || Date.now()),
        new Date(rep.updated_at || Date.now()),
      ]
    );
  }

  // 3. Delete single report if explicitly requested (never deletes anything in migration mode)
  if (options.deletedReportId && !options.idempotentMigrationMode) {
    await client.query('DELETE FROM laporan WHERE id_tiket = $1', [options.deletedReportId]);
  }

  // 4. laporan + laporan_foto + laporan_timeline
  const validStaffIds = new Set((snapshot.staffUsers || []).map((u) => u.id));
  const validReporterIds = new Set((snapshot.reporters || []).map((r) => r.id_pelapor));
  const orderedReportsForUpsert = [...(snapshot.reports || [])].sort(
    (a, b) => (a.primaryReportId ? 1 : 0) - (b.primaryReportId ? 1 : 0)
  );

  for (const r of orderedReportsForUpsert) {
    const safeReporterId =
      r.reporterId && validReporterIds.has(r.reporterId) ? r.reporterId : null;
    const safeStaffId =
      r.assignedStaffId && validStaffIds.has(r.assignedStaffId) ? r.assignedStaffId : null;
    const safePrimaryReportId =
      r.primaryReportId && r.primaryReportId !== r.id ? r.primaryReportId : null;
    const createdDate = r.createdAtIso ? new Date(r.createdAtIso) : new Date();
    const validEstDate =
      r.estimatedCompletionDate && /^\d{4}-\d{2}-\d{2}$/.test(r.estimatedCompletionDate)
        ? r.estimatedCompletionDate
        : null;

    await client.query(
      `INSERT INTO laporan (
         id_tiket, id_pelapor, judul, deskripsi, kategori, subkategori, status,
         prioritas, priority_updated_at, priority_assigned_by, kelurahan, lokasi_alamat,
         latitude, longitude, nama_pelapor_tampil, kontak_privat, is_anonim,
         identity_mode, reporter_contact_verification_status, contact_verified_at,
         whatsapp_updates_consent, whatsapp_updates_consent_at, sumber_pengiriman,
         tracking_token_hash, primary_photo_url, resolved_photo_url, dinas_disposisi,
         assigned_staff_id, assigned_staff_name, nama_koordinator, estimated_completion_text,
         estimasi_selesai, estimated_updated_at, is_terlambat, alasan_terlambat,
         alasan_penolakan, catatan_publik, catatan_internal, trust_index_score,
         verification_json, priority_history_json, feedback_json, upvotes_count,
         created_at_label, updated_at_label, created_at, updated_at,
         photo_validation_summary_json, duplicate_analysis_json, report_relation_json,
         supporting_report_count, primary_report_id
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
         $18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,
         $33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,$47,
         $48,$49,$50,$51,$52
       )
       ON CONFLICT (id_tiket) ${
         onConflictMode === 'DO NOTHING'
           ? 'DO NOTHING'
           : `DO UPDATE SET
               status = EXCLUDED.status,
               prioritas = EXCLUDED.prioritas,
               priority_updated_at = EXCLUDED.priority_updated_at,
               priority_assigned_by = EXCLUDED.priority_assigned_by,
               judul = EXCLUDED.judul,
               deskripsi = EXCLUDED.deskripsi,
               kategori = EXCLUDED.kategori,
               subkategori = EXCLUDED.subkategori,
               lokasi_alamat = EXCLUDED.lokasi_alamat,
               primary_photo_url = EXCLUDED.primary_photo_url,
               resolved_photo_url = EXCLUDED.resolved_photo_url,
               dinas_disposisi = EXCLUDED.dinas_disposisi,
               assigned_staff_id = EXCLUDED.assigned_staff_id,
               assigned_staff_name = EXCLUDED.assigned_staff_name,
               nama_koordinator = EXCLUDED.nama_koordinator,
               estimated_completion_text = EXCLUDED.estimated_completion_text,
               estimasi_selesai = EXCLUDED.estimasi_selesai,
               estimated_updated_at = EXCLUDED.estimated_updated_at,
               is_terlambat = EXCLUDED.is_terlambat,
               alasan_terlambat = EXCLUDED.alasan_terlambat,
               alasan_penolakan = EXCLUDED.alasan_penolakan,
               catatan_publik = EXCLUDED.catatan_publik,
               catatan_internal = EXCLUDED.catatan_internal,
               trust_index_score = EXCLUDED.trust_index_score,
               verification_json = EXCLUDED.verification_json,
               priority_history_json = EXCLUDED.priority_history_json,
               feedback_json = EXCLUDED.feedback_json,
               upvotes_count = EXCLUDED.upvotes_count,
               updated_at_label = EXCLUDED.updated_at_label,
               updated_at = NOW(),
               photo_validation_summary_json = EXCLUDED.photo_validation_summary_json,
               duplicate_analysis_json = EXCLUDED.duplicate_analysis_json,
               report_relation_json = EXCLUDED.report_relation_json,
               supporting_report_count = EXCLUDED.supporting_report_count,
               primary_report_id = EXCLUDED.primary_report_id`
       }`,
      [
        r.id,
        safeReporterId,
        r.title,
        r.description,
        r.category,
        r.subtype || null,
        r.status,
        r.urgency || null,
        r.priorityUpdatedAt || null,
        r.priorityAssignedBy || null,
        r.kelurahan,
        r.locationName,
        r.coordinates.lat,
        r.coordinates.lng,
        r.reporterName,
        r.reporterPhone || null,
        Boolean(r.isAnonymous),
        r.identityMode || (r.isAnonymous ? (r.reporterId ? 'anonymous_public' : 'fully_anonymous') : 'identified'),
        r.contactVerificationStatus || (r.reporterPhone ? 'unverified' : 'none'),
        r.contactVerifiedAt ? new Date(r.contactVerifiedAt) : null,
        Boolean(r.whatsappUpdatesConsent),
        r.whatsappUpdatesConsentAt ? new Date(r.whatsappUpdatesConsentAt) : null,
        r.submissionSource || 'portal_warga_web',
        r.trackingTokenHash || null,
        r.photoUrl || '',
        r.resolvedPhotoUrl || null,
        r.assignedDepartment || null,
        safeStaffId,
        r.assignedStaffName || null,
        r.officerName || null,
        r.estimatedCompletion || null,
        validEstDate,
        r.estimatedUpdatedAt || null,
        Boolean(r.isDelayed),
        r.delayReason || null,
        r.rejectionReason || null,
        r.publicStatusNote || r.adminNotes || null,
        r.internalNotes || null,
        r.verification?.trustScore ?? null,
        r.verification ? JSON.stringify(r.verification) : null,
        JSON.stringify(r.priorityHistory || []),
        r.feedback ? JSON.stringify(r.feedback) : null,
        Number(r.upvotes || 0),
        r.createdAt || null,
        r.updatedAt || null,
        createdDate,
        new Date(),
        r.photoValidationSummary ? JSON.stringify(r.photoValidationSummary) : null,
        r.duplicateAnalysis ? JSON.stringify(r.duplicateAnalysis) : null,
        r.reportRelation ? JSON.stringify(r.reportRelation) : null,
        typeof r.supportingReportCount === 'number' ? r.supportingReportCount : 0,
        safePrimaryReportId,
      ]
    );

    const mediaById = new Map((snapshot.mediaObjects || []).map((m) => [m.id, m]));
    const fallbackMediaDriver = getFallbackMediaDriverFromEnv();

    const photos = Array.isArray(r.photos) ? r.photos : [];
    const activePhotoRowIds: string[] = [];
    for (let idx = 0; idx < photos.length; idx += 1) {
      const p = photos[idx];
      if (!p?.url) continue;
      const photoRowId = p.id || `ph-${r.id}-${idx + 1}`;
      activePhotoRowIds.push(photoRowId);
      const photoMeta = resolvePhotoStorageMetadata(p.url, mediaById, fallbackMediaDriver);
      await client.query(
        `INSERT INTO laporan_foto (
           id, id_tiket, jenis_foto, storage_provider, blob_pathname, url,
           is_private, is_primary, mime_type, size_bytes, caption, uploaded_at_label, uploaded_at
         ) VALUES ($1,$2,'bukti_pelapor',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) ${
           onConflictMode === 'DO NOTHING'
             ? 'DO NOTHING'
             : `DO UPDATE SET
                 storage_provider = EXCLUDED.storage_provider,
                 blob_pathname = EXCLUDED.blob_pathname,
                 url = EXCLUDED.url,
                 is_private = EXCLUDED.is_private,
                 is_primary = EXCLUDED.is_primary,
                 mime_type = COALESCE(EXCLUDED.mime_type, laporan_foto.mime_type),
                 size_bytes = COALESCE(EXCLUDED.size_bytes, laporan_foto.size_bytes),
                 caption = COALESCE(EXCLUDED.caption, laporan_foto.caption),
                 uploaded_at_label = COALESCE(EXCLUDED.uploaded_at_label, laporan_foto.uploaded_at_label)`
         }`,
        [
          photoRowId,
          r.id,
          photoMeta.storageProvider,
          photoMeta.blobPathname,
          p.url,
          photoMeta.isPrivate,
          idx === 0,
          photoMeta.mimeType,
          photoMeta.sizeBytes,
          p.caption || null,
          p.uploadedAt || r.createdAt || null,
          createdDate,
        ]
      );
    }

    if (r.resolvedPhotoUrl) {
      const resolvedRowId = `ph-resolved-${r.id}`;
      activePhotoRowIds.push(resolvedRowId);
      const resolvedMeta = resolvePhotoStorageMetadata(
        r.resolvedPhotoUrl,
        mediaById,
        fallbackMediaDriver
      );
      await client.query(
        `INSERT INTO laporan_foto (
           id, id_tiket, jenis_foto, storage_provider, blob_pathname, url,
           is_private, is_primary, mime_type, size_bytes, caption, uploaded_at_label, uploaded_at
         ) VALUES ($1,$2,'hasil_penanganan',$3,$4,$5,$6,FALSE,$7,$8,$9,$10,$11)
         ON CONFLICT (id) ${
           onConflictMode === 'DO NOTHING'
             ? 'DO NOTHING'
             : `DO UPDATE SET
                 storage_provider = EXCLUDED.storage_provider,
                 blob_pathname = EXCLUDED.blob_pathname,
                 url = EXCLUDED.url,
                 is_private = EXCLUDED.is_private,
                 mime_type = COALESCE(EXCLUDED.mime_type, laporan_foto.mime_type),
                 size_bytes = COALESCE(EXCLUDED.size_bytes, laporan_foto.size_bytes),
                 uploaded_at_label = EXCLUDED.uploaded_at_label`
         }`,
        [
          resolvedRowId,
          r.id,
          resolvedMeta.storageProvider,
          resolvedMeta.blobPathname,
          r.resolvedPhotoUrl,
          resolvedMeta.isPrivate,
          resolvedMeta.mimeType,
          resolvedMeta.sizeBytes,
          'Foto hasil penanganan petugas',
          r.updatedAt || r.createdAt || null,
          new Date(),
        ]
      );
    }

    // In runtime mode, detach obsolete laporan_foto rows for this report only (never deletes media_objects or other reports)
    if (!options.idempotentMigrationMode) {
      if (activePhotoRowIds.length > 0) {
        await client.query(
          'DELETE FROM laporan_foto WHERE id_tiket = $1 AND NOT (id = ANY($2::text[]))',
          [r.id, activePhotoRowIds]
        );
      } else {
        await client.query('DELETE FROM laporan_foto WHERE id_tiket = $1', [r.id]);
      }
    }

    const timeline = Array.isArray(r.timeline) ? r.timeline : [];
    for (let tIdx = 0; tIdx < timeline.length; tIdx += 1) {
      const step = timeline[tIdx];
      const stepId = normalizeTimelineStepId(r.id, step.id, tIdx);
      await client.query(
        `INSERT INTO laporan_timeline (
           id, id_tiket, status, title, description, actor, photo_url, timestamp_label, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO NOTHING`,
        [
          stepId,
          r.id,
          step.status,
          step.title,
          step.description,
          step.actor,
          step.photoUrl || null,
          step.timestamp || null,
          step.createdAtIso ? new Date(step.createdAtIso) : new Date(createdDate.getTime() + tIdx * 1000),
        ]
      );
    }
  }

  // 5. supports
  for (const s of snapshot.supports || []) {
    await client.query(
      `INSERT INTO report_supports (id_tiket, supporter_hash, created_at)
       VALUES ($1,$2,$3)
       ON CONFLICT (id_tiket, supporter_hash) DO NOTHING`,
      [s.reportId, s.supporterHash, new Date(s.createdAt || Date.now())]
    );
  }

  // 6. notifications
  const validReportIds = new Set((snapshot.reports || []).map((r) => r.id));
  for (const n of snapshot.notifications || []) {
    if (!validReportIds.has(n.reportId)) continue;
    await client.query(
      `INSERT INTO notifications (
         id, id_tiket, report_title, status, title, message, type, is_read, timestamp_label, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) ${
         onConflictMode === 'DO NOTHING' ? 'DO NOTHING' : 'DO UPDATE SET is_read = EXCLUDED.is_read'
       }`,
      [
        n.id,
        n.reportId,
        n.reportTitle,
        n.status,
        n.title,
        n.message,
        n.type || 'status_update',
        Boolean(n.isRead),
        n.timestamp || null,
        n.createdAtIso ? new Date(n.createdAtIso) : new Date(),
      ]
    );
  }

  // 7. idempotency_records
  for (const rec of snapshot.idempotencyRecords || []) {
    if (!validReportIds.has(rec.reportId)) continue;
    await client.query(
      `INSERT INTO idempotency_records (idempotency_key, id_tiket, created_at)
       VALUES ($1,$2,$3)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [rec.key, rec.reportId, new Date(rec.createdAtMs || Date.now())]
    );
  }

  // 8. otp_challenges
  for (const ch of snapshot.otpChallenges || []) {
    await client.query(
      `INSERT INTO otp_challenges (
         id, challenge_id, phone_hash, otp_hash, purpose, expires_at, attempts, max_attempts,
         sent_at, resend_available_at, verified_at, consumed_at, grant_token_hash, grant_expires_at,
         provider, provider_message_id, delivery_status, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (challenge_id) ${
         onConflictMode === 'DO NOTHING'
           ? 'DO NOTHING'
           : `DO UPDATE SET
               attempts = EXCLUDED.attempts,
               verified_at = EXCLUDED.verified_at,
               consumed_at = EXCLUDED.consumed_at,
               grant_token_hash = EXCLUDED.grant_token_hash,
               grant_expires_at = EXCLUDED.grant_expires_at,
               delivery_status = EXCLUDED.delivery_status`
       }`,
      [
        ch.id,
        ch.challengeId,
        ch.phoneHash,
        ch.otpHash,
        ch.purpose,
        new Date(ch.expiresAtMs),
        ch.attempts,
        ch.maxAttempts,
        new Date(ch.sentAtMs),
        new Date(ch.resendAvailableAtMs),
        ch.verifiedAt ? new Date(ch.verifiedAt) : null,
        ch.consumedAt ? new Date(ch.consumedAt) : null,
        ch.grantTokenHash || null,
        ch.grantExpiresAtMs ? new Date(ch.grantExpiresAtMs) : null,
        ch.provider,
        ch.providerMessageId || null,
        ch.deliveryStatus,
        new Date(ch.createdAt || ch.sentAtMs),
      ]
    );
  }

  // 9. audit_logs
  for (const a of snapshot.auditLogs || []) {
    await client.query(
      `INSERT INTO audit_logs (
         id, actor_id, actor_name, actor_role, action, target_type, target_id,
         details, reason, metadata_json, ip_address, timestamp_label, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (id) DO NOTHING`,
      [
        a.id,
        a.actorId,
        a.actorName,
        a.actorRole,
        a.action,
        a.targetType,
        a.targetId || null,
        a.details,
        a.reason || null,
        a.metadata ? JSON.stringify(a.metadata) : null,
        a.ip || null,
        a.timestamp || null,
        a.createdAtIso ? new Date(a.createdAtIso) : new Date(),
      ]
    );
  }

  // 10. ticket_sequences
  for (const [yrStr, seq] of Object.entries(snapshot.lastSequenceByYear || {})) {
    const yr = Number(yrStr);
    if (!Number.isInteger(yr)) continue;
    await client.query(
      `INSERT INTO ticket_sequences (entity_type, year, last_seq, updated_at)
       VALUES ('report', $1, $2, NOW())
       ON CONFLICT (entity_type, year) DO UPDATE
       SET last_seq = GREATEST(ticket_sequences.last_seq, EXCLUDED.last_seq), updated_at = NOW()`,
      [yr, Number(seq)]
    );
  }
  for (const [yrStr, seq] of Object.entries(snapshot.lastReporterSeqByYear || {})) {
    const yr = Number(yrStr);
    if (!Number.isInteger(yr)) continue;
    await client.query(
      `INSERT INTO ticket_sequences (entity_type, year, last_seq, updated_at)
       VALUES ('reporter', $1, $2, NOW())
       ON CONFLICT (entity_type, year) DO UPDATE
       SET last_seq = GREATEST(ticket_sequences.last_seq, EXCLUDED.last_seq), updated_at = NOW()`,
      [yr, Number(seq)]
    );
  }

  // 11. media_objects
  if (
    Array.isArray(options.deletedMediaIds) &&
    options.deletedMediaIds.length > 0 &&
    !options.idempotentMigrationMode
  ) {
    await client.query('DELETE FROM media_objects WHERE id = ANY($1::text[])', [
      options.deletedMediaIds,
    ]);
  }
  for (const m of snapshot.mediaObjects || []) {
    const safeRepId = m.reportId && validReportIds.has(m.reportId) ? m.reportId : null;
    await client.query(
      `INSERT INTO media_objects (
         id, storage_provider, blob_pathname, original_url, is_private,
         mime_type, size_bytes, sha256_hash, kind, report_id, access_token_hash, uploaded_by,
         validation_status, validation_summary_json, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (id) ${
         onConflictMode === 'DO NOTHING'
           ? `DO UPDATE SET
               report_id = COALESCE(EXCLUDED.report_id, media_objects.report_id)`
           : `DO UPDATE SET
               report_id = EXCLUDED.report_id,
               access_token_hash = EXCLUDED.access_token_hash,
               validation_status = COALESCE(EXCLUDED.validation_status, media_objects.validation_status),
               validation_summary_json = COALESCE(EXCLUDED.validation_summary_json, media_objects.validation_summary_json)`
       }`,
      [
        m.id,
        m.storageProvider,
        m.blobPathname,
        m.originalUrl || null,
        m.isPrivate,
        m.mimeType,
        m.sizeBytes,
        m.sha256Hash || null,
        m.kind,
        safeRepId,
        m.accessTokenHash ?? null,
        m.uploadedBy || null,
        m.validationStatus || null,
        m.validationSummary ? JSON.stringify(m.validationSummary) : null,
        new Date(m.createdAt || Date.now()),
      ]
    );
  }

  // 11b. report_relations (authoritative sync: confirmed_supporting, related_pending, not_duplicate, unlinked)
  let existingRelationsRows: PgReportRelationRow[] = [];
  if (!options.idempotentMigrationMode) {
    const existingRelationsRes = await client.query<PgReportRelationRow>(
      `SELECT id, primary_report_id, related_report_id, relation_status,
              updated_by, reason, created_at, updated_at
       FROM report_relations
       ORDER BY updated_at ASC, created_at ASC`
    );
    existingRelationsRows = existingRelationsRes.rows;
  }
  const relationPlan = buildDesiredReportRelationSyncPlan(
    snapshot.reports || [],
    existingRelationsRows,
    { idempotentMigrationMode: Boolean(options.idempotentMigrationMode) }
  );

  for (const relRec of relationPlan) {
    await client.query(
      `INSERT INTO report_relations (
         id, primary_report_id, related_report_id, relation_status,
         updated_by, reason, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())
       ON CONFLICT (primary_report_id, related_report_id) ${
         onConflictMode === 'DO NOTHING'
           ? 'DO NOTHING'
           : `DO UPDATE SET
               relation_status = EXCLUDED.relation_status,
               updated_by = EXCLUDED.updated_by,
               reason = EXCLUDED.reason,
               updated_at = NOW()`
       }`,
      [
        relRec.id,
        relRec.primaryReportId,
        relRec.relatedReportId,
        relRec.relationStatus,
        relRec.updatedBy || 'Posko CiGap',
        relRec.reason || null,
      ]
    );
  }

  // Recompute supporting_report_count & primary_report_id on laporan directly from report_relations
  if (!options.idempotentMigrationMode) {
    await recomputeLaporanRelationSummaryFromPgTx(client);
  }

  // 12. system_settings
  if (snapshot.systemSettings) {
    const s = snapshot.systemSettings;
    await client.query(
      `INSERT INTO system_settings (
         id, service_area_name, auto_quarantine_threshold, default_sla_days,
         allow_anonymous_contact, updated_at, updated_by
       ) VALUES (1, $1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) ${
         onConflictMode === 'DO NOTHING'
           ? 'DO NOTHING'
           : `DO UPDATE SET
               service_area_name = EXCLUDED.service_area_name,
               auto_quarantine_threshold = EXCLUDED.auto_quarantine_threshold,
               default_sla_days = EXCLUDED.default_sla_days,
               allow_anonymous_contact = EXCLUDED.allow_anonymous_contact,
               updated_at = EXCLUDED.updated_at,
               updated_by = EXCLUDED.updated_by`
       }`,
      [
        s.serviceAreaName,
        s.autoQuarantineThreshold,
        s.defaultSlaDays,
        s.allowAnonymousContact,
        new Date(s.updatedAt || Date.now()),
        s.updatedBy || 'Sistem CiGap',
      ]
    );
  }
}

/**
 * Live health, schema, migration, and legacy-baseline diagnostic check for PostgreSQL.
 * NEVER exposes connection strings, credentials, or raw PII.
 */
export async function checkPostgresHealthAndSchema(): Promise<PostgresHealthReport> {
  const pooledUrl = getPooledDatabaseUrl();
  const unpooledUrl = process.env.DATABASE_URL_UNPOOLED?.trim() || '';
  const driverActive = isPostgresDriverEnabled();

  if (!pooledUrl) {
    return {
      configured: false,
      driverActive: false,
      pooledUrlConfigured: false,
      unpooledUrlConfigured: Boolean(unpooledUrl),
      connected: false,
      latencyMs: null,
      serverVersion: null,
      schemaValid: false,
      missingTables: [...REQUIRED_POSTGRES_TABLES],
      appliedMigrations: [],
      counts: null,
      legacyBaselinePresent: null,
    };
  }

  const startedAt = Date.now();
  let pool: Pool | null = null;
  let ownsPool = false;

  try {
    pool = getPostgresPool();
    if (!pool) {
      pool = createServerlessPool(pooledUrl, 2);
      ownsPool = true;
    }

    const versionRes = await pool.query<{ version: string }>('SELECT version()');
    const latencyMs = Date.now() - startedAt;
    const rawVersion = versionRes.rows[0]?.version || '';
    const serverVersion = rawVersion.split(' ').slice(0, 2).join(' ') || 'PostgreSQL';

    const tablesRes = await pool.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
    );
    const existingTables = new Set(tablesRes.rows.map((r) => r.tablename));
    const missingTables = REQUIRED_POSTGRES_TABLES.filter((t) => !existingTables.has(t));
    const schemaValid = missingTables.length === 0;

    let appliedMigrations: string[] = [];
    if (existingTables.has('schema_migrations')) {
      const migRes = await pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY applied_at ASC'
      );
      appliedMigrations = migRes.rows.map((r) => r.version);
    }

    let counts: PostgresHealthReport['counts'] = null;
    let legacyBaselinePresent: PostgresHealthReport['legacyBaselinePresent'] = null;

    if (schemaValid) {
      const countRow = await pool.query<QueryResultRow>(
        `SELECT
           (SELECT COUNT(*)::int FROM laporan) AS reports,
           (SELECT COUNT(*)::int FROM warga_pelapor) AS reporters,
           (SELECT COUNT(*)::int FROM staff_users) AS staff_users,
           (SELECT COUNT(*)::int FROM laporan_foto) AS photos,
           (SELECT COUNT(*)::int FROM laporan_timeline) AS timeline,
           (SELECT COUNT(*)::int FROM notifications) AS notifications,
           (SELECT COUNT(*)::int FROM report_supports) AS supports,
           (SELECT COUNT(*)::int FROM audit_logs) AS audit_logs,
           (SELECT COUNT(*)::int FROM otp_challenges) AS otp_challenges,
           (SELECT COUNT(*)::int FROM media_objects) AS media_objects`
      );
      const c = countRow.rows[0] || {};
      counts = {
        reports: Number(c.reports || 0),
        reporters: Number(c.reporters || 0),
        staffUsers: Number(c.staff_users || 0),
        photos: Number(c.photos || 0),
        timeline: Number(c.timeline || 0),
        notifications: Number(c.notifications || 0),
        supports: Number(c.supports || 0),
        auditLogs: Number(c.audit_logs || 0),
        otpChallenges: Number(c.otp_challenges || 0),
        mediaObjects: Number(c.media_objects || 0),
      };

      const legacyIds = [
        'CPT-2026-001',
        'CPT-2026-002',
        'CPT-2026-003',
        'CPT-2026-004',
        'CPT-2026-005',
        'CPT-2026-006',
        'CPT-2026-007',
      ];
      const legacyRepRes = await pool.query<{ id_tiket: string }>(
        `SELECT id_tiket FROM laporan WHERE id_tiket = ANY($1::text[]) ORDER BY id_tiket ASC`,
        [legacyIds]
      );
      const foundLegacyReportIds = legacyRepRes.rows.map((r) => r.id_tiket);

      const plpRes = await pool.query<{ id_pelapor: string }>(
        `SELECT id_pelapor FROM warga_pelapor WHERE id_pelapor = 'PLP-2026-001'`
      );

      legacyBaselinePresent = {
        hasCpt001To007: foundLegacyReportIds.length === 7,
        foundLegacyReportIds,
        hasPlp001: (plpRes.rowCount || 0) > 0,
      };
    }

    return {
      configured: true,
      driverActive,
      pooledUrlConfigured: true,
      unpooledUrlConfigured: Boolean(unpooledUrl),
      connected: true,
      latencyMs,
      serverVersion,
      schemaValid,
      missingTables,
      appliedMigrations,
      counts,
      legacyBaselinePresent,
    };
  } catch (err) {
    const safeMsg =
      err instanceof Error
        ? err.message.replace(/postgres(ql)?:\/\/[^\s]+/gi, '[REDACTED_URL]')
        : 'Gagal terhubung ke PostgreSQL.';
    return {
      configured: true,
      driverActive,
      pooledUrlConfigured: true,
      unpooledUrlConfigured: Boolean(unpooledUrl),
      connected: false,
      latencyMs: Date.now() - startedAt,
      serverVersion: null,
      schemaValid: false,
      missingTables: [...REQUIRED_POSTGRES_TABLES],
      appliedMigrations: [],
      counts: null,
      legacyBaselinePresent: null,
      errorMessage: safeMsg,
    };
  } finally {
    if (ownsPool && pool) {
      await pool.end().catch(() => {});
    }
  }
}

export function computeBufferSha256(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
