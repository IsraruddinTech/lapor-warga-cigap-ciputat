import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  FileText,
  Inbox,
  ShieldCheck,
  ShieldAlert,
  Send,
  Wrench,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Users,
  History,
  MapPin,
  BarChart3,
  Bell,
  UserCog,
  KeyRound,
  ClipboardList,
  Settings,
  LogOut,
  ArrowLeft,
  Menu,
  X,
  Moon,
  Sun,
  CheckCheck,
  RefreshCw,
} from 'lucide-react';
import {
  ReportItem,
  ReportNotification,
  ReportStatus,
  StaffSection,
  StaffUser,
  ThemeAccent,
} from '../../types';
import { CigapLogo } from '../CigapLogo';
import { StaffOperationalDashboard } from './StaffOperationalDashboard';
import { StaffReportersView } from './StaffReportersView';
import { StaffAdminManagementView } from './StaffAdminManagementView';
import {
  AdminStatusUpdateExtras,
  AdminVerificationDashboard,
} from '../AdminVerificationDashboard';
import { CiputatInteractiveMap } from '../CiputatInteractiveMap';
import { StatisticsView } from '../StatisticsView';
import {
  hasStaffPermission,
  isSectionAllowedForRole,
  STAFF_ROLE_DEFINITIONS,
} from '../../utils/rbac';
import { fetchAssignableStaff } from '../../utils/cigapApi';
import { STATUS_LABELS } from '../../data/cigapConstants';

interface StaffPoskoShellProps {
  currentStaff: StaffUser;
  reports: ReportItem[];
  notifications: ReportNotification[];
  refreshKey: number;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  onExitToCitizenMode: () => void;
  onLogout: () => void;
  onRefreshStaffData: () => void;
  onUpdateStatus: (
    reportId: string,
    newStatus: ReportStatus,
    adminNote: string,
    assignedDept?: string,
    resolvedPhotoUrl?: string,
    extras?: AdminStatusUpdateExtras
  ) => void;
  onUpdateReport: (report: ReportItem) => void;
  onDeleteReport: (reportId: string, reason?: string) => void;
  onResetReports: () => void;
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onAuthError: (message?: string) => void;
  accent?: ThemeAccent;
  elderlyMode?: boolean;
}

interface NavItemConfig {
  id: StaffSection;
  label: string;
  icon: React.ReactNode;
  badgeCount?: number;
}

interface NavGroupConfig {
  title: string;
  items: NavItemConfig[];
}

const SECTION_TITLES: Record<StaffSection, string> = {
  dashboard: 'Dashboard Operasional',
  pengaduan_semua: 'Semua Pengaduan',
  pengaduan_baru: 'Pengaduan Baru',
  pengaduan_verifikasi: 'Antrean Verifikasi & Peninjauan',
  pengaduan_karantina: 'Karantina & Ditolak',
  penanganan_disposisi: 'Disposisi Dinas',
  penanganan_proses: 'Dalam Penanganan',
  penanganan_menunggu: 'Menunggu Tindak Lanjut',
  penanganan_terlambat: 'Pengaduan Terlambat',
  penanganan_selesai: 'Pengaduan Selesai',
  pelapor_daftar: 'Data Pelapor — Daftar Pelapor',
  pelapor_riwayat: 'Data Pelapor — Riwayat Laporan',
  peta: 'Peta Pengaduan Kecamatan Ciputat',
  statistik: 'Statistik & Rekapitulasi',
  notifikasi: 'Notifikasi Kerja Posko',
  admin_petugas: 'Administrasi — Manajemen Petugas',
  admin_role: 'Administrasi — Hak Akses & Role',
  admin_audit: 'Administrasi — Audit Aktivitas',
  admin_pengaturan: 'Administrasi — Pengaturan Sistem',
};

function isReportOverdue(r: ReportItem): boolean {
  if (r.status === 'selesai' || r.status === 'ditolak') return false;
  if (r.isDelayed) return true;
  if (!r.estimatedCompletionDate) return false;
  const parsed = Date.parse(`${r.estimatedCompletionDate}T23:59:59+07:00`);
  return !Number.isNaN(parsed) && parsed < Date.now();
}

export const StaffPoskoShell: React.FC<StaffPoskoShellProps> = ({
  currentStaff,
  reports,
  notifications,
  refreshKey,
  isDarkMode,
  onToggleDarkMode,
  onExitToCitizenMode,
  onLogout,
  onRefreshStaffData,
  onUpdateStatus,
  onUpdateReport,
  onDeleteReport,
  onResetReports,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onAuthError,
  accent = 'blue',
  elderlyMode = false,
}) => {
  const [activeSection, setActiveSection] = useState<StaffSection>('dashboard');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [assignableStaff, setAssignableStaff] = useState<StaffUser[]>([]);

  const roleDef = STAFF_ROLE_DEFINITIONS[currentStaff.role];
  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  // Ensure activeSection stays permitted if role changes
  useEffect(() => {
    if (!isSectionAllowedForRole(currentStaff.role, activeSection)) {
      setActiveSection('dashboard');
    }
  }, [currentStaff.role, activeSection]);

  // Load assignable field officers for roles that can dispatch
  useEffect(() => {
    if (!hasStaffPermission(currentStaff.role, 'canAssignDept')) {
      setAssignableStaff([]);
      return;
    }
    let mounted = true;
    fetchAssignableStaff()
      .then((res) => {
        if (mounted) setAssignableStaff(res.staff || []);
      })
      .catch(() => {
        if (mounted) setAssignableStaff([]);
      });
    return () => {
      mounted = false;
    };
  }, [currentStaff.role, refreshKey]);

  const counts = useMemo(() => {
    return {
      semua: reports.length,
      baru: reports.filter((r) => r.status === 'diterima').length,
      verifikasi: reports.filter(
        (r) =>
          r.status === 'diterima' ||
          r.status === 'diverifikasi' ||
          r.status === 'dalam_peninjauan'
      ).length,
      karantina: reports.filter(
        (r) => r.status === 'ditolak' || r.verification?.isSuspectedFake
      ).length,
      disposisi: reports.filter((r) => r.status === 'diteruskan_ke_dinas').length,
      proses: reports.filter((r) => r.status === 'tindak_lanjut').length,
      menunggu: reports.filter((r) => r.status === 'menunggu_tindak_lanjut').length,
      terlambat: reports.filter(isReportOverdue).length,
      selesai: reports.filter((r) => r.status === 'selesai').length,
    };
  }, [reports]);

  const navGroups: NavGroupConfig[] = useMemo(() => {
    const rawGroups: NavGroupConfig[] = [
      {
        title: 'Ringkasan',
        items: [
          { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={16} /> },
        ],
      },
      {
        title: 'Pengaduan',
        items: [
          {
            id: 'pengaduan_semua',
            label: 'Semua Pengaduan',
            icon: <FileText size={16} />,
            badgeCount: counts.semua,
          },
          {
            id: 'pengaduan_baru',
            label: 'Pengaduan Baru',
            icon: <Inbox size={16} />,
            badgeCount: counts.baru,
          },
          {
            id: 'pengaduan_verifikasi',
            label: 'Verifikasi',
            icon: <ShieldCheck size={16} />,
            badgeCount: counts.verifikasi,
          },
          {
            id: 'pengaduan_karantina',
            label: 'Karantina / Ditolak',
            icon: <ShieldAlert size={16} />,
            badgeCount: counts.karantina,
          },
        ],
      },
      {
        title: 'Penanganan',
        items: [
          {
            id: 'penanganan_disposisi',
            label: 'Disposisi Dinas',
            icon: <Send size={16} />,
            badgeCount: counts.disposisi,
          },
          {
            id: 'penanganan_proses',
            label: 'Dalam Penanganan',
            icon: <Wrench size={16} />,
            badgeCount: counts.proses,
          },
          {
            id: 'penanganan_menunggu',
            label: 'Menunggu Tindak Lanjut',
            icon: <Clock size={16} />,
            badgeCount: counts.menunggu,
          },
          {
            id: 'penanganan_terlambat',
            label: 'Terlambat',
            icon: <AlertTriangle size={16} />,
            badgeCount: counts.terlambat,
          },
          {
            id: 'penanganan_selesai',
            label: 'Selesai',
            icon: <CheckCircle2 size={16} />,
            badgeCount: counts.selesai,
          },
        ],
      },
      {
        title: 'Data Pelapor',
        items: [
          { id: 'pelapor_daftar', label: 'Daftar Pelapor', icon: <Users size={16} /> },
          { id: 'pelapor_riwayat', label: 'Riwayat Laporan', icon: <History size={16} /> },
        ],
      },
      {
        title: 'Pemantauan',
        items: [
          { id: 'peta', label: 'Peta Pengaduan', icon: <MapPin size={16} /> },
          { id: 'statistik', label: 'Statistik & Laporan', icon: <BarChart3 size={16} /> },
          {
            id: 'notifikasi',
            label: 'Notifikasi Kerja',
            icon: <Bell size={16} />,
            badgeCount: unreadCount,
          },
        ],
      },
      {
        title: 'Administrasi Sistem',
        items: [
          { id: 'admin_petugas', label: 'Manajemen Petugas', icon: <UserCog size={16} /> },
          { id: 'admin_role', label: 'Hak Akses & Role', icon: <KeyRound size={16} /> },
          { id: 'admin_audit', label: 'Audit Aktivitas', icon: <ClipboardList size={16} /> },
          { id: 'admin_pengaturan', label: 'Pengaturan Sistem', icon: <Settings size={16} /> },
        ],
      },
    ];

    return rawGroups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          isSectionAllowedForRole(currentStaff.role, item.id)
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [currentStaff.role, counts, unreadCount]);

  const handleNavigate = (section: StaffSection, reportId?: string) => {
    const resolvedSection = isSectionAllowedForRole(currentStaff.role, section)
      ? section
      : currentStaff.role === 'PETUGAS_LAPANGAN'
      ? 'penanganan_proses'
      : 'pengaduan_semua';
    setActiveSection(resolvedSection);
    if (reportId) {
      setSelectedReportId(reportId);
    }
    setMobileDrawerOpen(false);
  };

  const isQueueSection =
    activeSection.startsWith('pengaduan_') || activeSection.startsWith('penanganan_');

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand header */}
      <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <CigapLogo variant="icon" size="sm" />
          <div className="min-w-0">
            <div className="text-sm font-black text-slate-900 dark:text-white tracking-tight truncate">
              CiGap Posko
            </div>
            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">
              Panel Operasional Kec. Ciputat
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Tutup menu posko"
        >
          <X size={18} />
        </button>
      </div>

      {/* Staff identity card */}
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-950/40 space-y-1.5">
        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
          {currentStaff.fullName}
        </div>
        {!currentStaff.isPinSession && currentStaff.username && (
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            @{currentStaff.username}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${roleDef.badgeTone}`}>
            {roleDef.label}
          </span>
          {currentStaff.isPinSession ? (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              Mode Cadangan PIN
            </span>
          ) : (
            currentStaff.department && (
              <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {currentStaff.department}
              </span>
            )
          )}
        </div>
        {currentStaff.isPinSession &&
          hasStaffPermission(currentStaff.role, 'canManageStaff') && (
            <button
              type="button"
              onClick={() => handleNavigate('admin_petugas')}
              className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/70 border border-amber-200 dark:border-amber-800/80 text-[10px] font-semibold text-amber-900 dark:text-amber-200 text-left transition-colors"
            >
              Gunakan akun petugas individual → Kelola di Manajemen Petugas
            </button>
          )}
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5" aria-label="Menu Posko Petugas">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-sky-700 text-white shadow-xs'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className={isActive ? 'text-white' : 'text-slate-400 dark:text-slate-500'}>
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md min-w-[20px] text-center ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : item.id === 'penanganan_terlambat' || item.id === 'pengaduan_karantina'
                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom mode switch & logout */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
        <button
          type="button"
          onClick={onExitToCitizenMode}
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 transition-colors"
        >
          <ArrowLeft size={14} />
          <span>Kembali ke Mode Warga</span>
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <LogOut size={14} />
          <span>Keluar Sesi Petugas</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full shadow-2xl border-r border-slate-200 dark:border-slate-800">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Dedicated Staff Top Bar (Completely separate from Citizen Navbar) */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Buka navigasi posko"
            >
              <Menu size={18} />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {SECTION_TITLES[activeSection]}
              </h1>
              <div className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400">
                CiGap Posko — Panel Operasional Kecamatan Ciputat
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefreshStaffData}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Sinkronkan ulang data posko"
            >
              <RefreshCw size={15} />
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('notifikasi')}
              className="relative p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Notifikasi Kerja"
            >
              <Bell size={15} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title={isDarkMode ? 'Mode Terang' : 'Mode Gelap'}
            >
              {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <button
              type="button"
              onClick={onExitToCitizenMode}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft size={13} />
              Mode Warga
            </button>

            <div className="hidden xl:flex items-center gap-2 pl-2 ml-1 border-l border-slate-200 dark:border-slate-800">
              <div className="text-right leading-tight">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {currentStaff.fullName}
                </div>
                <div className="text-[10px] text-slate-500">{roleDef.label}</div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950"
                title="Keluar Sesi Petugas"
              >
                <LogOut size={15} />
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto">
          {activeSection === 'dashboard' && (
            <StaffOperationalDashboard
              currentStaff={currentStaff}
              refreshKey={refreshKey}
              onNavigateSection={handleNavigate}
            />
          )}

          {isQueueSection && (
            <AdminVerificationDashboard
              reports={reports}
              currentStaff={currentStaff}
              externalSectionFilter={activeSection}
              initialSelectedReportId={selectedReportId}
              assignableStaff={assignableStaff}
              embeddedInPosko={true}
              onUpdateStatus={onUpdateStatus}
              onUpdateReport={
                hasStaffPermission(currentStaff.role, 'canEditReport')
                  ? onUpdateReport
                  : undefined
              }
              onDeleteReport={
                hasStaffPermission(currentStaff.role, 'canDeleteReport')
                  ? onDeleteReport
                  : undefined
              }
              onRefreshReports={onRefreshStaffData}
              onLockAdmin={onLogout}
              onAuthError={onAuthError}
              elderlyMode={elderlyMode}
              accent={accent}
            />
          )}

          {(activeSection === 'pelapor_daftar' || activeSection === 'pelapor_riwayat') && (
            <StaffReportersView
              currentStaff={currentStaff}
              mode={activeSection === 'pelapor_riwayat' ? 'riwayat' : 'daftar'}
              onOpenReport={handleNavigate}
            />
          )}

          {activeSection === 'peta' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Peta Sebaran Pengaduan Kecamatan Ciputat
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Klik titik laporan pada peta untuk langsung membuka panel verifikasi atau penanganannya.
                </p>
              </div>
              <CiputatInteractiveMap
                reports={reports}
                notifications={notifications}
                onSelectReport={(report) =>
                  handleNavigate(
                    currentStaff.role === 'PETUGAS_LAPANGAN'
                      ? 'penanganan_proses'
                      : 'pengaduan_semua',
                    report.id
                  )
                }
                elderlyMode={elderlyMode}
              />
            </div>
          )}

          {activeSection === 'statistik' && (
            <StatisticsView
              reports={reports}
              elderlyMode={elderlyMode}
              accent={accent}
            />
          )}

          {activeSection === 'notifikasi' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    Notifikasi Kerja Posko
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                    Pembaruan laporan baru, perubahan status, dan eskalasi penanganan.
                  </p>
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllNotificationsRead}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold self-start"
                  >
                    <CheckCheck size={14} />
                    Tandai Semua Dibaca ({unreadCount})
                  </button>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                {notifications.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    Belum ada notifikasi kerja untuk ditampilkan.
                  </div>
                ) : (
                  notifications.map((notif) => (
                    <div
                      key={notif.id}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        notif.isRead
                          ? 'bg-white dark:bg-slate-900'
                          : 'bg-sky-50/50 dark:bg-sky-950/20'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {!notif.isRead && (
                            <span className="w-2 h-2 rounded-full bg-sky-600 shrink-0" />
                          )}
                          <span className="font-mono text-xs font-bold text-sky-700 dark:text-sky-400">
                            #{notif.reportId}
                          </span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {STATUS_LABELS[notif.status]?.label || notif.status}
                          </span>
                          <span className="text-[11px] text-slate-400">{notif.timestamp}</span>
                        </div>
                        <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                          {notif.title}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {notif.message}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!notif.isRead && (
                          <button
                            type="button"
                            onClick={() => onMarkNotificationRead(notif.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            Tandai Dibaca
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!notif.isRead) onMarkNotificationRead(notif.id);
                            handleNavigate(
                              currentStaff.role === 'PETUGAS_LAPANGAN'
                                ? 'penanganan_proses'
                                : 'pengaduan_semua',
                              notif.reportId
                            );
                          }}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-semibold hover:opacity-90"
                        >
                          Buka Laporan
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {(activeSection === 'admin_petugas' ||
            activeSection === 'admin_role' ||
            activeSection === 'admin_audit' ||
            activeSection === 'admin_pengaturan') && (
            <StaffAdminManagementView
              section={activeSection}
              currentStaff={currentStaff}
              onAuthError={onAuthError}
            />
          )}
        </main>
      </div>
    </div>
  );
};
