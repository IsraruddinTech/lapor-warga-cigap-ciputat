import crypto from 'crypto';
import { isHardenedCloudRuntime } from './runtimeEnv.ts';

export type OtpPurpose = 'report_submission' | 'contact_verification';

export type OtpDeliveryStatus =
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'simulated_dev';

export type OtpRuntimeMode =
  | 'real_whatsapp'
  | 'dev_mock'
  | 'unconfigured_blocked';

export interface StoredOtpChallenge {
  id: string;
  challengeId: string;
  phoneHash: string;
  phoneMasked: string;
  otpHash: string;
  purpose: OtpPurpose;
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
  provider: 'meta_cloud_api' | 'mock_dev';
  providerMessageId?: string;
  deliveryStatus: OtpDeliveryStatus;
  createdAt: string;
}

export interface WhatsAppOtpConfigStatus {
  mode: OtpRuntimeMode;
  provider: 'meta_cloud_api' | 'mock_dev';
  isProduction: boolean;
  isSimulation: boolean;
  realWhatsAppReady: boolean;
  persistentDbReady: boolean;
  templateApproved: boolean;
  templateNameConfigured: boolean;
  templateLanguage: string;
  graphApiVersion: string;
  ttlSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  maxSendsPerWindow: number;
  missingRequirements: string[];
  statusMessage: string;
}

export interface SendOtpProviderParams {
  e164Phone: string;
  otpCode: string;
  challengeId: string;
  ttlMinutes: number;
}

export interface SendOtpProviderResult {
  ok: boolean;
  provider: 'meta_cloud_api' | 'mock_dev';
  providerMessageId?: string;
  deliveryStatus: OtpDeliveryStatus;
  safeErrorMessage?: string;
  errorCode?: string;
}

export interface WhatsAppOtpProvider {
  readonly name: 'meta_cloud_api' | 'mock_dev';
  sendAuthenticationOtp(params: SendOtpProviderParams): Promise<SendOtpProviderResult>;
}

// Ephemeral dev-only secret fallback (never persisted to repo; Production requires OTP_HASH_SECRET)
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

// Strictly dev-only in-memory simulation preview inbox (NEVER active in Production/Vercel)
interface DevSimulationPreview {
  challengeId: string;
  phoneMasked: string;
  otpCode: string;
  templateName: string;
  expiresAtMs: number;
  createdAt: string;
}
const devSimulationInbox = new Map<string, DevSimulationPreview>();

export function isProductionRuntime(): boolean {
  return isHardenedCloudRuntime();
}

export function getOtpConfigValues() {
  const ttlSeconds = Math.min(900, Math.max(60, Number(process.env.OTP_TTL_SECONDS) || 300));
  const resendCooldownSeconds = Math.min(
    300,
    Math.max(15, Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 60)
  );
  const maxAttempts = Math.min(10, Math.max(3, Number(process.env.OTP_MAX_ATTEMPTS) || 5));
  const maxSendsPerWindow = Math.min(
    10,
    Math.max(1, Number(process.env.OTP_MAX_SENDS_PER_WINDOW) || 3)
  );
  const windowMs = 15 * 60 * 1000; // 15 menit
  const grantTtlMs = 15 * 60 * 1000; // 15 menit masa berlaku grant setelah OTP sukses
  const ipMaxSendsPerWindow = Math.max(maxSendsPerWindow * 3, 10);

  return {
    ttlSeconds,
    resendCooldownSeconds,
    maxAttempts,
    maxSendsPerWindow,
    ipMaxSendsPerWindow,
    windowMs,
    grantTtlMs,
  };
}

export function getOtpHashSecret(): string {
  const envSecret = process.env.OTP_HASH_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  return EPHEMERAL_DEV_SECRET;
}

function getContactEncryptionKey(): Buffer {
  const raw =
    process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() ||
    process.env.OTP_HASH_SECRET?.trim() ||
    EPHEMERAL_DEV_SECRET;
  return crypto.createHash('sha256').update(`cigap-contact-v1:${raw}`, 'utf8').digest();
}

/**
 * Encrypts a phone string at rest using AES-256-GCM.
 * Stored format: enc:v1:<ivHex>:<tagHex>:<cipherHex>
 */
export function encryptContactPhone(plainPhone?: string | null): string | undefined {
  if (!plainPhone || typeof plainPhone !== 'string') return undefined;
  const trimmed = plainPhone.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('enc:v1:')) return trimmed;
  const key = getContactEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts an AES-256-GCM phone string, or returns legacy plaintext unchanged for
 * backwards compatibility with historical cigap-db.json records.
 */
export function decryptContactPhone(stored?: string | null): string | null {
  if (!stored || typeof stored !== 'string') return null;
  const trimmed = stored.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith('enc:v1:')) {
    return trimmed;
  }
  const parts = trimmed.split(':');
  if (parts.length !== 5) return null;
  try {
    const iv = Buffer.from(parts[2], 'hex');
    const tag = Buffer.from(parts[3], 'hex');
    const ciphertext = Buffer.from(parts[4], 'hex');
    const key = getContactEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Normalizes Indonesian & international phone numbers strictly to E.164 (+628...).
 * Examples:
 *   "0812-3456-7890"   -> "+6281234567890"
 *   "+62 812 3456 7890"-> "+6281234567890"
 *   "6281234567890"    -> "+6281234567890"
 *   "006281234567890"  -> "+6281234567890"
 *   "81234567890"      -> "+6281234567890"
 */
export function normalizePhoneToE164(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const stripped = raw.replace(/[\s\-().]/g, '').trim();
  if (!stripped) return null;

  let digits = stripped;
  if (digits.startsWith('+')) {
    digits = digits.slice(1);
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  if (!/^\d+$/.test(digits)) return null;

  // Indonesian mobile/local normalization
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8') && digits.length >= 9 && digits.length <= 13) {
    digits = `62${digits}`;
  }

  // Strict E.164 length bounds (Indonesia 10..15 total digits incl. 62; general E.164 max 15)
  if (digits.length < 10 || digits.length > 15) return null;
  if (digits.startsWith('62') && (digits.length < 11 || digits.length > 15)) {
    return null;
  }

  return `+${digits}`;
}

export function maskE164Phone(e164OrRaw?: string | null): string {
  if (!e164OrRaw) return '***';
  const normalized = normalizePhoneToE164(e164OrRaw) || e164OrRaw.trim();
  if (normalized.length <= 6) return '***';
  const prefix = normalized.slice(0, 6); // e.g., +62812
  const suffix = normalized.slice(-3); // e.g., 890
  const hiddenLen = Math.max(3, normalized.length - prefix.length - suffix.length);
  return `${prefix}${'*'.repeat(hiddenLen)}${suffix}`;
}

/**
 * Secret-keyed HMAC-SHA256 phone hash for profile matching & OTP binding.
 * Never store or log raw phone numbers in public responses or audit logs.
 */
export function hashNormalizedPhone(e164Phone: string): string {
  return crypto
    .createHmac('sha256', getOtpHashSecret())
    .update(`cigap-phone-e164:${e164Phone}`, 'utf8')
    .digest('hex');
}

/**
 * Generates a cryptographically secure 6-digit numeric OTP preserving leading zeros.
 */
export function generateSecureSixDigitOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

/**
 * Secret-keyed HMAC-SHA256 OTP verifier bound to challengeId, phoneHash, and purpose.
 */
export function computeOtpHmac(params: {
  challengeId: string;
  phoneHash: string;
  purpose: OtpPurpose;
  otpCode: string;
}): string {
  const payload = `cigap-otp-v1:${params.challengeId}:${params.phoneHash}:${params.purpose}:${params.otpCode}`;
  return crypto.createHmac('sha256', getOtpHashSecret()).update(payload, 'utf8').digest('hex');
}

export function timingSafeHexEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Issues an HMAC-signed short-lived verification grant bound to challengeId, phoneHash, and purpose.
 */
export function createSignedVerificationGrant(params: {
  challengeId: string;
  phoneHash: string;
  purpose: OtpPurpose;
  verifiedAt: string;
  expiresAtMs: number;
}): { grantToken: string; grantTokenHash: string } {
  const nonce = crypto.randomBytes(12).toString('hex');
  const payloadObj = {
    cid: params.challengeId,
    ph: params.phoneHash,
    pur: params.purpose,
    vat: params.verifiedAt,
    exp: params.expiresAtMs,
    n: nonce,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getOtpHashSecret())
    .update(`cigap-otp-grant-v1:${encodedPayload}`, 'utf8')
    .digest('base64url');
  const grantToken = `${encodedPayload}.${signature}`;
  const grantTokenHash = crypto.createHash('sha256').update(grantToken, 'utf8').digest('hex');
  return { grantToken, grantTokenHash };
}

export function verifySignedVerificationGrant(grantToken: string): {
  valid: boolean;
  challengeId?: string;
  phoneHash?: string;
  purpose?: OtpPurpose;
  verifiedAt?: string;
  expiresAtMs?: number;
  grantTokenHash?: string;
} {
  if (!grantToken || typeof grantToken !== 'string') return { valid: false };
  const parts = grantToken.trim().split('.');
  if (parts.length !== 2) return { valid: false };
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return { valid: false };

  const expectedSig = crypto
    .createHmac('sha256', getOtpHashSecret())
    .update(`cigap-otp-grant-v1:${encodedPayload}`, 'utf8')
    .digest('base64url');

  const sigA = Buffer.from(providedSig, 'utf8');
  const sigB = Buffer.from(expectedSig, 'utf8');
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as {
      cid?: string;
      ph?: string;
      pur?: OtpPurpose;
      vat?: string;
      exp?: number;
    };
    if (!parsed.cid || !parsed.ph || !parsed.pur || !parsed.vat || typeof parsed.exp !== 'number') {
      return { valid: false };
    }
    if (Date.now() > parsed.exp) {
      return { valid: false };
    }
    const grantTokenHash = crypto.createHash('sha256').update(grantToken.trim(), 'utf8').digest('hex');
    return {
      valid: true,
      challengeId: parsed.cid,
      phoneHash: parsed.ph,
      purpose: parsed.pur,
      verifiedAt: parsed.vat,
      expiresAtMs: parsed.exp,
      grantTokenHash,
    };
  } catch {
    return { valid: false };
  }
}

export function getWhatsAppOtpRuntimeStatus(): WhatsAppOtpConfigStatus {
  const isProd = isProductionRuntime();
  const cfg = getOtpConfigValues();

  const configuredProvider = (process.env.WHATSAPP_PROVIDER || 'meta_cloud_api').trim().toLowerCase();
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const businessAccountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || '';
  const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || '';
  const templateLanguage = (process.env.WHATSAPP_OTP_TEMPLATE_LANGUAGE || 'id').trim() || 'id';
  const graphApiVersion = getSafeGraphApiVersion();
  const otpHashSecret = process.env.OTP_HASH_SECRET?.trim() || '';
  const phoneEncryptionKey = process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() || '';
  const liveTemplateApproved = Boolean(
    cachedMetaVerification &&
      Date.now() < cachedMetaVerification.expiresAtMs &&
      cachedMetaVerification.result.liveApprovedAuthenticationTemplate
  );

  const persistentDbReady =
    Boolean(process.env.DATABASE_URL?.trim()) &&
    process.env.CIGAP_STORAGE_DRIVER?.trim().toLowerCase() === 'postgres';

  const missingRequirements: string[] = [];
  if (!accessToken) missingRequirements.push('WHATSAPP_ACCESS_TOKEN belum dikonfigurasi di server');
  if (!phoneNumberId || !/^\d+$/.test(phoneNumberId)) {
    missingRequirements.push('WHATSAPP_PHONE_NUMBER_ID belum dikonfigurasi atau tidak valid');
  }
  if (!businessAccountId || !/^\d+$/.test(businessAccountId)) {
    missingRequirements.push('WHATSAPP_BUSINESS_ACCOUNT_ID belum dikonfigurasi atau tidak valid');
  }
  if (!templateName) {
    missingRequirements.push('WHATSAPP_OTP_TEMPLATE_NAME (kategori AUTHENTICATION) belum diisi');
  }
  if (otpHashSecret.length < 32) {
    missingRequirements.push('OTP_HASH_SECRET (minimal 32 karakter acak) belum dikonfigurasi');
  }
  if (phoneEncryptionKey.length < 32) {
    missingRequirements.push(
      'CIGAP_PHONE_ENCRYPTION_KEY (minimal 32 karakter acak terpisah) belum dikonfigurasi'
    );
  }
  if (!persistentDbReady) {
    missingRequirements.push(
      'Penyimpanan challenge PostgreSQL persisten belum aktif (DATABASE_URL + CIGAP_STORAGE_DRIVER=postgres)'
    );
  }

  const realMetaCredsPresent =
    Boolean(accessToken) &&
    /^\d+$/.test(phoneNumberId) &&
    /^\d+$/.test(businessAccountId) &&
    Boolean(templateName) &&
    otpHashSecret.length >= 32 &&
    phoneEncryptionKey.length >= 32;

  // Hard rule: real WhatsApp OTP is NEVER enabled unless persistent PostgreSQL is active
  // AND all canonical Meta credentials + server secrets are present.
  // Live Meta Graph API template approval (APPROVED + AUTHENTICATION) is enforced on every send.
  const realWhatsAppReady =
    configuredProvider === 'meta_cloud_api' && realMetaCredsPresent && persistentDbReady;

  if (realWhatsAppReady) {
    return {
      mode: 'real_whatsapp',
      provider: 'meta_cloud_api',
      isProduction: isProd,
      isSimulation: false,
      realWhatsAppReady: true,
      persistentDbReady,
      templateApproved: liveTemplateApproved,
      templateNameConfigured: Boolean(templateName),
      templateLanguage,
      graphApiVersion,
      ttlSeconds: cfg.ttlSeconds,
      resendCooldownSeconds: cfg.resendCooldownSeconds,
      maxAttempts: cfg.maxAttempts,
      maxSendsPerWindow: cfg.maxSendsPerWindow,
      missingRequirements: [],
      statusMessage: 'WhatsApp Business Cloud API aktif dengan template Authentication resmi Meta.',
    };
  }

  // On Production / Vercel: NEVER silently fall back to Mock OTP!
  if (isProd) {
    return {
      mode: 'unconfigured_blocked',
      provider: 'meta_cloud_api',
      isProduction: true,
      isSimulation: false,
      realWhatsAppReady: false,
      persistentDbReady,
      templateApproved: liveTemplateApproved,
      templateNameConfigured: Boolean(templateName),
      templateLanguage,
      graphApiVersion,
      ttlSeconds: cfg.ttlSeconds,
      resendCooldownSeconds: cfg.resendCooldownSeconds,
      maxAttempts: cfg.maxAttempts,
      maxSendsPerWindow: cfg.maxSendsPerWindow,
      missingRequirements,
      statusMessage:
        'Verifikasi OTP WhatsApp Production belum aktif karena prasyarat Meta Cloud API atau database PostgreSQL persisten belum lengkap. Warga tetap dapat melapor tanpa OTP.',
    };
  }

  // Development / Google AI Studio Live Preview: clear simulation mode
  return {
    mode: 'dev_mock',
    provider: 'mock_dev',
    isProduction: false,
    isSimulation: true,
    realWhatsAppReady: false,
    persistentDbReady,
    templateApproved: liveTemplateApproved,
    templateNameConfigured: Boolean(templateName),
    templateLanguage,
    graphApiVersion,
    ttlSeconds: cfg.ttlSeconds,
    resendCooldownSeconds: cfg.resendCooldownSeconds,
    maxAttempts: cfg.maxAttempts,
    maxSendsPerWindow: cfg.maxSendsPerWindow,
    missingRequirements,
    statusMessage:
      'Mode Simulasi OTP aktif khusus pengembangan/Live Preview. Pesan WhatsApp sungguhan TIDAK dikirim hingga kredensial Meta Cloud API, template AUTHENTICATION APPROVED, dan PostgreSQL persisten aktif.',
  };
}

export interface MetaLiveVerificationResult {
  checkedAt: string;
  graphApiVersion: string;
  tokenStatus: 'READY' | 'NOT CONFIGURED' | 'INVALID' | 'NEEDS REVIEW';
  tokenDetail: string;
  tokenPermissions: string[];
  phoneNumberStatus: 'READY' | 'NOT CONFIGURED' | 'INVALID' | 'NEEDS REVIEW';
  phoneNumberDetail: string;
  displayPhoneNumber?: string;
  verifiedName?: string;
  templateStatus: 'READY' | 'NOT CONFIGURED' | 'INVALID' | 'NEEDS REVIEW';
  templateDetail: string;
  templateActualStatus?: string;
  templateActualCategory?: string;
  templateActualLanguage?: string;
  templateHasOtpComponent?: boolean;
  templateCodeExpirationMinutes?: number | null;
  liveApprovedAuthenticationTemplate: boolean;
}

let cachedMetaVerification: {
  fingerprint: string;
  expiresAtMs: number;
  result: MetaLiveVerificationResult;
} | null = null;

function getSafeGraphApiVersion(): string {
  const rawVersion = (process.env.META_GRAPH_API_VERSION || 'v21.0').trim() || 'v21.0';
  return /^v\d+\.\d+$/.test(rawVersion) ? rawVersion : 'v21.0';
}

/**
 * Performs LIVE verification against official Meta Graph API:
 *   1. Validates System User Token & Phone Number ID via GET /{phoneNumberId}
 *   2. Inspects token permissions (whatsapp_business_messaging / whatsapp_business_management)
 *   3. Inspects actual Authentication Template via GET /{WABA_ID}/message_templates
 *      (live Meta Graph API status is the sole authoritative source of truth)
 *
 * NEVER logs or returns WHATSAPP_ACCESS_TOKEN.
 */
export async function verifyMetaCredentialsAndTemplateLive(options: {
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
} = {}): Promise<MetaLiveVerificationResult> {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || '';
  const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || '';
  const templateLanguage = (process.env.WHATSAPP_OTP_TEMPLATE_LANGUAGE || 'id').trim() || 'id';
  const graphApiVersion = getSafeGraphApiVersion();
  const checkedAt = new Date().toISOString();

  if (!accessToken) {
    return {
      checkedAt,
      graphApiVersion,
      tokenStatus: 'NOT CONFIGURED',
      tokenDetail: 'WHATSAPP_ACCESS_TOKEN (System User Token) belum dikonfigurasi pada server.',
      tokenPermissions: [],
      phoneNumberStatus: phoneNumberId && /^\d+$/.test(phoneNumberId) ? 'NEEDS REVIEW' : 'NOT CONFIGURED',
      phoneNumberDetail: phoneNumberId
        ? 'WHATSAPP_PHONE_NUMBER_ID terisi tetapi belum dapat diverifikasi tanpa System User Token.'
        : 'WHATSAPP_PHONE_NUMBER_ID belum dikonfigurasi.',
      templateStatus: templateName ? 'NEEDS REVIEW' : 'NOT CONFIGURED',
      templateDetail: templateName
        ? 'Template Authentication belum dapat diverifikasi ke Meta Graph API karena access token belum dikonfigurasi.'
        : 'WHATSAPP_OTP_TEMPLATE_NAME belum dikonfigurasi.',
      liveApprovedAuthenticationTemplate: false,
    };
  }

  const fingerprint = crypto
    .createHash('sha256')
    .update(
      `${graphApiVersion}:${phoneNumberId}:${wabaId}:${templateName}:${templateLanguage}:${crypto
        .createHash('sha256')
        .update(accessToken)
        .digest('hex')}`
    )
    .digest('hex');

  if (
    !options.forceRefresh &&
    !options.fetchImpl &&
    cachedMetaVerification &&
    cachedMetaVerification.fingerprint === fingerprint &&
    Date.now() < cachedMetaVerification.expiresAtMs
  ) {
    return cachedMetaVerification.result;
  }

  const doFetch = options.fetchImpl || fetch;
  const authHeaders = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
  };

  let tokenStatus: MetaLiveVerificationResult['tokenStatus'] = 'NEEDS REVIEW';
  let tokenDetail = 'Belum dapat memverifikasi System User Token.';
  let tokenPermissions: string[] = [];
  let phoneNumberStatus: MetaLiveVerificationResult['phoneNumberStatus'] = 'NOT CONFIGURED';
  let phoneNumberDetail = 'WHATSAPP_PHONE_NUMBER_ID belum dikonfigurasi.';
  let displayPhoneNumber: string | undefined;
  let verifiedName: string | undefined;
  let templateStatus: MetaLiveVerificationResult['templateStatus'] = 'NOT CONFIGURED';
  let templateDetail = 'WHATSAPP_OTP_TEMPLATE_NAME atau WHATSAPP_BUSINESS_ACCOUNT_ID belum dikonfigurasi.';
  let templateActualStatus: string | undefined;
  let templateActualCategory: string | undefined;
  let templateActualLanguage: string | undefined;
  let templateHasOtpComponent: boolean | undefined;
  let templateCodeExpirationMinutes: number | null | undefined;
  let liveApprovedAuthenticationTemplate = false;

  // 1. Validate Phone Number ID + System User Token via Graph API
  if (!phoneNumberId) {
    phoneNumberStatus = 'NOT CONFIGURED';
    phoneNumberDetail = 'WHATSAPP_PHONE_NUMBER_ID belum diisi.';
  } else if (!/^\d+$/.test(phoneNumberId)) {
    phoneNumberStatus = 'INVALID';
    phoneNumberDetail = 'Format WHATSAPP_PHONE_NUMBER_ID tidak valid (harus berupa angka ID Meta).';
  } else {
    try {
      const phoneUrl = `https://graph.facebook.com/${graphApiVersion}/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,status`;
      const phoneRes = await doFetch(phoneUrl, {
        method: 'GET',
        headers: authHeaders,
        signal: AbortSignal.timeout(8_000),
      });
      const phoneJson = (await phoneRes.json().catch(() => ({}))) as {
        id?: string;
        display_phone_number?: string;
        verified_name?: string;
        status?: string;
        error?: { code?: number; type?: string; message?: string };
      };

      if (phoneRes.ok && phoneJson.id) {
        tokenStatus = 'READY';
        tokenDetail = 'System User Access Token diterima oleh Meta Graph API.';
        phoneNumberStatus = 'READY';
        displayPhoneNumber = phoneJson.display_phone_number;
        verifiedName = phoneJson.verified_name;
        phoneNumberDetail = `Phone Number ID valid (${phoneJson.verified_name || 'WhatsApp Business'}${
          phoneJson.display_phone_number ? ` · ${phoneJson.display_phone_number}` : ''
        }).`;
      } else {
        const errCode = phoneJson?.error?.code;
        if (errCode === 190 || phoneRes.status === 401) {
          tokenStatus = 'INVALID';
          tokenDetail = 'WHATSAPP_ACCESS_TOKEN tidak valid atau kedaluwarsa (OAuthException 190).';
          phoneNumberStatus = 'NEEDS REVIEW';
          phoneNumberDetail = 'Tidak dapat memverifikasi Phone Number ID karena access token ditolak.';
        } else {
          tokenStatus = 'NEEDS REVIEW';
          tokenDetail = `Meta Graph API menolak akses ke Phone Number ID (HTTP ${phoneRes.status}${
            errCode ? ` / kode ${errCode}` : ''
          }). Periksa izin aset System User.`;
          phoneNumberStatus = 'INVALID';
          phoneNumberDetail = `Phone Number ID tidak dapat diakses atau tidak ditemukan pada WABA terkait (HTTP ${phoneRes.status}).`;
        }
      }
    } catch {
      tokenStatus = 'NEEDS REVIEW';
      tokenDetail = 'Gagal menghubungi Meta Graph API (timeout/jaringan) saat memverifikasi token.';
      phoneNumberStatus = 'NEEDS REVIEW';
      phoneNumberDetail = 'Gagal menjangkau Meta Graph API untuk memverifikasi Phone Number ID.';
    }
  }

  // 2. Inspect System User permissions (best-effort; never fatal if endpoint restricted)
  if (tokenStatus !== 'INVALID') {
    try {
      const permUrl = `https://graph.facebook.com/${graphApiVersion}/me/permissions`;
      const permRes = await doFetch(permUrl, {
        method: 'GET',
        headers: authHeaders,
        signal: AbortSignal.timeout(6_000),
      });
      if (permRes.ok) {
        const permJson = (await permRes.json().catch(() => ({}))) as {
          data?: Array<{ permission?: string; status?: string }>;
        };
        tokenPermissions = (permJson.data || [])
          .filter((p) => p.status === 'granted' && typeof p.permission === 'string')
          .map((p) => p.permission!);
        if (tokenPermissions.length > 0) {
          const hasMessaging = tokenPermissions.includes('whatsapp_business_messaging');
          const hasManagement = tokenPermissions.includes('whatsapp_business_management');
          if (!hasMessaging || !hasManagement) {
            tokenStatus = 'NEEDS REVIEW';
            tokenDetail = `Izin token belum lengkap. Wajib memiliki whatsapp_business_messaging & whatsapp_business_management (terdeteksi: ${tokenPermissions.join(', ')}).`;
          }
        }
      }
    } catch {
      // ignore optional permissions probe failure
    }
  }

  // 3. LIVE Authentication Template verification via GET /{WABA_ID}/message_templates
  if (!wabaId || !/^\d+$/.test(wabaId)) {
    templateStatus = wabaId ? 'INVALID' : 'NOT CONFIGURED';
    templateDetail = wabaId
      ? 'WHATSAPP_BUSINESS_ACCOUNT_ID tidak valid (harus berupa ID numerik WABA).'
      : 'WHATSAPP_BUSINESS_ACCOUNT_ID belum dikonfigurasi untuk pemeriksaan template.';
  } else if (!templateName) {
    templateStatus = 'NOT CONFIGURED';
    templateDetail = 'WHATSAPP_OTP_TEMPLATE_NAME belum dikonfigurasi.';
  } else if (tokenStatus === 'INVALID') {
    templateStatus = 'INVALID';
    templateDetail = 'Template tidak dapat diverifikasi karena WHATSAPP_ACCESS_TOKEN tidak valid.';
  } else {
    try {
      const tplUrl = new URL(
        `https://graph.facebook.com/${graphApiVersion}/${wabaId}/message_templates`
      );
      tplUrl.searchParams.set('name', templateName);
      tplUrl.searchParams.set('limit', '10');

      const tplRes = await doFetch(tplUrl.toString(), {
        method: 'GET',
        headers: authHeaders,
        signal: AbortSignal.timeout(8_000),
      });

      const tplJson = (await tplRes.json().catch(() => ({}))) as {
        data?: Array<{
          name?: string;
          status?: string;
          category?: string;
          language?: string;
          components?: Array<{
            type?: string;
            code_expiration_minutes?: number;
            buttons?: Array<{ type?: string; otp_type?: string }>;
          }>;
        }>;
        error?: { code?: number; message?: string };
      };

      if (!tplRes.ok) {
        if (tplJson?.error?.code === 190 || tplRes.status === 401) {
          tokenStatus = 'INVALID';
          tokenDetail = 'WHATSAPP_ACCESS_TOKEN tidak valid atau kedaluwarsa saat membaca template.';
        }
        templateStatus = 'INVALID';
        templateDetail = `Meta Graph API gagal memuat template (HTTP ${tplRes.status}${
          tplJson?.error?.code ? ` / kode ${tplJson.error.code}` : ''
        }).`;
      } else {
        const candidates = (tplJson.data || []).filter((t) => t.name === templateName);
        const exactMatch =
          candidates.find(
            (t) =>
              (t.language || '').toLowerCase() === templateLanguage.toLowerCase()
          ) || candidates[0];

        if (!exactMatch) {
          templateStatus = 'INVALID';
          templateDetail = `Template "${templateName}" tidak ditemukan pada WABA ${wabaId}.`;
        } else {
          templateActualStatus = (exactMatch.status || 'UNKNOWN').toUpperCase();
          templateActualCategory = (exactMatch.category || 'UNKNOWN').toUpperCase();
          templateActualLanguage = exactMatch.language || '';

          const components = Array.isArray(exactMatch.components) ? exactMatch.components : [];
          const bodyComp = components.find((c) => (c.type || '').toUpperCase() === 'BODY');
          const footerComp = components.find((c) => (c.type || '').toUpperCase() === 'FOOTER');
          const buttonsComp = components.find((c) => (c.type || '').toUpperCase() === 'BUTTONS');
          const hasOtpButton = Boolean(
            buttonsComp?.buttons?.some((b) => {
              const bType = (b.type || '').toUpperCase();
              const otpType = (b.otp_type || '').toUpperCase();
              return bType === 'OTP' || otpType === 'COPY_CODE' || otpType === 'ONE_TAP';
            })
          );
          templateHasOtpComponent = Boolean(bodyComp) && (hasOtpButton || components.length > 0);
          templateCodeExpirationMinutes =
            typeof footerComp?.code_expiration_minutes === 'number'
              ? footerComp.code_expiration_minutes
              : null;

          const languageMatches =
            templateActualLanguage.toLowerCase() === templateLanguage.toLowerCase();

          if (templateActualCategory !== 'AUTHENTICATION') {
            templateStatus = 'INVALID';
            templateDetail = `Template "${templateName}" berkategori ${templateActualCategory}, bukan AUTHENTICATION. Sistem menolak menggunakan template marketing/utility untuk OTP.`;
          } else if (!languageMatches) {
            templateStatus = 'INVALID';
            templateDetail = `Bahasa template di Meta (${templateActualLanguage}) tidak cocok dengan WHATSAPP_OTP_TEMPLATE_LANGUAGE (${templateLanguage}).`;
          } else if (
            templateActualStatus === 'REJECTED' ||
            templateActualStatus === 'DISABLED' ||
            templateActualStatus === 'PAUSED' ||
            templateActualStatus === 'FLAGGED'
          ) {
            templateStatus = 'INVALID';
            templateDetail = `Template "${templateName}" ditolak/dinonaktifkan oleh Meta (status: ${templateActualStatus}). Pengiriman OTP nyata diblokir.`;
          } else if (templateActualStatus !== 'APPROVED') {
            templateStatus = 'NEEDS REVIEW';
            templateDetail = `Status aktual template "${templateName}" di Meta adalah ${templateActualStatus} (belum APPROVED). Pengiriman OTP nyata dinonaktifkan hingga disetujui Meta.`;
          } else if (!templateHasOtpComponent) {
            templateStatus = 'NEEDS REVIEW';
            templateDetail = `Template "${templateName}" berstatus APPROVED tetapi komponen OTP/COPY_CODE perlu diperiksa ulang di Meta Business Manager.`;
          } else {
            templateStatus = 'READY';
            liveApprovedAuthenticationTemplate = true;
            templateDetail = `Template "${templateName}" terverifikasi LIVE di Meta: kategori AUTHENTICATION, bahasa ${templateActualLanguage}, status APPROVED${
              templateCodeExpirationMinutes
                ? `, TTL kode ${templateCodeExpirationMinutes} menit`
                : ''
            }.`;
          }
        }
      }
    } catch {
      templateStatus = 'NEEDS REVIEW';
      templateDetail = 'Gagal menjangkau Meta Graph API (timeout/jaringan) saat memeriksa template.';
    }
  }

  const result: MetaLiveVerificationResult = {
    checkedAt,
    graphApiVersion,
    tokenStatus,
    tokenDetail,
    tokenPermissions,
    phoneNumberStatus,
    phoneNumberDetail,
    displayPhoneNumber,
    verifiedName,
    templateStatus,
    templateDetail,
    templateActualStatus,
    templateActualCategory,
    templateActualLanguage,
    templateHasOtpComponent,
    templateCodeExpirationMinutes,
    liveApprovedAuthenticationTemplate,
  };

  if (!options.fetchImpl) {
    cachedMetaVerification = {
      fingerprint,
      expiresAtMs: Date.now() + 60_000,
      result,
    };
  }

  return result;
}

export function clearMetaVerificationCache(): void {
  cachedMetaVerification = null;
}

/**
 * Official Meta WhatsApp Business Platform Cloud API adapter.
 * Uses only Meta Graph API official REST endpoint with AUTHENTICATION template (COPY_CODE).
 * Enforces LIVE template verification before sending (never trusts env boolean alone).
 */
export class WhatsAppCloudApiProvider implements WhatsAppOtpProvider {
  readonly name = 'meta_cloud_api' as const;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}) {
    this.fetchImpl = options.fetchImpl || fetch;
    this.timeoutMs = options.timeoutMs || 10_000;
  }

  async sendAuthenticationOtp(params: SendOtpProviderParams): Promise<SendOtpProviderResult> {
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
    const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || '';
    const templateLanguage = (process.env.WHATSAPP_OTP_TEMPLATE_LANGUAGE || 'id').trim() || 'id';
    const safeVersion = getSafeGraphApiVersion();

    if (!accessToken || !/^\d+$/.test(phoneNumberId) || !templateName) {
      return {
        ok: false,
        provider: 'meta_cloud_api',
        deliveryStatus: 'failed',
        errorCode: 'WHATSAPP_CONFIG_INCOMPLETE',
        safeErrorMessage:
          'Konfigurasi Meta WhatsApp Cloud API belum lengkap. Pengiriman OTP nyata dinonaktifkan.',
      };
    }

    // Mandatory LIVE check against Meta Graph API (sole source of truth for template status)
    const liveCheck = await verifyMetaCredentialsAndTemplateLive({
      fetchImpl: this.fetchImpl,
    });
    if (liveCheck.tokenStatus === 'INVALID') {
      return {
        ok: false,
        provider: 'meta_cloud_api',
        deliveryStatus: 'failed',
        errorCode: 'INVALID_ACCESS_TOKEN',
        safeErrorMessage:
          'Kredensial layanan WhatsApp Cloud API tidak valid. Warga tetap dapat mengirim laporan tanpa verifikasi OTP.',
      };
    }
    if (!liveCheck.liveApprovedAuthenticationTemplate) {
      return {
        ok: false,
        provider: 'meta_cloud_api',
        deliveryStatus: 'failed',
        errorCode:
          liveCheck.templateActualCategory && liveCheck.templateActualCategory !== 'AUTHENTICATION'
            ? 'TEMPLATE_INVALID_CATEGORY'
            : 'TEMPLATE_NOT_APPROVED',
        safeErrorMessage:
          'Template Authentication OTP belum berstatus APPROVED di Meta Business Manager. Pengiriman OTP nyata dinonaktifkan; warga tetap dapat melapor tanpa OTP.',
      };
    }

    const endpoint = `https://graph.facebook.com/${safeVersion}/${phoneNumberId}/messages`;
    // Meta Cloud API expects digits without leading '+'
    const recipientDigits = params.e164Phone.replace(/^\+/, '');

    // Official Meta Authentication Template payload with COPY_CODE button parameter
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: recipientDigits,
      type: 'template',
      template: {
        name: templateName,
        language: {
          code: templateLanguage,
        },
        components: [
          {
            type: 'body',
            parameters: [
              {
                type: 'text',
                text: params.otpCode,
              },
            ],
          },
          {
            type: 'button',
            sub_type: 'url',
            index: '0',
            parameters: [
              {
                type: 'text',
                text: params.otpCode,
              },
            ],
          },
        ],
      },
    };

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
      const response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeout));

      const data = (await response.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string; message_status?: string }>;
        error?: { code?: number; message?: string };
      };

      if (!response.ok) {
        return {
          ok: false,
          provider: 'meta_cloud_api',
          deliveryStatus: 'failed',
          errorCode: data?.error?.code ? `META_${data.error.code}` : `HTTP_${response.status}`,
          safeErrorMessage:
            'Pengiriman kode verifikasi melalui WhatsApp gagal diproses penyedia layanan. Silakan coba beberapa saat lagi atau lanjutkan laporan tanpa verifikasi WhatsApp.',
        };
      }

      const providerMessageId = data?.messages?.[0]?.id;
      return {
        ok: true,
        provider: 'meta_cloud_api',
        providerMessageId,
        deliveryStatus: 'sent',
      };
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        provider: 'meta_cloud_api',
        deliveryStatus: 'failed',
        errorCode: isTimeout ? 'PROVIDER_TIMEOUT' : 'PROVIDER_NETWORK_ERROR',
        safeErrorMessage: isTimeout
          ? 'Permintaan ke WhatsApp Cloud API melewati batas waktu (timeout). Silakan coba ulang atau kirim laporan tanpa verifikasi WhatsApp.'
          : 'Layanan WhatsApp Cloud API sedang tidak dapat dijangkau. Silakan coba kembali atau kirim laporan tanpa verifikasi WhatsApp.',
      };
    }
  }
}

/**
 * Strictly Development / Google AI Studio Live Preview simulation provider.
 * Refuses to run in Production/Vercel. Never sends real WhatsApp messages.
 */
export class MockDevOtpProvider implements WhatsAppOtpProvider {
  readonly name = 'mock_dev' as const;

  async sendAuthenticationOtp(params: SendOtpProviderParams): Promise<SendOtpProviderResult> {
    if (isProductionRuntime()) {
      return {
        ok: false,
        provider: 'mock_dev',
        deliveryStatus: 'failed',
        errorCode: 'MOCK_DISABLED_IN_PRODUCTION',
        safeErrorMessage: 'Mode simulasi OTP tidak diizinkan pada lingkungan Production.',
      };
    }

    // Allows isolated automated tests to verify provider timeout & failure handling cleanly
    if (process.env.CIGAP_SIMULATE_OTP_PROVIDER_FAILURE === 'timeout') {
      return {
        ok: false,
        provider: 'mock_dev',
        deliveryStatus: 'failed',
        errorCode: 'PROVIDER_TIMEOUT',
        safeErrorMessage:
          'Simulasi timeout provider WhatsApp. Silakan coba ulang atau lanjutkan tanpa verifikasi OTP.',
      };
    }
    if (process.env.CIGAP_SIMULATE_OTP_PROVIDER_FAILURE === 'true') {
      return {
        ok: false,
        provider: 'mock_dev',
        deliveryStatus: 'failed',
        errorCode: 'SIMULATED_PROVIDER_FAILURE',
        safeErrorMessage:
          'Simulasi kegagalan pengiriman provider WhatsApp. Silakan coba ulang atau lanjutkan tanpa verifikasi OTP.',
      };
    }

    const cfg = getOtpConfigValues();
    const now = Date.now();
    // Prune expired simulation previews
    for (const [k, v] of devSimulationInbox.entries()) {
      if (v.expiresAtMs <= now) devSimulationInbox.delete(k);
    }

    const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || 'cigap_otp_auth_id';
    devSimulationInbox.set(params.challengeId, {
      challengeId: params.challengeId,
      phoneMasked: maskE164Phone(params.e164Phone),
      otpCode: params.otpCode,
      templateName,
      expiresAtMs: now + cfg.ttlSeconds * 1000,
      createdAt: new Date(now).toISOString(),
    });

    return {
      ok: true,
      provider: 'mock_dev',
      providerMessageId: `sim_wamid_${crypto.randomBytes(8).toString('hex')}`,
      deliveryStatus: 'simulated_dev',
    };
  }
}

export function getDevSimulationPreview(challengeId: string): DevSimulationPreview | null {
  if (isProductionRuntime()) return null;
  const status = getWhatsAppOtpRuntimeStatus();
  if (status.mode !== 'dev_mock') return null;
  const entry = devSimulationInbox.get(challengeId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAtMs) {
    devSimulationInbox.delete(challengeId);
    return null;
  }
  return entry;
}

export function clearDevSimulationPreview(challengeId: string): void {
  devSimulationInbox.delete(challengeId);
}

export function resolveActiveOtpProvider(): {
  status: WhatsAppOtpConfigStatus;
  provider: WhatsAppOtpProvider | null;
} {
  const status = getWhatsAppOtpRuntimeStatus();
  if (status.mode === 'real_whatsapp') {
    return { status, provider: new WhatsAppCloudApiProvider() };
  }
  if (status.mode === 'dev_mock') {
    return { status, provider: new MockDevOtpProvider() };
  }
  return { status, provider: null };
}

/**
 * Verifies Meta webhook payload HMAC-SHA256 signature (X-Hub-Signature-256) against exact raw request body bytes.
 * Always fails closed if WHATSAPP_APP_SECRET is missing, rawBody is empty, or signature is invalid.
 */
export function verifyMetaWebhookSignature(
  rawBody: Buffer | string | undefined,
  signatureHeader?: string
): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!appSecret) {
    return false;
  }
  if (rawBody === undefined || rawBody === null) {
    return false;
  }
  const rawBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  if (rawBuffer.length === 0) {
    return false;
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const providedHex = signatureHeader.slice('sha256='.length).trim();
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBuffer)
    .digest('hex');
  return timingSafeHexEquals(providedHex, expectedHex);
}

export function computeWebhookEventKey(
  messageId: string,
  status: string,
  timestamp?: string
): string {
  return crypto
    .createHash('sha256')
    .update(`meta-wa:${messageId}:${status}:${timestamp || ''}`, 'utf8')
    .digest('hex');
}
