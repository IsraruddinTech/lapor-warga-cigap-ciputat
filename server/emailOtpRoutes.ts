import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { checkAndConsumePgRateLimit, isPostgresDriverEnabled } from './postgresRepo.ts';
import {
  computeEmailOtpHmac,
  createSignedEmailVerificationGrant,
  generateEmailOtpCode,
  getEmailOtpConfigValues,
  getEmailOtpRuntimeStatus,
  hashNormalizedEmail,
  maskEmailAddress,
  normalizeEmailAddress,
  resolveActiveEmailOtpProvider,
  timingSafeEmailOtpHashEquals,
  type EmailOtpPurpose,
  type StoredEmailOtpChallenge,
} from './emailOtp.ts';
import {
  getEmailOtpChallenge,
  isEmailRecipientSuppressed,
  reserveEmailOtpChallenge,
  updateEmailOtpChallenge,
} from './emailOtpRepo.ts';

interface EmailOtpRouteDependencies {
  isAllowedOrigin: (req: Request) => boolean;
  getClientIp: (req: Request) => string;
}

interface EmailIpRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

const emailOtpIpSendHistory = new Map<string, number[]>();

async function consumeEmailOtpIpRateLimit(
  clientIp: string,
  options: { maxRequests: number; windowMs: number },
  scope: 'send' | 'verify'
): Promise<EmailIpRateLimitResult> {
  if (isPostgresDriverEnabled()) {
    const result = await checkAndConsumePgRateLimit({
      rateKey: `email_otp_${scope}_ip:${crypto.createHash('sha256').update(clientIp).digest('hex')}`,
      maxRequests: options.maxRequests,
      windowMs: options.windowMs,
    });
    return {
      allowed: result.allowed,
      retryAfterSeconds: result.retryAfterSeconds,
    };
  }

  const nowMs = Date.now();
  const memoryKey = `${scope}:${clientIp}`;
  const recent = (emailOtpIpSendHistory.get(memoryKey) || []).filter(
    (timestamp) => nowMs - timestamp <= options.windowMs
  );
  if (recent.length >= options.maxRequests) {
    const oldest = recent[0] || nowMs;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + options.windowMs - nowMs) / 1000)),
    };
  }

  recent.push(nowMs);
  emailOtpIpSendHistory.set(memoryKey, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

function sendInvalidOrigin(res: Response): void {
  res.status(403).json({ error: 'Origin permintaan verifikasi Email tidak diizinkan.' });
}

function sendInvalidChallenge(res: Response): void {
  res.status(400).json({
    verified: false,
    error: 'Kode verifikasi tidak sesuai atau sudah kedaluwarsa.',
  });
}

/**
 * Registers the Email OTP API (the sole OTP verification method in CiGap, powered
 * exclusively by Gmail SMTP via Nodemailer and persisted in PostgreSQL). All
 * simulation endpoints and WhatsApp OTP routes are permanently removed; WhatsApp
 * is used solely for manual client-side report sharing via wa.me.
 * Route registration must happen after express.json() middleware is installed.
 */
export function registerEmailOtpRoutes(
  app: Express,
  dependencies: EmailOtpRouteDependencies
): void {
  app.get('/api/otp/email/status', (_req: Request, res: Response) => {
    const status = getEmailOtpRuntimeStatus();
    res.json({
      mode: status.mode,
      provider: status.provider,
      isProduction: status.isProduction,
      realGmailSmtpReady: status.realGmailSmtpReady,
      persistentDbReady: status.persistentDbReady,
      smtpUserConfigured: status.smtpUserConfigured,
      ttlSeconds: status.ttlSeconds,
      resendCooldownSeconds: status.resendCooldownSeconds,
      maxAttempts: status.maxAttempts,
      maxSendsPerWindow: status.maxSendsPerWindow,
      missingRequirements: status.missingRequirements,
      statusMessage: status.statusMessage,
    });
  });

  app.post('/api/otp/email/send', async (req: Request, res: Response) => {
    if (!dependencies.isAllowedOrigin(req)) {
      sendInvalidOrigin(res);
      return;
    }

    const { status: runtimeStatus, provider } = resolveActiveEmailOtpProvider();
    if (!provider || runtimeStatus.mode !== 'real_gmail_smtp') {
      res.status(503).json({
        error: runtimeStatus.statusMessage,
        mode: 'unconfigured_blocked',
        delivery_status: 'unconfigured_blocked',
        missingRequirements: runtimeStatus.missingRequirements,
      });
      return;
    }

    const body = req.body as {
      email?: unknown;
      purpose?: unknown;
      consent?: unknown;
    };

    if (body?.consent !== true) {
      res.status(400).json({
        error:
          'Mohon setujui penerimaan kode verifikasi melalui Email sebelum meminta OTP.',
      });
      return;
    }

    const normalizedEmail = normalizeEmailAddress(
      typeof body?.email === 'string' ? body.email : undefined
    );
    if (!normalizedEmail) {
      res.status(400).json({ error: 'Format alamat Email tidak valid.' });
      return;
    }

    const purpose: EmailOtpPurpose =
      body?.purpose === 'contact_verification' ? 'contact_verification' : 'report_submission';
    const config = getEmailOtpConfigValues();
    const recipientHash = hashNormalizedEmail(normalizedEmail);
    const recipientMasked = maskEmailAddress(normalizedEmail);

    try {
      if (await isEmailRecipientSuppressed(recipientHash)) {
        res.status(422).json({
          error: 'Alamat Email ini tidak dapat menerima pesan verifikasi. Gunakan alamat Email lain.',
        });
        return;
      }

      const clientIp = dependencies.getClientIp(req);
      const ipLimit = await consumeEmailOtpIpRateLimit(clientIp, {
        maxRequests: config.ipMaxSendsPerWindow,
        windowMs: config.windowMs,
      }, 'send');
      if (!ipLimit.allowed) {
        res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
        res.status(429).json({
          error: 'Terlalu banyak permintaan OTP Email dari jaringan ini. Silakan coba lagi nanti.',
          retryAfterSeconds: ipLimit.retryAfterSeconds,
        });
        return;
      }

      const nowMs = Date.now();
      const challengeId = `eml_${crypto.randomBytes(12).toString('hex')}`;
      const otpCode = generateEmailOtpCode();
      const sentAtMs = nowMs;
      const expiresAtMs = sentAtMs + config.ttlSeconds * 1000;
      const resendAvailableAtMs = sentAtMs + config.resendCooldownSeconds * 1000;
      const sentAt = new Date(sentAtMs).toISOString();
      const expiresAt = new Date(expiresAtMs).toISOString();
      const resendAvailableAt = new Date(resendAvailableAtMs).toISOString();

      const challenge: StoredEmailOtpChallenge = {
        id: `eoch-${sentAtMs}-${crypto.randomUUID().slice(0, 8)}`,
        challengeId,
        recipientHash,
        recipientMasked,
        otpHash: computeEmailOtpHmac({ challengeId, recipientHash, purpose, otpCode }),
        purpose,
        expiresAtMs,
        expiresAt,
        attempts: 0,
        maxAttempts: config.maxAttempts,
        sentAtMs,
        sentAt,
        resendAvailableAtMs,
        resendAvailableAt,
        provider: provider.name,
        deliveryStatus: 'failed',
        createdAt: sentAt,
      };

      const reservation = await reserveEmailOtpChallenge(challenge, {
        windowMs: config.windowMs,
        maxSendsPerWindow: config.maxSendsPerWindow,
        nowMs,
      });
      if (!reservation.reserved) {
        const retryAfterSeconds = reservation.retryAfterSeconds || config.resendCooldownSeconds;
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error:
            reservation.reason === 'cooldown'
              ? `Mohon tunggu ${retryAfterSeconds} detik sebelum meminta kode Email baru.`
              : 'Batas pengiriman OTP Email untuk alamat ini telah tercapai. Silakan coba kembali nanti.',
          retryAfterSeconds,
        });
        return;
      }

      // Always await SMTP sendMail() completion before responding (Vercel serverless safe)
      const providerResult = await provider.sendAuthenticationOtp({
        email: normalizedEmail,
        otpCode,
        challengeId,
        ttlMinutes: Math.max(1, Math.round(config.ttlSeconds / 60)),
      });

      challenge.providerMessageId = providerResult.providerMessageId;
      challenge.deliveryStatus = providerResult.deliveryStatus;
      const persisted = await updateEmailOtpChallenge(challenge, {
        attempts: 0,
        verifiedAt: undefined,
        consumedAt: undefined,
      });

      if (!persisted) {
        res.status(503).json({
          error:
            'Status pengiriman Email belum dapat dipastikan. Silakan minta kode baru beberapa saat lagi.',
        });
        return;
      }

      if (!providerResult.ok) {
        res.status(502).json({
          error:
            providerResult.safeErrorMessage ||
            'Gagal mengirim kode verifikasi Email. Silakan coba beberapa saat lagi.',
          delivery_status: 'failed',
          error_code: providerResult.errorCode || 'SMTP_DELIVERY_FAILED',
        });
        return;
      }

      res.status(200).json({
        challenge_id: challengeId,
        expires_at: expiresAt,
        resend_available_at: resendAvailableAt,
        delivery_status: providerResult.apiDeliveryStatus,
        mode: 'real_gmail_smtp',
        email_masked: recipientMasked,
        max_attempts: config.maxAttempts,
        status_message: `Permintaan pengiriman kode OTP telah diterima server email untuk ${recipientMasked}. Silakan periksa kotak masuk atau folder spam email Anda.`,
      });
    } catch (error) {
      console.error('Email OTP send failed:', error instanceof Error ? error.message : 'unknown error');
      res.status(503).json({
        error: 'Layanan verifikasi Email belum siap. Periksa konfigurasi dan skema database.',
      });
    }
  });

  app.post('/api/otp/email/verify', async (req: Request, res: Response) => {
    if (!dependencies.isAllowedOrigin(req)) {
      sendInvalidOrigin(res);
      return;
    }

    try {
      const config = getEmailOtpConfigValues();
      const ipLimit = await consumeEmailOtpIpRateLimit(
        dependencies.getClientIp(req),
        {
          maxRequests: config.ipMaxVerifyAttemptsPerWindow,
          windowMs: config.windowMs,
        },
        'verify'
      );
      if (!ipLimit.allowed) {
        res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
        res.status(429).json({
          verified: false,
          error: 'Terlalu banyak percobaan verifikasi OTP dari jaringan ini. Silakan coba lagi nanti.',
          retryAfterSeconds: ipLimit.retryAfterSeconds,
        });
        return;
      }
    } catch (error) {
      console.error('Email OTP IP rate limit failed:', error instanceof Error ? error.message : 'unknown error');
      res.status(503).json({
        verified: false,
        error: 'Layanan verifikasi Email belum siap. Silakan coba kembali nanti.',
      });
      return;
    }

    const body = req.body as {
      challenge_id?: unknown;
      email?: unknown;
      otp?: unknown;
    };
    const challengeId = typeof body?.challenge_id === 'string' ? body.challenge_id.trim() : '';
    const normalizedEmail = normalizeEmailAddress(
      typeof body?.email === 'string' ? body.email : undefined
    );
    const otpCode = typeof body?.otp === 'string' ? body.otp.replace(/\s+/g, '').trim() : '';

    if (!challengeId || !normalizedEmail || !/^\d{6}$/.test(otpCode)) {
      sendInvalidChallenge(res);
      return;
    }

    try {
      const recipientHash = hashNormalizedEmail(normalizedEmail);
      const challenge = await getEmailOtpChallenge(challengeId, recipientHash);
      if (!challenge) {
        sendInvalidChallenge(res);
        return;
      }

      const nowMs = Date.now();
      if (
        challenge.deliveryStatus === 'failed' ||
        challenge.deliveryStatus === 'bounced' ||
        challenge.deliveryStatus === 'complained' ||
        challenge.deliveryStatus === 'suppressed' ||
        challenge.verifiedAt ||
        challenge.consumedAt ||
        nowMs > challenge.expiresAtMs
      ) {
        sendInvalidChallenge(res);
        return;
      }

      if (challenge.attempts >= challenge.maxAttempts) {
        res.status(429).json({
          verified: false,
          error: 'Batas maksimal percobaan verifikasi telah tercapai. Silakan minta kode baru.',
          remainingAttempts: 0,
        });
        return;
      }

      const expectedState = {
        attempts: challenge.attempts,
        verifiedAt: challenge.verifiedAt,
        consumedAt: challenge.consumedAt,
      };
      const expectedOtpHash = computeEmailOtpHmac({
        challengeId: challenge.challengeId,
        recipientHash: challenge.recipientHash,
        purpose: challenge.purpose,
        otpCode,
      });

      if (!timingSafeEmailOtpHashEquals(expectedOtpHash, challenge.otpHash)) {
        challenge.attempts += 1;
        const persisted = await updateEmailOtpChallenge(challenge, expectedState);
        if (!persisted) {
          res.status(409).json({
            verified: false,
            error: 'Permintaan verifikasi sedang diproses. Silakan coba kembali.',
          });
          return;
        }
        const remainingAttempts = Math.max(0, challenge.maxAttempts - challenge.attempts);
        res.status(remainingAttempts === 0 ? 429 : 400).json({
          verified: false,
          error:
            remainingAttempts === 0
              ? 'Batas maksimal percobaan verifikasi telah tercapai. Silakan minta kode baru.'
              : 'Kode verifikasi tidak sesuai atau sudah kedaluwarsa.',
          remainingAttempts,
        });
        return;
      }

      const verifiedAt = new Date(nowMs).toISOString();
      const grantExpiresAtMs = nowMs + getEmailOtpConfigValues().grantTtlMs;
      const grant = createSignedEmailVerificationGrant({
        challengeId: challenge.challengeId,
        recipientHash: challenge.recipientHash,
        purpose: challenge.purpose,
        verifiedAt,
        expiresAtMs: grantExpiresAtMs,
      });

      challenge.verifiedAt = verifiedAt;
      challenge.grantTokenHash = grant.grantTokenHash;
      challenge.grantExpiresAtMs = grantExpiresAtMs;
      const persisted = await updateEmailOtpChallenge(challenge, expectedState);
      if (!persisted) {
        sendInvalidChallenge(res);
        return;
      }

      res.status(200).json({
        verified: true,
        verification_grant: grant.grantToken,
        verified_at: verifiedAt,
        grant_expires_at: new Date(grantExpiresAtMs).toISOString(),
        email_masked: maskEmailAddress(normalizedEmail),
      });
    } catch (error) {
      console.error('Email OTP verification failed:', error instanceof Error ? error.message : 'unknown error');
      res.status(503).json({
        verified: false,
        error: 'Layanan verifikasi Email belum siap. Silakan coba kembali nanti.',
      });
    }
  });
}
