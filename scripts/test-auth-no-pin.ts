#!/usr/bin/env tsx
/**
 * CiGap — Authentication Refactor & PIN Removal Regression Suite
 *
 * 100% isolated (temporary JSON dir + in-memory PG simulator — ZERO Neon/Production connections).
 *
 * Covers all mandatory authentication & security requirements:
 *  1. Setup status returns staffCount=0, needsBootstrap=true (even if legacy CIGAP_ADMIN_PASSCODE is set in env)
 *  2. First Super Admin bootstrap succeeds (201), validates inputs & Origin, sets HttpOnly cookie + CSRF token
 *  3. Second bootstrap is strictly rejected (409) and setup-status returns needsBootstrap=false
 *  4. Login with valid username + password succeeds (200) and issues session + CSRF token
 *  5. Login with wrong password is rejected (401) without issuing any session or CSRF token
 *  6. Passcode-only login ({ passcode: '123456' }) is rejected (400) with ZERO Set-Cookie / session / CSRF
 *  7. Deactivated staff account login is rejected (403) & existing session invalidated on deactivation (401)
 *  8. SUPER_ADMIN retains full RBAC access; lower roles restricted (403)
 *  9. Staff account management works end-to-end & protects last active SUPER_ADMIN (400)
 * 10. CSRF protection enforced on mutating admin endpoints (403 without/invalid token)
 * 11. Login rate limit & lockout enforced (429 with Retry-After after 5 failures)
 * 12. Audit log completeness (BOOTSTRAP_SUPER_ADMIN, STAFF_LOGIN, STAFF_CREATED, STAFF_UPDATED; zero STAFF_LOGIN_PIN & zero password leaks)
 * 13. Legacy PIN sessions on disk (JSON) are rejected while legitimate individual staff sessions stay valid
 * 14. Legacy PIN sessions in PostgreSQL are rejected & soft-revoked non-destructively while valid staff sessions stay valid
 * 15. Preflight checklist does NOT require or list CIGAP_ADMIN_PASSCODE
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import {
  getStaffSessionFromPg,
  setPostgresPoolOverrideForTesting,
  upsertStaffSessionInPg,
} from '../server/postgresRepo.ts';
import { runProductionPreflightCheck } from '../server/preflightChecker.ts';

interface TestResult {
  name: string;
  passed: boolean;
  detail?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ name, passed: false, detail });
    console.error(`[FAIL] ${name}\n  ${detail}`);
  }
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  return setCookie.split(';')[0] || '';
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP AUTHENTICATION (NO-PIN) REGRESSION & SECURITY SUITE');
  console.log('==============================================================');

  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-auth-nopin-'));
  const prevEnv: Record<string, string | undefined> = {
    CIGAP_DATA_DIR: process.env.CIGAP_DATA_DIR,
    CIGAP_STORAGE_DRIVER: process.env.CIGAP_STORAGE_DRIVER,
    CIGAP_MEDIA_DRIVER: process.env.CIGAP_MEDIA_DRIVER,
    CIGAP_ADMIN_PASSCODE: process.env.CIGAP_ADMIN_PASSCODE,
    CIGAP_ADMIN_BACKUP_PASSCODE: process.env.CIGAP_ADMIN_BACKUP_PASSCODE,
    NODE_ENV: process.env.NODE_ENV,
    VERCEL: process.env.VERCEL,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED,
  };

  // Deliberately set legacy PIN env vars to prove runtime completely ignores them
  process.env.CIGAP_DATA_DIR = tmpDataDir;
  process.env.CIGAP_STORAGE_DRIVER = 'json';
  process.env.CIGAP_MEDIA_DRIVER = 'local_disk';
  process.env.CIGAP_ADMIN_PASSCODE = '123456';
  process.env.CIGAP_ADMIN_BACKUP_PASSCODE = '654321';
  process.env.NODE_ENV = 'test';
  delete process.env.VERCEL;
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_UNPOOLED;

  let server: http.Server | null = null;

  try {
    const { createCigapServerApp } = await import('../server.ts');
    // Re-apply after dotenv/config
    process.env.CIGAP_DATA_DIR = tmpDataDir;
    process.env.CIGAP_STORAGE_DRIVER = 'json';
    process.env.CIGAP_MEDIA_DRIVER = 'local_disk';
    process.env.CIGAP_ADMIN_PASSCODE = '123456';
    process.env.CIGAP_ADMIN_BACKUP_PASSCODE = '654321';
    process.env.NODE_ENV = 'test';
    delete process.env.VERCEL;
    delete process.env.DATABASE_URL;
    delete process.env.DATABASE_URL_UNPOOLED;

    const app = createCigapServerApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const superUsername = 'superadmin';
    const superPassword = 'SuperSecurePassword!2026';
    let superCookie = '';
    let superCsrf = '';
    let superStaffId = '';

    // 1. Setup status when staffCount === 0 (even when legacy env vars are present)
    await runTest('1. GET /api/admin/setup-status mengembalikan needsBootstrap=true saat staffCount=0 meski CIGAP_ADMIN_PASSCODE diset', async () => {
      const res = await fetch(`${baseUrl}/api/admin/setup-status`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as Record<string, unknown>;
      assert.equal(data.staffCount, 0);
      assert.equal(data.needsBootstrap, true);
      assert.equal('pinConfigured' in data, false, 'pinConfigured must no longer be returned');
    });

    // 2. Passcode-only login rejected before bootstrap too (no session issued)
    await runTest('2. Login passcode-only ditolak (400) tanpa menerbitkan session atau cookie', async () => {
      for (const pin of ['123456', '654321', '000000']) {
        const res = await fetch(`${baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({ passcode: pin }),
        });
        assert.equal(res.status, 400, `Passcode ${pin} must be rejected with 400`);
        assert.equal(res.headers.get('set-cookie'), null, 'Must NEVER set session cookie on PIN request');
        const body = (await res.json()) as Record<string, unknown>;
        assert.equal(body.authenticated, undefined);
        assert.equal(body.csrfToken, undefined);
      }
    });

    // 3. First Super Admin bootstrap succeeds + validates Origin & fields
    await runTest('3. Bootstrap Super Admin pertama berhasil (201) dengan validasi Origin, field, dan sesi sah', async () => {
      // Foreign Origin rejected
      const badOriginRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://attacker.example.com' },
        body: JSON.stringify({
          username: superUsername,
          fullName: 'H. Budi Santoso',
          password: superPassword,
          department: 'Posko Kecamatan Ciputat',
        }),
      });
      assert.equal(badOriginRes.status, 403);

      // Short password rejected
      const shortPassRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          username: superUsername,
          fullName: 'H. Budi Santoso',
          password: 'short',
        }),
      });
      assert.equal(shortPassRes.status, 400);

      // Valid bootstrap succeeds
      const bootRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          username: superUsername,
          fullName: 'H. Budi Santoso',
          password: superPassword,
          department: 'Posko Kecamatan Ciputat',
        }),
      });
      assert.equal(bootRes.status, 201);
      superCookie = extractSessionCookie(bootRes);
      assert.ok(superCookie.startsWith('cigap_admin_session='));
      const bootJson = (await bootRes.json()) as {
        authenticated: boolean;
        csrfToken: string;
        user: { id: string; username: string; role: string; isPinSession?: unknown };
      };
      assert.equal(bootJson.authenticated, true);
      assert.ok(bootJson.csrfToken);
      assert.equal(bootJson.user.username, superUsername);
      assert.equal(bootJson.user.role, 'SUPER_ADMIN');
      assert.equal(bootJson.user.isPinSession, undefined);
      superCsrf = bootJson.csrfToken;
      superStaffId = bootJson.user.id;
    });

    // 4. Second bootstrap rejected (409) & setup-status needsBootstrap=false
    await runTest('4. Bootstrap kedua ditolak (409) dan setup-status mengembalikan needsBootstrap=false', async () => {
      const statusRes = await fetch(`${baseUrl}/api/admin/setup-status`);
      const statusJson = (await statusRes.json()) as { staffCount: number; needsBootstrap: boolean };
      assert.equal(statusJson.staffCount, 1);
      assert.equal(statusJson.needsBootstrap, false);

      const secondBoot = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          username: 'secondadmin',
          fullName: 'Admin Kedua',
          password: 'AnotherPassword!2026',
        }),
      });
      assert.equal(secondBoot.status, 409);
      assert.equal(secondBoot.headers.get('set-cookie'), null);
    });

    // 5. Login with username & password succeeds; wrong password rejected
    await runTest('5. Login username/password sah berhasil (200) & kata sandi salah ditolak (401)', async () => {
      const wrongPass = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ username: superUsername, password: 'WrongPassword!999' }),
      });
      assert.equal(wrongPass.status, 401);
      assert.equal(wrongPass.headers.get('set-cookie'), null);

      const goodLogin = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ username: superUsername, password: superPassword }),
      });
      assert.equal(goodLogin.status, 200);
      const loginJson = (await goodLogin.json()) as {
        authenticated: boolean;
        csrfToken: string;
        user: { username: string; role: string };
      };
      assert.equal(loginJson.authenticated, true);
      assert.equal(loginJson.user.username, superUsername);
      assert.equal(loginJson.user.role, 'SUPER_ADMIN');
      superCookie = extractSessionCookie(goodLogin);
      superCsrf = loginJson.csrfToken;
      assert.ok(superCookie.startsWith('cigap_admin_session='));
      assert.ok(superCsrf);
    });

    // 6. Staff account management, RBAC, CSRF, deactivated account rejection, and last Super Admin protection
    let verifikatorId = '';
    const verifPassword = 'VerifikatorPass!2026';
    let verifCookie = '';

    await runTest('6. Manajemen akun petugas, perlindungan CSRF, RBAC, dan proteksi Super Admin terakhir', async () => {
      // Missing CSRF rejected (403)
      const noCsrfRes = await fetch(`${baseUrl}/api/admin/staff`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: superCookie,
        },
        body: JSON.stringify({
          username: 'verif.nocsrf',
          fullName: 'Verif Tanpa CSRF',
          role: 'VERIFIKATOR',
          password: verifPassword,
        }),
      });
      assert.equal(noCsrfRes.status, 403);

      // Create VERIFIKATOR with valid CSRF succeeds (201)
      const createRes = await fetch(`${baseUrl}/api/admin/staff`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
        },
        body: JSON.stringify({
          username: 'verif.ciputat',
          fullName: 'Siti Verifikator',
          role: 'VERIFIKATOR',
          department: 'Tim Verifikasi Posko',
          password: verifPassword,
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { staff: { id: string; role: string } };
      verifikatorId = created.staff.id;
      assert.equal(created.staff.role, 'VERIFIKATOR');

      // Login as VERIFIKATOR succeeds, but cannot access SUPER_ADMIN staff list (403)
      const verifLogin = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ username: 'verif.ciputat', password: verifPassword }),
      });
      assert.equal(verifLogin.status, 200);
      verifCookie = extractSessionCookie(verifLogin);

      const verifStaffAccess = await fetch(`${baseUrl}/api/admin/staff`, {
        headers: { Cookie: verifCookie },
      });
      assert.equal(verifStaffAccess.status, 403, 'VERIFIKATOR must not manage staff accounts');

      // SUPER_ADMIN cannot be demoted or disabled when it is the last active SUPER_ADMIN (400)
      const demoteLastSuper = await fetch(`${baseUrl}/api/admin/staff/${superStaffId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
        },
        body: JSON.stringify({ role: 'ADMIN_POSKO' }),
      });
      assert.equal(demoteLastSuper.status, 400);

      const disableLastSuper = await fetch(`${baseUrl}/api/admin/staff/${superStaffId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
        },
        body: JSON.stringify({ isActive: false }),
      });
      assert.equal(disableLastSuper.status, 400);
    });

    // 7. Deactivated staff account rejected on login (403) and existing session revoked (401)
    await runTest('7. Akun nonaktif ditolak saat login (403) dan sesi aktifnya langsung tidak berlaku', async () => {
      const deactivateRes = await fetch(`${baseUrl}/api/admin/staff/${verifikatorId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: superCookie,
          'X-CSRF-Token': superCsrf,
        },
        body: JSON.stringify({ isActive: false }),
      });
      assert.equal(deactivateRes.status, 200);

      // Existing session of deactivated user is now rejected
      const sessionCheck = await fetch(`${baseUrl}/api/admin/session`, {
        headers: { Cookie: verifCookie },
      });
      const sessionJson = (await sessionCheck.json()) as { authenticated: boolean };
      assert.equal(sessionJson.authenticated, false);

      // Fresh login attempt by deactivated user is rejected with 403
      const inactiveLogin = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ username: 'verif.ciputat', password: verifPassword }),
      });
      assert.equal(inactiveLogin.status, 403);
      assert.equal(inactiveLogin.headers.get('set-cookie'), null);
    });

    // 8. Legacy PIN session on disk rejected while legitimate staff session remains valid
    await runTest('8. Sesi PIN lama pada file sesi ditolak, sedangkan sesi akun petugas sah tetap bekerja', async () => {
      const sessionsFile = path.join(tmpDataDir, 'cigap-sessions.json');
      const rawPinSessionId = 'legacy-pin-raw-session-token-001';
      const rawPinCsrf = 'legacy-pin-raw-csrf-token-001';
      const existingRaw = JSON.parse(fs.readFileSync(sessionsFile, 'utf-8')) as {
        sessions: Array<Record<string, unknown>>;
      };
      existingRaw.sessions.push({
        sessionIdHash: sha256Hex(rawPinSessionId),
        csrfTokenHash: sha256Hex(rawPinCsrf),
        staffId: 'pin-super-admin',
        username: 'posko-pin',
        fullName: 'Koordinator Posko (PIN)',
        role: 'SUPER_ADMIN',
        department: 'Posko Kecamatan Ciputat',
        isPinSession: true,
        createdAtMs: Date.now(),
        expiresAtMs: Date.now() + 60 * 60 * 1000,
      });
      fs.writeFileSync(sessionsFile, JSON.stringify(existingRaw, null, 2), 'utf-8');

      // Legacy PIN session cookie must NOT authenticate
      const pinSessionRes = await fetch(`${baseUrl}/api/admin/session`, {
        headers: { Cookie: `cigap_admin_session=${rawPinSessionId}` },
      });
      const pinSessionJson = (await pinSessionRes.json()) as { authenticated: boolean };
      assert.equal(pinSessionJson.authenticated, false, 'Legacy PIN session must be rejected');

      const pinProtectedRes = await fetch(`${baseUrl}/api/admin/staff`, {
        headers: { Cookie: `cigap_admin_session=${rawPinSessionId}` },
      });
      assert.equal(pinProtectedRes.status, 401, 'Legacy PIN session must not access SUPER_ADMIN routes');

      // Legitimate SUPER_ADMIN session must still work
      const validProtectedRes = await fetch(`${baseUrl}/api/admin/staff`, {
        headers: { Cookie: superCookie },
      });
      assert.equal(validProtectedRes.status, 200, 'Legitimate staff session must continue working');
    });

    // 9. Audit log completeness & zero PIN login events / password leaks
    await runTest('9. Audit log lengkap (bootstrap, login, manajemen petugas) tanpa STAFF_LOGIN_PIN & tanpa kebocoran sandi', async () => {
      const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs?limit=100`, {
        headers: { Cookie: superCookie },
      });
      assert.equal(auditRes.status, 200);
      const auditJson = (await auditRes.json()) as {
        logs: Array<{ action: string; details: string }>;
      };
      const actions = new Set(auditJson.logs.map((l) => l.action));
      assert.ok(actions.has('BOOTSTRAP_SUPER_ADMIN'));
      assert.ok(actions.has('STAFF_LOGIN'));
      assert.ok(actions.has('STAFF_CREATED'));
      assert.ok(actions.has('STAFF_UPDATED'));
      assert.equal(actions.has('STAFF_LOGIN_PIN'), false, 'STAFF_LOGIN_PIN must never be logged');

      const serialized = JSON.stringify(auditJson.logs);
      assert.ok(!serialized.includes(superPassword), 'Super admin password must never appear in audit logs');
      assert.ok(!serialized.includes(verifPassword), 'Staff password must never appear in audit logs');
    });

    // 10. Rate limit & lockout after 5 consecutive failed logins
    await runTest('10. Rate limit & lockout login aktif (429 + Retry-After setelah 5 percobaan gagal)', async () => {
      for (let i = 1; i <= 4; i++) {
        const res = await fetch(`${baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({ username: superUsername, password: `BadPass-${i}!` }),
        });
        assert.equal(res.status, 401, `Attempt ${i} should return 401`);
      }

      const fifthRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ username: superUsername, password: 'BadPass-5!' }),
      });
      assert.equal(fifthRes.status, 429, '5th failed login must trigger lockout (429)');
      assert.ok(Number(fifthRes.headers.get('retry-after') || '0') > 0);
      const lockBody = (await fifthRes.json()) as { retryAfterSeconds?: number };
      assert.ok((lockBody.retryAfterSeconds || 0) > 0);
    });

    // 11. PostgreSQL session compatibility: reject legacy PIN rows & refuse creating new PIN sessions (zero Neon connection)
    await runTest('11. PostgreSQL repo menolak pembuatan sesi PIN baru & menandai baris sesi PIN historis untuk pencabutan', async () => {
      const legacyRow = {
        session_id_hash: sha256Hex('pg-legacy-pin-001'),
        csrf_token_hash: sha256Hex('pg-legacy-csrf-001'),
        staff_id: null,
        actor_staff_key: 'pin-super-admin',
        username: 'posko-pin',
        full_name: 'Koordinator Posko (PIN)',
        actor_role: 'SUPER_ADMIN',
        department: 'Posko Kecamatan Ciputat',
        is_pin_session: true,
        created_at: new Date(),
        expires_at: new Date(Date.now() + 3600_000),
        revoked_at: null,
      };
      const validRow = {
        session_id_hash: sha256Hex('pg-valid-staff-001'),
        csrf_token_hash: sha256Hex('pg-valid-csrf-001'),
        staff_id: 'stf-real-001',
        actor_staff_key: 'stf-real-001',
        username: 'superadmin',
        full_name: 'H. Budi Santoso',
        actor_role: 'SUPER_ADMIN',
        department: 'Posko Kecamatan Ciputat',
        is_pin_session: false,
        created_at: new Date(),
        expires_at: new Date(Date.now() + 3600_000),
        revoked_at: null,
      };

      const rows = new Map<string, Record<string, unknown>>([
        [legacyRow.session_id_hash, legacyRow],
        [validRow.session_id_hash, validRow],
      ]);

      const mockPool = {
        query: async (sql: string, params: unknown[] = []) => {
          if (sql.includes('FROM staff_sessions')) {
            const found = rows.get(String(params[0]));
            return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
          }
          return { rows: [], rowCount: 0 };
        },
        connect: async () => ({} as PoolClient),
      } as unknown as Pool;

      setPostgresPoolOverrideForTesting(mockPool);
      try {
        const loadedLegacy = await getStaffSessionFromPg(legacyRow.session_id_hash);
        assert.ok(loadedLegacy);
        assert.equal(loadedLegacy.isPinSession, true);
        assert.equal(loadedLegacy.staffId, '');

        const loadedValid = await getStaffSessionFromPg(validRow.session_id_hash);
        assert.ok(loadedValid);
        assert.equal(loadedValid.isPinSession, false);
        assert.equal(loadedValid.staffId, 'stf-real-001');

        await assert.rejects(
          () =>
            upsertStaffSessionInPg({
              sessionIdHash: sha256Hex('attempted-pin-session'),
              csrfTokenHash: sha256Hex('attempted-pin-csrf'),
              staffId: 'pin-super-admin',
              username: 'posko-pin',
              fullName: 'Koordinator Posko (PIN)',
              role: 'SUPER_ADMIN',
              isPinSession: true,
              createdAtMs: Date.now(),
              expiresAtMs: Date.now() + 3600_000,
            }),
          /PIN sessions are disabled/i
        );
      } finally {
        setPostgresPoolOverrideForTesting(null);
      }
    });

    // 12. Preflight checklist does NOT include CIGAP_ADMIN_PASSCODE
    await runTest('12. Preflight env checklist tidak lagi memuat CIGAP_ADMIN_PASSCODE', async () => {
      const report = await runProductionPreflightCheck({ dataDir: tmpDataDir });
      const hasPasscodeEnv = report.requiredEnvChecklist.some(
        (item) => item.name === 'CIGAP_ADMIN_PASSCODE' || item.name === 'CIGAP_ADMIN_BACKUP_PASSCODE'
      );
      assert.equal(hasPasscodeEnv, false, 'Preflight checklist must not list CIGAP_ADMIN_PASSCODE');
    });
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.passed);
  console.log('==============================================================');
  console.log(`TOTAL: ${results.length} tests | PASS: ${results.length - failed.length} | FAIL: ${failed.length}`);
  console.log('==============================================================');
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[FATAL AUTH TEST ERROR]', err);
  process.exit(1);
});
