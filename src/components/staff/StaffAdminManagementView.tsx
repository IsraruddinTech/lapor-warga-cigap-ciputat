import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  UserPlus,
  Shield,
  ShieldCheck,
  ShieldAlert,
  ClipboardList,
  Settings,
  RefreshCw,
  Check,
  X,
  KeyRound,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Database,
  Search,
  Loader2,
  Save,
  Lock,
} from 'lucide-react';
import {
  AuditLogEntry,
  PreflightItemStatus,
  ProductionPreflightReport,
  StaffRole,
  StaffUser,
  StorageStatusInfo,
  SystemSettings,
} from '../../types';
import {
  createStaffAccountOnServer,
  fetchAllStaffAccounts,
  fetchAuditLogs,
  fetchProductionPreflight,
  fetchSystemSettings,
  updateStaffAccountOnServer,
  updateSystemSettingsOnServer,
} from '../../utils/cigapApi';
import {
  STAFF_ROLE_DEFINITIONS,
  STAFF_ROLE_LIST,
  StaffPermission,
} from '../../utils/rbac';

interface StaffAdminManagementViewProps {
  section: 'admin_petugas' | 'admin_role' | 'admin_audit' | 'admin_pengaturan';
  currentStaff: StaffUser;
  onAuthError?: (message?: string) => void;
}

const PERMISSION_LABELS: { key: StaffPermission; label: string }[] = [
  { key: 'canViewDashboard', label: 'Akses Dashboard Operasional' },
  { key: 'canViewAllReports', label: 'Lihat Semua Pengaduan' },
  { key: 'onlyAssignedReports', label: 'Hanya Pengaduan yang Ditugaskan' },
  { key: 'canVerify', label: 'Verifikasi & Peninjauan Laporan' },
  { key: 'canQuarantine', label: 'Karantina / Tolak Laporan Tidak Valid' },
  { key: 'canSetPriority', label: 'Tetapkan Prioritas Penanganan' },
  { key: 'canAssignDept', label: 'Disposisi Dinas & Tugaskan Petugas' },
  { key: 'canUpdateProgress', label: 'Perbarui Progres Lapangan' },
  { key: 'canComplete', label: 'Tandai Laporan Selesai' },
  { key: 'canUploadFieldPhoto', label: 'Unggah Foto Hasil Lapangan' },
  { key: 'canEditReport', label: 'Edit Rincian Laporan' },
  { key: 'canDeleteReport', label: 'Hapus Laporan' },
  { key: 'canResetData', label: 'Reset Data ke Sampel Standar' },
  { key: 'canViewReporters', label: 'Lihat Data Pelapor (Kontak Tersamar)' },
  { key: 'canRevealPhone', label: 'Buka Nomor Telepon Pelapor (Teraudit)' },
  { key: 'canManageStaff', label: 'Manajemen Akun Petugas' },
  { key: 'canViewAudit', label: 'Lihat Log Audit Aktivitas' },
  { key: 'canManageSettings', label: 'Ubah Pengaturan Sistem' },
];

const AUDIT_ACTION_OPTIONS = [
  { value: 'ALL', label: 'Semua Aktivitas' },
  { value: 'REPORT_CREATED', label: 'Laporan Dibuat (REPORT_CREATED)' },
  { value: 'TICKET_ISSUED', label: 'Nomor Tiket Terbit (TICKET_ISSUED)' },
  { value: 'PHOTO_VALIDATION_PASSED', label: 'Foto Lolos Validasi Teknis' },
  { value: 'PHOTO_VALIDATION_NEEDS_REVIEW', label: 'Foto Perlu Pemeriksaan Petugas' },
  { value: 'PHOTO_VALIDATION_REJECTED', label: 'Foto Ditolak Validasi' },
  { value: 'DUPLICATE_CANDIDATES_DETECTED', label: 'Kandidat Laporan Serupa Terdeteksi' },
  { value: 'REPORT_RELATION_CREATED', label: 'Relasi Laporan Ditandai Terkait' },
  { value: 'REPORT_RELATION_CONFIRMED', label: 'Relasi Utama/Pendukung Dikonfirmasi' },
  { value: 'REPORT_RELATION_NOT_DUPLICATE', label: 'Ditandai Bukan Duplikat' },
  { value: 'REPORT_RELATION_CANCELLED', label: 'Relasi Laporan Dibatalkan' },
  { value: 'OFFICER_VERIFICATION_DECISION', label: 'Keputusan Verifikasi Petugas' },
  { value: 'REPORT_STATUS_UPDATED', label: 'Pembaruan Status Laporan' },
  { value: 'REVEAL_CITIZEN_CONTACT', label: 'Buka Kontak Pelapor' },
  { value: 'REPORT_EDITED', label: 'Edit Laporan' },
  { value: 'REPORT_DELETED', label: 'Hapus Laporan' },
  { value: 'STAFF_LOGIN', label: 'Login Petugas' },
  { value: 'STAFF_LOGOUT', label: 'Logout Petugas' },
  { value: 'STAFF_CREATED', label: 'Pembuatan Akun Petugas' },
  { value: 'STAFF_UPDATED', label: 'Perubahan Akun Petugas' },
  { value: 'SETTINGS_UPDATED', label: 'Ubah Pengaturan Sistem' },
];

export const StaffAdminManagementView: React.FC<StaffAdminManagementViewProps> = ({
  section,
  currentStaff,
}) => {
  // --- Staff accounts state ---
  const [staffList, setStaffList] = useState<StaffUser[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState('');
  const [staffSuccess, setStaffSuccess] = useState('');

  // Create staff form
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<StaffRole>('VERIFIKATOR');
  const [newDepartment, setNewDepartment] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [creatingStaff, setCreatingStaff] = useState(false);

  // Inline password reset
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [updatingStaffId, setUpdatingStaffId] = useState<string | null>(null);

  // --- Audit logs state ---
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditTicketId, setAuditTicketId] = useState('');
  const [auditActor, setAuditActor] = useState('');
  const [auditTargetStatus, setAuditTargetStatus] = useState('all');
  const [auditDateFrom, setAuditDateFrom] = useState('');
  const [auditDateTo, setAuditDateTo] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');

  // --- System settings & Production Preflight state ---
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatusInfo | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [settingsSuccess, setSettingsSuccess] = useState('');
  const [preflight, setPreflight] = useState<ProductionPreflightReport | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState('');
  const [showEnvChecklist, setShowEnvChecklist] = useState(false);

  const loadStaff = useCallback(async () => {
    setStaffLoading(true);
    setStaffError('');
    try {
      const res = await fetchAllStaffAccounts();
      setStaffList(res.staff || []);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Gagal memuat daftar akun petugas.');
    } finally {
      setStaffLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setAuditError('');
    try {
      const res = await fetchAuditLogs({
        action: auditActionFilter,
        search: auditSearch.trim() || undefined,
        ticketId: auditTicketId.trim() || undefined,
        actor: auditActor.trim() || undefined,
        targetStatus: auditTargetStatus !== 'all' ? auditTargetStatus : undefined,
        dateFrom: auditDateFrom || undefined,
        dateTo: auditDateTo || undefined,
        limit: 150,
      });
      setAuditLogs(res.logs || []);
      setAuditTotal(res.total || 0);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Gagal memuat log audit aktivitas.');
    } finally {
      setAuditLoading(false);
    }
  }, [
    auditActionFilter,
    auditSearch,
    auditTicketId,
    auditActor,
    auditTargetStatus,
    auditDateFrom,
    auditDateTo,
  ]);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsError('');
    try {
      const res = await fetchSystemSettings();
      setSettings(res.settings);
      setStorageStatus(res.storageStatus);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Gagal memuat pengaturan sistem.');
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  const loadPreflight = useCallback(async (forceRefresh = false) => {
    setPreflightLoading(true);
    setPreflightError('');
    try {
      const report = await fetchProductionPreflight(forceRefresh);
      setPreflight(report);
    } catch (err) {
      setPreflightError(
        err instanceof Error ? err.message : 'Gagal menjalankan pemeriksaan kesiapan Production.'
      );
    } finally {
      setPreflightLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'admin_petugas') {
      loadStaff();
    } else if (section === 'admin_audit') {
      loadAudit();
    } else if (section === 'admin_pengaturan') {
      loadSettings();
      loadPreflight(false);
    }
  }, [section, loadStaff, loadAudit, loadSettings, loadPreflight]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError('');
    setStaffSuccess('');

    if (!newUsername.trim() || !newFullName.trim() || newPassword.length < 8) {
      setStaffError('Username, nama lengkap, dan kata sandi (minimal 8 karakter) wajib diisi.');
      return;
    }

    setCreatingStaff(true);
    try {
      const res = await createStaffAccountOnServer({
        username: newUsername.trim().toLowerCase(),
        fullName: newFullName.trim(),
        role: newRole,
        department: newDepartment.trim() || undefined,
        password: newPassword,
      });
      setStaffList((prev) => [res.staff, ...prev]);
      setNewUsername('');
      setNewFullName('');
      setNewDepartment('');
      setNewPassword('');
      setStaffSuccess(`Akun petugas "${res.staff.username}" (${STAFF_ROLE_DEFINITIONS[res.staff.role].label}) berhasil dibuat.`);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Gagal menambahkan akun petugas.');
    } finally {
      setCreatingStaff(false);
    }
  };

  const handleRoleChange = async (staff: StaffUser, role: StaffRole) => {
    if (staff.role === role) return;
    setStaffError('');
    setStaffSuccess('');
    setUpdatingStaffId(staff.id);
    try {
      const res = await updateStaffAccountOnServer(staff.id, { role });
      setStaffList((prev) => prev.map((item) => (item.id === staff.id ? res.staff : item)));
      setStaffSuccess(`Role "${staff.fullName}" diubah menjadi ${STAFF_ROLE_DEFINITIONS[role].label}.`);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Gagal memperbarui role petugas.');
    } finally {
      setUpdatingStaffId(null);
    }
  };

  const handleToggleActive = async (staff: StaffUser) => {
    setStaffError('');
    setStaffSuccess('');
    setUpdatingStaffId(staff.id);
    try {
      const res = await updateStaffAccountOnServer(staff.id, { isActive: !staff.isActive });
      setStaffList((prev) => prev.map((item) => (item.id === staff.id ? res.staff : item)));
      setStaffSuccess(
        `Status akun "${staff.fullName}" sekarang ${res.staff.isActive ? 'Aktif' : 'Nonaktif'}.`
      );
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Gagal mengubah status akun.');
    } finally {
      setUpdatingStaffId(null);
    }
  };

  const handleResetPassword = async (staff: StaffUser) => {
    if (resetPasswordValue.length < 8) {
      setStaffError('Kata sandi baru minimal 8 karakter.');
      return;
    }
    setStaffError('');
    setStaffSuccess('');
    setUpdatingStaffId(staff.id);
    try {
      const res = await updateStaffAccountOnServer(staff.id, { newPassword: resetPasswordValue });
      setStaffList((prev) => prev.map((item) => (item.id === staff.id ? res.staff : item)));
      setResetTargetId(null);
      setResetPasswordValue('');
      setStaffSuccess(`Kata sandi akun "${staff.username}" berhasil direset.`);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Gagal mereset kata sandi.');
    } finally {
      setUpdatingStaffId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSettingsError('');
    setSettingsSuccess('');
    setSettingsSaving(true);
    try {
      const res = await updateSystemSettingsOnServer({
        serviceAreaName: settings.serviceAreaName,
        defaultSlaDays: Number(settings.defaultSlaDays),
        autoQuarantineThreshold: Number(settings.autoQuarantineThreshold),
        allowAnonymousContact: settings.allowAnonymousContact,
      });
      setSettings(res.settings);
      setStorageStatus(res.storageStatus);
      setSettingsSuccess('Pengaturan sistem berhasil disimpan dan tercatat pada log audit.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan sistem.');
    } finally {
      setSettingsSaving(false);
    }
  };

  // =========================================================================
  // 1. MANAJEMEN PETUGAS
  // =========================================================================
  if (section === 'admin_petugas') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users size={20} className="text-indigo-600 dark:text-indigo-400" />
              Manajemen Akun Petugas
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Kelola akun individual petugas posko, verifikator, dan petugas lapangan Kecamatan Ciputat.
            </p>
          </div>
          <button
            type="button"
            onClick={loadStaff}
            disabled={staffLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors self-start"
          >
            <RefreshCw size={14} className={staffLoading ? 'animate-spin' : ''} />
            Muat Ulang
          </button>
        </div>

        {staffError && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{staffError}</span>
          </div>
        )}
        {staffSuccess && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{staffSuccess}</span>
          </div>
        )}

        {/* Create New Staff Form */}
        <form
          onSubmit={handleCreateStaff}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <UserPlus size={16} className="text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Tambah Akun Petugas Baru
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Username
              </label>
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="mis. budi.lapangan"
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Nama Lengkap
              </label>
              <input
                type="text"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="Nama resmi petugas"
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Role / Hak Akses
              </label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as StaffRole)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
              >
                {STAFF_ROLE_LIST.map((r) => (
                  <option key={r} value={r}>
                    {STAFF_ROLE_DEFINITIONS[r].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Unit / Dinas (Opsional)
              </label>
              <input
                type="text"
                value={newDepartment}
                onChange={(e) => setNewDepartment(e.target.value)}
                placeholder="mis. Regu Jalan Ciputat"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Kata Sandi (Min. 8 karakter)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                minLength={8}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Kata sandi disimpan dalam bentuk hash terenkripsi satu arah di server dan tidak dapat dibaca ulang.
            </p>
            <button
              type="submit"
              disabled={creatingStaff}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              {creatingStaff ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
              Buat Akun Petugas
            </button>
          </div>
        </form>

        {/* Staff Accounts Table */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Daftar Akun Terdaftar ({staffList.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              Autentikasi eksklusif menggunakan akun petugas individual &amp; hak akses RBAC
            </span>
          </div>

          {staffLoading ? (
            <div className="p-10 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
              <Loader2 size={16} className="animate-spin" />
              Memuat akun petugas...
            </div>
          ) : staffList.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-xs">
              Belum ada akun petugas individual yang dibuat. Gunakan formulir di atas untuk menambahkan petugas.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                    <th className="py-3 px-4 font-semibold">Petugas</th>
                    <th className="py-3 px-4 font-semibold">Role</th>
                    <th className="py-3 px-4 font-semibold">Unit / Dinas</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Login Terakhir</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {staffList.map((staff) => {
                    const isSelf = staff.id === currentStaff.id;
                    const isBusy = updatingStaffId === staff.id;
                    const isResetting = resetTargetId === staff.id;

                    return (
                      <tr key={staff.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{staff.fullName}</span>
                            {isSelf && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                Anda
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">@{staff.username}</div>
                        </td>

                        <td className="py-3 px-4">
                          <select
                            value={staff.role}
                            disabled={isBusy || isSelf}
                            onChange={(e) => handleRoleChange(staff, e.target.value as StaffRole)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold disabled:opacity-60"
                          >
                            {STAFF_ROLE_LIST.map((r) => (
                              <option key={r} value={r}>
                                {STAFF_ROLE_DEFINITIONS[r].label}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {staff.department || '—'}
                        </td>

                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                              staff.isActive
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {staff.isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-[11px] text-slate-500 font-mono">
                          {staff.lastLoginAt ? new Date(staff.lastLoginAt).toLocaleString('id-ID') : 'Belum pernah'}
                        </td>

                        <td className="py-3 px-4 text-right">
                          {isResetting ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <input
                                type="password"
                                value={resetPasswordValue}
                                onChange={(e) => setResetPasswordValue(e.target.value)}
                                placeholder="Sandi baru (min 8)"
                                className="w-36 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleResetPassword(staff)}
                                className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold hover:bg-indigo-700"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTargetId(null);
                                  setResetPasswordValue('');
                                }}
                                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setResetTargetId(staff.id);
                                  setResetPasswordValue('');
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                              >
                                <KeyRound size={12} />
                                Reset Sandi
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleToggleActive(staff)}
                                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                                    staff.isActive
                                      ? 'border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                      : 'border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                  }`}
                                >
                                  {staff.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. HAK AKSES & ROLE (RBAC MATRIX)
  // =========================================================================
  if (section === 'admin_role') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield size={20} className="text-indigo-600 dark:text-indigo-400" />
            Hak Akses & Matriks Role (RBAC)
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Pembagian wewenang antar peran petugas ditegakkan langsung pada API server dan antarmuka CiGap Posko.
          </p>
        </div>

        {/* Role Summaries */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {STAFF_ROLE_LIST.map((roleKey) => {
            const def = STAFF_ROLE_DEFINITIONS[roleKey];
            return (
              <div
                key={roleKey}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${def.badgeTone}`}>
                    {def.label}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">{roleKey}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {def.description}
                </p>
              </div>
            );
          })}
        </div>

        {/* Permission Matrix Table */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Matriks Izin Aksi Server
            </h3>
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <Lock size={12} /> Diverifikasi di setiap endpoint /api/*
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-3 px-4 font-semibold">Kemampuan / Fitur</th>
                  {STAFF_ROLE_LIST.map((roleKey) => (
                    <th key={roleKey} className="py-3 px-4 font-semibold text-center">
                      {STAFF_ROLE_DEFINITIONS[roleKey].shortLabel}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {PERMISSION_LABELS.map((perm) => (
                  <tr key={perm.key} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-medium text-slate-700 dark:text-slate-200">
                      {perm.label}
                    </td>
                    {STAFF_ROLE_LIST.map((roleKey) => {
                      const allowed = STAFF_ROLE_DEFINITIONS[roleKey].permissions[perm.key];
                      return (
                        <td key={roleKey} className="py-2.5 px-4 text-center">
                          {allowed ? (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                              <Check size={14} />
                            </span>
                          ) : (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-400">
                              <X size={13} />
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. AUDIT AKTIVITAS
  // =========================================================================
  if (section === 'admin_audit') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardList size={20} className="text-indigo-600 dark:text-indigo-400" />
              Log Audit Aktivitas Petugas
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Mencatat setiap akses login, pembukaan kontak pelapor, perubahan status, dan administrasi akun.
            </p>
          </div>
          <button
            type="button"
            onClick={loadAudit}
            disabled={auditLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 self-start"
          >
            <RefreshCw size={14} className={auditLoading ? 'animate-spin' : ''} />
            Segarkan Log
          </button>
        </div>

        {/* Filters */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative sm:col-span-2">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Cari rincian, alasan, atau kata kunci..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>

            <select
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
            >
              {AUDIT_ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={auditTargetStatus}
              onChange={(e) => setAuditTargetStatus(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
            >
              <option value="all">Semua Status Target</option>
              <option value="diterima">Diterima</option>
              <option value="diverifikasi">Diverifikasi</option>
              <option value="dalam_peninjauan">Dalam Peninjauan</option>
              <option value="diteruskan_ke_dinas">Diteruskan ke Dinas</option>
              <option value="tindak_lanjut">Dalam Penanganan</option>
              <option value="menunggu_tindak_lanjut">Menunggu Tindak Lanjut</option>
              <option value="selesai">Selesai</option>
              <option value="ditolak">Ditolak</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              value={auditTicketId}
              onChange={(e) => setAuditTicketId(e.target.value)}
              placeholder="Filter ID Tiket (cth: CPT-2026-001)"
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
            />
            <input
              type="text"
              value={auditActor}
              onChange={(e) => setAuditActor(e.target.value)}
              placeholder="Filter aktor (nama / ID petugas / SYSTEM)"
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400 shrink-0">Dari:</span>
              <input
                type="date"
                value={auditDateFrom}
                onChange={(e) => setAuditDateFrom(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400 shrink-0">Sampai:</span>
              <input
                type="date"
                value={auditDateTo}
                onChange={(e) => setAuditDateTo(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>
          </div>
        </div>

        {auditError && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
            {auditError}
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900 dark:text-white">
              Menampilkan {auditLogs.length} dari {auditTotal} entri log
            </span>
          </div>
          {auditLoading ? (
            <div className="p-10 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
              <Loader2 size={16} className="animate-spin" />
              Memuat log audit...
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-xs">
              Belum ada aktivitas yang cocok dengan filter saat ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50/70 dark:bg-slate-950/40">
                    <th className="py-3 px-4 font-semibold">Waktu</th>
                    <th className="py-3 px-4 font-semibold">Petugas / Aktor</th>
                    <th className="py-3 px-4 font-semibold">Aksi</th>
                    <th className="py-3 px-4 font-semibold">Target</th>
                    <th className="py-3 px-4 font-semibold">Rincian, Alasan &amp; Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {auditLogs.map((log) => {
                    const metaEntries = log.metadata
                      ? Object.entries(log.metadata).slice(0, 6)
                      : [];
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap align-top">
                          {log.timestamp}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap align-top">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            {log.actorName}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {log.actorRole === 'SYSTEM'
                              ? 'SISTEM'
                              : STAFF_ROLE_DEFINITIONS[log.actorRole]?.shortLabel || log.actorRole}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap align-top">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md font-mono text-[10px] font-bold border ${
                              log.action === 'REVEAL_CITIZEN_CONTACT' ||
                              log.action === 'PHOTO_VALIDATION_NEEDS_REVIEW' ||
                              log.action === 'DUPLICATE_CANDIDATES_DETECTED'
                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                : log.action === 'REPORT_DELETED' ||
                                  log.action === 'PHOTO_VALIDATION_REJECTED'
                                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                : log.action === 'PHOTO_VALIDATION_PASSED' ||
                                  log.action === 'REPORT_RELATION_CONFIRMED' ||
                                  log.action === 'OFFICER_VERIFICATION_DECISION'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {log.action}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap align-top">
                          {log.targetId || log.targetType}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-md space-y-1 align-top">
                          <div>{log.details}</div>
                          {log.reason && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-semibold">Alasan:</span> {log.reason}
                            </div>
                          )}
                          {metaEntries.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {metaEntries.map(([k, v]) => (
                                <span
                                  key={k}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300"
                                >
                                  {k}:{Array.isArray(v) ? v.join(',') : String(v)}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 4. PENGATURAN SISTEM & STATUS PENYIMPANAN
  // =========================================================================
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Settings size={20} className="text-indigo-600 dark:text-indigo-400" />
          Pengaturan Sistem & Status Penyimpanan
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Konfigurasi parameter operasional Posko CiGap serta transparansi status penyimpanan basis data.
        </p>
      </div>

      {settingsError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
          {settingsError}
        </div>
      )}
      {settingsSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
          {settingsSuccess}
        </div>
      )}

      {settingsLoading || !settings ? (
        <div className="p-10 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <Loader2 size={16} className="animate-spin" />
          Memuat konfigurasi sistem...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              Parameter Operasional Posko
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nama Wilayah Layanan
              </label>
              <input
                type="text"
                value={settings.serviceAreaName}
                onChange={(e) =>
                  setSettings((prev) => (prev ? { ...prev, serviceAreaName: e.target.value } : prev))
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Target SLA Default (Hari)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={settings.defaultSlaDays}
                  onChange={(e) =>
                    setSettings((prev) =>
                      prev ? { ...prev, defaultSlaDays: Number(e.target.value) || 3 } : prev
                    )
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Ambang Trust Index Karantina (0–100)
                </label>
                <input
                  type="number"
                  min={10}
                  max={85}
                  value={settings.autoQuarantineThreshold}
                  onChange={(e) =>
                    setSettings((prev) =>
                      prev
                        ? { ...prev, autoQuarantineThreshold: Number(e.target.value) || 45 }
                        : prev
                    )
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allowAnonymousContact}
                onChange={(e) =>
                  setSettings((prev) =>
                    prev ? { ...prev, allowAnonymousContact: e.target.checked } : prev
                  )
                }
                className="mt-0.5 w-4 h-4 rounded text-indigo-600"
              />
              <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <strong>Izinkan pelapor anonim menyertakan kontak privat</strong> — nomor hanya
                disimpan terenkripsi/tersamar di sisi posko untuk verifikasi, tidak pernah tampil di
                halaman publik.
              </span>
            </label>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] text-slate-400">
                Terakhir diperbarui: {new Date(settings.updatedAt).toLocaleString('id-ID')} oleh{' '}
                {settings.updatedBy}
              </span>
              <button
                type="submit"
                disabled={settingsSaving}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                {settingsSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Simpan Pengaturan
              </button>
            </div>
          </form>

          {/* Storage Audit Card */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <Database size={16} className="text-amber-600" />
              Audit Penyimpanan Data &amp; Foto
            </h3>

            {storageStatus && (
              <div className="space-y-3 text-xs">
                <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1.5">
                  <div className="font-bold text-amber-900 dark:text-amber-300">
                    {storageStatus.isPersistentOnVercel
                      ? 'Penyimpanan Persisten Produksi Aktif'
                      : 'Mode Penyimpanan Lokal / Sementara di Vercel'}
                  </div>
                  <p className="text-amber-800 dark:text-amber-200/90 leading-relaxed">
                    {storageStatus.note}
                  </p>
                </div>

                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                    <dt className="text-slate-500">Mesin Basis Data Aktif</dt>
                    <dd className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {storageStatus.databaseEngine}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                    <dt className="text-slate-500">Penyimpanan Foto</dt>
                    <dd className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {storageStatus.photoStorage}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                    <dt className="text-slate-500">Direktori Data</dt>
                    <dd className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {storageStatus.dataDirLabel}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-slate-500">Permanen di Vercel Serverless?</dt>
                    <dd
                      className={`font-semibold ${
                        storageStatus.isPersistentOnVercel
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {storageStatus.isPersistentOnVercel ? 'Ya' : 'Belum (Perlu Migrasi PostgreSQL + Blob)'}
                    </dd>
                  </div>
                </dl>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    Artefak Migrasi Tersedia di Repositori:
                  </div>
                  <div>• Skema SQL: <code className="font-mono">db/migrations/001_cigap_schema.sql</code></div>
                  <div>• Backup &amp; Migrasi: <code className="font-mono">npm run backup:legacy</code> &amp; <code className="font-mono">npm run migrate:dry-run</code></div>
                  <div>• Panduan Vercel: <code className="font-mono">docs/MIGRATION_POSTGRES_VERCEL.md</code></div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Production Preflight Checker */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              {preflight?.overall.canCutoverProduction ? (
                <ShieldCheck size={18} className="text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ShieldAlert size={18} className="text-amber-600 dark:text-amber-400" />
              )}
              Production Preflight Checker ({preflight?.overall.totalCount ?? 10} Poin)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Verifikasi langsung kesiapan PostgreSQL, Private Media Storage, Email OTP (Gmail SMTP),
              dan Keamanan Kriptografi tanpa mengekspos rahasia.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowEnvChecklist((v) => !v)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {showEnvChecklist ? 'Sembunyikan Daftar Env' : 'Checklist Variabel Env'}
            </button>
            <button
              type="button"
              disabled={preflightLoading}
              onClick={() => loadPreflight(true)}
              className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw size={13} className={preflightLoading ? 'animate-spin' : ''} />
              Periksa Ulang (Live)
            </button>
          </div>
        </div>

        {preflightError && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
            <AlertCircle size={15} />
            <span>{preflightError}</span>
          </div>
        )}

        {preflightLoading && !preflight ? (
          <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 size={16} className="animate-spin" />
            Menjalankan pemeriksaan kesiapan Production...
          </div>
        ) : preflight ? (
          <div className="space-y-4">
            {/* Overall Readiness Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  PostgreSQL &amp; Skema
                </div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    preflight.overall.databaseReady
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {preflight.overall.databaseReady ? 'READY' : 'BELUM SIAP'}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Private Media Storage
                </div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    preflight.overall.mediaReady
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {preflight.overall.mediaReady ? 'READY' : 'BELUM SIAP'}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Email OTP Production
                </div>
                <div
                  className={`mt-1 text-sm font-bold ${
                    preflight.overall.emailOtpProductionReady
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {preflight.overall.emailOtpProductionReady ? 'READY (GMAIL SMTP)' : 'BELUM AKTIF'}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Skor Kesiapan Cutover
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>
                    {preflight.overall.readyCount} / {preflight.overall.totalCount} READY
                  </span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                      preflight.overall.canCutoverProduction
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {preflight.overall.canCutoverProduction ? 'SIAP CUTOVER' : 'TAHAP PERSIAPAN'}
                  </span>
                </div>
              </div>
            </div>

            {/* Detailed Preflight Checklist */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-950/60">
                    <th className="py-2.5 px-3 font-semibold w-10">#</th>
                    <th className="py-2.5 px-3 font-semibold">Komponen</th>
                    <th className="py-2.5 px-3 font-semibold w-36">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Hasil Pemeriksaan &amp; Tindak Lanjut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {preflight.items.map((item) => {
                    const badgeStyle: Record<PreflightItemStatus, string> = {
                      READY:
                        'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
                      'NOT CONFIGURED':
                        'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
                      INVALID:
                        'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
                      'NEEDS REVIEW':
                        'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
                    };
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 font-mono text-slate-400 align-top">
                          {String(item.order).padStart(2, '0')}
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {item.label}
                          </div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 mt-0.5">
                            {item.category}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${badgeStyle[item.status]}`}
                          >
                            {item.status === 'READY' ? (
                              <CheckCircle2 size={11} />
                            ) : item.status === 'INVALID' ? (
                              <AlertCircle size={11} />
                            ) : (
                              <AlertTriangle size={11} />
                            )}
                            {item.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 align-top space-y-1">
                          <div className="text-slate-700 dark:text-slate-200 leading-relaxed">
                            {item.summary}
                          </div>
                          {item.actionHint && item.status !== 'READY' && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-semibold">Tindak lanjut:</span> {item.actionHint}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Optional Env Var Checklist (Names & presence only — NEVER secret values) */}
            {showEnvChecklist && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Lock size={13} className="text-indigo-600 dark:text-indigo-400" />
                    Checklist Environment Variables Server (Nilai Rahasia Tidak Pernah Ditampilkan)
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {preflight.requiredEnvChecklist.filter((e) => e.configured).length} /{' '}
                    {preflight.requiredEnvChecklist.length} terisi
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {preflight.requiredEnvChecklist.map((envItem) => (
                    <div
                      key={envItem.name}
                      className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {envItem.name}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {envItem.purpose}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold border ${
                          envItem.configured
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : envItem.requiredForProduction
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {envItem.configured ? 'TERISI' : envItem.requiredForProduction ? 'WAJIB' : 'OPSIONAL'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Pemeriksaan terakhir: {new Date(preflight.checkedAt).toLocaleString('id-ID')}
                </span>
                <span className="inline-flex items-center gap-1">
                  Lingkungan:
                  <code
                    className={`font-mono font-bold px-1.5 py-0.5 rounded border ${
                      preflight.environment === 'production'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : preflight.environment === 'preview'
                        ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                        : preflight.environment === 'unknown'
                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {preflight.environment.toUpperCase()}
                  </code>
                </span>
                {preflight.deploymentInfo?.gitBranch && (
                  <span>
                    Branch:{' '}
                    <code className="font-mono text-slate-700 dark:text-slate-200">
                      {preflight.deploymentInfo.gitBranch}
                    </code>
                  </span>
                )}
                {preflight.deploymentInfo?.vercelEnv && (
                  <span>
                    Vercel Environment:{' '}
                    <code className="font-mono text-slate-700 dark:text-slate-200">
                      {preflight.deploymentInfo.vercelEnv}
                    </code>
                  </span>
                )}
                {preflight.deploymentInfo?.nodeEnv && (
                  <span>
                    NODE_ENV:{' '}
                    <code className="font-mono text-slate-700 dark:text-slate-200">
                      {preflight.deploymentInfo.nodeEnv}
                    </code>
                  </span>
                )}
              </div>
              <span>
                CLI: <code className="font-mono">npm run preflight:cli</code>
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
