import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldCheck,
  Lock,
  X,
  AlertTriangle,
  Eye,
  EyeOff,
  CheckCircle2,
  Loader2,
  UserPlus,
} from 'lucide-react';
import { StaffUser, ThemeAccent } from '../types';
import {
  ApiHttpError,
  bootstrapSuperAdminOnServer,
  fetchAdminSetupStatus,
  loginStaffAccountOnServer,
} from '../utils/cigapApi';

interface AdminPasscodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user?: StaffUser) => void;
  accent?: ThemeAccent;
  elderlyMode?: boolean;
}

type AuthMode = 'account' | 'bootstrap';

export const AdminPasscodeModal: React.FC<AdminPasscodeModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  elderlyMode = false,
}) => {
  const [authMode, setAuthMode] = useState<AuthMode>('account');
  const [isCheckingSetup, setIsCheckingSetup] = useState(false);

  // Account login state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Bootstrap first Super Admin state
  const [bootFullName, setBootFullName] = useState('');
  const [bootUsername, setBootUsername] = useState('superadmin');
  const [bootDepartment, setBootDepartment] = useState('Posko Kecamatan Ciputat');
  const [bootPassword, setBootPassword] = useState('');

  // Shared status state
  const [errorMessage, setErrorMessage] = useState('');
  const [isShaking, setIsShaking] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [successText, setSuccessText] = useState('Berhasil masuk! Membuka Panel CiGap Posko...');
  const [isVerifying, setIsVerifying] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setUsername('');
    setPassword('');
    setBootFullName('');
    setBootUsername('superadmin');
    setBootDepartment('Posko Kecamatan Ciputat');
    setBootPassword('');
    setErrorMessage('');
    setIsSuccess(false);
    setIsVerifying(false);
    setIsCheckingSetup(true);

    let mounted = true;
    fetchAdminSetupStatus()
      .then((status) => {
        if (!mounted) return;
        setAuthMode(status.needsBootstrap ? 'bootstrap' : 'account');
      })
      .catch(() => {
        if (!mounted) return;
        setAuthMode('account');
      })
      .finally(() => {
        if (mounted) {
          setIsCheckingSetup(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (cooldownSeconds > 0) {
      const timer = setTimeout(() => {
        setCooldownSeconds((prev) => prev - 1);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [cooldownSeconds]);

  if (!isOpen) return null;

  const handleAuthError = (err: unknown, fallback: string) => {
    setIsShaking(true);
    if (err instanceof ApiHttpError && err.status === 429) {
      const waitSeconds =
        err.retryAfterSeconds && err.retryAfterSeconds > 0 ? err.retryAfterSeconds : 300;
      setCooldownSeconds(waitSeconds);
      setErrorMessage(
        err.message || `Terlalu banyak percobaan gagal. Tunggu ${waitSeconds} detik demi keamanan.`
      );
    } else if (err instanceof ApiHttpError) {
      setErrorMessage(err.message || fallback);
    } else {
      setErrorMessage('Gagal terhubung ke server autentikasi. Coba beberapa saat lagi.');
    }

    setTimeout(() => {
      setIsShaking(false);
    }, 550);
  };

  const completeLogin = (user?: StaffUser) => {
    setIsSuccess(true);
    setSuccessText(
      user
        ? `Selamat datang, ${user.fullName}. Membuka Panel CiGap Posko...`
        : 'Autentikasi berhasil! Membuka Panel CiGap Posko...'
    );
    setErrorMessage('');
    setTimeout(() => {
      onSuccess(user);
      onClose();
    }, 550);
  };

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownSeconds > 0 || isVerifying || isSuccess) return;
    if (!username.trim() || !password) {
      setErrorMessage('Masukkan username dan kata sandi petugas.');
      return;
    }

    setIsVerifying(true);
    setErrorMessage('');
    try {
      const data = await loginStaffAccountOnServer(username.trim(), password);
      completeLogin(data.user);
    } catch (err) {
      handleAuthError(err, 'Username atau kata sandi petugas tidak valid.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifying || isSuccess) return;
    if (!bootFullName.trim() || !bootUsername.trim() || bootPassword.length < 8) {
      setErrorMessage('Lengkapi nama lengkap, username, dan kata sandi (minimal 8 karakter).');
      return;
    }

    setIsVerifying(true);
    setErrorMessage('');
    try {
      const data = await bootstrapSuperAdminOnServer({
        fullName: bootFullName.trim(),
        username: bootUsername.trim(),
        department: bootDepartment.trim(),
        password: bootPassword,
      });
      completeLogin(data.user);
    } catch (err) {
      if (err instanceof ApiHttpError && err.status === 409) {
        setAuthMode('account');
      }
      handleAuthError(err, 'Gagal menginisialisasi akun Super Admin.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-md overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-auth-modal-title"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
            x: isShaking ? [-10, 10, -8, 8, -4, 4, 0] : 0,
          }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ duration: 0.25 }}
          className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto"
        >
          {/* Header Banner Petugas */}
          <div className="bg-gradient-to-r from-[#0F2A4A] via-[#0F4C81] to-slate-900 p-5 sm:p-6 text-white relative">
            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white transition-colors cursor-pointer"
              aria-label="Tutup gerbang keamanan"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-400 text-slate-950 flex items-center gap-1">
                <Lock size={11} /> CiGap Posko
              </span>
              <span className="text-[11px] text-sky-200 font-semibold">
                Panel Operasional Kecamatan Ciputat
              </span>
            </div>

            <h2
              id="staff-auth-modal-title"
              className={`${elderlyMode ? 'text-2xl' : 'text-xl'} font-black text-white leading-tight flex items-center gap-2`}
            >
              <ShieldCheck className="text-sky-300" size={22} />
              Masuk Panel Petugas
            </h2>
            <p className="text-xs text-sky-100/85 mt-1 leading-relaxed">
              Khusus Super Admin, Admin Posko, Verifikator, dan Petugas Lapangan. Warga umum tidak perlu masuk untuk melapor atau melacak pengaduan.
            </p>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {isCheckingSetup ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Loader2 size={16} className="animate-spin text-sky-600" />
                <span>Memeriksa status autentikasi Posko...</span>
              </div>
            ) : authMode === 'bootstrap' ? (
              /* One-Time Super Admin Bootstrap (Shown ONLY when staffCount === 0) */
              <form onSubmit={handleBootstrapSubmit} className="space-y-3.5">
                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200">
                  <strong>Inisialisasi Awal:</strong> Belum ada akun petugas yang terdaftar. Buat akun <strong>Super Admin</strong> pertama untuk mengelola Posko CiGap.
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    required
                    value={bootFullName}
                    onChange={(e) => setBootFullName(e.target.value)}
                    placeholder="Contoh: H. Budi Santoso"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      value={bootUsername}
                      onChange={(e) => setBootUsername(e.target.value)}
                      placeholder="superadmin"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Unit / Bagian
                    </label>
                    <input
                      type="text"
                      value={bootDepartment}
                      onChange={(e) => setBootDepartment(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Kata Sandi (Minimal 8 Karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={bootPassword}
                    onChange={(e) => setBootPassword(e.target.value)}
                    placeholder="Masukkan kata sandi kuat"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {isSuccess ? (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={15} />
                    <span>{successText}</span>
                  </div>
                ) : errorMessage ? (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
                    <AlertTriangle size={15} className="shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={isVerifying || isSuccess}
                  className="w-full py-2.5 rounded-xl text-sm font-bold bg-[#0F4C81] hover:bg-sky-800 text-white disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isVerifying ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
                  <span>Buat Akun Super Admin & Masuk</span>
                </button>
              </form>
            ) : (
              /* Individual Staff Account Login (Username + Password ONLY) */
              <form onSubmit={handleAccountSubmit} className="space-y-4">
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Username Petugas
                    </label>
                    <input
                      type="text"
                      autoComplete="username"
                      value={username}
                      disabled={cooldownSeconds > 0 || isVerifying || isSuccess}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        setErrorMessage('');
                      }}
                      placeholder="Masukkan username akun petugas"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Kata Sandi
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        disabled={cooldownSeconds > 0 || isVerifying || isSuccess}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setErrorMessage('');
                        }}
                        placeholder="Masukkan kata sandi"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label="Lihat atau sembunyikan kata sandi"
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="min-h-[22px]">
                  {isSuccess ? (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 size={15} />
                      <span>{successText}</span>
                    </div>
                  ) : errorMessage ? (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
                      <AlertTriangle size={15} className="shrink-0" />
                      <span>{errorMessage}</span>
                    </div>
                  ) : cooldownSeconds > 0 ? (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-600 dark:text-amber-400">
                      <AlertTriangle size={15} />
                      <span>Sistem dikunci sementara: {cooldownSeconds} detik</span>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Akun petugas dibuat oleh Super Admin pada menu Manajemen Petugas.
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={!username.trim() || !password || cooldownSeconds > 0 || isVerifying || isSuccess}
                    className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#0F4C81] hover:bg-sky-800 text-white disabled:opacity-50 flex items-center gap-1.5 shadow-sm transition-all min-h-[42px] cursor-pointer"
                  >
                    {isVerifying ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                    <span>{isVerifying ? 'Memverifikasi...' : 'Masuk CiGap Posko'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
