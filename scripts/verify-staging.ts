#!/usr/bin/env tsx
/**
 * CiGap — Staging Connectivity & Readiness Verification CLI
 *
 * Verifies a live Vercel Staging deployment (PostgreSQL, Private Media Storage,
 * Webhook HMAC fail-closed, 13-Point Preflight Checker, and optional authorized
 * Staging WhatsApp OTP probe) without exposing secrets or mutating Production.
 *
 * Usage:
 *   npm run verify:staging -- --url=https://<staging-domain>.vercel.app
 *
 * Optional authenticated preflight check (uses env CIGAP_ADMIN_PASSCODE or
 * CIGAP_STAGING_USERNAME + CIGAP_STAGING_PASSWORD from shell — never pass secrets in CLI args):
 *   CIGAP_ADMIN_PASSCODE=... npm run verify:staging -- --url=https://<staging-domain>.vercel.app
 *
 * Optional live Staging WhatsApp OTP delivery test (authorized test number ONLY):
 *   npm run verify:staging -- --url=https://<staging-domain>.vercel.app \
 *     --test-phone=+62812XXXXXXXX --confirm-staging-otp
 */
import 'dotenv/config';
import crypto from 'crypto';

function parseArgs(argv: string[]) {
  const urlArg = argv.find((a) => a.startsWith('--url='))?.slice('--url='.length) || '';
  const testPhone = argv.find((a) => a.startsWith('--test-phone='))?.slice('--test-phone='.length) || '';
  const confirmStagingOtp = argv.includes('--confirm-staging-otp');
  const baseUrl = (urlArg || process.env.CIGAP_STAGING_URL || '').trim().replace(/\/+$/, '');
  return { baseUrl, testPhone: testPhone.trim(), confirmStagingOtp };
}

// Minimal valid 1x1 PNG buffer for private upload smoke test
const VALID_1X1_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function main() {
  const { baseUrl, testPhone, confirmStagingOtp } = parseArgs(process.argv.slice(2));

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

  // 2. OTP Runtime Status (verify simulation is NOT active on Staging/Production)
  try {
    const res = await fetch(`${baseUrl}/api/otp/whatsapp/status`, {
      signal: AbortSignal.timeout(10_000),
    });
    const st = (await res.json()) as {
      mode?: string;
      provider?: string;
      isSimulation?: boolean;
      realWhatsAppReady?: boolean;
      persistentDbReady?: boolean;
      missingRequirements?: string[];
    };
    if (res.ok) {
      if (st.isSimulation) {
        warn('OTP Runtime Mode', `Mode simulasi aktif (${st.mode}). Pada Vercel Staging/Production, simulasi wajib nonaktif.`);
      } else if (st.mode === 'real_whatsapp' && st.persistentDbReady) {
        pass('OTP Runtime Mode', `mode=real_whatsapp, provider=${st.provider}, persistentDbReady=true`);
      } else {
        warn(
          'OTP Runtime Mode',
          `mode=${st.mode}, persistentDbReady=${st.persistentDbReady}. Belum lengkap: ${(st.missingRequirements || []).join('; ')}`
        );
      }
    } else {
      fail('OTP Runtime Mode', `HTTP ${res.status}`);
    }
  } catch (err) {
    fail('OTP Runtime Mode', err instanceof Error ? err.message : String(err));
  }

  // 3. Webhook Fail-Closed Verification (GET invalid token & POST invalid signature MUST return 403)
  try {
    const getBad = await fetch(
      `${baseUrl}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=invalid_probe_token&hub.challenge=12345`,
      { signal: AbortSignal.timeout(8_000) }
    );
    if (getBad.status === 403) {
      pass('Webhook GET Reject Invalid Token', 'HTTP 403 (fail-closed)');
    } else {
      fail('Webhook GET Reject Invalid Token', `Seharusnya 403, menerima HTTP ${getBad.status}`);
    }

    const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
    if (verifyToken) {
      const challenge = `probe-${crypto.randomBytes(4).toString('hex')}`;
      const getGood = await fetch(
        `${baseUrl}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(verifyToken)}&hub.challenge=${encodeURIComponent(challenge)}`,
        { signal: AbortSignal.timeout(8_000) }
      );
      const bodyText = await getGood.text();
      if (getGood.status === 200 && bodyText === challenge) {
        pass('Webhook GET Valid Verify Token', 'HTTP 200 + challenge cocok');
      } else {
        fail('Webhook GET Valid Verify Token', `HTTP ${getGood.status} (periksa kecocokan WHATSAPP_WEBHOOK_VERIFY_TOKEN)`);
      }
    }

    const postNoSig = await fetch(`${baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ object: 'whatsapp_business_account', entry: [] }),
      signal: AbortSignal.timeout(8_000),
    });
    if (postNoSig.status === 403) {
      pass('Webhook POST Reject Missing Signature', 'HTTP 403 (fail-closed)');
    } else {
      fail('Webhook POST Reject Missing Signature', `Seharusnya 403, menerima HTTP ${postNoSig.status}`);
    }

    const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
    if (appSecret) {
      const rawPayload = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
      const validSig = `sha256=${crypto
        .createHmac('sha256', appSecret)
        .update(Buffer.from(rawPayload, 'utf8'))
        .digest('hex')}`;
      const postValidSig = await fetch(`${baseUrl}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hub-signature-256': validSig,
        },
        body: rawPayload,
        signal: AbortSignal.timeout(8_000),
      });
      if (postValidSig.status === 200) {
        pass('Webhook POST Valid HMAC-SHA256 Raw Body', 'HTTP 200 diterima');
      } else {
        fail('Webhook POST Valid HMAC-SHA256 Raw Body', `HTTP ${postValidSig.status} (periksa WHATSAPP_APP_SECRET di server)`);
      }
    }
  } catch (err) {
    fail('Webhook Security Check', err instanceof Error ? err.message : String(err));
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

  // 5. Authenticated 13-Point Production Preflight Checker (requires staff credentials or CIGAP_ADMIN_PASSCODE)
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
        fail('Staff Auth & 13-Point Preflight', `Login petugas gagal (HTTP ${loginRes.status}).`);
      } else {
        const pfRes = await fetch(`${baseUrl}/api/admin/preflight?refresh=1`, {
          headers: { Cookie: cookiePair },
          signal: AbortSignal.timeout(20_000),
        });
        const pf = (await pfRes.json().catch(() => ({}))) as {
          overall?: { readyCount: number; totalCount: number; whatsappOtpProductionReady: boolean };
          items?: Array<{ order: number; status: string; label: string; summary: string }>;
        };
        if (pfRes.ok && pf.overall && Array.isArray(pf.items)) {
          console.log('--------------------------------------------------------------');
          console.log(
            `PREFLIGHT SCORE: ${pf.overall.readyCount}/${pf.overall.totalCount} READY | WA OTP Ready: ${
              pf.overall.whatsappOtpProductionReady ? 'YES' : 'NO'
            }`
          );
          for (const it of pf.items) {
            console.log(
              `  ${String(it.order).padStart(2, '0')}. [${it.status.padEnd(14)}] ${it.label}: ${it.summary}`
            );
          }
          console.log('--------------------------------------------------------------');
          if (pf.overall.readyCount === pf.overall.totalCount) {
            pass('13-Point Production Preflight', '13/13 READY');
          } else {
            warn(
              '13-Point Production Preflight',
              `${pf.overall.readyCount}/${pf.overall.totalCount} READY — selesaikan poin yang belum READY sebelum cutover.`
            );
          }
        } else {
          fail('13-Point Production Preflight', `HTTP ${pfRes.status}`);
        }
      }
    } catch (err) {
      fail('Staff Auth & 13-Point Preflight', err instanceof Error ? err.message : String(err));
    }
  } else {
    warn(
      '13-Point Production Preflight',
      'Dilewati (set env CIGAP_ADMIN_PASSCODE atau CIGAP_STAGING_USERNAME + CIGAP_STAGING_PASSWORD untuk mengecek GET /api/admin/preflight).'
    );
  }

  // 6. Optional Real Staging WhatsApp OTP Delivery Probe (ONLY with explicit flag + authorized test phone)
  if (testPhone && confirmStagingOtp) {
    try {
      const sendRes = await fetch(`${baseUrl}/api/otp/whatsapp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: testPhone, purpose: 'report_submission' }),
        signal: AbortSignal.timeout(15_000),
      });
      const sendData = (await sendRes.json().catch(() => ({}))) as {
        challengeId?: string;
        provider?: string;
        deliveryStatus?: string;
        error?: string;
      };
      if (sendRes.ok && sendData.challengeId && sendData.provider === 'meta_cloud_api') {
        pass(
          'Real Staging OTP Delivery',
          `Terkirim via meta_cloud_api (challengeId=${sendData.challengeId}, status=${sendData.deliveryStatus}). Periksa WhatsApp nomor pengujian.`
        );
        // Verify wrong code is rejected
        const badVerify = await fetch(`${baseUrl}/api/otp/whatsapp/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challengeId: sendData.challengeId, otpCode: '000000' }),
          signal: AbortSignal.timeout(10_000),
        });
        if (badVerify.status === 400) {
          pass('Real Staging OTP Reject Wrong Code', 'Kode salah ditolak (HTTP 400)');
        } else {
          fail('Real Staging OTP Reject Wrong Code', `HTTP ${badVerify.status}`);
        }
        // Verify resend cooldown is enforced
        const cooldownRes = await fetch(`${baseUrl}/api/otp/whatsapp/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: testPhone, purpose: 'report_submission' }),
          signal: AbortSignal.timeout(10_000),
        });
        if (cooldownRes.status === 429) {
          pass('Real Staging OTP Resend Cooldown', 'Cooldown aktif (HTTP 429)');
        } else {
          warn('Real Staging OTP Resend Cooldown', `Menerima HTTP ${cooldownRes.status}`);
        }
      } else {
        fail(
          'Real Staging OTP Delivery',
          `HTTP ${sendRes.status} (provider=${sendData.provider || 'none'}): ${sendData.error || 'gagal'}`
        );
      }
    } catch (err) {
      fail('Real Staging OTP Delivery', err instanceof Error ? err.message : String(err));
    }
  } else if (testPhone) {
    warn(
      'Real Staging OTP Delivery',
      'Tambahkan flag --confirm-staging-otp untuk mengonfirmasi pengiriman OTP ke nomor pengujian berizin.'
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
