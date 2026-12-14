import { isHardenedCloudRuntime } from './runtimeEnv.ts';
import {
  getActivePgTxClient,
  getPostgresPool,
  isPostgresDriverEnabled,
  withPgTransaction,
} from './postgresRepo.ts';
import type { StoredEmailOtpChallenge } from './emailOtp.ts';

export type EmailOtpReservationBlockReason = 'cooldown' | 'rate_limit';

export interface EmailOtpReservationResult {
  reserved: boolean;
  reason?: EmailOtpReservationBlockReason;
  retryAfterSeconds?: number;
}

export interface EmailOtpChallengeExpectedState {
  attempts: number;
  verifiedAt?: string;
  consumedAt?: string;
  grantTokenHash?: string;
}

interface RawEmailOtpChallengeRow {
  id: string;
  challenge_id: string;
  recipient_hash: string;
  recipient_masked: string | null;
  otp_hash: string;
  purpose: StoredEmailOtpChallenge['purpose'];
  expires_at: Date | string;
  attempts: number;
  max_attempts: number;
  sent_at: Date | string;
  resend_available_at: Date | string;
  verified_at: Date | string | null;
  consumed_at: Date | string | null;
  grant_token_hash: string | null;
  grant_expires_at: Date | string | null;
  provider: StoredEmailOtpChallenge['provider'];
  provider_message_id: string | null;
  delivery_status: StoredEmailOtpChallenge['deliveryStatus'];
  created_at: Date | string;
}

const developmentChallenges = new Map<string, StoredEmailOtpChallenge>();
const developmentSuppressionHashes = new Set<string>();

function toDateMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function toIso(value: Date | string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function mapEmailOtpRow(row: RawEmailOtpChallengeRow): StoredEmailOtpChallenge {
  const expiresAt = toIso(row.expires_at);
  const sentAt = toIso(row.sent_at);
  const resendAvailableAt = toIso(row.resend_available_at);
  const createdAt = toIso(row.created_at);

  if (!expiresAt || !sentAt || !resendAvailableAt || !createdAt) {
    throw new Error('Data challenge Email OTP PostgreSQL memiliki timestamp yang tidak valid.');
  }

  const verifiedAt = toIso(row.verified_at);
  const consumedAt = toIso(row.consumed_at);
  const grantExpiresAt = toIso(row.grant_expires_at);

  return {
    id: row.id,
    challengeId: row.challenge_id,
    recipientHash: row.recipient_hash,
    recipientMasked: row.recipient_masked || '***',
    otpHash: row.otp_hash,
    purpose: row.purpose,
    expiresAtMs: Date.parse(expiresAt),
    expiresAt,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    sentAtMs: Date.parse(sentAt),
    sentAt,
    resendAvailableAtMs: Date.parse(resendAvailableAt),
    resendAvailableAt,
    verifiedAt,
    consumedAt,
    grantTokenHash: row.grant_token_hash || undefined,
    grantExpiresAtMs: grantExpiresAt ? Date.parse(grantExpiresAt) : undefined,
    provider: row.provider,
    providerMessageId: row.provider_message_id || undefined,
    deliveryStatus: row.delivery_status,
    createdAt,
  };
}

function assertDevelopmentFallbackAllowed(): void {
  if (isHardenedCloudRuntime()) {
    throw new Error(
      'Penyimpanan Email OTP persisten tidak aktif. Mode in-memory ditolak pada runtime Production.'
    );
  }
}

/**
 * Atomically reserves a challenge for one normalized email recipient.
 * PostgreSQL uses a recipient-scoped advisory transaction lock, so parallel
 * requests cannot bypass the cooldown or send-window limit.
 * In local development, an isolated in-memory store is used; it is never
 * allowed in hardened cloud/production runtimes.
 */
export async function reserveEmailOtpChallenge(
  challenge: StoredEmailOtpChallenge,
  options: { windowMs: number; maxSendsPerWindow: number; nowMs?: number }
): Promise<EmailOtpReservationResult> {
  if (!/^[0-9a-f]{64}$/.test(challenge.recipientHash)) {
    throw new Error('Hash penerima Email OTP tidak valid.');
  }
  if (!Number.isFinite(options.windowMs) || options.windowMs <= 0) {
    throw new Error('Jendela rate limit Email OTP tidak valid.');
  }
  if (!Number.isInteger(options.maxSendsPerWindow) || options.maxSendsPerWindow < 1) {
    throw new Error('Batas pengiriman Email OTP tidak valid.');
  }

  const nowMs = options.nowMs ?? Date.now();
  const windowStart = new Date(nowMs - options.windowMs);
  const retrySeconds = (targetMs: number) => Math.max(1, Math.ceil((targetMs - nowMs) / 1000));

  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    if (!pool) throw new Error('PostgreSQL pool tidak tersedia untuk penyimpanan Email OTP.');

    return withPgTransaction(async (client) => {
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended('cigap-email-otp:' || $1, 0))`,
        [challenge.recipientHash]
      );

      const recent = await client.query<{
        sent_at: Date | string;
        resend_available_at: Date | string;
      }>(
        `SELECT sent_at, resend_available_at
           FROM otp_challenges
          WHERE channel = 'email'
            AND recipient_hash = $1
            AND sent_at >= $2
          ORDER BY sent_at DESC`,
        [challenge.recipientHash, windowStart]
      );

      const latest = recent.rows[0];
      if (latest) {
        const resendAt = toDateMs(latest.resend_available_at);
        if (Number.isFinite(resendAt) && nowMs < resendAt) {
          return { reserved: false, reason: 'cooldown', retryAfterSeconds: retrySeconds(resendAt) };
        }
      }

      if (recent.rows.length >= options.maxSendsPerWindow) {
        const oldest = recent.rows[recent.rows.length - 1];
        const oldestSentAt = toDateMs(oldest.sent_at);
        return {
          reserved: false,
          reason: 'rate_limit',
          retryAfterSeconds: retrySeconds(oldestSentAt + options.windowMs),
        };
      }

      await client.query(
        `INSERT INTO otp_challenges (
           id, challenge_id, channel, phone_hash, recipient_hash, recipient_masked,
           otp_hash, purpose, expires_at, attempts, max_attempts, sent_at,
           resend_available_at, verified_at, consumed_at, grant_token_hash,
           grant_expires_at, provider, provider_message_id, delivery_status, created_at
         ) VALUES (
           $1, $2, 'email', NULL, $3, $4,
           $5, $6, $7, $8, $9, $10,
           $11, NULL, NULL, NULL,
           NULL, $12, $13, $14, $15
         )`,
        [
          challenge.id,
          challenge.challengeId,
          challenge.recipientHash,
          challenge.recipientMasked,
          challenge.otpHash,
          challenge.purpose,
          new Date(challenge.expiresAtMs),
          challenge.attempts,
          challenge.maxAttempts,
          new Date(challenge.sentAtMs),
          new Date(challenge.resendAvailableAtMs),
          challenge.provider,
          challenge.providerMessageId || null,
          challenge.deliveryStatus,
          new Date(challenge.createdAt),
        ]
      );

      return { reserved: true };
    });
  }

  assertDevelopmentFallbackAllowed();
  const recent = [...developmentChallenges.values()]
    .filter(
      (item) =>
        item.recipientHash === challenge.recipientHash &&
        item.sentAtMs >= nowMs - options.windowMs
    )
    .sort((a, b) => b.sentAtMs - a.sentAtMs);

  const latest = recent[0];
  if (latest && nowMs < latest.resendAvailableAtMs) {
    return {
      reserved: false,
      reason: 'cooldown',
      retryAfterSeconds: retrySeconds(latest.resendAvailableAtMs),
    };
  }

  if (recent.length >= options.maxSendsPerWindow) {
    const oldest = recent[recent.length - 1];
    return {
      reserved: false,
      reason: 'rate_limit',
      retryAfterSeconds: retrySeconds(oldest.sentAtMs + options.windowMs),
    };
  }

  developmentChallenges.set(challenge.challengeId, { ...challenge });
  return { reserved: true };
}

export async function getEmailOtpChallenge(
  challengeId: string,
  recipientHash: string
): Promise<StoredEmailOtpChallenge | null> {
  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    const client = getActivePgTxClient() || pool;
    if (!client) throw new Error('PostgreSQL client tidak tersedia untuk membaca Email OTP.');
    const result = await client.query<RawEmailOtpChallengeRow>(
      `SELECT id, challenge_id, recipient_hash, recipient_masked, otp_hash, purpose,
              expires_at, attempts, max_attempts, sent_at, resend_available_at,
              verified_at, consumed_at, grant_token_hash, grant_expires_at,
              provider, provider_message_id, delivery_status, created_at
         FROM otp_challenges
        WHERE channel = 'email' AND challenge_id = $1 AND recipient_hash = $2
        LIMIT 1`,
      [challengeId, recipientHash]
    );
    return result.rows[0] ? mapEmailOtpRow(result.rows[0]) : null;
  }

  assertDevelopmentFallbackAllowed();
  const challenge = developmentChallenges.get(challengeId);
  if (!challenge || challenge.recipientHash !== recipientHash) return null;
  return { ...challenge };
}

/**
 * Compare-and-set update for mutable challenge fields. The expected state is
 * checked in SQL, preventing two concurrent verification requests from both
 * consuming the same OTP or overwriting each other's attempt counter.
 */
export async function updateEmailOtpChallenge(
  challenge: StoredEmailOtpChallenge,
  expected: EmailOtpChallengeExpectedState
): Promise<boolean> {
  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    const client = getActivePgTxClient() || pool;
    if (!client) throw new Error('PostgreSQL client tidak tersedia untuk memperbarui Email OTP.');
    const result = await client.query(
      `UPDATE otp_challenges
          SET attempts = $1,
              verified_at = $2,
              consumed_at = $3,
              grant_token_hash = $4,
              grant_expires_at = $5,
              provider_message_id = $6,
              delivery_status = $7
        WHERE channel = 'email'
          AND challenge_id = $8
          AND recipient_hash = $9
          AND attempts = $10
          AND verified_at IS NOT DISTINCT FROM $11::timestamptz
          AND consumed_at IS NOT DISTINCT FROM $12::timestamptz
          AND grant_token_hash IS NOT DISTINCT FROM $13::text`,
      [
        challenge.attempts,
        challenge.verifiedAt ? new Date(challenge.verifiedAt) : null,
        challenge.consumedAt ? new Date(challenge.consumedAt) : null,
        challenge.grantTokenHash || null,
        challenge.grantExpiresAtMs ? new Date(challenge.grantExpiresAtMs) : null,
        challenge.providerMessageId || null,
        challenge.deliveryStatus,
        challenge.challengeId,
        challenge.recipientHash,
        expected.attempts,
        expected.verifiedAt ? new Date(expected.verifiedAt) : null,
        expected.consumedAt ? new Date(expected.consumedAt) : null,
        expected.grantTokenHash || null,
      ]
    );
    return (result.rowCount || 0) === 1;
  }

  assertDevelopmentFallbackAllowed();
  const current = developmentChallenges.get(challenge.challengeId);
  if (
    !current ||
    current.recipientHash !== challenge.recipientHash ||
    current.attempts !== expected.attempts ||
    (current.verifiedAt || undefined) !== (expected.verifiedAt || undefined) ||
    (current.consumedAt || undefined) !== (expected.consumedAt || undefined) ||
    (current.grantTokenHash || undefined) !== (expected.grantTokenHash || undefined)
  ) {
    return false;
  }
  developmentChallenges.set(challenge.challengeId, {
    ...current,
    attempts: challenge.attempts,
    verifiedAt: challenge.verifiedAt,
    consumedAt: challenge.consumedAt,
    grantTokenHash: challenge.grantTokenHash,
    grantExpiresAtMs: challenge.grantExpiresAtMs,
    providerMessageId: challenge.providerMessageId,
    deliveryStatus: challenge.deliveryStatus,
  });
  return true;
}

export async function isEmailRecipientSuppressed(recipientHash: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(recipientHash)) {
    throw new Error('Hash penerima Email OTP tidak valid.');
  }
  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    if (!pool) throw new Error('PostgreSQL pool tidak tersedia untuk memeriksa suppression Email.');
    const result = await pool.query(
      `SELECT 1
         FROM email_suppression_list
        WHERE normalized_email_hash = $1
        LIMIT 1`,
      [recipientHash]
    );
    return (result.rowCount || 0) > 0;
  }

  assertDevelopmentFallbackAllowed();
  return developmentSuppressionHashes.has(recipientHash);
}

/** Add/remove helpers are intended for verified webhook/unsubscribe flows added later. */
export async function setEmailRecipientSuppressed(
  recipientHash: string,
  reason: 'hard_bounce' | 'complaint' | 'unsubscribed' | 'manual_block',
  sourceEventId?: string
): Promise<void> {
  if (!/^[0-9a-f]{64}$/.test(recipientHash)) {
    throw new Error('Hash penerima Email OTP tidak valid.');
  }
  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    if (!pool) throw new Error('PostgreSQL pool tidak tersedia untuk memperbarui suppression Email.');
    await pool.query(
      `INSERT INTO email_suppression_list (
         normalized_email_hash, reason, source_event_id, suppressed_at, updated_at
       ) VALUES ($1, $2, $3, NOW(), NOW())
       ON CONFLICT (normalized_email_hash) DO UPDATE SET
         reason = EXCLUDED.reason,
         source_event_id = EXCLUDED.source_event_id,
         suppressed_at = NOW(),
         updated_at = NOW()`,
      [recipientHash, reason, sourceEventId || null]
    );
    return;
  }

  assertDevelopmentFallbackAllowed();
  developmentSuppressionHashes.add(recipientHash);
}

export function clearDevelopmentEmailOtpState(): void {
  assertDevelopmentFallbackAllowed();
  developmentChallenges.clear();
  developmentSuppressionHashes.clear();
}
