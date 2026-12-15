#!/usr/bin/env tsx
/**
 * CiGap — Unit Test Suite for Separated Deployment Environment Detection & Preview Security Hardening
 *
 * ZERO real database connections (never touches Neon or Production).
 * Fully isolates and restores process.env after every test case.
 *
 * Covers all 10 mandatory scenarios:
 *  1. VERCEL_ENV=preview, NODE_ENV=production, VERCEL=1 -> 'preview' (including Preflight report)
 *  2. VERCEL_ENV=production, NODE_ENV=production, VERCEL=1 -> 'production'
 *  3. VERCEL_ENV=development -> 'development'
 *  4. Local non-Vercel with NODE_ENV=development -> 'development'
 *  5. Local non-Vercel with NODE_ENV=production -> 'production'
 *  6. VERCEL truthy with empty VERCEL_ENV -> 'unknown'
 *  7. VERCEL truthy with unrecognized VERCEL_ENV -> 'unknown'
 *  8. isProductionRuntime() & isHardenedCloudRuntime() stay true on Preview, Production, and any VERCEL truthy runtime
 *  9. OTP simulation endpoint & dev mock provider remain strictly blocked on Preview
 * 10. Sample data reset endpoint (POST /api/reports/reset) remains strictly blocked on Preview
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  getDeploymentEnvironmentDetails,
  isHardenedCloudRuntime,
  resolveDeploymentEnvironment,
} from '../server/runtimeEnv.ts';
import {
  isEmailOtpProductionRuntime,
  resolveActiveEmailOtpProvider,
} from '../server/emailOtp.ts';
import { runProductionPreflightCheck } from '../server/preflightChecker.ts';

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

const ISOLATED_ENV_KEYS = [
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_GIT_COMMIT_REF',
  'NODE_ENV',
  'CIGAP_STORAGE_DRIVER',
  'CIGAP_DATA_DIR',
  'CIGAP_ALLOW_SAMPLE_RESET',
  'EMAIL_OTP_PROVIDER',
  'DATABASE_URL',
  'DATABASE_URL_UNPOOLED',
] as const;

async function withIsolatedEnv<T>(
  overrides: Partial<Record<(typeof ISOLATED_ENV_KEYS)[number], string | undefined>>,
  fn: () => Promise<T> | T
): Promise<T> {
  const backup = new Map<string, string | undefined>();
  for (const key of ISOLATED_ENV_KEYS) {
    backup.set(key, process.env[key]);
  }
  try {
    for (const key of ISOLATED_ENV_KEYS) {
      if (Object.prototype.hasOwnProperty.call(overrides, key)) {
        const val = overrides[key];
        if (val === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = val;
        }
      }
    }
    return await fn();
  } finally {
    for (const [key, val] of backup.entries()) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  }
}

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    results.push({ name, passed: true, detail: 'OK' });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ name, passed: false, detail });
    console.error(`[FAIL] ${name}\n  ${detail}`);
  }
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP DEPLOYMENT ENVIRONMENT DETECTION — UNIT TEST SUITE');
  console.log('==============================================================');

  // 1. VERCEL_ENV=preview, NODE_ENV=production, VERCEL=1 -> 'preview'
  await runTest('1. VERCEL_ENV=preview, NODE_ENV=production, VERCEL=1 menghasilkan preview (+ Preflight metadata)', async () => {
    await withIsolatedEnv(
      {
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        NODE_ENV: 'production',
        VERCEL_GIT_COMMIT_REF: 'staging',
        CIGAP_STORAGE_DRIVER: 'json',
        DATABASE_URL: undefined,
        DATABASE_URL_UNPOOLED: undefined,
        EMAIL_OTP_PROVIDER: 'simulated_dev',
      },
      async () => {
        assert.equal(resolveDeploymentEnvironment(), 'preview');
        const details = getDeploymentEnvironmentDetails();
        assert.equal(details.environment, 'preview');
        assert.equal(details.isVercel, true);
        assert.equal(details.isHardenedCloudRuntime, true);
        assert.equal(details.vercelEnv, 'preview');
        assert.equal(details.nodeEnv, 'production');
        assert.equal(details.gitBranch, 'staging');

        const report = await runProductionPreflightCheck({
          dataDir: path.join(os.tmpdir(), 'cigap-nonexistent-preflight-test'),
        });
        assert.equal(report.environment, 'preview');
        assert.equal(report.isVercel, true);
        assert.equal(report.runtimeHardening.isHardenedCloudRuntime, true);
        assert.equal(report.deploymentInfo.vercelEnv, 'preview');
        assert.equal(report.deploymentInfo.nodeEnv, 'production');
        assert.equal(report.deploymentInfo.gitBranch, 'staging');
        // Preview must NOT relax Email OTP provider security or cutover gate
        const emailOtpItem = report.items.find((i) => i.id === 'email_otp_provider');
        assert.equal(emailOtpItem?.status, 'INVALID', 'simulated_dev on Preview must stay INVALID (hardened)');
        assert.equal(report.overall.canCutoverProduction, false);
      }
    );
  });

  // 2. VERCEL_ENV=production, NODE_ENV=production, VERCEL=1 -> 'production'
  await runTest('2. VERCEL_ENV=production, NODE_ENV=production, VERCEL=1 menghasilkan production', async () => {
    await withIsolatedEnv(
      {
        VERCEL: '1',
        VERCEL_ENV: 'production',
        NODE_ENV: 'production',
        VERCEL_GIT_COMMIT_REF: 'main',
      },
      () => {
        assert.equal(resolveDeploymentEnvironment(), 'production');
        const details = getDeploymentEnvironmentDetails();
        assert.equal(details.environment, 'production');
        assert.equal(details.vercelEnv, 'production');
        assert.equal(details.gitBranch, 'main');
      }
    );
  });

  // 3. VERCEL_ENV=development -> 'development'
  await runTest('3. VERCEL_ENV=development menghasilkan development', async () => {
    await withIsolatedEnv(
      {
        VERCEL: '1',
        VERCEL_ENV: 'development',
        NODE_ENV: 'development',
      },
      () => {
        assert.equal(resolveDeploymentEnvironment(), 'development');
      }
    );
  });

  // 4. Local non-Vercel with NODE_ENV=development -> 'development'
  await runTest('4. Local non-Vercel dengan NODE_ENV=development menghasilkan development', async () => {
    await withIsolatedEnv(
      {
        VERCEL: undefined,
        VERCEL_ENV: undefined,
        NODE_ENV: 'development',
      },
      () => {
        assert.equal(resolveDeploymentEnvironment(), 'development');
        assert.equal(isHardenedCloudRuntime(), false);
        assert.equal(isEmailOtpProductionRuntime(), false);
      }
    );
  });

  // 5. Local non-Vercel with NODE_ENV=production -> 'production'
  await runTest('5. Local non-Vercel dengan NODE_ENV=production menghasilkan production', async () => {
    await withIsolatedEnv(
      {
        VERCEL: undefined,
        VERCEL_ENV: undefined,
        NODE_ENV: 'production',
      },
      () => {
        assert.equal(resolveDeploymentEnvironment(), 'production');
        assert.equal(isHardenedCloudRuntime(), true);
        assert.equal(isEmailOtpProductionRuntime(), true);
      }
    );
  });

  // 6. VERCEL truthy with empty VERCEL_ENV -> 'unknown'
  await runTest('6. VERCEL truthy tetapi VERCEL_ENV kosong menghasilkan unknown (fail-closed)', async () => {
    for (const emptyVal of [undefined, '', '   ']) {
      await withIsolatedEnv(
        {
          VERCEL: '1',
          VERCEL_ENV: emptyVal,
          NODE_ENV: 'production',
          VERCEL_GIT_COMMIT_REF: 'staging', // Must NEVER derive 'preview' from branch name!
        },
        () => {
          assert.equal(resolveDeploymentEnvironment(), 'unknown');
          assert.equal(isHardenedCloudRuntime(), true);
        }
      );
    }
  });

  // 7. VERCEL truthy with unrecognized VERCEL_ENV -> 'unknown'
  await runTest('7. VERCEL truthy tetapi VERCEL_ENV tidak dikenal menghasilkan unknown', async () => {
    await withIsolatedEnv(
      {
        VERCEL: '1',
        VERCEL_ENV: 'staging-custom',
        NODE_ENV: 'production',
      },
      () => {
        assert.equal(resolveDeploymentEnvironment(), 'unknown');
        assert.equal(isHardenedCloudRuntime(), true);
      }
    );
  });

  // 8. isEmailOtpProductionRuntime() stays true on Preview, Production, and any VERCEL truthy runtime
  await runTest('8. isEmailOtpProductionRuntime() tetap true pada Preview, Production, dan cloud VERCEL truthy', async () => {
    await withIsolatedEnv(
      { VERCEL: '1', VERCEL_ENV: 'preview', NODE_ENV: 'production' },
      () => {
        assert.equal(isEmailOtpProductionRuntime(), true);
        assert.equal(isHardenedCloudRuntime(), true);
      }
    );

    await withIsolatedEnv(
      { VERCEL: '1', VERCEL_ENV: 'production', NODE_ENV: 'production' },
      () => {
        assert.equal(isEmailOtpProductionRuntime(), true);
        assert.equal(isHardenedCloudRuntime(), true);
      }
    );

    await withIsolatedEnv(
      { VERCEL: '1', VERCEL_ENV: undefined, NODE_ENV: 'development' },
      () => {
        assert.equal(isEmailOtpProductionRuntime(), true);
        assert.equal(isHardenedCloudRuntime(), true);
      }
    );
  });

  // 9 & 10. HTTP Endpoint Tests in Isolated Preview Environment (OTP simulation & sample reset blocked)
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-env-test-'));
  const superAdminUsername = 'superadmin.env';
  const superAdminPassword = 'SuperEnvPassword!2026';

  await withIsolatedEnv(
    {
      CIGAP_DATA_DIR: tmpDataDir,
      CIGAP_STORAGE_DRIVER: 'json',
      CIGAP_ALLOW_SAMPLE_RESET: 'true', // Even if explicitly enabled, Preview MUST still block reset!
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      VERCEL_GIT_COMMIT_REF: 'staging',
      NODE_ENV: 'production',
      EMAIL_OTP_PROVIDER: 'simulated_dev',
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

        // 9. Removed Email OTP simulation endpoint & WhatsApp OTP routes all return 404, and non-gmail_smtp provider is blocked
        await runTest('9. Endpoint simulasi Email OTP & WhatsApp OTP yang dihapus mengembalikan 404 serta provider non-Gmail-SMTP diblokir', async () => {
          const resolvedProvider = resolveActiveEmailOtpProvider();
          assert.equal(
            resolvedProvider.provider,
            null,
            'Non-gmail_smtp Email OTP provider must always be blocked'
          );
          assert.equal(resolvedProvider.status.mode, 'unconfigured_blocked');

          for (const removedPath of [
            '/api/otp/email/dev-simulation/ch-test-preview',
            '/api/otp/whatsapp/status',
            '/api/otp/dev-simulation/ch-test-preview',
            '/api/webhooks/whatsapp',
          ]) {
            const removedRes = await fetch(`${baseUrl}${removedPath}`);
            assert.equal(
              removedRes.status,
              404,
              `Removed endpoint ${removedPath} must return 404, got ${removedRes.status}`
            );
          }
        });

        // 10. Sample reset endpoint blocked on Preview + /api/admin/preflight reports 'preview'
        await runTest('10. Endpoint reset sampel diblokir (403) & GET /api/admin/preflight melaporkan preview', async () => {
          const bootRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
            },
            body: JSON.stringify({
              username: superAdminUsername,
              fullName: 'Super Admin Env',
              password: superAdminPassword,
              department: 'Posko Kecamatan Ciputat',
            }),
          });
          assert.equal(bootRes.status, 201, `Bootstrap super admin failed with HTTP ${bootRes.status}`);

          const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
            },
            body: JSON.stringify({ username: superAdminUsername, password: superAdminPassword }),
          });
          assert.equal(loginRes.status, 200, `Admin login failed with HTTP ${loginRes.status}`);
          const loginJson = (await loginRes.json()) as { csrfToken?: string };
          const setCookie = loginRes.headers.get('set-cookie') || '';
          const sessionCookie = setCookie.split(';')[0];
          assert.ok(sessionCookie.startsWith('cigap_admin_session='), 'Session cookie must be issued');
          assert.ok(loginJson.csrfToken, 'CSRF token must be issued');

          // Verify GET /api/admin/preflight returns environment='preview'
          const preflightRes = await fetch(`${baseUrl}/api/admin/preflight`, {
            headers: { Cookie: sessionCookie },
          });
          assert.equal(preflightRes.status, 200);
          const preflightJson = (await preflightRes.json()) as {
            environment: string;
            deploymentInfo?: { vercelEnv: string | null; nodeEnv: string | null; gitBranch: string | null };
            runtimeHardening?: { isHardenedCloudRuntime: boolean };
          };
          assert.equal(preflightJson.environment, 'preview');
          assert.equal(preflightJson.deploymentInfo?.vercelEnv, 'preview');
          assert.equal(preflightJson.deploymentInfo?.gitBranch, 'staging');
          assert.equal(preflightJson.deploymentInfo?.nodeEnv, 'production');
          assert.equal(preflightJson.runtimeHardening?.isHardenedCloudRuntime, true);

          // Verify POST /api/reports/reset is strictly blocked (403) on Preview even with CIGAP_ALLOW_SAMPLE_RESET=true
          const resetRes = await fetch(`${baseUrl}/api/reports/reset`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              Cookie: sessionCookie,
              'X-CSRF-Token': loginJson.csrfToken,
            },
            body: JSON.stringify({}),
          });
          assert.equal(
            resetRes.status,
            403,
            `POST /api/reports/reset must return 403 on Preview, got ${resetRes.status}`
          );
        });
      } finally {
        if (server) {
          await new Promise<void>((resolve) => server!.close(() => resolve()));
        }
        fs.rmSync(tmpDataDir, { recursive: true, force: true });
      }
    }
  );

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
