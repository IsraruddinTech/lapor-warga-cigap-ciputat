import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Users,
  Eye,
  EyeOff,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Phone,
  FileText,
  X,
  Loader2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import {
  CitizenReporterDetail,
  CitizenReporterSummary,
  StaffSection,
  StaffUser,
} from '../../types';
import {
  fetchCitizenReporterDetail,
  fetchCitizenReporters,
  revealReporterContactOnServer,
} from '../../utils/cigapApi';
import {
  CATEGORY_LABELS,
  CIPUTAT_KELURAHAN_LIST,
  STATUS_LABELS,
} from '../../data/cigapConstants';
import { hasStaffPermission } from '../../utils/rbac';

interface StaffReportersViewProps {
  currentStaff: StaffUser;
  mode: 'daftar' | 'riwayat';
  onOpenReport: (section: StaffSection, reportId: string) => void;
}

export const StaffReportersView: React.FC<StaffReportersViewProps> = ({
  currentStaff,
  mode,
  onOpenReport,
}) => {
  const canRevealPhone = hasStaffPermission(currentStaff.role, 'canRevealPhone');

  const [items, setItems] = useState<CitizenReporterSummary[]>([]);
  const [totals, setTotals] = useState({
    registeredReporters: 0,
    anonymousWithoutProfileReports: 0,
    totalReports: 0,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 12,
    totalMatches: 0,
    totalPages: 1,
  });

  // Filters
  const [search, setSearch] = useState('');
  const [kelurahan, setKelurahan] = useState('all');
  const [category, setCategory] = useState('all');
  const [anonymousFilter, setAnonymousFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected detail drawer state
  const [selectedDetail, setSelectedDetail] = useState<CitizenReporterDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [revealedPhone, setRevealedPhone] = useState<string | null>(null);
  const [revealingPhone, setRevealingPhone] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [revealReason, setRevealReason] = useState('');

  const loadReporters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCitizenReporters({
        search: search.trim() || undefined,
        kelurahan,
        category,
        anonymous: anonymousFilter,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 12,
      });
      setItems(res.items);
      setPagination(res.pagination);
      setTotals(res.totals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat Data Pelapor.');
    } finally {
      setLoading(false);
    }
  }, [search, kelurahan, category, anonymousFilter, dateFrom, dateTo, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadReporters();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadReporters]);

  const handleOpenDetail = async (reporterId: string) => {
    setDetailLoading(true);
    setRevealedPhone(null);
    setRevealError(null);
    try {
      const res = await fetchCitizenReporterDetail(reporterId);
      setSelectedDetail(res.reporter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat detail pelapor.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleRevealPhone = async (reporterId: string) => {
    if (!canRevealPhone) return;
    const cleanReason = revealReason.trim();
    if (cleanReason.length < 5) {
      setRevealError('Mohon tuliskan alasan singkat pembukaan kontak (minimal 5 karakter) untuk pencatatan audit.');
      return;
    }
    setRevealingPhone(true);
    setRevealError(null);
    try {
      const res = await revealReporterContactOnServer(reporterId, cleanReason);
      setRevealedPhone(res.no_telepon || 'Tidak tersedia');
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : 'Gagal membuka kontak pelapor.');
    } finally {
      setRevealingPhone(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
            {mode === 'riwayat' ? 'Riwayat Laporan per Pelapor' : 'Data Pelapor Masyarakat'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Basis data relasional pelapor dari kanal Guest Reporting. Kontak disamarkan secara default; pembukaan kontak dicatat pada log audit.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReporters()}
          className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Pelapor Terdata (Dengan Identitas / Kontak)
          </div>
          <div className="text-2xl font-black tabular-nums text-slate-900 dark:text-white mt-1">
            {totals.registeredReporters}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Laporan Anonim Tanpa Identitas (id_pelapor = NULL)
          </div>
          <div className="text-2xl font-black tabular-nums text-sky-700 dark:text-sky-400 mt-1">
            {totals.anonymousWithoutProfileReports}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Total Laporan Tersimpan
          </div>
          <div className="text-2xl font-black tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {totals.totalReports}
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
          <div className="relative md:col-span-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama pelapor, ID pelapor (PLP-...), atau nomor tiket (CPT-...)..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <select
            value={kelurahan}
            onChange={(e) => {
              setKelurahan(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="all">Semua Kelurahan (7)</option>
            {CIPUTAT_KELURAHAN_LIST.map((k) => (
              <option key={k} value={k}>
                Kel. {k}
              </option>
            ))}
          </select>

          <select
            value={anonymousFilter}
            onChange={(e) => {
              setAnonymousFilter(e.target.value as 'all' | 'yes' | 'no');
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="all">Semua Tipe Pelapor</option>
            <option value="no">Dengan Nama (Non-Anonim)</option>
            <option value="yes">Warga Anonim</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="all">Semua Kategori Masalah</option>
            {Object.entries(CATEGORY_LABELS).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Dari tanggal"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="Sampai tanggal"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200"
          />
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">ID Pelapor</th>
                <th className="py-3 px-4">Nama / Status</th>
                <th className="py-3 px-4">Kontak Tersamarkan</th>
                <th className="py-3 px-4 text-center">Jumlah Laporan</th>
                <th className="py-3 px-4">Laporan Terakhir</th>
                <th className="py-3 px-4">Tanggal Terdaftar</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    <Loader2 size={18} className="animate-spin mx-auto mb-2" />
                    Memuat data pelapor...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Tidak ada data pelapor yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((rep) => (
                  <tr
                    key={rep.id_pelapor}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {rep.id_pelapor}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {rep.nama_pelapor}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {rep.kelurahan_list.map((k) => `Kel. ${k}`).join(', ') || '-'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      <div>
                        {rep.no_telepon_masked || (
                          <span className="text-slate-400 font-sans italic">Tidak dicantumkan</span>
                        )}
                      </div>
                      <div className="mt-1 font-sans">
                        {rep.contact_verification_status === 'email_otp_verified' ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold">
                            Email Terverifikasi OTP
                          </span>
                        ) : rep.contact_verification_status === 'whatsapp_otp_verified' ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold">
                            Kontak Terverifikasi (Historis)
                          </span>
                        ) : rep.has_phone ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[10px] font-semibold">
                            Kontak Tercatat
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">Tanpa Kontak</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center font-black tabular-nums text-slate-900 dark:text-white">
                      {rep.jumlah_laporan}
                    </td>
                    <td className="py-3 px-4 max-w-[240px]">
                      {rep.laporan_terakhir_id ? (
                        <div>
                          <div className="font-mono font-bold text-sky-700 dark:text-sky-400">
                            {rep.laporan_terakhir_id}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {rep.laporan_terakhir_judul}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                      {rep.created_at ? rep.created_at.slice(0, 10) : '-'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleOpenDetail(rep.id_pelapor)}
                        className="px-3 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/60 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-300 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye size={13} />
                        <span>Lihat Detail</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>
            Menampilkan halaman <strong className="text-slate-800 dark:text-slate-200">{pagination.page}</strong> dari{' '}
            <strong className="text-slate-800 dark:text-slate-200">{pagination.totalPages}</strong> ({pagination.totalMatches} hasil)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* Detail Modal / Drawer */}
      {(detailLoading || selectedDetail) && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Users size={18} className="text-sky-600" />
                <div>
                  <h2 className="text-base font-black text-slate-900 dark:text-white">
                    Detail & Riwayat Pelapor
                  </h2>
                  <p className="text-[11px] font-mono text-slate-500">
                    {selectedDetail?.id_pelapor || 'Memuat...'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedDetail(null);
                  setRevealedPhone(null);
                  setRevealError(null);
                }}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {detailLoading ? (
              <div className="p-10 text-center text-xs text-slate-400">
                <Loader2 size={20} className="animate-spin mx-auto mb-2" />
                Memuat detail pelapor...
              </div>
            ) : selectedDetail ? (
              <div className="p-5 space-y-5 overflow-y-auto flex-1">
                {/* Identity Card */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-base font-black text-slate-900 dark:text-white">
                        {selectedDetail.nama_pelapor}
                      </div>
                      <div className="text-xs text-slate-500">
                        Total {selectedDetail.jumlah_laporan} laporan tercatat
                      </div>
                    </div>
                    <span className="text-[11px] font-mono font-bold text-slate-500">
                      {selectedDetail.id_pelapor}
                    </span>
                  </div>

                  {/* Contact Section with Role-Gated Audit Reveal */}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                        <Phone size={12} />
                        <span>Kontak Pelapor (Privat)</span>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                          selectedDetail.contact_verification_status === 'email_otp_verified' ||
                          selectedDetail.contact_verification_status === 'whatsapp_otp_verified'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : selectedDetail.has_phone
                            ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {selectedDetail.contact_verification_status === 'email_otp_verified'
                          ? 'Email Terverifikasi OTP'
                          : selectedDetail.contact_verification_status === 'whatsapp_otp_verified'
                          ? 'Kontak Terverifikasi (Historis)'
                          : selectedDetail.has_phone
                          ? 'Kontak Telepon Tercatat'
                          : 'Tanpa Kontak'}
                      </span>
                    </div>

                    {selectedDetail.has_phone ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                            {revealedPhone || selectedDetail.no_telepon_masked}
                          </span>

                          {canRevealPhone ? (
                            revealedPhone ? (
                              <button
                                type="button"
                                onClick={() => setRevealedPhone(null)}
                                className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <EyeOff size={13} />
                                <span>Samarkan Kembali</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={revealingPhone}
                                onClick={() => void handleRevealPhone(selectedDetail.id_pelapor)}
                                className="px-3 py-1.5 rounded-lg bg-[#0F4C81] hover:bg-sky-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                {revealingPhone ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />}
                                <span>Tampilkan Kontak Lengkap</span>
                              </button>
                            )
                          ) : (
                            <span className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1">
                              <ShieldCheck size={13} />
                              <span>Hanya Admin Posko & Super Admin</span>
                            </span>
                          )}
                        </div>

                        {canRevealPhone && !revealedPhone && (
                          <input
                            type="text"
                            value={revealReason}
                            onChange={(e) => {
                              setRevealReason(e.target.value);
                              if (revealError) setRevealError(null);
                            }}
                            placeholder="Alasan pembukaan kontak (wajib dicatat di audit, mis. Klarifikasi lokasi)..."
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 italic">
                        Pelapor tidak mencantumkan nomor telepon / WhatsApp.
                      </p>
                    )}

                    {canRevealPhone && selectedDetail.has_phone && (
                      <p className="text-[11px] text-slate-500">
                        Setiap pembukaan nomor lengkap membutuhkan alasan dan otomatis tercatat dalam Audit Aktivitas Posko.
                      </p>
                    )}

                    {revealError && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                        {revealError}
                      </p>
                    )}
                  </div>
                </div>

                {/* Linked Report History */}
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <FileText size={13} />
                    <span>Riwayat Laporan ({selectedDetail.reports.length})</span>
                  </div>

                  <div className="space-y-2.5">
                    {selectedDetail.reports.map((rep) => (
                      <div
                        key={rep.id}
                        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-sky-700 dark:text-sky-400">
                            {rep.id}
                          </span>
                          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            {STATUS_LABELS[rep.status]?.label || rep.status}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {rep.title}
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>Kel. {rep.kelurahan}</span>
                          <span>·</span>
                          <span>{rep.createdAt}</span>
                          {rep.isAnonymous && (
                            <>
                              <span>·</span>
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                Mode Anonim
                              </span>
                            </>
                          )}
                        </div>
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDetail(null);
                              onOpenReport('pengaduan_semua', rep.id);
                            }}
                            className="text-[11px] font-bold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ExternalLink size={12} />
                            <span>Buka di Daftar Pengaduan</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
