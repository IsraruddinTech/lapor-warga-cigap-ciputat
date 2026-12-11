import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldCheck,
  Lock,
  X,
  KeyRound,
  AlertTriangle,
  Eye,
  EyeOff,
  CheckCircle2,
  Delete,
  Loader2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { StaffUser, ThemeAccent } from '../types';
import {
  ApiHttpError,
  bootstrapSuperAdminOnServer,
  fetchAdminSetupStatus,
  loginAdminOnServer,
  loginStaffAccountOnServer,
} from '../utils/cigapApi';

interface AdminPasscodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user?: StaffUser) => void;
  accent?: ThemeAccent;
  elderlyMode?: boolean;
}

type AuthTab = 'account' | 'pin' | 'bootstrap';

export const AdminPasscodeModal: React.FC<AdminPasscodeModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  elderlyMode = false,
}) => {
  const [activeTab, setActiveTab] = useState<AuthTab>('account');
  const [pinConfigured, setPinConfigured] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  // Account login state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Bootstrap first Super Admin state
  const [bootFullName, setBootFullName] = useState('');
  const [bootUsername, setBootUsername] = useState('');
  const [bootDepartment, setBootDepartment] = useState('Posko Kecamatan Ciputat');
  const [bootPassword, setBootPassword] = useState('');

  // PIN login state
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [showPin, setShowPin] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Shared status state
  const [errorMessage, setErrorMessage] = useState('');
  const [isShaking, setIsShaking] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [successText, setSuccessText] = useState('Berhasil masuk! Membuka Panel CiGap Posko...');
  const [isVerifying, setIsVerifying] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setDigits(['', '', '', '', '', '']);
    setUsername('');
    setPassword('');
    setErrorMessage('');
    setIsSuccess(false);
    setIsVerifying(false);

    let mounted = true;
    fetchAdminSetupStatus()
      .then((status) => {
        if (!mounted) return;
        setPinConfigured(status.pinConfigured);
        setNeedsBootstrap(status.needsBootstrap);
        if (status.needsBootstrap) {
          setActiveTab('bootstrap');
        } else if (status.staffCount === 0 && status.pinConfigured) {
          setActiveTab('pin');
        } else {
          setActiveTab('account');
        }
      })
      .catch(() => {
        // default tab remains account
      });

    return () => {
      mounted = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && activeTab === 'pin') {
      const timer = setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [isOpen, activeTab]);

  useEffect(() => {
    if (cooldownSeconds > 0) {
      const timer = setTimeout(() => {
        setCooldownSeconds((prev) => prev - 1);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [cooldownSeconds]);

  if (!isOpen) return null;

  const currentPin = digits.join('');

  const handleAuthError = (err: unknown, fallback: string, clearPin = false) => {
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
      if (clearPin) {
        setDigits(['', '', '', '', '', '']);
        inputRefs.current[0]?.focus();
      }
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
      handleAuthError(err, 'Gagal menginisialisasi akun Super Admin.');
    } finally {
      setIsVerifying(false);
    }
  };

  const verifyPasscode = async (pinToTest: string) => {
    if (cooldownSeconds > 0 || isVerifying || isSuccess) return;
    if (pinToTest.length !== 6) return;

    setIsVerifying(true);
    setErrorMessage('');
    try {
      const data = await loginAdminOnServer(pinToTest);
      completeLogin(data.user);
    } catch (err) {
      handleAuthError(err, 'PIN petugas tidak valid.', true);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleInputChange = (index: number, value: string) => {
    if (cooldownSeconds > 0 || isVerifying || isSuccess) return;
    const cleanVal = value.replace(/\D/g, '');
    if (cleanVal.length >= 6) {
      const newDigits = cleanVal.slice(0, 6).split('');
      setDigits(newDigits);
      void verifyPasscode(newDigits.join(''));
      return;
    }

    const digitChar = cleanVal.slice(-1);
    const newDigits = [...digits];
    newDigits[index] = digitChar;
    setDigits(newDigits);
    setErrorMessage('');

    if (digitChar && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }

    if (index === 5 && digitChar) {
      const fullPin = newDigits.join('');
      if (fullPin.length === 6) {
        void verifyPasscode(fullPin);
      }
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        const newDigits = [...digits];
        newDigits[index - 1] = '';
        setDigits(newDigits);
        inputRefs.current[index - 1]?.focus();
      } else {
        const newDigits = [...digits];
        newDigits[index] = '';
        setDigits(newDigits);
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (currentPin.length === 6) {
        void verifyPasscode(currentPin);
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (cooldownSeconds > 0 || isVerifying || isSuccess) return;
    const pastedText = e.clipboardData.getData('text') || '';
    const cleanVal = pastedText.replace(/\D/g, '');
    if (!cleanVal) return;

    e.preventDefault();
    const sliced = cleanVal.slice(0, 6).split('');
    const newDigits = ['', '', '', '', '', ''];
    for (let i = 0; i < sliced.length; i++) {
      newDigits[i] = sliced[i];
    }
    setDigits(newDigits);
    setErrorMessage('');

    if (sliced.length === 6) {
      void verifyPasscode(newDigits.join(''));
    } else {
      inputRefs.current[Math.min(sliced.length, 5)]?.focus();
    }
  };

  const handleNumpadPress = (num: string) => {
    if (cooldownSeconds > 0 || isVerifying || isSuccess) return;
    const firstEmptyIndex = digits.findIndex((d) => d === '');
    if (firstEmptyIndex !== -1) {
      const newDigits = [...digits];
      newDigits[firstEmptyIndex] = num;
      setDigits(newDigits);
      setErrorMessage('');

      if (firstEmptyIndex < 5) {
        inputRefs.current[firstEmptyIndex + 1]?.focus();
      }
      if (firstEmptyIndex === 5) {
        void verifyPasscode(newDigits.join(''));
      }
    }
  };

  const handleNumpadBackspace = () => {
    if (cooldownSeconds > 0 || isVerifying || isSuccess) return;
    for (let i = 5; i >= 0; i--) {
      if (digits[i] !== '') {
        const newDigits = [...digits];
        newDigits[i] = '';
        setDigits(newDigits);
        inputRefs.current[i]?.focus();
        break;
      }
    }
  };

  const handleNumpadClear = () => {
    if (cooldownSeconds > 0 || isVerifying || isSuccess) return;
    setDigits(['', '', '', '', '', '']);
    setErrorMessage('');
    inputRefs.current[0]?.focus();
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-md overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="passcode-modal-title"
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
              id="passcode-modal-title"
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
            {/* Mode Switcher */}
            {!needsBootstrap && (
              <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('account');
                    setErrorMessage('');
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'account'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <UserCheck size={14} />
                  <span>Akun Petugas</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('pin');
                    setErrorMessage('');
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'pin'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <KeyRound size={14} />
                  <span>PIN Posko (6 Digit)</span>
                </button>
              </div>
            )}

            {/* Tab: One-Time Super Admin Bootstrap */}
            {activeTab === 'bootstrap' && (
              <form onSubmit={handleBootstrapSubmit} className="space-y-3.5">
                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200">
                  <strong>Inisialisasi Awal:</strong> Belum ada PIN server atau akun petugas yang terdaftar. Buat akun <strong>Super Admin</strong> pertama untuk mengelola Posko CiGap.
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

                {errorMessage && (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
                    <AlertTriangle size={15} className="shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isVerifying || isSuccess}
                  className="w-full py-2.5 rounded-xl text-sm font-bold bg-[#0F4C81] hover:bg-sky-800 text-white disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isVerifying ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
                  <span>Buat Akun Super Admin & Masuk</span>
                </button>
              </form>
            )}

            {/* Tab: Individual Staff Account Login */}
            {activeTab === 'account' && (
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

            {/* Tab: 6-Digit PIN Login (Backwards-compatible Super Admin) */}
            {activeTab === 'pin' && (
              <div className="space-y-4">
                {!pinConfigured && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                    PIN Posko belum dikonfigurasi pada server (`CIGAP_ADMIN_PASSCODE`). Gunakan tab <strong>Akun Petugas</strong>.
                  </div>
                )}
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                      <KeyRound size={14} className="text-sky-600" />
                      6 Digit PIN Posko (Super Admin)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPin(!showPin)}
                      className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1 font-semibold cursor-pointer"
                    >
                      {showPin ? (
                        <>
                          <EyeOff size={14} /> Sembunyikan
                        </>
                      ) : (
                        <>
                          <Eye size={14} /> Lihat Digit
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                    {digits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          inputRefs.current[idx] = el;
                        }}
                        type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={1}
                        value={digit}
                        disabled={cooldownSeconds > 0 || isVerifying || isSuccess}
                        onChange={(e) => handleInputChange(idx, e.target.value)}
                        onKeyDown={(e) => handleKeyDown(idx, e)}
                        onPaste={handlePaste}
                        className={`w-11 h-12 sm:w-12 sm:h-13 text-center text-xl font-black rounded-xl border-2 transition-all outline-none ${
                          isSuccess
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : errorMessage
                            ? 'border-rose-400 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                            : digit
                            ? 'border-sky-600 dark:border-sky-400 bg-sky-50/50 dark:bg-sky-950/30 text-sky-900 dark:text-sky-100'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100 focus:border-sky-500'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="min-h-[22px]">
                    {isSuccess ? (
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 size={15} />
                        <span>{successText}</span>
                      </div>
                    ) : isVerifying ? (
                      <div className="flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400">
                        <Loader2 size={15} className="animate-spin" />
                        <span>Memverifikasi PIN petugas ke server...</span>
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
                      <p className="text-[11px] text-slate-400 dark:text-slate-500">
                        Masukkan PIN 6 digit atau gunakan numpad di bawah.
                      </p>
                    )}
                  </div>
                </div>

                {/* Compact Numpad */}
                <div className="bg-slate-100 dark:bg-slate-800/60 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800">
                  <div className="grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                      <button
                        key={num}
                        type="button"
                        disabled={cooldownSeconds > 0 || isVerifying || isSuccess}
                        onClick={() => handleNumpadPress(num)}
                        className="h-10 rounded-xl bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-base hover:bg-sky-50 dark:hover:bg-slate-700 active:scale-95 transition-all border border-slate-200/80 dark:border-slate-700/60 disabled:opacity-40 cursor-pointer"
                      >
                        {num}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={cooldownSeconds > 0 || isVerifying || isSuccess}
                      onClick={handleNumpadClear}
                      className="h-10 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-300 disabled:opacity-40 cursor-pointer"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      disabled={cooldownSeconds > 0 || isVerifying || isSuccess}
                      onClick={() => handleNumpadPress('0')}
                      className="h-10 rounded-xl bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-base hover:bg-sky-50 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700/60 disabled:opacity-40 cursor-pointer"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      disabled={cooldownSeconds > 0 || isVerifying || isSuccess}
                      onClick={handleNumpadBackspace}
                      className="h-10 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold flex items-center justify-center hover:bg-slate-300 disabled:opacity-40 cursor-pointer"
                      title="Hapus Digit Terakhir"
                    >
                      <Delete size={17} />
                    </button>
                  </div>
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
                    type="button"
                    disabled={currentPin.length !== 6 || cooldownSeconds > 0 || isVerifying || isSuccess}
                    onClick={() => void verifyPasscode(currentPin)}
                    className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#0F4C81] hover:bg-sky-800 text-white disabled:opacity-50 flex items-center gap-1.5 shadow-sm transition-all min-h-[42px] cursor-pointer"
                  >
                    {isVerifying ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                    <span>{isVerifying ? 'Memverifikasi...' : 'Masuk dengan PIN'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
