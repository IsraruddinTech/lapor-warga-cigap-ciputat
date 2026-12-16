import crypto from 'crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { isHardenedCloudRuntime } from './runtimeEnv.ts';

export type EmailOtpPurpose = 'report_submission' | 'contact_verification';

/**
 * Persisted database delivery status values compatible with Migration 002
 * (`chk_otp_challenges_delivery_status` on `public.otp_challenges`).
 */
export type EmailOtpDeliveryStatus =
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'bounced'
  | 'complained'
  | 'suppressed';

/**
 * Public API delivery status returned by POST /api/otp/email/send so the client
 * accurately distinguishes SMTP server acceptance from verified mailbox delivery.
 */
export type EmailOtpApiDeliveryStatus =
  | 'accepted_by_smtp_server'
  | 'failed'
  | 'unconfigured_blocked';

export type EmailOtpRuntimeMode = 'real_gmail_smtp' | 'unconfigured_blocked';

export interface EmailOtpRuntimeStatus {
  mode: EmailOtpRuntimeMode;
  provider: 'gmail_smtp';
  isProduction: boolean;
  realGmailSmtpReady: boolean;
  persistentDbReady: boolean;
  smtpUserConfigured: boolean;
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
  provider: 'gmail_smtp';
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
  ipMaxVerifyAttemptsPerWindow: number;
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
  provider: 'gmail_smtp';
  providerMessageId?: string;
  deliveryStatus: EmailOtpDeliveryStatus;
  apiDeliveryStatus: EmailOtpApiDeliveryStatus;
  safeErrorMessage?: string;
  errorCode?: string;
}

export interface EmailOtpProvider {
  readonly name: 'gmail_smtp';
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

export interface GmailSmtpResolvedConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  appPassword: string;
  fromHeader: string;
}

export interface SmtpSendMailResult {
  messageId?: string;
  accepted?: Array<string | { address: string }>;
  rejected?: Array<string | { address: string }>;
  response?: string;
}

export interface SmtpTransportLike {
  sendMail(mailOptions: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<SmtpSendMailResult>;
  close?: () => void;
}

export type GmailSmtpTransportFactory = (options: {
  host: string;
  port: number;
  secure: boolean;
  auth: { user: string; pass: string };
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
}) => SmtpTransportLike;

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
const ALLOWED_GMAIL_SMTP_HOST = 'smtp.gmail.com';
const REQUIRED_GMAIL_SMTP_PORT = 465;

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
    ipMaxVerifyAttemptsPerWindow: Math.min(
      100,
      Math.max(5, Number(process.env.EMAIL_OTP_MAX_VERIFY_PER_IP) || 15)
    ),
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

/**
 * Normalizes a Google App Password read from process.env by stripping separator
 * whitespace (e.g. "abcd efgh ijkl mnop" -> "abcdefghijklmnop").
 * Never logs or exposes the password value.
 */
export function normalizeGmailAppPassword(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, '');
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
  return EPHEMERAL_FALLBACK_SECRET;
}

function getEmailEncryptionKey(): Buffer {
  const configured =
    process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim() ||
    process.env.OTP_HASH_SECRET?.trim() ||
    EPHEMERAL_FALLBACK_SECRET;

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
  if (
    parts.length !== 5 ||
    !/^[0-9a-f]{24}$/i.test(parts[2]) ||
    !/^[0-9a-f]{32}$/i.test(parts[3]) ||
    !/^[0-9a-f]+$/i.test(parts[4]) ||
    parts[4].length % 2 !== 0
  ) {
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

function readGmailSmtpEnv(): {
  config: GmailSmtpResolvedConfig | null;
  errors: string[];
  smtpUserConfigured: boolean;
} {
  const host = (process.env.GMAIL_SMTP_HOST || '').trim().toLowerCase();
  const portRaw = (process.env.GMAIL_SMTP_PORT || '').trim();
  const port = /^\d+$/.test(portRaw) ? Number(portRaw) : NaN;
  const secureRaw = (process.env.GMAIL_SMTP_SECURE || '').trim().toLowerCase();
  const userRaw = (process.env.GMAIL_SMTP_USER || '').trim();
  const normalizedUser = normalizeEmailAddress(userRaw);
  const appPassword = normalizeGmailAppPassword(process.env.GMAIL_SMTP_APP_PASSWORD);

  const errors: string[] = [];

  if (!host) {
    errors.push('GMAIL_SMTP_HOST belum dikonfigurasi (wajib smtp.gmail.com).');
  } else if (host !== ALLOWED_GMAIL_SMTP_HOST) {
    errors.push(`GMAIL_SMTP_HOST tidak valid (wajib ${ALLOWED_GMAIL_SMTP_HOST}).`);
  }

  if (!portRaw || !Number.isInteger(port) || port !== REQUIRED_GMAIL_SMTP_PORT) {
    errors.push(`GMAIL_SMTP_PORT tidak valid (wajib ${REQUIRED_GMAIL_SMTP_PORT}).`);
  }

  if (secureRaw !== 'true') {
    errors.push('GMAIL_SMTP_SECURE wajib bernilai "true".');
  }

  if (!userRaw) {
    errors.push('GMAIL_SMTP_USER belum dikonfigurasi di server.');
  } else if (!normalizedUser) {
    errors.push('Format alamat email pada GMAIL_SMTP_USER tidak valid.');
  }

  if (!appPassword) {
    errors.push('GMAIL_SMTP_APP_PASSWORD belum dikonfigurasi di server.');
  } else if (appPassword.length < 16) {
    errors.push('GMAIL_SMTP_APP_PASSWORD tidak valid (Google App Password minimal 16 karakter).');
  }

  if (errors.length > 0 || !normalizedUser) {
    return {
      config: null,
      errors,
      smtpUserConfigured: Boolean(normalizedUser),
    };
  }

  return {
    config: {
      host,
      port,
      secure: true,
      user: normalizedUser,
      appPassword,
      fromHeader: `CiGap <${normalizedUser}>`,
    },
    errors: [],
    smtpUserConfigured: true,
  };
}

/**
 * Evaluates Email OTP readiness. Gmail SMTP (smtp.gmail.com:465 TLS + App Password)
 * is the ONLY supported delivery provider; all simulation/mock modes and legacy providers
 * are permanently disabled in every environment.
 * Note: readiness confirms server configuration only, not live mailbox receipt.
 */
export function getEmailOtpRuntimeStatus(): EmailOtpRuntimeStatus {
  const isProduction = isEmailOtpProductionRuntime();
  const providerSetting = (process.env.EMAIL_OTP_PROVIDER || '').trim().toLowerCase();
  const smtpEnv = readGmailSmtpEnv();
  const otpHashSecret = process.env.OTP_HASH_SECRET?.trim() || '';
  const emailEncryptionKey = process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim() || '';
  const phoneEncryptionKey = process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() || '';
  const persistentDbReady =
    Boolean(process.env.DATABASE_URL?.trim()) &&
    process.env.CIGAP_STORAGE_DRIVER?.trim().toLowerCase() === 'postgres';

  const missingRequirements: string[] = [];
  if (!providerSetting) {
    missingRequirements.push('EMAIL_OTP_PROVIDER belum dikonfigurasi (wajib "gmail_smtp").');
  } else if (providerSetting !== 'gmail_smtp') {
    missingRequirements.push(
      `EMAIL_OTP_PROVIDER wajib bernilai "gmail_smtp" (nilai saat ini "${providerSetting}" tidak didukung).`
    );
  }

  missingRequirements.push(...smtpEnv.errors);

  if (otpHashSecret.length < 32) {
    missingRequirements.push('OTP_HASH_SECRET minimal 32 karakter acak belum dikonfigurasi.');
  }
  if (emailEncryptionKey.length < 32) {
    missingRequirements.push(
      'CIGAP_EMAIL_ENCRYPTION_KEY minimal 32 karakter acak terpisah belum dikonfigurasi.'
    );
  } else if (
    (otpHashSecret && emailEncryptionKey === otpHashSecret) ||
    (phoneEncryptionKey && emailEncryptionKey === phoneEncryptionKey)
  ) {
    missingRequirements.push(
      'CIGAP_EMAIL_ENCRYPTION_KEY wajib berbeda dari OTP_HASH_SECRET dan CIGAP_PHONE_ENCRYPTION_KEY.'
    );
  }
  if (!persistentDbReady) {
    missingRequirements.push(
      'Penyimpanan OTP Email PostgreSQL persisten belum aktif (DATABASE_URL + CIGAP_STORAGE_DRIVER=postgres).'
    );
  }

  const realGmailSmtpReady = missingRequirements.length === 0 && smtpEnv.config !== null;

  if (realGmailSmtpReady) {
    return {
      mode: 'real_gmail_smtp',
      provider: 'gmail_smtp',
      isProduction,
      realGmailSmtpReady: true,
      persistentDbReady: true,
      smtpUserConfigured: true,
      ...getEmailOtpConfigValues(),
      missingRequirements: [],
      statusMessage:
        'Konfigurasi Email OTP melalui Gmail SMTP dan PostgreSQL persisten telah tersedia di server.',
    };
  }

  return {
    mode: 'unconfigured_blocked',
    provider: 'gmail_smtp',
    isProduction,
    realGmailSmtpReady: false,
    persistentDbReady,
    smtpUserConfigured: smtpEnv.smtpUserConfigured,
    ...getEmailOtpConfigValues(),
    missingRequirements,
    statusMessage:
      'Layanan Email OTP belum dapat mengirim kode karena konfigurasi Gmail SMTP, kunci enkripsi, atau PostgreSQL persisten di server belum lengkap.',
  };
}

export const EMAIL_OTP_MASCOT_PUBLIC_PATH = '/assets/images/cigap-mascot-email.png';

function isPrivateOrNonPublicHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.invalid') ||
    host.endsWith('.example') ||
    host.endsWith('.test')
  ) {
    return true;
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  if (!host.includes('.')) return true;
  return false;
}

function parsePublicHttpsOrigin(rawUrl?: string | null): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const candidate =
    trimmed.startsWith('https://') || trimmed.startsWith('http://')
      ? trimmed
      : '';
  if (!candidate) return null;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrNonPublicHostname(parsed.hostname)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Resolves the public HTTPS URL of the CiGap mascot image hosted from
 * `public/assets/images/cigap-mascot-email.png` using `APP_URL` (primary) or
 * Vercel Production domain when `VERCEL_ENV=production`.
 *
 * Returns `null` if no valid public HTTPS origin is configured so the email
 * template never emits a broken relative path, localhost URL, or fabricated URL.
 */
export function resolvePublicEmailMascotUrl(overrideAppUrl?: string | null): string | null {
  const explicitOrigin = parsePublicHttpsOrigin(overrideAppUrl ?? process.env.APP_URL);
  if (explicitOrigin) {
    return `${explicitOrigin}${EMAIL_OTP_MASCOT_PUBLIC_PATH}`;
  }

  const vercelEnv = (process.env.VERCEL_ENV || '').trim().toLowerCase();
  const vercelProdHost = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  if (vercelEnv === 'production' && vercelProdHost) {
    const candidate = vercelProdHost.startsWith('https://')
      ? vercelProdHost
      : `https://${vercelProdHost}`;
    const prodOrigin = parsePublicHttpsOrigin(candidate);
    if (prodOrigin) {
      return `${prodOrigin}${EMAIL_OTP_MASCOT_PUBLIC_PATH}`;
    }
  }

  return null;
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildCigapOtpEmailContent(
  otpCode: string,
  ttlMinutes: number,
  options?: { mascotImageUrl?: string | null }
): {
  subject: string;
  html: string;
  text: string;
  mascotImageUrl: string | null;
} {
  const safeOtpCode = otpCode.replace(/\D/g, '').slice(0, 6);
  const safeTtlMinutes = Math.max(1, Math.min(15, Math.round(ttlMinutes)));
  const mascotImageUrl =
    options && 'mascotImageUrl' in options
      ? parsePublicHttpsOrigin(options.mascotImageUrl || '')
        ? options.mascotImageUrl || null
        : null
      : resolvePublicEmailMascotUrl();

  const medallionInnerHtml = mascotImageUrl
    ? [
        `<img src="${escapeHtmlAttribute(mascotImageUrl)}"`,
        ' alt="Maskot CiGap — Lapor Warga CiGap Ciputat"',
        ' width="108" height="108"',
        ' style="display:block;width:108px;height:108px;max-width:108px;border-radius:50%;border:5px solid #FFFFFF;background-color:#E8F0E8;object-fit:cover;object-position:center 45%;box-shadow:0 6px 18px rgba(38,59,53,0.18);outline:none;text-decoration:none;" />',
      ].join('')
    : [
        '<table role="presentation" width="108" height="108" cellspacing="0" cellpadding="0" border="0" align="center" style="width:108px;height:108px;border-radius:50%;border:5px solid #FFFFFF;background-color:#263B35;box-shadow:0 6px 18px rgba(38,59,53,0.18);">',
        '<tr><td align="center" valign="middle" style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Arial,sans-serif;font-size:20px;font-weight:800;letter-spacing:0.4px;color:#FFFFFF;line-height:1;">CiGap</td></tr>',
        '</table>',
      ].join('');

  const html = [
    '<!DOCTYPE html>',
    '<html lang="id" xmlns="http://www.w3.org/1999/xhtml">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1.0">',
    '<meta http-equiv="X-UA-Compatible" content="IE=edge">',
    '<meta name="x-apple-disable-message-reformatting">',
    '<title>Verifikasi Email Anda — CiGap</title>',
    '</head>',
    '<body style="margin:0;padding:0;width:100%;background-color:#F7F6F0;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#202A27;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">',
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#F7F6F0;">Kode verifikasi email CiGap Anda berlaku selama ${safeTtlMinutes} menit. Jangan bagikan kode ini kepada siapa pun.</div>`,
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background-color:#F7F6F0;border-collapse:collapse;">',
    '<tr>',
    '<td align="center" style="padding:28px 14px;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:560px;background-color:#FFFFFF;border:1px solid #E2E8E2;border-radius:20px;overflow:hidden;border-collapse:separate;box-shadow:0 10px 30px rgba(38,59,53,0.08);">',
    // Top Header — Forest Green #263B35
    '<tr>',
    '<td align="center" style="background-color:#263B35;background-image:linear-gradient(180deg,#263B35 0%,#2E4740 100%);padding:34px 28px 22px 28px;text-align:center;">',
    '<div style="font-size:32px;font-weight:800;letter-spacing:-0.4px;line-height:1.15;color:#FFFFFF;margin:0;">CiGap</div>',
    '<div style="font-size:14px;font-weight:500;letter-spacing:0.2px;line-height:1.45;color:#E8F0E8;margin:6px 0 0 0;">Lapor Warga CiGap Ciputat</div>',
    '</td>',
    '</tr>',
    // Overlapping Circular Mascot Band (Split-background row: top half #263B35, bottom half #FFFFFF)
    '<tr>',
    '<td align="center" style="background-color:#263B35;background-image:linear-gradient(180deg,#2E4740 0%,#2E4740 50%,#FFFFFF 50%,#FFFFFF 100%);padding:0 24px 6px 24px;text-align:center;">',
    '<table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin:0 auto;border-collapse:collapse;">',
    '<tr>',
    `<td align="center" style="padding:0;line-height:0;">${medallionInnerHtml}</td>`,
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    // Main White Card Content
    '<tr>',
    '<td align="center" style="background-color:#FFFFFF;padding:20px 32px 30px 32px;">',
    '<h1 style="margin:0 0 12px 0;font-size:24px;font-weight:800;line-height:1.3;color:#202A27;text-align:center;letter-spacing:-0.2px;">Halo, Warga Ciputat!</h1>',
    '<p style="margin:0 0 8px 0;font-size:15px;line-height:1.65;color:#3B4A45;text-align:center;">Kami menerima permintaan verifikasi alamat email Anda untuk melanjutkan proses pengiriman laporan melalui CiGap.</p>',
    '<p style="margin:0 0 24px 0;font-size:15px;line-height:1.65;color:#3B4A45;text-align:center;">Gunakan kode verifikasi berikut untuk menyelesaikan proses tersebut.</p>',
    // Highlighted OTP Card with Sage Green (#78977A) Accent
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:440px;margin:0 auto 22px auto;background-color:#FFFFFF;border:1px solid #D7E2D8;border-left:5px solid #78977A;border-radius:14px;box-shadow:0 6px 18px rgba(38,59,53,0.07);border-collapse:separate;">',
    '<tr>',
    '<td align="center" style="padding:24px 18px 20px 18px;text-align:center;">',
    `<div style="font-family:\'SFMono-Regular\',Consolas,\'Liberation Mono\',Menlo,Courier,monospace;font-size:38px;font-weight:800;letter-spacing:10px;padding-left:10px;line-height:1.2;color:#202A27;text-align:center;">${safeOtpCode}</div>`,
    `<div style="margin:12px 0 0 0;font-size:13px;font-weight:600;line-height:1.4;color:#557258;text-align:center;">Berlaku selama ${safeTtlMinutes} menit.</div>`,
    '</td>',
    '</tr>',
    '</table>',
    // Security Notice Banner — Soft Green #E8F0E8
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:440px;margin:0 auto;background-color:#E8F0E8;border:1px solid #D3E2D4;border-radius:12px;border-collapse:separate;">',
    '<tr>',
    '<td style="padding:14px 18px;text-align:center;">',
    '<p style="margin:0 0 6px 0;font-size:13px;font-weight:600;line-height:1.6;color:#263B35;text-align:center;">Demi keamanan akun Anda, jangan membagikan kode verifikasi ini kepada siapa pun, termasuk pihak yang mengaku sebagai petugas CiGap.</p>',
    '<p style="margin:0;font-size:12.5px;font-weight:400;line-height:1.55;color:#475B54;text-align:center;">Jika Anda tidak merasa melakukan permintaan verifikasi, abaikan email ini.</p>',
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    // Official CiGap Footer (No unverified contact/support addresses)
    '<tr>',
    '<td align="center" style="background-color:#FAFBF9;border-top:1px solid #E6ECE6;padding:20px 28px 24px 28px;text-align:center;">',
    '<p style="margin:0 0 4px 0;font-size:13px;font-weight:700;line-height:1.5;color:#263B35;">CiGap — Lapor Warga CiGap Ciputat</p>',
    '<p style="margin:0 0 8px 0;font-size:12px;line-height:1.55;color:#52645D;">Mewujudkan pelayanan publik yang lebih responsif, transparan, dan terintegrasi.</p>',
    '<p style="margin:0;font-size:11.5px;line-height:1.5;color:#73847D;">Email ini dikirim secara otomatis. Mohon tidak membalas email ini.</p>',
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('');

  const text = [
    'CiGap — Lapor Warga CiGap Ciputat',
    '',
    'Halo, Warga Ciputat!',
    '',
    'Kami menerima permintaan verifikasi alamat email Anda untuk melanjutkan proses pengiriman laporan melalui CiGap.',
    'Gunakan kode verifikasi berikut untuk menyelesaikan proses tersebut.',
    '',
    safeOtpCode,
    '',
    `Berlaku selama ${safeTtlMinutes} menit.`,
    '',
    'Demi keamanan akun Anda, jangan membagikan kode verifikasi ini kepada siapa pun, termasuk pihak yang mengaku sebagai petugas CiGap.',
    'Jika Anda tidak merasa melakukan permintaan verifikasi, abaikan email ini.',
    '',
    '---',
    'CiGap — Lapor Warga CiGap Ciputat',
    'Mewujudkan pelayanan publik yang lebih responsif, transparan, dan terintegrasi.',
    'Email ini dikirim secara otomatis. Mohon tidak membalas email ini.',
  ].join('\n');

  return {
    subject: 'Verifikasi Email Anda — CiGap',
    html,
    text,
    mascotImageUrl,
  };
}

function defaultCreateSmtpTransport(options: {
  host: string;
  port: number;
  secure: boolean;
  auth: { user: string; pass: string };
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
}): Transporter {
  return nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.secure,
    auth: options.auth,
    connectionTimeout: options.connectionTimeout,
    greetingTimeout: options.greetingTimeout,
    socketTimeout: options.socketTimeout,
  });
}

function extractAddressList(list?: Array<string | { address: string }>): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((entry) => (typeof entry === 'string' ? entry : entry?.address || ''))
    .map((addr) => normalizeEmailAddress(addr) || addr.trim().toLowerCase())
    .filter(Boolean);
}

export class GmailSmtpEmailOtpProvider implements EmailOtpProvider {
  readonly name = 'gmail_smtp' as const;
  private readonly createTransportFn: GmailSmtpTransportFactory;

  constructor(createTransportFn: GmailSmtpTransportFactory = defaultCreateSmtpTransport) {
    this.createTransportFn = createTransportFn;
  }

  async sendAuthenticationOtp(params: SendEmailOtpParams): Promise<SendEmailOtpResult> {
    const recipientEmail = normalizeEmailAddress(params.email);
    const smtpEnv = readGmailSmtpEnv();

    if (!smtpEnv.config || !recipientEmail) {
      return {
        ok: false,
        provider: 'gmail_smtp',
        deliveryStatus: 'failed',
        apiDeliveryStatus: 'failed',
        errorCode: 'SMTP_NOT_CONFIGURED',
        safeErrorMessage: 'Layanan pengiriman Email OTP melalui Gmail SMTP belum dikonfigurasi di server.',
      };
    }

    const { subject, html, text } = buildCigapOtpEmailContent(params.otpCode, params.ttlMinutes);

    const transporter = this.createTransportFn({
      host: smtpEnv.config.host,
      port: smtpEnv.config.port,
      secure: smtpEnv.config.secure,
      auth: {
        user: smtpEnv.config.user,
        pass: smtpEnv.config.appPassword,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });

    try {
      const info = await transporter.sendMail({
        from: smtpEnv.config.fromHeader,
        to: recipientEmail,
        subject,
        text,
        html,
      });

      const accepted = extractAddressList(info?.accepted);
      const rejected = extractAddressList(info?.rejected);
      const messageId =
        typeof info?.messageId === 'string' && info.messageId.trim().length > 0
          ? info.messageId.trim()
          : undefined;

      if (
        !messageId ||
        accepted.length === 0 ||
        !accepted.includes(recipientEmail) ||
        rejected.includes(recipientEmail)
      ) {
        return {
          ok: false,
          provider: 'gmail_smtp',
          deliveryStatus: 'failed',
          apiDeliveryStatus: 'failed',
          errorCode: 'SMTP_RECIPIENT_REJECTED',
          safeErrorMessage:
            'Server email tidak menerima alamat tujuan ini. Periksa kembali alamat email Anda.',
        };
      }

      return {
        ok: true,
        provider: 'gmail_smtp',
        providerMessageId: messageId,
        deliveryStatus: 'sent',
        apiDeliveryStatus: 'accepted_by_smtp_server',
      };
    } catch (error) {
      const smtpErr = error as {
        code?: unknown;
        responseCode?: unknown;
        message?: unknown;
        name?: unknown;
      };
      const code = typeof smtpErr?.code === 'string' ? smtpErr.code.toUpperCase() : '';
      const responseCode =
        typeof smtpErr?.responseCode === 'number' ? smtpErr.responseCode : undefined;
      const errMsg = typeof smtpErr?.message === 'string' ? smtpErr.message.toLowerCase() : '';
      const errName = typeof smtpErr?.name === 'string' ? smtpErr.name : '';

      let errorCode = 'SMTP_DELIVERY_FAILED';
      let safeErrorMessage =
        'Email verifikasi gagal dikirim melalui server email. Silakan coba kembali nanti.';

      if (
        code === 'EAUTH' ||
        responseCode === 535 ||
        responseCode === 534 ||
        errMsg.includes('invalid login') ||
        errMsg.includes('username and password not accepted')
      ) {
        errorCode = 'SMTP_AUTH_FAILED';
        safeErrorMessage =
          'Autentikasi layanan Gmail SMTP di server ditolak. Silakan hubungi administrator CiGap.';
      } else if (
        code === 'ETIMEDOUT' ||
        code === 'ESOCKETTIMEDOUT' ||
        errName === 'TimeoutError' ||
        errName === 'AbortError' ||
        errMsg.includes('timeout') ||
        errMsg.includes('timed out')
      ) {
        errorCode = 'SMTP_TIMEOUT';
        safeErrorMessage =
          'Server email tidak merespons tepat waktu. Silakan coba kembali beberapa saat lagi.';
      } else if (
        code === 'ECONNECTION' ||
        code === 'ECONNREFUSED' ||
        code === 'ECONNRESET' ||
        code === 'ENOTFOUND' ||
        code === 'EAI_AGAIN' ||
        code === 'EDNS' ||
        code === 'ESOCKET'
      ) {
        errorCode = 'SMTP_CONNECTION_ERROR';
        safeErrorMessage =
          'Tidak dapat terhubung ke server Gmail SMTP saat ini. Silakan coba kembali nanti.';
      } else if (
        responseCode === 421 ||
        responseCode === 450 ||
        responseCode === 451 ||
        responseCode === 452 ||
        responseCode === 454
      ) {
        errorCode = 'SMTP_RATE_LIMITED';
        safeErrorMessage =
          'Layanan pengiriman email sedang sibuk. Silakan tunggu beberapa saat sebelum mencoba kembali.';
      }

      return {
        ok: false,
        provider: 'gmail_smtp',
        deliveryStatus: 'failed',
        apiDeliveryStatus: 'failed',
        errorCode,
        safeErrorMessage,
      };
    } finally {
      try {
        transporter.close?.();
      } catch {
        // Ignore transport close errors
      }
    }
  }
}

export function resolveActiveEmailOtpProvider(): {
  status: EmailOtpRuntimeStatus;
  provider: EmailOtpProvider | null;
} {
  const status = getEmailOtpRuntimeStatus();

  if (status.mode === 'real_gmail_smtp') {
    return { status, provider: new GmailSmtpEmailOtpProvider() };
  }
  return { status, provider: null };
}
