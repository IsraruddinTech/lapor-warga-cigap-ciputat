#!/usr/bin/env tsx
/**
 * CiGap — Modul B Anti-Fraud Test Suite: Smart Duplicate Detection & Non-Destructive Relations
 *
 * 100% isolated unit & HTTP tests:
 * - Zero connections to Neon Production, Neon Staging, or external APIs.
 * - Verifies deterministic scoring, 250m radius, no auto-delete/auto-merge/token mutation/upvotes,
 *   RBAC enforcement on /api/admin/reports/:id/relations, and clean public DTO boundaries.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { analyzeReportDuplicates } from '../server/duplicateDetector.ts';
import type { StoredReportItem } from '../server/reportSerializers.ts';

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

function makeMockStoredReport(overrides: Partial<StoredReportItem>): StoredReportItem {
  const nowIso = new Date().toISOString();
  return {
    id: 'CPT-2026-001',
    title: 'Jalan berlubang parah depan Pasar Ciputat',
    description: 'Aspal jalan berlubang cukup dalam depan pasar ciputat membahayakan pengendara motor.',
    category: 'jalan_rusak',
    subtype: 'Aspal Berlubang',
    status: 'diterima',
    kelurahan: 'Ciputat',
    locationName: 'Jl. H. Usman Pasar Ciputat',
    coordinates: { lat: -6.3145, lng: 106.7472 },
    reporterName: 'Warga Ciputat',
    isAnonymous: false,
    photoUrl: '',
    photos: [],
    createdAt: '01/04/2026, 10:00 WIB',
    createdAtIso: nowIso,
    updatedAt: '01/04/2026, 10:00 WIB',
    upvotes: 1,
    timeline: [],
    ...overrides,
  };
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP MODUL B — SMART DUPLICATE DETECTION & RELATIONS TEST SUITE');
  console.log('==============================================================');

  const legacyDbPath = path.resolve(process.cwd(), 'data', 'cigap-db.json');
  const legacyDbExisted = fs.existsSync(legacyDbPath);
  const legacyDbHashBefore = legacyDbExisted ? sha256File(legacyDbPath) : null;

  // =========================================================================
  // 1. UNIT TESTS: analyzeReportDuplicates
  // =========================================================================
  await runTest('1. Lokasi <250m + kategori sama + judul/deskripsi/kata kunci mirip -> high', () => {
    const base = makeMockStoredReport({ id: 'CPT-2026-101' });
    const result = analyzeReportDuplicates({
      reportId: 'CPT-2026-102',
      title: 'Aspal jalan berlubang besar depan Pasar Ciputat',
      description: 'Lubang aspal jalan cukup dalam di depan pasar ciputat sering membuat motor terjatuh.',
      category: 'jalan_rusak',
      subtype: 'Aspal Berlubang',
      locationName: 'Jl. H. Usman Pasar Ciputat',
      coordinates: { lat: -6.3147, lng: 106.7473 }, // ~25m
      submittedAtIso: new Date().toISOString(),
      existingReports: [base],
    });
    assert.equal(result.radiusMeters, 250);
    assert.equal(result.candidates.length, 1);
    assert.equal(result.overallRisk, 'high');
    assert.equal(result.candidates[0].riskLevel, 'high');
    assert.equal(result.candidates[0].indicators.withinRadius250m, true);
    assert.ok(result.candidates[0].similarityScore >= 72);
    assert.ok(result.candidates[0].indicators.sharedFacilityKeywords.length >= 2);
  });

  await runTest('2. Lokasi <250m + kategori sama tetapi objek/konten berbeda -> ditahan ke medium (<=62)', () => {
    const base = makeMockStoredReport({
      id: 'CPT-2026-103',
      title: 'Rambu lalu lintas miring hampir roboh di persimpangan',
      description: 'Tiang besi rambu belok kiri di persimpangan bengkok setelah terserempet truk.',
      category: 'jalan_rusak',
      subtype: 'Marka / Rambu',
    });
    const result = analyzeReportDuplicates({
      reportId: 'CPT-2026-104',
      title: 'Trotoar paving block ambles di gang perkampungan',
      description: 'Penutup trotoar pejalan kaki amblas sehingga air tergenang ketika hujan deras.',
      category: 'jalan_rusak',
      subtype: 'Trotoar',
      locationName: 'Gang Melati Ciputat',
      coordinates: { lat: -6.3149, lng: 106.7474 }, // ~49m
      submittedAtIso: new Date().toISOString(),
      existingReports: [base],
    });
    assert.equal(result.candidates.length, 1);
    assert.ok(result.candidates[0].similarityScore <= 62, `Score was ${result.candidates[0].similarityScore}`);
    assert.equal(result.overallRisk, 'medium');
  });

  await runTest('3. Jarak >500m, kategori beda rumpun, selesai, dan ditolak -> skor rendah/dikecualikan', () => {
    const farReport = makeMockStoredReport({
      id: 'CPT-2026-201',
      coordinates: { lat: -6.302, lng: 106.762 }, // > 1.5 km
    });
    const diffFamily = makeMockStoredReport({
      id: 'CPT-2026-202',
      title: 'Lampu PJU padam total sepanjang jalan',
      description: 'Tiang lampu penerangan jalan mati sudah tiga malam gelap gulita.',
      category: 'lampu_mati',
      coordinates: { lat: -6.31455, lng: 106.74725 },
    });
    const completedSame = makeMockStoredReport({
      id: 'CPT-2026-203',
      status: 'selesai',
    });
    const rejectedSame = makeMockStoredReport({
      id: 'CPT-2026-204',
      status: 'ditolak',
    });

    const result = analyzeReportDuplicates({
      reportId: 'CPT-2026-205',
      title: 'Jalan berlubang parah depan Pasar Ciputat',
      description: 'Aspal jalan berlubang cukup dalam depan pasar ciputat membahayakan pengendara motor.',
      category: 'jalan_rusak',
      locationName: 'Jl. H. Usman Pasar Ciputat',
      coordinates: { lat: -6.3145, lng: 106.7472 },
      submittedAtIso: new Date().toISOString(),
      existingReports: [farReport, diffFamily, completedSame, rejectedSame],
    });

    assert.ok(!result.candidates.some((c) => c.candidateReportId === 'CPT-2026-201'), 'Far >500m must be excluded');
    assert.ok(!result.candidates.some((c) => c.candidateReportId === 'CPT-2026-204'), 'Rejected report must be excluded');
    const diffEntry = result.candidates.find((c) => c.candidateReportId === 'CPT-2026-202');
    if (diffEntry) {
      assert.equal(diffEntry.riskLevel, 'low');
    }
    const completedEntry = result.candidates.find((c) => c.candidateReportId === 'CPT-2026-203');
    assert.ok(completedEntry);
    assert.equal(completedEntry.indicators.candidateCompleted, true);
    assert.ok(completedEntry.similarityScore <= 60);
  });

  // =========================================================================
  // 2. HTTP END-TO-END TESTS: Non-destructive duplicate handling & RBAC
  // =========================================================================
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-antifraud-dup-'));
  const superAdminUsername = 'superadmin.dup';
  const superAdminPassword = 'SuperDupPassword!2026';

  await withIsolatedEnv(
    {
      CIGAP_DATA_DIR: tmpDataDir,
      CIGAP_STORAGE_DRIVER: 'json',
      CIGAP_MEDIA_DRIVER: 'local_disk',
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

        const loginAs = async (body: Record<string, string>) => {
          const res = await fetch(`${baseUrl}/api/admin/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify(body),
          });
          assert.equal(res.status, 200);
          const json = (await res.json()) as { csrfToken: string };
          const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
          return { cookie, csrfToken: json.csrfToken };
        };

        const bootRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            username: superAdminUsername,
            fullName: 'Super Admin Duplikat',
            password: superAdminPassword,
            department: 'Posko Kecamatan Ciputat',
          }),
        });
        assert.equal(bootRes.status, 201);

        const superAdmin = await loginAs({
          username: superAdminUsername,
          password: superAdminPassword,
        });

        // Create VERIFIKATOR and PETUGAS_LAPANGAN staff accounts
        for (const staff of [
          { username: 'verifikator.uji', fullName: 'Verifikator Uji', role: 'VERIFIKATOR', password: 'PasswordUji123!' },
          { username: 'lapangan.uji', fullName: 'Petugas Lapangan Uji', role: 'PETUGAS_LAPANGAN', password: 'PasswordUji123!' },
        ]) {
          const createStaffRes = await fetch(`${baseUrl}/api/admin/staff`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: superAdmin.cookie,
              'X-CSRF-Token': superAdmin.csrfToken,
            },
            body: JSON.stringify(staff),
          });
          assert.equal(createStaffRes.status, 201);
        }

        const verifikator = await loginAs({ username: 'verifikator.uji', password: 'PasswordUji123!' });
        const petugasLapangan = await loginAs({ username: 'lapangan.uji', password: 'PasswordUji123!' });

        // Submit 3 citizen reports at same/near Ciputat coordinates
        const submitReport = async (payload: { title: string; description: string; lat: number; lng: number }) => {
          const res = await fetch(`${baseUrl}/api/reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              title: payload.title,
              description: payload.description,
              category: 'jalan_rusak',
              subtype: 'Aspal Berlubang',
              kelurahan: 'Ciputat',
              locationName: 'Jl. H. Usman Pasar Ciputat',
              coordinates: { lat: payload.lat, lng: payload.lng },
              identityMode: 'fully_anonymous',
              isAnonymous: true,
            }),
          });
          assert.equal(res.status, 201);
          return (await res.json()) as {
            report: { id: string; upvotes: number; timeline: unknown[] };
            trackingToken: string;
          };
        };

        const repA = await submitReport({
          title: 'Jalan berlubang dalam depan Pasar Ciputat',
          description: 'Aspal jalan berlubang cukup besar depan pasar ciputat membuat motor hampir jatuh.',
          lat: -6.3145,
          lng: 106.7472,
        });
        const repB = await submitReport({
          title: 'Lubang aspal jalan besar depan Pasar Ciputat',
          description: 'Aspal jalan berlubang parah di depan pasar ciputat membahayakan pengendara motor.',
          lat: -6.3147,
          lng: 106.7473,
        });
        const repC = await submitReport({
          title: 'Kondisi jalan berlubang depan gerbang Pasar Ciputat',
          description: 'Banyak kendaraan oleng karena lubang aspal di jalan depan pasar ciputat.',
          lat: -6.3146,
          lng: 106.74725,
        });

        await runTest('4. Kedua laporan tetap punya tiket terpisah, token terpisah, timeline utuh, & upvotes=1', async () => {
          assert.notEqual(repA.report.id, repB.report.id);
          assert.notEqual(repA.trackingToken, repB.trackingToken);
          assert.equal(repA.report.upvotes, 1);
          assert.equal(repB.report.upvotes, 1);
          assert.ok(repA.report.timeline.length >= 1);
          assert.ok(repB.report.timeline.length >= 1);

          // Check staff endpoint sees duplicateAnalysis on repB
          const staffRepBRes = await fetch(`${baseUrl}/api/admin/reports/${repB.report.id}`, {
            headers: { Cookie: verifikator.cookie },
          });
          assert.equal(staffRepBRes.status, 200);
          const staffRepB = (await staffRepBRes.json()) as {
            report: {
              duplicateAnalysis?: {
                overallRisk: string;
                candidates: Array<{ candidateReportId: string }>;
              };
            };
          };
          assert.equal(staffRepB.report.duplicateAnalysis?.overallRisk, 'high');
          assert.ok(
            staffRepB.report.duplicateAnalysis?.candidates.some(
              (c) => c.candidateReportId === repA.report.id
            )
          );
        });

        await runTest('5. Public GET /api/reports, /api/reports/:id, & /api/tracking/lookup tidak membocorkan data internal', async () => {
          const listRes = await fetch(`${baseUrl}/api/reports`);
          assert.equal(listRes.status, 200);
          const listJson = (await listRes.json()) as {
            reports: Array<Record<string, unknown>>;
          };
          const pubB = listJson.reports.find((r) => r.id === repB.report.id);
          assert.ok(pubB);
          assert.equal('duplicateAnalysis' in pubB, false);
          assert.equal('photoValidationSummary' in pubB, false);
          assert.equal('internalNotes' in pubB, false);

          const trackRes = await fetch(
            `${baseUrl}/api/tracking/lookup?ticket=${encodeURIComponent(repB.report.id)}&token=${encodeURIComponent(repB.trackingToken)}`
          );
          assert.equal(trackRes.status, 200);
          const trackJson = (await trackRes.json()) as { report: Record<string, unknown> };
          assert.equal('duplicateAnalysis' in trackJson.report, false);
          assert.equal('photoValidationSummary' in trackJson.report, false);
        });

        await runTest('6. RBAC & aksi relasi admin: PETUGAS_LAPANGAN -> 403, VERIFIKATOR berhasil mark/confirm/cycle-409/unlink/not-duplicate', async () => {
          // PETUGAS_LAPANGAN forbidden
          const deniedRes = await fetch(`${baseUrl}/api/admin/reports/${repB.report.id}/relations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: petugasLapangan.cookie,
              'X-CSRF-Token': petugasLapangan.csrfToken,
            },
            body: JSON.stringify({ action: 'mark_related', relatedReportId: repA.report.id }),
          });
          assert.equal(deniedRes.status, 403);

          // VERIFIKATOR mark_related
          const markRes = await fetch(`${baseUrl}/api/admin/reports/${repB.report.id}/relations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: verifikator.cookie,
              'X-CSRF-Token': verifikator.csrfToken,
            },
            body: JSON.stringify({
              action: 'mark_related',
              relatedReportId: repA.report.id,
              reason: 'Lokasi berdekatan di Pasar Ciputat',
            }),
          });
          assert.equal(markRes.status, 200);
          const markJson = (await markRes.json()) as {
            report: { reportRelation?: { relationStatus: string } };
          };
          assert.equal(markJson.report.reportRelation?.relationStatus, 'related_pending');

          // VERIFIKATOR confirm_supporting (repA primary, repB supporting)
          const confirmRes = await fetch(`${baseUrl}/api/admin/reports/${repB.report.id}/relations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: verifikator.cookie,
              'X-CSRF-Token': verifikator.csrfToken,
            },
            body: JSON.stringify({
              action: 'confirm_supporting',
              relatedReportId: repA.report.id,
              primaryReportId: repA.report.id,
              reason: 'Konfirmasi tiket utama Pasar Ciputat',
            }),
          });
          assert.equal(confirmRes.status, 200);

          // Public report A shows supportingReportCount: 1, repB shows primaryReportId: repA
          const pubARes = await fetch(`${baseUrl}/api/reports/${repA.report.id}`);
          const pubBRes = await fetch(`${baseUrl}/api/reports/${repB.report.id}`);
          assert.equal(pubARes.status, 200);
          assert.equal(pubBRes.status, 200);
          const pubAJson = (await pubARes.json()) as {
            report: { supportingReportCount?: number; primaryReportId?: string | null };
          };
          const pubBJson = (await pubBRes.json()) as {
            report: { supportingReportCount?: number; primaryReportId?: string | null };
          };
          assert.equal(pubAJson.report.supportingReportCount, 1);
          assert.equal(pubBJson.report.primaryReportId, repA.report.id);

          // Both tracking tokens continue to work independently!
          for (const item of [repA, repB]) {
            const tr = await fetch(
              `${baseUrl}/api/tracking/lookup?ticket=${encodeURIComponent(item.report.id)}&token=${encodeURIComponent(item.trackingToken)}`
            );
            assert.equal(tr.status, 200);
          }

          // Cycle conflict: trying to make repB primary of repC while repB is supporting repA -> 409
          const cycleRes = await fetch(`${baseUrl}/api/admin/reports/${repC.report.id}/relations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: verifikator.cookie,
              'X-CSRF-Token': verifikator.csrfToken,
            },
            body: JSON.stringify({
              action: 'confirm_supporting',
              relatedReportId: repB.report.id,
              primaryReportId: repB.report.id,
            }),
          });
          assert.equal(cycleRes.status, 409);

          // Unlink relation
          const unlinkRes = await fetch(`${baseUrl}/api/admin/reports/${repB.report.id}/relations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: verifikator.cookie,
              'X-CSRF-Token': verifikator.csrfToken,
            },
            body: JSON.stringify({
              action: 'unlink_relation',
              relatedReportId: repA.report.id,
              reason: 'Batalkan relasi uji',
            }),
          });
          assert.equal(unlinkRes.status, 200);
          const pubAAfter = (await (await fetch(`${baseUrl}/api/reports/${repA.report.id}`)).json()) as {
            report: { supportingReportCount?: number };
          };
          assert.equal(pubAAfter.report.supportingReportCount ?? 0, 0);

          // Mark not duplicate
          const notDupRes = await fetch(`${baseUrl}/api/admin/reports/${repB.report.id}/relations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: verifikator.cookie,
              'X-CSRF-Token': verifikator.csrfToken,
            },
            body: JSON.stringify({
              action: 'mark_not_duplicate',
              relatedReportId: repA.report.id,
              reason: 'Beda segmen jalan setelah pengecekan',
            }),
          });
          assert.equal(notDupRes.status, 200);
          const notDupJson = (await notDupRes.json()) as {
            report: { duplicateAnalysis?: { candidates: Array<{ candidateReportId: string; reviewStatus?: string }> } };
          };
          const candA = notDupJson.report.duplicateAnalysis?.candidates.find(
            (c) => c.candidateReportId === repA.report.id
          );
          assert.equal(candA?.reviewStatus, 'not_duplicate');
        });
      } finally {
        if (server) {
          await new Promise<void>((resolve) => server!.close(() => resolve()));
        }
        fs.rmSync(tmpDataDir, { recursive: true, force: true });
      }
    }
  );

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
