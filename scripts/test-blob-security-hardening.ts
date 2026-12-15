#!/usr/bin/env tsx
/**
 * CiGap — Vercel Blob Private Security Hardening & Staging Readiness Test Suite
 *
 * 100% isolated unit & HTTP regression tests:
 * - Zero connections to Neon Production, Neon Staging, real Vercel Blob, or WhatsApp Meta API.
 * - Uses synthetic 1x1 PNG / generated buffers, mocked Vercel Blob adapter, and temporary directories.
 * - Restores all process.env variables and cleans up temporary directories automatically.
 */
import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import {
  BlobNotFoundError,
  BlobStoreNotFoundError,
  BlobStoreSuspendedError,
} from '@vercel/blob';
import {
  decodeAndValidateDataUrl,
  deletePrivateMediaObject,
  getMediaStorageStatus,
  MAX_IMAGE_BYTES,
  MediaStorageUnavailableError,
  MediaValidationError,
  probeMediaStorageConnectivity,
  processPendingMediaCleanups,
  readPrivateMediaObject,
  resolveConfiguredMediaDriver,
  setVercelBlobClientForTesting,
  storePrivateMediaBuffer,
  type PendingMediaCleanupRecord,
} from '../server/mediaStorage.ts';

// Synthetic 1x1 PNG (67 bytes, valid PNG magic bytes)
const VALID_1X1_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const VALID_1X1_PNG_DATA_URL = `data:image/png;base64,${VALID_1X1_PNG_BASE64}`;
const VALID_1X1_PNG_BUF = Buffer.from(VALID_1X1_PNG_BASE64, 'base64');

const SYNTHETIC_BLOB_TOKEN = 'vercel_blob_rw_SYNTHETIC_TEST_TOKEN_000000000000';

function buildSizedPngDataUrl(targetBytes: number): string {
  const buf = Buffer.alloc(targetBytes, 0);
  // Copy valid 1x1 PNG header/bytes at the beginning so magic bytes are valid PNG
  VALID_1X1_PNG_BUF.copy(buf, 0, 0, Math.min(VALID_1X1_PNG_BUF.length, targetBytes));
  return `data:image/png;base64,${buf.toString('base64')}`;
}

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ name, passed: false, error: msg });
    console.error(`[FAIL] ${name}\n       ${msg}`);
  }
}

async function withIsolatedEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<T> | T
): Promise<T> {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(overrides)) {
    saved.set(key, process.env[key]);
    const val = overrides[key];
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
  try {
    return await fn();
  } finally {
    for (const [key, orig] of saved.entries()) {
      if (orig === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = orig;
      }
    }
  }
}

interface MockBlobStore {
  objects: Map<string, { buffer: Buffer; contentType: string; pathname: string; url: string }>;
  putCalls: Array<{ pathname: string; access: string }>;
  getCalls: Array<{ target: string; access: string }>;
  delCalls: string[];
  failDel: boolean;
  failGet: boolean;
}

function createMockBlobStore(): MockBlobStore {
  const store: MockBlobStore = {
    objects: new Map(),
    putCalls: [],
    getCalls: [],
    delCalls: [],
    failDel: false,
    failGet: false,
  };

  setVercelBlobClientForTesting({
    put: (async (pathname: string, body: unknown, options: { access: string; contentType?: string; token?: string }) => {
      assert.equal(options.access, 'private', 'Blob put MUST always use access: private');
      assert.ok(options.token, 'Blob put MUST provide server-side token');
      const buffer = Buffer.isBuffer(body)
        ? body
        : Buffer.from(body as Uint8Array);
      const url = `https://mock-private.blob.vercel-storage.internal/${pathname}`;
      store.putCalls.push({ pathname, access: options.access });
      store.objects.set(url, {
        buffer,
        contentType: options.contentType || 'image/png',
        pathname,
        url,
      });
      return {
        url,
        downloadUrl: url,
        pathname,
        contentType: options.contentType || 'image/png',
        contentDisposition: 'inline',
        etag: 'mock-etag',
      };
    }) as never,
    get: (async (urlOrPathname: string, options: { access: string; token?: string }) => {
      assert.equal(options.access, 'private', 'Blob get MUST always use access: private');
      assert.ok(options.token, 'Blob get MUST provide server-side token');
      store.getCalls.push({ target: urlOrPathname, access: options.access });
      if (store.failGet) {
        throw new Error('Simulated upstream Blob outage');
      }
      let found = store.objects.get(urlOrPathname);
      if (!found) {
        for (const entry of store.objects.values()) {
          if (entry.pathname === urlOrPathname) {
            found = entry;
            break;
          }
        }
      }
      if (!found) return null;
      const bytes = new Uint8Array(found.buffer);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      return {
        statusCode: 200,
        stream,
        headers: new Headers({ 'content-type': found.contentType }),
        blob: {
          url: found.url,
          downloadUrl: found.url,
          pathname: found.pathname,
          contentType: found.contentType,
          contentDisposition: 'inline',
          size: found.buffer.length,
          uploadedAt: new Date(),
          cacheControl: 'private',
          etag: 'mock-etag',
        },
      };
    }) as never,
    list: (async () => ({
      blobs: [],
      hasMore: false,
      cursor: undefined,
    })) as never,
    del: (async (urlOrPathname: string | string[], options?: { token?: string }) => {
      assert.equal(typeof urlOrPathname, 'string', 'Blob del MUST only delete a single verified object');
      assert.ok(options?.token, 'Blob del MUST provide server-side token');
      store.delCalls.push(urlOrPathname as string);
      if (store.failDel) {
        throw new Error(`Simulated Blob delete outage with ${SYNTHETIC_BLOB_TOKEN}`);
      }
      store.objects.delete(urlOrPathname as string);
      for (const [k, v] of store.objects.entries()) {
        if (v.pathname === urlOrPathname) {
          store.objects.delete(k);
        }
      }
    }) as never,
  });

  return store;
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP VERCEL BLOB PRIVATE SECURITY HARDENING — UNIT TEST SUITE');
  console.log('==============================================================');

  // =========================================================================
  // GROUP 1: PRIORITAS A — DRIVER ISOLATION (8 MANDATORY SCENARIOS)
  // =========================================================================

  await runTest('1. Driver kosong + token tersedia -> tetap local_disk (tidak auto-activate Blob)', async () => {
    const mock = createMockBlobStore();
    try {
      await withIsolatedEnv(
        {
          CIGAP_MEDIA_DRIVER: undefined,
          BLOB_READ_WRITE_TOKEN: SYNTHETIC_BLOB_TOKEN,
          VERCEL: undefined,
          VERCEL_ENV: undefined,
        },
        () => {
          assert.equal(resolveConfiguredMediaDriver(), 'local_disk');
          const status = getMediaStorageStatus();
          assert.equal(status.driver, 'local_disk');
          assert.equal(status.readyForProduction, false);
          assert.equal(mock.putCalls.length, 0);
        }
      );
    } finally {
      setVercelBlobClientForTesting(null);
    }
  });

  await runTest('2. Driver kosong + token kosong -> local_disk kompatibel lokal', async () => {
    await withIsolatedEnv(
      {
        CIGAP_MEDIA_DRIVER: undefined,
        BLOB_READ_WRITE_TOKEN: undefined,
        VERCEL: undefined,
      },
      async () => {
        assert.equal(resolveConfiguredMediaDriver(), 'local_disk');
        const status = getMediaStorageStatus();
        assert.equal(status.driver, 'local_disk');
        assert.equal(status.vercelBlobConfigured, false);

        const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-local-media-'));
        try {
          const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
          const stored = await storePrivateMediaBuffer({
            buffer: decoded.buffer,
            mimeType: decoded.mimeType,
            ext: decoded.ext,
            sha256: decoded.sha256,
            kind: 'bukti_pelapor',
            prefix: 'local-test',
            uploadsDir: tmpUploads,
          });
          assert.equal(stored.record.storageProvider, 'local_disk');
          assert.ok(fs.existsSync(path.join(tmpUploads, stored.record.blobPathname)));
        } finally {
          fs.rmSync(tmpUploads, { recursive: true, force: true });
        }
      }
    );
  });

  await runTest('3. Driver local_disk + token tersedia -> tetap local_disk & fail-closed di Vercel', async () => {
    const mock = createMockBlobStore();
    const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-vercel-local-'));
    try {
      await withIsolatedEnv(
        {
          CIGAP_MEDIA_DRIVER: 'local_disk',
          BLOB_READ_WRITE_TOKEN: SYNTHETIC_BLOB_TOKEN,
          VERCEL: '1',
          VERCEL_ENV: 'preview',
          CIGAP_ALLOW_EPHEMERAL_UPLOADS: undefined,
        },
        async () => {
          assert.equal(resolveConfiguredMediaDriver(), 'local_disk');
          const status = getMediaStorageStatus();
          assert.equal(status.driver, 'local_disk');
          assert.equal(status.isPersistentOnVercel, false);

          const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
          await assert.rejects(
            () =>
              storePrivateMediaBuffer({
                buffer: decoded.buffer,
                mimeType: decoded.mimeType,
                ext: decoded.ext,
                sha256: decoded.sha256,
                kind: 'bukti_pelapor',
                prefix: 'blocked-tmp',
                uploadsDir: tmpUploads,
              }),
            (err: unknown) => err instanceof MediaStorageUnavailableError && err.statusCode === 503
          );
          assert.equal(mock.putCalls.length, 0, 'Must never touch Vercel Blob when driver=local_disk');
          assert.equal(fs.readdirSync(tmpUploads).length, 0, 'Must never write to ephemeral /tmp');
        }
      );
    } finally {
      setVercelBlobClientForTesting(null);
      fs.rmSync(tmpUploads, { recursive: true, force: true });
    }
  });

  await runTest('4. Driver vercel_blob + token tersedia -> aktif private & mock put berhasil', async () => {
    const mock = createMockBlobStore();
    try {
      await withIsolatedEnv(
        {
          CIGAP_MEDIA_DRIVER: 'vercel_blob',
          BLOB_READ_WRITE_TOKEN: SYNTHETIC_BLOB_TOKEN,
          VERCEL: '1',
          VERCEL_ENV: 'preview',
        },
        async () => {
          assert.equal(resolveConfiguredMediaDriver(), 'vercel_blob');
          const status = getMediaStorageStatus();
          assert.equal(status.driver, 'vercel_blob');
          assert.equal(status.readyForProduction, true);
          assert.equal(status.isPrivateByDefault, true);

          const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
          const stored = await storePrivateMediaBuffer({
            buffer: decoded.buffer,
            mimeType: decoded.mimeType,
            ext: decoded.ext,
            sha256: decoded.sha256,
            kind: 'bukti_pelapor',
            prefix: 'blob-test',
            uploadsDir: '/nonexistent-should-not-write',
          });
          assert.equal(stored.record.storageProvider, 'vercel_blob');
          assert.equal(stored.record.isPrivate, true);
          assert.equal(mock.putCalls.length, 1);
          assert.equal(mock.putCalls[0].access, 'private');
        }
      );
    } finally {
      setVercelBlobClientForTesting(null);
    }
  });

  await runTest('5. Driver vercel_blob + token kosong -> konfigurasi belum lengkap (503) & tidak upload', async () => {
    const mock = createMockBlobStore();
    try {
      await withIsolatedEnv(
        {
          CIGAP_MEDIA_DRIVER: 'vercel_blob',
          BLOB_READ_WRITE_TOKEN: undefined,
          VERCEL: '1',
          VERCEL_ENV: 'preview',
        },
        async () => {
          assert.equal(resolveConfiguredMediaDriver(), 'vercel_blob');
          const status = getMediaStorageStatus();
          assert.equal(status.driver, 'vercel_blob');
          assert.equal(status.readyForProduction, false);
          assert.equal(status.vercelBlobConfigured, false);

          const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
          await assert.rejects(
            () =>
              storePrivateMediaBuffer({
                buffer: decoded.buffer,
                mimeType: decoded.mimeType,
                ext: decoded.ext,
                sha256: decoded.sha256,
                kind: 'bukti_pelapor',
                prefix: 'missing-token',
                uploadsDir: '/nonexistent',
              }),
            (err: unknown) => err instanceof MediaStorageUnavailableError && err.statusCode === 503
          );
          assert.equal(mock.putCalls.length, 0);
        }
      );
    } finally {
      setVercelBlobClientForTesting(null);
    }
  });

  await runTest('6. Preview staging dengan konfigurasi valid -> menggunakan vercel_blob private', async () => {
    const mock = createMockBlobStore();
    try {
      await withIsolatedEnv(
        {
          VERCEL: '1',
          VERCEL_ENV: 'preview',
          VERCEL_GIT_COMMIT_REF: 'staging',
          CIGAP_MEDIA_DRIVER: 'vercel_blob',
          BLOB_READ_WRITE_TOKEN: SYNTHETIC_BLOB_TOKEN,
        },
        async () => {
          const status = getMediaStorageStatus();
          assert.equal(status.driver, 'vercel_blob');
          assert.equal(status.readyForProduction, true);
          assert.equal(status.isPersistentOnVercel, true);
          const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
          const stored = await storePrivateMediaBuffer({
            buffer: decoded.buffer,
            mimeType: decoded.mimeType,
            ext: decoded.ext,
            sha256: decoded.sha256,
            kind: 'bukti_pelapor',
            prefix: 'staging',
            uploadsDir: '/nonexistent',
          });
          assert.equal(stored.record.storageProvider, 'vercel_blob');
          assert.equal(mock.putCalls.length, 1);
        }
      );
    } finally {
      setVercelBlobClientForTesting(null);
    }
  });

  await runTest('7. Preview branch lain tanpa CIGAP_MEDIA_DRIVER -> TIDAK boleh pakai cigap-media-staging (fail-closed 503)', async () => {
    const mock = createMockBlobStore();
    const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-other-preview-'));
    try {
      await withIsolatedEnv(
        {
          VERCEL: '1',
          VERCEL_ENV: 'preview',
          VERCEL_GIT_COMMIT_REF: 'feature/experimental-ui',
          CIGAP_MEDIA_DRIVER: undefined,
          BLOB_READ_WRITE_TOKEN: SYNTHETIC_BLOB_TOKEN, // Inherited from Preview scope
          CIGAP_ALLOW_EPHEMERAL_UPLOADS: undefined,
        },
        async () => {
          assert.equal(resolveConfiguredMediaDriver(), 'local_disk');
          const status = getMediaStorageStatus();
          assert.equal(status.driver, 'local_disk');
          assert.equal(status.isPersistentOnVercel, false);

          const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
          await assert.rejects(
            () =>
              storePrivateMediaBuffer({
                buffer: decoded.buffer,
                mimeType: decoded.mimeType,
                ext: decoded.ext,
                sha256: decoded.sha256,
                kind: 'bukti_pelapor',
                prefix: 'other-branch',
                uploadsDir: tmpUploads,
              }),
            (err: unknown) => err instanceof MediaStorageUnavailableError && err.statusCode === 503
          );
          assert.equal(mock.putCalls.length, 0, 'Other preview branches must NEVER write to staging Blob');
          assert.equal(fs.readdirSync(tmpUploads).length, 0, 'Must fail-closed without writing /tmp');
        }
      );
    } finally {
      setVercelBlobClientForTesting(null);
      fs.rmSync(tmpUploads, { recursive: true, force: true });
    }
  });

  await runTest('8. Production tanpa Blob staging -> local_disk fail-closed tanpa akses Blob staging', async () => {
    const mock = createMockBlobStore();
    try {
      await withIsolatedEnv(
        {
          VERCEL: '1',
          VERCEL_ENV: 'production',
          VERCEL_GIT_COMMIT_REF: 'main',
          CIGAP_MEDIA_DRIVER: undefined,
          BLOB_READ_WRITE_TOKEN: undefined,
          CIGAP_ALLOW_EPHEMERAL_UPLOADS: undefined,
        },
        async () => {
          assert.equal(resolveConfiguredMediaDriver(), 'local_disk');
          const status = getMediaStorageStatus();
          assert.equal(status.driver, 'local_disk');
          assert.equal(status.vercelBlobConfigured, false);
          assert.equal(status.readyForProduction, false);
          const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
          await assert.rejects(
            () =>
              storePrivateMediaBuffer({
                buffer: decoded.buffer,
                mimeType: decoded.mimeType,
                ext: decoded.ext,
                sha256: decoded.sha256,
                kind: 'bukti_pelapor',
                prefix: 'prod-no-blob',
                uploadsDir: '/tmp/never-write',
              }),
            (err: unknown) => err instanceof MediaStorageUnavailableError && err.statusCode === 503
          );
          assert.equal(mock.putCalls.length, 0);
        }
      );
    } finally {
      setVercelBlobClientForTesting(null);
    }
  });

  // =========================================================================
  // GROUP 2, 3, 4: HTTP REGRESSION TESTS (UPLOAD HARDENING, SIZE, BLOB CLEANUP, STATUS)
  // =========================================================================

  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-blob-http-test-'));
  const mockBlob = createMockBlobStore();
  const superAdminUsername = 'superadmin.blob';
  const superAdminPassword = 'SuperBlobPassword!2026';

  await withIsolatedEnv(
    {
      CIGAP_DATA_DIR: tmpDataDir,
      CIGAP_STORAGE_DRIVER: 'json',
      CIGAP_MEDIA_DRIVER: 'vercel_blob',
      BLOB_READ_WRITE_TOKEN: SYNTHETIC_BLOB_TOKEN,
      CIGAP_UPLOAD_RATE_LIMIT_MAX: '5',
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      VERCEL_GIT_COMMIT_REF: 'staging',
      NODE_ENV: 'production',
      DATABASE_URL: undefined,
      DATABASE_URL_UNPOOLED: undefined,
    },
    async () => {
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

        // Bootstrap & login synthetic SUPER_ADMIN once for admin upload & delete tests
        const bootRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            username: superAdminUsername,
            fullName: 'Super Admin Blob',
            password: superAdminPassword,
            department: 'Posko Kecamatan Ciputat',
          }),
        });
        assert.equal(bootRes.status, 201);

        const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({ username: superAdminUsername, password: superAdminPassword }),
        });
        assert.equal(loginRes.status, 200);
        const loginJson = (await loginRes.json()) as { csrfToken: string };
        const adminCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
        assert.ok(adminCookie.startsWith('cigap_admin_session='));
        assert.ok(loginJson.csrfToken);

        // 9. Origin asing, Origin null, Referer asing, Sec-Fetch-Site cross-site -> 403
        await runTest('9. POST /api/uploads menolak Origin asing & request tanpa Origin yang diperbolehkan (403)', async () => {
          const prevPutCount = mockBlob.putCalls.length;

          const foreignOrigin = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: 'https://evil-attacker.example.com',
            },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(foreignOrigin.status, 403);

          const nullOrigin = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: 'null',
            },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(nullOrigin.status, 403);

          const foreignReferer = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Referer: 'https://phishing.example.org/form',
            },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(foreignReferer.status, 403);

          const crossSiteFetch = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Sec-Fetch-Site': 'cross-site',
            },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(crossSiteFetch.status, 403);

          assert.equal(mockBlob.putCalls.length, prevPutCount, 'Rejected origins must not write to Blob');
        });

        // 10. Malformed requests -> 400 (no half-written metadata)
        await runTest('10. POST /api/uploads menolak payload malformed & magic bytes palsu (400) tanpa sisa metadata', async () => {
          const prevPutCount = mockBlob.putCalls.length;

          const missingData = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.20.0.1' },
            body: JSON.stringify({ caption: 'no image' }),
          });
          assert.equal(missingData.status, 400);

          const fakeMagic = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.20.0.2' },
            body: JSON.stringify({
              dataUrl: `data:image/png;base64,${Buffer.from('NOT_A_REAL_PNG_FILE_CONTENT_123456').toString('base64')}`,
            }),
          });
          assert.equal(fakeMagic.status, 400);

          const badCaption = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.20.0.3' },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL, caption: { nested: true } }),
          });
          assert.equal(badCaption.status, 400);

          const badJson = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.20.0.4' },
            body: '{"dataUrl":',
          });
          assert.equal(badJson.status, 400);

          assert.equal(mockBlob.putCalls.length, prevPutCount);
        });

        // 11. Photo size limits: below min (400), valid min (201), exact max 3 MB (201), over max 3 MB + 1B (413)
        await runTest('11. Batas ukuran foto: < min (400), min 1x1 PNG (201), tepat maks 3 MB (201), > 3 MB (413)', async () => {
          // Below minimum (< 16 bytes) -> 400
          assert.throws(
            () => decodeAndValidateDataUrl(`data:image/png;base64,${Buffer.from('tiny').toString('base64')}`),
            (err: unknown) => err instanceof MediaValidationError && err.statusCode === 400
          );

          // Exact max (3 MB) passes validation cleanly
          const exactMaxDataUrl = buildSizedPngDataUrl(MAX_IMAGE_BYTES);
          const exactDecoded = decodeAndValidateDataUrl(exactMaxDataUrl);
          assert.equal(exactDecoded.buffer.length, MAX_IMAGE_BYTES);

          // Over max (3 MB + 1 byte) throws 413
          const overMaxDataUrl = buildSizedPngDataUrl(MAX_IMAGE_BYTES + 1);
          assert.throws(
            () => decodeAndValidateDataUrl(overMaxDataUrl),
            (err: unknown) => err instanceof MediaValidationError && err.statusCode === 413
          );

          // HTTP POST /api/uploads with > 3 MB returns 413
          const overRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.30.0.1' },
            body: JSON.stringify({ dataUrl: overMaxDataUrl }),
          });
          assert.equal(overRes.status, 413, `Expected 413 for >3MB photo, got ${overRes.status}`);

          // HTTP POST /api/reports with inline > 3 MB returns 413 via persistInlineDataUrlUnified
          const inlineOverRes = await fetch(`${baseUrl}/api/reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              title: 'Pengujian batas ukuran foto pada pelaporan inline Ciputat',
              description: 'Pengujian otomatis batas ukuran foto untuk memastikan pesan 413 dikirim dengan benar.',
              category: 'jalan_rusak',
              kelurahan: 'Ciputat',
              locationName: 'Jl. Aria Putra Ciputat',
              coordinates: { lat: -6.3145, lng: 106.7472 },
              identityMode: 'fully_anonymous',
              isAnonymous: true,
              photoUrl: overMaxDataUrl,
            }),
          });
          assert.equal(inlineOverRes.status, 413, `Expected 413 for inline >3MB photo, got ${inlineOverRes.status}`);

          // Exact 3 MB via HTTP POST /api/uploads returns 201
          const maxOkRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.30.0.2' },
            body: JSON.stringify({ dataUrl: exactMaxDataUrl }),
          });
          assert.equal(maxOkRes.status, 201, `Expected 201 for exact 3MB photo, got ${maxOkRes.status}`);
        });

        // 12. Valid guest upload + proxy security headers + rate-limit exceeded (429)
        await runTest('12. Guest upload valid (201), proxy privat 403/200 + headers aman, dan rate-limit exceeded (429)', async () => {
          const rateIp = '10.40.0.99';
          let lastUpload: { id: string; url: string; storageProvider: string; isPrivate: boolean } | null = null;
          for (let i = 0; i < 5; i += 1) {
            const r = await fetch(`${baseUrl}/api/uploads`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Origin: baseUrl,
                'X-Forwarded-For': rateIp,
              },
              body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL, caption: `Foto ke-${i + 1}` }),
            });
            assert.equal(r.status, 201, `Upload #${i + 1} should succeed with 201, got ${r.status}`);
            lastUpload = (await r.json()) as { id: string; url: string; storageProvider: string; isPrivate: boolean };
            assert.ok(lastUpload.url.startsWith('/api/media/med-'));
            assert.ok(!lastUpload.url.includes('blob.vercel-storage'), 'Must never expose raw Blob URL');
            assert.ok(!JSON.stringify(lastUpload).includes(SYNTHETIC_BLOB_TOKEN), 'Must never expose Blob token');
          }

          // 6th request within window must trigger HTTP 429 with Retry-After
          const limitedRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              'X-Forwarded-For': rateIp,
            },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(limitedRes.status, 429, `Expected 429 when rate limit exceeded, got ${limitedRes.status}`);
          assert.ok(Number(limitedRes.headers.get('retry-after')) >= 1, 'Retry-After header must be set');

          // Proxy security checks on uploaded media
          assert.ok(lastUpload);
          const bareRes = await fetch(`${baseUrl}/api/media/${lastUpload.id}`);
          assert.equal(bareRes.status, 403, 'Unlinked media without token must return 403');

          const previewRes = await fetch(`${baseUrl}${lastUpload.url}`);
          assert.equal(previewRes.status, 200, 'Signed preview URL must return 200');
          assert.ok((previewRes.headers.get('cache-control') || '').includes('private'));
          assert.equal(previewRes.headers.get('x-content-type-options'), 'nosniff');
        });

        // 13. Admin upload preserves auth & CSRF protection
        await runTest('13. POST /api/admin/uploads tetap dilindungi autentikasi staf & CSRF', async () => {
          const unauthRes = await fetch(`${baseUrl}/api/admin/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(unauthRes.status, 401);

          const noCsrfRes = await fetch(`${baseUrl}/api/admin/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, Cookie: adminCookie },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(noCsrfRes.status, 403);

          const validAdminRes = await fetch(`${baseUrl}/api/admin/uploads`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: adminCookie,
              'X-CSRF-Token': loginJson.csrfToken,
            },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL, caption: 'Hasil petugas' }),
          });
          assert.equal(validAdminRes.status, 201);
        });

        // 14. DELETE /api/reports/:id cleans up owned Blob via del() AFTER DB commit
        await runTest('14. DELETE /api/reports/:id menghapus objek Blob milik laporan setelah transaksi DB selesai', async () => {
          const upRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.50.0.1' },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(upRes.status, 201);
          const upJson = (await upRes.json()) as { id: string; url: string };

          const createRes = await fetch(`${baseUrl}/api/reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              title: 'Laporan uji penghapusan objek Blob privat Ciputat',
              description: 'Laporan sintetis untuk memverifikasi cleanup objek Vercel Blob pasca penghapusan laporan.',
              category: 'sampah_liar',
              kelurahan: 'Ciputat',
              locationName: 'Jl. Dewi Sartika Ciputat',
              coordinates: { lat: -6.3145, lng: 106.7472 },
              identityMode: 'fully_anonymous',
              isAnonymous: true,
              photoUrl: upJson.url,
              photos: [{ id: 'ph-del-1', url: upJson.url, uploadedAt: 'now' }],
            }),
          });
          assert.equal(createRes.status, 201);
          const created = (await createRes.json()) as { report: { id: string } };

          const delCallsBefore = mockBlob.delCalls.length;
          const delRes = await fetch(`${baseUrl}/api/reports/${created.report.id}`, {
            method: 'DELETE',
            headers: {
              Origin: baseUrl,
              Cookie: adminCookie,
              'X-CSRF-Token': loginJson.csrfToken,
            },
          });
          assert.equal(delRes.status, 200);
          const delJson = (await delRes.json()) as {
            ok: boolean;
            mediaCleanup: { attempted: number; deleted: number; queuedForRetry: number };
          };
          assert.equal(delJson.ok, true);
          assert.equal(delJson.mediaCleanup.attempted, 1);
          assert.equal(delJson.mediaCleanup.deleted, 1);
          assert.equal(delJson.mediaCleanup.queuedForRetry, 0);
          assert.equal(mockBlob.delCalls.length, delCallsBefore + 1);

          // Media is no longer found in DB (404)
          const afterMediaRes = await fetch(`${baseUrl}/api/media/${upJson.id}`);
          assert.equal(afterMediaRes.status, 404);
        });

        // 15. DELETE /api/reports/:id MUST NOT delete media still referenced by another report
        await runTest('15. DELETE /api/reports/:id TIDAK menghapus media yang masih dipakai laporan lain', async () => {
          const upRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.50.0.2' },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(upRes.status, 201);
          const sharedMedia = (await upRes.json()) as { id: string; url: string };
          const cleanMediaUrl = `/api/media/${sharedMedia.id}`;

          const mkReport = async (suffix: string, withMedia: boolean) => {
            const r = await fetch(`${baseUrl}/api/reports`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Origin: baseUrl },
              body: JSON.stringify({
                title: `Laporan referensi media bersama ${suffix} di Ciputat`,
                description: `Laporan sintetis ${suffix} untuk memastikan media yang direferensikan laporan lain tidak pernah terhapus.`,
                category: 'drainase_tersumbat',
                kelurahan: 'Serua Indah',
                locationName: 'Jl. Aria Putra Serua Indah',
                coordinates: { lat: -6.3065, lng: 106.7315 },
                identityMode: 'fully_anonymous',
                isAnonymous: true,
                ...(withMedia
                  ? {
                      photoUrl: sharedMedia.url,
                      photos: [{ id: `ph-shared-${suffix}`, url: sharedMedia.url, uploadedAt: 'now' }],
                    }
                  : {}),
              }),
            });
            return r;
          };

          const repARes = await mkReport('A', true);
          assert.equal(repARes.status, 201);
          const repA = ((await repARes.json()) as { report: { id: string } }).report.id;

          // Guest POST /api/reports attempting to reuse media already bound to repA MUST be rejected (400)
          const reuseBlocked = await mkReport('Reuse', true);
          assert.equal(reuseBlocked.status, 400);

          // Upload a dedicated valid photo for repB so repB passes initial verification and stays published
          const upResB = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.50.0.22' },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(upResB.status, 201);
          const mediaB = (await upResB.json()) as { id: string; url: string };

          const repBCreateRes = await fetch(`${baseUrl}/api/reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              title: 'Laporan referensi media bersama B di Ciputat',
              description:
                'Laporan sintetis B untuk memastikan media yang direferensikan laporan lain tidak pernah terhapus.',
              category: 'drainase_tersumbat',
              kelurahan: 'Serua Indah',
              locationName: 'Jl. Aria Putra Serua Indah',
              coordinates: { lat: -6.3065, lng: 106.7315 },
              identityMode: 'fully_anonymous',
              isAnonymous: true,
              photoUrl: mediaB.url,
              photos: [{ id: 'ph-own-B', url: mediaB.url, uploadedAt: 'now' }],
            }),
          });
          assert.equal(repBCreateRes.status, 201);
          const repB = ((await repBCreateRes.json()) as { report: { id: string } }).report.id;

          // Admin PUT /api/reports/:id also blocks cross-report media reuse (403)
          const linkEditRes = await fetch(`${baseUrl}/api/reports/${repB}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: adminCookie,
              'X-CSRF-Token': loginJson.csrfToken,
            },
            body: JSON.stringify({
              photoUrl: cleanMediaUrl,
              photos: [{ id: 'ph-shared-B', url: cleanMediaUrl, uploadedAt: 'now' }],
            }),
          });
          assert.equal(linkEditRes.status, 403);

          // Simulate legacy migrated cross-referenced media in isolated temp JSON DB
          const tmpDbPath = path.join(tmpDataDir, 'cigap-db.json');
          const tmpDb = JSON.parse(fs.readFileSync(tmpDbPath, 'utf-8')) as {
            reports: Array<{ id: string; photoUrl?: string; photos?: Array<{ id: string; url: string; uploadedAt?: string }> }>;
          };
          const repBEntry = tmpDb.reports.find((r) => r.id === repB);
          assert.ok(repBEntry);
          repBEntry.photoUrl = cleanMediaUrl;
          repBEntry.photos = [
            ...(repBEntry.photos || []),
            { id: 'ph-shared-B', url: cleanMediaUrl, uploadedAt: 'now' },
          ];
          fs.writeFileSync(tmpDbPath, JSON.stringify(tmpDb, null, 2), 'utf-8');

          const delCallsBefore = mockBlob.delCalls.length;
          const delARes = await fetch(`${baseUrl}/api/reports/${repA}`, {
            method: 'DELETE',
            headers: {
              Origin: baseUrl,
              Cookie: adminCookie,
              'X-CSRF-Token': loginJson.csrfToken,
            },
          });
          assert.equal(delARes.status, 200);
          const delAJson = (await delARes.json()) as { mediaCleanup: { attempted: number; deleted: number } };
          assert.equal(delAJson.mediaCleanup.attempted, 0, 'Shared media must not be attempted for deletion');
          assert.equal(mockBlob.delCalls.length, delCallsBefore, 'Mock Blob del() must not be called for shared media');

          // Report B and its shared media remain accessible
          const repBRes = await fetch(`${baseUrl}/api/reports/${repB}`);
          assert.equal(repBRes.status, 200);
          const mediaCheck = await fetch(`${baseUrl}${cleanMediaUrl}`);
          assert.equal(mediaCheck.status, 200);
        });

        // 16. External Blob del() failure does NOT break report deletion & queues safe retry
        await runTest('16. Kegagalan eksternal Blob del() tidak merusak penghapusan laporan & masuk antrean retry', async () => {
          const upRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.50.0.3' },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(upRes.status, 201);
          const media = (await upRes.json()) as { id: string; url: string };

          const createRes = await fetch(`${baseUrl}/api/reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              title: 'Laporan uji retry cleanup saat Blob eksternal gagal sementara',
              description: 'Laporan sintetis untuk memastikan kegagalan del() eksternal tidak merusak transaksi hapus laporan.',
              category: 'lampu_pju',
              kelurahan: 'Ciputat',
              locationName: 'Jl. Ki Hajar Dewantara Ciputat',
              coordinates: { lat: -6.3145, lng: 106.7472 },
              identityMode: 'fully_anonymous',
              isAnonymous: true,
              photoUrl: media.url,
              photos: [{ id: 'ph-retry-1', url: media.url, uploadedAt: 'now' }],
            }),
          });
          assert.equal(createRes.status, 201);
          const reportId = ((await createRes.json()) as { report: { id: string } }).report.id;

          // Simulate Blob delete outage
          mockBlob.failDel = true;
          try {
            const delRes = await fetch(`${baseUrl}/api/reports/${reportId}`, {
              method: 'DELETE',
              headers: {
                Origin: baseUrl,
                Cookie: adminCookie,
                'X-CSRF-Token': loginJson.csrfToken,
              },
            });
            assert.equal(delRes.status, 200, 'Report delete must remain 200 even if external Blob del() fails');
            const delJson = (await delRes.json()) as {
              mediaCleanup: { attempted: number; deleted: number; queuedForRetry: number };
            };
            assert.equal(delJson.mediaCleanup.attempted, 1);
            assert.equal(delJson.mediaCleanup.deleted, 0);
            assert.equal(delJson.mediaCleanup.queuedForRetry, 1);

            // Confirm report is deleted from DB and retry queue entry sanitized (no raw token leaked)
            const dbRaw = JSON.parse(fs.readFileSync(path.join(tmpDataDir, 'cigap-db.json'), 'utf-8')) as {
              reports: Array<{ id: string }>;
              pendingMediaCleanups?: PendingMediaCleanupRecord[];
            };
            assert.ok(!dbRaw.reports.some((r) => r.id === reportId));
            const queued = (dbRaw.pendingMediaCleanups || []).find((q) => q.id === media.id);
            assert.ok(queued, 'Failed Blob cleanup must be queued in pendingMediaCleanups');
            assert.ok(!queued.lastError.includes(SYNTHETIC_BLOB_TOKEN), 'Error log must redact Blob token');

            // Now recover Blob service and run scheduled retry processor
            mockBlob.failDel = false;
            const retryResult = await processPendingMediaCleanups(
              [{ ...queued, nextRetryAt: new Date(Date.now() - 1000).toISOString() }],
              path.join(tmpDataDir, 'uploads'),
              { retryDelayMs: 0 }
            );
            assert.deepEqual(retryResult.succeededIds, [media.id]);
            assert.equal(retryResult.remaining.length, 0);
          } finally {
            mockBlob.failDel = false;
          }
        });

        // 17. GET /api/media/:mediaId returns 400 (bad ID), 404 (not found), and 503 (Blob upstream outage)
        await runTest('17. Konsistensi status GET /api/media/:mediaId: 400 invalid ID, 404 tidak ada, 503 Blob down', async () => {
          const badId = await fetch(`${baseUrl}/api/media/invalid!!id`);
          assert.equal(badId.status, 400);

          const missingId = await fetch(`${baseUrl}/api/media/med-999999999999-abcdef`);
          assert.equal(missingId.status, 404);

          const upRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl, 'X-Forwarded-For': '10.50.0.4' },
            body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL }),
          });
          assert.equal(upRes.status, 201);
          const media = (await upRes.json()) as { id: string; url: string };

          mockBlob.failGet = true;
          try {
            const outageRes = await fetch(`${baseUrl}${media.url}`);
            assert.equal(outageRes.status, 503, `Expected 503 on Blob outage, got ${outageRes.status}`);
          } finally {
            mockBlob.failGet = false;
          }

          // Static assets are NEVER deleted by deletePrivateMediaObject
          const staticSkip = await deletePrivateMediaObject(
            {
              id: 'med-static-1',
              storageProvider: 'static_asset',
              blobPathname: '/assets/images/pothole.jpg',
            },
            path.join(tmpDataDir, 'uploads')
          );
          assert.equal(staticSkip.deleted, false);
          assert.equal(staticSkip.skipped, true);
        });
      } finally {
        if (server) {
          await new Promise<void>((resolve) => server!.close(() => resolve()));
        }
        setVercelBlobClientForTesting(null);
        fs.rmSync(tmpDataDir, { recursive: true, force: true });
      }
    }
  );

  // =========================================================================
  // GROUP 5: PRODUCTION SDK ADAPTER CONTRACT & FAIL-CLOSED VERIFICATION
  // =========================================================================

  await runTest('18. Adapter default memakai SDK @vercel/blob tanpa in-memory Map & fail-closed saat token kosong', async () => {
    const mediaStorageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'server', 'mediaStorage.ts'),
      'utf8'
    );
    assert.ok(mediaStorageSrc.includes("from '@vercel/blob'"), 'server/mediaStorage.ts must import @vercel/blob');
    assert.equal(mediaStorageSrc.includes('mockBlobStore'), false, 'Production mediaStorage must not contain mockBlobStore');
    assert.equal(mediaStorageSrc.includes('new Map<'), false, 'Production mediaStorage must not contain an in-memory Blob Map');

    // Ensure production adapter is active
    setVercelBlobClientForTesting(null);

    await withIsolatedEnv(
      {
        CIGAP_MEDIA_DRIVER: 'vercel_blob',
        BLOB_READ_WRITE_TOKEN: undefined,
        VERCEL: '1',
        VERCEL_ENV: 'production',
      },
      async () => {
        const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
        await assert.rejects(
          () =>
            storePrivateMediaBuffer({
              buffer: decoded.buffer,
              mimeType: decoded.mimeType,
              ext: decoded.ext,
              sha256: decoded.sha256,
              kind: 'bukti_pelapor',
              prefix: 'prod-sdk-no-token',
              uploadsDir: '/tmp/must-never-write',
            }),
          (err: unknown) => err instanceof MediaStorageUnavailableError && err.statusCode === 503
        );

        await assert.rejects(
          () =>
            readPrivateMediaObject(
              {
                id: 'med-prod-check-1',
                storageProvider: 'vercel_blob',
                blobPathname: 'cigap/evidence/2026/med-prod-check-1.png',
                originalUrl: 'https://store.private.blob.vercel-storage.com/cigap/evidence/2026/med-prod-check-1.png',
                isPrivate: true,
                mimeType: 'image/png',
                sizeBytes: 67,
                sha256Hash: 'abc',
                kind: 'bukti_pelapor',
                createdAt: new Date().toISOString(),
              },
              '/tmp/must-never-read'
            ),
          (err: unknown) => err instanceof MediaStorageUnavailableError && err.statusCode === 503
        );

        const delNoToken = await deletePrivateMediaObject(
          {
            id: 'med-prod-check-1',
            storageProvider: 'vercel_blob',
            blobPathname: 'cigap/evidence/2026/med-prod-check-1.png',
            originalUrl: 'https://store.private.blob.vercel-storage.com/cigap/evidence/2026/med-prod-check-1.png',
          },
          '/tmp/must-never-delete'
        );
        assert.equal(delNoToken.deleted, false);
        assert.equal(delNoToken.retryable, true);

        const probeNoToken = await probeMediaStorageConnectivity();
        assert.equal(probeNoToken.ok, false);
      }
    );
  });

  await runTest('19. Penanganan instance error resmi @vercel/blob (BlobNotFoundError, BlobStoreSuspendedError, BlobStoreNotFoundError) & list/get/put contract', async () => {
    try {
      await withIsolatedEnv(
        {
          CIGAP_MEDIA_DRIVER: 'vercel_blob',
          BLOB_READ_WRITE_TOKEN: SYNTHETIC_BLOB_TOKEN,
          VERCEL: '1',
          VERCEL_ENV: 'preview',
        },
        async () => {
          // 19a. Real BlobNotFoundError on get -> returns null (maps to 404), on del -> idempotent deleted: true
          setVercelBlobClientForTesting({
            get: async () => {
              throw new BlobNotFoundError();
            },
            del: async () => {
              throw new BlobNotFoundError();
            },
          });

          const missingObj = await readPrivateMediaObject(
            {
              id: 'med-missing-sdk-1',
              storageProvider: 'vercel_blob',
              blobPathname: 'cigap/evidence/2026/missing.png',
              isPrivate: true,
              mimeType: 'image/png',
              sizeBytes: 67,
              sha256Hash: 'abc',
              kind: 'bukti_pelapor',
              createdAt: new Date().toISOString(),
            },
            '/tmp/unused'
          );
          assert.equal(missingObj, null, 'Real SDK BlobNotFoundError must map to null (404)');

          const idempotentDel = await deletePrivateMediaObject(
            {
              id: 'med-missing-sdk-1',
              storageProvider: 'vercel_blob',
              blobPathname: 'cigap/evidence/2026/missing.png',
            },
            '/tmp/unused'
          );
          assert.equal(idempotentDel.deleted, true, 'Real SDK BlobNotFoundError on del must succeed idempotently');

          // 19b. Real BlobStoreSuspendedError on put -> 503 suspended; on list -> suspended detail
          setVercelBlobClientForTesting({
            put: async () => {
              throw new BlobStoreSuspendedError();
            },
            list: async () => {
              throw new BlobStoreSuspendedError();
            },
          });
          const decoded = decodeAndValidateDataUrl(VALID_1X1_PNG_DATA_URL);
          await assert.rejects(
            () =>
              storePrivateMediaBuffer({
                buffer: decoded.buffer,
                mimeType: decoded.mimeType,
                ext: decoded.ext,
                sha256: decoded.sha256,
                kind: 'bukti_pelapor',
                prefix: 'suspended',
                uploadsDir: '/tmp/unused',
              }),
            (err: unknown) =>
              err instanceof MediaStorageUnavailableError &&
              err.statusCode === 503 &&
              err.message.includes('ditangguhkan')
          );

          const suspendedProbe = await probeMediaStorageConnectivity();
          assert.equal(suspendedProbe.ok, false);
          assert.ok(suspendedProbe.detail.includes('suspended'));

          // 19c. Real BlobStoreNotFoundError on list -> store not found detail
          setVercelBlobClientForTesting({
            list: async () => {
              throw new BlobStoreNotFoundError();
            },
          });
          const notFoundProbe = await probeMediaStorageConnectivity();
          assert.equal(notFoundProbe.ok, false);
          assert.ok(notFoundProbe.detail.includes('tidak ditemukan'));

          // 19d. Valid list probe succeeds without exposing token
          let capturedListToken = '';
          setVercelBlobClientForTesting({
            list: async (opts) => {
              capturedListToken = opts?.token || '';
              return { blobs: [], hasMore: false, cursor: undefined };
            },
          });
          const okProbe = await probeMediaStorageConnectivity();
          assert.equal(okProbe.ok, true);
          assert.equal(capturedListToken, SYNTHETIC_BLOB_TOKEN);
          assert.equal(okProbe.detail.includes(SYNTHETIC_BLOB_TOKEN), false);
        }
      );
    } finally {
      setVercelBlobClientForTesting(null);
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
