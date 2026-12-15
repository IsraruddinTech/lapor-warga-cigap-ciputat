export type ReportCategory =
  | 'infrastruktur_fasilitas'
  | 'lingkungan'
  | 'pelayanan_publik'
  | 'ketertiban_keamanan'
  | 'jalan_rusak'
  | 'lampu_mati'
  | 'sampah_menumpuk'
  | 'drainase_tersumbat'
  | 'fasilitas_rusak';

export type ReportStatus =
  | 'diterima'
  | 'diverifikasi'
  | 'dalam_peninjauan'
  | 'diteruskan_ke_dinas'
  | 'tindak_lanjut'
  | 'menunggu_tindak_lanjut'
  | 'selesai'
  | 'ditolak';

export type UrgencyLevel = 'rendah' | 'sedang' | 'tinggi' | 'darurat';

export type KelurahanCiputat =
  | 'Ciputat'
  | 'Cipayung'
  | 'Serua'
  | 'Serua Indah'
  | 'Sawah Baru'
  | 'Sawah'
  | 'Jombang';

export type PhotoValidationStatus = 'valid' | 'needs_review' | 'invalid';

export interface ReportPhotoValidationSummary {
  status: PhotoValidationStatus;
  detectedMime?: string | null;
  width?: number | null;
  height?: number | null;
  sizeBytes?: number;
  exifStatus?: 'absent' | 'incomplete' | 'present';
  reasons?: string[];
  userMessage?: string;
  checkedAt?: string;
}

export interface ReportPhoto {
  id: string;
  url: string;
  caption?: string;
  uploadedAt?: string;
  validationStatus?: PhotoValidationStatus;
  validationSummary?: ReportPhotoValidationSummary;
  validation?: ReportPhotoValidationSummary;
}

export interface PriorityHistoryEntry {
  id: string;
  previousPriority?: UrgencyLevel;
  newPriority?: UrgencyLevel;
  reason?: string;
  actor: string;
  timestamp: string;
  createdAtIso?: string;
}

export interface ReportTimelineStep {
  id: string;
  status: ReportStatus;
  title: string;
  description: string;
  timestamp: string;
  createdAtIso?: string;
  actor: string; // e.g. "Sistem CIGAP", "Dinas PUPR Tangsel", "Tim Reaksi Cepat DLH"
  photoUrl?: string;
}

export interface ReportNotification {
  id: string;
  reportId: string;
  reportTitle: string;
  status: ReportStatus;
  title: string;
  message: string;
  timestamp: string;
  createdAtIso: string;
  isRead: boolean;
  type?: 'status_update' | 'delay' | 'created' | 'resolved';
}

export interface UserFeedback {
  rating: number; // 1 - 5
  comment: string;
  createdAt: string;
  civicName: string;
  upvotes: number;
}

export type DuplicateRiskLevel = 'low' | 'medium' | 'high';
export type DuplicateCandidateReviewStatus =
  | 'pending'
  | 'confirmed_related'
  | 'not_duplicate'
  | 'unlinked';

export interface DuplicateCandidateInfo {
  candidateReportId: string;
  candidateTitle: string;
  candidateCategory: ReportCategory;
  candidateSubtype?: string;
  candidateStatus: ReportStatus;
  candidateCreatedAt: string;
  candidateCreatedAtIso?: string;
  distanceMeters: number;
  similarityScore: number; // 0 to 100
  riskLevel: DuplicateRiskLevel;
  matchReasons: string[];
  indicators: {
    withinRadius250m: boolean;
    distanceScore: number;
    categoryMatch: boolean;
    categoryFamilyMatch: boolean;
    subtypeMatch: boolean;
    titleSimilarity: number;
    descriptionSimilarity: number;
    sharedFacilityKeywords: string[];
    timeDeltaHours: number | null;
    candidateCompleted: boolean;
  };
  checkedAt: string;
  reviewStatus: DuplicateCandidateReviewStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface DuplicateAnalysisResult {
  overallRisk: DuplicateRiskLevel;
  topScore: number;
  radiusMeters: number;
  checkedAt: string;
  candidates: DuplicateCandidateInfo[];
}

export interface ReportRelationInfo {
  relationRole: 'primary' | 'supporting' | null;
  primaryReportId?: string | null;
  supportingReportIds: string[];
  relationStatus: 'none' | 'related_pending' | 'confirmed_supporting' | 'not_duplicate';
  relationUpdatedAt?: string;
  relationUpdatedBy?: string;
  relationReason?: string;
}

export interface FakeReportVerification {
  trustScore: number; // 0 to 100
  isSuspectedFake: boolean;
  verdict: 'valid' | 'perlu_tinjauan' | 'terindikasi_palsu';
  reasons: string[];
  checks: {
    gpsRadiusValid: boolean; // Device / report coords within Ciputat boundary
    photoAuthenticity: boolean; // Technical & structural check (never claims real-world authenticity)
    antiSpamScore: number; // 0-100 (content quality, no gibberish/spam)
    contactVerified: boolean; // Valid phone number format or verified anonymous
    duplicateClusterRisk: 'rendah' | 'sedang' | 'tinggi'; // Cluster proximity check
  };
  duplicateClusterReportId?: string;
  reviewedByAdmin?: boolean;
  fraudAction?: 'lolos' | 'minta_klarifikasi' | 'ditolak_hoaks';
  rejectionReason?: string;
}

export interface PublicReportPhoto {
  id: string;
  url: string;
  caption?: string;
  uploadedAt: string;
}

export interface PublicReportTimelineStep {
  id: string;
  status: ReportStatus;
  title: string;
  description: string;
  timestamp: string;
  createdAtIso?: string;
  actor: string;
  photoUrl?: string;
}

/**
 * Strictly allowlisted public report contract returned by GET /api/reports,
 * GET /api/reports/:id, and SSE GET /api/events.
 */
export interface PublicReportItem {
  id: string;
  title: string;
  description: string;
  category: ReportCategory;
  subtype?: string;
  status: ReportStatus;
  urgency?: UrgencyLevel;
  kelurahan: KelurahanCiputat;
  locationName: string;
  coordinates: {
    lat: number;
    lng: number;
  };
  isAnonymous: boolean;
  reporterDisplayName: string;
  assignedDepartment?: string;
  publicStatusNote?: string;
  photoUrl: string;
  photos: PublicReportPhoto[];
  resolvedPhotoUrl?: string;
  estimatedCompletion?: string;
  estimatedCompletionDate?: string;
  estimatedUpdatedAt?: string;
  isDelayed?: boolean;
  delayReason?: string;
  timeline: PublicReportTimelineStep[];
  feedback?: UserFeedback;
  upvotes: number;
  hasSupported?: boolean;
  supportingReportCount?: number;
  primaryReportId?: string;
  createdAt: string;
  createdAtIso?: string;
  updatedAt?: string;
}

/**
 * Strictly allowlisted citizen tracking contract returned by GET /api/tracking/lookup
 * after ticket + secret tracking token verification.
 */
export interface TrackingReportItem extends PublicReportItem {
  publicRejectionSummary?: string;
}

export interface ReportItem {
  id: string; // e.g. "CPT-2026-081"
  title: string;
  description: string;
  category: ReportCategory;
  subtype?: string;
  status: ReportStatus;
  urgency?: UrgencyLevel;
  priorityUpdatedAt?: string;
  priorityAssignedBy?: string;
  priorityHistory?: PriorityHistoryEntry[];
  kelurahan: KelurahanCiputat;
  locationName: string; // e.g. "Jl. Ir. H. Juanda No. 45, depan Polsek Ciputat"
  coordinates: {
    lat: number;
    lng: number;
  };
  reporterName?: string; // Staff/internal record name (not emitted in public allowlist)
  reporterDisplayName?: string; // Public-safe display name ("Warga Anonim" when anonymous)
  reporterPhone?: string;
  reporterPhoneMasked?: string;
  hasReporterPhone?: boolean;
  reporterId?: string | null;
  isAnonymous: boolean;
  identityMode?: IdentityMode;
  contactVerificationStatus?: ContactVerificationStatus;
  contactVerifiedAt?: string;
  whatsappUpdatesConsent?: boolean;
  whatsappUpdatesConsentAt?: string;
  submissionSource?: string;
  hasTrackingToken?: boolean;
  photoUrl: string; // Primary photo URL (empty string if no photo attached)
  photos?: ReportPhoto[]; // Multiple reporter evidence photos
  resolvedPhotoUrl?: string;
  createdAt: string;
  createdAtIso?: string;
  updatedAt?: string;
  estimatedCompletion?: string;
  estimatedCompletionDate?: string; // ISO YYYY-MM-DD set by officer/admin
  estimatedUpdatedAt?: string;
  isDelayed?: boolean;
  delayReason?: string;
  rejectionReason?: string;
  publicRejectionSummary?: string; // Safe rejection summary for verified tracking lookup
  assignedDepartment?: string;
  assignedStaffId?: string;
  assignedStaffName?: string;
  officerName?: string; // Staff operational coordinator name (not emitted in public allowlist)
  publicStatusNote?: string; // Public-facing status progress note
  adminNotes?: string; // Staff operational field alias (never emitted in public allowlist)
  internalNotes?: string; // Internal officer/audit notes (never exposed publicly)
  timeline: ReportTimelineStep[];
  feedback?: UserFeedback;
  upvotes: number;
  hasSupported?: boolean;
  verification?: FakeReportVerification;
  photoValidationSummary?: ReportPhotoValidationSummary;
  duplicateAnalysis?: DuplicateAnalysisResult;
  reportRelation?: ReportRelationInfo;
  supportingReportCount?: number;
  primaryReportId?: string;
}

export type StaffReportItem = ReportItem;

export type StaffRole =
  | 'SUPER_ADMIN'
  | 'ADMIN_POSKO'
  | 'VERIFIKATOR'
  | 'PETUGAS_LAPANGAN';

export type StaffSection =
  | 'dashboard'
  | 'pengaduan_semua'
  | 'pengaduan_baru'
  | 'pengaduan_verifikasi'
  | 'pengaduan_karantina'
  | 'penanganan_disposisi'
  | 'penanganan_proses'
  | 'penanganan_menunggu'
  | 'penanganan_terlambat'
  | 'penanganan_selesai'
  | 'pelapor_daftar'
  | 'pelapor_riwayat'
  | 'peta'
  | 'statistik'
  | 'notifikasi'
  | 'admin_petugas'
  | 'admin_role'
  | 'admin_audit'
  | 'admin_pengaturan';

export interface StaffUser {
  id: string;
  username: string;
  fullName: string;
  role: StaffRole;
  department?: string;
  isActive: boolean;
  isPinSession?: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export type IdentityMode = 'identified' | 'anonymous_public' | 'fully_anonymous';

export type ContactVerificationStatus =
  | 'none'
  | 'unverified'
  | 'email_otp_verified'
  | 'whatsapp_otp_verified'; // Retained for read-only historical records

export interface CitizenReporterSummary {
  id_pelapor: string;
  nama_pelapor: string;
  is_anonymous_profile: boolean;
  no_telepon_masked: string | null;
  has_phone: boolean;
  phone_verified_at: string | null;
  contact_verification_status: ContactVerificationStatus;
  jumlah_laporan: number;
  laporan_terakhir_id: string | null;
  laporan_terakhir_judul: string | null;
  laporan_terakhir_at: string | null;
  laporan_terakhir_iso: string | null;
  kelurahan_list: KelurahanCiputat[];
  kategori_list: ReportCategory[];
  created_at: string;
  updated_at: string;
}

export interface CitizenReporterDetail extends CitizenReporterSummary {
  reports: ReportItem[];
}

export type EmailOtpRuntimeMode = 'real_gmail_smtp' | 'unconfigured_blocked';

export interface EmailOtpClientStatus {
  mode: EmailOtpRuntimeMode;
  provider: 'gmail_smtp';
  isProduction: boolean;
  realGmailSmtpReady: boolean;
  persistentDbReady: boolean;
  smtpUserConfigured: boolean;
  ttlSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  maxSendsPerWindow: number;
  missingRequirements: string[];
  statusMessage: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  createdAtIso: string;
  actorId: string;
  actorName: string;
  actorRole: StaffRole | 'SYSTEM_OTP' | 'SYSTEM';
  action: string;
  targetType:
    | 'report'
    | 'reporter'
    | 'staff'
    | 'system'
    | 'session'
    | 'otp'
    | 'media'
    | 'relation';
  targetId?: string;
  details: string;
  reason?: string;
  metadata?: Record<string, string | number | boolean | null | string[]>;
  ip?: string;
}

export interface SystemSettings {
  serviceAreaName: string;
  autoQuarantineThreshold: number;
  defaultSlaDays: number;
  allowAnonymousContact: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface StorageStatusInfo {
  databaseEngine: 'local_json' | 'vercel_ephemeral_tmp' | 'postgres';
  photoStorage: 'local_disk' | 'vercel_ephemeral_tmp' | 'vercel_blob_private' | 's3_private';
  isPersistentOnVercel: boolean;
  dataDirLabel: string;
  note: string;
}

export type PreflightItemStatus = 'READY' | 'NOT CONFIGURED' | 'INVALID' | 'NEEDS REVIEW';

export interface PreflightCheckItem {
  id:
    | 'postgresql_connection'
    | 'database_schema'
    | 'migration_status'
    | 'legacy_data_integrity'
    | 'photo_storage'
    | 'email_otp_provider'
    | 'email_encryption_key'
    | 'otp_hash_secret'
    | 'phone_encryption_key'
    | 'rate_limit_storage';
  order: number;
  label: string;
  category: 'database' | 'media' | 'email_otp' | 'security';
  status: PreflightItemStatus;
  summary: string;
  actionHint?: string;
  meta?: Record<string, string | number | boolean | null>;
}

export type DeploymentEnvironment = 'production' | 'preview' | 'development' | 'unknown';

export interface ProductionPreflightReport {
  checkedAt: string;
  environment: DeploymentEnvironment;
  isVercel: boolean;
  runtimeHardening?: {
    isHardenedCloudRuntime: boolean;
    label: 'hardened_cloud' | 'local_development';
  };
  deploymentInfo?: {
    vercelEnv: string | null;
    nodeEnv: string | null;
    gitBranch: string | null;
  };
  overall: {
    databaseReady: boolean;
    mediaReady: boolean;
    emailOtpProductionReady: boolean;
    canCutoverProduction: boolean;
    readyCount: number;
    totalCount: number;
    countsByStatus: Record<PreflightItemStatus, number>;
  };
  items: PreflightCheckItem[];
  requiredEnvChecklist: Array<{
    name: string;
    group: 'database' | 'media' | 'email_otp' | 'security';
    configured: boolean;
    requiredForProduction: boolean;
    purpose: string;
  }>;
}

export interface StaffDashboardSummary {
  counts: {
    total: number;
    baru: number;
    menungguVerifikasi: number;
    disposisiDinas: number;
    dalamPenanganan: number;
    menungguTindakLanjut: number;
    terlambat: number;
    selesai: number;
    karantina: number;
    unreadNotifications: number;
    totalPelaporTerdaftar: number;
    totalLaporanAnonimTanpaIdentitas: number;
  };
  monthlyStats: { month: string; label: string; count: number; resolved: number }[];
  categoryStats: { category: ReportCategory; label: string; count: number }[];
  kelurahanStats: { kelurahan: KelurahanCiputat; count: number; resolved: number }[];
  averageResolutionHours: number | null;
  recentReports: ReportItem[];
  verificationQueue: ReportItem[];
  overdueReports: ReportItem[];
  recentActivities: AuditLogEntry[];
  storageStatus: StorageStatusInfo;
  generatedAt: string;
}

export type ThemeAccent = 'emerald' | 'blue' | 'amber' | 'violet';

export interface AppThemeSettings {
  darkMode: boolean;
  accent: ThemeAccent;
  elderlyFriendlyMode: boolean; // Large text, high contrast, extra padding
  soundEnabled: boolean;
}

export type AppTab =
  | 'dashboard'
  | 'lapor'
  | 'riwayat'
  | 'admin'
  | 'statistik'
  | 'tentang'
  | 'faq';

export interface WeatherInfo {
  condition: 'cerah' | 'hujan_lebat' | 'berawan' | 'malam_cerah' | 'badai';
  temp: number;
  humidity: number;
  windSpeed: number;
  alertTitle: string;
  alertDetail: string;
  level: 'normal' | 'waspada' | 'siaga';
  location: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'bot' | 'agent';
  text: string;
  timestamp: string;
  quickActions?: string[];
}
