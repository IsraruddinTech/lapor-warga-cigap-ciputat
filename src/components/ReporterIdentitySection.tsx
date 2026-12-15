import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User,
  UserCheck,
  UserX,
} from 'lucide-react';
import { EmailOtpClientStatus, IdentityMode } from '../types';
import {
  fetchEmailOtpStatus,
  sendEmailOtpOnServer,
  verifyEmailOtpOnServer,
} from '../utils/cigapApi';

export interface VerifiedEmailState {
  emailInput: string;
  emailMasked: string;
  grant: string;
  verifiedAt: string;
}

interface ReporterIdentitySectionProps {
  identityMode: IdentityMode;
  onIdentityModeChange: (mode: IdentityMode) => void;
  reporterName: string;
  onReporterNameChange: (val: string) => void;
  reporterPhone: string;
  onReporterPhoneChange: (val: string) => void;
  reporterEmail?: string;
  onReporterEmailChange?: (val: string) => void;
  verifiedEmail?: VerifiedEmailState | null;
  onVerifiedEmailChange?: (val: VerifiedEmailState | null) => void;
  elderlyMode?: boolean;
}

function formatSecondsMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ReporterIdentitySection: React.FC<ReporterIdentitySectionProps> = ({
  identityMode,
  onIdentityModeChange,
  reporterName,
  onReporterNameChange,
  reporterPhone,
  onReporterPhoneChange,
  reporterEmail = '',
  onReporterEmailChange = () => undefined,
  verifiedEmail = null,
  onVerifiedEmailChange = () => undefined,
  elderlyMode,
}) => {
  const [emailOtpStatus, setEmailOtpStatus] = useState<EmailOtpClientStatus | null>(null);
  const [emailOtpConsent, setEmailOtpConsent] = useState(false);

  // Email OTP challenge state (sole OTP verification method)
  const [emailChallengeId, setEmailChallengeId] = useState<string | null>(null);
  const [challengeEmailMasked, setChallengeEmailMasked] = useState('');
  const [emailExpiresAtMs, setEmailExpiresAtMs] = useState(0);
  const [emailResendAvailableAtMs, setEmailResendAvailableAtMs] = useState(0);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [emailOtpInput, setEmailOtpInput] = useState('');
  const [isSendingEmailOtp, setIsSendingEmailOtp] = useState(false);
  const [isVerifyingEmailOtp, setIsVerifyingEmailOtp] = useState(false);
  const [emailOtpError, setEmailOtpError] = useState<string | null>(null);
  const [emailOtpInfo, setEmailOtpInfo] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchEmailOtpStatus()
      .then((res) => {
        if (active) setEmailOtpStatus(res);
      })
      .catch(() => {
        // Non-blocking: email is optional and the send endpoint remains authoritative.
      });
    return () => {
      active = false;
    };
  }, []);

  // One-second tick for Email OTP expiry and resend cooldown countdowns.
  useEffect(() => {
    const hasActiveEmailTimer =
      Boolean(emailChallengeId) || emailResendAvailableAtMs > Date.now();
    if (!hasActiveEmailTimer) return;
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [emailChallengeId, emailResendAvailableAtMs]);

  const resetEmailOtpFlow = () => {
    setEmailChallengeId(null);
    setChallengeEmailMasked('');
    setEmailExpiresAtMs(0);
    setEmailResendAvailableAtMs(0);
    setEmailOtpInput('');
    setEmailOtpError(null);
    setEmailOtpInfo(null);
  };

  const handleModeSelect = (nextMode: IdentityMode) => {
    onIdentityModeChange(nextMode);
    if (nextMode === 'fully_anonymous') {
      onReporterNameChange('');
      onReporterPhoneChange('');
      onReporterEmailChange('');
      onVerifiedEmailChange(null);
      setEmailOtpConsent(false);
      resetEmailOtpFlow();
    }
  };

  const handleEmailChange = (nextVal: string) => {
    onReporterEmailChange(nextVal);
    const normalizedNext = nextVal.trim().toLowerCase();
    if (verifiedEmail && verifiedEmail.emailInput.toLowerCase() !== normalizedNext) {
      onVerifiedEmailChange(null);
    }
    if (emailChallengeId) {
      resetEmailOtpFlow();
    }
    if (!normalizedNext) {
      setEmailOtpConsent(false);
    }
  };

  const handleSendEmailOtp = async () => {
    const cleanEmail = reporterEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setEmailOtpError('Masukkan alamat Email terlebih dahulu.');
      return;
    }
    if (!emailOtpConsent) {
      setEmailOtpError('Centang persetujuan penerimaan kode verifikasi melalui Email terlebih dahulu.');
      return;
    }

    setIsSendingEmailOtp(true);
    setEmailOtpError(null);
    setEmailOtpInfo(null);

    try {
      const res = await sendEmailOtpOnServer({
        email: cleanEmail,
        purpose: 'report_submission',
        consent: true,
      });
      setEmailChallengeId(res.challenge_id);
      setChallengeEmailMasked(res.email_masked);
      setEmailExpiresAtMs(new Date(res.expires_at).getTime());
      setEmailResendAvailableAtMs(new Date(res.resend_available_at).getTime());
      setNowTickMs(Date.now());
      setEmailOtpInput('');
      setEmailOtpInfo(
        res.status_message ||
          `Permintaan pengiriman kode OTP telah diterima server email untuk ${res.email_masked}. Silakan periksa kotak masuk atau folder spam email Anda.`
      );
    } catch (err) {
      setEmailOtpError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal mengirim kode verifikasi Email.'
      );
    } finally {
      setIsSendingEmailOtp(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    if (!emailChallengeId) return;
    const cleanOtp = emailOtpInput.replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length !== 6) {
      setEmailOtpError('Masukkan tepat 6 digit kode verifikasi Email.');
      return;
    }

    setIsVerifyingEmailOtp(true);
    setEmailOtpError(null);
    try {
      const cleanEmail = reporterEmail.trim().toLowerCase();
      const res = await verifyEmailOtpOnServer({
        challenge_id: emailChallengeId,
        email: cleanEmail,
        otp: cleanOtp,
      });
      if (res.verified && res.verification_grant) {
        onVerifiedEmailChange({
          emailInput: cleanEmail,
          emailMasked: res.email_masked,
          grant: res.verification_grant,
          verifiedAt: res.verified_at,
        });
        resetEmailOtpFlow();
      } else {
        setEmailOtpError('Kode verifikasi Email tidak sesuai atau sudah kedaluwarsa.');
      }
    } catch (err) {
      setEmailOtpError(
        err instanceof Error && err.message
          ? err.message
          : 'Kode verifikasi Email tidak sesuai atau sudah kedaluwarsa.'
      );
    } finally {
      setIsVerifyingEmailOtp(false);
    }
  };

  const isEmailVerified = Boolean(
    verifiedEmail &&
      verifiedEmail.emailInput.toLowerCase() === reporterEmail.trim().toLowerCase() &&
      reporterEmail.trim()
  );
  const remainingEmailExpirySec = Math.max(
    0,
    Math.ceil((emailExpiresAtMs - nowTickMs) / 1000)
  );
  const remainingEmailCooldownSec = Math.max(
    0,
    Math.ceil((emailResendAvailableAtMs - nowTickMs) / 1000)
  );
  const isEmailOtpBlocked = emailOtpStatus?.mode === 'unconfigured_blocked';

  return (
    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <div className="flex items-center gap-2">
          <User size={16} className="text-sky-600 shrink-0" />
          <span
            className={`${
              elderlyMode ? 'text-base' : 'text-xs'
            } font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200`}
          >
            5. Identitas Pelapor (Tanpa Akun / Guest Reporting)
          </span>
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Pilih tingkat keterbukaan identitas Anda
        </span>
      </div>

      {/* 3 Transparent Identity Mode Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => handleModeSelect('identified')}
          className={`h-full p-3.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-start space-y-1.5 ${
            identityMode === 'identified'
              ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 ring-2 ring-sky-500/20'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
            <UserCheck size={14} className="text-sky-600 shrink-0" />
            <span>Sertakan Identitas Pelapor</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Isi nama atau kontak agar petugas mudah menghubungi Anda. Data pribadi tidak ditampilkan ke publik.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleModeSelect('anonymous_public')}
          className={`h-full p-3.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-start space-y-1.5 ${
            identityMode === 'anonymous_public'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 ring-2 ring-amber-500/20'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
            <EyeOff size={14} className="text-amber-600 shrink-0" />
            <span>Rahasiakan Identitas dari Publik</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Identitas Anda tidak terlihat oleh publik. Petugas berwenang tetap dapat mengaksesnya untuk menindaklanjuti laporan.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleModeSelect('fully_anonymous')}
          className={`h-full sm:col-span-2 lg:col-span-1 p-3.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-start space-y-1.5 ${
            identityMode === 'fully_anonymous'
              ? 'bg-slate-900 dark:bg-slate-700 border-slate-900 dark:border-slate-500 text-white ring-2 ring-slate-500/25'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300'
          }`}
        >
          <div
            className={`flex items-center gap-1.5 text-xs font-extrabold leading-snug ${
              identityMode === 'fully_anonymous'
                ? 'text-white'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            <UserX
              size={14}
              className={identityMode === 'fully_anonymous' ? 'text-sky-300 shrink-0' : 'text-slate-500 shrink-0'}
            />
            <span>Lapor Tanpa Identitas</span>
          </div>
          <p
            className={`text-xs leading-relaxed ${
              identityMode === 'fully_anonymous'
                ? 'text-slate-200'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Kirim laporan tanpa mengisi identitas. Anda tetap mendapat nomor tiket dan token untuk melacak laporan.
          </p>
        </button>
      </div>

      {/* Mode C: Fully Anonymous Info Notice */}
      {identityMode === 'fully_anonymous' ? (
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Lock size={14} className="text-sky-600" />
            <span>Mode Lapor Tanpa Identitas Aktif</span>
          </div>
          <p className="leading-relaxed text-[11px] text-slate-600 dark:text-slate-400">
            Sistem tidak mengumpulkan nama, Email, maupun nomor telepon Anda, tidak memerlukan OTP, dan tidak membuat profil pelapor. Anda tetap menerima <strong>Nomor Tiket</strong> dan <strong>Token Pelacakan Rahasia</strong> untuk memantau progres.
          </p>
          <p className="leading-relaxed text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
            Catatan: Karena tidak ada kontak yang dicantumkan, petugas posko tidak dapat menghubungi Anda jika dibutuhkan klarifikasi lapangan.
          </p>
        </div>
      ) : (
        <div className="space-y-3 pt-1">
          {identityMode === 'anonymous_public' && (
            <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
              <strong>Privasi Publik Aktif:</strong> Di halaman publik & pelacakan, nama Anda selalu ditampilkan sebagai <strong>Warga Anonim</strong>. Jika Anda mencantumkan nama, Email, atau nomor kontak di bawah ini, data disimpan privat untuk petugas berwenang dan setiap pembukaan kontak dicatat pada log audit.
            </div>
          )}

          {/* Name, Email (with Email OTP), and Optional Private Contact Phone */}
          <div className="space-y-2.5">
            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Nama Lengkap (Opsional)
                {identityMode === 'anonymous_public' && (
                  <span className="font-normal text-amber-700 dark:text-amber-400">
                    {' '}
                    — disembunyikan dari publik
                  </span>
                )}
              </label>
              <input
                type="text"
                value={reporterName}
                onChange={(e) => onReporterNameChange(e.target.value)}
                placeholder="Contoh: Rahmat Hidayat (boleh dikosongkan)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Alamat Email (Opsional, pribadi dan digunakan untuk verifikasi)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  autoComplete="email"
                  value={reporterEmail}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  placeholder="contoh@email.com"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none"
                />
                {!isEmailVerified && (
                  <button
                    type="button"
                    disabled={
                      !reporterEmail.trim() ||
                      !emailOtpConsent ||
                      isSendingEmailOtp ||
                      isEmailOtpBlocked ||
                      remainingEmailCooldownSec > 0
                    }
                    onClick={() => void handleSendEmailOtp()}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white shadow-xs inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isSendingEmailOtp ? (
                      <>
                        <RefreshCw size={13} className="animate-spin" />
                        <span>Mengirim Kode...</span>
                      </>
                    ) : remainingEmailCooldownSec > 0 ? (
                      <>
                        <Clock size={13} />
                        <span>Kirim Ulang ({remainingEmailCooldownSec}d)</span>
                      </>
                    ) : (
                      <>
                        <Mail size={13} />
                        <span>{emailChallengeId ? 'Kirim Ulang OTP' : 'Verifikasi Email'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Gunakan email aktif untuk menerima kode verifikasi.
              </p>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Nomor Telepon (Opsional, hanya untuk koordinasi dan tidak ditampilkan ke publik)
              </label>
              <input
                type="tel"
                value={reporterPhone}
                onChange={(e) => onReporterPhoneChange(e.target.value)}
                placeholder="Contoh: 0812-3456-7890 atau +6281234567890"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Nomor ini hanya digunakan jika petugas perlu menghubungi Anda terkait laporan.
              </p>
            </div>
          </div>

          {/* Email OTP Status / Consent / Verification Area */}
          {reporterEmail.trim().length > 0 && (
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
              {emailOtpStatus && (
                <div
                  className={`p-2.5 rounded-lg text-[11px] leading-snug flex items-start gap-2 ${
                    emailOtpStatus.mode === 'real_gmail_smtp'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <ShieldCheck size={14} className="shrink-0 mt-0.5" />
                  <div>
                    <span className="font-extrabold block">
                      {emailOtpStatus.mode === 'real_gmail_smtp'
                        ? 'Email OTP melalui Gmail SMTP Aktif'
                        : 'Verifikasi Email OTP Belum Aktif di Server'}
                    </span>
                    <span>{emailOtpStatus.statusMessage}</span>
                  </div>
                </div>
              )}

              {isEmailVerified && verifiedEmail ? (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                    <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-extrabold">Alamat Email berhasil diverifikasi.</div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                        Email terverifikasi ({verifiedEmail.emailMasked}). Verifikasi ini membuktikan akses ke alamat Email tersebut.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onVerifiedEmailChange(null);
                      resetEmailOtpFlow();
                    }}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline shrink-0 cursor-pointer"
                  >
                    Ubah
                  </button>
                </div>
              ) : (
                <>
                  {!isEmailOtpBlocked && (
                    <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={emailOtpConsent}
                        onChange={(e) => {
                          setEmailOtpConsent(e.target.checked);
                          if (e.target.checked && emailOtpError?.includes('persetujuan')) {
                            setEmailOtpError(null);
                          }
                        }}
                        className="mt-0.5 rounded w-3.5 h-3.5 text-indigo-600 focus:ring-indigo-500 shrink-0"
                      />
                      <span className="leading-relaxed">
                        Saya menyetujui pengiriman <strong>kode OTP 6 digit</strong> ke alamat Email di atas untuk memverifikasi akses ke Email tersebut.
                      </span>
                    </label>
                  )}

                  {emailChallengeId && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          Masukkan Kode OTP 6 Digit ({challengeEmailMasked})
                        </span>
                        <span
                          className={`font-mono font-bold inline-flex items-center gap-1 ${
                            remainingEmailExpirySec <= 30
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-sky-700 dark:text-sky-400'
                          }`}
                        >
                          <Clock size={12} />
                          {remainingEmailExpirySec > 0
                            ? `Berlaku ${formatSecondsMmSs(remainingEmailExpirySec)}`
                            : 'Kode kedaluwarsa'}
                        </span>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          value={emailOtpInput}
                          onChange={(e) =>
                            setEmailOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder="Masukkan 6 digit kode"
                          className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-sm tracking-[0.25em] text-center focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={
                            isVerifyingEmailOtp ||
                            emailOtpInput.length !== 6 ||
                            remainingEmailExpirySec <= 0
                          }
                          onClick={() => void handleVerifyEmailOtp()}
                          className="px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                        >
                          {isVerifyingEmailOtp ? (
                            <>
                              <RefreshCw size={13} className="animate-spin" />
                              <span>Memeriksa...</span>
                            </>
                          ) : (
                            <>
                              <ShieldCheck size={13} />
                              <span>Verifikasi Kode</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {emailOtpInfo && !emailOtpError && (
                    <p className="text-[11px] text-sky-700 dark:text-sky-300 font-medium">
                      {emailOtpInfo}
                    </p>
                  )}

                  {emailOtpError && (
                    <div
                      role="alert"
                      className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-1.5"
                    >
                      <AlertCircle size={14} className="shrink-0 mt-0.5" />
                      <span>{emailOtpError}</span>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Email belum diverifikasi OTP. Anda tetap dapat mengirim laporan dengan Email opsional ini, tetapi alamatnya tidak ditandai terverifikasi.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
