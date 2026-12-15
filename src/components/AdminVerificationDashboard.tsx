import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Hammer,
  MapPin,
  User,
  UserCheck,
  Building,
  Upload,
  FileText,
  Send,
  Eye,
  EyeOff,
  ChevronRight,
  ShieldAlert,
  PhoneCall,
  HelpCircle,
  Edit3,
  Trash2,
  RotateCcw,
  Lock,
  Printer,
  Flag,
  History,
  Loader2,
  Link2,
  Unlink,
  Camera,
  AlertTriangle,
} from 'lucide-react';
import {
  ReportItem,
  ReportStatus,
  StaffSection,
  StaffUser,
  ThemeAccent,
  UrgencyLevel,
} from '../types';
import { CATEGORY_LABELS, STATUS_LABELS } from '../data/cigapConstants';
import { handleImageFallback } from '../utils/imageFallback';
import {
  uploadAdminPhoto,
  isAdminAuthError,
  revealReportContactOnServer,
  reviewReportRelation,
  ReportRelationAction,
} from '../utils/cigapApi';
import { hasStaffPermission, STAFF_ROLE_DEFINITIONS } from '../utils/rbac';
import { AntiFraudInfoModal } from './AntiFraudInfoModal';
import { EditReportModal } from './EditReportModal';
import { DeleteReportModal } from './DeleteReportModal';
import { DispositionLetterModal } from './DispositionLetterModal';
import { BeforeAfterComparison } from './BeforeAfterComparison';
import { ReportPhotoGallery } from './ReportPhotoGallery';
import { ReportEstimationCard } from './ReportEstimationCard';
import { generateAdminWhatsAppUrl } from '../utils/whatsappNotification';
import { verifyReportAuthenticity } from '../utils/fakeReportVerifier';
import { getThemeColors } from '../utils/themeColors';

export interface AdminStatusUpdateExtras {
  officerName?: string;
  assignedStaffId?: string | null;
  internalNote?: string;
  estimatedCompletionDate?: string;
  isDelayed?: boolean;
  delayReason?: string;
  rejectionReason?: string;
  urgency?: UrgencyLevel | null;
  priorityReason?: string;
}

interface AdminDashboardProps {
  reports: ReportItem[];
  currentStaff?: StaffUser;
  externalSectionFilter?: StaffSection;
  initialSelectedReportId?: string | null;
  assignableStaff?: StaffUser[];
  embeddedInPosko?: boolean;
  onUpdateStatus: (
    reportId: string,
    newStatus: ReportStatus,
    adminNote: string,
    assignedDept?: string,
    resolvedPhotoUrl?: string,
    extras?: AdminStatusUpdateExtras
  ) => void;
  onUpdateReport?: (report: ReportItem) => void;
  onDeleteReport?: (reportId: string, reason?: string) => void;
  onResetReports?: () => void;
  onRefreshReports?: () => void;
  onLockAdmin?: () => void;
  onAuthError?: (message?: string) => void;
  elderlyMode?: boolean;
  accent?: ThemeAccent;
}

function mapSectionToFilter(section?: StaffSection): string {
  switch (section) {
    case 'pengaduan_baru':
      return 'diterima';
    case 'pengaduan_verifikasi':
      return 'verifikasi_queue';
    case 'pengaduan_karantina':
      return 'hoaks';
    case 'penanganan_disposisi':
      return 'diteruskan_ke_dinas';
    case 'penanganan_proses':
      return 'tindak_lanjut';
    case 'penanganan_menunggu':
      return 'menunggu_tindak_lanjut';
    case 'penanganan_terlambat':
      return 'terlambat';
    case 'penanganan_selesai':
      return 'selesai';
    default:
      return 'all';
  }
}

export const AdminVerificationDashboard: React.FC<AdminDashboardProps> = ({
  reports,
  currentStaff,
  externalSectionFilter,
  initialSelectedReportId,
  assignableStaff = [],
  embeddedInPosko = false,
  onUpdateStatus,
  onUpdateReport,
  onDeleteReport,
  onResetReports,
  onRefreshReports,
  onLockAdmin,
  onAuthError,
  elderlyMode,
  accent = 'blue',
}) => {
  const themeColors = getThemeColors(accent);
  const effectiveRole = currentStaff?.role ?? 'SUPER_ADMIN';
  const canVerify = hasStaffPermission(effectiveRole, 'canVerify');
  const canQuarantine = hasStaffPermission(effectiveRole, 'canQuarantine');
  const canSetPriority = hasStaffPermission(effectiveRole, 'canSetPriority');
  const canAssignDept = hasStaffPermission(effectiveRole, 'canAssignDept');
  const canUploadFieldPhoto = hasStaffPermission(effectiveRole, 'canUploadFieldPhoto');
  const canEditReport = hasStaffPermission(effectiveRole, 'canEditReport');
  const canDeleteReport = hasStaffPermission(effectiveRole, 'canDeleteReport');
  const canResetData = hasStaffPermission(effectiveRole, 'canResetData');
  const canRevealPhone = hasStaffPermission(effectiveRole, 'canRevealPhone');

  const allowedTargetStatuses: ReportStatus[] =
    effectiveRole === 'VERIFIKATOR'
      ? ['diverifikasi', 'dalam_peninjauan', 'ditolak']
      : effectiveRole === 'PETUGAS_LAPANGAN'
      ? ['tindak_lanjut', 'menunggu_tindak_lanjut', 'selesai']
      : [
          'diterima',
          'diverifikasi',
          'dalam_peninjauan',
          'diteruskan_ke_dinas',
          'tindak_lanjut',
          'menunggu_tindak_lanjut',
          'selesai',
          'ditolak',
        ];

  const [selectedReportId, setSelectedReportId] = useState<string | null>(
    initialSelectedReportId ?? reports[0]?.id ?? null
  );
  const [targetStatus, setTargetStatus] = useState<ReportStatus>(allowedTargetStatuses[0]);
  const [adminNote, setAdminNote] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [assignedDept, setAssignedDept] = useState(
    'Dinas SDA, Bina Marga & Bina Konstruksi (DSDABMBK) Tangsel'
  );
  const [assignedStaffId, setAssignedStaffId] = useState<string>('');
  const [officerName, setOfficerName] = useState('');
  const [estimatedCompletionDate, setEstimatedCompletionDate] = useState('');
  const [isDelayed, setIsDelayed] = useState(false);
  const [delayReason, setDelayReason] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [targetPriority, setTargetPriority] = useState<UrgencyLevel | ''>(reports[0]?.urgency || '');
  const [priorityReason, setPriorityReason] = useState('');
  const [resolvedPhotoUrl, setResolvedPhotoUrl] = useState('');
  const [resolvedUploadError, setResolvedUploadError] = useState('');
  const [isUploadingResolvedPhoto, setIsUploadingResolvedPhoto] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>(
    mapSectionToFilter(externalSectionFilter)
  );
  const [successToast, setSuccessToast] = useState('');
  const [isAntiFraudModalOpen, setIsAntiFraudModalOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<'queue' | 'action'>('queue');
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDispositionModalOpen, setIsDispositionModalOpen] = useState(false);
  const [revealedPhoneMap, setRevealedPhoneMap] = useState<Record<string, string | null>>({});
  const [revealingPhone, setRevealingPhone] = useState(false);
  const [revealError, setRevealError] = useState('');
  const [relationBusyKey, setRelationBusyKey] = useState<string | null>(null);
  const [relationError, setRelationError] = useState('');
  const [relationReason, setRelationReason] = useState('');

  const syncFormWithReport = (r: ReportItem) => {
    const nextStatusMap: Record<ReportStatus, ReportStatus> = {
      diterima: 'diverifikasi',
      diverifikasi: 'dalam_peninjauan',
      dalam_peninjauan: 'diteruskan_ke_dinas',
      diteruskan_ke_dinas: 'tindak_lanjut',
      tindak_lanjut: 'selesai',
      menunggu_tindak_lanjut: 'tindak_lanjut',
      selesai: 'selesai',
      ditolak: 'ditolak',
    };
    const preferredNext = nextStatusMap[r.status] || 'diverifikasi';
    setTargetStatus(
      allowedTargetStatuses.includes(preferredNext)
        ? preferredNext
        : allowedTargetStatuses[0]
    );
    setAssignedDept(
      r.assignedDepartment || 'Dinas SDA, Bina Marga & Bina Konstruksi (DSDABMBK) Tangsel'
    );
    setAssignedStaffId(r.assignedStaffId || '');
    setOfficerName(r.officerName || '');
    setEstimatedCompletionDate(r.estimatedCompletionDate || '');
    setIsDelayed(Boolean(r.isDelayed));
    setDelayReason(r.delayReason || '');
    setRejectionReason(r.rejectionReason || '');
    setTargetPriority(r.urgency || '');
    setPriorityReason('');
    setResolvedPhotoUrl(r.resolvedPhotoUrl || '');
    setAdminNote('');
    setInternalNote('');
    setRevealError('');
  };

  useEffect(() => {
    if (externalSectionFilter) {
      setStatusFilter(mapSectionToFilter(externalSectionFilter));
    }
  }, [externalSectionFilter]);

  useEffect(() => {
    if (initialSelectedReportId) {
      setSelectedReportId(initialSelectedReportId);
      const found = reports.find((item) => item.id === initialSelectedReportId);
      if (found) {
        syncFormWithReport(found);
        setMobileTab('action');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSelectedReportId]);

  const filteredReports = reports.filter((r) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'hoaks') return r.verification?.isSuspectedFake || r.status === 'ditolak';
    if (statusFilter === 'verifikasi_queue') {
      return (
        r.status === 'diterima' ||
        r.status === 'diverifikasi' ||
        r.status === 'dalam_peninjauan'
      );
    }
    if (statusFilter === 'terlambat') {
      if (r.status === 'selesai' || r.status === 'ditolak') return false;
      if (r.isDelayed) return true;
      if (!r.estimatedCompletionDate) return false;
      const parsed = Date.parse(`${r.estimatedCompletionDate}T23:59:59+07:00`);
      return !Number.isNaN(parsed) && parsed < Date.now();
    }
    return r.status === statusFilter;
  });

  // Always keep activeReport strictly synchronized with the visible filtered queue
  const activeReport =
    filteredReports.find((r) => r.id === selectedReportId) || filteredReports[0] || null;
  const revealedPhone = activeReport ? revealedPhoneMap[activeReport.id] : undefined;

  useEffect(() => {
    if (!activeReport) {
      if (selectedReportId !== null) setSelectedReportId(null);
      return;
    }
    if (selectedReportId !== activeReport.id) {
      setSelectedReportId(activeReport.id);
      syncFormWithReport(activeReport);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeReport?.id, statusFilter]);

  const activeVerification = activeReport?.verification || (activeReport ? verifyReportAuthenticity({
    title: activeReport.title,
    description: activeReport.description,
    category: activeReport.category,
    kelurahan: activeReport.kelurahan,
    coordinates: activeReport.coordinates,
    photoUrl: activeReport.photoUrl,
    reporterPhone: activeReport.reporterPhone,
    isAnonymous: activeReport.isAnonymous,
    existingReports: reports.filter(item => item.id !== activeReport.id),
  }) : null);

  const handleRevealContact = async () => {
    if (!activeReport || !canRevealPhone) return;
    setRevealingPhone(true);
    setRevealError('');
    try {
      const res = await revealReportContactOnServer(
        activeReport.id,
        `Klarifikasi operasional laporan #${activeReport.id}`
      );
      setRevealedPhoneMap((prev) => ({
        ...prev,
        [activeReport.id]: res.reporterPhone,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuka nomor kontak pelapor.';
      setRevealError(msg);
      if (isAdminAuthError(err)) {
        onAuthError?.(msg);
      }
    } finally {
      setRevealingPhone(false);
    }
  };

  const handleReviewRelation = async (
    action: ReportRelationAction,
    relatedReportId: string,
    primaryReportId?: string
  ) => {
    if (!activeReport || !canVerify) return;
    const key = `${action}:${relatedReportId}:${primaryReportId || ''}`;
    setRelationBusyKey(key);
    setRelationError('');
    try {
      const result = await reviewReportRelation(activeReport.id, {
        action,
        relatedReportId,
        primaryReportId,
        reason: relationReason.trim() || undefined,
      });
      setRelationReason('');
      setSuccessToast(
        result.message ||
          `Relasi laporan #${activeReport.id} ↔ #${relatedReportId} berhasil diperbarui & dicatat di log audit.`
      );
      setTimeout(() => setSuccessToast(''), 4000);
      onRefreshReports?.();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal memperbarui relasi laporan terkait.';
      setRelationError(msg);
      if (isAdminAuthError(err)) {
        onAuthError?.(msg);
      }
    } finally {
      setRelationBusyKey(null);
    }
  };

  const handleApplyUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReport) return;

    if (targetStatus === 'ditolak' && !rejectionReason.trim() && !adminNote.trim()) {
      setSuccessToast('Mohon sertakan alasan penolakan yang jelas sebelum menolak laporan.');
      return;
    }

    const isInternalResolvedUrl = (url: string) =>
      url.startsWith('/api/media/') ||
      url.startsWith('/assets/images/') ||
      url.startsWith('/uploads/') ||
      url.startsWith('data:image/');

    const resolvedPhotoPayload = !canUploadFieldPhoto
      ? undefined
      : resolvedPhotoUrl === '' && activeReport.resolvedPhotoUrl
      ? ''
      : resolvedPhotoUrl && isInternalResolvedUrl(resolvedPhotoUrl)
      ? resolvedPhotoUrl
      : undefined;

    onUpdateStatus(
      activeReport.id,
      targetStatus,
      adminNote.trim() || `Status diperbarui menjadi ${STATUS_LABELS[targetStatus]?.label || targetStatus} oleh Petugas Posko CIGAP.`,
      canAssignDept ? assignedDept : undefined,
      resolvedPhotoPayload,
      {
        officerName: canAssignDept ? (officerName.trim() || undefined) : undefined,
        assignedStaffId: canAssignDept ? (assignedStaffId || null) : undefined,
        internalNote: internalNote.trim() || undefined,
        estimatedCompletionDate:
          canAssignDept || effectiveRole === 'PETUGAS_LAPANGAN'
            ? (estimatedCompletionDate || undefined)
            : undefined,
        isDelayed: canAssignDept || effectiveRole === 'PETUGAS_LAPANGAN' ? isDelayed : undefined,
        delayReason:
          canAssignDept || effectiveRole === 'PETUGAS_LAPANGAN'
            ? (delayReason.trim() || undefined)
            : undefined,
        rejectionReason: targetStatus === 'ditolak' ? (rejectionReason.trim() || adminNote.trim()) : undefined,
        urgency: canSetPriority ? (targetPriority === '' ? null : targetPriority) : undefined,
        priorityReason: canSetPriority ? (priorityReason.trim() || undefined) : undefined,
      }
    );

    setSuccessToast(
      `Laporan #${activeReport.id} diperbarui ke "${STATUS_LABELS[targetStatus]?.label || targetStatus}" & notifikasi in-app terkirim.`
    );
    setAdminNote('');
    setInternalNote('');
    setPriorityReason('');
    setTimeout(() => setSuccessToast(''), 4000);
  };

  const departmentsList = [
    'Dinas SDA, Bina Marga & Bina Konstruksi (DSDABMBK) Tangsel',
    'Dinas Lingkungan Hidup (DLH) Kota Tangsel',
    'Dinas Perhubungan (Dishub) Seksi PJU',
    'Satuan Polisi Pamong Praja (Satpol PP) Tangsel',
    'Dinas Kependudukan & Pencatatan Sipil (Disdukcapil)',
    'Badan Penanggulangan Bencana Daerah (BPBD) Tangsel',
  ];

  return (
    <div className="space-y-6">
      {/* Admin Mode Alert Header (hidden when embedded in dedicated CiGap Posko shell) */}
      {!embeddedInPosko && (
        <div className="bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 text-white rounded-3xl p-6 sm:p-7 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4 border border-purple-800/60">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-yellow-400 text-slate-950 flex items-center gap-1 shadow-sm">
                <ShieldCheck size={14} /> Portal Operasional Dinas &amp; Kecamatan
              </span>
              <span className="text-xs text-purple-200">
                Posko Siaga CIGAP Ciputat
              </span>
            </div>
            <h1 className={`${elderlyMode ? 'text-2xl sm:text-3xl' : 'text-xl sm:text-2xl'} font-black text-white`}>
              Verifikasi &amp; Penugasan Satgas Lapangan
            </h1>
            <p className="text-xs sm:text-sm text-purple-200">
              Dinas berwenang dapat memvalidasi laporan warga, menugaskan unit armada lapangan, dan mengunggah foto bukti penanganan selesai.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <div className="flex items-center justify-between sm:justify-start gap-2">
              <div className="bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/20 text-center flex-1 sm:flex-initial">
                <div className="text-lg font-black text-yellow-300">
                  {reports.filter((r) => r.status === 'diterima').length}
                </div>
                <div className="text-[10px] text-purple-200 uppercase font-semibold">Perlu Verifikasi</div>
              </div>
              <div className="bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/20 text-center flex-1 sm:flex-initial">
                <div className="text-lg font-black text-cyan-300">
                  {reports.filter((r) => r.status === 'tindak_lanjut').length}
                </div>
                <div className="text-[10px] text-purple-200 uppercase font-semibold">Sedang Dikerjakan</div>
              </div>
              <div className="bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/20 text-center flex-1 sm:flex-initial">
                <div className="text-lg font-black text-sky-300">
                  {reports.filter((r) => r.status === 'selesai').length}
                </div>
                <div className="text-[10px] text-purple-200 uppercase font-semibold">Telah Tuntas</div>
              </div>
            </div>

            {onLockAdmin && (
              <button
                type="button"
                onClick={onLockAdmin}
                className="px-3.5 py-2 rounded-2xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 hover:text-white border border-rose-500/40 text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm"
                title="Kunci Dasbor & Keluar ke Mode Warga"
              >
                <Lock size={13} />
                <span>Kunci / Keluar Admin</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Success Notification */}
      {successToast && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`p-4 rounded-2xl ${themeColors.solidBg} text-white font-bold text-xs sm:text-sm flex items-center justify-between shadow-lg`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 size={18} />
            <span>{successToast}</span>
          </div>
          <button onClick={() => setSuccessToast('')} className="text-white/80 hover:text-white">✕</button>
        </motion.div>
      )}

      {/* Mobile Tab Switcher for Admin (lg:hidden) */}
      <div className="lg:hidden flex rounded-2xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
        <button
          type="button"
          onClick={() => setMobileTab('queue')}
          className={`flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all min-h-[40px] ${
            mobileTab === 'queue'
              ? `bg-white dark:bg-slate-900 ${themeColors.textAccent} shadow-xs`
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <FileText size={14} />
          <span>Antrean Laporan ({filteredReports.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('action')}
          className={`flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all min-h-[40px] ${
            mobileTab === 'action'
              ? `bg-white dark:bg-slate-900 ${themeColors.textAccent} shadow-xs`
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Hammer size={14} />
          <span>Panel Validasi {activeReport ? `(#${activeReport.id})` : ''}</span>
        </button>
      </div>

      {/* Main Grid: Queue on left, Action Panel on right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Side: Verification Queue */}
        <div className={`lg:col-span-5 space-y-3 ${mobileTab === 'action' ? 'hidden lg:block' : 'block'}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold uppercase text-slate-500">Antrean Keluhan:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                <option value="all">Semua Status</option>
                <option value="diterima">Laporan Diterima (Baru)</option>
                <option value="verifikasi_queue">Antrean Verifikasi &amp; Peninjauan</option>
                <option value="diverifikasi">Sedang Diverifikasi</option>
                <option value="dalam_peninjauan">Dalam Peninjauan</option>
                <option value="diteruskan_ke_dinas">Disposisi Dinas</option>
                <option value="tindak_lanjut">Dalam Penanganan</option>
                <option value="menunggu_tindak_lanjut">Menunggu Tindak Lanjut</option>
                <option value="terlambat">Terlambat / Perpanjangan</option>
                <option value="selesai">Selesai</option>
                <option value="hoaks">Karantina / Ditolak</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 font-semibold">
                Total: {filteredReports.length}
              </span>
            </div>
          </div>

          <div className="space-y-2.5 max-h-[650px] overflow-y-auto pr-1">
            {filteredReports.map((r) => {
              const isSelected = activeReport?.id === r.id;
              const statusInfo = STATUS_LABELS[r.status];
              const isSuspected = r.verification?.isSuspectedFake || r.status === 'ditolak';
              const trustScore = r.verification?.trustScore;

              return (
                <div
                  key={r.id}
                  onClick={() => {
                    setSelectedReportId(r.id);
                    setMobileTab('action');
                    syncFormWithReport(r);
                  }}
                  className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                    isSelected
                      ? `${themeColors.cardBorderActive} ${themeColors.subtleBg} shadow-md ring-2 ring-opacity-20`
                      : isSuspected
                      ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-900/60 hover:border-rose-400'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className={`font-mono text-xs font-bold ${themeColors.textAccent}`}>
                        #{r.id}
                      </span>
                      {trustScore !== undefined && (
                        <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-md border ${
                          trustScore >= 80
                            ? themeColors.badge
                            : trustScore >= 50
                            ? 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border-amber-200'
                            : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border-rose-300'
                        }`}>
                          {trustScore}% Trust
                        </span>
                      )}
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${
                        r.urgency === 'darurat'
                          ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                          : r.urgency === 'tinggi'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : r.urgency === 'sedang'
                          ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                          : r.urgency === 'rendah'
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          : 'bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                      }`}>
                        {r.urgency ? `Prioritas: ${r.urgency.toUpperCase()}` : 'Belum Ada Prioritas'}
                      </span>
                    </div>
                    <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${statusInfo?.badgeClass || 'bg-slate-100'}`}>
                      {statusInfo?.label || r.status}
                    </span>
                  </div>

                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white mt-1 line-clamp-1">
                    {r.title}
                  </h4>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-1 truncate">
                    <MapPin size={11} className="text-rose-500 shrink-0" />
                    {r.locationName}
                  </p>

                  <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">{r.createdAt}</span>
                    <span className={`font-semibold ${themeColors.textAccent} flex items-center gap-0.5`}>
                      Kelola <ChevronRight size={12} />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Side: Admin Action Form */}
        <div className={`lg:col-span-7 ${mobileTab === 'queue' ? 'hidden lg:block' : 'block'}`}>
          {/* Back button for mobile */}
          <div className="lg:hidden mb-3">
            <button
              type="button"
              onClick={() => setMobileTab('queue')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 transition-colors"
            >
              <span>← Kembali ke Daftar Antrean</span>
            </button>
          </div>

          {activeReport ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 sm:p-7 space-y-5">
              {/* Selected Report Header with CRUD Actions */}
              <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-mono font-black ${themeColors.textAccent} ${themeColors.subtleBg} px-2.5 py-1 rounded-lg`}>
                      #{activeReport.id}
                    </span>
                    <span className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                      activeReport.urgency === 'darurat'
                        ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                        : activeReport.urgency === 'tinggi'
                        ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        : activeReport.urgency === 'sedang'
                        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                        : activeReport.urgency === 'rendah'
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    }`}>
                      {activeReport.urgency
                        ? `Prioritas Penanganan: ${activeReport.urgency.toUpperCase()}`
                        : 'Prioritas: Belum Ditentukan Petugas'}
                    </span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                      Status Laporan: {STATUS_LABELS[activeReport.status]?.label || activeReport.status}
                    </span>
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Pelapor:{' '}
                      {activeReport.identityMode === 'fully_anonymous'
                        ? 'Warga Anonim (Tanpa Identitas)'
                        : activeReport.identityMode === 'anonymous_public' || activeReport.isAnonymous
                        ? 'Warga Anonim (Identitas Dirahasiakan dari Publik)'
                        : `${activeReport.reporterName} (Lapor dengan Identitas)`}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
                        activeReport.contactVerificationStatus === 'email_otp_verified' ||
                        activeReport.contactVerificationStatus === 'whatsapp_otp_verified'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : activeReport.hasReporterPhone
                          ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {activeReport.contactVerificationStatus === 'email_otp_verified'
                        ? 'Email Terverifikasi OTP'
                        : activeReport.contactVerificationStatus === 'whatsapp_otp_verified'
                        ? 'Kontak Terverifikasi (Historis)'
                        : activeReport.hasReporterPhone
                        ? 'Kontak Telepon Tercatat'
                        : 'Tanpa Kontak Telepon'}
                    </span>
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white mt-1.5">
                    {activeReport.title}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Lokasi: {activeReport.locationName}, Kelurahan {activeReport.kelurahan}
                  </p>
                </div>

                {/* Admin Action Buttons (Role-Gated CRUD, WhatsApp, Disposisi) */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {revealedPhone && (
                    <a
                      href={generateAdminWhatsAppUrl({
                        ...activeReport,
                        reporterPhone: revealedPhone,
                      })}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                      title="Buka WhatsApp Web untuk mengabari pelapor"
                    >
                      <PhoneCall size={13} />
                      <span>Hubungi WA Pelapor</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsDispositionModalOpen(true)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 transition-colors"
                    title="Cetak Berita Acara & Lembar Disposisi Pemerintahan"
                  >
                    <Printer size={13} />
                    <span>Cetak Disposisi</span>
                  </button>

                  {onUpdateReport && canEditReport && (
                    <button
                      type="button"
                      onClick={() => setIsEditModalOpen(true)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 transition-colors"
                      title="Ubah rincian pengaduan ini"
                    >
                      <Edit3 size={13} className={themeColors.textAccent} />
                      <span>Edit</span>
                    </button>
                  )}

                  {onDeleteReport && canDeleteReport && (
                    <button
                      type="button"
                      onClick={() => setIsDeleteModalOpen(true)}
                      className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-bold text-xs flex items-center gap-1.5 border border-rose-200 dark:border-rose-900/60 transition-colors"
                      title="Hapus aduan ini"
                    >
                      <Trash2 size={13} />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Photo Evidence Preview (Sebelum / Sesudah Komparasi + Multi-foto Pelapor) */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 uppercase">
                  Dokumentasi Foto Bukti Pelapor:
                </label>
                {activeReport.resolvedPhotoUrl && activeReport.photoUrl ? (
                  <BeforeAfterComparison
                    beforeUrl={activeReport.photoUrl}
                    afterUrl={activeReport.resolvedPhotoUrl}
                    category={activeReport.category}
                    title={activeReport.title}
                    accent={accent}
                    elderlyMode={elderlyMode}
                  />
                ) : (
                  <ReportPhotoGallery report={activeReport} compact />
                )}
              </div>

              {/* Estimasi Saat Ini */}
              <ReportEstimationCard report={activeReport} />

              {/* Anti-Fake Report Verification & Integrity Audit Card */}
              {activeVerification && (
                <div className={`p-4 rounded-2xl border space-y-3 ${
                  activeVerification.isSuspectedFake
                    ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-300 dark:border-rose-900/60'
                    : activeVerification.trustScore >= 80
                    ? `${themeColors.subtleBg} ${themeColors.borderAccent}`
                    : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-900/60'
                }`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`p-2 rounded-xl text-white ${
                        activeVerification.isSuspectedFake
                          ? 'bg-rose-600'
                          : activeVerification.trustScore >= 80
                          ? themeColors.solidBg
                          : 'bg-amber-600'
                      }`}>
                        {activeVerification.isSuspectedFake ? <ShieldAlert size={18} /> : <ShieldCheck size={18} />}
                      </div>
                      <div>
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight">
                          Audit Integritas & Anti-Laporan Palsu CIGAP
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          {activeVerification.isSuspectedFake
                            ? 'PERINGATAN: Sistem mendeteksi anomali tinggi pada laporan ini'
                            : 'Analisis otomatis geofencing GPS, anti-spam, dan rekam jejak bukti'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 rounded-xl text-xs font-black border ${
                        activeVerification.isSuspectedFake
                          ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/60 dark:text-rose-200'
                          : activeVerification.trustScore >= 80
                          ? themeColors.badge
                          : 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/60 dark:text-amber-200'
                      }`}>
                        Trust Index: {activeVerification.trustScore}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsAntiFraudModalOpen(true)}
                        className={`p-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-500 ${themeColors.hoverText} border border-slate-200 dark:border-slate-700 transition-colors`}
                        title="Pelajari SOP Pencegahan Laporan Palsu"
                      >
                        <HelpCircle size={15} />
                      </button>
                    </div>
                  </div>

                  {/* 5 Layer Micro-Audit Badges */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">1. Geofencing GPS</span>
                      <span className={`font-bold flex items-center gap-1 ${activeVerification.checks.gpsRadiusValid ? themeColors.textAccent : 'text-rose-600'}`}>
                        {activeVerification.checks.gpsRadiusValid ? '✓ Sesuai Batas Ciputat' : '✗ Di Luar Wilayah Ciputat'}
                      </span>
                    </div>

                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">2. Validasi Teknis Foto</span>
                      <span className={`font-bold flex items-center gap-1 ${activeVerification.checks.photoAuthenticity ? themeColors.textAccent : 'text-amber-600'}`}>
                        {activeVerification.checks.photoAuthenticity ? '✓ Valid Secara Teknis' : '⚠ Perlu Pemeriksaan Petugas'}
                      </span>
                    </div>

                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">3. Deteksi Spam Teks</span>
                      <span className={`font-bold flex items-center gap-1 ${activeVerification.checks.antiSpamScore >= 60 ? themeColors.textAccent : 'text-rose-600'}`}>
                        {activeVerification.checks.antiSpamScore >= 60 ? '✓ Bebas Spam' : '✗ Terindikasi Kata Acak'}
                      </span>
                    </div>

                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">4. Klaster Duplikasi</span>
                      <span className={`font-bold flex items-center gap-1 ${activeVerification.checks.duplicateClusterRisk === 'rendah' ? themeColors.textAccent : 'text-amber-600'}`}>
                        {activeVerification.checks.duplicateClusterRisk === 'rendah' ? '✓ Unik / Tunggal' : '⚠ Klaster Laporan Mirip'}
                      </span>
                    </div>

                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 col-span-2 sm:col-span-2">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">
                        5. Kontak &amp; Akuntabilitas Pelapor
                      </span>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-700 dark:text-slate-300">
                          {activeReport.isAnonymous
                            ? 'Anonim (Identitas publik disembunyikan)'
                            : activeReport.reporterName}
                          {activeReport.hasReporterPhone && (
                            <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                              • {revealedPhone ? revealedPhone : (activeReport.reporterPhoneMasked || 'Tersamar')}
                            </span>
                          )}
                        </span>
                        {activeReport.hasReporterPhone && canRevealPhone && (
                          revealedPhone ? (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedPhoneMap((prev) => {
                                  const next = { ...prev };
                                  delete next[activeReport.id];
                                  return next;
                                })
                              }
                              className="px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                            >
                              <EyeOff size={11} />
                              Sembunyikan
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleRevealContact}
                              disabled={revealingPhone}
                              className="px-2 py-0.5 rounded-lg bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-[10px] font-bold inline-flex items-center gap-1"
                              title="Buka nomor telepon pelapor (tercatat di log audit)"
                            >
                              {revealingPhone ? <Loader2 size={11} className="animate-spin" /> : <Eye size={11} />}
                              Buka Kontak (Teraudit)
                            </button>
                          )
                        )}
                      </div>
                      {revealError && (
                        <div className="text-[10px] text-rose-600 font-semibold">{revealError}</div>
                      )}
                    </div>
                  </div>

                  {/* Detected Reasons */}
                  {activeVerification.reasons.length > 0 && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-white/70 dark:bg-slate-900/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-200 block">Catatan Diagnostik Sistem:</span>
                      <ul className="list-disc list-inside space-y-0.5">
                        {activeVerification.reasons.map((rs, idx) => (
                          <li key={idx}>{rs}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Quick Audit Action Buttons (Role-Gated) */}
                  {(canVerify || canQuarantine || revealedPhone) && (
                    <div className="pt-1 flex flex-wrap items-center gap-2">
                      {canVerify && (
                        <button
                          type="button"
                          onClick={() => {
                            setTargetStatus('diverifikasi');
                            setAdminNote('Laporan lolos audit integritas lapangan oleh Satgas CIGAP. Dinyatakan valid untuk ditindaklanjuti.');
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold ${themeColors.primaryBtn} text-white flex items-center gap-1.5 transition-colors shadow-sm`}
                        >
                          <CheckCircle2 size={14} />
                          Loloskan &amp; Nyatakan Valid
                        </button>
                      )}

                      {canQuarantine && (
                        <button
                          type="button"
                          onClick={() => {
                            setTargetStatus('ditolak');
                            setAdminNote('Ditolak: Terindikasi laporan palsu / tidak valid berdasarkan verifikasi koordinat lapangan dan SOP anti-hoaks Pemkot Tangsel.');
                          }}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1.5 transition-colors shadow-sm"
                        >
                          <XCircle size={14} />
                          Tolak (Karantina Laporan Palsu)
                        </button>
                      )}

                      {revealedPhone && (
                        <a
                          href={`https://wa.me/${revealedPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Halo ${activeReport.reporterName}, kami dari Posko Siaga CIGAP Ciputat ingin konfirmasi laporan #${activeReport.id} terkait ${activeReport.title}.`)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 transition-colors shadow-sm"
                        >
                          <PhoneCall size={14} />
                          Klarifikasi via WhatsApp
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Modul A: Ringkasan Validasi Teknis Foto Bukti */}
              {(activeReport.photoValidationSummary ||
                (activeReport.photos && activeReport.photos.some((p) => p.validationSummary || p.validationStatus))) && (
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Camera size={16} className={themeColors.textAccent} />
                      <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        Pemeriksaan Teknis Foto Bukti (Backend)
                      </h3>
                    </div>
                    {activeReport.photoValidationSummary && (
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${
                          activeReport.photoValidationSummary.status === 'valid'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : activeReport.photoValidationSummary.status === 'needs_review'
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                        }`}
                      >
                        {activeReport.photoValidationSummary.status === 'valid'
                          ? 'Lolos Pemeriksaan Teknis'
                          : activeReport.photoValidationSummary.status === 'needs_review'
                          ? 'Perlu Pemeriksaan Petugas'
                          : 'Ditolak Validasi Teknis'}
                      </span>
                    )}
                  </div>

                  {activeReport.photoValidationSummary && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <span className="text-[10px] text-slate-400 uppercase block font-bold">Format MIME</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {activeReport.photoValidationSummary.detectedMime || '—'}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <span className="text-[10px] text-slate-400 uppercase block font-bold">Dimensi</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {activeReport.photoValidationSummary.width && activeReport.photoValidationSummary.height
                            ? `${activeReport.photoValidationSummary.width}×${activeReport.photoValidationSummary.height} px`
                            : '—'}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <span className="text-[10px] text-slate-400 uppercase block font-bold">Ukuran</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {typeof activeReport.photoValidationSummary.sizeBytes === 'number'
                            ? `${Math.max(1, Math.round(activeReport.photoValidationSummary.sizeBytes / 1024))} KB`
                            : '—'}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <span className="text-[10px] text-slate-400 uppercase block font-bold">Status Metadata</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {activeReport.photoValidationSummary.exifStatus === 'present'
                            ? 'EXIF/GPS dibersihkan'
                            : activeReport.photoValidationSummary.exifStatus === 'incomplete'
                            ? 'EXIF parsial (aman)'
                            : 'Tanpa EXIF (valid)'}
                        </span>
                      </div>
                    </div>
                  )}

                  {activeReport.photoValidationSummary?.userMessage && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {activeReport.photoValidationSummary.userMessage} — Catatan: pemeriksaan teknis memastikan struktur berkas gambar valid, bukan bukti keaslian kejadian di lapangan.
                    </p>
                  )}
                </div>
              )}

              {/* Modul B: Smart Duplicate Detection & Manajemen Relasi Laporan */}
              {(activeReport.duplicateAnalysis ||
                activeReport.reportRelation ||
                (activeReport.supportingReportCount ?? 0) > 0 ||
                activeReport.primaryReportId) && (
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Link2 size={16} className={themeColors.textAccent} />
                      <div>
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                          Deteksi Laporan Serupa &amp; Relasi Tiket (Radius {activeReport.duplicateAnalysis?.radiusMeters || 250} m)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Tiket warga tetap terpisah secara permanen; petugas dapat menetapkan laporan utama &amp; pendukung.
                        </p>
                      </div>
                    </div>
                    {activeReport.duplicateAnalysis && (
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-black border uppercase ${
                          activeReport.duplicateAnalysis.overallRisk === 'high'
                            ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                            : activeReport.duplicateAnalysis.overallRisk === 'medium'
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        }`}
                      >
                        Risiko Duplikasi: {activeReport.duplicateAnalysis.overallRisk} ({activeReport.duplicateAnalysis.topScore}%)
                      </span>
                    )}
                  </div>

                  {/* Active Relation Status Banner */}
                  {(activeReport.reportRelation ||
                    (activeReport.supportingReportCount ?? 0) > 0 ||
                    activeReport.primaryReportId) && (
                    <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-900 dark:text-white">
                        <span>
                          {activeReport.primaryReportId
                            ? `Terhubung sebagai Laporan Pendukung dari #${activeReport.primaryReportId}`
                            : (activeReport.supportingReportCount ?? 0) > 0
                            ? `Laporan Utama dengan ${activeReport.supportingReportCount} Laporan Pendukung Terkonfirmasi`
                            : activeReport.reportRelation?.relationStatus === 'related_pending'
                            ? 'Ditandai Terkait (Menunggu Konfirmasi Utama/Pendukung)'
                            : activeReport.reportRelation?.relationStatus === 'not_duplicate'
                            ? 'Ditandai Bukan Duplikat oleh Petugas'
                            : 'Status Relasi Aktif'}
                        </span>
                        {activeReport.reportRelation?.relationUpdatedBy && (
                          <span className="text-[10px] font-normal text-slate-500">
                            Oleh: {activeReport.reportRelation.relationUpdatedBy}
                          </span>
                        )}
                      </div>
                      {activeReport.reportRelation?.supportingReportIds &&
                        activeReport.reportRelation.supportingReportIds.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            <span>Tiket pendukung:</span>
                            {activeReport.reportRelation.supportingReportIds.map((sid) => (
                              <button
                                key={sid}
                                type="button"
                                onClick={() => {
                                  const match = reports.find((item) => item.id === sid);
                                  if (match) {
                                    setSelectedReportId(match.id);
                                    syncFormWithReport(match);
                                  }
                                }}
                                className="px-2 py-0.5 rounded-md font-mono font-bold bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:underline"
                              >
                                #{sid}
                              </button>
                            ))}
                          </div>
                        )}
                      {activeReport.reportRelation?.relationReason && (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          Catatan relasi: {activeReport.reportRelation.relationReason}
                        </div>
                      )}
                    </div>
                  )}

                  {relationError && (
                    <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                      <AlertTriangle size={14} />
                      <span>{relationError}</span>
                    </div>
                  )}

                  {activeReport.duplicateAnalysis && activeReport.duplicateAnalysis.candidates.length > 0 ? (
                    <div className="space-y-2.5">
                      {canVerify && (
                        <input
                          type="text"
                          value={relationReason}
                          onChange={(e) => setRelationReason(e.target.value)}
                          placeholder="Catatan alasan petugas untuk relasi / bukan duplikat (opsional)..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                        />
                      )}

                      {activeReport.duplicateAnalysis.candidates.map((cand) => {
                        const isLinkedPair =
                          cand.reviewStatus === 'confirmed_related' ||
                          activeReport.primaryReportId === cand.candidateReportId ||
                          Boolean(
                            activeReport.reportRelation?.supportingReportIds?.includes(
                              cand.candidateReportId
                            )
                          );

                        return (
                          <div
                            key={cand.candidateReportId}
                            className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-2"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const match = reports.find(
                                        (item) => item.id === cand.candidateReportId
                                      );
                                      if (match) {
                                        setSelectedReportId(match.id);
                                        syncFormWithReport(match);
                                      }
                                    }}
                                    className={`font-mono text-xs font-bold ${themeColors.textAccent} hover:underline`}
                                  >
                                    #{cand.candidateReportId}
                                  </button>
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                                    {cand.distanceMeters} m
                                  </span>
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                                    {CATEGORY_LABELS[cand.candidateCategory]?.label || cand.candidateCategory}
                                  </span>
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                      cand.riskLevel === 'high'
                                        ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300'
                                        : cand.riskLevel === 'medium'
                                        ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300'
                                    }`}
                                  >
                                    {cand.riskLevel.toUpperCase()} ({cand.similarityScore}%)
                                  </span>
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    {cand.reviewStatus === 'confirmed_related'
                                      ? 'Terkait'
                                      : cand.reviewStatus === 'not_duplicate'
                                      ? 'Bukan Duplikat'
                                      : cand.reviewStatus === 'unlinked'
                                      ? 'Relasi Dibatalkan'
                                      : 'Menunggu Tinjauan'}
                                  </span>
                                </div>
                                <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                                  {cand.candidateTitle}
                                </div>
                              </div>
                              <span className="text-[10px] text-slate-400">
                                {cand.candidateCreatedAt}
                              </span>
                            </div>

                            {cand.matchReasons.length > 0 && (
                              <ul className="list-disc list-inside text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                                {cand.matchReasons.map((reason, idx) => (
                                  <li key={idx}>{reason}</li>
                                ))}
                              </ul>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                              <span>
                                Judul: {cand.indicators.titleSimilarity}% • Deskripsi: {cand.indicators.descriptionSimilarity}%
                              </span>
                              {cand.indicators.sharedFacilityKeywords.length > 0 && (
                                <span>
                                  • Kata kunci: {cand.indicators.sharedFacilityKeywords.join(', ')}
                                </span>
                              )}
                            </div>

                            {canVerify && (
                              <div className="pt-1 flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={relationBusyKey !== null}
                                  onClick={() =>
                                    handleReviewRelation('mark_related', cand.candidateReportId)
                                  }
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 disabled:opacity-50"
                                >
                                  Tandai Terkait
                                </button>
                                <button
                                  type="button"
                                  disabled={relationBusyKey !== null}
                                  onClick={() =>
                                    handleReviewRelation(
                                      'confirm_supporting',
                                      cand.candidateReportId,
                                      activeReport.id
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 disabled:opacity-50"
                                >
                                  Jadikan Utama (#{activeReport.id})
                                </button>
                                <button
                                  type="button"
                                  disabled={relationBusyKey !== null}
                                  onClick={() =>
                                    handleReviewRelation(
                                      'confirm_supporting',
                                      cand.candidateReportId,
                                      cand.candidateReportId
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 disabled:opacity-50"
                                >
                                  Jadikan Pendukung (#{cand.candidateReportId} Utama)
                                </button>
                                <button
                                  type="button"
                                  disabled={relationBusyKey !== null}
                                  onClick={() =>
                                    handleReviewRelation(
                                      'mark_not_duplicate',
                                      cand.candidateReportId
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 disabled:opacity-50"
                                >
                                  Bukan Duplikat
                                </button>
                                {isLinkedPair && (
                                  <button
                                    type="button"
                                    disabled={relationBusyKey !== null}
                                    onClick={() =>
                                      handleReviewRelation(
                                        'unlink_relation',
                                        cand.candidateReportId
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 inline-flex items-center gap-1 disabled:opacity-50"
                                  >
                                    <Unlink size={11} />
                                    Batalkan Relasi
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Tidak ditemukan kandidat laporan serupa dalam radius {activeReport.duplicateAnalysis?.radiusMeters || 250} m.
                    </div>
                  )}
                </div>
              )}

              {/* Action Form */}
              <form onSubmit={handleApplyUpdate} className="space-y-4 pt-2">
                {/* 1. Pilih Status Baru (Disaring sesuai Hak Akses Role) */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <ShieldCheck size={14} className={themeColors.textAccent} />
                      Pembaruan Status Penanganan:
                    </label>
                    <span className="text-[10px] text-slate-500">
                      Role aktif: <strong>{STAFF_ROLE_DEFINITIONS[effectiveRole].label}</strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {allowedTargetStatuses.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setTargetStatus(st)}
                        className={`p-2 rounded-xl text-[11px] font-bold border transition-all text-center cursor-pointer ${
                          targetStatus === st
                            ? st === 'selesai'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                              : st === 'ditolak'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                              : `${themeColors.solidBg} text-white shadow-sm`
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {STATUS_LABELS[st]?.label || st}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Alasan Penolakan (Jika Ditolak) */}
                {targetStatus === 'ditolak' && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-1.5">
                    <label className="text-xs font-bold text-rose-800 dark:text-rose-300 block">
                      Alasan Penolakan Resmi (Wajib diisi):
                    </label>
                    <input
                      type="text"
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="Contoh: Lokasi berada di luar wilayah Kecamatan Ciputat / laporan duplikat..."
                      className="w-full px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-xs"
                    />
                  </div>
                )}

                {/* 1b. Penetapan Prioritas Penanganan (Admin Posko / Super Admin) */}
                {canSetPriority && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Flag size={14} className={themeColors.textAccent} />
                        <span>Penetapan Prioritas Penanganan (Wewenang Petugas):</span>
                      </label>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Berdasarkan kategori, isi laporan, lokasi &amp; hasil verifikasi
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {(
                        [
                          { value: '', label: 'Belum Ditentukan' },
                          { value: 'rendah', label: 'Rendah' },
                          { value: 'sedang', label: 'Sedang' },
                          { value: 'tinggi', label: 'Tinggi' },
                          { value: 'darurat', label: 'Darurat' },
                        ] as { value: UrgencyLevel | ''; label: string }[]
                      ).map((opt) => {
                        const isSelected = targetPriority === opt.value;
                        return (
                          <button
                            key={opt.value || 'none'}
                            type="button"
                            onClick={() => setTargetPriority(opt.value)}
                            className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all text-center cursor-pointer ${
                              isSelected
                                ? opt.value === 'darurat'
                                  ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                  : opt.value === 'tinggi'
                                  ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                                  : opt.value === ''
                                  ? 'bg-slate-700 text-white border-slate-700 shadow-sm'
                                  : `${themeColors.solidBg} text-white border-transparent shadow-sm`
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {targetPriority !== (activeReport.urgency || '') && (
                      <input
                        type="text"
                        value={priorityReason}
                        onChange={(e) => setPriorityReason(e.target.value)}
                        placeholder="Dasar / alasan penetapan prioritas (opsional, misal: dekat sekolah & rawan kecelakaan)..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    )}

                    {activeReport.priorityHistory && activeReport.priorityHistory.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1.5">
                        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                          <History size={12} className={themeColors.textAccent} />
                          <span>Riwayat Perubahan Prioritas ({activeReport.priorityHistory.length})</span>
                        </div>
                        <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                          {[...activeReport.priorityHistory].reverse().map((entry) => (
                            <div
                              key={entry.id}
                              className="text-[11px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col gap-0.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {(entry.previousPriority ? entry.previousPriority.toUpperCase() : 'BELUM DITENTUKAN')} → {(entry.newPriority ? entry.newPriority.toUpperCase() : 'BELUM DITENTUKAN')}
                                </span>
                                <span className="text-[10px] text-slate-400">{entry.timestamp}</span>
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                Oleh: {entry.actor}{entry.reason ? ` • Alasan: ${entry.reason}` : ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 2. Disposisi Internal Dinas & Penugasan Petugas Lapangan */}
                {canAssignDept && (
                  <div className="space-y-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                          <Building size={14} className={themeColors.textAccent} />
                          Disposisi Internal Dinas / Satgas:
                        </label>
                        <select
                          value={assignedDept}
                          onChange={(e) => setAssignedDept(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold"
                        >
                          {departmentsList.map((dept, i) => (
                            <option key={i} value={dept}>
                              {dept}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                          <UserCheck size={14} className={themeColors.textAccent} />
                          Tugaskan Akun Petugas Lapangan:
                        </label>
                        <select
                          value={assignedStaffId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAssignedStaffId(val);
                            const matched = assignableStaff.find((st) => st.id === val);
                            if (matched) {
                              setOfficerName(matched.fullName);
                            }
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold"
                        >
                          <option value="">— Belum ditugaskan ke akun spesifik —</option>
                          {assignableStaff.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.fullName} (@{st.username} • {STAFF_ROLE_DEFINITIONS[st.role].shortLabel})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <User size={14} className={themeColors.textAccent} />
                        Nama Koordinator / Regu Lapangan (Opsional):
                      </label>
                      <input
                        type="text"
                        value={officerName}
                        onChange={(e) => setOfficerName(e.target.value)}
                        placeholder="Contoh: Budi Santoso (Koordinator Regu 2)"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
                      />
                    </div>
                  </div>
                )}

                {/* 2b. Penetapan / Pembaruan Estimasi Penyelesaian */}
                {(canAssignDept || effectiveRole === 'PETUGAS_LAPANGAN') && (
                  <div className="p-3.5 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/80 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <Clock size={14} className="text-sky-600" />
                          <span>Estimasi Tanggal Penyelesaian:</span>
                        </label>
                        <input
                          type="date"
                          value={estimatedCompletionDate}
                          onChange={(e) => setEstimatedCompletionDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                        />
                      </div>

                      <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 cursor-pointer text-xs font-bold text-amber-800 dark:text-amber-300">
                        <input
                          type="checkbox"
                          checked={isDelayed}
                          onChange={(e) => setIsDelayed(e.target.checked)}
                          className="w-4 h-4 rounded text-amber-600"
                        />
                        <span>Butuh Waktu Tambahan (Perpanjangan Estimasi)</span>
                      </label>
                    </div>

                    {isDelayed && (
                      <input
                        type="text"
                        value={delayReason}
                        onChange={(e) => setDelayReason(e.target.value)}
                        placeholder="Alasan penyesuaian estimasi (misal: menunggu material aspal / cuaca hujan deras)..."
                        className="w-full px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    )}
                  </div>
                )}

                {/* 3. Catatan Publik (Tampil di Pelacakan Warga) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <FileText size={14} className={themeColors.textAccent} />
                    Catatan Publik (Tampil di Halaman Pelacakan Warga):
                  </label>
                  <textarea
                    rows={2}
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder="Contoh: Tim satgas jalan telah membawa material aspal hotmix dan stamper. Estimasi pengerjaan 4 jam."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
                  />
                </div>

                {/* 3b. Catatan Internal Petugas (Privat — Tidak Pernah Tampil di Publik) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <Lock size={13} />
                    Catatan Internal Posko (Hanya Petugas — Tidak Tampil ke Warga):
                  </label>
                  {activeReport.internalNotes && (
                    <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-900 dark:text-amber-200 whitespace-pre-line">
                      <span className="font-bold block mb-0.5">Riwayat Catatan Internal:</span>
                      {activeReport.internalNotes}
                    </div>
                  )}
                  <textarea
                    rows={2}
                    value={internalNote}
                    onChange={(e) => setInternalNote(e.target.value)}
                    placeholder="Opsional: koordinasi regu, kebutuhan alat berat, atau catatan verifikasi internal..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/30 dark:bg-slate-800 text-xs sm:text-sm"
                  />
                </div>

                {/* 4. Foto Hasil Perbaikan (Jika Selesai & Diizinkan Role) */}
                {targetStatus === 'selesai' && canUploadFieldPhoto && (
                  <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        <Upload size={14} />
                        Bukti Foto Hasil Penyelesaian (Sesudah):
                      </div>
                      {resolvedPhotoUrl && (
                        <button
                          type="button"
                          onClick={() => setResolvedPhotoUrl('')}
                          className="text-[10px] text-rose-600 hover:underline font-bold"
                        >
                          Hapus Foto
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      <label className="w-full px-3.5 py-2.5 rounded-xl border border-dashed border-emerald-400 dark:border-emerald-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 font-semibold flex items-center justify-center gap-2 cursor-pointer hover:bg-emerald-50/70 dark:hover:bg-emerald-950/40 transition-colors">
                        <Upload size={14} className="text-emerald-600" />
                        <span>
                          {isUploadingResolvedPhoto
                            ? 'Mengunggah Foto ke Penyimpanan Internal...'
                            : resolvedPhotoUrl
                            ? 'Ganti Foto Hasil dari Perangkat'
                            : 'Unggah Foto Hasil Perbaikan dari Perangkat'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={isUploadingResolvedPhoto}
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              if (!file.type.startsWith('image/')) {
                                setResolvedUploadError('File yang dipilih harus berupa gambar (JPG, PNG, WEBP, atau GIF).');
                                return;
                              }
                              if (file.size === 0) {
                                setResolvedUploadError('File foto kosong atau rusak. Silakan pilih foto yang valid.');
                                return;
                              }
                              if (file.size > 3 * 1024 * 1024) {
                                setResolvedUploadError(
                                  `Ukuran foto hasil terlalu besar (${(file.size / (1024 * 1024)).toFixed(
                                    2
                                  )} MB). Batas maksimal adalah 3 MB per foto agar aman diproses di server.`
                                );
                                return;
                              }
                              setResolvedUploadError('');
                              setIsUploadingResolvedPhoto(true);
                              const reader = new FileReader();
                              reader.onload = async () => {
                                if (typeof reader.result === 'string') {
                                  try {
                                    const uploaded = await uploadAdminPhoto(
                                      reader.result,
                                      'Bukti penyelesaian petugas',
                                      activeReport.id,
                                      {
                                        originalFilename: file.name,
                                        declaredMimeType: file.type || undefined,
                                      }
                                    );
                                    setResolvedPhotoUrl(uploaded.url);
                                  } catch (err) {
                                    const msg =
                                      err instanceof Error
                                        ? err.message
                                        : 'Gagal mengunggah foto hasil ke server.';
                                    setResolvedUploadError(msg);
                                    if (isAdminAuthError(err)) {
                                      onAuthError?.(msg);
                                    }
                                  } finally {
                                    setIsUploadingResolvedPhoto(false);
                                  }
                                } else {
                                  setIsUploadingResolvedPhoto(false);
                                }
                              };
                              reader.onerror = () => {
                                setResolvedUploadError('Gagal membaca file gambar dari perangkat.');
                                setIsUploadingResolvedPhoto(false);
                              };
                              reader.readAsDataURL(file);
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 leading-relaxed">
                        Unggah foto dokumentasi lapangan asli (JPG/PNG/WEBP/GIF, maks. 3 MB). Foto disimpan ke penyimpanan internal CiGap dan otomatis tampil pada perbandingan Sebelum & Sesudah di Mode Warga.
                      </p>
                    </div>

                    {resolvedUploadError && (
                      <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                        {resolvedUploadError}
                      </p>
                    )}

                    {resolvedPhotoUrl &&
                      !(
                        resolvedPhotoUrl.startsWith('/api/media/') ||
                        resolvedPhotoUrl.startsWith('/assets/images/') ||
                        resolvedPhotoUrl.startsWith('/uploads/')
                      ) && (
                        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 font-medium">
                          Foto hasil saat ini memakai tautan eksternal sehingga tidak ditampilkan di Mode Warga demi keamanan. Unggah foto dokumentasi asli dari perangkat melalui tombol di atas agar tampil untuk warga.
                        </div>
                      )}

                    {resolvedPhotoUrl && (
                      <div className="relative rounded-xl overflow-hidden h-28 w-full border border-emerald-300 dark:border-emerald-700 bg-slate-100">
                        <img
                          src={resolvedPhotoUrl}
                          alt="Pratinjau Hasil"
                          className="w-full h-full object-cover"
                          onError={(e) => handleImageFallback(e, activeReport.category, 'HASIL PERBAIKAN')}
                        />
                        <div className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-emerald-600 text-white">
                          ✓ Pratinjau Foto Sesudah
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Submit button */}
                <div className="pt-2 flex justify-end">
                  <motion.button
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.97 }}
                    type="submit"
                    className={`px-6 py-3 rounded-2xl text-xs sm:text-sm font-extrabold ${themeColors.primaryBtn} text-white shadow-lg flex items-center gap-2 transition-all`}
                  >
                    <Send size={15} />
                    <span>Simpan Pembaruan & Kirim Notifikasi Warga</span>
                  </motion.button>
                </div>
              </form>
            </div>
          ) : (
            <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 text-slate-500">
              Pilih laporan di antrean untuk melakukan verifikasi.
            </div>
          )}
        </div>
      </div>

      {/* Modal Edukasi & Audit Anti-Laporan Palsu */}
      <AntiFraudInfoModal
        isOpen={isAntiFraudModalOpen}
        onClose={() => setIsAntiFraudModalOpen(false)}
        elderlyMode={elderlyMode}
      />

      {/* Modal Edit Laporan */}
      <EditReportModal
        isOpen={isEditModalOpen}
        report={activeReport}
        onClose={() => setIsEditModalOpen(false)}
        onSaveReport={(updated) => {
          if (onUpdateReport) {
            onUpdateReport(updated);
          }
        }}
        onAuthError={onAuthError}
        accent={accent}
        elderlyMode={elderlyMode}
      />

      {/* Modal Hapus Laporan */}
      <DeleteReportModal
        isOpen={isDeleteModalOpen}
        report={activeReport}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirmDelete={(reportId, reason) => {
          if (onDeleteReport) {
            onDeleteReport(reportId, reason);
            const remaining = reports.filter((r) => r.id !== reportId);
            setSelectedReportId(remaining[0]?.id || null);
          }
        }}
        accent={accent}
        elderlyMode={elderlyMode}
      />

      {/* Modal Cetak Berita Acara Disposisi Resmi */}
      <DispositionLetterModal
        isOpen={isDispositionModalOpen}
        report={activeReport}
        onClose={() => setIsDispositionModalOpen(false)}
        accent={accent}
      />
    </div>
  );
};
