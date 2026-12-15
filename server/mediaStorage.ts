import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BlobError,
  BlobFileTooLargeError,
  BlobNotFoundError,
  BlobStoreNotFoundError,
  BlobStoreSuspendedError,
  del as sdkDel,
  get as sdkGet,
  list as sdkList,
  put as sdkPut,
  type DeleteCommandOptions,
  type GetBlobResult,
  type GetCommandOptions,
  type ListBlobResult,
  type ListCommandOptions,
  type PutBlobResult,
  type PutCommandOptions,
} from '@vercel/blob';
import {
  validatePhotoBuffer,
  type PhotoValidationResult,
  type PhotoValidationStatus,
} from './photoValidator.ts';
import type { ReportPhotoValidationSummary } from '../src/types.ts';
import type { PgMediaObjectRecord } from './postgresRepo.ts';

export type MediaDriver = 'local_disk' | 'vercel_blob' | 's3';

export interface MediaStorageStatus {
  driver: MediaDriver;
  configuredDriverRaw: string;
  isPrivateByDefault: boolean;
  isPersistentOnVercel: boolean;
  readyForProduction: boolean;
  vercelBlobConfigured: boolean;
  s3Configured: boolean;
  statusMessage: string;
}

export interface StoredMediaUploadResult {
  record: PgMediaObjectRecord;
  proxyUrl: string;
}

export interface PendingMediaCleanupRecord {
  id: string;
  storageProvider: 'local_disk' | 'vercel_blob' | 's3';
  target: string;
  reportId?: string | null;
  attempts: number;
  maxAttempts: number;
  lastError: string;
  queuedAt: string;
  nextRetryAt: string;
}

export interface MediaCleanupResult {
  deleted: boolean;
  skipped?: boolean;
  retryable?: boolean;
  attempts: number;
  error?: string;
}

export interface VercelBlobClientAdapter {
  put: (
    pathname: string,
    body: Buffer | Uint8Array | string | ReadableStream<Uint8Array>,
    options: PutCommandOptions
  ) => Promise<PutBlobResult>;
  get: (
    urlOrPathname: string,
    options: GetCommandOptions
  ) => Promise<GetBlobResult | null>;
  list: (options?: ListCommandOptions) => Promise<ListBlobResult>;
  del: (
    urlOrPathname: string | string[],
    options?: DeleteCommandOptions
  ) => Promise<void>;
}

function resolveRequiredVercelBlobToken(explicitToken?: string): string {
  const token = (explicitToken ?? process.env.BLOB_READ_WRITE_TOKEN ?? '').trim();
  if (!token) {
    throw new MediaStorageUnavailableError(
      'Konfigurasi Vercel Blob belum lengkap: BLOB_READ_WRITE_TOKEN belum tersedia.'
    );
  }
  return token;
}

function isVercelBlobError(
  err: unknown,
  ErrorClass: new (...args: never[]) => BlobError,
  expectedName: string
): boolean {
  if (err instanceof ErrorClass) {
    return true;
  }
  if (err instanceof Error) {
    return err.name === expectedName || err.constructor?.name === expectedName;
  }
  return false;
}

function createProductionVercelBlobClient(): VercelBlobClientAdapter {
  return {
    async put(pathname, body, options) {
      const token = resolveRequiredVercelBlobToken(options?.token);
      const normalizedBody =
        body instanceof Uint8Array && !Buffer.isBuffer(body)
          ? Buffer.from(body.buffer, body.byteOffset, body.byteLength)
          : body;
      return sdkPut(pathname, normalizedBody, {
        ...options,
        access: 'private',
        addRandomSuffix: options?.addRandomSuffix ?? false,
        allowOverwrite: options?.allowOverwrite ?? false,
        token,
        abortSignal: options?.abortSignal ?? AbortSignal.timeout(15_000),
      });
    },
    async get(urlOrPathname, options) {
      const token = resolveRequiredVercelBlobToken(options?.token);
      return sdkGet(urlOrPathname, {
        ...options,
        access: 'private',
        token,
        abortSignal: options?.abortSignal ?? AbortSignal.timeout(15_000),
      });
    },
    async list(options) {
      const token = resolveRequiredVercelBlobToken(options?.token);
      return sdkList({
        ...options,
        token,
        abortSignal: options?.abortSignal ?? AbortSignal.timeout(10_000),
      });
    },
    async del(urlOrPathname, options) {
      const token = resolveRequiredVercelBlobToken(options?.token);
      return sdkDel(urlOrPathname, {
        ...options,
        token,
        abortSignal: options?.abortSignal ?? AbortSignal.timeout(10_000),
      });
    },
  };
}

const defaultVercelBlobClient: VercelBlobClientAdapter = createProductionVercelBlobClient();

let activeVercelBlobClient: VercelBlobClientAdapter = defaultVercelBlobClient;

/**
 * Allows isolated unit tests to stub/mock Vercel Blob SDK calls without ever
 * opening a real network connection to Vercel Blob. Pass `null` to restore
 * the production `@vercel/blob` SDK adapter.
 */
export function setVercelBlobClientForTesting(
  adapter: Partial<VercelBlobClientAdapter> | null
): void {
  if (!adapter) {
    activeVercelBlobClient = defaultVercelBlobClient;
    return;
  }
  activeVercelBlobClient = {
    ...defaultVercelBlobClient,
    ...adapter,
  };
}

/**
 * Conservative image size limit aligned across client and server for Vercel Serverless safety:
 * - Vercel Serverless HTTP request body limit is ~4.5 MB.
 * - Base64 encoding adds ~33.3% overhead (3 MB binary -> ~4.0 MB base64 + JSON envelope < 4.5 MB).
 */
export const MAX_IMAGE_MB = 3;
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024; // 3,145,728 bytes
export const MIN_IMAGE_BYTES = 16; // Minimum valid image buffer size (1x1 PNG is ~67 bytes)
export const MAX_IMAGE_DATA_URL_LENGTH = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 512;

export type SafePhotoValidationMeta = Omit<PhotoValidationResult, 'sanitizedBuffer'>;

export function toReportPhotoValidationSummary(
  meta: SafePhotoValidationMeta
): ReportPhotoValidationSummary {
  return {
    status: meta.status,
    detectedMime: meta.detectedMime,
    width: meta.width,
    height: meta.height,
    sizeBytes: meta.sizeBytes,
    exifStatus: meta.exifStatus,
    reasons: [...meta.reasons],
    userMessage: meta.userMessage,
    checkedAt: meta.checkedAt,
  };
}

export class MediaValidationError extends Error {
  readonly statusCode: 400 | 413;
  readonly validation?: SafePhotoValidationMeta;

  constructor(
    message: string,
    statusCode: 400 | 413 = 400,
    validation?: SafePhotoValidationMeta
  ) {
    super(message);
    this.name = 'MediaValidationError';
    this.statusCode = statusCode;
    this.validation = validation;
  }
}

export class MediaStorageUnavailableError extends Error {
  readonly statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = 'MediaStorageUnavailableError';
  }
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function getS3Config(env: NodeJS.ProcessEnv = process.env) {
  const endpoint = env.S3_ENDPOINT?.trim() || '';
  const bucket = env.S3_BUCKET?.trim() || '';
  const region = env.S3_REGION?.trim() || 'auto';
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim() || '';
  const configured = Boolean(endpoint && bucket && accessKeyId && secretAccessKey);
  return { endpoint, bucket, region, accessKeyId, secretAccessKey, configured };
}

/**
 * Single authoritative media driver resolver shared by server/mediaStorage.ts and server/postgresRepo.ts.
 *
 * SECURITY RULE (Strict Environment Isolation):
 * - Vercel Blob is ONLY activated when CIGAP_MEDIA_DRIVER is explicitly set to "vercel_blob".
 * - Presence of BLOB_READ_WRITE_TOKEN alone MUST NEVER auto-activate Vercel Blob
 *   (prevents other Preview branches or unintended environments from writing to staging Blob).
 * - S3 is ONLY activated when CIGAP_MEDIA_DRIVER is explicitly set to "s3".
 * - Otherwise resolves to "local_disk" (which fails closed on Vercel Serverless and stays compatible in local dev).
 */
export function resolveConfiguredMediaDriver(
  env: NodeJS.ProcessEnv = process.env
): MediaDriver {
  const rawDriver = (env.CIGAP_MEDIA_DRIVER || '').trim().toLowerCase();
  if (rawDriver === 'vercel_blob') {
    return 'vercel_blob';
  }
  if (rawDriver === 's3') {
    return 's3';
  }
  return 'local_disk';
}

export function getMediaStorageStatus(
  env: NodeJS.ProcessEnv = process.env
): MediaStorageStatus {
  const isVercel = Boolean(env.VERCEL);
  const rawDriver = (env.CIGAP_MEDIA_DRIVER || '').trim().toLowerCase();
  const blobToken = env.BLOB_READ_WRITE_TOKEN?.trim() || '';
  const s3 = getS3Config(env);
  const driver = resolveConfiguredMediaDriver(env);

  if (driver === 'vercel_blob') {
    const ready = Boolean(blobToken);
    return {
      driver,
      configuredDriverRaw: 'vercel_blob',
      isPrivateByDefault: true,
      isPersistentOnVercel: ready,
      readyForProduction: ready,
      vercelBlobConfigured: ready,
      s3Configured: s3.configured,
      statusMessage: ready
        ? 'Vercel Blob Private Storage aktif. Foto disimpan privat dan dilayani melalui proxy backend terotorisasi (/api/media/:id).'
        : 'CIGAP_MEDIA_DRIVER=vercel_blob diset tetapi BLOB_READ_WRITE_TOKEN belum dikonfigurasi. Unggahan dinonaktifkan hingga token tersedia.',
    };
  }

  if (driver === 's3') {
    return {
      driver,
      configuredDriverRaw: 's3',
      isPrivateByDefault: true,
      isPersistentOnVercel: s3.configured,
      readyForProduction: s3.configured,
      vercelBlobConfigured: Boolean(blobToken),
      s3Configured: s3.configured,
      statusMessage: s3.configured
        ? 'S3-Compatible Private Bucket aktif. Foto disimpan privat dan diakses melalui proxy backend terotorisasi.'
        : 'CIGAP_MEDIA_DRIVER=s3 diset tetapi kredensial S3 (S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY) belum lengkap.',
    };
  }

  return {
    driver: 'local_disk',
    configuredDriverRaw: rawDriver || 'local_disk',
    isPrivateByDefault: true,
    isPersistentOnVercel: false,
    readyForProduction: false,
    vercelBlobConfigured: Boolean(blobToken),
    s3Configured: s3.configured,
    statusMessage: isVercel
      ? 'Driver media privat belum diaktifkan secara eksplisit (CIGAP_MEDIA_DRIVER belum diset ke "vercel_blob" atau "s3"). Penulisan ke filesystem sementara Vercel (/tmp) diblokir (fail-closed).'
      : 'Penyimpanan foto menggunakan disk lokal pengembangan (data/uploads). Untuk lingkungan Vercel, set CIGAP_MEDIA_DRIVER=vercel_blob beserta BLOB_READ_WRITE_TOKEN.',
  };
}

export function decodeAndValidateDataUrl(
  dataUrl: string,
  options: {
    originalFilename?: string | null;
    declaredMimeType?: string | null;
  } = {}
): {
  buffer: Buffer;
  mimeType: string;
  ext: string;
  sha256: string;
  validation: SafePhotoValidationMeta;
  status: PhotoValidationStatus;
} {
  if (typeof dataUrl !== 'string' || !dataUrl.trim()) {
    throw new MediaValidationError(
      'Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.',
      400
    );
  }

  const headerMatch = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,/i);
  if (!headerMatch) {
    throw new MediaValidationError(
      'Format gambar tidak valid atau tidak didukung. Gunakan file JPG, PNG, atau WebP.',
      400
    );
  }

  const rawBase64 = dataUrl.slice(headerMatch[0].length).replace(/\s+/g, '');
  if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
    throw new MediaValidationError(
      'Data gambar rusak atau tidak lengkap. Silakan pilih ulang foto Anda.',
      400
    );
  }

  // Fast pre-decode payload size guard (protects memory and returns 413 cleanly)
  const estimatedDecodedBytes = Math.floor((rawBase64.length * 3) / 4);
  if (
    dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH ||
    estimatedDecodedBytes > MAX_IMAGE_BYTES + 4
  ) {
    throw new MediaValidationError(
      `Ukuran file foto terlalu besar (maksimal ${MAX_IMAGE_MB} MB agar aman diproses pada server). Silakan kompres atau pilih foto yang lebih kecil.`,
      413
    );
  }

  const rawDataUrlMime = headerMatch[1].toLowerCase();
  const normalizedDataUrlMime =
    rawDataUrlMime === 'image/jpg' ? 'image/jpeg' : rawDataUrlMime;
  const declaredMime =
    options.declaredMimeType && options.declaredMimeType.trim()
      ? options.declaredMimeType.trim().toLowerCase() === 'image/jpg'
        ? 'image/jpeg'
        : options.declaredMimeType.trim().toLowerCase()
      : normalizedDataUrlMime;

  const decodedBuffer = Buffer.from(rawBase64, 'base64');

  // If explicit declaredMimeType conflicts with dataUrl header mime, reject immediately
  if (declaredMime !== normalizedDataUrlMime) {
    throw new MediaValidationError(
      'Tipe file yang dikirim tidak konsisten dengan format data gambar.',
      400
    );
  }

  const validationFull = validatePhotoBuffer({
    buffer: decodedBuffer,
    declaredMimeType: declaredMime,
    originalFilename: options.originalFilename,
    maxBytes: MAX_IMAGE_BYTES,
  });

  const { sanitizedBuffer, ...safeMeta } = validationFull;

  if (validationFull.status === 'invalid' || !validationFull.detectedMime) {
    const isOversized = validationFull.reasonCodes.includes('FILE_TOO_LARGE');
    throw new MediaValidationError(
      validationFull.userMessage || validationFull.reasons[0] || 'File foto tidak valid.',
      isOversized ? 413 : 400,
      safeMeta
    );
  }

  const mimeType = validationFull.detectedMime;
  const ext = validationFull.ext || MIME_TO_EXT[mimeType] || 'jpg';

  return {
    buffer: sanitizedBuffer,
    mimeType,
    ext,
    sha256: validationFull.sha256,
    validation: safeMeta,
    status: validationFull.status,
  };
}

// --- Native AWS Signature V4 helper for S3-compatible private buckets (R2/S3/MinIO) ---

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function buildS3SignedHeaders(params: {
  method: 'PUT' | 'GET' | 'HEAD' | 'DELETE';
  objectKey: string;
  body: Buffer | string;
  contentType?: string;
}): { url: string; headers: Record<string, string> } {
  const s3 = getS3Config();
  if (!s3.configured) {
    throw new MediaStorageUnavailableError('Konfigurasi S3 private bucket belum lengkap.');
  }

  const base = s3.endpoint.replace(/\/+$/, '');
  const cleanKey = params.objectKey.replace(/^\/+/, '');
  const encodedKey = cleanKey
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const targetUrl = new URL(`${base}/${encodeURIComponent(s3.bucket)}/${encodedKey}`);

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(params.body);

  const canonicalHeadersList: Array<[string, string]> = [
    ['host', targetUrl.host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', amzDate],
  ];
  if (params.contentType) {
    canonicalHeadersList.push(['content-type', params.contentType]);
  }
  canonicalHeadersList.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = canonicalHeadersList.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(';');

  const canonicalRequest = [
    params.method,
    targetUrl.pathname,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${s3.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${s3.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, s3.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const headers: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${s3.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (params.contentType) {
    headers['Content-Type'] = params.contentType;
  }

  return { url: targetUrl.toString(), headers };
}

/**
 * Stores a validated image buffer into the explicitly configured storage driver
 * (Private Vercel Blob, Private S3, or Local Disk in dev).
 * Fails closed on Vercel Serverless when private object storage is not explicitly enabled.
 */
export async function storePrivateMediaBuffer(params: {
  buffer: Buffer;
  mimeType: string;
  ext: string;
  sha256: string;
  kind: 'bukti_pelapor' | 'hasil_penanganan';
  prefix: string;
  uploadsDir: string;
  reportId?: string | null;
  uploadedBy?: string | null;
  validation?: SafePhotoValidationMeta | null;
}): Promise<StoredMediaUploadResult> {
  if (params.buffer.length > MAX_IMAGE_BYTES) {
    throw new MediaValidationError(
      `Ukuran file foto melebihi batas maksimal ${MAX_IMAGE_MB} MB.`,
      413
    );
  }
  if (params.buffer.length < MIN_IMAGE_BYTES) {
    throw new MediaValidationError('Ukuran file foto terlalu kecil atau kosong.', 400);
  }

  const status = getMediaStorageStatus();
  const isVercel = Boolean(process.env.VERCEL);
  const now = new Date();
  const year = now.getUTCFullYear();
  const mediaId = `med-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const safePrefix = params.prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'evidence';
  const fileName = `${safePrefix}-${mediaId}.${params.ext}`;
  const folder = params.kind === 'hasil_penanganan' ? 'resolved' : 'evidence';
  const pathname = `cigap/${folder}/${year}/${fileName}`;
  const createdAt = now.toISOString();

  // Signed preview token (allows citizen who just uploaded to preview before submit without making file public)
  const rawPreviewToken = crypto.randomBytes(16).toString('hex');
  const accessTokenHash = crypto.createHash('sha256').update(rawPreviewToken, 'utf8').digest('hex');

  if (status.driver === 'vercel_blob') {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      throw new MediaStorageUnavailableError(
        'Konfigurasi Vercel Blob belum lengkap: BLOB_READ_WRITE_TOKEN belum tersedia untuk CIGAP_MEDIA_DRIVER=vercel_blob.'
      );
    }
    let putResult: PutBlobResult;
    try {
      putResult = await activeVercelBlobClient.put(pathname, params.buffer, {
        access: 'private',
        contentType: params.mimeType,
        addRandomSuffix: false,
        allowOverwrite: false,
        token,
      });
    } catch (err) {
      if (err instanceof MediaStorageUnavailableError) {
        throw err;
      }
      if (isVercelBlobError(err, BlobStoreSuspendedError, 'BlobStoreSuspendedError')) {
        throw new MediaStorageUnavailableError(
          'Layanan penyimpanan foto privat sedang ditangguhkan sementara.'
        );
      }
      if (isVercelBlobError(err, BlobFileTooLargeError, 'BlobFileTooLargeError')) {
        throw new MediaValidationError(
          `Ukuran file foto melebihi batas maksimal ${MAX_IMAGE_MB} MB.`,
          413
        );
      }
      throw new MediaStorageUnavailableError(
        'Layanan penyimpanan foto privat (Vercel Blob) sedang tidak tersedia. Silakan coba beberapa saat lagi.'
      );
    }

    const validationSummary = params.validation
      ? toReportPhotoValidationSummary(params.validation)
      : undefined;

    const record: PgMediaObjectRecord = {
      id: mediaId,
      storageProvider: 'vercel_blob',
      blobPathname: putResult.pathname,
      originalUrl: putResult.url,
      isPrivate: true,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.length,
      sha256Hash: params.sha256,
      kind: params.kind,
      reportId: params.reportId || null,
      accessTokenHash,
      uploadedBy: params.uploadedBy || null,
      validationStatus: params.validation?.status,
      validationSummary,
      createdAt,
    };
    return {
      record,
      proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`,
    };
  }

  if (status.driver === 's3') {
    if (!status.s3Configured) {
      throw new MediaStorageUnavailableError(
        'Konfigurasi S3 Private Bucket belum lengkap untuk CIGAP_MEDIA_DRIVER=s3.'
      );
    }
    const { url, headers } = buildS3SignedHeaders({
      method: 'PUT',
      objectKey: pathname,
      body: params.buffer,
      contentType: params.mimeType,
    });
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'PUT',
        headers,
        body: new Uint8Array(params.buffer),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new MediaStorageUnavailableError(
        'Layanan penyimpanan foto privat (S3) tidak dapat dijangkau saat ini.'
      );
    }
    if (!res.ok) {
      throw new MediaStorageUnavailableError(
        `Gagal mengunggah objek media ke S3 private bucket (HTTP ${res.status}).`
      );
    }
    const validationSummary = params.validation
      ? toReportPhotoValidationSummary(params.validation)
      : undefined;

    const record: PgMediaObjectRecord = {
      id: mediaId,
      storageProvider: 's3',
      blobPathname: pathname,
      isPrivate: true,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.length,
      sha256Hash: params.sha256,
      kind: params.kind,
      reportId: params.reportId || null,
      accessTokenHash,
      uploadedBy: params.uploadedBy || null,
      validationStatus: params.validation?.status,
      validationSummary,
      createdAt,
    };
    return {
      record,
      proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`,
    };
  }

  // Fail-closed on Vercel Serverless when CIGAP_MEDIA_DRIVER is not explicitly set to vercel_blob or s3
  if (isVercel && process.env.CIGAP_ALLOW_EPHEMERAL_UPLOADS !== 'true') {
    throw new MediaStorageUnavailableError(
      'Penyimpanan foto permanen (CIGAP_MEDIA_DRIVER=vercel_blob atau s3) belum diaktifkan pada Vercel. Unggahan ke filesystem sementara (/tmp) dinonaktifkan.'
    );
  }

  // Local disk development storage with strict path confinement
  if (!fs.existsSync(params.uploadsDir)) {
    fs.mkdirSync(params.uploadsDir, { recursive: true });
  }
  const resolvedBase = path.resolve(params.uploadsDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new MediaValidationError('Path berkas unggahan tidak valid.', 400);
  }
  fs.writeFileSync(resolvedTarget, params.buffer);

  const validationSummary = params.validation
    ? toReportPhotoValidationSummary(params.validation)
    : undefined;

  const record: PgMediaObjectRecord = {
    id: mediaId,
    storageProvider: 'local_disk',
    blobPathname: fileName,
    originalUrl: `/uploads/${fileName}`,
    isPrivate: true,
    mimeType: params.mimeType,
    sizeBytes: params.buffer.length,
    sha256Hash: params.sha256,
    kind: params.kind,
    reportId: params.reportId || null,
    accessTokenHash,
    uploadedBy: params.uploadedBy || null,
    validationStatus: params.validation?.status,
    validationSummary,
    createdAt,
  };

  return {
    record,
    proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`,
  };
}

/**
 * Reads a stored private media object from Vercel Blob, S3, or Local Disk for authorized backend proxy streaming.
 * - Returns `null` when the object genuinely does not exist (maps to HTTP 404).
 * - Throws `MediaStorageUnavailableError` when storage credentials/upstream are unavailable (maps to HTTP 503).
 */
export async function readPrivateMediaObject(
  record: PgMediaObjectRecord,
  uploadsDir: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (record.storageProvider === 'vercel_blob') {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      throw new MediaStorageUnavailableError(
        'Layanan penyimpanan foto privat belum tersedia untuk membaca objek Vercel Blob.'
      );
    }
    const target = record.originalUrl || record.blobPathname;
    let blobResult: GetBlobResult | null;
    try {
      blobResult = await activeVercelBlobClient.get(target, {
        access: 'private',
        token,
      });
    } catch (err) {
      if (isVercelBlobError(err, BlobNotFoundError, 'BlobNotFoundError')) {
        return null;
      }
      if (err instanceof MediaStorageUnavailableError) {
        throw err;
      }
      throw new MediaStorageUnavailableError(
        'Gagal menjangkau layanan Vercel Blob Private saat memuat foto.'
      );
    }
    if (!blobResult) {
      return null;
    }
    if (blobResult.statusCode !== 200 || !blobResult.stream) {
      throw new MediaStorageUnavailableError(
        'Layanan Vercel Blob Private mengembalikan respons yang tidak dapat dibaca.'
      );
    }
    const chunks: Uint8Array[] = [];
    const reader = blobResult.stream.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
    } catch {
      throw new MediaStorageUnavailableError(
        'Aliran data foto dari Vercel Blob Private terputus saat dibaca.'
      );
    } finally {
      reader.releaseLock();
    }
    return {
      buffer: Buffer.concat(chunks),
      mimeType: blobResult.blob.contentType || record.mimeType || 'application/octet-stream',
    };
  }

  if (record.storageProvider === 's3') {
    const { url, headers } = buildS3SignedHeaders({
      method: 'GET',
      objectKey: record.blobPathname,
      body: '',
    });
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new MediaStorageUnavailableError(
        'Gagal menjangkau layanan S3 Private Bucket saat memuat foto.'
      );
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new MediaStorageUnavailableError(
        `Layanan S3 Private Bucket mengembalikan HTTP ${res.status}.`
      );
    }
    const ab = await res.arrayBuffer();
    return {
      buffer: Buffer.from(ab),
      mimeType: res.headers.get('content-type') || record.mimeType || 'application/octet-stream',
    };
  }

  if (record.storageProvider === 'local_disk') {
    const resolvedBase = path.resolve(uploadsDir);
    const safeFile = path.basename(record.blobPathname);
    const resolvedPath = path.resolve(resolvedBase, safeFile);
    if (!resolvedPath.startsWith(resolvedBase + path.sep) || !fs.existsSync(resolvedPath)) {
      return null;
    }
    return {
      buffer: fs.readFileSync(resolvedPath),
      mimeType: record.mimeType || 'application/octet-stream',
    };
  }

  return null;
}

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeCleanupError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown cleanup error');
  const activeToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  const withoutExactToken = activeToken ? raw.split(activeToken).join('[REDACTED_BLOB_TOKEN]') : raw;
  // Never leak tokens or query credentials in error logs/retry records
  return withoutExactToken
    .replace(/vercel_blob_rw_[A-Za-z0-9_-]+/gi, '[REDACTED_BLOB_TOKEN]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 200);
}

/**
 * Safely deletes ONE explicitly verified, unreferenced private media object.
 * - NEVER deletes static_asset files.
 * - NEVER performs bulk prefix deletion.
 * - Retries transient external failures cleanly; returns retryable metadata on exhaustion
 *   so callers can queue a retry without breaking database consistency.
 */
export async function deletePrivateMediaObject(
  record: Pick<PgMediaObjectRecord, 'id' | 'storageProvider' | 'blobPathname' | 'originalUrl'>,
  uploadsDir: string,
  options: { maxRetries?: number; retryDelayMs?: number } = {}
): Promise<MediaCleanupResult> {
  if (record.storageProvider === 'static_asset') {
    return { deleted: false, skipped: true, attempts: 0 };
  }

  const maxRetries = Math.max(0, Math.min(options.maxRetries ?? 2, 5));
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 150);

  if (record.storageProvider === 'vercel_blob') {
    const target = (record.originalUrl || record.blobPathname || '').trim();
    if (!target) {
      return {
        deleted: false,
        skipped: true,
        attempts: 0,
        error: 'Target objek Vercel Blob kosong.',
      };
    }
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      return {
        deleted: false,
        retryable: true,
        attempts: 0,
        error: 'BLOB_READ_WRITE_TOKEN tidak tersedia saat pembersihan objek Blob.',
      };
    }

    let lastError = '';
    for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
      try {
        await activeVercelBlobClient.del(target, { token });
        return { deleted: true, attempts: attempt };
      } catch (err) {
        if (isVercelBlobError(err, BlobNotFoundError, 'BlobNotFoundError')) {
          return { deleted: true, attempts: attempt };
        }
        lastError = sanitizeCleanupError(err);
        if (attempt <= maxRetries) {
          await sleepMs(retryDelayMs * attempt);
        }
      }
    }

    return {
      deleted: false,
      retryable: true,
      attempts: maxRetries + 1,
      error: lastError || 'Gagal menghapus objek pada Vercel Blob.',
    };
  }

  if (record.storageProvider === 's3') {
    const objectKey = (record.blobPathname || '').trim();
    if (!objectKey) {
      return { deleted: false, skipped: true, attempts: 0 };
    }
    const s3 = getS3Config();
    if (!s3.configured) {
      return {
        deleted: false,
        retryable: true,
        attempts: 0,
        error: 'Konfigurasi S3 tidak lengkap saat pembersihan objek.',
      };
    }

    let lastError = '';
    for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
      try {
        const { url, headers } = buildS3SignedHeaders({
          method: 'DELETE',
          objectKey,
          body: '',
        });
        const res = await fetch(url, {
          method: 'DELETE',
          headers,
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok || res.status === 404 || res.status === 204) {
          return { deleted: true, attempts: attempt };
        }
        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = sanitizeCleanupError(err);
      }
      if (attempt <= maxRetries) {
        await sleepMs(retryDelayMs * attempt);
      }
    }

    return {
      deleted: false,
      retryable: true,
      attempts: maxRetries + 1,
      error: lastError || 'Gagal menghapus objek pada S3 Private Bucket.',
    };
  }

  if (record.storageProvider === 'local_disk') {
    const resolvedBase = path.resolve(uploadsDir);
    const safeFile = path.basename(record.blobPathname || '');
    if (!safeFile) {
      return { deleted: false, skipped: true, attempts: 0 };
    }
    const resolvedPath = path.resolve(resolvedBase, safeFile);
    if (!resolvedPath.startsWith(resolvedBase + path.sep)) {
      return {
        deleted: false,
        skipped: true,
        attempts: 0,
        error: 'Path berkas lokal di luar direktori unggahan.',
      };
    }
    if (!fs.existsSync(resolvedPath)) {
      return { deleted: true, attempts: 1 };
    }
    try {
      fs.unlinkSync(resolvedPath);
      return { deleted: true, attempts: 1 };
    } catch (err) {
      return {
        deleted: false,
        retryable: true,
        attempts: 1,
        error: sanitizeCleanupError(err),
      };
    }
  }

  return { deleted: false, skipped: true, attempts: 0 };
}

/**
 * Processes due entries from the pending media cleanup retry queue (single-object deletion only).
 * Never throws; returns updated remaining queue and execution counts.
 */
export async function processPendingMediaCleanups(
  queue: PendingMediaCleanupRecord[],
  uploadsDir: string,
  options: { nowMs?: number; maxBatch?: number; retryDelayMs?: number } = {}
): Promise<{
  remaining: PendingMediaCleanupRecord[];
  succeededIds: string[];
  failedIds: string[];
  exhaustedIds: string[];
}> {
  const nowMs = options.nowMs ?? Date.now();
  const maxBatch = Math.max(1, Math.min(options.maxBatch ?? 10, 50));
  const retryDelayMs = options.retryDelayMs ?? 100;

  const remaining: PendingMediaCleanupRecord[] = [];
  const succeededIds: string[] = [];
  const failedIds: string[] = [];
  const exhaustedIds: string[] = [];
  let processedCount = 0;

  for (const item of queue) {
    const dueMs = Date.parse(item.nextRetryAt || '');
    const isDue = !Number.isFinite(dueMs) || dueMs <= nowMs;
    if (!isDue || processedCount >= maxBatch) {
      remaining.push(item);
      continue;
    }

    processedCount += 1;
    const result = await deletePrivateMediaObject(
      {
        id: item.id,
        storageProvider: item.storageProvider,
        blobPathname: item.target,
        originalUrl: item.storageProvider === 'vercel_blob' ? item.target : undefined,
      },
      uploadsDir,
      { maxRetries: 1, retryDelayMs }
    );

    if (result.deleted || result.skipped) {
      succeededIds.push(item.id);
      continue;
    }

    const nextAttempts = item.attempts + Math.max(1, result.attempts);
    if (nextAttempts >= item.maxAttempts) {
      exhaustedIds.push(item.id);
      // Retain record with exhausted status for operator inspection instead of silently losing audit trail
      remaining.push({
        ...item,
        attempts: nextAttempts,
        lastError: result.error || item.lastError,
        nextRetryAt: new Date(nowMs + 24 * 60 * 60 * 1000).toISOString(),
      });
    } else {
      failedIds.push(item.id);
      const backoffMs = Math.min(60 * 60 * 1000, 5 * 60 * 1000 * nextAttempts);
      remaining.push({
        ...item,
        attempts: nextAttempts,
        lastError: result.error || item.lastError,
        nextRetryAt: new Date(nowMs + backoffMs).toISOString(),
      });
    }
  }

  return { remaining, succeededIds, failedIds, exhaustedIds };
}

/**
 * Verifies live reachability/validity of private Vercel Blob or S3 storage without exposing secrets.
 */
export async function probeMediaStorageConnectivity(): Promise<{
  ok: boolean;
  detail: string;
}> {
  const status = getMediaStorageStatus();
  if (status.driver === 'vercel_blob') {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      return { ok: false, detail: 'BLOB_READ_WRITE_TOKEN belum diatur.' };
    }
    // Check token prefix format (Vercel Blob tokens start with vercel_blob_rw_)
    if (!token.startsWith('vercel_blob_rw_') || token.length < 24) {
      return {
        ok: false,
        detail: 'Format BLOB_READ_WRITE_TOKEN tidak sesuai standar token Vercel Blob.',
      };
    }
    try {
      // Live non-mutating store query: confirms token authorization and active Blob store connectivity
      await activeVercelBlobClient.list({ limit: 1, token });
      return { ok: true, detail: 'Vercel Blob Private Storage terhubung dan kredensial terverifikasi.' };
    } catch (err) {
      if (isVercelBlobError(err, BlobStoreSuspendedError, 'BlobStoreSuspendedError')) {
        return { ok: false, detail: 'Vercel Blob Store sedang ditangguhkan (suspended).' };
      }
      if (isVercelBlobError(err, BlobStoreNotFoundError, 'BlobStoreNotFoundError')) {
        return { ok: false, detail: 'Vercel Blob Store tidak ditemukan untuk token ini.' };
      }
      return {
        ok: false,
        detail: 'Token Vercel Blob ditolak atau layanan tidak dapat dijangkau.',
      };
    }
  }

  if (status.driver === 's3') {
    if (!status.s3Configured) {
      return { ok: false, detail: 'Kredensial S3 belum lengkap.' };
    }
    try {
      const { url, headers } = buildS3SignedHeaders({
        method: 'HEAD',
        objectKey: 'cigap/__preflight_probe_nonexistent__.txt',
        body: '',
      });
      const res = await fetch(url, {
        method: 'HEAD',
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok || res.status === 404) {
        return { ok: true, detail: 'S3 Private Bucket terhubung dan kredensial valid.' };
      }
      return {
        ok: false,
        detail: `S3 Private Bucket mengembalikan HTTP ${res.status}. Periksa akses bucket & kredensial.`,
      };
    } catch {
      return { ok: false, detail: 'Gagal menjangkau endpoint S3 Private Bucket.' };
    }
  }

  return { ok: false, detail: status.statusMessage };
}

export function extractMediaIdFromUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(/^\/api\/media\/(med-[a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}
