import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import confetti from 'canvas-confetti';
import { 
  X, 
  Upload, 
  Camera, 
  AlertTriangle, 
  CheckCircle2, 
  Send, 
  ShieldAlert, 
  Image as ImageIcon,
  FileText,
  User,
  EyeOff,
  Trash2,
  Building2,
  Users,
  ShieldCheck,
  Info,
  FlipHorizontal,
  RefreshCw,
  AlertCircle,
  Check,
  Layers,
  Lightbulb,
  Copy,
  KeyRound,
  ExternalLink,
  Lock,
  MessageSquare,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { ReportItem, ReportCategory, KelurahanCiputat, ThemeAccent, ReportPhoto, IdentityMode } from '../types';
import { CATEGORY_LABELS, REPORT_CATEGORIES_HIERARCHY, STATUS_LABELS } from '../data/cigapConstants';
import { uploadReportPhoto, CreateReportPayload, CreateReportResponse } from '../utils/cigapApi';
import { formatWibNow } from '../utils/reportHelpers';
import { AntiFraudInfoModal } from './AntiFraudInfoModal';
import { CiputatLiveLocationPicker } from './CiputatLiveLocationPicker';
import { ReporterIdentitySection, VerifiedEmailState } from './ReporterIdentitySection';
import { getThemeColors } from '../utils/themeColors';
import {
  buildReportSubmissionWhatsAppMessage,
  generateReportSubmissionWhatsAppUrl,
  isPersistedTicketId,
} from '../utils/whatsappNotification';
import {
  CIPUTAT_DISTRICT_CENTER,
  detectKelurahanInPolygon,
  SERVICE_AREA_OUTSIDE_MESSAGE,
  validateCiputatCoordinate,
} from '../utils/ciputatGeo';

interface CreateReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitReport: (newReport: CreateReportPayload) => Promise<CreateReportResponse>;
  onTrackSubmittedReport?: (reportId: string) => void;
  initialCategory?: ReportCategory;
  initialSubtype?: string;
  elderlyMode?: boolean;
  accent?: ThemeAccent;
}

export const CreateReportModal: React.FC<CreateReportModalProps> = ({
  isOpen,
  onClose,
  onSubmitReport,
  onTrackSubmittedReport,
  initialCategory,
  initialSubtype,
  elderlyMode,
  accent = 'blue',
}) => {
  const themeColors = getThemeColors(accent);
  const [category, setCategory] = useState<ReportCategory>(initialCategory || 'infrastruktur_fasilitas');
  const [subtype, setSubtype] = useState<string>(initialSubtype || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [kelurahan, setKelurahan] = useState<KelurahanCiputat>(
    () =>
      detectKelurahanInPolygon(CIPUTAT_DISTRICT_CENTER.lat, CIPUTAT_DISTRICT_CENTER.lng) ||
      'Ciputat'
  );
  const [locationName, setLocationName] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [reporterPhone, setReporterPhone] = useState('');
  const [reporterEmail, setReporterEmail] = useState('');
  const [identityMode, setIdentityMode] = useState<IdentityMode>('identified');
  const [verifiedEmail, setVerifiedEmail] = useState<VerifiedEmailState | null>(null);
  
  // Multi-photo states (stored on backend /uploads/)
  const [photos, setPhotos] = useState<ReportPhoto[]>([]);
  const [photoMethod, setPhotoMethod] = useState<'file' | 'camera'>('file');
  const [isUploading, setIsUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Live Camera states
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [shutterFlash, setShutterFlash] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const submissionKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  const [isHonestyChecked, setIsHonestyChecked] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedReceipt, setSubmittedReceipt] = useState<{
    report: ReportItem;
    trackingToken?: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'ticket' | 'token' | 'whatsapp' | null>(null);
  const [showWhatsAppMessagePreview, setShowWhatsAppMessagePreview] = useState(false);
  const [isAntiFraudModalOpen, setIsAntiFraudModalOpen] = useState(false);
  const [isChangingCategory, setIsChangingCategory] = useState<boolean>(!initialCategory);
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lng: number }>({
    lat: CIPUTAT_DISTRICT_CENTER.lat,
    lng: CIPUTAT_DISTRICT_CENTER.lng,
  });

  const locationValidation = validateCiputatCoordinate(selectedCoords.lat, selectedCoords.lng);
  const isLocationOutsideServiceArea = locationValidation.status === 'outside';

  // Sync initialCategory & initialSubtype when modal opens or props change
  useEffect(() => {
    if (isOpen) {
      setSubmitError(null);
      setIsSubmitting(false);
      setSubmittedReceipt(null);
      setCopiedField(null);
      setShowWhatsAppMessagePreview(false);
      submissionKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      if (initialCategory) {
        setCategory(initialCategory);
        setIsChangingCategory(false);
      } else {
        setIsChangingCategory(true);
      }
      if (initialSubtype) {
        setSubtype(initialSubtype);
        const isOther = initialSubtype.includes('selain itu') || initialSubtype.toLowerCase().includes('lainnya');
        if (!isOther && (!title.trim() || title.includes(' di '))) {
          setTitle(`${initialSubtype} di `);
        }
      }
    }
  }, [isOpen, initialCategory, initialSubtype]);

  const getCategoryIcon = (id: ReportCategory) => {
    switch (id) {
      case 'infrastruktur_fasilitas':
      case 'jalan_rusak':
      case 'fasilitas_rusak':
        return Building2;
      case 'lingkungan':
      case 'sampah_menumpuk':
      case 'drainase_tersumbat':
        return Trash2;
      case 'pelayanan_publik':
        return Users;
      case 'ketertiban_keamanan':
        return ShieldAlert;
      case 'lampu_mati':
        return Lightbulb;
      default:
        return AlertTriangle;
    }
  };

  const handleSelectCategory = (catId: ReportCategory) => {
    setCategory(catId);
    setIsChangingCategory(false);
    const catData = REPORT_CATEGORIES_HIERARCHY.find((c) => c.id === catId);
    if (catData && (!subtype || !catData.subtypes.includes(subtype))) {
      setSubtype('');
    }
  };

  const handleSelectSubtype = (sub: string) => {
    setSubtype(sub);
    const isOther = sub.includes('selain itu') || sub.toLowerCase().includes('lainnya');
    if (isOther) {
      // Clear title if it was an auto-generated prefix
      const matchesAnySubtypePrefix = REPORT_CATEGORIES_HIERARCHY.some((c) =>
        c.subtypes.some((s) => title.startsWith(s))
      );
      if (matchesAnySubtypePrefix) {
        setTitle('');
      }
    } else {
      const matchesAnySubtypePrefix = REPORT_CATEGORIES_HIERARCHY.some((c) =>
        c.subtypes.some((s) => title.startsWith(s))
      );
      if (!title.trim() || matchesAnySubtypePrefix) {
        setTitle(`${sub} di `);
      }
    }
  };

  // Stop camera media tracks cleanly
  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (e) {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    setCameraLoading(false);
  }, []);

  // Cleanup on unmount or modal close
  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
    }
  }, [isOpen, stopCameraStream]);

  const handleCloseModal = () => {
    stopCameraStream();
    onClose();
  };

  const startCamera = async (facing: 'environment' | 'user' = facingMode) => {
    stopCameraStream();
    setCameraLoading(true);
    setCameraError(null);
    setIsCameraActive(true);

    try {
      if (!navigator?.mediaDevices?.getUserMedia) {
        throw new Error('NOT_SUPPORTED');
      }

      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.onloadedmetadata = () => {
          videoRef.current?.play().catch((e) => {
            console.warn('Video play error:', e);
          });
          setCameraLoading(false);
        };
      }
    } catch (err: any) {
      console.warn('Camera access error:', err);
      setCameraLoading(false);
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setCameraError('Izin akses kamera belum diberikan. Aktifkan izin kamera pada browser Anda, atau gunakan opsi Unggah File Foto.');
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        setCameraError('Kamera tidak terdeteksi pada perangkat ini. Silakan gunakan opsi unggah file foto dari galeri/penyimpanan.');
      } else {
        setCameraError('Tidak dapat membuka kamera langsung. Anda dapat menggunakan opsi "Unggah File Foto" dari galeri/penyimpanan.');
      }
    }
  };

  const toggleFacingMode = () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    startCamera(nextMode);
  };

  const capturePhoto = async () => {
    if (!videoRef.current) return;
    if (photos.length >= 5) {
      setPhotoError('Maksimal 5 foto bukti per laporan.');
      stopCameraStream();
      return;
    }
    
    // Trigger visual shutter flash
    setShutterFlash(true);
    setTimeout(() => setShutterFlash(false), 220);

    const video = videoRef.current;
    const canvas = canvasRef.current || document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (facingMode === 'user') {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      stopCameraStream();
      setIsUploading(true);
      setPhotoError(null);
      try {
        const uploaded = await uploadReportPhoto(
          dataUrl,
          'Foto langsung dari kamera pelapor',
          {
            originalFilename: 'kamera-pelapor.jpg',
            declaredMimeType: 'image/jpeg',
          }
        );
        setPhotos((prev) => [...prev, uploaded]);
      } catch (err) {
        setPhotoError(
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah foto kamera ke server. Pastikan ukuran foto tidak melebihi 3 MB.'
        );
      } finally {
        setIsUploading(false);
      }
    }
  };

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      processSelectedFile(file);
    });
    e.target.value = '';
  };

  const processSelectedFile = (file?: File) => {
    if (!file) return;

    if (photos.length >= 5) {
      setPhotoError('Maksimal 5 foto bukti per laporan.');
      return;
    }

    if (!file.type.startsWith('image/')) {
      setPhotoError('File yang dipilih harus berupa gambar (JPG, PNG, WEBP, dll).');
      return;
    }

    if (file.size === 0) {
      setPhotoError('File foto kosong atau rusak. Silakan pilih file gambar yang valid.');
      return;
    }

    if (file.size > 3 * 1024 * 1024) {
      setPhotoError(
        `Ukuran file foto terlalu besar (${(file.size / (1024 * 1024)).toFixed(
          2
        )} MB). Batas maksimal adalah 3 MB per foto agar aman diproses di server. Silakan kompres atau pilih foto yang lebih kecil.`
      );
      return;
    }

    setIsUploading(true);
    setPhotoError(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const dataUrl = reader.result as string;
      try {
        const uploaded = await uploadReportPhoto(dataUrl, undefined, {
          originalFilename: file.name,
          declaredMimeType: file.type || undefined,
        });
        setPhotos((prev) => [...prev.slice(0, 4), uploaded]);
      } catch (err) {
        setPhotoError(
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah foto bukti ke server. Silakan coba kembali.'
        );
      } finally {
        setIsUploading(false);
      }
    };
    reader.onerror = () => {
      setIsUploading(false);
      setPhotoError('Gagal memproses file foto. Silakan coba file lain.');
    };
    reader.readAsDataURL(file);
  };

  const handleUpdatePhotoCaption = (photoId: string, caption: string) => {
    setPhotos((prev) =>
      prev.map((p) => (p.id === photoId ? { ...p, caption } : p))
    );
  };

  const handleRemovePhoto = (photoId: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      Array.from(files).forEach((f) => processSelectedFile(f));
    }
  };

  const submitReportToServer = async () => {
    if (isSubmitting) return;

    if (!title.trim() || !locationName.trim()) {
      setPhotoError('Mohon lengkapi judul laporan dan lokasi kejadian di Ciputat.');
      return;
    }

    if (isLocationOutsideServiceArea) {
      setSubmitError(SERVICE_AREA_OUTSIDE_MESSAGE);
      return;
    }

    if (!isHonestyChecked) {
      setPhotoError('Mohon centang pernyataan komitmen kebenaran laporan sebelum mengirim.');
      return;
    }

    const finalPhotos = photos;
    const finalPrimaryPhoto = finalPhotos[0]?.url || '';

    const effectiveIsAnonymous =
      identityMode === 'anonymous_public' || identityMode === 'fully_anonymous';
    const trimmedPhone = identityMode === 'fully_anonymous' ? '' : reporterPhone.trim();
    const trimmedEmail = identityMode === 'fully_anonymous' ? '' : reporterEmail.trim().toLowerCase();
    const activeEmailVerificationGrant =
      verifiedEmail &&
      trimmedEmail &&
      verifiedEmail.emailInput.trim().toLowerCase() === trimmedEmail
        ? verifiedEmail.grant
        : undefined;

    const reportPayload: CreateReportPayload = {
      title: title.trim(),
      description:
        description.trim() ||
        `Laporan keluhan warga terkait masalah ${category.replace(/_/g, ' ')} (${subtype || 'Umum'}) di wilayah ${locationName}, Ciputat.`,
      category,
      subtype: subtype.trim() || undefined,
      kelurahan,
      locationName: locationName.trim(),
      coordinates: selectedCoords,
      reporterName:
        identityMode === 'fully_anonymous'
          ? 'Warga Anonim'
          : reporterName.trim() || (effectiveIsAnonymous ? 'Warga Anonim' : 'Warga Ciputat'),
      reporterPhone: trimmedPhone || undefined,
      isAnonymous: effectiveIsAnonymous,
      identityMode,
      reporterEmail: trimmedEmail || undefined,
      emailVerificationGrant: activeEmailVerificationGrant,
      photoUrl: finalPrimaryPhoto,
      photos: finalPhotos,
      honestyDeclared: isHonestyChecked,
      clientSubmissionKey: submissionKeyRef.current,
    };

    setIsSubmitting(true);
    setSubmitError(null);
    setPhotoError(null);

    try {
      const response = await onSubmitReport(reportPayload);

      // Confetti effect only after server confirms official report ID
      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#0284c7', '#38bdf8', '#f59e0b', '#1e3a8a'],
        });
      } catch {
        // ignore in environments without canvas
      }

      stopCameraStream();
      setSubmittedReceipt({
        report: response.report,
        trackingToken: response.trackingToken,
      });
      setPhotos([]);
      setTitle('');
      setDescription('');
      setLocationName('');
      setReporterName('');
      setReporterPhone('');
      setReporterEmail('');
      setIdentityMode('identified');
      setVerifiedEmail(null);
      setShowWhatsAppMessagePreview(false);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Server CIGAP tidak dapat dijangkau saat mengirim laporan.';
      setSubmitError(
        `${msg} Data formulir Anda tetap aman dan tidak hilang—silakan periksa koneksi lalu tekan "Coba Kirim Ulang".`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyText = async (value: string, field: 'ticket' | 'token' | 'whatsapp') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitReportToServer();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm overflow-y-auto">
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 15 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: 15 }}
        className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto sm:my-6 flex flex-col max-h-[92vh] sm:max-h-[88vh]"
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-6 bg-gradient-to-r from-slate-900 via-blue-900 to-sky-800 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="p-2.5 sm:p-3 rounded-2xl bg-white/20 backdrop-blur-md text-white border border-white/30 shrink-0">
              {submittedReceipt ? <CheckCircle2 size={22} className="sm:w-6 sm:h-6 text-emerald-300" /> : <Camera size={22} className="sm:w-6 sm:h-6" />}
            </div>
            <div>
              <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400/25 text-amber-300 border border-amber-400/40">
                {submittedReceipt ? 'Tiket Resmi Terbit' : 'Tanpa Perlu Login'}
              </span>
              <h2 className={`${elderlyMode ? 'text-xl sm:text-2xl' : 'text-base sm:text-xl'} font-bold text-white leading-tight`}>
                {submittedReceipt ? 'Laporan berhasil dikirim!' : 'Buat Laporan Pengaduan Baru'}
              </h2>
              <p className="text-[11px] sm:text-xs text-white/80 line-clamp-1">
                {submittedReceipt
                  ? 'Simpan nomor tiket dan token pelacakan rahasia Anda di bawah ini'
                  : 'Sampaikan masalah fasilitas lingkungan di Ciputat secara langsung'}
              </p>
            </div>
          </div>
          <button
            onClick={handleCloseModal}
            className="p-2 rounded-full bg-white/10 hover:bg-white/30 text-white transition-colors min-w-[36px] min-h-[36px] flex items-center justify-center shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Post-Submit Confirmation Screen (Guest Reporting Receipt + Secret Tracking Token) */}
        {submittedReceipt ? (
          <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-start gap-3">
              <CheckCircle2 size={22} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-emerald-900 dark:text-emerald-200">
                  Laporan berhasil dikirim!
                </h3>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                  Pengaduan Anda telah tercatat pada basis data Posko CiGap Kecamatan Ciputat. Gunakan nomor tiket atau token pelacakan rahasia untuk memantau perkembangan penanganan.
                </p>
              </div>
            </div>

            {/* Official Ticket ID & Secret Tracking Token */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Nomor Tiket Resmi
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg font-black font-mono text-slate-900 dark:text-white tracking-tight">
                    {submittedReceipt.report.id}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(submittedReceipt.report.id, 'ticket')}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'ticket' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                    <span>{copiedField === 'ticket' ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>

              {submittedReceipt.trackingToken && (
                <div className="p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1">
                    <KeyRound size={12} />
                    <span>Token Pelacakan Rahasia (Tampil 1x)</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-black font-mono text-amber-950 dark:text-amber-100 break-all">
                      {submittedReceipt.trackingToken}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(submittedReceipt.trackingToken!, 'token')}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedField === 'token' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                      <span>{copiedField === 'token' ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {submittedReceipt.trackingToken && (
              <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2">
                <Lock size={15} className="shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                <p className="leading-relaxed">
                  <strong>Penting:</strong> Salin atau tangkap layar <strong>Token Pelacakan Rahasia</strong> ini sekarang. Demi keamanan, token ini hanya ditampilkan satu kali dan tidak dikirim otomatis melalui pesan WhatsApp.
                </p>
              </div>
            )}

            {/* Report Summary */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="font-bold uppercase tracking-wider text-slate-400 text-[11px]">
                Ringkasan Laporan Tersimpan
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <span className="text-slate-500 block">Judul Laporan</span>
                  <span className="font-bold text-slate-900 dark:text-white">{submittedReceipt.report.title}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Kategori</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {CATEGORY_LABELS[submittedReceipt.report.category]?.label || submittedReceipt.report.category}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Tanggal & Waktu Kirim</span>
                  <span className="font-bold text-slate-900 dark:text-white">{submittedReceipt.report.createdAt}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Lokasi / Wilayah</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {submittedReceipt.report.locationName} (Kel. {submittedReceipt.report.kelurahan})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Status Laporan</span>
                  <span className="font-bold text-sky-700 dark:text-sky-400">
                    {STATUS_LABELS[submittedReceipt.report.status]?.label || submittedReceipt.report.status}
                  </span>
                </div>
              </div>
            </div>

            {/* Post-Submission Manual WhatsApp Confirmation Sharing (ONLY when persisted CPT ticket exists) */}
            {isPersistedTicketId(submittedReceipt.report.id) && (() => {
              const whatsappConfirmationText = buildReportSubmissionWhatsAppMessage(
                submittedReceipt.report
              );
              const whatsappShareUrl = generateReportSubmissionWhatsAppUrl(
                submittedReceipt.report
              );
              return (
                <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 rounded-xl bg-emerald-600 text-white shrink-0 mt-0.5">
                      <MessageSquare size={16} />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-xs sm:text-sm font-extrabold text-emerald-950 dark:text-emerald-100">
                        Bagikan Konfirmasi Laporan melalui WhatsApp
                      </h4>
                      <p className="text-[11px] text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">
                        Siapkan format pesan konfirmasi otomatis dari data laporan tersimpan (<strong>{submittedReceipt.report.id}</strong>) tanpa menyertakan email, nomor pribadi, OTP, ataupun token rahasia. WhatsApp / WhatsApp Web akan terbuka dengan teks terisi—<strong>periksa pesan terlebih dahulu lalu tekan tombol kirim sendiri</strong>.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowWhatsAppMessagePreview((prev) => !prev)}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <FileText size={13} />
                      <span>{showWhatsAppMessagePreview ? 'Sembunyikan Pesan' : 'Buat Pesan WhatsApp'}</span>
                      {showWhatsAppMessagePreview ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyText(whatsappConfirmationText, 'whatsapp')}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {copiedField === 'whatsapp' ? (
                        <Check size={13} className="text-emerald-600" />
                      ) : (
                        <Copy size={13} />
                      )}
                      <span>{copiedField === 'whatsapp' ? 'Pesan Tersalin' : 'Salin Pesan'}</span>
                    </button>

                    <a
                      href={whatsappShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm inline-flex items-center gap-1.5 transition-colors"
                    >
                      <MessageSquare size={14} />
                      <span>Bagikan melalui WhatsApp</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>

                  {showWhatsAppMessagePreview && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                        Pratinjau Pesan WhatsApp (Siap Kirim Manual)
                      </div>
                      <pre className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[11px] text-slate-800 dark:text-slate-200 whitespace-pre-wrap font-sans leading-relaxed max-h-56 overflow-y-auto">
                        {whatsappConfirmationText}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Next Actions */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-2.5 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleCloseModal}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = submittedReceipt.report.id;
                  handleCloseModal();
                  onTrackSubmittedReport?.(id);
                }}
                className={`w-full sm:w-auto px-6 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold ${themeColors.primaryBtn} text-white shadow-md inline-flex items-center justify-center gap-2 cursor-pointer`}
              >
                <ExternalLink size={15} />
                <span>Lacak Laporan Sekarang</span>
              </button>
            </div>
          </div>
        ) : (
        /* Form Container */
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1">
          {/* 1. Pilih Kategori Masalah (Supertype: Kategori Laporan) */}
          <div className="space-y-3 p-3.5 sm:p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
            {isChangingCategory ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <label className={`${elderlyMode ? 'text-base font-bold' : 'text-xs font-bold uppercase tracking-wider'} text-slate-800 dark:text-slate-200 flex items-center gap-1.5`}>
                    <AlertTriangle size={15} className={themeColors.textAccent} />
                    <span>1. Kategori Pengaduan</span>
                    <span className="text-rose-500 font-bold">*</span>
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pilih salah satu dari 4 kategori
                  </span>
                </div>

                {/* 4 Category Selection Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
                  {REPORT_CATEGORIES_HIERARCHY.map((cat) => {
                    const Icon = getCategoryIcon(cat.id);
                    const isSelected = category === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleSelectCategory(cat.id)}
                        className={`p-3 rounded-2xl border text-left flex flex-col gap-2 transition-all cursor-pointer ${
                          isSelected
                            ? `${themeColors.cardBorderActive} ${themeColors.subtleBg} ${themeColors.textAccent} shadow-sm ring-2 ring-sky-500/20`
                            : 'border-slate-200 dark:border-slate-800 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 bg-white/60 dark:bg-slate-900/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${isSelected ? `${themeColors.primaryBtn} text-white shadow-sm` : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'}`}>
                            <Icon size={16} />
                          </div>
                        </div>
                        <span className={`text-xs font-bold leading-tight ${elderlyMode ? 'text-sm' : ''}`}>
                          {cat.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (() => {
              const currentCatHierarchy = REPORT_CATEGORIES_HIERARCHY.find((c) => c.id === category);
              if (!currentCatHierarchy) return null;
              const CatIcon = getCategoryIcon(currentCatHierarchy.id);

              return (
                <div className="space-y-3">
                  {/* Category Confirmed Header - No Repetition */}
                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl ${currentCatHierarchy.color} flex items-center justify-center text-white shadow shrink-0`}>
                        <CatIcon size={20} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                          Kategori: {currentCatHierarchy.name}
                        </h3>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsChangingCategory(true)}
                      className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 px-3 py-1.5 rounded-xl border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 transition-colors shrink-0 cursor-pointer"
                    >
                      Ganti Kategori
                    </button>
                  </div>

                  {/* Immediate Subtype Selection */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Layers size={14} className={themeColors.textAccent} />
                        <span>Pilih Subtype Keluhan ({currentCatHierarchy.name}):</span>
                        <span className="text-rose-500 font-bold">*</span>
                      </span>
                      {subtype && (
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                          <Check size={12} /> Terpilih
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {currentCatHierarchy.subtypes.map((sub, idx) => {
                        const isSubSelected = subtype === sub;
                        const isOther = sub.includes('selain itu') || sub.toLowerCase().includes('lainnya');

                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleSelectSubtype(sub)}
                            className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                              isSubSelected
                                ? 'bg-sky-600 text-white border-sky-600 shadow-sm font-bold ring-2 ring-sky-400'
                                : isOther
                                ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                                : 'bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`w-5 h-5 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0 ${
                                isSubSelected ? 'bg-white text-sky-700' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
                              }`}>
                                {isOther ? '?' : idx + 1}
                              </span>
                              <span className="text-xs leading-snug line-clamp-2">{sub}</span>
                            </div>
                            {isSubSelected && <Check size={14} className="shrink-0 text-white" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* 2. Judul & Rincian Laporan */}
          <div className="space-y-3">
            <div>
              <label className={`${elderlyMode ? 'text-base font-bold' : 'text-xs font-bold uppercase tracking-wider'} text-slate-700 dark:text-slate-300 flex items-center gap-1.5 mb-1`}>
                <FileText size={15} className={themeColors.textAccent} />
                2. Judul Laporan *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Lubang Aspal Dalam 20cm di depan Pasar Ciputat"
                className={`w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white ${elderlyMode ? 'text-base' : 'text-sm'} focus:outline-none`}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-600 dark:text-slate-400 mb-1 block">
                Penjelasan Detail / Kondisi:
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ceritakan kondisi masalah, apakah mengganggu lalu lintas, membahayakan anak sekolah, atau berbau menyengat..."
                className={`w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white ${elderlyMode ? 'text-base' : 'text-sm'} focus:outline-none`}
              />
            </div>
          </div>

          {/* 3. Lampirkan Foto Bukti (Multi-Photo + Captions) */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <label className={`${elderlyMode ? 'text-base font-bold' : 'text-xs font-bold uppercase tracking-wider'} text-slate-700 dark:text-slate-300 flex items-center gap-1.5`}>
                <ImageIcon size={15} className={themeColors.textAccent} />
                <span>3. Foto Bukti Masalah di Lapangan (Maks. 5 Foto)</span>
              </label>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Opsional namun sangat membantu verifikasi petugas
              </span>
            </div>

            {/* Error Message Alert */}
            {photoError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <span className="flex-1 font-semibold">{photoError}</span>
              </div>
            )}

            {/* Uploaded Photos Grid + Caption Editor */}
            {photos.length > 0 && (
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 space-y-3">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 size={14} />
                    <span>{photos.length} Foto Bukti Terpasang & Tersimpan di Server</span>
                  </span>
                  <span className="text-[11px] text-slate-400">{photos.length}/5 foto</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {photos.map((photo, idx) => {
                    const vStatus = photo.validationStatus || photo.validation?.status;
                    const vSummary = photo.validation || photo.validationSummary;
                    const needsReview = vStatus === 'needs_review';
                    return (
                      <div
                        key={photo.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-2 relative"
                      >
                        <div className="relative h-36 rounded-xl overflow-hidden bg-slate-950 flex items-center justify-center">
                          <img
                            src={photo.url}
                            alt={photo.caption || `Foto bukti ${idx + 1}`}
                            className="w-full h-full object-contain"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-bold">
                            Foto #{idx + 1}
                          </span>
                          {vStatus && (
                            <span
                              title={vSummary?.userMessage || undefined}
                              className={`absolute bottom-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                needsReview
                                  ? 'bg-amber-600/95 text-white'
                                  : 'bg-emerald-600/95 text-white'
                              }`}
                            >
                              {needsReview ? 'Perlu Pemeriksaan Petugas' : 'Lolos Pemeriksaan Teknis'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(photo.id)}
                            className="absolute top-2 right-2 p-1.5 rounded-full bg-rose-600 text-white shadow hover:bg-rose-700 transition-colors cursor-pointer"
                            title="Hapus foto ini"
                          >
                            <X size={12} />
                          </button>
                        </div>

                        {needsReview && vSummary?.userMessage && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5">
                            {vSummary.userMessage}
                          </div>
                        )}

                        <input
                          type="text"
                          value={photo.caption || ''}
                          onChange={(e) => handleUpdatePhotoCaption(photo.id, e.target.value)}
                          placeholder="Keterangan foto (opsional, misal: Tampak dekat)..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Add More Photos (if < 5) */}
            {photos.length < 5 && (
              <div className="space-y-3">
                {/* Method selector tabs */}
                <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      stopCameraStream();
                      setPhotoMethod('file');
                    }}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                      photoMethod === 'file'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Upload size={14} />
                    <span>Unggah File / Galeri</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPhotoMethod('camera');
                      startCamera('environment');
                    }}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                      photoMethod === 'camera'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Camera size={14} />
                    <span>Kamera Langsung</span>
                  </button>
                </div>

                {/* Tab 1: File Upload / Drag & Drop */}
                {photoMethod === 'file' && (
                  <div
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={`border-2 border-dashed rounded-2xl p-5 text-center transition-all ${
                      isDragOver
                        ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40 scale-[0.99]'
                        : `border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 ${themeColors.hoverBorder}`
                    }`}
                  >
                    {isUploading ? (
                      <div className="py-6 space-y-2 text-center">
                        <RefreshCw size={24} className={`mx-auto animate-spin ${themeColors.textAccent}`} />
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          Sedang membaca & memproses file foto...
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className={`mx-auto w-12 h-12 rounded-2xl ${themeColors.badge} flex items-center justify-center shadow-inner`}>
                          <Upload size={22} />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                            Tarik & letakkan file foto di sini
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            atau pilih langsung dari memori ponsel / komputer Anda
                          </div>
                        </div>

                        <div className="flex items-center justify-center pt-1">
                          <label className={`px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer text-white shadow-md transition-all flex items-center gap-1.5 ${themeColors.primaryBtn}`}>
                            <Upload size={14} />
                            <span>Pilih File dari Perangkat</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={handleFileUpload}
                              className="hidden"
                              id="input-file-laporan"
                            />
                          </label>
                        </div>

                        <div className="text-[11px] text-slate-400 pt-1">
                          Format didukung: JPG, JPEG, PNG, WEBP, GIF (Maksimal 3 MB/foto, hingga 5 foto)
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 2: Live Camera Viewfinder */}
                {photoMethod === 'camera' && (
                  <div className="border-2 border-slate-300 dark:border-slate-700 rounded-2xl overflow-hidden bg-slate-900 text-white shadow-inner">
                    {isCameraActive ? (
                      <div className="relative w-full aspect-video sm:aspect-4/3 max-h-[340px] bg-black flex items-center justify-center overflow-hidden">
                        {/* Shutter visual flash overlay */}
                        {shutterFlash && (
                          <div className="absolute inset-0 z-30 bg-white/95 transition-opacity duration-200 pointer-events-none" />
                        )}

                        {/* Live Video Element */}
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />
                        <canvas ref={canvasRef} className="hidden" />

                        {/* Viewfinder UI Overlays */}
                        {/* Corner guides */}
                        <div className="absolute inset-4 pointer-events-none border-2 border-white/20 rounded-xl flex flex-col justify-between p-2">
                          <div className="flex justify-between">
                            <div className="w-5 h-5 border-t-2 border-l-2 border-sky-400 rounded-tl-sm" />
                            <div className="w-5 h-5 border-t-2 border-r-2 border-sky-400 rounded-tr-sm" />
                          </div>
                          <div className="flex justify-between">
                            <div className="w-5 h-5 border-b-2 border-l-2 border-sky-400 rounded-bl-sm" />
                            <div className="w-5 h-5 border-b-2 border-r-2 border-sky-400 rounded-br-sm" />
                          </div>
                        </div>

                        {/* Top bar controls */}
                        <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-20 pointer-events-auto">
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-red-600/90 text-white flex items-center gap-1.5 shadow-md backdrop-blur-md">
                            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                            Kamera Siaga Aktif
                          </span>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={toggleFacingMode}
                              className="px-2.5 py-1 rounded-xl bg-black/60 hover:bg-black/80 text-white text-[11px] font-bold border border-white/20 backdrop-blur-md flex items-center gap-1 transition-all"
                              title="Ganti kamera depan atau belakang"
                            >
                              <FlipHorizontal size={13} />
                              <span className="hidden sm:inline">Balik Kamera</span>
                            </button>
                            <button
                              type="button"
                              onClick={stopCameraStream}
                              className="p-1.5 rounded-xl bg-black/60 hover:bg-black/80 text-white border border-white/20 backdrop-blur-md transition-all"
                              title="Tutup kamera"
                            >
                              <X size={15} />
                            </button>
                          </div>
                        </div>

                        {/* Bottom Bar: Big Shutter Capture Button */}
                        <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-4 z-20 pointer-events-auto">
                          <motion.button
                            type="button"
                            whileHover={{ scale: 1.05 }}
                            whileTap={{ scale: 0.92 }}
                            onClick={capturePhoto}
                            className="px-6 py-2.5 rounded-full bg-gradient-to-r from-red-600 to-rose-600 text-white font-black text-sm shadow-xl flex items-center gap-2 border-2 border-white cursor-pointer hover:shadow-rose-500/50"
                          >
                            <div className="w-3.5 h-3.5 rounded-full bg-white" />
                            <span>Jepret Foto Bukti</span>
                          </motion.button>
                        </div>
                      </div>
                    ) : (
                      /* Camera is not active yet */
                      <div className="p-6 text-center space-y-4">
                        <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-900/60 border border-sky-400/40 text-sky-300 flex items-center justify-center">
                          <Camera size={28} />
                        </div>
                        <div className="space-y-1 max-w-md mx-auto">
                          <div className="text-sm font-bold text-white">
                            Ambil Foto Bukti Langsung di Lokasi
                          </div>
                          <p className="text-xs text-slate-300">
                            Arahkan kamera ke titik kerusakan jalan, lampu mati, tumpukan sampah, atau fasilitas terkait di Ciputat.
                          </p>
                        </div>

                        {cameraLoading && (
                          <div className="flex items-center justify-center gap-2 text-xs text-sky-400 font-semibold py-2">
                            <RefreshCw size={16} className="animate-spin" />
                            <span>Sedang menginisialisasi kamera perangkat...</span>
                          </div>
                        )}

                        {cameraError && (
                          <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-800 text-rose-200 text-xs text-left flex items-start gap-2 max-w-md mx-auto">
                            <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-400" />
                            <div className="space-y-1">
                              <span className="font-bold block">Pemberitahuan Kamera:</span>
                              <span>{cameraError}</span>
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-center pt-1">
                          <button
                            type="button"
                            onClick={() => startCamera('environment')}
                            className="px-6 py-2.5 rounded-xl text-xs font-bold bg-sky-500 hover:bg-sky-600 text-white shadow-lg flex items-center gap-2 transition-all cursor-pointer"
                          >
                            <Camera size={15} />
                            <span>Nyalakan Kamera Sekarang</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4. Titik Lokasi Kejadian di Ciputat (Real-Time Map & Live GPS) */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
            <CiputatLiveLocationPicker
              selectedCoords={selectedCoords}
              onCoordsChange={setSelectedCoords}
              kelurahan={kelurahan}
              onKelurahanChange={setKelurahan}
              locationName={locationName}
              onLocationNameChange={setLocationName}
              elderlyMode={elderlyMode}
              accent={accent}
            />
          </div>

          {/* 5. Identitas Pelapor (3 Mode Transparan + Verifikasi Email OTP) */}
          <ReporterIdentitySection
            identityMode={identityMode}
            onIdentityModeChange={setIdentityMode}
            reporterName={reporterName}
            onReporterNameChange={setReporterName}
            reporterPhone={reporterPhone}
            onReporterPhoneChange={setReporterPhone}
            reporterEmail={reporterEmail}
            onReporterEmailChange={setReporterEmail}
            verifiedEmail={verifiedEmail}
            onVerifiedEmailChange={setVerifiedEmail}
            elderlyMode={elderlyMode}
          />

          {/* 6. Pernyataan Pelapor */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-sky-600 shrink-0" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Pernyataan Pelapor
              </span>
              <span className="text-rose-500 text-xs font-bold">*</span>
            </div>

            <div className="flex items-start gap-2.5">
              <input
                type="checkbox"
                id="honesty-declaration"
                checked={isHonestyChecked}
                onChange={(e) => {
                  setIsHonestyChecked(e.target.checked);
                  if (e.target.checked && photoError?.includes('pernyataan komitmen')) {
                    setPhotoError(null);
                  }
                }}
                className="mt-0.5 rounded w-4 h-4 text-sky-600 focus:ring-sky-500 cursor-pointer shrink-0"
              />
              <label
                htmlFor="honesty-declaration"
                className="text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none leading-relaxed"
              >
                Saya menyatakan bahwa laporan ini adalah <strong>kejadian nyata di Ciputat</strong> dan bersedia mematuhi Perda Ketertiban Umum & UU ITE (Bebas Laporan Palsu / Hoaks).
              </label>
            </div>

            {!isHonestyChecked && (
              <div
                role="alert"
                className="text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5 pt-0.5"
              >
                <AlertCircle size={14} className="shrink-0" />
                <span>Mohon centang pernyataan komitmen kebenaran laporan sebelum mengirim.</span>
              </div>
            )}
          </div>

          {/* Submission Error Alert with Retry */}
          {submitError && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle size={18} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-rose-900 dark:text-rose-100">
                    Pengiriman Laporan Gagal
                  </div>
                  <p className="mt-0.5 leading-relaxed">{submitError}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void submitReportToServer()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
              >
                <RefreshCw size={14} className={isSubmitting ? 'animate-spin' : ''} />
                <span>Coba Kirim Ulang</span>
              </button>
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsAntiFraudModalOpen(true)}
              className={`text-xs ${themeColors.textAccent} hover:underline flex items-center justify-center sm:justify-start gap-1 font-semibold py-1`}
            >
              <Info size={13} />
              Bagaimana CiGap mencegah laporan palsu?
            </button>

            <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3 w-full sm:w-auto">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors text-center min-h-[44px] flex items-center justify-center"
              >
                Batal
              </button>
              <motion.button
                whileHover={{ scale: isSubmitting || isLocationOutsideServiceArea ? 1 : 1.03 }}
                whileTap={{ scale: isSubmitting || isLocationOutsideServiceArea ? 1 : 0.97 }}
                type="submit"
                disabled={!isHonestyChecked || isSubmitting || isLocationOutsideServiceArea}
                className={`w-full sm:w-auto px-6 py-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all min-h-[44px] ${
                  isHonestyChecked && !isSubmitting && !isLocationOutsideServiceArea
                    ? `${themeColors.primaryBtn} text-white shadow-lg cursor-pointer`
                    : 'bg-slate-300 dark:bg-slate-700 text-slate-500 cursor-not-allowed'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" />
                    <span>Mengirim ke Server CIGAP...</span>
                  </>
                ) : (
                  <>
                    <Send size={16} />
                    <span>Kirim Laporan ke Posko CiGap</span>
                  </>
                )}
              </motion.button>
            </div>
          </div>
        </form>
        )}
      </motion.div>

      {/* Modal Edukasi Anti-Fraud */}
      <AntiFraudInfoModal
        isOpen={isAntiFraudModalOpen}
        onClose={() => setIsAntiFraudModalOpen(false)}
        elderlyMode={elderlyMode}
      />
    </div>
  );
};
