#!/usr/bin/env tsx
/**
 * CiGap — Staging Connectivity & Readiness Verification CLI
 *
 * Verifies a live Vercel Staging deployment (PostgreSQL, Email OTP status,
 * removed WhatsApp OTP endpoints returning 404, Private Media Storage,
 * Production Preflight Checker, and optional authorized Staging Email OTP probe)
 * without exposing secrets or mutating Production.
 *
 * Usage:
 *   npm run verify:staging -- --url=https://<staging-domain>.vercel.app
 *
 * Optional authenticated preflight check (uses env CIGAP_ADMIN_PASSCODE or
 * CIGAP_STAGING_USERNAME + CIGAP_STAGING_PASSWORD from shell — never pass secrets in CLI args):
 *   CIGAP_ADMIN_PASSCODE=... npm run verify:staging -- --url=https://<staging-domain>.vercel.app
 *
 * Optional live Staging Email OTP delivery test (authorized test email ONLY):
 *   npm run verify:staging -- --url=https://<staging-domain>.vercel.app \
 *     --test-email=tester@example.com --confirm-staging-otp
 */
import 'dotenv/config';

function parseArgs(argv: string[]) {
  const urlArg = argv.find((a) => a.startsWith('--url='))?.slice('--url='.length) || '';
  const testEmail = argv.find((a) => a.startsWith('--test-email='))?.slice('--test-email='.length) || '';
  const confirmStagingOtp = argv.includes('--confirm-staging-otp');
  const baseUrl = (urlArg || process.env.CIGAP_STAGING_URL || '').trim().replace(/\/+$/, '');
  return { baseUrl, testEmail: testEmail.trim(), confirmStagingOtp };
}

// Minimal valid 1x1 PNG buffer for private upload smoke test
const VALID_1X1_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function main() {
  const { baseUrl, testEmail, confirmStagingOtp } = parseArgs(process.argv.slice(2));

  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    console.error(
      '[ERROR] Sertakan URL Staging melalui --url=https://<domain-staging>.vercel.app atau env CIGAP_STAGING_URL.'
    );
    process.exit(1);
  }

  console.log('==============================================================');
  console.log(`CIGAP STAGING VERIFICATION | Target: ${baseUrl}`);
  console.log('==============================================================');

  let failures = 0;
  const pass = (label: string, detail: string) => console.log(`[PASS] ${label}: ${detail}`);
  const warn = (label: string, detail: string) => console.log(`[WARN] ${label}: ${detail}`);
  const fail = (label: string, detail: string) => {
    failures += 1;
    console.error(`[FAIL] ${label}: ${detail}`);
  };

  // 1. Public Reports Baseline & Legacy 7 Reports Check
  try {
    const res = await fetch(`${baseUrl}/api/reports`, { signal: AbortSignal.timeout(10_000) });
    const data = (await res.json()) as { reports?: Array<{ id: string }> };
    if (res.ok && Array.isArray(data.reports)) {
      const ids = new Set(data.reports.map((r) => r.id));
      const legacyPresent = [
        'CPT-2026-001',
        'CPT-2026-002',
        'CPT-2026-003',
        'CPT-2026-004',
        'CPT-2026-005',
        'CPT-2026-006',
        'CPT-2026-007',
      ].filter((id) => ids.has(id)).length;
      if (legacyPresent >= 6) {
        pass('Public Reports & Legacy Baseline', `${data.reports.length} laporan terbaca (${legacyPresent}/7 laporan awal tampil publik; CPT-2026-007 berstatus ditolak disaring sesuai kebijakan publik).`);
      } else {
        fail('Public Reports & Legacy Baseline', `Hanya ${legacyPresent}/7 laporan awal ditemukan.`);
      }
    } else {
      fail('Public Reports & Legacy Baseline', `HTTP ${res.status}`);
    }
  } catch (err) {
    fail('Public Reports & Legacy Baseline', err instanceof Error ? err.message : String(err));
  }

  // 2. Email OTP Runtime Status (Gmail SMTP real delivery only — zero simulation modes)
  try {
    const res = await fetch(`${baseUrl}/api/otp/email/status`, {
      signal: AbortSignal.timeout(10_000),
    });
    const st = (await res.json()) as {
      mode?: string;
      provider?: string;
      realGmailSmtpReady?: boolean;
      persistentDbReady?: boolean;
      missingRequirements?: string[];
    };
    if (res.ok) {
      if (st.mode === 'real_gmail_smtp' && st.realGmailSmtpReady && st.persistentDbReady) {
        pass('Email OTP Runtime Mode', `mode=real_gmail_smtp, provider=${st.provider}, persistentDbReady=true`);
      } else if (st.mode === 'unconfigured_blocked') {
        warn(
          'Email OTP Runtime Mode',
          `mode=unconfigured_blocked, persistentDbReady=${st.persistentDbReady}. Belum lengkap: ${(st.missingRequirements || []).join('; ')}`
        );
      } else {
        fail('Email OTP Runtime Mode', `Mode tidak valid (${st.mode}). Hanya real_gmail_smtp atau unconfigured_blocked yang diizinkan.`);
      }
    } else {
      fail('Email OTP Runtime Mode', `HTTP ${res.status}`);
    }
  } catch (err) {
    fail('Email OTP Runtime Mode', err instanceof Error ? err.message : String(err));
  }

  // 3. Verify Removed WhatsApp OTP, Meta Webhook, and Email OTP Simulation Endpoints Return 404
  try {
    const [waStatusRes, waWebhookGet, waWebhookPost, emailSimRes] = await Promise.all([
      fetch(`${baseUrl}/api/otp/whatsapp/status`, { signal: AbortSignal.timeout(8_000) }),
      fetch(`${baseUrl}/api/webhooks/whatsapp`, { signal: AbortSignal.timeout(8_000) }),
      fetch(`${baseUrl}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ object: 'whatsapp_business_account', entry: [] }),
        signal: AbortSignal.timeout(8_000),
      }),
      fetch(`${baseUrl}/api/otp/email/dev-simulation/probe`, { signal: AbortSignal.timeout(8_000) }),
    ]);

    if (
      waStatusRes.status === 404 &&
      waWebhookGet.status === 404 &&
      waWebhookPost.status === 404 &&
      emailSimRes.status === 404
    ) {
      pass(
        'Removed Endpoints (WhatsApp OTP, Webhook, Email Simulation)',
        'GET /api/otp/whatsapp/status, GET/POST /api/webhooks/whatsapp, dan GET /api/otp/email/dev-simulation/probe seluruhnya mengembalikan HTTP 404'
      );
    } else {
      fail(
        'Removed Endpoints (WhatsApp OTP, Webhook, Email Simulation)',
        `Seharusnya seluruhnya 404, menerima waStatus=${waStatusRes.status}, webhookGET=${waWebhookGet.status}, webhookPOST=${waWebhookPost.status}, emailSim=${emailSimRes.status}`
      );
    }
  } catch (err) {
    fail('Removed Endpoints (WhatsApp OTP, Webhook, Email Simulation)', err instanceof Error ? err.message : String(err));
  }

  // 4. Private Media Upload & Access Control Check
  try {
    const upRes = await fetch(`${baseUrl}/api/uploads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: VALID_1X1_PNG_DATA_URL, prefix: 'staging-probe' }),
      signal: AbortSignal.timeout(15_000),
    });
    const upData = (await upRes.json().catch(() => ({}))) as {
      id?: string;
      url?: string;
      storageProvider?: string;
      isPrivate?: boolean;
      error?: string;
    };
    const validMediaId = typeof upData.id === 'string' && upData.id.startsWith('med-');
    const validProxyUrl = typeof upData.url === 'string' && upData.url.startsWith('/api/media/');
    if (upRes.ok && validMediaId && validProxyUrl) {
      const bareUrl = `${baseUrl}/api/media/${upData.id}`;
      const signedUrl = `${baseUrl}${upData.url}`;
      const [bareRes, signedRes] = await Promise.all([
        fetch(bareUrl, { signal: AbortSignal.timeout(10_000) }),
        fetch(signedUrl, { signal: AbortSignal.timeout(10_000) }),
      ]);
      if (bareRes.status === 403 && signedRes.status === 200) {
        pass(
          'Private Media Storage & Proxy Auth',
          `id=${upData.id}, provider=${upData.storageProvider || 'private'}, akses tanpa token diblokir (403), pratinjau bertoken sah (200)`
        );
      } else {
        fail(
          'Private Media Storage & Proxy Auth',
          `id=${upData.id}, bare=${bareRes.status} (harus 403), signed=${signedRes.status} (harus 200)`
        );
      }
    } else {
      fail(
        'Private Media Storage & Proxy Auth',
        `Upload gagal HTTP ${upRes.status}: id=${upData.id || 'missing'}, url=${upData.url || 'missing'}, error=${upData.error || 'unknown'}`
      );
    }
  } catch (err) {
    fail('Private Media Storage & Proxy Auth', err instanceof Error ? err.message : String(err));
  }

  // 5. Authenticated Production Preflight Checker (requires staff credentials or CIGAP_ADMIN_PASSCODE)
  const adminPasscode = process.env.CIGAP_ADMIN_PASSCODE?.trim();
  const staffUsername = process.env.CIGAP_STAGING_USERNAME?.trim();
  const staffPassword = process.env.CIGAP_STAGING_PASSWORD?.trim();
  if (adminPasscode || (staffUsername && staffPassword)) {
    try {
      const loginPayload = staffUsername && staffPassword
        ? { username: staffUsername, password: staffPassword }
        : { passcode: adminPasscode };
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
        },
        body: JSON.stringify(loginPayload),
        signal: AbortSignal.timeout(10_000),
      });
      const setCookie = loginRes.headers.get('set-cookie') || '';
      const cookiePair = setCookie.split(';')[0] || '';
      if (!loginRes.ok || !cookiePair) {
        fail('Staff Auth & Production Preflight', `Login petugas gagal (HTTP ${loginRes.status}).`);
      } else {
        const pfRes = await fetch(`${baseUrl}/api/admin/preflight`, {
          headers: { Cookie: cookiePair },
          signal: AbortSignal.timeout(20_000),
        });
        const pf = (await pfRes.json().catch(() => ({}))) as {
          overall?: { readyCount: number; totalCount: number; emailOtpProductionReady: boolean };
          items?: Array<{ order: number; status: string; label: string; summary: string }>;
        };
        if (pfRes.ok && pf.overall && Array.isArray(pf.items)) {
          console.log('--------------------------------------------------------------');
          console.log(
            `PREFLIGHT SCORE: ${pf.overall.readyCount}/${pf.overall.totalCount} READY | Email OTP Ready: ${
              pf.overall.emailOtpProductionReady ? 'YES' : 'NO'
            }`
          );
          for (const it of pf.items) {
            console.log(
              `  ${String(it.order).padStart(2, '0')}. [${it.status.padEnd(14)}] ${it.label}: ${it.summary}`
            );
          }
          console.log('--------------------------------------------------------------');
          if (pf.overall.readyCount === pf.overall.totalCount) {
            pass('Production Preflight', `${pf.overall.readyCount}/${pf.overall.totalCount} READY`);
          } else {
            warn(
              'Production Preflight',
              `${pf.overall.readyCount}/${pf.overall.totalCount} READY — selesaikan poin yang belum READY sebelum cutover.`
            );
          }
        } else {
          fail('Production Preflight', `HTTP ${pfRes.status}`);
        }
      }
    } catch (err) {
      fail('Staff Auth & Production Preflight', err instanceof Error ? err.message : String(err));
    }
  } else {
    warn(
      'Production Preflight',
      'Dilewati (set env CIGAP_ADMIN_PASSCODE atau CIGAP_STAGING_USERNAME + CIGAP_STAGING_PASSWORD untuk mengecek GET /api/admin/preflight).'
    );
  }

  // 6. Optional Real Staging Email OTP Delivery Probe (ONLY with explicit flag + authorized test email)
  if (testEmail && confirmStagingOtp) {
    try {
      const sendRes = await fetch(`${baseUrl}/api/otp/email/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ email: testEmail, purpose: 'report_submission', consent: true }),
        signal: AbortSignal.timeout(15_000),
      });
      const sendData = (await sendRes.json().catch(() => ({}))) as {
        challenge_id?: string;
        delivery_status?: string;
        mode?: string;
        error?: string;
      };
      if (
        sendRes.ok &&
        sendData.challenge_id &&
        sendData.mode === 'real_gmail_smtp' &&
        sendData.delivery_status === 'accepted_by_smtp_server'
      ) {
        pass(
          'Real Staging Email OTP Request Accepted by Gmail SMTP',
          `Permintaan diterima server Gmail SMTP (challenge_id=${sendData.challenge_id}, delivery_status=${sendData.delivery_status}). Periksa kotak masuk/spam email pengujian untuk memverifikasi penerimaan nyata.`
        );
        // Verify wrong code is rejected
        const badVerify = await fetch(`${baseUrl}/api/otp/email/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({
            challenge_id: sendData.challenge_id,
            email: testEmail,
            otp: '000000',
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (badVerify.status === 400) {
          pass('Real Staging Email OTP Reject Wrong Code', 'Kode salah ditolak (HTTP 400)');
        } else {
          fail('Real Staging Email OTP Reject Wrong Code', `HTTP ${badVerify.status}`);
        }
        // Verify resend cooldown is enforced
        const cooldownRes = await fetch(`${baseUrl}/api/otp/email/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({ email: testEmail, purpose: 'report_submission', consent: true }),
          signal: AbortSignal.timeout(10_000),
        });
        if (cooldownRes.status === 429) {
          pass('Real Staging Email OTP Resend Cooldown', 'Cooldown aktif (HTTP 429)');
        } else {
          warn('Real Staging Email OTP Resend Cooldown', `Menerima HTTP ${cooldownRes.status}`);
        }
      } else {
        fail(
          'Real Staging Email OTP Delivery',
          `HTTP ${sendRes.status} (mode=${sendData.mode || 'none'}): ${sendData.error || 'gagal'}`
        );
      }
    } catch (err) {
      fail('Real Staging Email OTP Delivery', err instanceof Error ? err.message : String(err));
    }
  } else if (testEmail) {
    warn(
      'Real Staging Email OTP Delivery',
      'Tambahkan flag --confirm-staging-otp untuk mengonfirmasi pengiriman Email OTP ke alamat pengujian berizin.'
    );
  }

  console.log('==============================================================');
  console.log(failures === 0 ? 'STAGING VERIFICATION COMPLETED (0 FAILURES)' : `STAGING VERIFICATION FINISHED WITH ${failures} FAILURE(S)`);
  console.log('==============================================================');
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error('[VERIFY STAGING ERROR]', err instanceof Error ? err.message : err);
  process.exit(1);
});
