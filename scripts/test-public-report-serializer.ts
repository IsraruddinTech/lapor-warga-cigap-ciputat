#!/usr/bin/env tsx
/**
 * CIGAP — Public API & Data Privacy Regression Test Suite (17 Scenarios)
 *
 * Strictly isolated local test suite:
 * - Uses temporary CIGAP_DATA_DIR with CIGAP_STORAGE_DRIVER=json & CIGAP_MEDIA_DRIVER=local_disk
 * - Zero connection to Neon PostgreSQL, Production, Vercel Blob, or Meta WhatsApp
 * - Uses synthetic dummy sentinels ONLY (no real PII, no real credentials)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  classifyMediaVisibility,
  serializePublicReport,
  serializeStaffReport,
  serializeTrackingReport,
} from '../server/reportSerializers.ts';

const VALID_1X1_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// Unique synthetic dummy sentinels (zero real PII)
const SENTINEL_INTERNAL_NOTE = 'SENTINEL_INTERNAL_POSKO_NOTE_9941';
const SENTINEL_ADMIN_NOTE = 'SENTINEL_RAW_ADMIN_NOTE_8832';
const SENTINEL_PHONE = '081299998888';
const SENTINEL_EMAIL = 'warga.sentinel99@example.test';
const SENTINEL_ANON_REAL_NAME = 'Sentinela Rahasia Anonim';
const SENTINEL_NAMED_REPORTER = 'Hendra Kusuma Wijaya';
const SENTINEL_SUPER_ADMIN_NAME = 'Petugas Rahasia SuperAdmin';
const SENTINEL_FIELD_OFFICER_NAME = 'Petugas Lapangan Rahasia';
const SENTINEL_REJECTION_INTERNAL = 'SENTINEL_ANTIFRAUD_SCORE_HEURISTIC_12PCT';

const FORBIDDEN_PUBLIC_KEYS = [
  'adminNotes',
  'internalNotes',
  'rejectionReason',
  'hasTrackingToken',
  'trackingTokenHash',
  'trackingToken',
  'identityMode',
  'reporterId',
  'reporterName',
  'reporterPhone',
  'reporterPhoneMasked',
  'hasReporterPhone',
  'contactVerificationStatus',
  'contactVerifiedAt',
  'whatsappUpdatesConsent',
  'whatsappUpdatesConsentAt',
  'assignedStaffId',
  'assignedStaffName',
  'officerName',
  'priorityHistory',
  'priorityAssignedBy',
  'priorityUpdatedAt',
  'verification',
  'submissionSource',
];

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err instanceof Error ? err.stack || err.message : String(err)}`);
  }
}

function extractCookieHeader(res: globalThis.Response): string {
  const anyHeaders = res.headers as unknown as { getSetCookie?: () => string[] };
  const rawCookies =
    typeof anyHeaders.getSetCookie === 'function'
      ? anyHeaders.getSetCookie()
      : res.headers.get('set-cookie')
      ? [res.headers.get('set-cookie') as string]
      : [];
  return rawCookies
    .map((c) => c.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

function assertNoForbiddenPublicKeys(obj: Record<string, unknown>, context: string): void {
  for (const key of FORBIDDEN_PUBLIC_KEYS) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(obj, key),
      false,
      `${context} must NOT contain forbidden key "${key}"`
    );
  }
}

interface SseCapturedEvent {
  event: string;
  raw: string;
  data: Record<string, unknown>;
}

function openSseListener(baseUrl: string): {
  events: SseCapturedEvent[];
  waitForEvent: (predicate: (ev: SseCapturedEvent) => boolean, timeoutMs?: number) => Promise<SseCapturedEvent>;
  close: () => void;
  ready: Promise<void>;
} {
  const events: SseCapturedEvent[] = [];
  const waiters: Array<{
    predicate: (ev: SseCapturedEvent) => boolean;
    resolve: (ev: SseCapturedEvent) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];

  let req: http.ClientRequest | null = null;
  let resStream: http.IncomingMessage | null = null;
  let buffer = '';

  const ready = new Promise<void>((resolve, reject) => {
    const urlObj = new URL('/api/events', baseUrl);
    req = http.request(
      {
        hostname: urlObj.hostname,
        port: urlObj.port,
        path: urlObj.pathname,
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
      },
      (res) => {
        resStream = res;
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
          let boundaryIdx = buffer.indexOf('\n\n');
          while (boundaryIdx !== -1) {
            const frame = buffer.slice(0, boundaryIdx);
            buffer = buffer.slice(boundaryIdx + 2);
            const lines = frame.split('\n');
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            const rawData = dataLines.join('\n');
            if (rawData) {
              try {
                const parsed = JSON.parse(rawData) as Record<string, unknown>;
                const captured: SseCapturedEvent = { event: eventName, raw: rawData, data: parsed };
                events.push(captured);
                for (let i = waiters.length - 1; i >= 0; i -= 1) {
                  if (waiters[i].predicate(captured)) {
                    clearTimeout(waiters[i].timer);
                    waiters[i].resolve(captured);
                    waiters.splice(i, 1);
                  }
                }
              } catch {
                // Ignore non-JSON frames
              }
            }
            boundaryIdx = buffer.indexOf('\n\n');
          }
        });
        resolve();
      }
    );
    req.on('error', reject);
    req.end();
  });

  const waitForEvent = (
    predicate: (ev: SseCapturedEvent) => boolean,
    timeoutMs = 4000
  ): Promise<SseCapturedEvent> => {
    const existing = events.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.findIndex((w) => w.resolve === resolve);
        if (idx !== -1) waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for SSE event after ${timeoutMs}ms`));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  };

  const close = () => {
    for (const w of waiters) {
      clearTimeout(w.timer);
      w.reject(new Error('SSE listener closed'));
    }
    waiters.length = 0;
    try {
      resStream?.destroy();
      req?.destroy();
    } catch {
      // ignore
    }
  };

  return { events, waitForEvent, close, ready };
}

async function main(): Promise<void> {
  console.log('\n=== CIGAP Public API & Data Privacy Regression Suite (17 Tests) ===\n');

  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-public-sec-test-'));
  const prevEnv = {
    CIGAP_DATA_DIR: process.env.CIGAP_DATA_DIR,
    CIGAP_STORAGE_DRIVER: process.env.CIGAP_STORAGE_DRIVER,
    CIGAP_MEDIA_DRIVER: process.env.CIGAP_MEDIA_DRIVER,
    CIGAP_ADMIN_PASSCODE: process.env.CIGAP_ADMIN_PASSCODE,
    CIGAP_ADMIN_BACKUP_PASSCODE: process.env.CIGAP_ADMIN_BACKUP_PASSCODE,
    VERCEL: process.env.VERCEL,
    NODE_ENV: process.env.NODE_ENV,
  };

  process.env.CIGAP_DATA_DIR = tmpDataDir;
  process.env.CIGAP_STORAGE_DRIVER = 'json';
  process.env.CIGAP_MEDIA_DRIVER = 'local_disk';
  delete process.env.VERCEL;
  process.env.NODE_ENV = 'test';

  let server: http.Server | null = null;
  let sseListener: ReturnType<typeof openSseListener> | null = null;

  try {
    const { createCigapServerApp } = await import('../server.ts');
    // Re-apply isolated env after server.ts imports dotenv/config
    process.env.CIGAP_DATA_DIR = tmpDataDir;
    process.env.CIGAP_STORAGE_DRIVER = 'json';
    process.env.CIGAP_MEDIA_DRIVER = 'local_disk';
    delete process.env.CIGAP_ADMIN_PASSCODE;
    delete process.env.CIGAP_ADMIN_BACKUP_PASSCODE;
    delete process.env.VERCEL;

    const app = createCigapServerApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Bootstrap SUPER_ADMIN & create PETUGAS_LAPANGAN in isolated temp DB
    const bootRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: 'superadmin_test',
        fullName: SENTINEL_SUPER_ADMIN_NAME,
        password: 'TestPassword!2026',
        department: 'Posko Kecamatan Ciputat',
      }),
    });
    assert.equal(bootRes.status, 201, 'Bootstrap super admin must succeed in isolated temp dir');
    const superCookie = extractCookieHeader(bootRes);
    const bootJson = (await bootRes.json()) as { csrfToken?: string; staff?: { id: string } };
    const superCsrf = bootJson.csrfToken || '';
    assert.ok(superCookie && superCsrf, 'Super admin session cookie and CSRF token required');

    const createFieldStaffRes = await fetch(`${baseUrl}/api/admin/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: superCookie,
        'X-CSRF-Token': superCsrf,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        username: 'lapangan_test',
        fullName: SENTINEL_FIELD_OFFICER_NAME,
        role: 'PETUGAS_LAPANGAN',
        department: 'Satgas Drainase Ciputat',
        password: 'FieldPass!2026',
      }),
    });
    assert.equal(createFieldStaffRes.status, 201, 'Create field officer must succeed');

    const fieldLoginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ username: 'lapangan_test', password: 'FieldPass!2026' }),
    });
    assert.equal(fieldLoginRes.status, 200, 'Field officer login must succeed');
    const fieldCookie = extractCookieHeader(fieldLoginRes);
    const fieldLoginJson = (await fieldLoginRes.json()) as { csrfToken?: string };
    const fieldCsrf = fieldLoginJson.csrfToken || '';

    // Upload 3 media files:
    // 1) Public attached photo (will be attached to public report)
    // 2) Unlinked private upload (never attached to any report)
    // 3) Quarantined report photo (will be attached to rejected/quarantined report)
    const uploadImage = async (): Promise<{ id: string; url: string }> => {
      const r = await fetch(`${baseUrl}/api/uploads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL, caption: 'Foto uji' }),
      });
      assert.equal(r.status, 201);
      const data = (await r.json()) as { id: string; url: string };
      return data;
    };

    const publicMedia = await uploadImage();
    const unlinkedMedia = await uploadImage();
    const quarantinedMedia = await uploadImage();
    const unreferencedMedia = await uploadImage();

    // Create 3 reports via real POST /api/reports:
    // A) Identified report with phone, email-like detail check, photo, high-precision coords
    const createPublicRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Jalan berlubang cukup dalam dekat Pasar Ciputat',
        description:
          'Permukaan aspal ambles sekitar 40 cm di jalur utama dekat jembatan penyeberangan Pasar Ciputat sejak dua hari lalu dan membahayakan pengendara motor.',
        category: 'jalan_rusak',
        kelurahan: 'Ciputat',
        locationName: 'Jl. Ir. H. Juanda depan Pasar Ciputat',
        coordinates: { lat: -6.31234567, lng: 106.74891234 },
        reporterName: SENTINEL_NAMED_REPORTER,
        reporterPhone: SENTINEL_PHONE,
        isAnonymous: false,
        identityMode: 'identified',
        photoUrl: publicMedia.url,
        photos: [{ id: publicMedia.id, url: publicMedia.url, caption: 'Lubang jalan' }],
      }),
    });
    assert.equal(createPublicRes.status, 201);
    const createdPublicJson = (await createPublicRes.json()) as {
      report: Record<string, unknown>;
      trackingToken: string;
    };
    const publicReportId = String(createdPublicJson.report.id);
    const publicReportToken = createdPublicJson.trackingToken;
    assert.ok(publicReportId && publicReportToken);

    // B) Anonymous report (anonymous_public with real name & phone kept confidential)
    const createAnonRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Lampu PJU padam total di gang permukiman Sawah Baru',
        description:
          'Empat titik lampu penerangan jalan umum di gang utama RW 05 Kelurahan Sawah Baru padam total sejak pekan lalu sehingga gelap gulita saat malam hari.',
        category: 'lampu_jalan',
        kelurahan: 'Sawah Baru',
        locationName: 'Gang Melati RW 05 Sawah Baru',
        coordinates: { lat: -6.29987654, lng: 106.73123456 },
        reporterName: SENTINEL_ANON_REAL_NAME,
        reporterPhone: SENTINEL_PHONE,
        isAnonymous: true,
        identityMode: 'anonymous_public',
      }),
    });
    assert.equal(createAnonRes.status, 201);
    const createdAnonJson = (await createAnonRes.json()) as {
      report: Record<string, unknown>;
      trackingToken: string;
    };
    const anonReportId = String(createdAnonJson.report.id);
    const anonReportToken = createdAnonJson.trackingToken;

    // C) Report that will be rejected/quarantined with internal anti-fraud sentinel & attached photo
    const createQuarantineCandidateRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Tumpukan puing bangunan menghalangi bahu jalan Jombang',
        description:
          'Ada sisa material bangunan di pinggir jalan utama Kelurahan Jombang dekat pertigaan stasiun yang mengganggu pejalan kaki setiap pagi.',
        category: 'sampah_kebersihan',
        kelurahan: 'Jombang',
        locationName: 'Pertigaan Stasiun Jombang',
        coordinates: { lat: -6.2945123, lng: 106.7123456 },
        reporterName: 'Pelapor Karantina Uji',
        reporterPhone: SENTINEL_PHONE,
        isAnonymous: true,
        identityMode: 'fully_anonymous',
        photoUrl: quarantinedMedia.url,
        photos: [{ id: quarantinedMedia.id, url: quarantinedMedia.url, caption: 'Foto uji karantina' }],
      }),
    });
    assert.equal(createQuarantineCandidateRes.status, 201);
    const createdQuarJson = (await createQuarantineCandidateRes.json()) as {
      report: Record<string, unknown>;
      trackingToken: string;
    };
    const quarantinedReportId = String(createdQuarJson.report.id);
    const quarantinedReportToken = createdQuarJson.trackingToken;

    // Seed internal notes, email sentinel in internalNotes, and reject the quarantine candidate via staff API
    const patchPublicRes = await fetch(`${baseUrl}/api/reports/${publicReportId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: superCookie,
        'X-CSRF-Token': superCsrf,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        status: 'diverifikasi',
        publicStatusNote: 'Laporan telah diverifikasi dan masuk antrean survei teknis.',
        internalNote: `${SENTINEL_INTERNAL_NOTE} kontak email internal ${SENTINEL_EMAIL} dan ${SENTINEL_ADMIN_NOTE}`,
        assignedDepartment: 'Dinas Bina Marga Tangsel',
      }),
    });
    assert.equal(patchPublicRes.status, 200);

    const patchQuarantineRes = await fetch(`${baseUrl}/api/reports/${quarantinedReportId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: superCookie,
        'X-CSRF-Token': superCsrf,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        status: 'ditolak',
        publicStatusNote: 'Laporan tidak memenuhi ketentuan verifikasi lapangan.',
        internalNote: `Karantina audit: ${SENTINEL_INTERNAL_NOTE}`,
        rejectionReason: `${SENTINEL_REJECTION_INTERNAL} | Skor validitas rendah (12%)`,
      }),
    });
    assert.equal(patchQuarantineRes.status, 200);

    // Link unreferencedMedia in DB to publicReportId WITHOUT listing it in publicReport.photos
    // (simulates an uploaded/removed photo still linked by reportId in mediaObjects)
    const dbFilePath = path.join(tmpDataDir, 'cigap-db.json');
    const rawDb = JSON.parse(fs.readFileSync(dbFilePath, 'utf-8')) as {
      mediaObjects?: Array<{ id: string; reportId?: string }>;
      reports?: Array<{ id: string; adminNotes?: string; internalNotes?: string }>;
    };
    if (Array.isArray(rawDb.mediaObjects)) {
      rawDb.mediaObjects = rawDb.mediaObjects.map((m) =>
        m.id === unreferencedMedia.id ? { ...m, reportId: publicReportId } : m
      );
    }
    // Also inject a raw legacy adminNotes sentinel into CPT-2026-001 to prove adminNotes never leaks
    if (Array.isArray(rawDb.reports)) {
      const r001 = rawDb.reports.find((r) => r.id === 'CPT-2026-001');
      if (r001) {
        r001.internalNotes = `${SENTINEL_INTERNAL_NOTE}_LEGACY`;
        r001.adminNotes = `Catatan internal posko: ${SENTINEL_ADMIN_NOTE} (${SENTINEL_EMAIL})`;
      }
    }
    fs.writeFileSync(dbFilePath, JSON.stringify(rawDb, null, 2), 'utf-8');

    // Fetch public feed once for tests 1-4 & 7-9
    const publicListRes = await fetch(`${baseUrl}/api/reports`);
    assert.equal(publicListRes.status, 200);
    const publicListRaw = await publicListRes.text();
    const publicListJson = JSON.parse(publicListRaw) as {
      reports: Array<Record<string, unknown>>;
      notifications: Array<Record<string, unknown>>;
    };

    // TEST 1: GET /api/reports tidak memuat internalNotes
    await runTest('1. GET /api/reports does NOT contain internalNotes or internal note sentinels', () => {
      assert.ok(publicListJson.reports.length >= 6, 'Expected published reports in public feed');
      for (const report of publicListJson.reports) {
        assert.equal(Object.prototype.hasOwnProperty.call(report, 'internalNotes'), false);
      }
      assert.equal(publicListRaw.includes(SENTINEL_INTERNAL_NOTE), false, 'Internal note sentinel leaked');
    });

    // TEST 2: GET /api/reports tidak memuat adminNotes
    await runTest('2. GET /api/reports does NOT contain adminNotes or raw internal admin strings', () => {
      for (const report of publicListJson.reports) {
        assert.equal(Object.prototype.hasOwnProperty.call(report, 'adminNotes'), false);
      }
      assert.equal(publicListRaw.includes(SENTINEL_ADMIN_NOTE), false, 'Legacy internal admin note sentinel leaked');
    });

    // TEST 3: GET /api/reports tidak memuat nomor telepon
    await runTest('3. GET /api/reports does NOT contain phone fields or raw phone numbers', () => {
      for (const report of publicListJson.reports) {
        assert.equal(Object.prototype.hasOwnProperty.call(report, 'reporterPhone'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(report, 'reporterPhoneMasked'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(report, 'hasReporterPhone'), false);
      }
      assert.equal(publicListRaw.includes(SENTINEL_PHONE), false, 'Sentinel phone number leaked');
      assert.equal(publicListRaw.includes('0812-8899'), false, 'Seeded phone number leaked');
      assert.equal(publicListRaw.includes('08128899'), false, 'Seeded phone digits leaked');
    });

    // TEST 4: GET /api/reports tidak memuat email atau identitas privat
    await runTest('4. GET /api/reports does NOT contain email, raw reporterName, or private identifiers', () => {
      for (const report of publicListJson.reports) {
        assertNoForbiddenPublicKeys(report, `GET /api/reports item ${String(report.id)}`);
      }
      assert.equal(publicListRaw.includes(SENTINEL_EMAIL), false, 'Sentinel email leaked');
      assert.equal(publicListRaw.includes(SENTINEL_NAMED_REPORTER), false, 'Full unmasked reporter name leaked');
      assert.equal(publicListRaw.includes(SENTINEL_ANON_REAL_NAME), false, 'Anonymous real name leaked');

      // Check named report uses masked display name ("Hendra K.") and rounded coords (4 decimals)
      const pubItem = publicListJson.reports.find((r) => r.id === publicReportId);
      assert.ok(pubItem, 'Created public report should appear in GET /api/reports');
      assert.equal(pubItem.reporterDisplayName, 'Hendra K.');
      const coords = pubItem.coordinates as { lat: number; lng: number };
      assert.equal(coords.lat, -6.3123);
      assert.equal(coords.lng, 106.7489);
    });

    // TEST 5: GET /api/reports/:id menggunakan serializer publik allowlist yang sama
    await runTest('5. GET /api/reports/:id enforces strict public allowlist & returns 404 for quarantined', async () => {
      const detailRes = await fetch(`${baseUrl}/api/reports/${publicReportId}`);
      assert.equal(detailRes.status, 200);
      const detailRaw = await detailRes.text();
      const detailJson = JSON.parse(detailRaw) as { report: Record<string, unknown> };
      assertNoForbiddenPublicKeys(detailJson.report, `GET /api/reports/${publicReportId}`);
      assert.equal(detailRaw.includes(SENTINEL_INTERNAL_NOTE), false);
      assert.equal(detailRaw.includes(SENTINEL_PHONE), false);
      assert.equal(detailRaw.includes(SENTINEL_EMAIL), false);
      assert.equal(detailRaw.includes(SENTINEL_SUPER_ADMIN_NAME), false);

      const quarantinedDetailRes = await fetch(`${baseUrl}/api/reports/${quarantinedReportId}`);
      assert.equal(quarantinedDetailRes.status, 404, 'Quarantined report must return 404 on public detail endpoint');
    });

    // TEST 6: SSE GET /api/events hanya mengirim payload publik terallowlist
    await runTest('6. SSE GET /api/events streams strictly allowlisted public payload & hides internal/quarantined data', async () => {
      sseListener = openSseListener(baseUrl);
      await sseListener.ready;

      const sseUpdatePromise = sseListener.waitForEvent(
        (ev) => ev.event === 'report_updated' && (ev.data.report as Record<string, unknown>)?.id === publicReportId
      );

      const triggerPatch = await fetch(`${baseUrl}/api/reports/${publicReportId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          status: 'dalam_peninjauan',
          publicStatusNote: 'Tim teknis sedang meninjau kondisi lapangan.',
          internalNote: `RAHASIA_SSE_${SENTINEL_INTERNAL_NOTE}`,
        }),
      });
      assert.equal(triggerPatch.status, 200);

      const captured = await sseUpdatePromise;
      const reportPayload = captured.data.report as Record<string, unknown>;
      assert.ok(reportPayload, 'SSE report_updated must contain report object');
      assertNoForbiddenPublicKeys(reportPayload, 'SSE report_updated.report');
      assert.equal(captured.raw.includes(SENTINEL_INTERNAL_NOTE), false, 'SSE leaked internalNote');
      assert.equal(captured.raw.includes(SENTINEL_PHONE), false, 'SSE leaked phone');
      assert.equal(captured.raw.includes(SENTINEL_SUPER_ADMIN_NAME), false, 'SSE leaked staff account name');
      assert.equal(reportPayload.publicStatusNote, 'Tim teknis sedang meninjau kondisi lapangan.');

      sseListener.close();
      sseListener = null;
    });

    // TEST 7: Nama akun petugas internal tidak bocor di timeline publik
    await runTest('7. Internal staff personal names do NOT leak into public timeline[].actor or descriptions', async () => {
      const detailRes = await fetch(`${baseUrl}/api/reports/${publicReportId}`);
      assert.equal(detailRes.status, 200);
      const detailJson = (await detailRes.json()) as {
        report: { timeline: Array<{ actor: string; description: string }> };
      };
      assert.ok(detailJson.report.timeline.length >= 2);
      for (const step of detailJson.report.timeline) {
        assert.equal(
          step.actor.includes(SENTINEL_SUPER_ADMIN_NAME),
          false,
          `Staff personal name leaked in public timeline actor: ${step.actor}`
        );
        assert.equal(
          step.description.includes(SENTINEL_SUPER_ADMIN_NAME),
          false,
          `Staff personal name leaked in public timeline description: ${step.description}`
        );
      }
      // Also check seeded reports don't leak personal names like "Ir. Hendra Wijaya" in public timeline actor
      assert.equal(publicListRaw.includes('Ir. Hendra Wijaya'), false, 'Personal officer name leaked in public feed');
    });

    // TEST 8: Laporan anonim tampil sebagai "Warga Anonim" dan tidak bocor nama/mode identitas
    await runTest('8. Anonymous reports display "Warga Anonim" and hide real name & identityMode', () => {
      const anonItem = publicListJson.reports.find((r) => r.id === anonReportId);
      assert.ok(anonItem, 'Published anonymous report should appear in public list');
      assert.equal(anonItem.isAnonymous, true);
      assert.equal(anonItem.reporterDisplayName, 'Warga Anonim');
      assert.equal(Object.prototype.hasOwnProperty.call(anonItem, 'identityMode'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(anonItem, 'reporterName'), false);
      assert.equal(JSON.stringify(anonItem).includes(SENTINEL_ANON_REAL_NAME), false);

      // Direct serializer check for both anonymous_public and fully_anonymous
      const pubAnon1 = serializePublicReport({
        id: 'CPT-TEST-A1',
        title: 'Uji Anonim 1',
        description: 'Deskripsi uji anonim satu',
        category: 'lainnya',
        status: 'diterima',
        kelurahan: 'Ciputat',
        locationName: 'Jl. Uji 1',
        coordinates: { lat: -6.31, lng: 106.74 },
        reporterName: SENTINEL_ANON_REAL_NAME,
        isAnonymous: true,
        identityMode: 'anonymous_public',
        createdAt: '01 Jan 2026',
        updatedAt: '01 Jan 2026',
        upvotes: 1,
        timeline: [],
      });
      const pubAnon2 = serializePublicReport({
        id: 'CPT-TEST-A2',
        title: 'Uji Anonim 2',
        description: 'Deskripsi uji anonim dua',
        category: 'lainnya',
        status: 'diterima',
        kelurahan: 'Ciputat',
        locationName: 'Jl. Uji 2',
        coordinates: { lat: -6.31, lng: 106.74 },
        reporterName: SENTINEL_ANON_REAL_NAME,
        isAnonymous: true,
        identityMode: 'fully_anonymous',
        createdAt: '01 Jan 2026',
        updatedAt: '01 Jan 2026',
        upvotes: 1,
        timeline: [],
      });
      assert.equal(pubAnon1.reporterDisplayName, 'Warga Anonim');
      assert.equal(pubAnon2.reporterDisplayName, 'Warga Anonim');
      assert.equal(JSON.stringify(pubAnon1).includes(SENTINEL_ANON_REAL_NAME), false);
      assert.equal(JSON.stringify(pubAnon2).includes(SENTINEL_ANON_REAL_NAME), false);
    });

    // TEST 9: Laporan yang ditolak/dikarantina tidak tampil di feed publik
    await runTest('9. Quarantined/rejected reports (ditolak) are excluded from public GET /api/reports & notifications', () => {
      const publicIds = new Set(publicListJson.reports.map((r) => String(r.id)));
      assert.equal(publicIds.has(quarantinedReportId), false, 'Rejected report must not appear in public feed');
      assert.equal(publicIds.has('CPT-2026-007'), false, 'Seeded rejected report CPT-2026-007 must not appear in public feed');
      const notifReportIds = new Set(publicListJson.notifications.map((n) => String(n.reportId)));
      assert.equal(notifReportIds.has(quarantinedReportId), false, 'Notifications of rejected report must be excluded from public feed');
      assert.equal(notifReportIds.has('CPT-2026-007'), false, 'Notifications of CPT-2026-007 must be excluded from public feed');
    });

    // TEST 10: GET /api/tracking/lookup mewajibkan pasangan tiket + token yang cocok
    await runTest('10. GET /api/tracking/lookup requires matching ticket+token, blocks cross-ticket reuse & hides anti-fraud heuristics', async () => {
      // Missing token -> 400
      const missingRes = await fetch(`${baseUrl}/api/tracking/lookup?ticket=${publicReportId}`);
      assert.equal(missingRes.status, 400);

      // Wrong token -> 403
      const wrongRes = await fetch(
        `${baseUrl}/api/tracking/lookup?ticket=${publicReportId}&token=CGP-000000-000000-000000`
      );
      assert.equal(wrongRes.status, 403);

      // Cross-ticket token reuse (token of anonReport used with publicReportId) -> 403
      const crossRes = await fetch(
        `${baseUrl}/api/tracking/lookup?ticket=${publicReportId}&token=${encodeURIComponent(anonReportToken)}`
      );
      assert.equal(crossRes.status, 403, 'Token from another ticket must be rejected');

      // Matching ticket + token for quarantined/rejected report -> 200 with safe publicRejectionSummary
      const okQuarRes = await fetch(
        `${baseUrl}/api/tracking/lookup?ticket=${quarantinedReportId}&token=${encodeURIComponent(quarantinedReportToken)}`
      );
      assert.equal(okQuarRes.status, 200);
      const okQuarRaw = await okQuarRes.text();
      const okQuarJson = JSON.parse(okQuarRaw) as {
        verifiedByToken: boolean;
        report: Record<string, unknown>;
      };
      assert.equal(okQuarJson.verifiedByToken, true);
      assertNoForbiddenPublicKeys(okQuarJson.report, 'GET /api/tracking/lookup report');
      assert.ok(
        typeof okQuarJson.report.publicRejectionSummary === 'string' &&
          okQuarJson.report.publicRejectionSummary.length > 10,
        'Rejected tracking lookup must include safe publicRejectionSummary'
      );
      assert.equal(
        okQuarRaw.includes(SENTINEL_REJECTION_INTERNAL),
        false,
        'Internal anti-fraud rejection reason must NOT leak in tracking lookup'
      );
      assert.equal(okQuarRaw.includes(SENTINEL_INTERNAL_NOTE), false);
      assert.equal(okQuarRaw.includes(quarantinedReportToken), false, 'Raw tracking token must never be echoed back');
      assert.deepEqual(okQuarJson.report.photos, [], 'Quarantined tracking response should not expose media URLs');
    });

    // TEST 11: Token pelacakan mentah dan hash token tidak pernah bocor dari endpoint GET
    await runTest('11. Raw tracking token & trackingTokenHash never leak from any GET endpoint', async () => {
      const endpoints = [
        { url: `${baseUrl}/api/reports`, headers: {} },
        { url: `${baseUrl}/api/reports/${publicReportId}`, headers: {} },
        {
          url: `${baseUrl}/api/tracking/lookup?ticket=${publicReportId}&token=${encodeURIComponent(publicReportToken)}`,
          headers: {},
        },
        { url: `${baseUrl}/api/admin/reports`, headers: { Cookie: superCookie } },
      ];
      for (const ep of endpoints) {
        const res = await fetch(ep.url, { headers: ep.headers });
        assert.equal(res.status, 200, `Expected 200 for ${ep.url}`);
        const text = await res.text();
        assert.equal(text.includes(publicReportToken), false, `Raw tracking token leaked at ${ep.url}`);
        assert.equal(text.includes('trackingTokenHash'), false, `trackingTokenHash key leaked at ${ep.url}`);
      }
    });

    // TEST 12: Endpoint petugas (GET /api/admin/reports) tetap memiliki field operasional untuk petugas terautentikasi
    await runTest('12. Authenticated GET /api/admin/reports retains staff operational fields without raw phone or token hash', async () => {
      const staffRes = await fetch(`${baseUrl}/api/admin/reports`, {
        headers: { Cookie: superCookie },
      });
      assert.equal(staffRes.status, 200);
      const staffRaw = await staffRes.text();
      const staffJson = JSON.parse(staffRaw) as { reports: Array<Record<string, unknown>> };

      const staffPub = staffJson.reports.find((r) => r.id === publicReportId);
      const staffQuar = staffJson.reports.find((r) => r.id === quarantinedReportId);
      assert.ok(staffPub, 'Staff list must include active report');
      assert.ok(staffQuar, 'Staff list must include quarantined/rejected report for audit');

      assert.equal(staffPub.reporterName, SENTINEL_NAMED_REPORTER);
      assert.equal(typeof staffPub.reporterPhoneMasked, 'string');
      assert.equal(staffPub.hasReporterPhone, true);
      assert.equal(staffPub.identityMode, 'identified');
      assert.ok(String(staffPub.internalNotes || '').includes(SENTINEL_INTERNAL_NOTE));
      assert.ok(staffPub.verification && typeof staffPub.verification === 'object');
      assert.equal(Object.prototype.hasOwnProperty.call(staffPub, 'reporterPhone'), false, 'Raw reporterPhone must never leak even in staff list');
      assert.equal(Object.prototype.hasOwnProperty.call(staffPub, 'trackingTokenHash'), false, 'trackingTokenHash must never leak in staff list');
      assert.equal(staffRaw.includes(SENTINEL_PHONE), false, 'Raw phone digits must not appear in staff list');

      // Direct unit check on serializeStaffReport
      const staffDto = serializeStaffReport({
        id: 'CPT-STAFF-UNIT',
        title: 'Unit Staff',
        description: 'Unit staff desc',
        category: 'lainnya',
        status: 'diterima',
        kelurahan: 'Ciputat',
        locationName: 'Jl. Unit',
        coordinates: { lat: -6.31, lng: 106.74 },
        reporterName: SENTINEL_NAMED_REPORTER,
        reporterPhone: SENTINEL_PHONE,
        trackingTokenHash: 'sha256-secret-hash-xyz',
        isAnonymous: false,
        createdAt: '01 Jan 2026',
        updatedAt: '01 Jan 2026',
        upvotes: 1,
        timeline: [],
      }) as unknown as Record<string, unknown>;
      assert.equal(Object.prototype.hasOwnProperty.call(staffDto, 'reporterPhone'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(staffDto, 'trackingTokenHash'), false);
      assert.equal(staffDto.hasTrackingToken, true);
    });

    // TEST 13: Pengguna tanpa autentikasi atau tidak berwenang ditolak pada endpoint petugas
    await runTest('13. Unauthenticated or unauthorized callers are rejected (401/403) on staff endpoints & privileged fields', async () => {
      const unauthList = await fetch(`${baseUrl}/api/admin/reports`);
      assert.equal(unauthList.status, 401);

      const unauthPatch = await fetch(`${baseUrl}/api/reports/${publicReportId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'selesai' }),
      });
      assert.equal(unauthPatch.status, 401);

      const unauthPut = await fetch(`${baseUrl}/api/reports/${publicReportId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Percobaan tanpa login' }),
      });
      assert.equal(unauthPut.status, 401);

      // PETUGAS_LAPANGAN attempting privileged PUT (canEditReport is false -> 403)
      const fieldPut = await fetch(`${baseUrl}/api/reports/${publicReportId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fieldCookie,
          'X-CSRF-Token': fieldCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({ title: 'Field officer edit' }),
      });
      assert.equal(fieldPut.status, 403, 'PETUGAS_LAPANGAN must be forbidden from PUT /api/reports/:id');

      // PETUGAS_LAPANGAN attempting PATCH on unassigned report -> 403
      const fieldPatchUnassigned = await fetch(`${baseUrl}/api/reports/${publicReportId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fieldCookie,
          'X-CSRF-Token': fieldCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({ status: 'tindak_lanjut' }),
      });
      assert.equal(fieldPatchUnassigned.status, 403, 'PETUGAS_LAPANGAN must be forbidden on unassigned report');
    });

    // TEST 14: Media privat ditolak untuk pengunjung tanpa autentikasi (403)
    await runTest('14. Private media (unlinked, quarantined, unreferenced, and /uploads/med-* direct bypass) returns 403 to public', async () => {
      // Unlinked uploaded media without preview token -> 403
      const resUnlinked = await fetch(`${baseUrl}/api/media/${unlinkedMedia.id}`);
      assert.equal(resUnlinked.status, 403, 'Unlinked media must return 403 without token/staff');

      // Quarantined/rejected report media without staff auth -> 403
      const resQuarantined = await fetch(`${baseUrl}/api/media/${quarantinedMedia.id}`);
      assert.equal(resQuarantined.status, 403, 'Quarantined report media must return 403 to public');

      // Media linked to reportId in metadata but NOT referenced on report photos -> 403
      const resUnreferenced = await fetch(`${baseUrl}/api/media/${unreferencedMedia.id}`);
      assert.equal(resUnreferenced.status, 403, 'Unreferenced report media must return 403 to public');

      // Direct static bypass attempt on /uploads/<mediaId>.png -> 403
      const resDirectUploads = await fetch(`${baseUrl}/uploads/${unlinkedMedia.id}.png`);
      assert.equal(resDirectUploads.status, 403, 'Direct /uploads/med-*.png bypass must return 403');

      // Staff session CAN still inspect quarantined media for verification -> 200
      const resStaffQuar = await fetch(`${baseUrl}/api/media/${quarantinedMedia.id}`, {
        headers: { Cookie: superCookie },
      });
      assert.equal(resStaffQuar.status, 200, 'Authenticated staff must still be able to inspect quarantined media');

      // Unit check on classifyMediaVisibility
      assert.equal(classifyMediaVisibility({ id: 'med-x' }, null).classification, 'private_unlinked');
    });

    // TEST 15: Media publik yang diizinkan tetap bisa diakses (200)
    await runTest('15. Allowed public report evidence photo (/api/media/:id) returns 200 without leaking raw Blob/storage URL', async () => {
      const resPublicMedia = await fetch(`${baseUrl}/api/media/${publicMedia.id}`);
      assert.equal(resPublicMedia.status, 200);
      const ct = (resPublicMedia.headers.get('content-type') || '').toLowerCase();
      assert.ok(ct.includes('image/png'), `Expected image/png, got ${ct}`);
      const buf = Buffer.from(await resPublicMedia.arrayBuffer());
      assert.ok(buf.length > 20, 'Expected valid PNG bytes');

      // Verify serialized public report uses proxy path /api/media/<id> (no ?t= token, no blob URL)
      const detailRes = await fetch(`${baseUrl}/api/reports/${publicReportId}`);
      const detailJson = (await detailRes.json()) as { report: { photoUrl?: string; photos?: Array<{ url: string }> } };
      assert.equal(detailJson.report.photoUrl, `/api/media/${publicMedia.id}`);
      assert.equal(detailJson.report.photos?.[0]?.url, `/api/media/${publicMedia.id}`);
    });

    // TEST 16: PUT /api/reports/:id menolak properti terlarang / tidak dikenal dan tidak merusak data
    await runTest('16. PUT /api/reports/:id rejects unknown/forbidden keys with 400 and prevents mass assignment', async () => {
      const badPutRes = await fetch(`${baseUrl}/api/reports/${publicReportId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          title: 'Judul diubah lewat mass assignment',
          trackingTokenHash: 'hijacked-hash',
          reporterPhone: '080000000000',
          adminNotes: 'legacy-overwrite',
          status: 'selesai',
          evilProp: 'injected',
        }),
      });
      assert.equal(badPutRes.status, 400, 'Forbidden/unknown PUT fields must be rejected with HTTP 400');
      const badPutJson = (await badPutRes.json()) as { disallowedFields?: string[] };
      assert.ok(Array.isArray(badPutJson.disallowedFields));
      assert.ok(badPutJson.disallowedFields.includes('trackingTokenHash'));
      assert.ok(badPutJson.disallowedFields.includes('evilProp'));
      assert.ok(badPutJson.disallowedFields.includes('adminNotes'));

      // Verify report data and original tracking token remain completely intact
      const verifyTracking = await fetch(
        `${baseUrl}/api/tracking/lookup?ticket=${publicReportId}&token=${encodeURIComponent(publicReportToken)}`
      );
      assert.equal(verifyTracking.status, 200, 'Original tracking token must remain intact after rejected PUT');
      const verifyJson = (await verifyTracking.json()) as { report: { title: string; status: string } };
      assert.notEqual(verifyJson.report.title, 'Judul diubah lewat mass assignment');
      assert.notEqual(verifyJson.report.status, 'selesai');

      // Valid allowlisted PUT succeeds cleanly
      const validPutRes = await fetch(`${baseUrl}/api/reports/${publicReportId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          title: 'Jalan berlubang parah dekat Pasar Ciputat (Terverifikasi)',
          publicStatusNote: 'Lokasi sudah dipetakan untuk perbaikan aspal.',
        }),
      });
      assert.equal(validPutRes.status, 200, 'Allowlisted PUT fields must succeed');
    });

    // TEST 17: PATCH /api/reports/:id/status tidak menyalin internalNote ke publicStatusNote
    await runTest('17. PATCH /api/reports/:id/status strictly isolates internalNote from publicStatusNote & public timeline', async () => {
      const uniqueInternal = 'INTERNAL_ONLY_STRICT_ISOLATION_7712';
      const uniquePublic = 'Material aspal hotmix dijadwalkan dikirim besok pagi.';

      const patchRes = await fetch(`${baseUrl}/api/reports/${publicReportId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          status: 'tindak_lanjut',
          publicStatusNote: uniquePublic,
          internalNote: uniqueInternal,
        }),
      });
      assert.equal(patchRes.status, 200);

      // Verify public GET /api/reports/:id has uniquePublic and ZERO uniqueInternal or staff name
      const pubRes = await fetch(`${baseUrl}/api/reports/${publicReportId}`);
      assert.equal(pubRes.status, 200);
      const pubRaw = await pubRes.text();
      const pubJson = JSON.parse(pubRaw) as { report: { publicStatusNote?: string } };
      assert.equal(pubJson.report.publicStatusNote, uniquePublic);
      assert.equal(pubRaw.includes(uniqueInternal), false, 'internalNote leaked into public GET /api/reports/:id');
      assert.equal(pubRaw.includes(SENTINEL_SUPER_ADMIN_NAME), false, 'Staff name leaked into public status update');

      // Verify staff GET /api/admin/reports DOES preserve uniqueInternal in internalNotes
      const staffRes = await fetch(`${baseUrl}/api/admin/reports`, {
        headers: { Cookie: superCookie },
      });
      const staffJson = (await staffRes.json()) as {
        reports: Array<{ id: string; internalNotes?: string; publicStatusNote?: string }>;
      };
      const staffRec = staffJson.reports.find((r) => r.id === publicReportId);
      assert.ok(staffRec);
      assert.equal(staffRec.publicStatusNote, uniquePublic);
      assert.ok(
        String(staffRec.internalNotes || '').includes(uniqueInternal),
        'Staff internalNotes must preserve internalNote'
      );

      // Direct unit check for serializeTrackingReport
      const trackDto = serializeTrackingReport({
        id: 'CPT-TRACK-UNIT',
        title: 'Unit Tracking',
        description: 'Deskripsi',
        category: 'lainnya',
        status: 'ditolak',
        kelurahan: 'Ciputat',
        locationName: 'Jl. Uji',
        coordinates: { lat: -6.31, lng: 106.74 },
        reporterName: SENTINEL_NAMED_REPORTER,
        reporterPhone: SENTINEL_PHONE,
        internalNotes: uniqueInternal,
        adminNotes: SENTINEL_ADMIN_NOTE,
        rejectionReason: SENTINEL_REJECTION_INTERNAL,
        isAnonymous: false,
        createdAt: '01 Jan 2026',
        updatedAt: '01 Jan 2026',
        upvotes: 1,
        timeline: [],
      });
      const trackStr = JSON.stringify(trackDto);
      assert.equal(trackStr.includes(uniqueInternal), false);
      assert.equal(trackStr.includes(SENTINEL_ADMIN_NOTE), false);
      assert.equal(trackStr.includes(SENTINEL_REJECTION_INTERNAL), false);
    });
  } finally {
    if (sseListener) {
      sseListener.close();
    }
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    // Restore env
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${passed + failed})\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
