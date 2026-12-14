import crypto from 'crypto';

// Ephemeral dev-only secret fallback (never persisted to repo; Production requires configured keys)
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getPhoneHashSecret(): string {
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
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;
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
 *   "0812-3456-7890"    -> "+6281234567890"
 *   "+62 812 3456 7890" -> "+6281234567890"
 *   "6281234567890"     -> "+6281234567890"
 *   "006281234567890"   -> "+6281234567890"
 *   "81234567890"       -> "+6281234567890"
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
 * Secret-keyed HMAC-SHA256 phone hash for private contact profile matching.
 * Preserves the exact domain separation used for historical database records.
 */
export function hashNormalizedPhone(e164Phone: string): string {
  return crypto
    .createHmac('sha256', getPhoneHashSecret())
    .update(`cigap-phone-e164:${e164Phone}`, 'utf8')
    .digest('hex');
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
