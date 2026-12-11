import React, { useEffect, useState, useCallback } from 'react';
import {
  FileText,
  Inbox,
  ShieldCheck,
  Wrench,
  Clock,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ArrowUpRight,
  Database,
  Activity,
  Users,
  MapPin,
} from 'lucide-react';
import {
  StaffDashboardSummary,
  StaffSection,
  StaffUser,
} from '../../types';
import { fetchStaffDashboardSummary } from '../../utils/cigapApi';
import { STATUS_LABELS } from '../../data/cigapConstants';
import { STAFF_ROLE_DEFINITIONS } from '../../utils/rbac';

interface StaffOperationalDashboardProps {
  currentStaff: StaffUser;
  refreshKey: number;
  onNavigateSection: (section: StaffSection, reportId?: string) => void;
}

export const StaffOperationalDashboard: React.FC<StaffOperationalDashboardProps> = ({
  currentStaff,
  refreshKey,
  onNavigateSection,
}) => {
  const [summary, setSummary] = useState<StaffDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchStaffDashboardSummary();
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan operasional.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshKey]);

  const roleInfo = STAFF_ROLE_DEFINITIONS[currentStaff.role];

  if (loading && !summary) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-center justify-between gap-4">
        <div className="text-sm font-semibold">{error}</div>
        <button
          type="button"
          onClick={() => void loadSummary()}
          className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  if (!summary) return null;

  const isFieldOfficer = currentStaff.role === 'PETUGAS_LAPANGAN';

  const kpiCards: {
    label: string;
    value: number;
    icon: React.ElementType;
    tone: string;
    targetSection: StaffSection;
  }[] = [
    {
      label: isFieldOfficer ? 'Tugas Saya' : 'Total Laporan',
      value: summary.counts.total,
      icon: FileText,
      tone: 'text-slate-900 dark:text-white border-slate-200 dark:border-slate-800',
      targetSection: isFieldOfficer ? 'penanganan_disposisi' : 'pengaduan_semua',
    },
    {
      label: 'Laporan Baru',
      value: summary.counts.baru,
      icon: Inbox,
      tone: 'text-sky-700 dark:text-sky-400 border-sky-200/80 dark:border-sky-900/60',
      targetSection: isFieldOfficer ? 'penanganan_disposisi' : 'pengaduan_baru',
    },
    {
      label: 'Menunggu Verifikasi',
      value: summary.counts.menungguVerifikasi,
      icon: ShieldCheck,
      tone: 'text-indigo-700 dark:text-indigo-400 border-indigo-200/80 dark:border-indigo-900/60',
      targetSection: isFieldOfficer ? 'penanganan_disposisi' : 'pengaduan_verifikasi',
    },
    {
      label: 'Dalam Penanganan',
      value: summary.counts.dalamPenanganan,
      icon: Wrench,
      tone: 'text-blue-700 dark:text-blue-400 border-blue-200/80 dark:border-blue-900/60',
      targetSection: 'penanganan_proses',
    },
    {
      label: 'Menunggu Tindak Lanjut',
      value: summary.counts.menungguTindakLanjut,
      icon: Clock,
      tone: 'text-amber-700 dark:text-amber-400 border-amber-200/80 dark:border-amber-900/60',
      targetSection: 'penanganan_menunggu',
    },
    {
      label: 'Terlambat',
      value: summary.counts.terlambat,
      icon: AlertTriangle,
      tone: 'text-rose-700 dark:text-rose-400 border-rose-200/80 dark:border-rose-900/60',
      targetSection: 'penanganan_terlambat',
    },
    {
      label: 'Selesai',
      value: summary.counts.selesai,
      icon: CheckCircle2,
      tone: 'text-emerald-700 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-900/60',
      targetSection: 'penanganan_selesai',
    },
  ];

  const maxMonthly = Math.max(1, ...summary.monthlyStats.map((m) => m.count));
  const maxCategory = Math.max(1, ...summary.categoryStats.map((c) => c.count));
  const maxKelurahan = Math.max(1, ...summary.kelurahanStats.map((k) => k.count));

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
            Dashboard Operasional Posko
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isFieldOfficer
              ? `Menampilkan ringkasan tugas lapangan yang ditugaskan kepada ${currentStaff.fullName}.`
              : `Ringkasan real-time pengaduan Kecamatan Ciputat — Akses: ${roleInfo.label}.`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isFieldOfficer && (
            <button
              type="button"
              onClick={() => onNavigateSection('pelapor_daftar')}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Users size={14} className="text-sky-600" />
              <span>Data Pelapor ({summary.counts.totalPelaporTerdaftar})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-[#0F4C81] hover:bg-sky-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {/* Honest Storage Persistence Indicator */}
      <div className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-200">
        <Database size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <div className="font-bold">
            Status Penyimpanan Saat Ini: {summary.storageStatus.dataDirLabel}
          </div>
          <p className="text-[11px] text-amber-900/90 dark:text-amber-300/90 leading-relaxed">
            {summary.storageStatus.note}
          </p>
        </div>
      </div>

      {/* 7 KPI Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigateSection(card.targetSection)}
              className={`text-left p-4 rounded-xl bg-white dark:bg-slate-900 border ${card.tone} hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-2.5`}
            >
              <div className="flex items-center justify-between">
                <Icon size={16} className="opacity-80" />
                <ArrowUpRight size={13} className="text-slate-400" />
              </div>
              <div>
                <div className="text-2xl font-black tabular-nums leading-none">
                  {card.value}
                </div>
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1.5 leading-snug">
                  {card.label}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* 3 Real-Data Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Monthly Chart */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Pengaduan per Bulan
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Total masuk vs selesai berdasarkan basis data
              </p>
            </div>
            {summary.averageResolutionHours !== null && (
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                Rata-rata {summary.averageResolutionHours} jam
              </span>
            )}
          </div>

          {summary.monthlyStats.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">Belum ada data bulanan.</p>
          ) : (
            <div className="space-y-3">
              {summary.monthlyStats.map((m) => (
                <div key={m.month} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">{m.label}</span>
                    <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                      {m.count} <span className="text-emerald-600 dark:text-emerald-400 font-semibold">({m.resolved} selesai)</span>
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                    <div
                      className="h-full bg-[#0F4C81] dark:bg-sky-500 rounded-full"
                      style={{ width: `${Math.max(8, (m.count / maxMonthly) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Category Chart */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Kategori Pengaduan
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Sebaran jenis keluhan yang dilaporkan warga
            </p>
          </div>

          {summary.categoryStats.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">Belum ada data kategori.</p>
          ) : (
            <div className="space-y-3">
              {summary.categoryStats.slice(0, 6).map((c) => (
                <div key={c.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
                      {c.label}
                    </span>
                    <span className="font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                      {c.count}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-sky-600 dark:bg-sky-400 rounded-full"
                      style={{ width: `${Math.max(6, (c.count / maxCategory) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 7 Kelurahan Chart */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Distribusi 7 Kelurahan Ciputat
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Cakupan administratif Kecamatan Ciputat
              </p>
            </div>
            <MapPin size={15} className="text-sky-600" />
          </div>

          <div className="space-y-2.5">
            {summary.kelurahanStats.map((k) => (
              <div key={k.kelurahan} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Kel. {k.kelurahan}
                  </span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                    {k.count}{' '}
                    <span className="text-[11px] font-medium text-slate-400">
                      ({k.resolved} selesai)
                    </span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full"
                    style={{ width: k.count > 0 ? `${Math.max(6, (k.count / maxKelurahan) * 100)}%` : '0%' }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4 Operational Queues & Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Laporan Terbaru */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Laporan Terbaru
            </h2>
            <button
              type="button"
              onClick={() => onNavigateSection(isFieldOfficer ? 'penanganan_disposisi' : 'pengaduan_semua')}
              className="text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Lihat Semua
            </button>
          </div>
          {summary.recentReports.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Belum ada laporan pada cakupan Anda.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.recentReports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onNavigateSection(isFieldOfficer ? 'penanganan_disposisi' : 'pengaduan_semua', r.id)}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                      <span>{r.id}</span>
                      <span>·</span>
                      <span>Kel. {r.kelurahan}</span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate mt-0.5">
                      {r.title}
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-sky-700 dark:text-sky-400 shrink-0">
                    {STATUS_LABELS[r.status]?.shortLabel || r.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Antrean Verifikasi */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Antrean Verifikasi
            </h2>
            {!isFieldOfficer && (
              <button
                type="button"
                onClick={() => onNavigateSection('pengaduan_verifikasi')}
                className="text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                Buka Antrean
              </button>
            )}
          </div>
          {summary.verificationQueue.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Tidak ada laporan menunggu verifikasi.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.verificationQueue.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onNavigateSection(isFieldOfficer ? 'penanganan_disposisi' : 'pengaduan_verifikasi', r.id)}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-slate-500">
                      <span>{r.id}</span>
                      <span>·</span>
                      <span>{r.createdAt}</span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate mt-0.5">
                      {r.title}
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 shrink-0 tabular-nums">
                    Trust {r.verification?.trustScore ?? '-'}%
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Laporan Melewati Estimasi */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Laporan Melewati Estimasi / Tertunda
            </h2>
            <button
              type="button"
              onClick={() => onNavigateSection('penanganan_terlambat')}
              className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              Periksa Semua
            </button>
          </div>
          {summary.overdueReports.length === 0 ? (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 py-6 text-center font-medium">
              Tidak ada laporan yang melewati estimasi penyelesaian saat ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.overdueReports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onNavigateSection('penanganan_terlambat', r.id)}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono font-bold text-rose-600 dark:text-rose-400">
                      {r.id} · Target: {r.estimatedCompletionDate || 'Tertunda'}
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate mt-0.5">
                      {r.title}
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 shrink-0">
                    Perlu Tindak
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Aktivitas Petugas Terbaru */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Activity size={15} className="text-sky-600" />
              <span>Aktivitas Petugas Terbaru</span>
            </h2>
            {currentStaff.role === 'SUPER_ADMIN' && (
              <button
                type="button"
                onClick={() => onNavigateSection('admin_audit')}
                className="text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                Log Audit Lengkap
              </button>
            )}
          </div>
          {summary.recentActivities.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Belum ada catatan aktivitas petugas.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.recentActivities.slice(0, 6).map((act) => (
                <div key={act.id} className="py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                      {act.actorName}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                      {act.timestamp}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                    {act.details}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
