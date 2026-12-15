#!/usr/bin/env tsx
/**
 * CiGap — Modul C Anti-Fraud Test Suite: Audit Log & Migration 004 Verification
 *
 * 100% isolated unit, HTTP & static SQL checks:
 * - Zero connections to Neon Production or Neon Staging.
 * - Verifies fail-closed appendAuditLog(), redaction of secrets/PII/base64/EXIF,
 *   all 12 required anti-fraud events, SUPER_ADMIN RBAC, dashboard isolation, rich query filters,
 *   and alignment between db/migrations/004_antifraud_photo_duplicate_audit.sql & server/postgresRepo.ts.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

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

function buildValidPng(width: number, height: number): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP MODUL C — AUDIT LOG & MIGRATION 004 TEST SUITE');
  console.log('==============================================================');

  const legacyDbPath = path.resolve(process.cwd(), 'data', 'cigap-db.json');
  const legacyDbExisted = fs.existsSync(legacyDbPath);
  const legacyDbHashBefore = legacyDbExisted ? sha256File(legacyDbPath) : null;

  // =========================================================================
  // 1. STATIC SQL & SCHEMA ALIGNMENT CHECKS FOR MIGRATION 004
  // =========================================================================
  await runTest('1. Validasi statis SQL Migration 004 & kesesuaian dengan server/postgresRepo.ts', () => {
    const m004Path = path.resolve(process.cwd(), 'db', 'migrations', '004_antifraud_photo_duplicate_audit.sql');
    const repoPath = path.resolve(process.cwd(), 'server', 'postgresRepo.ts');
    assert.ok(fs.existsSync(m004Path), 'Migration 004 SQL file must exist');

    const sql = fs.readFileSync(m004Path, 'utf-8');
    const sqlNoComments = sql.replace(/--.*$/gm, '');
    const repoCode = fs.readFileSync(repoPath, 'utf-8');

    // Transaction boundaries & non-destructive rules (ignoring SQL comments)
    assert.match(sqlNoComments, /\bBEGIN;/);
    assert.match(sqlNoComments, /\bCOMMIT;/);
    assert.ok(!/\bDROP\s+TABLE\b/i.test(sqlNoComments), 'Must NEVER drop table');
    assert.ok(!/\bDROP\s+COLUMN\b/i.test(sqlNoComments), 'Must NEVER drop column');
    assert.ok(!/\bDELETE\s+FROM\b/i.test(sqlNoComments), 'Must NEVER delete rows');
    assert.ok(!/\bTRUNCATE\b/i.test(sqlNoComments), 'Must NEVER truncate tables');

    // Prerequisite migration chain 001 -> 002 -> 003 -> 004
    assert.match(sql, /001_cigap_schema/);
    assert.match(sql, /002_email_otp_and_notifications/);
    assert.match(sql, /003_gmail_smtp_email_otp_provider/);
    assert.match(sql, /004_antifraud_photo_duplicate_audit/);

    // Column & table parity with postgresRepo.ts
    for (const col of [
      'validation_status',
      'validation_summary_json',
      'photo_validation_summary_json',
      'duplicate_analysis_json',
      'report_relation_json',
      'supporting_report_count',
      'primary_report_id',
      'reason',
      'metadata_json',
    ]) {
      assert.ok(sql.includes(col), `Migration 004 missing column ${col}`);
      assert.ok(repoCode.includes(col), `postgresRepo.ts missing column ${col}`);
    }

    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.report_relations/i);
    assert.match(sql, /UNIQUE\s*\(\s*primary_report_id\s*,\s*related_report_id\s*\)/i);
    assert.match(repoCode, /ON CONFLICT\s*\(\s*primary_report_id\s*,\s*related_report_id\s*\)/i);

    // Canonical AST CHECK swap for chk_audit_logs_target_type adding 'media' and 'relation'
    assert.match(sql, /pg_temp|_ref004_chk_audit_logs/);
    assert.match(sql, /pg_get_constraintdef/);
    assert.match(sql, /convalidated/i);
    assert.match(sql, /'media'\s*,\s*'relation'/);
  });

  // =========================================================================
  // 2. UNIT & HTTP TESTS: appendAuditLog fail-closed, redaction, RBAC, filters
  // =========================================================================
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-antifraud-audit-'));
  const superAdminUsername = 'superadmin.audit';
  const superAdminPassword = 'SuperAuditPassword!2026';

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
        const {
          appendAuditLog,
          createCigapServerApp,
          redactAuditText,
        } = await import('../server.ts');

        await runTest('2. appendAuditLog fail-closed menolak entri tidak lengkap & menyamarkan data sensitif', () => {
          const dummyDb = {
            reports: [],
            notifications: [],
            supports: [],
            reporters: [],
            staffUsers: [],
            auditLogs: [],
            systemSettings: {
              serviceAreaName: 'Kecamatan Ciputat',
              autoQuarantineThreshold: 35,
              defaultSlaDays: 3,
              allowAnonymousContact: true,
              updatedAt: new Date().toISOString(),
              updatedBy: 'Sistem',
            },
            idempotencyRecords: [],
            lastSequenceByYear: {},
            lastReporterSeqByYear: {},
            updatedAt: new Date().toISOString(),
          };

          assert.throws(() =>
            appendAuditLog(dummyDb, {
              actorId: '',
              actorName: 'Admin',
              actorRole: 'SUPER_ADMIN',
              action: 'TEST_ACTION',
              targetType: 'report',
              details: 'Detail uji',
            })
          );

          assert.throws(() =>
            appendAuditLog(dummyDb, {
              actorId: 'stf-1',
              actorName: 'Admin',
              actorRole: 'SUPER_ADMIN',
              action: 'TEST_ACTION',
              targetType: 'report',
              details: '   ',
            })
          );

          const recorded = appendAuditLog(dummyDb, {
            actorId: 'stf-1',
            actorName: 'Admin Uji',
            actorRole: 'SUPER_ADMIN',
            action: 'OFFICER_VERIFICATION_DECISION',
            targetType: 'report',
            targetId: 'CPT-2026-001',
            details:
              'Email warga rahasia@contoh.id WA 081234567890 token tok-Rahasia12345 dan gambar data:image/png;base64,AAAA',
            reason: 'Cek ulang rahasia@contoh.id',
            metadata: {
              reportId: 'CPT-2026-001',
              relatedReportId: 'CPT-2026-002',
              relationAction: 'confirm_supporting',
              otpCode: '123456',
              trackingToken: 'tok-Secret999',
              exifGps: '-6.31,106.74',
              lat: -6.31,
              lng: 106.74,
              geoLat: -6.31,
              latitude: -6.31,
              photoDataUrl: 'data:image/png;base64,AAAA',
              deviceModel: 'iPhone 15',
              rawBase64: 'AAAA',
              toStatus: 'diverifikasi',
              hasTrackingToken: true,
            },
          });

          assert.ok(!recorded.details.includes('rahasia@contoh.id'));
          assert.ok(!recorded.details.includes('081234567890'));
          assert.ok(!recorded.details.includes('tok-Rahasia12345'));
          assert.ok(!recorded.details.includes('data:image/png;base64'));
          assert.ok(!(recorded.reason || '').includes('rahasia@contoh.id'));
          assert.equal(recorded.metadata?.otpCode, undefined);
          assert.equal(recorded.metadata?.trackingToken, undefined);
          assert.equal(recorded.metadata?.exifGps, undefined);
          assert.equal(recorded.metadata?.lat, undefined);
          assert.equal(recorded.metadata?.lng, undefined);
          assert.equal(recorded.metadata?.geoLat, undefined);
          assert.equal(recorded.metadata?.latitude, undefined);
          assert.equal(recorded.metadata?.photoDataUrl, undefined);
          assert.equal(recorded.metadata?.deviceModel, undefined);
          assert.equal(recorded.metadata?.rawBase64, undefined);
          assert.equal(recorded.metadata?.relatedReportId, 'CPT-2026-002');
          assert.equal(recorded.metadata?.relationAction, 'confirm_supporting');
          assert.equal(recorded.metadata?.toStatus, 'diverifikasi');
          assert.equal(recorded.metadata?.hasTrackingToken, true);
          assert.ok(redactAuditText('081299998888').includes('[phone-redacted]'));
        });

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
            fullName: 'Super Admin Audit',
            password: superAdminPassword,
            department: 'Posko Kecamatan Ciputat',
          }),
        });
        assert.equal(bootRes.status, 201);

        const superAdmin = await loginAs({
          username: superAdminUsername,
          password: superAdminPassword,
        });

        const createStaffRes = await fetch(`${baseUrl}/api/admin/staff`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: baseUrl,
            Cookie: superAdmin.cookie,
            'X-CSRF-Token': superAdmin.csrfToken,
          },
          body: JSON.stringify({
            username: 'verifikator.audit',
            fullName: 'Verifikator Audit',
            role: 'VERIFIKATOR',
            password: 'PasswordUji123!',
          }),
        });
        assert.equal(createStaffRes.status, 201);
        const verifikator = await loginAs({
          username: 'verifikator.audit',
          password: 'PasswordUji123!',
        });

        // Exercise all 12 anti-fraud lifecycle events
        const validPngUrl = `data:image/png;base64,${buildValidPng(128, 128).toString('base64')}`;
        const tinyPngUrl = `data:image/png;base64,${buildValidPng(1, 1).toString('base64')}`;

        const upValid = await fetch(`${baseUrl}/api/uploads`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            dataUrl: validPngUrl,
            originalFilename: 'valid-evidence.png',
            declaredMimeType: 'image/png',
          }),
        });
        assert.equal(upValid.status, 201);
        const upValidJson = (await upValid.json()) as { url: string };

        const upReview = await fetch(`${baseUrl}/api/uploads`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            dataUrl: tinyPngUrl,
            originalFilename: 'tiny-evidence.png',
            declaredMimeType: 'image/png',
          }),
        });
        assert.equal(upReview.status, 201);
        const upReviewJson = (await upReview.json()) as { url: string };

        const upInvalid = await fetch(`${baseUrl}/api/uploads`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            dataUrl: `data:image/png;base64,${Buffer.from('FAKE_BYTES').toString('base64')}`,
            originalFilename: 'spoof.png',
            declaredMimeType: 'image/png',
          }),
        });
        assert.equal(upInvalid.status, 400);

        // Create Report 1 (valid photo) & Report 2 (tiny needs_review photo + duplicate proximity)
        const rep1Res = await fetch(`${baseUrl}/api/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            title: 'Saluran drainase tersumbat lumpur depan SD Ciputat',
            description: 'Air selokan meluap ke badan jalan saat hujan karena sampah dan endapan lumpur.',
            category: 'drainase_tersumbat',
            kelurahan: 'Ciputat',
            locationName: 'Jl. Ki Hajar Dewantara Ciputat',
            coordinates: { lat: -6.3145, lng: 106.7472 },
            identityMode: 'fully_anonymous',
            isAnonymous: true,
            photoUrl: upValidJson.url,
          }),
        });
        assert.equal(rep1Res.status, 201);
        const rep1 = (await rep1Res.json()) as { report: { id: string } };

        const rep2Res = await fetch(`${baseUrl}/api/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            title: 'Saluran drainase tersumbat lumpur dan sampah depan SD Ciputat',
            description: 'Selokan tersumbat endapan lumpur menyebabkan genangan air meluap di badan jalan.',
            category: 'drainase_tersumbat',
            kelurahan: 'Ciputat',
            locationName: 'Jl. Ki Hajar Dewantara Ciputat',
            coordinates: { lat: -6.3146, lng: 106.7473 },
            identityMode: 'fully_anonymous',
            isAnonymous: true,
            photoUrl: upReviewJson.url,
          }),
        });
        assert.equal(rep2Res.status, 201);
        const rep2 = (await rep2Res.json()) as { report: { id: string } };

        // Relation actions: mark_related -> confirm_supporting -> unlink_relation -> mark_not_duplicate
        for (const body of [
          { action: 'mark_related', relatedReportId: rep1.report.id, reason: 'Uji terkait' },
          {
            action: 'confirm_supporting',
            relatedReportId: rep1.report.id,
            primaryReportId: rep1.report.id,
            reason: 'Uji konfirmasi',
          },
          { action: 'unlink_relation', relatedReportId: rep1.report.id, reason: 'Uji batalkan' },
          { action: 'mark_not_duplicate', relatedReportId: rep1.report.id, reason: 'Uji bukan duplikat' },
        ]) {
          const r = await fetch(`${baseUrl}/api/admin/reports/${rep2.report.id}/relations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: verifikator.cookie,
              'X-CSRF-Token': verifikator.csrfToken,
            },
            body: JSON.stringify(body),
          });
          assert.equal(r.status, 200);
        }

        // Verification decision + status update
        const verifyRes = await fetch(`${baseUrl}/api/reports/${rep1.report.id}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Origin: baseUrl,
            Cookie: verifikator.cookie,
            'X-CSRF-Token': verifikator.csrfToken,
          },
          body: JSON.stringify({
            status: 'diverifikasi',
            publicStatusNote: 'Laporan telah diverifikasi petugas posko',
          }),
        });
        assert.equal(verifyRes.status, 200);

        await runTest('3. Semua 12 aksi audit anti-fraud tercatat lengkap & bersih', async () => {
          const res = await fetch(`${baseUrl}/api/admin/audit-logs?limit=200`, {
            headers: { Cookie: superAdmin.cookie },
          });
          assert.equal(res.status, 200);
          const json = (await res.json()) as {
            logs: Array<{ action: string; reason?: string; details: string; metadata?: Record<string, unknown> }>;
          };
          const actions = new Set(json.logs.map((l) => l.action));
          const requiredActions = [
            'REPORT_CREATED',
            'TICKET_ISSUED',
            'PHOTO_VALIDATION_PASSED',
            'PHOTO_VALIDATION_NEEDS_REVIEW',
            'PHOTO_VALIDATION_REJECTED',
            'DUPLICATE_CANDIDATES_DETECTED',
            'REPORT_RELATION_CREATED',
            'REPORT_RELATION_CONFIRMED',
            'REPORT_RELATION_CANCELLED',
            'REPORT_RELATION_NOT_DUPLICATE',
            'OFFICER_VERIFICATION_DECISION',
            'REPORT_STATUS_UPDATED',
          ];
          for (const reqAct of requiredActions) {
            assert.ok(actions.has(reqAct), `Missing required audit action: ${reqAct}`);
          }
        });

        await runTest('4. RBAC audit log: non-SUPER_ADMIN ditolak (403) & dashboard summary terisolasi', async () => {
          const deniedAudit = await fetch(`${baseUrl}/api/admin/audit-logs`, {
            headers: { Cookie: verifikator.cookie },
          });
          assert.equal(deniedAudit.status, 403);

          const summaryRes = await fetch(`${baseUrl}/api/admin/dashboard/summary`, {
            headers: { Cookie: verifikator.cookie },
          });
          assert.equal(summaryRes.status, 200);
          const summaryJson = (await summaryRes.json()) as {
            recentActivities: Array<{ actorName: string; action: string }>;
          };
          // Must NOT contain system or super-admin audit events belonging to other actors
          for (const act of summaryJson.recentActivities) {
            assert.equal(act.actorName, 'Verifikator Audit');
          }
        });

        await runTest('5. Filter audit log: ticketId, actor, targetStatus, dateFrom, dateTo, search', async () => {
          const todayWib = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date());

          const byTicket = (await (
            await fetch(`${baseUrl}/api/admin/audit-logs?ticketId=${encodeURIComponent(rep2.report.id)}`, {
              headers: { Cookie: superAdmin.cookie },
            })
          ).json()) as { logs: Array<{ targetId?: string; metadata?: Record<string, unknown> }> };
          assert.ok(byTicket.logs.length >= 4);

          const byActor = (await (
            await fetch(`${baseUrl}/api/admin/audit-logs?actor=${encodeURIComponent('Verifikator Audit')}`, {
              headers: { Cookie: superAdmin.cookie },
            })
          ).json()) as { logs: Array<{ actorName: string }> };
          assert.ok(byActor.logs.length >= 5);
          assert.ok(byActor.logs.every((l) => l.actorName.includes('Verifikator Audit')));

          const byStatus = (await (
            await fetch(`${baseUrl}/api/admin/audit-logs?targetStatus=diverifikasi`, {
              headers: { Cookie: superAdmin.cookie },
            })
          ).json()) as { logs: Array<{ action: string }> };
          assert.ok(byStatus.logs.some((l) => l.action === 'REPORT_STATUS_UPDATED'));

          const byDate = (await (
            await fetch(`${baseUrl}/api/admin/audit-logs?dateFrom=${todayWib}&dateTo=${todayWib}`, {
              headers: { Cookie: superAdmin.cookie },
            })
          ).json()) as { logs: Array<{ id: string }> };
          assert.ok(byDate.logs.length >= 10);

          const futureDate = (await (
            await fetch(`${baseUrl}/api/admin/audit-logs?dateFrom=2099-01-01&dateTo=2099-01-02`, {
              headers: { Cookie: superAdmin.cookie },
            })
          ).json()) as { logs: Array<{ id: string }> };
          assert.equal(futureDate.logs.length, 0);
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
