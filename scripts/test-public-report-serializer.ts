#!/usr/bin/env tsx
/**
 * CIGAP — Public API, Data Privacy & Private Media Authorization Regression Test Suite (32 Scenarios)
 *
 * Strictly isolated local test suite:
 * - Uses temporary CIGAP_DATA_DIR with CIGAP_STORAGE_DRIVER=json & CIGAP_MEDIA_DRIVER=local_disk
 * - Uses mock PostgreSQL PoolClient for relational SQL query & sync verification
 * - Zero connection to Neon PostgreSQL, Production, Vercel Blob, or Meta WhatsApp
 * - Uses synthetic dummy sentinels ONLY (no real PII, no real credentials)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { PoolClient } from 'pg';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  classifyMediaVisibility,
  isReportQuarantinedOrRejected,
  sanitizePublicPhotoUrl,
  serializePublicReport,
  serializeStaffReport,
  serializeTrackingReport,
} from '../server/reportSerializers.ts';
import {
  getMediaAccessContextFromPg,
  syncSnapshotToPostgresTx,
  upsertMediaObjectInPg,
} from '../server/postgresRepo.ts';
import { ReportTrackingView } from '../src/components/ReportTrackingView.tsx';
import type { ReportItem } from '../src/types.ts';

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
  console.log('\n=== CIGAP Public API, Data Privacy, Media Auth & Resolution Photo Regression Suite (44 Tests) ===\n');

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
    const createdFieldStaffJson = (await createFieldStaffRes.json()) as { staff?: { id: string } };
    const fieldStaffId = createdFieldStaffJson.staff?.id || '';
    assert.ok(fieldStaffId, 'Field officer staff ID must be returned');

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

    // =========================================================================
    // PRIVATE MEDIA AUTHORIZATION SECURITY FIX TESTS (18–32)
    // =========================================================================

    const assertStrictNoStoreMediaHeaders = (res: globalThis.Response, contextLabel: string) => {
      const cc = (res.headers.get('cache-control') || '').toLowerCase();
      assert.ok(cc.includes('private'), `${contextLabel}: Cache-Control must include private (got: ${cc})`);
      assert.ok(cc.includes('no-store'), `${contextLabel}: Cache-Control must include no-store (got: ${cc})`);
      assert.ok(cc.includes('no-cache'), `${contextLabel}: Cache-Control must include no-cache (got: ${cc})`);
      assert.ok(cc.includes('must-revalidate'), `${contextLabel}: Cache-Control must include must-revalidate (got: ${cc})`);
      assert.equal(
        (res.headers.get('cdn-cache-control') || '').toLowerCase(),
        'no-store',
        `${contextLabel}: CDN-Cache-Control must be no-store`
      );
      assert.equal(
        (res.headers.get('vercel-cdn-cache-control') || '').toLowerCase(),
        'no-store',
        `${contextLabel}: Vercel-CDN-Cache-Control must be no-store`
      );
      assert.equal(
        (res.headers.get('pragma') || '').toLowerCase(),
        'no-cache',
        `${contextLabel}: Pragma must be no-cache`
      );
      assert.ok(
        (res.headers.get('vary') || '').toLowerCase().includes('cookie'),
        `${contextLabel}: Vary must include Cookie`
      );
      assert.equal(
        (res.headers.get('x-content-type-options') || '').toLowerCase(),
        'nosniff',
        `${contextLabel}: X-Content-Type-Options must be nosniff`
      );
      assert.equal(
        res.headers.get('etag'),
        null,
        `${contextLabel}: ETag must NOT be sent on private media responses`
      );
    };

    const uploadDummyPhoto = async (ipSuffix: string): Promise<{ id: string; url: string }> => {
      const upRes = await fetch(`${baseUrl}/api/uploads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': `10.99.1.${ipSuffix}`,
        },
        body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL, caption: `Uji media ${ipSuffix}` }),
      });
      assert.equal(upRes.status, 201, `Upload ${ipSuffix} failed with ${upRes.status}`);
      return (await upRes.json()) as { id: string; url: string };
    };

    const createDummyReport = async (params: {
      title: string;
      photoUrl: string;
      ipSuffix: string;
    }): Promise<string> => {
      const res = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          'X-Forwarded-For': `10.99.2.${params.ipSuffix}`,
        },
        body: JSON.stringify({
          title: params.title,
          description: 'Laporan sintetis pengujian otorisasi media privat di wilayah Kecamatan Ciputat.',
          category: 'jalan_rusak',
          kelurahan: 'Ciputat',
          locationName: 'Jl. Ki Hajar Dewantara No. 12 Ciputat',
          coordinates: { lat: -6.3145, lng: 106.7472 },
          identityMode: 'fully_anonymous',
          isAnonymous: true,
          photoUrl: params.photoUrl,
          photos: [{ id: `ph-sec-${params.ipSuffix}`, url: params.photoUrl, uploadedAt: 'now' }],
        }),
      });
      assert.equal(res.status, 201, `Create report ${params.ipSuffix} failed with ${res.status}`);
      const json = (await res.json()) as { report: { id: string } };
      return json.report.id;
    };

    let lifecycleMedia: { id: string; url: string } = { id: '', url: '' };
    let lifecycleReportId = '';

    // TEST 18: Akses publik diizinkan pada foto laporan aktif yang dipublikasikan (200)
    await runTest('18. Public access is allowed (200) on published active report photo', async () => {
      lifecycleMedia = await uploadDummyPhoto('18');
      assert.ok(lifecycleMedia.url.includes('?t='), 'Fresh unlinked upload should return signed preview URL');
      lifecycleReportId = await createDummyReport({
        title: 'Uji siklus foto laporan aktif menuju ditolak Ciputat',
        photoUrl: lifecycleMedia.url,
        ipSuffix: '18',
      });

      const pubRes = await fetch(`${baseUrl}/api/media/${lifecycleMedia.id}`);
      assert.equal(pubRes.status, 200, 'Published active report media must be accessible to public');
    });

    // TEST 19: Laporan diterima diubah menjadi ditolak -> foto langsung tidak bisa diakses publik (403)
    await runTest('19. Transitioning report from diterima to ditolak immediately blocks public media access (403)', async () => {
      const rejectRes = await fetch(`${baseUrl}/api/reports/${lifecycleReportId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          status: 'ditolak',
          rejectionReason: 'Laporan uji ditolak untuk verifikasi karantina media.',
          publicStatusNote: 'Laporan ditolak setelah pemeriksaan petugas.',
        }),
      });
      assert.equal(rejectRes.status, 200);

      const afterRejectBare = await fetch(`${baseUrl}/api/media/${lifecycleMedia.id}`);
      assert.equal(afterRejectBare.status, 403, 'Rejected report media must immediately return 403 to public');
    });

    // TEST 20: Media laporan ditolak dengan URL polos -> 403
    await runTest('20. Rejected report media with bare URL (/api/media/:id) returns 403', async () => {
      const bareRes = await fetch(`${baseUrl}/api/media/${lifecycleMedia.id}`);
      assert.equal(bareRes.status, 403);
      assertStrictNoStoreMediaHeaders(bareRes, 'Test 20 rejected bare URL');
    });

    // TEST 21: Media laporan ditolak dengan URL bertoken lama (?t=old-token) -> 403
    await runTest('21. Rejected report media with old preview token (?t=old-token) returns 403 & revokes accessTokenHash', async () => {
      const withOldTokenRes = await fetch(`${baseUrl}${lifecycleMedia.url}`);
      assert.equal(
        withOldTokenRes.status,
        403,
        'Old preview token (?t=...) MUST NEVER bypass ditolak/quarantine status'
      );

      // Verify accessTokenHash was persisted as null in DB storage
      const dbRaw = JSON.parse(fs.readFileSync(path.join(tmpDataDir, 'cigap-db.json'), 'utf8')) as {
        mediaObjects?: Array<{ id: string; accessTokenHash?: string | null }>;
      };
      const storedRec = (dbRaw.mediaObjects || []).find((m) => m.id === lifecycleMedia.id);
      assert.ok(storedRec, 'Media record must exist in storage');
      assert.equal(storedRec.accessTokenHash, null, 'accessTokenHash must be revoked (null) once linked/rejected');
    });

    // TEST 22: Media belum tertaut dengan preview token kedaluwarsa -> 403
    await runTest('22. Unlinked media with expired preview token (> 30 minutes) returns 403', async () => {
      const freshUnlinked = await uploadDummyPhoto('22');
      // Fresh unlinked preview token (< 30m) succeeds with 200
      const freshRes = await fetch(`${baseUrl}${freshUnlinked.url}`);
      assert.equal(freshRes.status, 200, 'Fresh unlinked preview token within 30m should return 200');

      // Age the media record createdAt by 35 minutes directly in isolated test DB
      const dbPath = path.join(tmpDataDir, 'cigap-db.json');
      const dbJson = JSON.parse(fs.readFileSync(dbPath, 'utf8')) as {
        mediaObjects?: Array<{ id: string; createdAt?: string }>;
      };
      const expiredIso = new Date(Date.now() - 35 * 60 * 1000).toISOString();
      dbJson.mediaObjects = (dbJson.mediaObjects || []).map((m) =>
        m.id === freshUnlinked.id ? { ...m, createdAt: expiredIso } : m
      );
      fs.writeFileSync(dbPath, JSON.stringify(dbJson, null, 2), 'utf8');

      const expiredRes = await fetch(`${baseUrl}${freshUnlinked.url}`);
      assert.equal(expiredRes.status, 403, 'Expired unlinked preview token (> 30m) must return 403');
    });

    // TEST 23: Media belum tertaut tanpa token -> 403
    await runTest('23. Unlinked media without preview token returns 403', async () => {
      const orphan = await uploadDummyPhoto('23');
      const res = await fetch(`${baseUrl}/api/media/${orphan.id}`);
      assert.equal(res.status, 403);
      assertStrictNoStoreMediaHeaders(res, 'Test 23 unlinked bare');
    });

    // TEST 24: Media yang dirujuk dua laporan di mana salah satunya ditolak -> 403 (fail-closed)
    await runTest('24. Media referenced by two reports where one is ditolak returns 403 (fail-closed)', async () => {
      const sharedDual = await uploadDummyPhoto('24');
      const ownPhoto24 = await uploadDummyPhoto('24b');
      const repActiveId = await createDummyReport({
        title: 'Laporan aktif pertama yang merujuk foto bersama Ciputat',
        photoUrl: sharedDual.url,
        ipSuffix: '24a',
      });
      await assert.rejects(
        () =>
          createDummyReport({
            title: 'Percobaan reuse foto laporan lain yang harus ditolak',
            photoUrl: sharedDual.url,
            ipSuffix: '24r',
          }),
        /400/
      );
      const repRejectedId = await createDummyReport({
        title: 'Laporan kedua yang akan ditolak merujuk foto bersama Ciputat',
        photoUrl: ownPhoto24.url,
        ipSuffix: '24b',
      });

      // Attach sharedDual reference to repRejectedId in isolated temp JSON DB to simulate legacy co-reference
      const tmpDbPath = path.join(tmpDataDir, 'cigap-db.json');
      const tmpDb = JSON.parse(fs.readFileSync(tmpDbPath, 'utf-8')) as {
        reports: Array<{ id: string; photoUrl?: string; photos?: Array<{ id: string; url: string; uploadedAt?: string }> }>;
      };
      const rejEntry = tmpDb.reports.find((r) => r.id === repRejectedId);
      assert.ok(rejEntry);
      rejEntry.photos = [
        ...(rejEntry.photos || []),
        { id: 'ph-shared-24', url: `/api/media/${sharedDual.id}`, uploadedAt: 'now' },
      ];
      fs.writeFileSync(tmpDbPath, JSON.stringify(tmpDb, null, 2), 'utf-8');

      // Both active -> 200
      const beforeReject = await fetch(`${baseUrl}/api/media/${sharedDual.id}`);
      assert.equal(beforeReject.status, 200);

      // Reject repRejectedId while repActiveId stays diterima
      const patchRes = await fetch(`${baseUrl}/api/reports/${repRejectedId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({ status: 'ditolak', rejectionReason: 'Uji fail-closed multi-relasi.' }),
      });
      assert.equal(patchRes.status, 200);

      // Must fail closed (403) on both bare URL and old preview token URL!
      const afterRejectBare = await fetch(`${baseUrl}/api/media/${sharedDual.id}`);
      assert.equal(afterRejectBare.status, 403, 'Multi-referenced media must fail closed when ANY report is ditolak');
      const afterRejectToken = await fetch(`${baseUrl}${sharedDual.url}`);
      assert.equal(afterRejectToken.status, 403, 'Old token must not bypass multi-referenced ditolak report');

      // Direct unit check on classifyMediaVisibility with normalized casing (" DITOLAK ")
      const vis = classifyMediaVisibility(
        { id: sharedDual.id, reportId: repActiveId, isPrivate: true, kind: 'bukti_pelapor' },
        [
          {
            id: repActiveId,
            title: 'Active',
            description: 'Desc',
            category: 'lainnya',
            status: 'diterima',
            kelurahan: 'Ciputat',
            locationName: 'Jl. Uji',
            coordinates: { lat: -6.31, lng: 106.74 },
            reporterName: 'Warga',
            isAnonymous: true,
            photoUrl: `/api/media/${sharedDual.id}`,
            createdAt: 'now',
            updatedAt: 'now',
            upvotes: 1,
            timeline: [],
          },
          {
            id: repRejectedId,
            title: 'Rejected',
            description: 'Desc',
            category: 'lainnya',
            status: '  DITOLAK  ' as unknown as 'ditolak',
            kelurahan: 'Ciputat',
            locationName: 'Jl. Uji',
            coordinates: { lat: -6.31, lng: 106.74 },
            reporterName: 'Warga',
            isAnonymous: true,
            photoUrl: `/api/media/${sharedDual.id}`,
            createdAt: 'now',
            updatedAt: 'now',
            upvotes: 1,
            timeline: [],
          },
        ]
      );
      assert.equal(vis.classification, 'private_quarantined');
      assert.equal(vis.isPubliclyAccessible, false);
      assert.equal(isReportQuarantinedOrRejected({ status: '  DITOLAK ' as unknown as 'ditolak' }), true);
    });

    // TEST 25: Media yang masih digunakan laporan lain tidak dihapus saat satu laporan dihapus
    await runTest('25. Shared media still used by another report is NOT deleted when one report is removed', async () => {
      const sharedKeep = await uploadDummyPhoto('25');
      const ownPhoto25b = await uploadDummyPhoto('25b');
      const repKeepA = await createDummyReport({
        title: 'Laporan A yang akan dihapus namun berbagi foto Ciputat',
        photoUrl: sharedKeep.url,
        ipSuffix: '25a',
      });
      const repKeepB = await createDummyReport({
        title: 'Laporan B yang tetap aktif berbagi foto Ciputat',
        photoUrl: ownPhoto25b.url,
        ipSuffix: '25b',
      });

      const tmpDbPath = path.join(tmpDataDir, 'cigap-db.json');
      const tmpDb = JSON.parse(fs.readFileSync(tmpDbPath, 'utf-8')) as {
        reports: Array<{ id: string; photoUrl?: string; photos?: Array<{ id: string; url: string; uploadedAt?: string }> }>;
        mediaObjects?: Array<{ id: string; reportId?: string | null }>;
      };
      const keepBEntry = tmpDb.reports.find((r) => r.id === repKeepB);
      assert.ok(keepBEntry);
      keepBEntry.photos = [
        ...(keepBEntry.photos || []),
        { id: 'ph-shared-25', url: `/api/media/${sharedKeep.id}`, uploadedAt: 'now' },
      ];
      const sharedMediaObj = (tmpDb.mediaObjects || []).find((m) => m.id === sharedKeep.id);
      assert.ok(sharedMediaObj);
      sharedMediaObj.reportId = repKeepB;
      fs.writeFileSync(tmpDbPath, JSON.stringify(tmpDb, null, 2), 'utf-8');

      // Delete repKeepB (the latest owner whose ID was stored in media_objects.reportId!)
      const delB = await fetch(`${baseUrl}/api/reports/${repKeepB}`, {
        method: 'DELETE',
        headers: {
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
      });
      assert.equal(delB.status, 200);
      const delBJson = (await delB.json()) as { mediaCleanup: { attempted: number; deleted: number } };
      assert.equal(delBJson.mediaCleanup.attempted, 1, 'Only exclusive ownPhoto25b should be attempted for deletion');
      assert.equal(delBJson.mediaCleanup.deleted, 1);

      const ownDeleted = await fetch(`${baseUrl}/api/media/${ownPhoto25b.id}`);
      assert.equal(ownDeleted.status, 404, 'Exclusive photo of deleted report must be removed');

      // Media must remain intact and accessible for surviving active report repKeepA
      const stillAccessible = await fetch(`${baseUrl}/api/media/${sharedKeep.id}`);
      assert.equal(stillAccessible.status, 200, 'Surviving report media must remain accessible after deleting co-referencing report');
      const repARes = await fetch(`${baseUrl}/api/reports/${repKeepA}`);
      assert.equal(repARes.status, 200);
    });

    // TEST 26: Kegagalan query relasional PostgreSQL -> fail-closed (tidak pernah menyajikan media)
    await runTest('26. Relational PostgreSQL query failure fails closed and queries all 5 relation sources', async () => {
      // 26a. Throwing mock PoolClient MUST propagate error (caller returns 503, never authorized)
      const failingClient = {
        query: async () => {
          throw new Error('SIMULATED_PG_CONNECTION_LOSS');
        },
      } as unknown as PoolClient;

      await assert.rejects(
        () => getMediaAccessContextFromPg('med-failclosed-1234', failingClient),
        /SIMULATED_PG_CONNECTION_LOSS/
      );

      // 26b. Successful mock PoolClient verifies all 5 relational sources & returns linked reports
      const capturedSql: string[] = [];
      const mockPgClient = {
        query: async (sql: string) => {
          capturedSql.push(sql);
          if (sql.includes('UNION') && sql.includes('laporan_foto') && sql.includes('laporan_timeline')) {
            return {
              rowCount: 1,
              rows: [{ id_tiket: 'CPT-2026-010' }],
            };
          }
          if (sql.includes('FROM media_objects') && sql.includes('WHERE id = $1')) {
            return {
              rowCount: 1,
              rows: [
                {
                  id: 'med-pg-rel-001',
                  storage_provider: 'vercel_blob',
                  blob_pathname: 'cigap-private/med-pg-rel-001.png',
                  original_url: null,
                  is_private: true,
                  mime_type: 'image/png',
                  size_bytes: 68,
                  sha256_hash: 'abc',
                  kind: 'bukti_pelapor',
                  report_id: null, // Intentionally NULL to prove laporan_foto/laporan/timeline UNION catches it!
                  access_token_hash: null,
                  uploaded_by: 'citizen-guest',
                  created_at: new Date(),
                },
              ],
            };
          }
          if (sql.includes('FROM laporan WHERE id_tiket = ANY')) {
            return {
              rowCount: 1,
              rows: [
                {
                  id_tiket: 'CPT-2026-010',
                  id_pelapor: null,
                  judul: 'Laporan Ditolak Uji PG',
                  deskripsi: 'Deskripsi',
                  kategori: 'lainnya',
                  subkategori: null,
                  status: 'ditolak',
                  prioritas: null,
                  priority_updated_at: null,
                  priority_assigned_by: null,
                  priority_history_json: [],
                  kelurahan: 'Ciputat',
                  lokasi_alamat: 'Jl. Uji PG',
                  latitude: -6.31,
                  longitude: 106.74,
                  nama_pelapor_tampil: 'Warga Anonim',
                  kontak_privat: null,
                  is_anonim: true,
                  identity_mode: 'fully_anonymous',
                  reporter_contact_verification_status: 'none',
                  contact_verified_at: null,
                  whatsapp_updates_consent: false,
                  whatsapp_updates_consent_at: null,
                  sumber_pengiriman: 'portal_warga_web',
                  tracking_token_hash: null,
                  primary_photo_url: '/api/media/med-pg-rel-001',
                  resolved_photo_url: null,
                  dinas_disposisi: null,
                  assigned_staff_id: null,
                  assigned_staff_name: null,
                  nama_koordinator: null,
                  estimated_completion_text: null,
                  estimasi_selesai: null,
                  estimated_updated_at: null,
                  is_terlambat: false,
                  alasan_terlambat: null,
                  alasan_penolakan: 'Ditolak',
                  catatan_publik: null,
                  catatan_internal: null,
                  verification_json: null,
                  feedback_json: null,
                  upvotes_count: 1,
                  created_at_label: 'now',
                  updated_at_label: 'now',
                  created_at: new Date(),
                  updated_at: new Date(),
                },
              ],
            };
          }
          if (sql.includes('FROM laporan_foto WHERE id_tiket = ANY')) {
            return {
              rowCount: 1,
              rows: [
                {
                  id: 'ph-pg-1',
                  id_tiket: 'CPT-2026-010',
                  jenis_foto: 'bukti_pelapor',
                  url: '/api/media/med-pg-rel-001',
                  caption: null,
                  uploaded_at_label: 'now',
                  uploaded_at: new Date(),
                },
              ],
            };
          }
          return { rowCount: 0, rows: [] };
        },
      } as unknown as PoolClient;

      const pgCtx = await getMediaAccessContextFromPg('med-pg-rel-001', mockPgClient);
      assert.ok(pgCtx.record);
      assert.equal(pgCtx.linkedReports.length, 1);
      assert.equal(pgCtx.linkedReports[0].id, 'CPT-2026-010');
      assert.equal(pgCtx.linkedReports[0].status, 'ditolak');
      const unionSql = capturedSql.find((q) => q.includes('UNION')) || '';
      assert.ok(unionSql.includes('media_objects'), 'UNION query must inspect media_objects.report_id');
      assert.ok(unionSql.includes('laporan_foto'), 'UNION query must inspect laporan_foto');
      assert.ok(unionSql.includes('primary_photo_url'), 'UNION query must inspect laporan.primary_photo_url');
      assert.ok(unionSql.includes('resolved_photo_url'), 'UNION query must inspect laporan.resolved_photo_url');
      assert.ok(unionSql.includes('laporan_timeline'), 'UNION query must inspect laporan_timeline.photo_url');

      const vis = classifyMediaVisibility(pgCtx.record, pgCtx.linkedReports);
      assert.equal(vis.classification, 'private_quarantined');
      assert.equal(vis.isPubliclyAccessible, false);
    });

    // TEST 27: Header respons media memuat no-store, CDN-Cache-Control, Vercel-CDN-Cache-Control, Pragma, Vary: Cookie, dan tanpa ETag
    await runTest('27. Media responses include strict no-store CDN/Vercel cache headers, Vary: Cookie, and NO ETag', async () => {
      const okMediaRes = await fetch(`${baseUrl}/api/media/${publicMedia.id}`);
      assert.equal(okMediaRes.status, 200);
      assertStrictNoStoreMediaHeaders(okMediaRes, 'Test 27 HTTP 200 public media');

      const denyMediaRes = await fetch(`${baseUrl}/api/media/${lifecycleMedia.id}`);
      assert.equal(denyMediaRes.status, 403);
      assertStrictNoStoreMediaHeaders(denyMediaRes, 'Test 27 HTTP 403 denied media');
    });

    // TEST 28: Route legacy /uploads tidak bisa membypass otorisasi
    await runTest('28. Legacy /uploads route blocks med-* bypass, path traversal, and multi-referenced rejected legacy files', async () => {
      const uploadsDir = path.join(tmpDataDir, 'uploads');
      fs.mkdirSync(uploadsDir, { recursive: true });
      const legacySharedFile = 'legacy-shared-dual.png';
      const pngBytes = Buffer.from(VALID_1X1_PNG_DATA_URL.split(',')[1], 'base64');
      fs.writeFileSync(path.join(uploadsDir, legacySharedFile), pngBytes);

      const legacyUrl = `/uploads/${legacySharedFile}`;
      // Attach legacy file to BOTH an active report AND a rejected report
      const legActiveId = await createDummyReport({
        title: 'Laporan aktif memakai foto legacy bersama Ciputat',
        photoUrl: legacyUrl,
        ipSuffix: '28a',
      });
      const legRejectedId = await createDummyReport({
        title: 'Laporan ditolak memakai foto legacy bersama Ciputat',
        photoUrl: legacyUrl,
        ipSuffix: '28b',
      });

      // Before rejecting legRejectedId -> 200 with strict no-store & no ETag
      const okLegacyRes = await fetch(`${baseUrl}${legacyUrl}`);
      assert.equal(okLegacyRes.status, 200);
      assertStrictNoStoreMediaHeaders(okLegacyRes, 'Test 28 HTTP 200 active legacy upload');

      // Reject legRejectedId -> even though legActiveId is still active, legacy file MUST now return 403!
      const rejRes = await fetch(`${baseUrl}/api/reports/${legRejectedId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({ status: 'ditolak', rejectionReason: 'Uji legacy fail-closed' }),
      });
      assert.equal(rejRes.status, 200);

      const blockedLegacyRes = await fetch(`${baseUrl}${legacyUrl}`);
      assert.equal(blockedLegacyRes.status, 403, 'Legacy /uploads file referenced by any rejected report must return 403');
      assertStrictNoStoreMediaHeaders(blockedLegacyRes, 'Test 28 HTTP 403 rejected legacy upload');

      // Path traversal & direct med-* file bypass must be blocked
      const travRes = await fetch(`${baseUrl}/uploads/..%2Fcigap-db.json`);
      assert.ok(travRes.status === 400 || travRes.status === 403, `Path traversal must be blocked, got ${travRes.status}`);

      const medBypassRes = await fetch(`${baseUrl}/uploads/${lifecycleMedia.id}.png`);
      assert.equal(medBypassRes.status, 403, 'Direct /uploads/med-*.png must never bypass authorization');
      assert.ok(legActiveId.startsWith('CPT-'));
    });

    // TEST 29: Petugas tanpa hak akses ditolak pada media privat/terkarantina (403)
    await runTest('29. Unauthorized staff role (unassigned PETUGAS_LAPANGAN) is rejected (403) on quarantined/private media', async () => {
      // lifecycleReportId is rejected and NOT assigned to fieldCookie (PETUGAS_LAPANGAN)
      const unassignedFieldRes = await fetch(`${baseUrl}/api/media/${lifecycleMedia.id}`, {
        headers: { Cookie: fieldCookie },
      });
      assert.equal(
        unassignedFieldRes.status,
        403,
        'PETUGAS_LAPANGAN must receive 403 on quarantined media of unassigned report'
      );
    });

    // TEST 30: Petugas berwenang tetap bisa mengakses media privat/terkarantina (200)
    await runTest('30. Authorized staff (SUPER_ADMIN and assigned PETUGAS_LAPANGAN) can access quarantined/private media (200)', async () => {
      // SUPER_ADMIN can inspect quarantined media -> 200
      const superRes = await fetch(`${baseUrl}/api/media/${lifecycleMedia.id}`, {
        headers: { Cookie: superCookie },
      });
      assert.equal(superRes.status, 200, 'SUPER_ADMIN must access quarantined media');
      assertStrictNoStoreMediaHeaders(superRes, 'Test 30 SUPER_ADMIN quarantined media');

      // Assign lifecycleReportId to fieldStaffId, then verify assigned PETUGAS_LAPANGAN gets 200
      const assignRes = await fetch(`${baseUrl}/api/reports/${lifecycleReportId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          status: 'ditolak',
          assignedStaffId: fieldStaffId,
          rejectionReason: 'Penugasan verifikasi lapangan untuk laporan ditolak.',
        }),
      });
      assert.equal(assignRes.status, 200);

      const assignedFieldRes = await fetch(`${baseUrl}/api/media/${lifecycleMedia.id}`, {
        headers: { Cookie: fieldCookie },
      });
      assert.equal(
        assignedFieldRes.status,
        200,
        'Assigned PETUGAS_LAPANGAN must access quarantined media of assigned report'
      );
    });

    // TEST 31: Perubahan status laporan ke karantina langsung efektif meski foto sempat diakses publik sebelumnya
    await runTest('31. Quarantine status change takes immediate effect even after prior public fetch (no stale cache/ETag)', async () => {
      const immediateMedia = await uploadDummyPhoto('31');
      const immediateReportId = await createDummyReport({
        title: 'Laporan uji efektivitas segera perubahan status ke ditolak Ciputat',
        photoUrl: immediateMedia.url,
        ipSuffix: '31',
      });

      // Step 1: Fetch publicly twice before rejection
      const firstFetch = await fetch(`${baseUrl}/api/media/${immediateMedia.id}`);
      assert.equal(firstFetch.status, 200);
      assertStrictNoStoreMediaHeaders(firstFetch, 'Test 31 pre-reject fetch');

      // Step 2: Reject report via PATCH
      const rejectPatch = await fetch(`${baseUrl}/api/reports/${immediateReportId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({ status: 'ditolak', rejectionReason: 'Dikarantina segera.' }),
      });
      assert.equal(rejectPatch.status, 200);

      // Step 3: Immediately re-fetch exact same URL + old preview URL -> both MUST be 403 right away
      const secondFetch = await fetch(`${baseUrl}/api/media/${immediateMedia.id}`);
      assert.equal(secondFetch.status, 403, 'Re-fetching exact URL after rejection must immediately return 403');
      const secondTokenFetch = await fetch(`${baseUrl}${immediateMedia.url}`);
      assert.equal(secondTokenFetch.status, 403, 'Re-fetching old preview token URL after rejection must return 403');
    });

    // TEST 32: Sinkronisasi PostgreSQL menyimpan revokasi access_token_hash = NULL dan membersihkan laporan_foto terlepas dengan aman
    await runTest('32. PostgreSQL sync & upsert persist access_token_hash = NULL revocation and safely detach obsolete laporan_foto rows', async () => {
      const queries: Array<{ sql: string; params: unknown[] }> = [];
      const recordingClient = {
        query: async (sql: string, params: unknown[] = []) => {
          queries.push({ sql, params });
          return { rowCount: 1, rows: [] };
        },
      } as unknown as PoolClient;

      // 32a. Direct upsertMediaObjectInPg persists access_token_hash = EXCLUDED.access_token_hash (NULL)
      await upsertMediaObjectInPg(
        {
          id: 'med-revoke-pg-1',
          storageProvider: 'vercel_blob',
          blobPathname: 'cigap-private/med-revoke-pg-1.png',
          isPrivate: true,
          mimeType: 'image/png',
          sizeBytes: 68,
          kind: 'bukti_pelapor',
          reportId: 'CPT-2026-010',
          accessTokenHash: null,
          uploadedBy: 'citizen-guest',
          createdAt: new Date().toISOString(),
        },
        recordingClient
      );

      const upsertCall = queries.find((q) => q.sql.includes('INSERT INTO media_objects'));
      assert.ok(upsertCall, 'upsertMediaObjectInPg must execute INSERT INTO media_objects');
      assert.ok(
        upsertCall.sql.includes('access_token_hash = EXCLUDED.access_token_hash'),
        'upsertMediaObjectInPg ON CONFLICT must overwrite access_token_hash with EXCLUDED.access_token_hash'
      );
      assert.equal(upsertCall.params[10], null, 'Revoked access_token_hash parameter must be null');

      // 32b. syncSnapshotToPostgresTx in runtime mode persists NULL access_token_hash & cleans detached laporan_foto ONLY for that ticket
      queries.length = 0;
      await syncSnapshotToPostgresTx(
        recordingClient,
        {
          reports: [
            {
              id: 'CPT-2026-010',
              title: 'Laporan Uji Revokasi PG',
              description: 'Deskripsi laporan uji revokasi PG.',
              category: 'lainnya',
              status: 'ditolak',
              kelurahan: 'Ciputat',
              locationName: 'Jl. Uji PG',
              coordinates: { lat: -6.31, lng: 106.74 },
              reporterName: 'Warga Anonim',
              isAnonymous: true,
              photoUrl: '/api/media/med-revoke-pg-1',
              photos: [{ id: 'ph-active-1', url: '/api/media/med-revoke-pg-1', uploadedAt: 'now' }],
              createdAt: 'now',
              updatedAt: 'now',
              upvotes: 1,
              timeline: [],
            },
          ],
          notifications: [],
          supports: [],
          reporters: [],
          staffUsers: [],
          auditLogs: [],
          idempotencyRecords: [],
          otpChallenges: [],
          mediaObjects: [
            {
              id: 'med-revoke-pg-1',
              storageProvider: 'vercel_blob',
              blobPathname: 'cigap-private/med-revoke-pg-1.png',
              isPrivate: true,
              mimeType: 'image/png',
              sizeBytes: 68,
              kind: 'bukti_pelapor',
              reportId: 'CPT-2026-010',
              accessTokenHash: null,
              uploadedBy: 'citizen-guest',
              createdAt: new Date().toISOString(),
            },
          ],
          webhookEventKeys: [],
          lastSequenceByYear: { '2026': 10 },
          lastReporterSeqByYear: {},
          systemSettings: {
            serviceAreaName: 'Ciputat',
            autoQuarantineThreshold: 40,
            defaultSlaDays: 3,
            allowAnonymousContact: true,
            updatedAt: new Date().toISOString(),
            updatedBy: 'test',
          },
          updatedAt: new Date().toISOString(),
        },
        { idempotentMigrationMode: false }
      );

      const syncMediaCall = queries.find((q) => q.sql.includes('INSERT INTO media_objects'));
      assert.ok(syncMediaCall, 'syncSnapshotToPostgresTx must upsert media_objects');
      assert.ok(
        syncMediaCall.sql.includes('access_token_hash = EXCLUDED.access_token_hash'),
        'Runtime syncSnapshotToPostgresTx must persist access_token_hash = EXCLUDED.access_token_hash'
      );
      assert.equal(syncMediaCall.params[10], null);

      const detachPhotoCall = queries.find((q) =>
        q.sql.includes('DELETE FROM laporan_foto WHERE id_tiket = $1 AND NOT (id = ANY($2::text[]))')
      );
      assert.ok(
        detachPhotoCall,
        'Runtime syncSnapshotToPostgresTx must safely detach obsolete laporan_foto rows per ticket'
      );
      assert.deepEqual(detachPhotoCall.params, ['CPT-2026-010', ['ph-active-1']]);

      const deleteMediaCall = queries.find((q) => q.sql.includes('DELETE FROM media_objects'));
      assert.equal(deleteMediaCall, undefined, 'Detaching laporan_foto must NEVER delete media_objects rows');
    });

    // =========================================================================
    // PUBLIC BEFORE/AFTER RESOLUTION PHOTO VISIBILITY & HARDENING TESTS (33–44)
    // =========================================================================

    // Create a VERIFIKATOR account to test RBAC denial on POST /api/admin/uploads & resolvedPhotoUrl
    const createVerifikatorRes = await fetch(`${baseUrl}/api/admin/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: superCookie,
        'X-CSRF-Token': superCsrf,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        username: 'verifikator_photo_test',
        fullName: 'Verifikator Uji Foto',
        role: 'VERIFIKATOR',
        department: 'Posko Verifikasi Ciputat',
        password: 'VerifPass!2026',
      }),
    });
    assert.equal(createVerifikatorRes.status, 201, 'Create verifikator account must succeed');
    const verifLoginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ username: 'verifikator_photo_test', password: 'VerifPass!2026' }),
    });
    assert.equal(verifLoginRes.status, 200);
    const verifCookie = extractCookieHeader(verifLoginRes);
    const verifCsrf = ((await verifLoginRes.json()) as { csrfToken?: string }).csrfToken || '';

    // Create two clean reports for end-to-end resolution photo & cross-report isolation tests:
    // Report A: assigned to fieldStaffId, will be completed with an official uploaded resolution photo
    // Report B: unassigned to fieldStaffId, used to verify RBAC scope & cross-report isolation
    const beforePhotoA = await uploadImage();
    const createReportARes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Jalan amblas di Jl. Aria Putra Serua Indah',
        description:
          'Permukaan aspal di dekat simpang Serua Indah amblas sekitar 30 cm dan perlu segera diaspal ulang oleh tim lapangan.',
        category: 'infrastruktur_fasilitas',
        kelurahan: 'Serua Indah',
        locationName: 'Jl. Aria Putra RT 02 Serua Indah',
        coordinates: { lat: -6.3182, lng: 106.7294 },
        reporterName: 'Warga Serua Indah',
        isAnonymous: false,
        identityMode: 'identified',
        photoUrl: beforePhotoA.url,
        photos: [{ id: beforePhotoA.id, url: beforePhotoA.url, caption: 'Bukti awal aspal amblas' }],
      }),
    });
    assert.equal(createReportARes.status, 201);
    const createdReportA = (await createReportARes.json()) as {
      report: { id: string };
      trackingToken: string;
    };
    const reportAId = createdReportA.report.id;
    const reportAToken = createdReportA.trackingToken;

    const beforePhotoB = await uploadImage();
    const createReportBRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Saluran drainase tersumbat di Kelurahan Cipayung',
        description:
          'Air hujan menggenang di tepi jalan Kelurahan Cipayung karena gorong-gorong tertutup sedimen lumpur dan sampah plastik.',
        category: 'lingkungan',
        kelurahan: 'Cipayung',
        locationName: 'Jl. Citarum 2 Kelurahan Cipayung',
        coordinates: { lat: -6.3168, lng: 106.7481 },
        reporterName: 'Warga Cipayung',
        isAnonymous: false,
        identityMode: 'identified',
        photoUrl: beforePhotoB.url,
        photos: [{ id: beforePhotoB.id, url: beforePhotoB.url, caption: 'Bukti awal drainase' }],
      }),
    });
    assert.equal(createReportBRes.status, 201);
    const createdReportB = (await createReportBRes.json()) as {
      report: { id: string };
      trackingToken: string;
    };
    const reportBId = createdReportB.report.id;

    // Assign Report A to fieldStaffId (keep Report B unassigned)
    const assignReportARes = await fetch(`${baseUrl}/api/reports/${reportAId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: superCookie,
        'X-CSRF-Token': superCsrf,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        status: 'diteruskan_ke_dinas',
        assignedDepartment: 'Satgas Drainase Ciputat',
        assignedStaffId: fieldStaffId,
        publicStatusNote: 'Laporan telah diteruskan ke regu lapangan.',
      }),
    });
    assert.equal(assignReportARes.status, 200);

    // TEST 33: Foto hasil internal /api/media/med-... pada laporan selesai dikirim oleh serializePublicReport()
    await runTest('33. Internal /api/media/med-... resolvedPhotoUrl on selesai report is emitted cleanly by serializePublicReport()', () => {
      const dto = serializePublicReport({
        id: 'CPT-2026-901',
        title: 'Perbaikan Aspal Selesai',
        description: 'Aspal telah selesai ditambal.',
        category: 'infrastruktur_fasilitas',
        status: 'selesai',
        kelurahan: 'Ciputat',
        locationName: 'Jl. Ir. H. Juanda',
        coordinates: { lat: -6.3114, lng: 106.7478 },
        isAnonymous: false,
        photoUrl: '/api/media/med-before-901?t=leak-secret',
        photos: [{ id: 'ph-1', url: '/api/media/med-before-901?t=leak-secret', uploadedAt: 'now' }],
        resolvedPhotoUrl: '/api/media/med-after-901?t=secret-token',
        createdAt: 'now',
        updatedAt: 'now',
        upvotes: 5,
        timeline: [
          {
            id: 't-done-901',
            status: 'selesai',
            title: 'Selesai Ditangani',
            description: 'Perbaikan tuntas.',
            timestamp: 'now',
            actor: 'Posko CiGap',
            photoUrl: '/api/media/med-after-901?t=secret-token',
          },
        ],
      });
      assert.equal(dto.photoUrl, '/api/media/med-before-901');
      assert.equal(dto.resolvedPhotoUrl, '/api/media/med-after-901', 'resolvedPhotoUrl must be emitted without ?t=');
      assert.equal(dto.timeline[0]?.photoUrl, '/api/media/med-after-901', 'timeline photoUrl must be emitted without ?t=');
      assert.ok(!JSON.stringify(dto).includes('secret-token'), 'Preview token must never leak');
    });

    // TEST 34: Foto hasil yang sama dikirim oleh serializeTrackingReport()
    await runTest('34. Internal /api/media/med-... resolvedPhotoUrl on selesai report is emitted cleanly by serializeTrackingReport()', () => {
      const dto = serializeTrackingReport({
        id: 'CPT-2026-902',
        title: 'Perbaikan PJU Selesai',
        description: 'Lampu PJU telah menyala kembali.',
        category: 'infrastruktur_fasilitas',
        status: 'selesai',
        kelurahan: 'Sawah',
        locationName: 'Jl. Cendrawasih Raya',
        coordinates: { lat: -6.292, lng: 106.7323 },
        isAnonymous: true,
        photoUrl: '/api/media/med-before-902',
        photos: [{ id: 'ph-2', url: '/api/media/med-before-902', uploadedAt: 'now' }],
        resolvedPhotoUrl: '/api/media/med-after-902?t=tracking-tok',
        createdAt: 'now',
        updatedAt: 'now',
        upvotes: 2,
        timeline: [
          {
            id: 't-done-902',
            status: 'selesai',
            title: 'Selesai Ditangani',
            description: 'Lampu PJU telah diganti.',
            timestamp: 'now',
            actor: 'Posko CiGap',
            photoUrl: '/api/media/med-after-902?t=tracking-tok',
          },
        ],
      });
      assert.equal(dto.resolvedPhotoUrl, '/api/media/med-after-902');
      assert.equal(dto.timeline[0]?.photoUrl, '/api/media/med-after-902');
      assert.ok(!JSON.stringify(dto).includes('tracking-tok'));
    });

    // TEST 35: Foto hasil /assets/images/... yang sah & normalisasi URL absolut same-origin
    await runTest('35. Valid /assets/images/... and explicit same-origin internal URLs normalize cleanly while unknown origins are rejected', () => {
      const dto = serializePublicReport(
        {
          id: 'CPT-2026-903',
          title: 'Uji Aset Lokal & Same-Origin',
          description: 'Menguji aset statis lokal dan normalisasi same-origin.',
          category: 'lingkungan',
          status: 'selesai',
          kelurahan: 'Jombang',
          locationName: 'Jl. Jombang Raya',
          coordinates: { lat: -6.2968, lng: 106.7126 },
          isAnonymous: false,
          photoUrl: '/assets/images/pothole.jpg',
          photos: [{ id: 'ph-3', url: '/assets/images/pothole.jpg', uploadedAt: 'now' }],
          resolvedPhotoUrl: 'https://cigap.example.test/api/media/med-sameorigin-903?t=stripme',
          createdAt: 'now',
          updatedAt: 'now',
          upvotes: 1,
          timeline: [],
        },
        { allowedOrigins: ['https://cigap.example.test'] }
      );
      assert.equal(dto.photoUrl, '/assets/images/pothole.jpg');
      assert.equal(
        dto.resolvedPhotoUrl,
        '/api/media/med-sameorigin-903',
        'Explicitly allowed same-origin URL must normalize to clean relative path without query'
      );

      assert.equal(
        sanitizePublicPhotoUrl('/assets/images/streetlight_pju_evidence_1789879679606.jpg'),
        '/assets/images/streetlight_pju_evidence_1789879679606.jpg'
      );
      assert.equal(
        sanitizePublicPhotoUrl('https://cigap.example.test/assets/images/pothole.jpg', {
          allowedOrigins: ['https://cigap.example.test'],
        }),
        '/assets/images/pothole.jpg'
      );
      assert.equal(
        sanitizePublicPhotoUrl('https://untrusted.example.test/api/media/med-sameorigin-903', {
          allowedOrigins: ['https://cigap.example.test'],
        }),
        undefined,
        'Unknown external origin MUST remain rejected even if path looks internal'
      );
      assert.equal(
        sanitizePublicPhotoUrl('https://cigap.example.test/api/media/med-sameorigin-903'),
        undefined,
        'Absolute URL without explicit allowedOrigins MUST remain rejected'
      );
    });

    // TEST 36: URL eksternal sembarang (termasuk Unsplash) tetap dibuang di serializer & ditolak 400 oleh API
    await runTest('36. Arbitrary external HTTPS URLs (including Unsplash presets) are stripped by serializer and rejected (400) by PATCH/PUT', async () => {
      const externalUrls = [
        'https://images.unsplash.com/photo-1515263487990-61b07816b324?auto=format&fit=crop&w=800&q=80',
        'https://evil.example.com/photo.jpg',
        'http://127.0.0.1:9999/api/media/med-ssrf-1',
        '//images.unsplash.com/photo-1515263487990-61b07816b324',
      ];
      for (const badUrl of externalUrls) {
        assert.equal(
          sanitizePublicPhotoUrl(badUrl, { allowedOrigins: [baseUrl] }),
          undefined,
          `External URL must be rejected: ${badUrl}`
        );
      }

      const patchBadRes = await fetch(`${baseUrl}/api/reports/${reportAId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          status: 'selesai',
          resolvedPhotoUrl:
            'https://images.unsplash.com/photo-1515263487990-61b07816b324?auto=format&fit=crop&w=800&q=80',
        }),
      });
      assert.equal(patchBadRes.status, 400, 'PATCH must reject external Unsplash URL with 400');

      const putBadRes = await fetch(`${baseUrl}/api/reports/${reportAId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          resolvedPhotoUrl: 'https://evil.example.com/fake-resolved.jpg',
        }),
      });
      assert.equal(putBadRes.status, 400, 'PUT must reject arbitrary external URL with 400');
    });

    // TEST 37: URL Vercel Blob langsung & S3 direct URL tetap dibuang
    await runTest('37. Direct Vercel Blob and S3 URLs are strictly stripped from public/tracking serializers', () => {
      const directStorageUrls = [
        'https://abc123.private.blob.vercel-storage.com/cigap-private/med-123.jpg',
        'https://abc123.public.blob.vercel-storage.com/cigap-private/med-123.jpg',
        'https://my-bucket.s3.ap-southeast-1.amazonaws.com/cigap/med-123.jpg',
      ];
      for (const url of directStorageUrls) {
        assert.equal(sanitizePublicPhotoUrl(url, { allowedOrigins: [baseUrl] }), undefined);
        const dto = serializePublicReport(
          {
            id: 'CPT-2026-904',
            title: 'Uji Blob Direct URL',
            description: 'Deskripsi uji.',
            category: 'lainnya',
            status: 'selesai',
            kelurahan: 'Ciputat',
            locationName: 'Jl. Uji',
            coordinates: { lat: -6.31, lng: 106.74 },
            isAnonymous: true,
            photoUrl: url,
            photos: [{ id: 'ph-blob', url, uploadedAt: 'now' }],
            resolvedPhotoUrl: url,
            createdAt: 'now',
            updatedAt: 'now',
            upvotes: 0,
            timeline: [],
          },
          { allowedOrigins: [baseUrl] }
        );
        assert.equal(dto.photoUrl, '');
        assert.equal(dto.photos.length, 0);
        assert.equal(dto.resolvedPhotoUrl, undefined);
      }
    });

    // TEST 38: data:image, javascript:, dan path traversal tetap dibuang
    await runTest('38. Raw data:image, javascript:, and path traversal URLs are strictly rejected', () => {
      const dangerousUrls = [
        VALID_1X1_PNG_DATA_URL,
        'javascript:alert(1)',
        'JAVASCRIPT:alert(document.cookie)',
        '/assets/images/../../server.ts',
        '/uploads/../../../etc/passwd',
        '/api/media/../admin/reports',
        `${baseUrl}/assets/images/../../secret.txt`,
      ];
      for (const url of dangerousUrls) {
        assert.equal(
          sanitizePublicPhotoUrl(url, { allowedOrigins: [baseUrl] }),
          undefined,
          `Dangerous URL must be rejected: ${url}`
        );
      }
    });

    // TEST 39: Upload foto hasil oleh PETUGAS_LAPANGAN hanya berhasil pada laporan yang ditugaskan (+ VERIFIKATOR ditolak)
    let reportAResolvedMediaId = '';
    let reportAResolvedUrl = '';
    await runTest('39. PETUGAS_LAPANGAN upload succeeds ONLY on assigned report (403 unassigned, 400 missing reportId) and VERIFIKATOR is 403', async () => {
      // 39a. VERIFIKATOR lacks canUploadFieldPhoto -> 403
      const verifUpload = await fetch(`${baseUrl}/api/admin/uploads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: verifCookie,
          'X-CSRF-Token': verifCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          dataUrl: VALID_1X1_PNG_DATA_URL,
          caption: 'Verifikator tidak boleh unggah',
          reportId: reportAId,
        }),
      });
      assert.equal(verifUpload.status, 403, 'VERIFIKATOR must receive 403 on POST /api/admin/uploads');

      // 39b. PETUGAS_LAPANGAN without reportId -> 400
      const fieldNoReportId = await fetch(`${baseUrl}/api/admin/uploads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fieldCookie,
          'X-CSRF-Token': fieldCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          dataUrl: VALID_1X1_PNG_DATA_URL,
          caption: 'Tanpa reportId',
        }),
      });
      assert.equal(fieldNoReportId.status, 400, 'PETUGAS_LAPANGAN upload without reportId must return 400');

      // 39c. PETUGAS_LAPANGAN targeting unassigned Report B -> 403
      const fieldUnassigned = await fetch(`${baseUrl}/api/admin/uploads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fieldCookie,
          'X-CSRF-Token': fieldCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          dataUrl: VALID_1X1_PNG_DATA_URL,
          caption: 'Laporan bukan tugas saya',
          reportId: reportBId,
        }),
      });
      assert.equal(fieldUnassigned.status, 403, 'PETUGAS_LAPANGAN upload on unassigned report must return 403');

      // 39d. PETUGAS_LAPANGAN targeting assigned Report A -> 201 with clean internal /api/media/med-... URL (no ?t=)
      const fieldAssigned = await fetch(`${baseUrl}/api/admin/uploads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fieldCookie,
          'X-CSRF-Token': fieldCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          dataUrl: VALID_1X1_PNG_DATA_URL,
          caption: 'Bukti penyelesaian petugas',
          reportId: reportAId,
        }),
      });
      assert.equal(fieldAssigned.status, 201, 'PETUGAS_LAPANGAN upload on assigned report must return 201');
      const uploadedJson = (await fieldAssigned.json()) as { id: string; url: string };
      assert.ok(uploadedJson.id.startsWith('med-'));
      assert.equal(
        uploadedJson.url,
        `/api/media/${uploadedJson.id}`,
        'Report-bound admin upload must return clean /api/media/med-... URL without ?t='
      );
      reportAResolvedMediaId = uploadedJson.id;
      reportAResolvedUrl = uploadedJson.url;
    });

    // TEST 40: Media hasil yang belum direferensikan (pre-submit) & media belum tertaut tetap 403 bagi publik
    await runTest('40. Unlinked and pre-commit unreferenced resolution media remain 403 for unauthenticated public', async () => {
      // Unlinked admin upload (by SUPER_ADMIN without reportId)
      const unlinkedAdminRes = await fetch(`${baseUrl}/api/admin/uploads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL, caption: 'Belum tertaut' }),
      });
      assert.equal(unlinkedAdminRes.status, 201);
      const unlinkedAdminJson = (await unlinkedAdminRes.json()) as { id: string };

      const publicUnlinkedFetch = await fetch(`${baseUrl}/api/media/${unlinkedAdminJson.id}`);
      assert.equal(publicUnlinkedFetch.status, 403, 'Unlinked resolution photo without token must return 403');

      // Pre-commit bound resolution photo (reportId=reportAId, NOT yet referenced on reportA.resolvedPhotoUrl)
      const publicPreCommitFetch = await fetch(`${baseUrl}/api/media/${reportAResolvedMediaId}`);
      assert.equal(
        publicPreCommitFetch.status,
        403,
        'Resolution photo bound to reportId but not yet committed to report must return 403 to public'
      );

      // Assigned field officer CAN still preview their uploaded photo using staff session cookie
      const staffPreviewFetch = await fetch(`${baseUrl}/api/media/${reportAResolvedMediaId}`, {
        headers: { Cookie: fieldCookie },
      });
      assert.equal(staffPreviewFetch.status, 200, 'Assigned field officer can preview uploaded resolution photo');
    });

    // TEST 41: Media hasil yang terhubung pada laporan selesai dapat diakses publik melalui /api/media/:mediaId & tampil di semua endpoint publik
    let publicReportAFetched: ReportItem | null = null;
    await runTest('41. Committed resolution photo on selesai report is served (200 no-store) via /api/media/:mediaId and returned by public & tracking APIs', async () => {
      // Field officer completes assigned Report A with uploaded resolution photo
      const completeRes = await fetch(`${baseUrl}/api/reports/${reportAId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fieldCookie,
          'X-CSRF-Token': fieldCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          status: 'selesai',
          publicStatusNote: 'Pengaspalan ulang selesai dikerjakan.',
          resolvedPhotoUrl: reportAResolvedUrl,
        }),
      });
      assert.equal(completeRes.status, 200);

      // 41a. Public GET /api/media/:mediaId returns 200 with strict no-store headers
      const publicMediaRes = await fetch(`${baseUrl}/api/media/${reportAResolvedMediaId}`);
      assert.equal(publicMediaRes.status, 200, 'Committed resolution photo on selesai report must be accessible publicly');
      assertStrictNoStoreMediaHeaders(publicMediaRes, 'Test 41 public resolution photo');

      // 41b. GET /api/reports includes resolvedPhotoUrl for Report A
      const listRes = await fetch(`${baseUrl}/api/reports`);
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as { reports: Array<Record<string, unknown>> };
      const foundA = listJson.reports.find((r) => r.id === reportAId);
      assert.ok(foundA, 'Report A must exist in GET /api/reports');
      assert.equal(foundA.resolvedPhotoUrl, reportAResolvedUrl);
      assertNoForbiddenPublicKeys(foundA, 'GET /api/reports Report A');

      // 41c. GET /api/reports/:id includes resolvedPhotoUrl for Report A
      const detailRes = await fetch(`${baseUrl}/api/reports/${reportAId}`);
      assert.equal(detailRes.status, 200);
      const detailJson = (await detailRes.json()) as { report: Record<string, unknown> };
      assert.equal(detailJson.report.resolvedPhotoUrl, reportAResolvedUrl);
      assertNoForbiddenPublicKeys(detailJson.report, 'GET /api/reports/:id Report A');
      publicReportAFetched = detailJson.report as unknown as ReportItem;

      // 41d. GET /api/tracking/lookup includes resolvedPhotoUrl for Report A
      const trackRes = await fetch(
        `${baseUrl}/api/tracking/lookup?ticket=${encodeURIComponent(reportAId)}&token=${encodeURIComponent(reportAToken)}`
      );
      assert.equal(trackRes.status, 200);
      const trackJson = (await trackRes.json()) as { report: Record<string, unknown> };
      assert.equal(trackJson.report.resolvedPhotoUrl, reportAResolvedUrl);
      assertNoForbiddenPublicKeys(trackJson.report, 'GET /api/tracking/lookup Report A');
    });

    // TEST 42: Media hasil pada laporan yang ditolak/karantina tetap 403 & tidak muncul di serializer
    await runTest('42. Resolution photo on rejected/quarantined report returns 403 publicly and is stripped from serializers', async () => {
      const beforeRejectPhoto = await uploadImage();
      const createRejRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Laporan uji tolak dengan foto hasil',
          description: 'Laporan uji untuk memastikan foto hasil pada laporan ditolak tetap diblokir 403.',
          category: 'lainnya',
          kelurahan: 'Ciputat',
          locationName: 'Jl. Uji Tolak Ciputat',
          coordinates: { lat: -6.311, lng: 106.747 },
          isAnonymous: true,
          identityMode: 'fully_anonymous',
          photoUrl: beforeRejectPhoto.url,
          photos: [{ id: beforeRejectPhoto.id, url: beforeRejectPhoto.url }],
        }),
      });
      assert.equal(createRejRes.status, 201);
      const createdRej = (await createRejRes.json()) as {
        report: { id: string };
        trackingToken: string;
      };
      const rejId = createdRej.report.id;

      // Upload a resolution photo bound to rejId, complete it, then reject/quarantine it
      const rejResolvedUp = await fetch(`${baseUrl}/api/admin/uploads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          dataUrl: VALID_1X1_PNG_DATA_URL,
          caption: 'Foto hasil sementara',
          reportId: rejId,
        }),
      });
      assert.equal(rejResolvedUp.status, 201);
      const rejResolvedJson = (await rejResolvedUp.json()) as { id: string; url: string };

      const rejectRes = await fetch(`${baseUrl}/api/reports/${rejId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          status: 'ditolak',
          rejectionReason: 'Laporan tidak valid saat audit ulang.',
          resolvedPhotoUrl: rejResolvedJson.url,
        }),
      });
      assert.equal(rejectRes.status, 200);

      // Public media fetch MUST be 403
      const pubRejMediaRes = await fetch(`${baseUrl}/api/media/${rejResolvedJson.id}`);
      assert.equal(pubRejMediaRes.status, 403, 'Resolution photo on rejected report must return 403');

      // Tracking lookup for rejected report MUST hide resolvedPhotoUrl
      const rejTrackRes = await fetch(
        `${baseUrl}/api/tracking/lookup?ticket=${encodeURIComponent(rejId)}&token=${encodeURIComponent(createdRej.trackingToken)}`
      );
      assert.equal(rejTrackRes.status, 200);
      const rejTrackJson = (await rejTrackRes.json()) as { report: Record<string, unknown> };
      assert.equal(rejTrackJson.report.resolvedPhotoUrl, undefined, 'Rejected tracking response must hide resolvedPhotoUrl');
    });

    // TEST 43: Foto tidak bocor ke laporan warga lain (cross-report isolation pada PATCH, PUT, dan GET)
    await runTest('43. Cross-report media isolation blocks attaching Report A resolution photo to Report B and keeps Report B clean', async () => {
      // Attempt to attach Report A's resolution photo to Report B via PATCH -> 403
      const hijackPatch = await fetch(`${baseUrl}/api/reports/${reportBId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          status: 'selesai',
          resolvedPhotoUrl: reportAResolvedUrl,
        }),
      });
      assert.equal(hijackPatch.status, 403, 'PATCH must reject attaching Report A media to Report B with 403');

      // Attempt to attach Report A's resolution photo to Report B via PUT -> 403
      const hijackPut = await fetch(`${baseUrl}/api/reports/${reportBId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          resolvedPhotoUrl: reportAResolvedUrl,
        }),
      });
      assert.equal(hijackPut.status, 403, 'PUT must reject attaching Report A media to Report B with 403');

      // Verify Report B public response has NO resolvedPhotoUrl from Report A
      const reportBRes = await fetch(`${baseUrl}/api/reports/${reportBId}`);
      assert.equal(reportBRes.status, 200);
      const reportBJson = (await reportBRes.json()) as { report: Record<string, unknown> };
      assert.equal(reportBJson.report.resolvedPhotoUrl, undefined, 'Report B must NOT contain Report A resolution photo');
      assert.ok(!JSON.stringify(reportBJson.report).includes(reportAResolvedMediaId));
    });

    // TEST 44: Mode Warga (ReportTrackingView) merender SEBELUM & SESUDAH saat resolvedPhotoUrl tersedia, fallback jujur bila belum ada, dan menyembunyikan untuk ditolak
    await runTest('44. ReportTrackingView renders SEBELUM & SESUDAH comparison when resolvedPhotoUrl is present, honest fallback when absent, and hides media for ditolak', () => {
      assert.ok(publicReportAFetched, 'Public Report A payload from API must be available');

      // 44a. With resolvedPhotoUrl from public API -> renders BeforeAfterComparison with SEBELUM PERBAIKAN & SESUDAH PERBAIKAN
      const htmlWithAfter = renderToStaticMarkup(
        React.createElement(ReportTrackingView, {
          reports: [publicReportAFetched!],
          notifications: [],
          onUpvoteReport: () => {},
          onSubmitFeedback: () => {},
          onOpenCreateReport: () => {},
          selectedReportId: publicReportAFetched!.id,
        })
      );
      assert.ok(htmlWithAfter.includes('SEBELUM PERBAIKAN'), 'Mode Warga must render SEBELUM PERBAIKAN label');
      assert.ok(htmlWithAfter.includes('SESUDAH PERBAIKAN'), 'Mode Warga must render SESUDAH PERBAIKAN label');
      assert.ok(
        htmlWithAfter.includes(`/api/media/${beforePhotoA.id}`),
        'Mode Warga must render initial citizen evidence photo on before side'
      );
      assert.ok(
        htmlWithAfter.includes(reportAResolvedUrl),
        'Mode Warga must render official resolvedPhotoUrl on after side'
      );

      // 44b. Selesai WITHOUT resolvedPhotoUrl -> honest fallback, does NOT pretend completion photo exists
      const selesaiNoPhoto: ReportItem = {
        ...publicReportAFetched!,
        resolvedPhotoUrl: undefined,
      };
      const htmlWithoutAfter = renderToStaticMarkup(
        React.createElement(ReportTrackingView, {
          reports: [selesaiNoPhoto],
          notifications: [],
          onUpvoteReport: () => {},
          onSubmitFeedback: () => {},
          onOpenCreateReport: () => {},
          selectedReportId: selesaiNoPhoto.id,
        })
      );
      assert.ok(
        htmlWithoutAfter.includes('Foto Hasil Penyelesaian Belum Tersedia'),
        'Selesai without resolvedPhotoUrl must display honest missing-photo fallback'
      );
      assert.ok(
        !htmlWithoutAfter.includes('SESUDAH PERBAIKAN'),
        'Must not render BeforeAfterComparison when resolvedPhotoUrl is missing'
      );

      // 44c. Rejected report -> NEVER renders before or after photos even if passed defensively
      const rejectedDefensive: ReportItem = {
        ...publicReportAFetched!,
        status: 'ditolak',
      };
      const htmlRejected = renderToStaticMarkup(
        React.createElement(ReportTrackingView, {
          reports: [rejectedDefensive],
          notifications: [],
          onUpvoteReport: () => {},
          onSubmitFeedback: () => {},
          onOpenCreateReport: () => {},
          selectedReportId: rejectedDefensive.id,
        })
      );
      assert.ok(
        !htmlRejected.includes(reportAResolvedUrl),
        'Rejected report must NEVER render resolvedPhotoUrl in ReportTrackingView'
      );
      assert.ok(
        !htmlRejected.includes('SESUDAH PERBAIKAN'),
        'Rejected report must NEVER render BeforeAfterComparison'
      );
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
