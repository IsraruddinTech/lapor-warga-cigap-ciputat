import crypto from 'crypto';
import { isHardenedCloudRuntime } from './runtimeEnv.ts';

export type EmailOtpPurpose = 'report_submission' | 'contact_verification';

export type EmailOtpDeliveryStatus =
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'simulated_dev'
  | 'bounced'
  | 'complained'
  | 'suppressed';

export type EmailOtpRuntimeMode = 'real_resend' | 'dev_mock' | 'unconfigured_blocked';

export interface EmailOtpRuntimeStatus {
  mode: EmailOtpRuntimeMode;
  provider: 'resend' | 'simulated_dev';
  isProduction: boolean;
  isSimulation: boolean;
  realResendReady: boolean;
  persistentDbReady: boolean;
  fromAddressConfigured: boolean;
  ttlSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  maxSendsPerWindow: number;
  missingRequirements: string[];
  statusMessage: string;
}

export interface StoredEmailOtpChallenge {
  id: string;
  challengeId: string;
  recipientHash: string;
  recipientMasked: string;
  otpHash: string;
  purpose: EmailOtpPurpose;
  expiresAtMs: number;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
  sentAtMs: number;
  sentAt: string;
  resendAvailableAtMs: number;
  resendAvailableAt: string;
  verifiedAt?: string;
  consumedAt?: string;
  grantTokenHash?: string;
  grantExpiresAtMs?: number;
  provider: 'resend' | 'simulated_dev';
  providerMessageId?: string;
  deliveryStatus: EmailOtpDeliveryStatus;
  createdAt: string;
}

export interface EmailOtpConfig {
  ttlSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  maxSendsPerWindow: number;
  ipMaxSendsPerWindow: number;
  windowMs: number;
  grantTtlMs: number;
}

export interface SendEmailOtpParams {
  email: string;
  otpCode: string;
  challengeId: string;
  ttlMinutes: number;
}

export interface SendEmailOtpResult {
  ok: boolean;
  provider: 'resend' | 'simulated_dev';
  providerMessageId?: string;
  deliveryStatus: EmailOtpDeliveryStatus;
  safeErrorMessage?: string;
  errorCode?: string;
}

export interface EmailOtpProvider {
  readonly name: 'resend' | 'simulated_dev';
  sendAuthenticationOtp(params: SendEmailOtpParams): Promise<SendEmailOtpResult>;
}

export interface EmailOtpVerificationGrant {
  grantToken: string;
  grantTokenHash: string;
}

export interface VerifiedEmailOtpGrant {
  valid: boolean;
  challengeId?: string;
  recipientHash?: string;
  purpose?: EmailOtpPurpose;
  verifiedAt?: string;
  expiresAtMs?: number;
  grantTokenHash?: string;
}

interface EmailOtpDevSimulationPreview {
  challengeId: string;
  emailMasked: string;
  otpCode: string;
  expiresAtMs: number;
  createdAt: string;
}

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');
const devSimulationInbox = new Map<string, EmailOtpDevSimulationPreview>();

export function isEmailOtpProductionRuntime(): boolean {
  return isHardenedCloudRuntime();
}

export function getEmailOtpConfigValues(): EmailOtpConfig {
  const ttlSeconds = Math.min(
    900,
    Math.max(60, Number(process.env.EMAIL_OTP_TTL_SECONDS || process.env.OTP_TTL_SECONDS) || 300)
  );
  const resendCooldownSeconds = Math.min(
    300,
    Math.max(
      15,
      Number(
        process.env.EMAIL_OTP_RESEND_COOLDOWN_SECONDS ||
          process.env.OTP_RESEND_COOLDOWN_SECONDS
      ) || 60
    )
  );
  const maxAttempts = Math.min(
    10,
    Math.max(3, Number(process.env.EMAIL_OTP_MAX_ATTEMPTS || process.env.OTP_MAX_ATTEMPTS) || 5)
  );
  const maxSendsPerWindow = Math.min(
    10,
    Math.max(
      1,
      Number(process.env.EMAIL_OTP_MAX_SENDS_PER_WINDOW || process.env.OTP_MAX_SENDS_PER_WINDOW) ||
        3
    )
  );
  const windowMs = 15 * 60 * 1000;

  return {
    ttlSeconds,
    resendCooldownSeconds,
    maxAttempts,
    maxSendsPerWindow,
    ipMaxSendsPerWindow: Math.max(maxSendsPerWindow * 3, 10),
    windowMs,
    grantTtlMs: 15 * 60 * 1000,
  };
}

export function normalizeEmailAddress(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  const forbiddenCharacters = ['<', '>', '(', ')', ',', ';', ':', '"', '[', ']', '\\'];
  if (
    !email ||
    email.length > 254 ||
    /\s/.test(email) ||
    forbiddenCharacters.some((character) => email.includes(character))
  ) {
    return null;
  }

  const firstAt = email.indexOf('@');
  if (firstAt <= 0 || firstAt !== email.lastIndexOf('@')) return null;

  const local = email.slice(0, firstAt);
  const domain = email.slice(firstAt + 1);
  if (!local || local.length > 64 || !domain || domain.length > 253) return null;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;

  const labels = domain.split('.');
  if (labels.length < 2) return null;
  if (
    labels.some(
      (label) =>
        !label ||
        label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
    )
  ) {
    return null;
  }

  return email;
}

export function maskEmailAddress(raw?: string | null): string {
  const email = normalizeEmailAddress(raw);
  if (!email) return '***';
  const [local, domain] = email.split('@');
  const visible = local.length <= 2 ? local.slice(0, 1) : `${local.slice(0, 2)}`;
  return `${visible}***@${domain}`;
}

function getOtpHashSecret(): string {
  const configured = process.env.OTP_HASH_SECRET?.trim();
  if (configured && configured.length >= 32) return configured;
  return EPHEMERAL_DEV_SECRET;
}

function getEmailEncryptionKey(): Buffer {
  const configured =
    process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim() ||
    process.env.OTP_HASH_SECRET?.trim() ||
    EPHEMERAL_DEV_SECRET;

  return crypto
    .createHash('sha256')
    .update(`cigap-email-encryption-v1:${configured}`, 'utf8')
    .digest();
}

export function hashNormalizedEmail(normalizedEmail: string): string {
  const email = normalizeEmailAddress(normalizedEmail);
  if (!email) throw new Error('Alamat email tidak valid untuk proses hashing.');

  return crypto
    .createHmac('sha256', getOtpHashSecret())
    .update(`cigap-email-address-v1:${email}`, 'utf8')
    .digest('hex');
}

/**
 * Encrypts an email address at rest using AES-256-GCM.
 * Stored format matches Migration 002: enc:v1:<ivHex>:<tagHex>:<cipherHex>.
 */
export function encryptContactEmail(plainEmail?: string | null): string | undefined {
  if (typeof plainEmail === 'string' && plainEmail.trim().startsWith('enc:v1:')) {
    return plainEmail.trim();
  }
  const email = normalizeEmailAddress(plainEmail);
  if (!email) return undefined;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEmailEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(email, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts an AES-256-GCM email address. Legacy plaintext values are returned only
 * for migration compatibility; callers should not emit them in public responses.
 */
export function decryptContactEmail(stored?: string | null): string | null {
  if (!stored || typeof stored !== 'string') return null;
  const value = stored.trim();
  if (!value) return null;
  if (!value.startsWith('enc:v1:')) return normalizeEmailAddress(value);

  const parts = value.split(':');
  if (parts.length !== 5 || !/^[0-9a-f]{24}$/i.test(parts[2]) || !/^[0-9a-f]{32}$/i.test(parts[3])) {
    return null;
  }

  try {
    const iv = Buffer.from(parts[2], 'hex');
    const tag = Buffer.from(parts[3], 'hex');
    const ciphertext = Buffer.from(parts[4], 'hex');
    if (ciphertext.length === 0) return null;

    const decipher = crypto.createDecipheriv('aes-256-gcm', getEmailEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return normalizeEmailAddress(plaintext);
  } catch {
    return null;
  }
}

export function generateEmailOtpCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function computeEmailOtpHmac(params: {
  challengeId: string;
  recipientHash: string;
  purpose: EmailOtpPurpose;
  otpCode: string;
}): string {
  const payload = [
    'cigap-email-otp-v1',
    params.challengeId,
    params.recipientHash,
    params.purpose,
    params.otpCode,
  ].join(':');

  return crypto.createHmac('sha256', getOtpHashSecret()).update(payload, 'utf8').digest('hex');
}

export function timingSafeEmailOtpHashEquals(candidate: string, expected: string): boolean {
  if (
    typeof candidate !== 'string' ||
    typeof expected !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(candidate) ||
    !/^[0-9a-f]{64}$/i.test(expected)
  ) {
    return false;
  }

  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createSignedEmailVerificationGrant(params: {
  challengeId: string;
  recipientHash: string;
  purpose: EmailOtpPurpose;
  verifiedAt: string;
  expiresAtMs: number;
}): EmailOtpVerificationGrant {
  const payloadObject = {
    cid: params.challengeId,
    rh: params.recipientHash,
    pur: params.purpose,
    vat: params.verifiedAt,
    exp: params.expiresAtMs,
    n: crypto.randomBytes(12).toString('hex'),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payloadObject), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getOtpHashSecret())
    .update(`cigap-email-otp-grant-v1:${encodedPayload}`, 'utf8')
    .digest('base64url');
  const grantToken = `${encodedPayload}.${signature}`;

  return {
    grantToken,
    grantTokenHash: crypto.createHash('sha256').update(grantToken, 'utf8').digest('hex'),
  };
}

export function verifySignedEmailVerificationGrant(grantToken: string): VerifiedEmailOtpGrant {
  if (typeof grantToken !== 'string' || !grantToken.trim()) return { valid: false };
  const parts = grantToken.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { valid: false };

  const [encodedPayload, providedSignature] = parts;
  const expectedSignature = crypto
    .createHmac('sha256', getOtpHashSecret())
    .update(`cigap-email-otp-grant-v1:${encodedPayload}`, 'utf8')
    .digest('base64url');

  const provided = Buffer.from(providedSignature, 'utf8');
  const expected = Buffer.from(expectedSignature, 'utf8');
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return { valid: false };
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as {
      cid?: unknown;
      rh?: unknown;
      pur?: unknown;
      vat?: unknown;
      exp?: unknown;
      n?: unknown;
    };

    if (
      typeof payload.cid !== 'string' ||
      !payload.cid ||
      typeof payload.rh !== 'string' ||
      !/^[0-9a-f]{64}$/.test(payload.rh) ||
      (payload.pur !== 'report_submission' && payload.pur !== 'contact_verification') ||
      typeof payload.vat !== 'string' ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      typeof payload.n !== 'string' ||
      !payload.n
    ) {
      return { valid: false };
    }

    if (Date.now() > payload.exp) return { valid: false };

    return {
      valid: true,
      challengeId: payload.cid,
      recipientHash: payload.rh,
      purpose: payload.pur,
      verifiedAt: payload.vat,
      expiresAtMs: payload.exp,
      grantTokenHash: crypto.createHash('sha256').update(grantToken.trim(), 'utf8').digest('hex'),
    };
  } catch {
    return { valid: false };
  }
}

export function getEmailOtpRuntimeStatus(): EmailOtpRuntimeStatus {
  const isProduction = isEmailOtpProductionRuntime();
  const providerSetting = (process.env.EMAIL_OTP_PROVIDER || 'resend').trim().toLowerCase();
  const resendApiKey = process.env.RESEND_API_KEY?.trim() || '';
  const fromAddress = process.env.RESEND_FROM_EMAIL?.trim() || '';
  const otpHashSecret = process.env.OTP_HASH_SECRET?.trim() || '';
  const emailEncryptionKey = process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim() || '';
  const persistentDbReady =
    Boolean(process.env.DATABASE_URL?.trim()) &&
    process.env.CIGAP_STORAGE_DRIVER?.trim().toLowerCase() === 'postgres';

  const missingRequirements: string[] = [];
  if (!resendApiKey) missingRequirements.push('RESEND_API_KEY belum dikonfigurasi di server.');
  if (!fromAddress) missingRequirements.push('RESEND_FROM_EMAIL belum dikonfigurasi di server.');
  if (otpHashSecret.length < 32) {
    missingRequirements.push('OTP_HASH_SECRET minimal 32 karakter acak belum dikonfigurasi.');
  }
  if (emailEncryptionKey.length < 32) {
    missingRequirements.push(
      'CIGAP_EMAIL_ENCRYPTION_KEY minimal 32 karakter acak terpisah belum dikonfigurasi.'
    );
  }
  if (!persistentDbReady) {
    missingRequirements.push(
      'Penyimpanan OTP Email PostgreSQL persisten belum aktif (DATABASE_URL + CIGAP_STORAGE_DRIVER=postgres).'
    );
  }

  const realResendReady =
    providerSetting === 'resend' &&
    Boolean(resendApiKey) &&
    Boolean(fromAddress) &&
    otpHashSecret.length >= 32 &&
    emailEncryptionKey.length >= 32 &&
    persistentDbReady;

  if (realResendReady) {
    return {
      mode: 'real_resend',
      provider: 'resend',
      isProduction,
      isSimulation: false,
      realResendReady: true,
      persistentDbReady,
      fromAddressConfigured: true,
      ...getEmailOtpConfigValues(),
      missingRequirements: [],
      statusMessage: 'Email OTP siap dikirim melalui Resend dengan PostgreSQL persisten.',
    };
  }

  if (isProduction || providerSetting === 'disabled' || providerSetting === 'resend' && isProduction) {
    return {
      mode: 'unconfigured_blocked',
      provider: 'resend',
      isProduction,
      isSimulation: false,
      realResendReady: false,
      persistentDbReady,
      fromAddressConfigured: Boolean(fromAddress),
      ...getEmailOtpConfigValues(),
      missingRequirements,
      statusMessage:
        'Email OTP dinonaktifkan karena prasyarat Resend, secret enkripsi, atau PostgreSQL persisten belum lengkap.',
    };
  }

  if (providerSetting !== 'resend' && providerSetting !== 'simulated_dev') {
    return {
      mode: 'unconfigured_blocked',
      provider: 'simulated_dev',
      isProduction: false,
      isSimulation: false,
      realResendReady: false,
      persistentDbReady,
      fromAddressConfigured: Boolean(fromAddress),
      ...getEmailOtpConfigValues(),
      missingRequirements: [`EMAIL_OTP_PROVIDER tidak dikenal: ${providerSetting}.`],
      statusMessage: 'Konfigurasi provider Email OTP tidak dikenali.',
    };
  }

  return {
    mode: 'dev_mock',
    provider: 'simulated_dev',
    isProduction: false,
    isSimulation: true,
    realResendReady: false,
    persistentDbReady,
    fromAddressConfigured: Boolean(fromAddress),
    ...getEmailOtpConfigValues(),
    missingRequirements,
    statusMessage:
      'Email OTP menggunakan simulasi development. Email sungguhan tidak dikirim dan simulasi hanya tersedia di luar Production.',
  };
}

export function getEmailOtpDevSimulationPreview(
  challengeId: string
): EmailOtpDevSimulationPreview | null {
  if (isEmailOtpProductionRuntime() || getEmailOtpRuntimeStatus().mode !== 'dev_mock') {
    return null;
  }

  const preview = devSimulationInbox.get(challengeId);
  if (!preview) return null;
  if (Date.now() > preview.expiresAtMs) {
    devSimulationInbox.delete(challengeId);
    return null;
  }
  return preview;
}

export function clearEmailOtpDevSimulationPreview(challengeId: string): void {
  devSimulationInbox.delete(challengeId);
}

class ResendEmailOtpProvider implements EmailOtpProvider {
  readonly name = 'resend' as const;

  async sendAuthenticationOtp(params: SendEmailOtpParams): Promise<SendEmailOtpResult> {
    const apiKey = process.env.RESEND_API_KEY?.trim() || '';
    const from = process.env.RESEND_FROM_EMAIL?.trim() || '';
    const email = normalizeEmailAddress(params.email);

    if (!apiKey || !from || !email) {
      return {
        ok: false,
        provider: 'resend',
        deliveryStatus: 'failed',
        errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
        safeErrorMessage: 'Layanan email belum dikonfigurasi. Silakan coba kembali nanti.',
      };
    }

    const ttlMinutes = Math.max(1, Math.min(15, Math.round(params.ttlMinutes)));
    const html = [
      '<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#263b35">',
      '<h2 style="margin:0 0 16px">Verifikasi Email CiGap</h2>',
      '<p>Gunakan kode berikut untuk melanjutkan proses verifikasi email Anda:</p>',
      `<div style="font-size:32px;font-weight:700;letter-spacing:8px;padding:16px 20px;background:#f2f5f1;border-radius:10px;text-align:center">${params.otpCode}</div>`,
      `<p>Kode berlaku selama <strong>${ttlMinutes} menit</strong>.</p>`,
      '<p>Jangan bagikan kode ini kepada siapa pun. Jika Anda tidak meminta kode ini, abaikan email ini.</p>',
      '<p style="font-size:12px;color:#66736e">CiGap — Ciputat Sigap</p>',
      '</div>',
    ].join('');

    const text = [
      'Verifikasi Email CiGap',
      '',
      `Kode OTP Anda: ${params.otpCode}`,
      `Kode berlaku selama ${ttlMinutes} menit.`,
      'Jangan bagikan kode ini kepada siapa pun.',
      'Jika Anda tidak meminta kode ini, abaikan email ini.',
      '',
      'CiGap — Ciputat Sigap',
    ].join('\n');

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `cigap-email-otp-${params.challengeId}`.slice(0, 256),
        },
        body: JSON.stringify({
          from,
          to: [email],
          subject: 'Kode Verifikasi Email CiGap',
          html,
          text,
        }),
        signal: AbortSignal.timeout(8_000),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        id?: unknown;
      };

      if (!response.ok) {
        const errorCode =
          response.status === 429
            ? 'RESEND_RATE_LIMITED'
            : response.status === 401 || response.status === 403
            ? 'RESEND_AUTH_FAILED'
            : `RESEND_HTTP_${response.status}`;

        return {
          ok: false,
          provider: 'resend',
          deliveryStatus: 'failed',
          errorCode,
          safeErrorMessage:
            response.status === 429
              ? 'Layanan email sedang sibuk. Silakan tunggu sebelum mencoba kembali.'
              : 'Email verifikasi gagal dikirim. Silakan coba kembali nanti.',
        };
      }

      return {
        ok: true,
        provider: 'resend',
        providerMessageId: typeof payload.id === 'string' ? payload.id : undefined,
        deliveryStatus: 'sent',
      };
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');

      return {
        ok: false,
        provider: 'resend',
        deliveryStatus: 'failed',
        errorCode: isTimeout ? 'RESEND_TIMEOUT' : 'RESEND_NETWORK_ERROR',
        safeErrorMessage: isTimeout
          ? 'Layanan email tidak merespons tepat waktu. Silakan coba kembali.'
          : 'Tidak dapat menghubungi layanan email. Silakan coba kembali nanti.',
      };
    }
  }
}

class DevMockEmailOtpProvider implements EmailOtpProvider {
  readonly name = 'simulated_dev' as const;

  async sendAuthenticationOtp(params: SendEmailOtpParams): Promise<SendEmailOtpResult> {
    if (isEmailOtpProductionRuntime()) {
      return {
        ok: false,
        provider: 'simulated_dev',
        deliveryStatus: 'failed',
        errorCode: 'SIMULATION_BLOCKED_IN_PRODUCTION',
        safeErrorMessage: 'Mode simulasi Email OTP tidak tersedia.',
      };
    }

    const email = normalizeEmailAddress(params.email);
    if (!email) {
      return {
        ok: false,
        provider: 'simulated_dev',
        deliveryStatus: 'failed',
        errorCode: 'INVALID_EMAIL',
        safeErrorMessage: 'Alamat email tidak valid.',
      };
    }

    const config = getEmailOtpConfigValues();
    const now = Date.now();

    for (const [key, value] of devSimulationInbox.entries()) {
      if (value.expiresAtMs <= now) devSimulationInbox.delete(key);
    }

    devSimulationInbox.set(params.challengeId, {
      challengeId: params.challengeId,
      emailMasked: maskEmailAddress(email),
      otpCode: params.otpCode,
      expiresAtMs: now + config.ttlSeconds * 1000,
      createdAt: new Date(now).toISOString(),
    });

    return {
      ok: true,
      provider: 'simulated_dev',
      providerMessageId: `sim_email_${crypto.randomBytes(8).toString('hex')}`,
      deliveryStatus: 'simulated_dev',
    };
  }
}

export function resolveActiveEmailOtpProvider(): {
  status: EmailOtpRuntimeStatus;
  provider: EmailOtpProvider | null;
} {
  const status = getEmailOtpRuntimeStatus();

  if (status.mode === 'real_resend') {
    return { status, provider: new ResendEmailOtpProvider() };
  }
  if (status.mode === 'dev_mock') {
    return { status, provider: new DevMockEmailOtpProvider() };
  }
  return { status, provider: null };
}
