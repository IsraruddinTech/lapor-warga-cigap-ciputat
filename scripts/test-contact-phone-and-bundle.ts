#!/usr/bin/env tsx
/**
 * CiGap — Contact Phone Encryption Compatibility & API Bundle Verification Suite
 *
 * Purely local isolated suite (synthetic test secrets only; zero Production DB/network side effects):
 *  1. New phone encryption (AES-256-GCM enc:v1:...) round-trips cleanly & is idempotent
 *  2. Historical ciphertext format compatibility (exact pre-refactoring server/whatsappOtp.ts algorithm)
 *     including CIGAP_PHONE_ENCRYPTION_KEY, OTP_HASH_SECRET fallback, legacy plaintext, & HMAC hash
 *  3. Corrupted/tampered/malformed ciphertexts & wrong keys fail safely (return null, never throw)
 *  4. E.164 normalization & phone masking protect private digits
 *  5. Private phone numbers NEVER leak into public GET /api/reports or /api/tracking/lookup responses
 *  6. Rebuilt api/index.js bundle contains ZERO WhatsApp OTP / Meta webhook code and INCLUDES Email OTP + contactPhone
 *  7. Build-time static assets manifest (server/generated/staticAssetsManifest.ts) is valid & complete
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  decryptContactPhone,
  encryptContactPhone,
  hashNormalizedPhone,
  maskE164Phone,
  normalizePhoneToE164,
  timingSafeHexEquals,
} from '../server/contactPhone.ts';
import { STATIC_ASSETS_MANIFEST } from '../server/generated/staticAssetsManifest.ts';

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

const ENV_KEYS = [
  'CIGAP_PHONE_ENCRYPTION_KEY',
  'OTP_HASH_SECRET',
  'VERCEL',
  'VERCEL_ENV',
  'NODE_ENV',
  'CIGAP_STORAGE_DRIVER',
  'CIGAP_DATA_DIR',
  'DATABASE_URL',
  'DATABASE_URL_UNPOOLED',
] as const;

async function withEnv<T>(
  overrides: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>,
  fn: () => Promise<T> | T
): Promise<T> {
  const backup = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    backup.set(key, process.env[key]);
  }
  try {
    for (const key of ENV_KEYS) {
      if (Object.prototype.hasOwnProperty.call(overrides, key)) {
        const val = overrides[key];
        if (val === undefined) delete process.env[key];
        else process.env[key] = val;
      }
    }
    return await fn();
  } finally {
    for (const [key, val] of backup.entries()) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
}

/**
 * Exact pre-refactoring historical encryption formula from original server/whatsappOtp.ts
 * (verified verbatim against pre-rebuild api/index.js lines 1434-1449).
 */
function legacyEncryptContactPhoneFixture(plainPhone: string, rawKeyMaterial: string): string {
  const key = crypto
    .createHash('sha256')
    .update(`cigap-contact-v1:${rawKeyMaterial}`, 'utf8')
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainPhone, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

async function main(): Promise<void> {
  console.log('\n=== CIGAP Contact Phone Compatibility & API Bundle Audit Suite ===\n');

  const SYNTHETIC_PHONE_KEY = 'synthetic-test-phone-enc-key-0123456789abcdef0123456789abcdef';
  const SYNTHETIC_OTP_SECRET = 'synthetic-test-otp-hash-secret-fedcba9876543210fedcba9876543210';
  const WRONG_PHONE_KEY = 'synthetic-wrong-phone-enc-key-99999999999999999999999999999999';

  // 1. New phone encryption round-trip & idempotency
  await runTest('1. New contact phone encrypts to AES-256-GCM enc:v1 format, decrypts accurately, and is idempotent', async () => {
    await withEnv(
      { CIGAP_PHONE_ENCRYPTION_KEY: SYNTHETIC_PHONE_KEY, OTP_HASH_SECRET: SYNTHETIC_OTP_SECRET },
      () => {
        const rawPhone = '+6281234567890';
        const enc1 = encryptContactPhone(rawPhone);
        const enc2 = encryptContactPhone(rawPhone);

        assert.ok(enc1 && enc1.startsWith('enc:v1:'), 'Encrypted payload must start with enc:v1:');
        assert.ok(enc2 && enc2.startsWith('enc:v1:'));
        assert.notEqual(enc1, enc2, 'Random 12-byte IV must produce distinct ciphertexts per encryption');
        assert.equal(enc1.includes('81234567890'), false, 'Ciphertext must never contain plaintext digits');

        const parts = enc1.split(':');
        assert.equal(parts.length, 5);
        assert.match(parts[2], /^[0-9a-f]{24}$/i, 'IV must be 12 bytes (24 hex chars)');
        assert.match(parts[3], /^[0-9a-f]{32}$/i, 'GCM auth tag must be 16 bytes (32 hex chars)');
        assert.match(parts[4], /^[0-9a-f]+$/i, 'Ciphertext must be hex-encoded');

        assert.equal(decryptContactPhone(enc1), rawPhone);
        assert.equal(decryptContactPhone(enc2), rawPhone);
        // Idempotent pass-through for already encrypted values
        assert.equal(encryptContactPhone(enc1), enc1);
        assert.equal(encryptContactPhone('   '), undefined);
        assert.equal(encryptContactPhone(null), undefined);
      }
    );
  });

  // 2. Historical ciphertext compatibility (exact pre-refactoring formula + fallback key + legacy plaintext + HMAC hash)
  await runTest('2. Historical enc:v1 ciphertext, OTP_HASH_SECRET fallback, legacy plaintext, and HMAC hash stay 100% compatible', async () => {
    const samplePhone = '+6281987654321';

    // 2a. Historical fixture encrypted with CIGAP_PHONE_ENCRYPTION_KEY
    const historicalWithPhoneKey = legacyEncryptContactPhoneFixture(samplePhone, SYNTHETIC_PHONE_KEY);
    await withEnv(
      { CIGAP_PHONE_ENCRYPTION_KEY: SYNTHETIC_PHONE_KEY, OTP_HASH_SECRET: SYNTHETIC_OTP_SECRET },
      () => {
        assert.equal(decryptContactPhone(historicalWithPhoneKey), samplePhone);
        // Legacy unencrypted record from historical cigap-db.json remains readable
        assert.equal(decryptContactPhone('081987654321'), '081987654321');
        // HMAC-SHA256 phone hash preserves exact domain separation `cigap-phone-e164:<e164>`
        const expectedLegacyHash = crypto
          .createHmac('sha256', SYNTHETIC_OTP_SECRET)
          .update(`cigap-phone-e164:${samplePhone}`, 'utf8')
          .digest('hex');
        const actualHash = hashNormalizedPhone(samplePhone);
        assert.equal(actualHash, expectedLegacyHash);
        assert.equal(timingSafeHexEquals(actualHash, expectedLegacyHash), true);
      }
    );

    // 2b. Historical fixture encrypted when only OTP_HASH_SECRET was set (fallback key derivation)
    const historicalWithFallbackKey = legacyEncryptContactPhoneFixture(samplePhone, SYNTHETIC_OTP_SECRET);
    await withEnv(
      { CIGAP_PHONE_ENCRYPTION_KEY: undefined, OTP_HASH_SECRET: SYNTHETIC_OTP_SECRET },
      () => {
        assert.equal(decryptContactPhone(historicalWithFallbackKey), samplePhone);
      }
    );
  });

  // 3. Corrupted, tampered, malformed, and wrong-key payloads fail closed safely
  await runTest('3. Corrupted, tampered, malformed enc:v1 strings and wrong keys return null safely', async () => {
    const validCipher = legacyEncryptContactPhoneFixture('+6281200009999', SYNTHETIC_PHONE_KEY);
    const parts = validCipher.split(':');

    // Flip last hex char of ciphertext & auth tag
    const flipHex = (hex: string) =>
      `${hex.slice(0, -1)}${hex.endsWith('0') ? '1' : '0'}`;
    const tamperedCipher = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}:${flipHex(parts[4])}`;
    const tamperedTag = `${parts[0]}:${parts[1]}:${parts[2]}:${flipHex(parts[3])}:${parts[4]}`;
    const badIvHex = `enc:v1:zzzzzzzzzzzzzzzzzzzzzzzz:${parts[3]}:${parts[4]}`;
    const shortIv = `enc:v1:abcd:${parts[3]}:${parts[4]}`;
    const badTagLen = `enc:v1:${parts[2]}:abcd:${parts[4]}`;
    const emptyCipher = `enc:v1:${parts[2]}:${parts[3]}:`;
    const oddHexCipher = `enc:v1:${parts[2]}:${parts[3]}:abc`;
    const wrongSegmentCount = 'enc:v1:onlythree';

    await withEnv({ CIGAP_PHONE_ENCRYPTION_KEY: SYNTHETIC_PHONE_KEY }, () => {
      for (const bad of [
        tamperedCipher,
        tamperedTag,
        badIvHex,
        shortIv,
        badTagLen,
        emptyCipher,
        oddHexCipher,
        wrongSegmentCount,
        '',
        '   ',
        null,
        undefined,
      ]) {
        assert.equal(decryptContactPhone(bad), null, `Expected null for invalid payload: ${String(bad)}`);
      }
    });

    // Wrong decryption key must fail GCM auth tag verification and return null
    await withEnv({ CIGAP_PHONE_ENCRYPTION_KEY: WRONG_PHONE_KEY }, () => {
      assert.equal(decryptContactPhone(validCipher), null);
    });
  });

  // 4. E.164 normalization & phone masking
  await runTest('4. normalizePhoneToE164 and maskE164Phone normalize accurately and protect private digits', () => {
    for (const input of [
      '0812-3456-7890',
      '+62 812 3456 7890',
      '6281234567890',
      '006281234567890',
      '81234567890',
      '(0812) 3456.7890',
    ]) {
      assert.equal(normalizePhoneToE164(input), '+6281234567890', `Failed normalizing ${input}`);
    }

    for (const invalid of ['', '   ', '12345', 'abc08123456789', '+62812', '08123456789012345678']) {
      assert.equal(normalizePhoneToE164(invalid), null, `Expected null for invalid phone: ${invalid}`);
    }

    const masked = maskE164Phone('0812-3456-7890');
    assert.ok(masked.startsWith('+62812'));
    assert.ok(masked.endsWith('890'));
    assert.ok(masked.includes('*'));
    assert.equal(masked.includes('34567'), false);
    assert.equal(maskE164Phone(null), '***');
    assert.equal(maskE164Phone('12345'), '***');
  });

  // 5. Private phone never leaks in public API responses
  await runTest('5. Private contact phone never leaks to public GET /api/reports or /api/tracking/lookup', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-phone-leak-test-'));
    const sentinelPhone = '081277776666';
    const sentinelE164 = '+6281277776666';

    await withEnv(
      {
        VERCEL: undefined,
        VERCEL_ENV: undefined,
        NODE_ENV: 'development',
        CIGAP_STORAGE_DRIVER: 'json',
        CIGAP_DATA_DIR: tmpDir,
        CIGAP_PHONE_ENCRYPTION_KEY: SYNTHETIC_PHONE_KEY,
        OTP_HASH_SECRET: SYNTHETIC_OTP_SECRET,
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

          const createRes = await fetch(`${baseUrl}/api/reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: baseUrl },
            body: JSON.stringify({
              title: 'Saluran air mampet di Jl. Dewi Sartika Ciputat',
              description: 'Air meluap ke jalan setiap kali turun hujan deras di sore hari.',
              category: 'lingkungan',
              kelurahan: 'Ciputat',
              locationName: 'Jl. Dewi Sartika, Ciputat',
              coordinates: { lat: -6.3118, lng: 106.7455 },
              reporterName: 'Andi Pratama',
              reporterPhone: sentinelPhone,
              isAnonymous: false,
            }),
          });
          assert.equal(createRes.status, 201);
          const created = (await createRes.json()) as {
            report: { id: string };
            trackingToken: string;
          };

          const [listRes, detailRes, trackRes] = await Promise.all([
            fetch(`${baseUrl}/api/reports`),
            fetch(`${baseUrl}/api/reports/${encodeURIComponent(created.report.id)}`),
            fetch(
              `${baseUrl}/api/tracking/lookup?ticket=${encodeURIComponent(created.report.id)}&token=${encodeURIComponent(created.trackingToken)}`
            ),
          ]);

          assert.equal(listRes.status, 200);
          assert.equal(detailRes.status, 200);
          assert.equal(trackRes.status, 200);

          for (const rawBody of await Promise.all([
            listRes.text(),
            detailRes.text(),
            trackRes.text(),
          ])) {
            assert.equal(rawBody.includes(sentinelPhone), false, 'Raw local phone leaked');
            assert.equal(rawBody.includes(sentinelE164), false, 'E.164 phone leaked');
            assert.equal(rawBody.includes('77776666'), false, 'Phone suffix leaked');
            assert.equal(rawBody.includes('enc:v1:'), false, 'Encrypted phone ciphertext leaked');
          }
        } finally {
          if (server) {
            await new Promise<void>((resolve) => server!.close(() => resolve()));
          }
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      }
    );
  });

  // 6. Rebuilt api/index.js bundle verification
  await runTest('6. Rebuilt api/index.js contains ZERO Resend / WhatsApp OTP / simulation code and includes Gmail SMTP Email OTP + contactPhone', () => {
    const bundlePath = path.resolve(process.cwd(), 'api', 'index.js');
    assert.ok(fs.existsSync(bundlePath), 'api/index.js must exist');
    const bundle = fs.readFileSync(bundlePath, 'utf8');
    assert.ok(bundle.length > 10_000, 'api/index.js bundle appears unexpectedly empty');

    const forbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
      { label: 'server/whatsappOtp', regex: /server\/whatsappOtp/i },
      { label: '/api/otp/whatsapp', regex: /\/api\/otp\/whatsapp/i },
      { label: '/api/webhooks/whatsapp', regex: /\/api\/webhooks\/whatsapp/i },
      { label: '/api/otp/email/dev-simulation', regex: /\/api\/otp\/email\/dev-simulation/i },
      { label: 'DevMockEmailOtpProvider', regex: /DevMockEmailOtpProvider/ },
      { label: 'getEmailOtpDevSimulationPreview', regex: /getEmailOtpDevSimulationPreview/ },
      { label: 'devSimulationInbox', regex: /devSimulationInbox/ },
      { label: 'dev_mock', regex: /\bdev_mock\b/ },
      { label: 'simulated_dev', regex: /\bsimulated_dev\b/ },
      { label: 'api.resend.com', regex: /api\.resend\.com/i },
      { label: 'RESEND_API_KEY', regex: /RESEND_API_KEY/ },
      { label: 'RESEND_FROM_EMAIL', regex: /RESEND_FROM_EMAIL/ },
      { label: 'ResendEmailOtpProvider', regex: /ResendEmailOtpProvider/ },
      { label: 'real_resend', regex: /\breal_resend\b/ },
      { label: 'WHATSAPP_OTP', regex: /WHATSAPP_OTP/ },
      { label: 'WHATSAPP_PROVIDER', regex: /WHATSAPP_PROVIDER/ },
      { label: 'WHATSAPP_ACCESS_TOKEN', regex: /WHATSAPP_ACCESS_TOKEN/ },
      { label: 'WHATSAPP_APP_SECRET', regex: /WHATSAPP_APP_SECRET/ },
      { label: 'WHATSAPP_PHONE_NUMBER_ID', regex: /WHATSAPP_PHONE_NUMBER_ID/ },
      { label: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN', regex: /WHATSAPP_WEBHOOK_VERIFY_TOKEN/ },
      { label: 'META_GRAPH_API_VERSION', regex: /META_GRAPH_API_VERSION/ },
      { label: 'meta_cloud_api', regex: /meta_cloud_api/i },
    ];

    for (const check of forbiddenPatterns) {
      assert.equal(
        check.regex.test(bundle),
        false,
        `Forbidden stale OTP/provider/simulation pattern "${check.label}" found inside api/index.js`
      );
    }

    // Active routes & Gmail SMTP modules MUST be present in the rebuilt bundle
    assert.ok(bundle.includes('/api/otp/email/status'), 'Bundle must contain /api/otp/email/status');
    assert.ok(bundle.includes('/api/otp/email/send'), 'Bundle must contain /api/otp/email/send');
    assert.ok(bundle.includes('/api/otp/email/verify'), 'Bundle must contain /api/otp/email/verify');
    assert.ok(bundle.includes('smtp.gmail.com'), 'Bundle must configure Gmail SMTP host');
    assert.ok(bundle.includes('real_gmail_smtp'), 'Bundle must emit real_gmail_smtp runtime mode');
    assert.ok(bundle.includes('accepted_by_smtp_server'), 'Bundle must emit accepted_by_smtp_server delivery status');
    assert.ok(bundle.includes('server/contactPhone.ts'), 'Bundle must be compiled with server/contactPhone.ts');
  });

  // 7. Static assets manifest validation
  await runTest('7. Build-time static assets manifest is generated and covers all 8 seed static images', () => {
    assert.equal(STATIC_ASSETS_MANIFEST.generated, true, 'STATIC_ASSETS_MANIFEST.generated must be true');
    assert.ok(Array.isArray(STATIC_ASSETS_MANIFEST.entries));
    const names = new Set(STATIC_ASSETS_MANIFEST.entries.map((e) => e.fileName));
    for (const requiredFile of [
      'pothole.jpg',
      'road_pothole_evidence_1789879667430.jpg',
      'streetlight.jpg',
      'streetlight_pju_evidence_1789879679606.jpg',
      'waste.jpg',
      'waste_cleanup_evidence_1789879692850.jpg',
      'drainage.jpg',
      'drainage_canal_evidence_1789879710573.jpg',
    ]) {
      assert.ok(names.has(requiredFile), `Missing required static asset in manifest: ${requiredFile}`);
    }
    for (const entry of STATIC_ASSETS_MANIFEST.entries) {
      assert.ok(entry.sizeBytes > 0, `Invalid sizeBytes for ${entry.fileName}`);
      assert.match(entry.sha256, /^[0-9a-f]{64}$/i, `Invalid sha256 for ${entry.fileName}`);
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${passed + failed})\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal contact phone / bundle test error:', err);
  process.exit(1);
});
