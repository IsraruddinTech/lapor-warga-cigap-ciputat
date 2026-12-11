import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  EyeOff,
  Lock,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  User,
  UserCheck,
  UserX,
} from 'lucide-react';
import { IdentityMode, WhatsAppOtpClientStatus } from '../types';
import {
  DevOtpSimulationPreviewResponse,
  fetchDevOtpSimulationPreview,
  fetchWhatsAppOtpStatus,
  sendWhatsAppOtpOnServer,
  verifyWhatsAppOtpOnServer,
} from '../utils/cigapApi';

export interface VerifiedPhoneState {
  phoneInput: string;
  phoneMasked: string;
  grant: string;
  verifiedAt: string;
  isSimulation: boolean;
}

interface ReporterIdentitySectionProps {
  identityMode: IdentityMode;
  onIdentityModeChange: (mode: IdentityMode) => void;
  reporterName: string;
  onReporterNameChange: (val: string) => void;
  reporterPhone: string;
  onReporterPhoneChange: (val: string) => void;
  verifiedPhone: VerifiedPhoneState | null;
  onVerifiedPhoneChange: (val: VerifiedPhoneState | null) => void;
  whatsappUpdatesConsent: boolean;
  onWhatsappUpdatesConsentChange: (val: boolean) => void;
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
  verifiedPhone,
  onVerifiedPhoneChange,
  whatsappUpdatesConsent,
  onWhatsappUpdatesConsentChange,
  elderlyMode,
}) => {
  const [otpStatus, setOtpStatus] = useState<WhatsAppOtpClientStatus | null>(null);
  const [otpConsent, setOtpConsent] = useState(false);

  // Active challenge state
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [challengePhoneMasked, setChallengePhoneMasked] = useState<string>('');
  const [expiresAtMs, setExpiresAtMs] = useState<number>(0);
  const [resendAvailableAtMs, setResendAvailableAtMs] = useState<number>(0);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [otpInput, setOtpInput] = useState('');

  // Loading / feedback states
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpInfo, setOtpInfo] = useState<string | null>(null);
  const [devPreview, setDevPreview] = useState<DevOtpSimulationPreviewResponse | null>(null);

  useEffect(() => {
    let active = true;
    fetchWhatsAppOtpStatus()
      .then((res) => {
        if (active) setOtpStatus(res);
      })
      .catch(() => {
        // Non-blocking: citizen can still submit report without OTP
      });
    return () => {
      active = false;
    };
  }, []);

  // Countdown timer tick while an OTP challenge or cooldown is active
  useEffect(() => {
    if (!challengeId && resendAvailableAtMs <= Date.now()) return;
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [challengeId, resendAvailableAtMs]);

  const resetOtpFlow = () => {
    setChallengeId(null);
    setChallengePhoneMasked('');
    setExpiresAtMs(0);
    setResendAvailableAtMs(0);
    setOtpInput('');
    setOtpError(null);
    setOtpInfo(null);
    setDevPreview(null);
  };

  const handleModeSelect = (nextMode: IdentityMode) => {
    onIdentityModeChange(nextMode);
    if (nextMode === 'fully_anonymous') {
      onReporterNameChange('');
      onReporterPhoneChange('');
      onVerifiedPhoneChange(null);
      onWhatsappUpdatesConsentChange(false);
      setOtpConsent(false);
      resetOtpFlow();
    }
  };

  const handlePhoneChange = (nextVal: string) => {
    onReporterPhoneChange(nextVal);
    if (verifiedPhone && verifiedPhone.phoneInput !== nextVal.trim()) {
      onVerifiedPhoneChange(null);
    }
    if (challengeId) {
      resetOtpFlow();
    }
    if (!nextVal.trim()) {
      onWhatsappUpdatesConsentChange(false);
    }
  };

  const handleSendOtp = async () => {
    const cleanPhone = reporterPhone.trim();
    if (!cleanPhone) {
      setOtpError('Masukkan nomor WhatsApp terlebih dahulu.');
      return;
    }
    if (!otpConsent) {
      setOtpError(
        'Centang persetujuan penerimaan kode verifikasi melalui WhatsApp terlebih dahulu.'
      );
      return;
    }

    setIsSendingOtp(true);
    setOtpError(null);
    setOtpInfo(null);
    setDevPreview(null);

    try {
      const res = await sendWhatsAppOtpOnServer({
        phone: cleanPhone,
        purpose: 'report_submission',
        consent: true,
      });
      setChallengeId(res.challenge_id);
      setChallengePhoneMasked(res.phone_masked);
      setExpiresAtMs(new Date(res.expires_at).getTime());
      setResendAvailableAtMs(new Date(res.resend_available_at).getTime());
      setNowTickMs(Date.now());
      setOtpInput('');
      setOtpInfo(
        res.is_simulation
          ? `Mode Simulasi OTP aktif untuk ${res.phone_masked}. Tidak ada pesan WhatsApp sungguhan yang dikirim.`
          : `Kode verifikasi 6 digit telah dikirim melalui WhatsApp ke ${res.phone_masked}.`
      );

      // Strictly in non-production development simulation mode, load preview inbox card
      if (res.is_simulation) {
        const preview = await fetchDevOtpSimulationPreview(res.challenge_id);
        if (preview) {
          setDevPreview(preview);
        }
      }
    } catch (err) {
      setOtpError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal mengirim kode verifikasi WhatsApp.'
      );
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!challengeId) return;
    const cleanOtp = otpInput.replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length !== 6) {
      setOtpError('Masukkan tepat 6 digit kode verifikasi.');
      return;
    }

    setIsVerifyingOtp(true);
    setOtpError(null);

    try {
      const res = await verifyWhatsAppOtpOnServer({
        challenge_id: challengeId,
        phone: reporterPhone.trim(),
        otp: cleanOtp,
      });
      if (res.verified && res.verification_grant) {
        onVerifiedPhoneChange({
          phoneInput: reporterPhone.trim(),
          phoneMasked: res.phone_masked,
          grant: res.verification_grant,
          verifiedAt: res.verified_at,
          isSimulation: res.is_simulation,
        });
        resetOtpFlow();
      } else {
        setOtpError('Kode verifikasi tidak sesuai atau sudah kedaluwarsa.');
      }
    } catch (err) {
      setOtpError(
        err instanceof Error && err.message
          ? err.message
          : 'Kode verifikasi tidak sesuai atau sudah kedaluwarsa.'
      );
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const isPhoneVerified = Boolean(
    verifiedPhone && verifiedPhone.phoneInput === reporterPhone.trim() && reporterPhone.trim()
  );
  const remainingExpirySec = Math.max(0, Math.ceil((expiresAtMs - nowTickMs) / 1000));
  const remainingCooldownSec = Math.max(0, Math.ceil((resendAvailableAtMs - nowTickMs) / 1000));
  const isOtpBlocked = otpStatus?.mode === 'unconfigured_blocked';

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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => handleModeSelect('identified')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
            identityMode === 'identified'
              ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 ring-2 ring-sky-500/20'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
            <UserCheck size={14} className="text-sky-600 shrink-0" />
            <span>Lapor dengan Identitas</span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
            Nama & WhatsApp opsional. Kontak dapat diverifikasi OTP; nomor tetap privat dari publik.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleModeSelect('anonymous_public')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
            identityMode === 'anonymous_public'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 ring-2 ring-amber-500/20'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
            <EyeOff size={14} className="text-amber-600 shrink-0" />
            <span>Rahasiakan dari Publik</span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
            Publik hanya melihat <strong>Warga Anonim</strong>. Kontak privat hanya untuk petugas berwenang (tercatat audit).
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleModeSelect('fully_anonymous')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
            identityMode === 'fully_anonymous'
              ? 'bg-slate-900 dark:bg-slate-700 border-slate-900 dark:border-slate-500 text-white ring-2 ring-slate-500/25'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300'
          }`}
        >
          <div
            className={`flex items-center gap-1.5 text-xs font-extrabold ${
              identityMode === 'fully_anonymous'
                ? 'text-white'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            <UserX
              size={14}
              className={identityMode === 'fully_anonymous' ? 'text-sky-300' : 'text-slate-500'}
            />
            <span>Lapor Tanpa Identitas</span>
          </div>
          <p
            className={`text-[11px] leading-snug ${
              identityMode === 'fully_anonymous'
                ? 'text-slate-200'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Tanpa nama, tanpa WhatsApp, tanpa OTP. Tetap dapat nomor tiket & token pelacakan rahasia.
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
            Sistem tidak mengumpulkan nama maupun nomor WhatsApp Anda, tidak memerlukan OTP, dan tidak membuat profil pelapor. Anda tetap menerima <strong>Nomor Tiket</strong> dan <strong>Token Pelacakan Rahasia</strong> untuk memantau progres.
          </p>
          <p className="leading-relaxed text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
            Catatan: Karena tidak ada kontak yang dicantumkan, petugas posko tidak dapat menghubungi Anda jika dibutuhkan klarifikasi lapangan.
          </p>
        </div>
      ) : (
        <div className="space-y-3 pt-1">
          {identityMode === 'anonymous_public' && (
            <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
              <strong>Privasi Publik Aktif:</strong> Di halaman publik & pelacakan, nama Anda selalu ditampilkan sebagai <strong>Warga Anonim</strong>. Jika Anda mencantumkan nama atau nomor WhatsApp di bawah ini, data disimpan privat untuk petugas berwenang dan setiap pembukaan kontak dicatat pada log audit.
            </div>
          )}

          {/* Name & WhatsApp Fields */}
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
                Nomor WhatsApp (Opsional, Privat — tidak pernah ditampilkan ke publik)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="tel"
                  value={reporterPhone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  placeholder="Contoh: 0812-3456-7890 atau +6281234567890"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none"
                />
                {!isPhoneVerified && (
                  <button
                    type="button"
                    disabled={
                      !reporterPhone.trim() ||
                      !otpConsent ||
                      isSendingOtp ||
                      isOtpBlocked ||
                      remainingCooldownSec > 0
                    }
                    onClick={() => void handleSendOtp()}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white shadow-xs inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isSendingOtp ? (
                      <>
                        <RefreshCw size={13} className="animate-spin" />
                        <span>Mengirim Kode...</span>
                      </>
                    ) : remainingCooldownSec > 0 ? (
                      <>
                        <Clock size={13} />
                        <span>Kirim Ulang ({remainingCooldownSec}d)</span>
                      </>
                    ) : (
                      <>
                        <MessageSquare size={13} />
                        <span>{challengeId ? 'Kirim Ulang OTP' : 'Verifikasi WhatsApp'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* OTP Status / Consent / Verification Area (shown when phone is typed) */}
          {reporterPhone.trim().length > 0 && (
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
              {/* Runtime Mode Banner */}
              {otpStatus && (
                <div
                  className={`p-2.5 rounded-lg text-[11px] leading-snug flex items-start gap-2 ${
                    otpStatus.mode === 'real_whatsapp'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : otpStatus.mode === 'dev_mock'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                      : 'bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <ShieldCheck size={14} className="shrink-0 mt-0.5" />
                  <div>
                    <span className="font-extrabold block">
                      {otpStatus.mode === 'real_whatsapp'
                        ? 'WhatsApp Business Cloud API Aktif'
                        : otpStatus.mode === 'dev_mock'
                        ? 'Mode Simulasi OTP (Development / Live Preview)'
                        : 'Verifikasi WhatsApp OTP Belum Aktif di Server'}
                    </span>
                    <span>{otpStatus.statusMessage}</span>
                  </div>
                </div>
              )}

              {/* Verified Success Banner */}
              {isPhoneVerified && verifiedPhone ? (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                    <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-extrabold">Nomor WhatsApp berhasil diverifikasi.</div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                        Nomor terverifikasi ({verifiedPhone.phoneMasked})
                        {verifiedPhone.isSimulation ? ' — melalui Mode Simulasi OTP Development' : ''}.
                        Verifikasi ini membuktikan kepemilikan nomor WhatsApp (bukan verifikasi KTP).
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onVerifiedPhoneChange(null);
                      resetOtpFlow();
                    }}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline shrink-0 cursor-pointer"
                  >
                    Ubah
                  </button>
                </div>
              ) : (
                <>
                  {/* Explicit OTP Consent before sending */}
                  {!isOtpBlocked && (
                    <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={otpConsent}
                        onChange={(e) => {
                          setOtpConsent(e.target.checked);
                          if (e.target.checked && otpError?.includes('persetujuan')) {
                            setOtpError(null);
                          }
                        }}
                        className="mt-0.5 rounded w-3.5 h-3.5 text-emerald-600 focus:ring-emerald-500 shrink-0"
                      />
                      <span className="leading-relaxed">
                        Saya menyetujui pengiriman <strong>kode OTP 6 digit</strong> ke nomor WhatsApp di atas khusus untuk memverifikasi kepemilikan nomor (bukan pendaftaran akun).
                      </span>
                    </label>
                  )}

                  {/* Active OTP Input Box */}
                  {challengeId && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          Masukkan Kode OTP 6 Digit ({challengePhoneMasked})
                        </span>
                        <span
                          className={`font-mono font-bold inline-flex items-center gap-1 ${
                            remainingExpirySec <= 30
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-sky-700 dark:text-sky-400'
                          }`}
                        >
                          <Clock size={12} />
                          {remainingExpirySec > 0
                            ? `Berlaku ${formatSecondsMmSs(remainingExpirySec)}`
                            : 'Kode kedaluwarsa'}
                        </span>
                      </div>

                      {/* Dev-Only Simulation Preview Card (NEVER rendered in Production/Real WhatsApp) */}
                      {devPreview && devPreview.simulation && (
                        <div className="p-2.5 rounded-lg bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-[11px] text-amber-950 dark:text-amber-100 space-y-1">
                          <div className="font-extrabold uppercase tracking-wider text-[10px]">
                            Simulasi Kotak Masuk WhatsApp (Development Only)
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              Template <code className="font-mono">{devPreview.template_name}</code> — Kode OTP simulasi:
                            </span>
                            <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 font-mono font-black text-sm tracking-widest border border-amber-300 dark:border-amber-700">
                              {devPreview.otp_code}
                            </span>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="Masukkan 6 digit kode"
                          className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-sm tracking-[0.25em] text-center focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isVerifyingOtp || otpInput.length !== 6 || remainingExpirySec <= 0}
                          onClick={() => void handleVerifyOtp()}
                          className="px-4 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                        >
                          {isVerifyingOtp ? (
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

                  {otpInfo && !otpError && (
                    <p className="text-[11px] text-sky-700 dark:text-sky-300 font-medium">
                      {otpInfo}
                    </p>
                  )}

                  {otpError && (
                    <div
                      role="alert"
                      className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-1.5"
                    >
                      <AlertCircle size={14} className="shrink-0 mt-0.5" />
                      <span>{otpError}</span>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Nomor belum diverifikasi OTP. Anda tetap dapat mengirim laporan tanpa OTP, namun kontak tidak ditandai terverifikasi dan tidak digunakan untuk pencocokan profil pelapor.
                  </p>
                </>
              )}

              {/* Separate Opt-in Consent for Utility Status Notifications (Section 11) */}
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700">
                <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={whatsappUpdatesConsent}
                    onChange={(e) => onWhatsappUpdatesConsentChange(e.target.checked)}
                    className="mt-0.5 rounded w-3.5 h-3.5 text-sky-600 focus:ring-sky-500 shrink-0"
                  />
                  <span className="leading-relaxed">
                    <strong>Saya bersedia menerima pembaruan status laporan melalui WhatsApp.</strong>{' '}
                    <span className="text-slate-500 dark:text-slate-400">
                      (Opsional & terpisah dari OTP. Jika tidak dicentang, Anda tetap dapat melacak status laporan melalui website CiGap.)
                    </span>
                  </span>
                </label>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
