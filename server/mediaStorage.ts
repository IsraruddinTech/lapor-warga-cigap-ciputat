import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  get as getVercelBlob,
  put as putVercelBlob,
  list as listVercelBlob,
} from '@vercel/blob';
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

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function getS3Config() {
  const endpoint = process.env.S3_ENDPOINT?.trim() || '';
  const bucket = process.env.S3_BUCKET?.trim() || '';
  const region = process.env.S3_REGION?.trim() || 'auto';
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() || '';
  const configured = Boolean(endpoint && bucket && accessKeyId && secretAccessKey);
  return { endpoint, bucket, region, accessKeyId, secretAccessKey, configured };
}

export function getMediaStorageStatus(): MediaStorageStatus {
  const isVercel = Boolean(process.env.VERCEL);
  const rawDriver = (process.env.CIGAP_MEDIA_DRIVER || '').trim().toLowerCase();
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim() || '';
  const s3 = getS3Config();

  let driver: MediaDriver = 'local_disk';
  if (rawDriver === 'vercel_blob') {
    driver = 'vercel_blob';
  } else if (rawDriver === 's3') {
    driver = 's3';
  } else if (rawDriver === 'local_disk') {
    driver = 'local_disk';
  } else if (blobToken) {
    driver = 'vercel_blob';
  } else if (s3.configured) {
    driver = 's3';
  } else {
    driver = 'local_disk';
  }

  if (driver === 'vercel_blob') {
    const ready = Boolean(blobToken);
    return {
      driver,
      configuredDriverRaw: rawDriver || 'auto(vercel_blob)',
      isPrivateByDefault: true,
      isPersistentOnVercel: ready,
      readyForProduction: ready,
      vercelBlobConfigured: ready,
      s3Configured: s3.configured,
      statusMessage: ready
        ? 'Vercel Blob Private Storage aktif. Foto disimpan privat dan dilayani melalui proxy backend terotorisasi (/api/media/:id).'
        : 'CIGAP_MEDIA_DRIVER=vercel_blob diset tetapi BLOB_READ_WRITE_TOKEN belum dikonfigurasi.',
    };
  }

  if (driver === 's3') {
    return {
      driver,
      configuredDriverRaw: rawDriver || 'auto(s3)',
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
      ? 'Penyimpanan foto masih mengarah ke filesystem sementara Vercel (/tmp) yang TIDAK permanen. Konfigurasikan CIGAP_MEDIA_DRIVER=vercel_blob dan BLOB_READ_WRITE_TOKEN.'
      : 'Penyimpanan foto menggunakan disk lokal pengembangan (data/uploads). Untuk Production Vercel, aktifkan Vercel Blob Private Storage atau S3 Private Bucket.',
  };
}

function validateImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 4) return false;
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (mime === 'image/gif') {
    const hdr = buf.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function decodeAndValidateDataUrl(dataUrl: string): {
  buffer: Buffer;
  mimeType: string;
  ext: string;
  sha256: string;
} {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error('Format gambar tidak valid. Gunakan file JPG, PNG, WEBP, atau GIF.');
  }

  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext = MIME_TO_EXT[mimeType] || 'jpg';
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');

  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Ukuran gambar tidak valid atau melebihi batas maksimal 10 MB.');
  }

  if (!validateImageMagicBytes(buffer, mimeType)) {
    throw new Error('Konten berkas gambar tidak cocok dengan tipe MIME yang dideklarasikan.');
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, mimeType, ext, sha256 };
}

// --- Native AWS Signature V4 helper for S3-compatible private buckets (R2/S3/MinIO) ---

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function buildS3SignedHeaders(params: {
  method: 'PUT' | 'GET' | 'HEAD';
  objectKey: string;
  body: Buffer | string;
  contentType?: string;
}): { url: string; headers: Record<string, string> } {
  const s3 = getS3Config();
  if (!s3.configured) {
    throw new Error('Konfigurasi S3 private bucket belum lengkap.');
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
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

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
 * Stores a validated image buffer into the configured storage driver (Private Vercel Blob, Private S3, or Local Disk).
 * Never silently writes permanent Production uploads to ephemeral Vercel /tmp when Blob/S3 is configured.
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
}): Promise<StoredMediaUploadResult> {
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
      throw new Error(
        'BLOB_READ_WRITE_TOKEN belum dikonfigurasi untuk CIGAP_MEDIA_DRIVER=vercel_blob.'
      );
    }
    const putResult = await putVercelBlob(pathname, params.buffer, {
      access: 'private',
      contentType: params.mimeType,
      addRandomSuffix: false,
      token,
    });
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
      createdAt,
    };
    return {
      record,
      proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`,
    };
  }

  if (status.driver === 's3') {
    if (!status.s3Configured) {
      throw new Error('Konfigurasi S3 Private Bucket belum lengkap untuk CIGAP_MEDIA_DRIVER=s3.');
    }
    const { url, headers } = buildS3SignedHeaders({
      method: 'PUT',
      objectKey: pathname,
      body: params.buffer,
      contentType: params.mimeType,
    });
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(params.buffer),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`Gagal mengunggah objek media ke S3 private bucket (HTTP ${res.status}).`);
    }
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
      createdAt,
    };
    return {
      record,
      proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`,
    };
  }

  // Block permanent Production uploads onto Vercel ephemeral /tmp when explicitly in Production without private object storage
  if (isVercel && process.env.CIGAP_ALLOW_EPHEMERAL_UPLOADS !== 'true') {
    throw new Error(
      'Penyimpanan foto permanen (Vercel Blob Private Storage atau S3 Private Bucket) belum dikonfigurasi pada Vercel. Unggahan ke filesystem sementara (/tmp) dinonaktifkan.'
    );
  }

  // Local disk development storage with strict path confinement
  if (!fs.existsSync(params.uploadsDir)) {
    fs.mkdirSync(params.uploadsDir, { recursive: true });
  }
  const resolvedBase = path.resolve(params.uploadsDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path berkas unggahan tidak valid.');
  }
  fs.writeFileSync(resolvedTarget, params.buffer);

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
    createdAt,
  };

  return {
    record,
    proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`,
  };
}

/**
 * Reads a stored private media object from Vercel Blob, S3, or Local Disk for authorized backend proxy streaming.
 */
export async function readPrivateMediaObject(
  record: PgMediaObjectRecord,
  uploadsDir: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (record.storageProvider === 'vercel_blob') {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) return null;
    const target = record.originalUrl || record.blobPathname;
    const blobResult = await getVercelBlob(target, {
      access: 'private',
      token,
    });
    if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) {
      return null;
    }
    const chunks: Uint8Array[] = [];
    const reader = blobResult.stream.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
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
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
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
      await listVercelBlob({ limit: 1, token });
      return { ok: true, detail: 'Vercel Blob Private Storage terhubung dan kredensial terverifikasi.' };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'BlobStoreSuspendedError') {
        return { ok: false, detail: 'Vercel Blob Store sedang ditangguhkan (suspended).' };
      }
      if (name === 'BlobStoreNotFoundError') {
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
