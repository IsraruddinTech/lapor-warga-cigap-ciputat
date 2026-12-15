#!/usr/bin/env tsx
/**
 * CiGap — Modul A Anti-Fraud Test Suite: Validasi Teknis Foto Bukti
 *
 * 100% isolated unit & HTTP tests:
 * - Zero connections to Neon Production, Neon Staging, real Vercel Blob, or external APIs.
 * - Uses temporary CIGAP_DATA_DIR, synthetic PNG/JPEG/WebP buffers, and restores process.env.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  decodeAndValidateDataUrl,
  MediaValidationError,
} from '../server/mediaStorage.ts';
import {
  PHOTO_MAX_BYTES,
  validatePhotoBuffer,
} from '../server/photoValidator.ts';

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

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function buildValidPng(width: number, height: number, trailingPaddingBytes = 0): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01]);
  const iend = Buffer.alloc(0);
  const pieces = [
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', iend),
  ];
  if (trailingPaddingBytes > 0) {
    pieces.push(Buffer.alloc(trailingPaddingBytes, 0xab));
  }
  return Buffer.concat(pieces);
}

function buildValidJpeg(
  width: number,
  height: number,
  options: { withExif?: boolean; trailingPaddingBytes?: number } = {}
): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  const segments: Buffer[] = [soi];

  if (options.withExif) {
    // APP1 Exif payload with IFD0 + synthetic GPS & device metadata markers
    const exifHeader = Buffer.from('Exif\0\0', 'ascii');
    const tiff = Buffer.alloc(36, 0);
    // Little endian II*\0, IFD0 offset = 8
    tiff[0] = 0x49;
    tiff[1] = 0x49;
    tiff.writeUInt16LE(42, 2);
    tiff.writeUInt32LE(8, 4);
    tiff.writeUInt16LE(1, 8); // 1 IFD entry
    Buffer.from('GPS_LAT_EXIF|Apple|iPhone15', 'ascii').copy(tiff, 22);
    const app1Payload = Buffer.concat([exifHeader, tiff]);
    const app1Hdr = Buffer.alloc(4);
    app1Hdr[0] = 0xff;
    app1Hdr[1] = 0xe1;
    app1Hdr.writeUInt16BE(app1Payload.length + 2, 2);
    segments.push(app1Hdr, app1Payload);
  }

  // SOF0 (FF C0)
  const sofPayload = Buffer.alloc(15);
  sofPayload[0] = 8; // precision
  sofPayload.writeUInt16BE(height, 1);
  sofPayload.writeUInt16BE(width, 3);
  sofPayload[5] = 3; // RGB components
  sofPayload[6] = 1;
  sofPayload[7] = 0x11;
  sofPayload[8] = 0;
  sofPayload[9] = 2;
  sofPayload[10] = 0x11;
  sofPayload[11] = 0;
  sofPayload[12] = 3;
  sofPayload[13] = 0x11;
  sofPayload[14] = 0;
  const sofHdr = Buffer.alloc(4);
  sofHdr[0] = 0xff;
  sofHdr[1] = 0xc0;
  sofHdr.writeUInt16BE(sofPayload.length + 2, 2);
  segments.push(sofHdr, sofPayload);

  // SOS (FF DA) + dummy entropy bytes + EOI (FF D9)
  const sosHdr = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]);
  const entropyAndEoi = Buffer.from([0x11, 0x22, 0x33, 0x44, 0xff, 0xd9]);
  segments.push(sosHdr, entropyAndEoi);

  if (options.trailingPaddingBytes && options.trailingPaddingBytes > 0) {
    segments.push(Buffer.alloc(options.trailingPaddingBytes, 0x55));
  }

  return Buffer.concat(segments);
}

function buildValidWebp(width: number, height: number): Buffer {
  const vp8Payload = Buffer.alloc(16, 0);
  // Keyframe marker 9d 01 2a at offset 3
  vp8Payload[3] = 0x9d;
  vp8Payload[4] = 0x01;
  vp8Payload[5] = 0x2a;
  vp8Payload.writeUInt16LE(width & 0x3fff, 6);
  vp8Payload.writeUInt16LE(height & 0x3fff, 8);

  const chunkHdr = Buffer.alloc(8);
  chunkHdr.write('VP8 ', 0, 'ascii');
  chunkHdr.writeUInt32LE(vp8Payload.length, 4);

  const riffHeader = Buffer.alloc(12);
  riffHeader.write('RIFF', 0, 'ascii');
  riffHeader.writeUInt32LE(4 + 8 + vp8Payload.length, 4);
  riffHeader.write('WEBP', 8, 'ascii');

  return Buffer.concat([riffHeader, chunkHdr, vp8Payload]);
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP MODUL A — PHOTO VALIDATION & ANTI-ORPHAN TEST SUITE');
  console.log('==============================================================');

  const legacyDbPath = path.resolve(process.cwd(), 'data', 'cigap-db.json');
  const legacyDbExisted = fs.existsSync(legacyDbPath);
  const legacyDbHashBefore = legacyDbExisted ? sha256File(legacyDbPath) : null;

  // =========================================================================
  // 1. UNIT TESTS: validatePhotoBuffer & decodeAndValidateDataUrl
  // =========================================================================
  await runTest('1. Foto valid tanpa EXIF (PNG, JPEG, WebP >= 64x64) -> status valid', () => {
    const pngRes = validatePhotoBuffer({
      buffer: buildValidPng(128, 128),
      declaredMimeType: 'image/png',
      originalFilename: 'jalan-berlubang.png',
    });
    assert.equal(pngRes.status, 'valid');
    assert.equal(pngRes.validTechnical, true);
    assert.equal(pngRes.detectedMime, 'image/png');
    assert.equal(pngRes.exifStatus, 'absent');
    assert.equal(pngRes.width, 128);
    assert.equal(pngRes.height, 128);
    assert.ok(!/otentik|terbukti asli/i.test(pngRes.userMessage));

    const jpgRes = validatePhotoBuffer({
      buffer: buildValidJpeg(240, 180, { withExif: false }),
      declaredMimeType: 'image/jpeg',
      originalFilename: 'lampu-mati.jpg',
    });
    assert.equal(jpgRes.status, 'valid');
    assert.equal(jpgRes.validTechnical, true);
    assert.equal(jpgRes.detectedMime, 'image/jpeg');
    assert.equal(jpgRes.exifStatus, 'absent');

    const webpRes = validatePhotoBuffer({
      buffer: buildValidWebp(320, 240),
      declaredMimeType: 'image/webp',
      originalFilename: 'drainase.webp',
    });
    assert.equal(webpRes.status, 'valid');
    assert.equal(webpRes.validTechnical, true);
    assert.equal(webpRes.detectedMime, 'image/webp');
  });

  await runTest('2. JPEG dengan APP1 EXIF GPS/perangkat dibersihkan (exifStripped=true)', () => {
    const rawJpegWithExif = buildValidJpeg(320, 240, { withExif: true });
    assert.ok(rawJpegWithExif.includes(Buffer.from('GPS_LAT_EXIF')));
    const res = validatePhotoBuffer({
      buffer: rawJpegWithExif,
      declaredMimeType: 'image/jpeg',
      originalFilename: 'camera.jpg',
    });
    assert.equal(res.status, 'valid');
    assert.equal(res.validTechnical, true);
    assert.equal(res.exifStripped, true);
    assert.ok(!res.sanitizedBuffer.includes(Buffer.from('Exif\0\0')));
    assert.ok(!res.sanitizedBuffer.includes(Buffer.from('GPS_LAT_EXIF')));
    assert.ok(!res.sanitizedBuffer.includes(Buffer.from('iPhone15')));
  });

  await runTest('3. Foto resolusi sangat rendah (<64px) & trailing EOF -> status needs_review', () => {
    const tinyPng = buildValidPng(1, 1);
    const tinyRes = validatePhotoBuffer({
      buffer: tinyPng,
      declaredMimeType: 'image/png',
      originalFilename: 'tiny.png',
    });
    assert.equal(tinyRes.status, 'needs_review');
    assert.equal(tinyRes.validTechnical, true);
    assert.ok(tinyRes.reasonCodes.includes('LOW_RESOLUTION_IMAGE'));

    const trailingPng = buildValidPng(128, 128, 128);
    const trailingRes = validatePhotoBuffer({
      buffer: trailingPng,
      declaredMimeType: 'image/png',
      originalFilename: 'padded.png',
    });
    assert.equal(trailingRes.status, 'needs_review');
    assert.equal(trailingRes.validTechnical, true);
    assert.ok(trailingRes.reasonCodes.includes('TRAILING_BYTES_AFTER_EOF'));
  });

  await runTest('4. File kosong, rusak, >3MB, dimensi >16000px, & spoofing ekstensi/MIME -> invalid', () => {
    // Empty
    const emptyRes = validatePhotoBuffer({ buffer: Buffer.alloc(0), originalFilename: 'empty.png' });
    assert.equal(emptyRes.status, 'invalid');
    assert.equal(emptyRes.validTechnical, false);

    // Truncated PNG
    const truncatedPng = buildValidPng(128, 128).subarray(0, 20);
    const truncRes = validatePhotoBuffer({ buffer: truncatedPng, originalFilename: 'broken.png' });
    assert.equal(truncRes.status, 'invalid');
    assert.equal(truncRes.validTechnical, false);

    // Non-image spoofed as .png
    const pdfPayload = Buffer.from('%PDF-1.4\n%fake-executable-or-pdf-payload-inside-png-name');
    const spoofRes = validatePhotoBuffer({
      buffer: pdfPayload,
      declaredMimeType: 'image/png',
      originalFilename: 'document.png',
    });
    assert.equal(spoofRes.status, 'invalid');
    assert.ok(spoofRes.reasonCodes.includes('UNSUPPORTED_OR_FAKE_CONTENT'));

    // Real PNG named .jpg (extension spoof)
    const extSpoofRes = validatePhotoBuffer({
      buffer: buildValidPng(128, 128),
      declaredMimeType: 'image/png',
      originalFilename: 'fake-photo.jpg',
    });
    assert.equal(extSpoofRes.status, 'invalid');
    assert.ok(extSpoofRes.reasonCodes.includes('SPOOFED_EXTENSION'));

    // Real PNG with declared MIME image/jpeg (MIME mismatch)
    const mimeSpoofRes = validatePhotoBuffer({
      buffer: buildValidPng(128, 128),
      declaredMimeType: 'image/jpeg',
      originalFilename: 'photo.png',
    });
    assert.equal(mimeSpoofRes.status, 'invalid');
    assert.ok(mimeSpoofRes.reasonCodes.includes('MIME_MISMATCH'));

    // Over 3 MB
    const overMaxBuf = Buffer.concat([buildValidPng(128, 128), Buffer.alloc(PHOTO_MAX_BYTES + 10)]);
    const overRes = validatePhotoBuffer({ buffer: overMaxBuf, originalFilename: 'huge.png' });
    assert.equal(overRes.status, 'invalid');
    assert.ok(overRes.reasonCodes.includes('FILE_TOO_LARGE'));

    // Dimension > 16000
    const hugeDimPng = buildValidPng(20000, 128);
    const dimRes = validatePhotoBuffer({ buffer: hugeDimPng, originalFilename: 'giant.png' });
    assert.equal(dimRes.status, 'invalid');
    assert.ok(dimRes.reasonCodes.includes('DIMENSION_TOO_LARGE'));

    // decodeAndValidateDataUrl throws 400 on spoofed data URL
    assert.throws(
      () =>
        decodeAndValidateDataUrl(
          `data:image/png;base64,${buildValidJpeg(128, 128).toString('base64')}`,
          { originalFilename: 'mismatch.png' }
        ),
      (err: unknown) => err instanceof MediaValidationError && err.statusCode === 400
    );
  });

  // =========================================================================
  // 2. HTTP TESTS: /api/uploads, /api/admin/uploads, /api/reports anti-orphan
  // =========================================================================
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-antifraud-photo-'));
  const superAdminUsername = 'superadmin.photo';
  const superAdminPassword = 'SuperPhotoPassword!2026';

  await withIsolatedEnv(
    {
      CIGAP_DATA_DIR: tmpDataDir,
      CIGAP_STORAGE_DRIVER: 'json',
      CIGAP_MEDIA_DRIVER: 'local_disk',
      CIGAP_UPLOAD_RATE_LIMIT_MAX: '50',
      NODE_ENV: 'test',
      VERCEL: undefined,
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

        const uploadsDir = path.join(tmpDataDir, 'uploads');
        const countUploadFiles = () =>
          fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir).length : 0;

        // Bootstrap & login as SUPER_ADMIN to inspect audit logs
        const bootRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            username: superAdminUsername,
            fullName: 'Super Admin Foto',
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

        await runTest('5. POST /api/uploads JPEG+EXIF -> 201 valid & EXIF terhapus di berkas privat', async () => {
          const jpegWithExif = buildValidJpeg(160, 120, { withExif: true });
          const uploadRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              dataUrl: `data:image/jpeg;base64,${jpegWithExif.toString('base64')}`,
              originalFilename: 'jalan-rusak.jpg',
              declaredMimeType: 'image/jpeg',
              caption: 'Bukti lubang jalan',
            }),
          });
          assert.equal(uploadRes.status, 201);
          const payload = (await uploadRes.json()) as {
            id: string;
            url: string;
            validationStatus: string;
            validation: { exifStripped: boolean; userMessage: string };
          };
          assert.equal(payload.validationStatus, 'valid');
          assert.equal(payload.validation.exifStripped, true);
          assert.ok(!/otentik|terbukti asli/i.test(payload.validation.userMessage));

          // Fetch signed preview URL and verify EXIF & GPS bytes are stripped
          const previewRes = await fetch(`${baseUrl}${payload.url}`);
          assert.equal(previewRes.status, 200);
          const fetchedBuf = Buffer.from(await previewRes.arrayBuffer());
          assert.ok(!fetchedBuf.includes(Buffer.from('Exif\0\0')));
          assert.ok(!fetchedBuf.includes(Buffer.from('GPS_LAT_EXIF')));
          assert.ok(!fetchedBuf.includes(Buffer.from('iPhone15')));
        });

        await runTest('6. POST /api/uploads resolusi <64px -> 201 needs_review + audit PHOTO_VALIDATION_NEEDS_REVIEW', async () => {
          const tinyPng = buildValidPng(1, 1);
          const res = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              dataUrl: `data:image/png;base64,${tinyPng.toString('base64')}`,
              originalFilename: 'kecil.png',
              declaredMimeType: 'image/png',
            }),
          });
          assert.equal(res.status, 201);
          const json = (await res.json()) as { id: string; validationStatus: string };
          assert.equal(json.validationStatus, 'needs_review');

          const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs?action=PHOTO_VALIDATION_NEEDS_REVIEW`, {
            headers: { Cookie: adminCookie },
          });
          assert.equal(auditRes.status, 200);
          const auditJson = (await auditRes.json()) as { logs: Array<{ targetId?: string }> };
          assert.ok(auditJson.logs.some((l) => l.targetId === json.id));
        });

        await runTest('7. POST /api/uploads & /api/admin/uploads menolak spoofing -> 400 tanpa orphan file & log audit', async () => {
          const beforeCount = countUploadFiles();

          const badGuestRes = await fetch(`${baseUrl}/api/uploads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              dataUrl: `data:image/png;base64,${Buffer.from('MZ_FAKE_EXE_PAYLOAD_FOR_SPOOF_TEST').toString('base64')}`,
              originalFilename: 'malware.png',
              declaredMimeType: 'image/png',
            }),
          });
          assert.equal(badGuestRes.status, 400);
          const badGuestJson = (await badGuestRes.json()) as { code?: string; validationStatus?: string };
          assert.equal(badGuestJson.code, 'PHOTO_VALIDATION_REJECTED');
          assert.equal(badGuestJson.validationStatus, 'invalid');
          assert.equal(countUploadFiles(), beforeCount, 'Rejected guest upload must leave zero orphan files');

          const badAdminRes = await fetch(`${baseUrl}/api/admin/uploads`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: adminCookie,
              'X-CSRF-Token': loginJson.csrfToken,
            },
            body: JSON.stringify({
              dataUrl: `data:image/jpeg;base64,${buildValidPng(128, 128).toString('base64')}`,
              originalFilename: 'wrong-ext.png',
              declaredMimeType: 'image/jpeg',
            }),
          });
          assert.equal(badAdminRes.status, 400);
          assert.equal(countUploadFiles(), beforeCount, 'Rejected admin upload must leave zero orphan files');

          const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs?action=PHOTO_VALIDATION_REJECTED`, {
            headers: { Cookie: adminCookie },
          });
          assert.equal(auditRes.status, 200);
          const auditJson = (await auditRes.json()) as { logs: Array<{ action: string }> };
          assert.ok(auditJson.logs.length >= 2);
        });

        await runTest('8. Kegagalan submit POST /api/reports membersihkan semua media inline (zero orphan)', async () => {
          const beforeCount = countUploadFiles();
          const validDataUrl = `data:image/png;base64,${buildValidPng(128, 128).toString('base64')}`;

          // Case A: photo #1 valid, photo #2 invalid inline
          const failSecondRes = await fetch(`${baseUrl}/api/reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              title: 'Laporan dengan foto kedua rusak untuk uji anti-orphan',
              description: 'Uji pembersihan foto pertama ketika foto kedua gagal validasi teknis.',
              category: 'jalan_rusak',
              kelurahan: 'Ciputat',
              locationName: 'Jl. Aria Putra Ciputat',
              coordinates: { lat: -6.3145, lng: 106.7472 },
              identityMode: 'fully_anonymous',
              isAnonymous: true,
              photos: [
                { id: 'p1', url: validDataUrl },
                { id: 'p2', url: `data:image/png;base64,${Buffer.from('CORRUPT_PHOTO_2_DATA').toString('base64')}` },
              ],
            }),
          });
          assert.equal(failSecondRes.status, 400);
          assert.equal(countUploadFiles(), beforeCount, 'Photo #1 must be cleaned up when Photo #2 fails');

          // Case B: valid inline photo followed by invalid emailVerificationGrant inside DB transaction
          const failGrantRes = await fetch(`${baseUrl}/api/reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              title: 'Laporan dengan foto valid tetapi bukti verifikasi email gagal',
              description: 'Uji pembersihan foto ketika transaksi laporan dibatalkan.',
              category: 'jalan_rusak',
              kelurahan: 'Ciputat',
              locationName: 'Jl. Aria Putra Ciputat',
              coordinates: { lat: -6.3145, lng: 106.7472 },
              identityMode: 'identified',
              isAnonymous: false,
              reporterName: 'Budi Uji',
              reporterEmail: 'budi@example.com',
              emailVerificationGrant: 'invalid.grant.token',
              photoUrl: validDataUrl,
            }),
          });
          assert.equal(failGrantRes.status, 400);
          assert.equal(countUploadFiles(), beforeCount, 'Inline photo must be deleted when report grant fails');
        });
      } finally {
        if (server) {
          await new Promise<void>((resolve) => server!.close(() => resolve()));
        }
        fs.rmSync(tmpDataDir, { recursive: true, force: true });
      }
    }
  );

  // Verify legacy JSON file was NEVER modified
  if (legacyDbExisted) {
    assert.equal(sha256File(legacyDbPath), legacyDbHashBefore, 'data/cigap-db.json must remain untouched');
  } else {
    assert.equal(fs.existsSync(legacyDbPath), false);
  }

  const failed = results.filter((r) => !r.passed);
  console.log('--------------------------------------------------------------');
  console.log(`TOTAL: ${results.length} | PASS: ${results.length - failed.length} | FAIL: ${failed.length}`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
