#!/usr/bin/env tsx
/**
 * CiGap — Isolated Backend Security & Gmail SMTP Adapter Unit Test Suite
 *
 * IMPORTANT SCOPE NOTE:
 *  - This suite validates backend security logic, Gmail SMTP configuration & fail-closed gating,
 *    removed endpoints (404), OTP challenge/verify/grant binding, PostgreSQL persistence SQL/migration
 *    readiness, WhatsApp report sharing, and the Nodemailer Gmail SMTP adapter using isolated
 *    synthetic inputs and mocked SMTP transports.
 *  - Mocked SMTP tests do NOT send live emails or prove real mailbox delivery. Live Gmail SMTP
 *    delivery MUST be tested separately against a configured environment with real Gmail credentials
 *    and an accessible recipient mailbox.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  buildReportSubmissionWhatsAppMessage,
  generateReportSubmissionWhatsAppUrl,
  isPersistedTicketId,
} from '../src/utils/whatsappNotification.ts';
import {
  EMAIL_OTP_MASCOT_PUBLIC_PATH,
  GmailSmtpEmailOtpProvider,
  buildCigapOtpEmailContent,
  computeEmailOtpHmac,
  createSignedEmailVerificationGrant,
  decryptContactEmail,
  encryptContactEmail,
  generateEmailOtpCode,
  getEmailOtpConfigValues,
  getEmailOtpRuntimeStatus,
  hashNormalizedEmail,
  maskEmailAddress,
  normalizeEmailAddress,
  normalizeGmailAppPassword,
  resolveActiveEmailOtpProvider,
  resolvePublicEmailMascotUrl,
  timingSafeEmailOtpHashEquals,
  verifySignedEmailVerificationGrant,
  type StoredEmailOtpChallenge,
} from '../server/emailOtp.ts';
import {
  clearDevelopmentEmailOtpState,
  reserveEmailOtpChallenge,
} from '../server/emailOtpRepo.ts';
import type { ReportItem } from '../src/types.ts';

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

const ISOLATED_ENV_KEYS = [
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'APP_URL',
  'NODE_ENV',
  'CIGAP_STORAGE_DRIVER',
  'CIGAP_DATA_DIR',
  'EMAIL_OTP_PROVIDER',
  'GMAIL_SMTP_HOST',
  'GMAIL_SMTP_PORT',
  'GMAIL_SMTP_SECURE',
  'GMAIL_SMTP_USER',
  'GMAIL_SMTP_APP_PASSWORD',
  'OTP_HASH_SECRET',
  'CIGAP_EMAIL_ENCRYPTION_KEY',
  'CIGAP_PHONE_ENCRYPTION_KEY',
  'EMAIL_OTP_RESEND_COOLDOWN_SECONDS',
  'EMAIL_OTP_MAX_ATTEMPTS',
  'EMAIL_OTP_MAX_VERIFY_PER_IP',
  'DATABASE_URL',
  'DATABASE_URL_UNPOOLED',
] as const;

function buildSyntheticChallenge(params: {
  challengeId: string;
  email: string;
  otpCode: string;
  nowMs?: number;
  expiresAtMs?: number;
  resendAvailableAtMs?: number;
}): StoredEmailOtpChallenge {
  const nowMs = params.nowMs ?? Date.now();
  const recipientHash = hashNormalizedEmail(params.email);
  const expiresAtMs = params.expiresAtMs ?? nowMs + 300_000;
  const resendAvailableAtMs = params.resendAvailableAtMs ?? nowMs + 60_000;
  return {
    id: `eoch-unit-${crypto.randomBytes(6).toString('hex')}`,
    challengeId: params.challengeId,
    recipientHash,
    recipientMasked: maskEmailAddress(params.email),
    otpHash: computeEmailOtpHmac({
      challengeId: params.challengeId,
      recipientHash,
      purpose: 'report_submission',
      otpCode: params.otpCode,
    }),
    purpose: 'report_submission',
    expiresAtMs,
    expiresAt: new Date(expiresAtMs).toISOString(),
    attempts: 0,
    maxAttempts: 5,
    sentAtMs: nowMs,
    sentAt: new Date(nowMs).toISOString(),
    resendAvailableAtMs,
    resendAvailableAt: new Date(resendAvailableAtMs).toISOString(),
    provider: 'gmail_smtp',
    providerMessageId: `<unit-${crypto.randomBytes(4).toString('hex')}@smtp.gmail.com>`,
    deliveryStatus: 'sent',
    createdAt: new Date(nowMs).toISOString(),
  };
}

async function withTempEnv<T>(
  overrides: Partial<Record<(typeof ISOLATED_ENV_KEYS)[number], string | undefined>>,
  fn: () => Promise<T> | T
): Promise<T> {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(overrides)) {
    saved.set(key, process.env[key]);
  }
  try {
    for (const [key, val] of Object.entries(overrides)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    return await fn();
  } finally {
    for (const [key, val] of saved.entries()) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
}

async function main(): Promise<void> {
  console.log('\n=== CIGAP Email OTP (Gmail SMTP Only) & WhatsApp OTP Removal Unit/Security Suite ===\n');

  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-email-otp-test-'));
  const envBackup = new Map<string, string | undefined>();
  for (const key of ISOLATED_ENV_KEYS) {
    envBackup.set(key, process.env[key]);
  }

  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_UNPOOLED;
  delete process.env.GMAIL_SMTP_HOST;
  delete process.env.GMAIL_SMTP_PORT;
  delete process.env.GMAIL_SMTP_SECURE;
  delete process.env.GMAIL_SMTP_USER;
  delete process.env.GMAIL_SMTP_APP_PASSWORD;
  process.env.NODE_ENV = 'development';
  process.env.CIGAP_STORAGE_DRIVER = 'json';
  process.env.CIGAP_DATA_DIR = tmpDataDir;
  process.env.EMAIL_OTP_PROVIDER = 'gmail_smtp';
  process.env.OTP_HASH_SECRET = 'synthetic-otp-hash-secret-0123456789abcdef0123456789abcdef';
  process.env.CIGAP_EMAIL_ENCRYPTION_KEY = 'synthetic-email-enc-key-fedcba9876543210fedcba9876543210';
  process.env.CIGAP_PHONE_ENCRYPTION_KEY = 'synthetic-phone-enc-key-11223344556677889900aabbccddeeff';
  process.env.EMAIL_OTP_RESEND_COOLDOWN_SECONDS = '60';
  process.env.EMAIL_OTP_MAX_ATTEMPTS = '5';

  const FULL_SYNTHETIC_SMTP_ENV = {
    EMAIL_OTP_PROVIDER: 'gmail_smtp',
    GMAIL_SMTP_HOST: 'smtp.gmail.com',
    GMAIL_SMTP_PORT: '465',
    GMAIL_SMTP_SECURE: 'true',
    GMAIL_SMTP_USER: 'cigap.synthetic.mailer@gmail.com',
    GMAIL_SMTP_APP_PASSWORD: 'abcd efgh ijkl mnop', // Synthetic 16-char password with spaces
    DATABASE_URL: 'postgresql://synthetic-host.invalid/neondb',
    CIGAP_STORAGE_DRIVER: 'postgres',
  } as const;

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

    // 1. All 7 removed endpoints (WhatsApp OTP, Meta webhooks, AND Email OTP dev-simulation) return HTTP 404
    await runTest('1. All 7 removed endpoints (WhatsApp OTP, Meta webhook, Email dev-simulation) return HTTP 404', async () => {
      const checks: Array<{ method: string; path: string; body?: unknown }> = [
        { method: 'GET', path: '/api/otp/email/dev-simulation/test-id' },
        { method: 'GET', path: '/api/otp/whatsapp/status' },
        { method: 'POST', path: '/api/otp/whatsapp/send', body: { phone: '081234567890' } },
        { method: 'POST', path: '/api/otp/whatsapp/verify', body: { challengeId: 'x', otpCode: '123456' } },
        { method: 'GET', path: '/api/otp/dev-simulation/test-id' },
        { method: 'GET', path: '/api/webhooks/whatsapp' },
        { method: 'POST', path: '/api/webhooks/whatsapp', body: { object: 'whatsapp_business_account' } },
      ];

      for (const check of checks) {
        const res = await fetch(`${baseUrl}${check.path}`, {
          method: check.method,
          headers: check.body ? { 'Content-Type': 'application/json', Origin: baseUrl } : undefined,
          body: check.body ? JSON.stringify(check.body) : undefined,
        });
        assert.equal(
          res.status,
          404,
          `${check.method} ${check.path} expected 404, received ${res.status}`
        );
      }
    });

    // 2. Incomplete env & non-gmail_smtp providers fail closed (unconfigured_blocked, HTTP 503)
    await runTest('2. Incomplete Gmail SMTP env & non-gmail_smtp providers fail closed (unconfigured_blocked, HTTP 503)', async () => {
      const statusRes = await fetch(`${baseUrl}/api/otp/email/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as {
        mode: string;
        provider: string;
        realGmailSmtpReady: boolean;
        missingRequirements: string[];
      };
      assert.equal(statusJson.mode, 'unconfigured_blocked');
      assert.equal(statusJson.provider, 'gmail_smtp');
      assert.equal(statusJson.realGmailSmtpReady, false);
      assert.ok(statusJson.missingRequirements.length > 0);
      assert.equal(resolveActiveEmailOtpProvider().provider, null);

      // POST /api/otp/email/send MUST return 503 when Gmail SMTP / PostgreSQL is unconfigured
      const sendRes = await fetch(`${baseUrl}/api/otp/email/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          email: 'warga.ciputat@example.test',
          purpose: 'report_submission',
          consent: true,
        }),
      });
      assert.equal(sendRes.status, 503);
      const sendErr = (await sendRes.json()) as { mode?: string; delivery_status?: string };
      assert.equal(sendErr.mode, 'unconfigured_blocked');
      assert.equal(sendErr.delivery_status, 'unconfigured_blocked');

      // Non-gmail_smtp providers (resend, simulated_dev, dev_mock, unset) MUST be blocked
      for (const badProvider of [undefined, '', 'resend', 'simulated_dev', 'dev_mock']) {
        await withTempEnv({ ...FULL_SYNTHETIC_SMTP_ENV, EMAIL_OTP_PROVIDER: badProvider }, () => {
          const st = getEmailOtpRuntimeStatus();
          assert.equal(st.mode, 'unconfigured_blocked', `Provider "${String(badProvider)}" must be blocked`);
          assert.equal(resolveActiveEmailOtpProvider().provider, null);
        });
      }

      // Invalid host, port, secure flag, user email, short app password, or missing Postgres MUST block
      const invalidCases: Array<[string, Partial<Record<(typeof ISOLATED_ENV_KEYS)[number], string | undefined>>]> = [
        ['missing host', { GMAIL_SMTP_HOST: undefined }],
        ['non-gmail host (SSRF guard)', { GMAIL_SMTP_HOST: '127.0.0.1' }],
        ['invalid port 587', { GMAIL_SMTP_PORT: '587' }],
        ['non-numeric port', { GMAIL_SMTP_PORT: 'abc' }],
        ['secure=false', { GMAIL_SMTP_SECURE: 'false' }],
        ['invalid user email', { GMAIL_SMTP_USER: 'not-an-email' }],
        ['missing app password', { GMAIL_SMTP_APP_PASSWORD: undefined }],
        ['short app password', { GMAIL_SMTP_APP_PASSWORD: 'short' }],
        ['missing DATABASE_URL', { DATABASE_URL: undefined }],
        ['non-postgres storage driver', { CIGAP_STORAGE_DRIVER: 'json' }],
        ['duplicate encryption key', { CIGAP_EMAIL_ENCRYPTION_KEY: process.env.OTP_HASH_SECRET }],
      ];

      for (const [label, override] of invalidCases) {
        await withTempEnv({ ...FULL_SYNTHETIC_SMTP_ENV, ...override }, () => {
          const st = getEmailOtpRuntimeStatus();
          assert.equal(st.mode, 'unconfigured_blocked', `Expected unconfigured_blocked for: ${label}`);
          assert.equal(resolveActiveEmailOtpProvider().provider, null);
        });
      }
    });

    // 3. Complete Gmail SMTP env returns real_gmail_smtp + invalid recipient email rejected (400)
    await runTest('3. Complete Gmail SMTP config yields real_gmail_smtp and invalid user email returns HTTP 400', async () => {
      await withTempEnv(FULL_SYNTHETIC_SMTP_ENV, async () => {
        const { status, provider } = resolveActiveEmailOtpProvider();
        assert.equal(status.mode, 'real_gmail_smtp');
        assert.equal(status.provider, 'gmail_smtp');
        assert.equal(status.realGmailSmtpReady, true);
        assert.equal(status.persistentDbReady, true);
        assert.equal(status.smtpUserConfigured, true);
        assert.ok(provider && provider.name === 'gmail_smtp');

        // Invalid email format rejected before DB or SMTP call (HTTP 400)
        const invalidEmailRes = await fetch(`${baseUrl}/api/otp/email/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            email: 'bukan-format-email',
            purpose: 'report_submission',
            consent: true,
          }),
        });
        assert.equal(invalidEmailRes.status, 400);
      });
    });

    // 4. Cryptographic OTP helpers, App Password normalization, email normalization & AES-256-GCM encryption
    await runTest('4. Cryptographic OTP generation, App Password whitespace cleanup, HMAC timing-safe check & AES-256-GCM email encryption', () => {
      const code = generateEmailOtpCode();
      assert.match(code, /^\d{6}$/);
      assert.equal(normalizeGmailAppPassword('abcd efgh ijkl mnop'), 'abcdefghijklmnop');
      assert.equal(normalizeGmailAppPassword('  ab cd\tef\ngh  '), 'abcdefgh');
      assert.equal(normalizeEmailAddress('  Warga.Test@Example.COM '), 'warga.test@example.com');
      assert.equal(normalizeEmailAddress('bad email@example.com'), null);
      assert.equal(normalizeEmailAddress('bad@localhost'), null);
      assert.equal(maskEmailAddress('warga.test@example.com'), 'wa***@example.com');

      const enc = encryptContactEmail('warga.rahasia@example.test');
      assert.ok(enc && enc.startsWith('enc:v1:'));
      assert.equal(enc.includes('rahasia'), false);
      assert.equal(decryptContactEmail(enc), 'warga.rahasia@example.test');

      const rHash = hashNormalizedEmail('warga.rahasia@example.test');
      const hmac = computeEmailOtpHmac({
        challengeId: 'eml_crypto_1',
        recipientHash: rHash,
        purpose: 'report_submission',
        otpCode: code,
      });
      assert.equal(timingSafeEmailOtpHashEquals(hmac, hmac), true);
      assert.equal(timingSafeEmailOtpHashEquals(hmac, '0'.repeat(64)), false);

      const grant = createSignedEmailVerificationGrant({
        challengeId: 'eml_crypto_1',
        recipientHash: rHash,
        purpose: 'report_submission',
        verifiedAt: new Date().toISOString(),
        expiresAtMs: Date.now() + 60_000,
      });
      const verified = verifySignedEmailVerificationGrant(grant.grantToken);
      assert.equal(verified.valid, true);
      assert.equal(verified.challengeId, 'eml_crypto_1');
      assert.equal(verifySignedEmailVerificationGrant(`${grant.grantToken}tampered`).valid, false);
    });

    // 5. Isolated OTP verification security flow (wrong code, valid verify, replay block, cooldown, rate limit)
    clearDevelopmentEmailOtpState();
    let validGrant = '';
    const testEmail = 'warga.ciputat@example.test';

    await runTest('5. OTP verify rejects wrong code, issues signed grant on match, blocks replay, and enforces cooldown & rate limit', async () => {
      const challengeId = 'eml_unit_verify_001';
      const otpCode = generateEmailOtpCode();
      const nowMs = Date.now();
      const reserved = await reserveEmailOtpChallenge(
        buildSyntheticChallenge({ challengeId, email: testEmail, otpCode, nowMs }),
        { windowMs: 15 * 60 * 1000, maxSendsPerWindow: 3, nowMs }
      );
      assert.equal(reserved.reserved, true);

      // Immediate second reservation blocked by cooldown
      const cooldownRes = await reserveEmailOtpChallenge(
        buildSyntheticChallenge({
          challengeId: 'eml_unit_cooldown_002',
          email: testEmail,
          otpCode: '111222',
          nowMs: nowMs + 10_000,
        }),
        { windowMs: 15 * 60 * 1000, maxSendsPerWindow: 3, nowMs: nowMs + 10_000 }
      );
      assert.equal(cooldownRes.reserved, false);
      assert.equal(cooldownRes.reason, 'cooldown');

      // Wrong OTP code rejected (400)
      const wrongCode = otpCode === '000000' ? '111111' : '000000';
      const wrongRes = await fetch(`${baseUrl}/api/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ challenge_id: challengeId, email: testEmail, otp: wrongCode }),
      });
      assert.equal(wrongRes.status, 400);

      // Valid OTP code verified (200 + verification_grant, zero OTP leak)
      const verifyRes = await fetch(`${baseUrl}/api/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ challenge_id: challengeId, email: testEmail, otp: otpCode }),
      });
      assert.equal(verifyRes.status, 200);
      const verifyJson = (await verifyRes.json()) as {
        verified: boolean;
        verification_grant: string;
      };
      assert.equal(verifyJson.verified, true);
      assert.ok(verifyJson.verification_grant.includes('.'));
      assert.equal(JSON.stringify(verifyJson).includes(otpCode), false);
      validGrant = verifyJson.verification_grant;

      // Replay verification on same challenge rejected (400)
      const replayRes = await fetch(`${baseUrl}/api/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ challenge_id: challengeId, email: testEmail, otp: otpCode }),
      });
      assert.equal(replayRes.status, 400);

      // Per-IP verification limiter counts malformed requests before challenge lookup.
      await withTempEnv({ EMAIL_OTP_MAX_VERIFY_PER_IP: '5' }, async () => {
        const verifyIp = '198.51.100.77';
        for (let i = 0; i < 5; i += 1) {
          const limited = await fetch(`${baseUrl}/api/otp/email/verify`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: baseUrl,
              'X-Forwarded-For': verifyIp,
            },
            body: JSON.stringify({ challenge_id: '', email: '', otp: '' }),
          });
          assert.equal(limited.status, 400, `Verify IP attempt ${i + 1} should reach validation`);
        }
        const blocked = await fetch(`${baseUrl}/api/otp/email/verify`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: baseUrl,
            'X-Forwarded-For': verifyIp,
          },
          body: JSON.stringify({ challenge_id: '', email: '', otp: '' }),
        });
        assert.equal(blocked.status, 429);
        assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
        const blockedJson = (await blocked.json()) as { verified: boolean };
        assert.equal(blockedJson.verified, false);
      });

      // Per-email send window rate limit (max 3 per 15 min)
      const rlEmail = 'ratelimit.tester@example.test';
      for (let i = 0; i < 3; i += 1) {
        const t = nowMs + i * 70_000;
        const r = await reserveEmailOtpChallenge(
          buildSyntheticChallenge({
            challengeId: `eml_rl_${i}`,
            email: rlEmail,
            otpCode: '123456',
            nowMs: t,
          }),
          { windowMs: 15 * 60 * 1000, maxSendsPerWindow: 3, nowMs: t }
        );
        assert.equal(r.reserved, true, `Send #${i + 1} should be allowed`);
      }
      const fourth = await reserveEmailOtpChallenge(
        buildSyntheticChallenge({
          challengeId: 'eml_rl_3',
          email: rlEmail,
          otpCode: '123456',
          nowMs: nowMs + 210_000,
        }),
        { windowMs: 15 * 60 * 1000, maxSendsPerWindow: 3, nowMs: nowMs + 210_000 }
      );
      assert.equal(fourth.reserved, false);
      assert.equal(fourth.reason, 'rate_limit');
    });

    // 6. Report submission binds to Email OTP grant, rejects mismatched email, persists CPT ticket, blocks grant replay
    let createdReport: ReportItem | null = null;
    let createdTrackingToken = '';

    await runTest('6. POST /api/reports binds Email OTP grant to email, persists CPT ticket, and prevents grant replay', async () => {
      const baseReportPayload = {
        title: 'Lubang besar di Jalan Otista Raya dekat pasar',
        description: 'Aspal berlubang cukup dalam di lajur kiri sehingga berbahaya bagi pengendara motor.',
        category: 'infrastruktur_fasilitas',
        kelurahan: 'Ciputat',
        locationName: 'Jalan Otista Raya, Ciputat',
        coordinates: { lat: -6.3145, lng: 106.7468 },
        reporterName: 'Budi Santoso',
        reporterPhone: '081234567890',
        isAnonymous: false,
      };

      const mismatchRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          ...baseReportPayload,
          reporterEmail: 'orang.lain@example.test',
          emailVerificationGrant: validGrant,
        }),
      });
      assert.equal(mismatchRes.status, 400, 'Grant bound to different email must be rejected');

      const createRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          ...baseReportPayload,
          reporterEmail: testEmail,
          emailVerificationGrant: validGrant,
          whatsappVerificationGrant: 'forged.wa.grant',
        }),
      });
      assert.equal(createRes.status, 201, `Expected 201 on valid report submission, got ${createRes.status}`);
      const createJson = (await createRes.json()) as {
        report: ReportItem;
        trackingToken: string;
      };
      assert.ok(isPersistedTicketId(createJson.report.id), `Invalid ticket ID: ${createJson.report.id}`);
      assert.ok(createJson.trackingToken.startsWith('CGP-'), 'Tracking token must be issued');
      assert.notEqual(
        createJson.report.contactVerificationStatus,
        'whatsapp_otp_verified',
        'Forged whatsappVerificationGrant must never produce whatsapp_otp_verified'
      );
      createdReport = createJson.report;
      createdTrackingToken = createJson.trackingToken;

      const replayReportRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          ...baseReportPayload,
          title: 'Laporan kedua mencoba replay grant email OTP',
          reporterEmail: testEmail,
          emailVerificationGrant: validGrant,
        }),
      });
      assert.equal(replayReportRes.status, 400, 'Reused Email OTP grant must be rejected');
    });

    // 7. Max attempts lockout (5 attempts -> 429) & expired OTP rejection (400)
    await runTest('7. Email OTP enforces max verification attempts lockout (429) and rejects expired OTP (400)', async () => {
      const lockoutEmail = 'lockout.tester@example.test';
      const lockoutId = 'eml_unit_lockout_001';
      const lockoutOtp = '739152';
      const rLock = await reserveEmailOtpChallenge(
        buildSyntheticChallenge({ challengeId: lockoutId, email: lockoutEmail, otpCode: lockoutOtp }),
        { windowMs: 15 * 60 * 1000, maxSendsPerWindow: 3 }
      );
      assert.equal(rLock.reserved, true);

      for (let i = 1; i <= 4; i += 1) {
        const res = await fetch(`${baseUrl}/api/otp/email/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({ challenge_id: lockoutId, email: lockoutEmail, otp: '999999' }),
        });
        assert.equal(res.status, 400, `Attempt ${i} should return 400`);
      }

      const fifthRes = await fetch(`${baseUrl}/api/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ challenge_id: lockoutId, email: lockoutEmail, otp: '999999' }),
      });
      assert.equal(fifthRes.status, 429, '5th failed attempt should trigger lockout (429)');

      const afterLockoutRes = await fetch(`${baseUrl}/api/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ challenge_id: lockoutId, email: lockoutEmail, otp: lockoutOtp }),
      });
      assert.equal(afterLockoutRes.status, 429, 'Verification after lockout must remain blocked');

      const expiredEmail = 'expired.otp@example.test';
      const expiredId = 'eml_expired_test_0001';
      const pastMs = Date.now() - 60_000;
      const rExp = await reserveEmailOtpChallenge(
        buildSyntheticChallenge({
          challengeId: expiredId,
          email: expiredEmail,
          otpCode: '654321',
          nowMs: pastMs - 300_000,
          expiresAtMs: pastMs,
          resendAvailableAtMs: pastMs - 240_000,
        }),
        { windowMs: 15 * 60 * 1000, maxSendsPerWindow: 3 }
      );
      assert.equal(rExp.reserved, true);

      const expiredVerifyRes = await fetch(`${baseUrl}/api/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ challenge_id: expiredId, email: expiredEmail, otp: '654321' }),
      });
      assert.equal(expiredVerifyRes.status, 400, 'Expired OTP must be rejected with HTTP 400');
    });

    // 8. Core tracking lookup + post-submission manual WhatsApp confirmation sharing
    await runTest('8. Persisted report works with public feed, tracking lookup, and manual WhatsApp confirmation sharing', async () => {
      assert.ok(createdReport, 'Expected createdReport from test 6');

      const listRes = await fetch(`${baseUrl}/api/reports`);
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as { reports: ReportItem[] };
      assert.ok(listJson.reports.some((r) => r.id === createdReport!.id));

      const lookupRes = await fetch(
        `${baseUrl}/api/tracking/lookup?ticket=${encodeURIComponent(createdReport!.id)}&token=${encodeURIComponent(createdTrackingToken)}`
      );
      assert.equal(lookupRes.status, 200);
      const lookupJson = (await lookupRes.json()) as { report: ReportItem };
      assert.equal(lookupJson.report.id, createdReport!.id);

      const waMessage = buildReportSubmissionWhatsAppMessage(createdReport!);
      const waUrl = generateReportSubmissionWhatsAppUrl(createdReport!);
      assert.ok(waUrl.startsWith('https://wa.me/?text='));
      assert.ok(waMessage.includes(`Nomor Laporan: ${createdReport!.id}`));
      assert.ok(waMessage.includes('Status: Menunggu Verifikasi'));
      assert.equal(waMessage.includes(createdTrackingToken), false);
      assert.equal(waMessage.includes(testEmail), false);
      assert.equal(waMessage.includes('081234567890'), false);
    });

    // 9. Gmail SMTP Nodemailer adapter unit test (isolated mocked transport — NOT live email delivery)
    await runTest('9. Gmail SMTP adapter uses smtp.gmail.com:465 TLS, builds exact CiGap template, & handles accepted/auth/timeout/connection errors safely', async () => {
      await withTempEnv(FULL_SYNTHETIC_SMTP_ENV, async () => {
        let capturedTransportOpts: {
          host: string;
          port: number;
          secure: boolean;
          auth: { user: string; pass: string };
        } | null = null;
        let capturedMail: {
          from: string;
          to: string;
          subject: string;
          text: string;
          html: string;
        } | null = null;
        let closeCalled = false;

        // 9a. SMTP accepted
        const okProvider = new GmailSmtpEmailOtpProvider((opts) => {
          capturedTransportOpts = opts;
          return {
            async sendMail(mail) {
              capturedMail = mail;
              return {
                messageId: '<unit-smtp-123@smtp.gmail.com>',
                accepted: [mail.to],
                rejected: [],
                response: '250 2.0.0 OK',
              };
            },
            close() {
              closeCalled = true;
            },
          };
        });

        const okResult = await okProvider.sendAuthenticationOtp({
          email: 'warga.asli@example.test',
          otpCode: '246810',
          challengeId: 'eml_smtp_ok_1',
          ttlMinutes: 5,
        });

        assert.ok(capturedTransportOpts);
        assert.equal(capturedTransportOpts!.host, 'smtp.gmail.com');
        assert.equal(capturedTransportOpts!.port, 465);
        assert.equal(capturedTransportOpts!.secure, true);
        assert.equal(capturedTransportOpts!.auth.user, 'cigap.synthetic.mailer@gmail.com');
        assert.equal(
          capturedTransportOpts!.auth.pass,
          'abcdefghijklmnop',
          'App Password separator spaces must be stripped for Nodemailer'
        );
        assert.equal(closeCalled, true, 'SMTP transport must be closed after sendMail');

        assert.ok(capturedMail);
        assert.equal(capturedMail!.from, 'CiGap <cigap.synthetic.mailer@gmail.com>');
        assert.equal(capturedMail!.to, 'warga.asli@example.test');
        assert.equal(capturedMail!.subject, 'Verifikasi Email Anda — CiGap');

        // Default OTP TTL remains strictly 300s (5 minutes), never 10 minutes
        assert.equal(getEmailOtpConfigValues().ttlSeconds, 300);

        for (const body of [capturedMail!.text, capturedMail!.html]) {
          assert.ok(body.includes('CiGap'));
          assert.ok(body.includes('Lapor Warga CiGap Ciputat'));
          assert.ok(body.includes('Halo, Warga Ciputat!'));
          assert.ok(
            body.includes(
              'Kami menerima permintaan verifikasi alamat email Anda untuk melanjutkan proses pengiriman laporan melalui CiGap.'
            )
          );
          assert.ok(body.includes('Gunakan kode verifikasi berikut untuk menyelesaikan proses tersebut.'));
          assert.ok(body.includes('246810'));
          assert.ok(body.includes('Berlaku selama 5 menit.'));
          assert.ok(
            body.includes(
              'Demi keamanan akun Anda, jangan membagikan kode verifikasi ini kepada siapa pun, termasuk pihak yang mengaku sebagai petugas CiGap.'
            )
          );
          assert.ok(
            body.includes('Jika Anda tidak merasa melakukan permintaan verifikasi, abaikan email ini.')
          );
          assert.ok(body.includes('CiGap — Lapor Warga CiGap Ciputat'));
          assert.ok(
            body.includes('Mewujudkan pelayanan publik yang lebih responsif, transparan, dan terintegrasi.')
          );
          assert.ok(body.includes('Email ini dikirim secara otomatis. Mohon tidak membalas email ini.'));
          assert.equal(body.includes('support@cigap.id'), false, 'Must never include unverified support address');
          assert.equal(body.includes('10 menit'), false, 'Must never show 10 menit TTL');
          assert.equal(body.includes('674129'), false, 'Must never hardcode reference mockup OTP code');
        }

        // Verify CiGap visual identity palette, table-based email layout, and zero scripts
        for (const hex of ['#263B35', '#78977A', '#F7F6F0', '#FFFFFF', '#202A27', '#E8F0E8']) {
          assert.ok(capturedMail!.html.includes(hex), `Expected CiGap brand color ${hex} in HTML email`);
        }
        assert.ok(capturedMail!.html.includes('<table role="presentation"'));
        assert.equal(/<script\b/i.test(capturedMail!.html), false, 'Email HTML must never include JavaScript');

        // Verify public mascot PNG exists on disk (exact PNG signature)
        const mascotDiskPath = path.resolve(
          process.cwd(),
          'public',
          EMAIL_OTP_MASCOT_PUBLIC_PATH.replace(/^\/+/, '')
        );
        assert.ok(fs.existsSync(mascotDiskPath), 'Public mascot asset must exist in public/assets/images/');
        const pngHeader = fs.readFileSync(mascotDiskPath).subarray(0, 8);
        assert.deepEqual(
          [...pngHeader],
          [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
          'Mascot asset must be a valid PNG image'
        );

        // Verify mascot HTTPS URL resolution from APP_URL & safe no-broken-image fallback
        await withTempEnv({ APP_URL: 'https://cigap.vercel.app', VERCEL_ENV: undefined, VERCEL_PROJECT_PRODUCTION_URL: undefined }, () => {
          const resolved = resolvePublicEmailMascotUrl();
          assert.equal(resolved, 'https://cigap.vercel.app/assets/images/cigap-mascot-email.png');
          const withMascot = buildCigapOtpEmailContent('839201', 5);
          assert.equal(withMascot.mascotImageUrl, resolved);
          assert.ok(withMascot.html.includes(`src="${resolved}"`));
          assert.ok(withMascot.html.includes('alt="Maskot CiGap — Lapor Warga CiGap Ciputat"'));
          assert.ok(withMascot.html.includes('border-radius:50%'));
          assert.ok(withMascot.html.includes('object-fit:cover'));
          assert.ok(withMascot.html.includes('839201'));
          assert.equal(withMascot.html.includes('246810'), false, 'OTP code must be strictly dynamic');
        });

        for (const unsafeUrl of [undefined, '', 'http://cigap.vercel.app', 'https://localhost:3000', 'https://127.0.0.1', 'https://192.168.1.10', '/assets/images/cigap-mascot-email.png']) {
          await withTempEnv({ APP_URL: unsafeUrl, VERCEL_ENV: undefined, VERCEL_PROJECT_PRODUCTION_URL: undefined }, () => {
            assert.equal(
              resolvePublicEmailMascotUrl(),
              null,
              `Non-public or non-HTTPS APP_URL "${String(unsafeUrl)}" must return null`
            );
            const fallbackEmail = buildCigapOtpEmailContent('519402', 5);
            assert.equal(fallbackEmail.mascotImageUrl, null);
            assert.equal(
              /<img\b/i.test(fallbackEmail.html),
              false,
              'Must not emit broken <img> when no public HTTPS APP_URL is configured'
            );
          });
        }

        assert.equal(okResult.ok, true);
        assert.equal(okResult.provider, 'gmail_smtp');
        assert.equal(okResult.deliveryStatus, 'sent');
        assert.equal(okResult.apiDeliveryStatus, 'accepted_by_smtp_server');
        assert.equal(okResult.providerMessageId, '<unit-smtp-123@smtp.gmail.com>');

        // 9b. SMTP rejected recipient fails closed
        const rejectedProvider = new GmailSmtpEmailOtpProvider(() => ({
          async sendMail(mail) {
            return {
              messageId: '<unit-rej@smtp.gmail.com>',
              accepted: [],
              rejected: [mail.to],
            };
          },
        }));
        const rejRes = await rejectedProvider.sendAuthenticationOtp({
          email: 'warga.asli@example.test',
          otpCode: '246810',
          challengeId: 'eml_smtp_rej_1',
          ttlMinutes: 5,
        });
        assert.equal(rejRes.ok, false);
        assert.equal(rejRes.errorCode, 'SMTP_RECIPIENT_REJECTED');

        // 9c. SMTP authentication failure, timeout, connection error — NEVER leaks OTP or App Password
        const errorCases: Array<{
          label: string;
          err: Error & { code?: string; responseCode?: number };
          expectedCode: string;
        }> = [
          {
            label: 'EAUTH 535',
            err: Object.assign(new Error('535-5.7.8 Username and Password not accepted'), {
              code: 'EAUTH',
              responseCode: 535,
            }),
            expectedCode: 'SMTP_AUTH_FAILED',
          },
          {
            label: 'ETIMEDOUT',
            err: Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' }),
            expectedCode: 'SMTP_TIMEOUT',
          },
          {
            label: 'ECONNREFUSED',
            err: Object.assign(new Error('connect ECONNREFUSED smtp.gmail.com:465'), {
              code: 'ECONNREFUSED',
            }),
            expectedCode: 'SMTP_CONNECTION_ERROR',
          },
          {
            label: 'ENOTFOUND',
            err: Object.assign(new Error('getaddrinfo ENOTFOUND smtp.gmail.com'), {
              code: 'ENOTFOUND',
            }),
            expectedCode: 'SMTP_CONNECTION_ERROR',
          },
        ];

        for (const tc of errorCases) {
          let closedOnErr = false;
          const failProvider = new GmailSmtpEmailOtpProvider(() => ({
            async sendMail() {
              throw tc.err;
            },
            close() {
              closedOnErr = true;
            },
          }));

          const res = await failProvider.sendAuthenticationOtp({
            email: 'warga.asli@example.test',
            otpCode: '246810',
            challengeId: `eml_smtp_err_${tc.label}`,
            ttlMinutes: 5,
          });
          assert.equal(closedOnErr, true, `Transport must close on ${tc.label}`);
          assert.equal(res.ok, false);
          assert.equal(res.deliveryStatus, 'failed');
          assert.equal(res.apiDeliveryStatus, 'failed');
          assert.equal(res.errorCode, tc.expectedCode);
          assert.equal((res.safeErrorMessage || '').includes('246810'), false);
          assert.equal((res.safeErrorMessage || '').includes('abcdefghijklmnop'), false);
          assert.equal((res.safeErrorMessage || '').includes('abcd efgh'), false);
        }
      });
    });

    // 10. PostgreSQL persistence guard & final Migration 003 (gmail_smtp-only email provider) verification
    await runTest('10. PostgreSQL OTP repo blocks in-memory fallback in cloud runtime & Migration 003 enforces gmail_smtp-only email provider rules', async () => {
      // Verify hardened cloud runtime forbids in-memory OTP storage
      await withTempEnv({ VERCEL: '1', VERCEL_ENV: 'production', NODE_ENV: 'production', CIGAP_STORAGE_DRIVER: 'json' }, async () => {
        await assert.rejects(
          () =>
            reserveEmailOtpChallenge(
              buildSyntheticChallenge({
                challengeId: 'eml_cloud_no_mem',
                email: 'warga@example.test',
                otpCode: '123456',
              }),
              { windowMs: 15 * 60 * 1000, maxSendsPerWindow: 3 }
            ),
          /Mode in-memory ditolak/
        );
      });

      // Verify Migration 003 enforces gmail_smtp-only email provider on BOTH otp_challenges
      // and notification_deliveries (preserving fcm for web_push), audits pre-change data
      // fail-closed without automatic mutation, uses canonical AST checks, verifies 001->002->003
      // provenance, replaces ONLY the 2 targeted CHECK constraints inside a single transaction,
      // and records both (version, description).
      const mig003Path = path.resolve(
        process.cwd(),
        'db',
        'migrations',
        '003_gmail_smtp_email_otp_provider.sql'
      );
      assert.ok(fs.existsSync(mig003Path), 'Migration 003_gmail_smtp_email_otp_provider.sql must exist');
      const migSql = fs.readFileSync(mig003Path, 'utf8').replace(/\r\n?/g, '\n');
      const executableSql = migSql
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');

      // Atomic transaction & 001 -> 002 -> 003 provenance
      assert.ok(/^\s*BEGIN;/m.test(executableSql), 'Migration 003 must begin an explicit transaction');
      assert.ok(/^\s*COMMIT;/m.test(executableSql), 'Migration 003 must commit its explicit transaction');
      assert.ok(executableSql.includes("'001_cigap_schema'"));
      assert.ok(executableSql.includes("'002_email_otp_and_notifications'"));
      assert.ok(executableSql.includes("'003_gmail_smtp_email_otp_provider'"));
      assert.ok(executableSql.includes('applied_002 < v_migs.applied_001'));
      assert.ok(executableSql.includes('applied_003 < v_chain.applied_002'));

      // Pre-change data audit: aborts on ANY email row with provider != 'gmail_smtp'
      assert.ok(
        executableSql.includes("WHERE channel = 'email'\n             AND provider IS DISTINCT FROM 'gmail_smtp'"),
        'Migration 003 pre-change data audit must detect any non-gmail_smtp email row'
      );

      // Exact Migration 002 baseline references (for fail-closed same-engine canonical AST check)
      assert.ok(
        executableSql.includes("CHECK (channel <> 'email' OR provider IN ('resend', 'simulated_dev'))"),
        'Migration 003 must validate against exact Migration 002 otp_challenges baseline'
      );
      assert.ok(
        executableSql.includes("(channel = 'email' AND provider = 'resend' AND push_subscription_id IS NULL)"),
        'Migration 003 must validate against exact Migration 002 notification_deliveries baseline'
      );

      // Exact FINAL Migration 003 target constraints: gmail_smtp ONLY for email, fcm for web_push
      assert.ok(
        executableSql.includes("CHECK (channel <> 'email' OR provider = 'gmail_smtp')"),
        'Migration 003 must restrict otp_challenges email channel strictly to gmail_smtp'
      );
      assert.ok(
        executableSql.includes("(channel = 'email' AND provider = 'gmail_smtp' AND push_subscription_id IS NULL)"),
        'Migration 003 must restrict notification_deliveries email channel strictly to gmail_smtp with push_subscription_id IS NULL'
      );
      assert.ok(
        executableSql.includes("OR (channel = 'web_push' AND provider = 'fcm')"),
        'Migration 003 must preserve fcm provider for web_push on notification_deliveries'
      );

      // Inspect every ADD CONSTRAINT statement: exactly 2, neither permits resend/simulated_dev/dev_mock
      const addConstraintMatches = Array.from(
        executableSql.matchAll(/ADD\s+CONSTRAINT\s+[\s\S]*?;/gi),
        (m) => m[0]
      );
      assert.equal(
        addConstraintMatches.length,
        2,
        `Migration 003 must contain exactly 2 ADD CONSTRAINT statements, found ${addConstraintMatches.length}`
      );
      for (const stmt of addConstraintMatches) {
        assert.equal(
          /resend|simulated_dev|dev_mock/i.test(stmt),
          false,
          `Final ADD CONSTRAINT must never allow resend, simulated_dev, or dev_mock: ${stmt}`
        );
      }
      assert.ok(
        addConstraintMatches.some(
          (s) =>
            s.includes('chk_otp_challenges_email_provider') &&
            s.includes("CHECK (channel <> 'email' OR provider = 'gmail_smtp')")
        ),
        'ADD CONSTRAINT for chk_otp_challenges_email_provider must strictly enforce provider = gmail_smtp'
      );
      assert.ok(
        addConstraintMatches.some(
          (s) =>
            s.includes('chk_notification_deliveries_channel_provider_sub') &&
            s.includes("(channel = 'email' AND provider = 'gmail_smtp' AND push_subscription_id IS NULL)") &&
            s.includes("OR (channel = 'web_push' AND provider = 'fcm')")
        ),
        'ADD CONSTRAINT for chk_notification_deliveries_channel_provider_sub must strictly enforce gmail_smtp for email and fcm for web_push'
      );

      // Inspect every DROP CONSTRAINT statement: strictly scoped to the 2 targeted CHECK constraints
      const dropConstraintMatches = Array.from(
        executableSql.matchAll(/DROP\s+CONSTRAINT\s+([a-z0-9_]+)/gi),
        (m) => m[1]
      ).sort();
      assert.deepEqual(
        dropConstraintMatches,
        [
          'chk_notification_deliveries_channel_provider_sub',
          'chk_otp_challenges_email_provider',
        ],
        'Migration 003 may only DROP the 2 targeted CHECK constraints inside the atomic transaction'
      );

      // Canonical AST checks, post-migration assertions, and schema_migrations (version, description)
      assert.ok(executableSql.includes('pg_get_constraintdef(c.oid, true)'));
      assert.ok(executableSql.includes('pg_my_temp_schema()'));
      assert.ok(executableSql.includes('ON COMMIT DROP'));
      assert.ok(executableSql.includes('convalidated IS DISTINCT FROM TRUE'));
      assert.ok(executableSql.includes('RAISE EXCEPTION'));
      assert.ok(executableSql.includes('ASSERT 003a FAIL'));
      assert.ok(executableSql.includes('ASSERT 003b FAIL'));
      assert.ok(executableSql.includes('ASSERT 003c FAIL'));
      assert.ok(
        /INSERT\s+INTO\s+public\.schema_migrations\s*\(\s*version\s*,\s*description\s*\)/i.test(executableSql),
        'Migration 003 must insert both version and NOT NULL description into public.schema_migrations'
      );
      assert.ok(/ON\s+CONFLICT\s*\(\s*version\s*\)\s+DO\s+NOTHING/i.test(executableSql));

      // Strictly zero destructive table/column drops or automatic data mutations
      assert.equal(
        /\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM|UPDATE\s+public\.)\b/i.test(executableSql),
        false,
        'Migration 003 must never contain DROP TABLE, DROP COLUMN, TRUNCATE, DELETE, or UPDATE statements'
      );
    });
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    for (const [key, val] of envBackup.entries()) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${passed + failed})\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal unit/security test error:', err);
  process.exit(1);
});
