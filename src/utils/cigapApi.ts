import {
  AuditLogEntry,
  CitizenReporterDetail,
  CitizenReporterSummary,
  EmailOtpClientStatus,
  IdentityMode,
  ProductionPreflightReport,
  ReportItem,
  ReportNotification,
  ReportPhoto,
  ReportStatus,
  StaffDashboardSummary,
  StaffRole,
  StaffUser,
  StorageStatusInfo,
  SystemSettings,
  UrgencyLevel,
  UserFeedback,
  WhatsAppOtpClientStatus,
} from '../types';

export type CreateReportPayload = Omit<
  ReportItem,
  | 'id'
  | 'status'
  | 'verification'
  | 'timeline'
  | 'upvotes'
  | 'adminNotes'
  | 'internalNotes'
  | 'assignedDepartment'
  | 'estimatedCompletion'
  | 'rejectionReason'
  | 'createdAt'
  | 'createdAtIso'
  | 'updatedAt'
> & {
  honestyDeclared: boolean;
  clientSubmissionKey?: string;
  identityMode?: IdentityMode;
  whatsappVerificationGrant?: string;
  whatsappUpdatesConsent?: boolean;
  reporterEmail?: string;
  emailVerificationGrant?: string;
};

export interface CreateReportResponse {
  report: ReportItem;
  notification: ReportNotification | null;
  trackingToken?: string;
  idempotentReplay?: boolean;
}

export class ApiHttpError extends Error {
  status: number;
  retryAfterSeconds?: number;
  remainingAttempts?: number;

  constructor(
    message: string,
    status: number,
    options?: { retryAfterSeconds?: number; remainingAttempts?: number }
  ) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.remainingAttempts = options?.remainingAttempts;
  }
}

export function isAdminAuthError(err: unknown): boolean {
  return err instanceof ApiHttpError && err.status === 401;
}

export function isAdminForbiddenError(err: unknown): boolean {
  return err instanceof ApiHttpError && err.status === 403;
}

// Disimpan eksklusif di memori JavaScript runtime (tidak pernah di localStorage/sessionStorage)
let inMemoryCsrfToken: string | null = null;

export function clearAdminCsrfToken(): void {
  inMemoryCsrfToken = null;
}

function getCsrfHeaders(): Record<string, string> {
  return inMemoryCsrfToken ? { 'X-CSRF-Token': inMemoryCsrfToken } : {};
}

async function parseErrorResponse(
  res: Response,
  fallbackMessage: string
): Promise<ApiHttpError> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');

  let errBody: {
    error?: string;
    retryAfterSeconds?: number;
    remainingAttempts?: number;
  } = {};

  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        errBody = parsed as typeof errBody;
      }
    } catch {
      // Response bukan JSON
    }
  }

  // Only clear CSRF token on 401 (expired/unauthenticated session); 403 may be RBAC role restriction
  if (res.status === 401) {
    inMemoryCsrfToken = null;
  }

  let resolvedMessage = errBody.error;
  if (!resolvedMessage) {
    if (res.status === 404) {
      resolvedMessage =
        'Endpoint API yang diminta tidak ditemukan (404). Periksa konfigurasi routing API pada server.';
    } else if (res.status === 503) {
      resolvedMessage =
        'Layanan autentikasi petugas tidak tersedia (503). Periksa konfigurasi server.';
    } else if (res.status >= 500) {
      if (rawText.includes('FUNCTION_INVOCATION_FAILED')) {
        resolvedMessage =
          'Serverless function mengalami gangguan runtime (500 FUNCTION_INVOCATION_FAILED).';
      } else {
        resolvedMessage = `Server mengalami gangguan internal (HTTP ${res.status}).`;
      }
    } else if (contentType.includes('text/html')) {
      resolvedMessage = `Permintaan API mengembalikan HTML alih-alih JSON (HTTP ${res.status}).`;
    } else {
      resolvedMessage = fallbackMessage;
    }
  }

  return new ApiHttpError(resolvedMessage, res.status, {
    retryAfterSeconds: errBody.retryAfterSeconds,
    remainingAttempts: errBody.remainingAttempts,
  });
}

async function parseJsonSuccess<T>(res: Response, invalidJsonMessage: string): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  if (!contentType.includes('application/json')) {
    throw new ApiHttpError(invalidJsonMessage, 502);
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new ApiHttpError(invalidJsonMessage, 502);
  }
}

export interface AdminSessionStatusResponse {
  authenticated: boolean;
  user?: StaffUser;
  expiresAt?: string;
  csrfToken?: string;
  storageInfo?: StorageStatusInfo;
}

export interface AdminSetupStatusResponse {
  pinConfigured: boolean;
  staffCount: number;
  needsBootstrap: boolean;
}

export async function fetchAdminSetupStatus(): Promise<AdminSetupStatusResponse> {
  const res = await fetch('/api/admin/setup-status', {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    return { pinConfigured: true, staffCount: 0, needsBootstrap: false };
  }
  return parseJsonSuccess<AdminSetupStatusResponse>(res, 'Gagal membaca status konfigurasi petugas.');
}

export async function bootstrapSuperAdminOnServer(payload: {
  username: string;
  fullName: string;
  password: string;
  department?: string;
}): Promise<AdminSessionStatusResponse> {
  const res = await fetch('/api/admin/bootstrap-super-admin', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal membuat akun Super Admin awal.');
  }
  const data = await parseJsonSuccess<AdminSessionStatusResponse>(
    res,
    'Respons server tidak valid saat membuat akun Super Admin.'
  );
  inMemoryCsrfToken = data.csrfToken || null;
  return data;
}

export async function loginAdminOnServer(
  passcode: string
): Promise<AdminSessionStatusResponse> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Verifikasi PIN petugas gagal.');
  }
  const data = await parseJsonSuccess<AdminSessionStatusResponse>(
    res,
    'Endpoint /api/admin/login tidak mengembalikan respons JSON yang valid.'
  );
  inMemoryCsrfToken = data.csrfToken || null;
  return data;
}

export async function loginStaffAccountOnServer(
  username: string,
  password: string
): Promise<AdminSessionStatusResponse> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Login akun petugas gagal.');
  }
  const data = await parseJsonSuccess<AdminSessionStatusResponse>(
    res,
    'Endpoint /api/admin/login tidak mengembalikan respons JSON yang valid.'
  );
  inMemoryCsrfToken = data.csrfToken || null;
  return data;
}

export async function fetchAdminSession(): Promise<AdminSessionStatusResponse> {
  const res = await fetch('/api/admin/session', {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    inMemoryCsrfToken = null;
    return { authenticated: false };
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    inMemoryCsrfToken = null;
    return { authenticated: false };
  }
  const data = (await res.json()) as AdminSessionStatusResponse;
  inMemoryCsrfToken = data.authenticated && data.csrfToken ? data.csrfToken : null;
  return data;
}

export async function logoutAdminOnServer(): Promise<void> {
  const res = await fetch('/api/admin/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      ...getCsrfHeaders(),
    },
  });
  inMemoryCsrfToken = null;
  if (!res.ok && res.status !== 401) {
    throw await parseErrorResponse(res, 'Gagal mengakhiri sesi petugas.');
  }
}

export interface ReportsSyncResponse {
  reports: ReportItem[];
  notifications: ReportNotification[];
  updatedAt: string;
}

export async function fetchAllReportsAndNotifications(): Promise<ReportsSyncResponse> {
  const res = await fetch('/api/reports', {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, `Gagal memuat data pengaduan (${res.status})`);
  }
  return res.json();
}

export async function fetchStaffReportsAndNotifications(): Promise<ReportsSyncResponse> {
  const res = await fetch('/api/admin/reports', {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, `Gagal memuat data pengaduan posko (${res.status})`);
  }
  return res.json();
}

export async function fetchStaffDashboardSummary(): Promise<StaffDashboardSummary> {
  const res = await fetch('/api/admin/dashboard/summary', {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memuat ringkasan dashboard posko.');
  }
  return res.json();
}

export async function fetchReportDetailById(
  reportId: string
): Promise<{ report: ReportItem; notifications: ReportNotification[] }> {
  const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, `Gagal mengambil detail laporan #${reportId}`);
  }
  return res.json();
}

export async function lookupReportByTrackingToken(
  ticket: string,
  token: string
): Promise<{ verifiedByToken: boolean; report: ReportItem; notifications: ReportNotification[] }> {
  const params = new URLSearchParams({ ticket: ticket.trim(), token: token.trim() });
  const res = await fetch(`/api/tracking/lookup?${params.toString()}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Kombinasi nomor tiket dan kode rahasia tidak cocok.');
  }
  return res.json();
}

export async function uploadReportPhoto(
  dataUrl: string,
  caption?: string
): Promise<ReportPhoto> {
  const res = await fetch('/api/uploads', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataUrl, caption }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal mengunggah foto ke server.');
  }
  return res.json();
}

export async function uploadAdminPhoto(
  dataUrl: string,
  caption?: string,
  reportId?: string
): Promise<ReportPhoto> {
  const res = await fetch('/api/admin/uploads', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getCsrfHeaders(),
    },
    body: JSON.stringify({
      dataUrl,
      caption,
      ...(reportId ? { reportId } : {}),
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal mengunggah foto hasil petugas ke server.');
  }
  return res.json();
}

export async function createReportOnServer(
  newReport: CreateReportPayload
): Promise<CreateReportResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (newReport.clientSubmissionKey) {
    headers['Idempotency-Key'] = newReport.clientSubmissionKey;
  }
  const res = await fetch('/api/reports', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(newReport),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, `Gagal menyimpan laporan baru (${res.status}).`);
  }
  return res.json();
}

export interface UpdateStatusPayload {
  status: ReportStatus;
  publicStatusNote?: string;
  adminNote?: string;
  internalNote?: string;
  assignedDepartment?: string;
  assignedStaffId?: string | null;
  officerName?: string;
  resolvedPhotoUrl?: string;
  estimatedCompletionDate?: string;
  isDelayed?: boolean;
  delayReason?: string;
  rejectionReason?: string;
  urgency?: UrgencyLevel | null;
  priorityReason?: string;
}

export async function updateReportStatusOnServer(
  reportId: string,
  payload: UpdateStatusPayload
): Promise<{ report: ReportItem; notifications: ReportNotification[] }> {
  const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}/status`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getCsrfHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memperbarui status laporan.');
  }
  return res.json();
}

export async function updateReportOnServer(
  updatedReport: ReportItem
): Promise<{ report: ReportItem }> {
  const payload: Record<string, unknown> = {
    title: updatedReport.title,
    description: updatedReport.description,
    category: updatedReport.category,
    kelurahan: updatedReport.kelurahan,
    locationName: updatedReport.locationName,
    coordinates: updatedReport.coordinates,
    isAnonymous: updatedReport.isAnonymous,
  };
  if (updatedReport.subtype !== undefined) payload.subtype = updatedReport.subtype;
  if (updatedReport.urgency !== undefined) payload.urgency = updatedReport.urgency;
  if (updatedReport.reporterName !== undefined) payload.reporterName = updatedReport.reporterName;
  if (updatedReport.photoUrl !== undefined) payload.photoUrl = updatedReport.photoUrl;
  if (updatedReport.photos !== undefined) payload.photos = updatedReport.photos;
  if (updatedReport.resolvedPhotoUrl !== undefined) {
    payload.resolvedPhotoUrl = updatedReport.resolvedPhotoUrl;
  }
  if (updatedReport.publicStatusNote !== undefined) {
    payload.publicStatusNote = updatedReport.publicStatusNote;
  } else if (updatedReport.adminNotes !== undefined) {
    payload.publicStatusNote = updatedReport.adminNotes;
  }
  if (updatedReport.internalNotes !== undefined) {
    payload.internalNotes = updatedReport.internalNotes;
  }
  if (updatedReport.assignedDepartment !== undefined) {
    payload.assignedDepartment = updatedReport.assignedDepartment;
  }
  if (updatedReport.officerName !== undefined) {
    payload.officerName = updatedReport.officerName;
  }
  if (updatedReport.estimatedCompletionDate !== undefined) {
    payload.estimatedCompletionDate = updatedReport.estimatedCompletionDate;
  }
  if (updatedReport.isDelayed !== undefined) payload.isDelayed = updatedReport.isDelayed;
  if (updatedReport.delayReason !== undefined) payload.delayReason = updatedReport.delayReason;

  const res = await fetch(`/api/reports/${encodeURIComponent(updatedReport.id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getCsrfHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memperbarui data laporan.');
  }
  return res.json();
}

export async function deleteReportOnServer(reportId: string): Promise<void> {
  const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: {
      ...getCsrfHeaders(),
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal menghapus laporan.');
  }
}

export interface UpvoteReportResponse {
  report: ReportItem;
  upvotes: number;
  alreadySupported: boolean;
  message?: string;
}

export async function upvoteReportOnServer(reportId: string): Promise<UpvoteReportResponse> {
  const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}/upvote`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Dukungan belum berhasil diberikan. Silakan coba kembali.');
  }
  return parseJsonSuccess<UpvoteReportResponse>(
    res,
    'Dukungan belum berhasil diberikan. Silakan coba kembali.'
  );
}

export async function submitFeedbackOnServer(
  reportId: string,
  feedback: UserFeedback
): Promise<{ report: ReportItem }> {
  const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}/feedback`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(feedback),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal mengirim ulasan.');
  }
  return res.json();
}

export async function resetReportsOnServer(): Promise<ReportsSyncResponse> {
  const res = await fetch('/api/reports/reset', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      ...getCsrfHeaders(),
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal mereset data.');
  }
  return res.json();
}

export async function markNotificationReadOnServer(
  notificationId: string
): Promise<{ notifications: ReportNotification[] }> {
  const res = await fetch(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: {
      ...getCsrfHeaders(),
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal menandai notifikasi telah dibaca.');
  }
  return res.json();
}

export async function markAllNotificationsReadOnServer(): Promise<{
  notifications: ReportNotification[];
}> {
  const res = await fetch('/api/notifications/read-all', {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: {
      ...getCsrfHeaders(),
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal menandai semua notifikasi.');
  }
  return res.json();
}

// --- Data Pelapor & Audited Contact Reveal ---

export interface ReportersQueryParams {
  search?: string;
  kelurahan?: string;
  category?: string;
  anonymous?: 'all' | 'yes' | 'no';
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface ReportersListResponse {
  items: CitizenReporterSummary[];
  pagination: {
    page: number;
    limit: number;
    totalMatches: number;
    totalPages: number;
  };
  totals: {
    registeredReporters: number;
    anonymousWithoutProfileReports: number;
    totalReports: number;
  };
}

export async function fetchCitizenReporters(
  params: ReportersQueryParams = {}
): Promise<ReportersListResponse> {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.kelurahan && params.kelurahan !== 'all') qs.set('kelurahan', params.kelurahan);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.anonymous && params.anonymous !== 'all') qs.set('anonymous', params.anonymous);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));

  const res = await fetch(`/api/admin/reporters?${qs.toString()}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memuat daftar Data Pelapor.');
  }
  return res.json();
}

export async function fetchCitizenReporterDetail(
  reporterId: string
): Promise<{ reporter: CitizenReporterDetail }> {
  const res = await fetch(`/api/admin/reporters/${encodeURIComponent(reporterId)}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memuat detail pelapor.');
  }
  return res.json();
}

export async function revealReporterContactOnServer(
  reporterId: string,
  reason?: string
): Promise<{ id_pelapor: string; nama_pelapor: string; no_telepon: string | null; no_telepon_masked: string | null }> {
  const res = await fetch(`/api/admin/reporters/${encodeURIComponent(reporterId)}/reveal-contact`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getCsrfHeaders(),
    },
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal membuka kontak pelapor.');
  }
  return res.json();
}

export async function revealReportContactOnServer(
  reportId: string,
  reason?: string
): Promise<{ reportId: string; reporterId: string | null; reporterName: string; reporterPhone: string | null; maskedPhone: string | null }> {
  const res = await fetch(`/api/admin/reports/${encodeURIComponent(reportId)}/reveal-contact`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getCsrfHeaders(),
    },
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal membuka kontak pelapor pada laporan ini.');
  }
  return res.json();
}

// --- Staff Management, Audit Logs, and System Settings ---

export async function fetchAssignableStaff(): Promise<{ staff: StaffUser[] }> {
  const res = await fetch('/api/admin/staff/assignable', {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    return { staff: [] };
  }
  return res.json();
}

export async function fetchAllStaffAccounts(): Promise<{ staff: StaffUser[] }> {
  const res = await fetch('/api/admin/staff', {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memuat daftar akun petugas.');
  }
  return res.json();
}

export async function createStaffAccountOnServer(payload: {
  username: string;
  fullName: string;
  role: StaffRole;
  department?: string;
  password: string;
}): Promise<{ staff: StaffUser }> {
  const res = await fetch('/api/admin/staff', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getCsrfHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal menambahkan akun petugas baru.');
  }
  return res.json();
}

export async function updateStaffAccountOnServer(
  staffId: string,
  payload: {
    fullName?: string;
    role?: StaffRole;
    department?: string;
    isActive?: boolean;
    newPassword?: string;
  }
): Promise<{ staff: StaffUser }> {
  const res = await fetch(`/api/admin/staff/${encodeURIComponent(staffId)}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getCsrfHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memperbarui akun petugas.');
  }
  return res.json();
}

export async function fetchAuditLogs(params: {
  action?: string;
  search?: string;
  limit?: number;
} = {}): Promise<{ logs: AuditLogEntry[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.action && params.action !== 'ALL') qs.set('action', params.action);
  if (params.search) qs.set('search', params.search);
  if (params.limit) qs.set('limit', String(params.limit));

  const res = await fetch(`/api/admin/audit-logs?${qs.toString()}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memuat log audit aktivitas.');
  }
  return res.json();
}

export async function fetchSystemSettings(): Promise<{
  settings: SystemSettings;
  storageStatus: StorageStatusInfo;
}> {
  const res = await fetch('/api/admin/settings', {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memuat pengaturan sistem.');
  }
  return res.json();
}

export async function updateSystemSettingsOnServer(
  payload: Partial<SystemSettings>
): Promise<{ settings: SystemSettings; storageStatus: StorageStatusInfo }> {
  const res = await fetch('/api/admin/settings', {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getCsrfHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memperbarui pengaturan sistem.');
  }
  return res.json();
}

export async function fetchProductionPreflight(
  forceRefresh = false
): Promise<ProductionPreflightReport> {
  const qs = forceRefresh ? '?refresh=1' : '';
  const res = await fetch(`/api/admin/preflight${qs}`, {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memuat pemeriksaan kesiapan Production.');
  }
  return parseJsonSuccess<ProductionPreflightReport>(
    res,
    'Respons Production Preflight Checker tidak valid.'
  );
}

export interface ReverseGeocodeResponse {
  roadName: string | null;
  areaName: string | null;
  formattedAddress: string | null;
  source: 'nominatim' | 'fallback';
  boundaryCheck: {
    status: 'inside' | 'boundary_needs_confirmation' | 'outside';
    isInsideServiceArea: boolean;
    requiresBoundaryConfirmation: boolean;
    kelurahan: string | null;
    nearestKelurahan: string;
    distanceToBoundaryMeters: number;
    message: string;
  };
}

export async function reverseGeocodeCiputat(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ReverseGeocodeResponse> {
  const res = await fetch(
    `/api/geo/reverse?lat=${encodeURIComponent(lat.toFixed(6))}&lng=${encodeURIComponent(lng.toFixed(6))}`,
    {
      credentials: 'same-origin',
      signal,
    }
  );
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal mengambil nama jalan dari koordinat.');
  }
  return res.json();
}

// --- WhatsApp OTP Verification (Meta Cloud API / Development Simulation) ---

export interface SendWhatsAppOtpResponse {
  challenge_id: string;
  expires_at: string;
  resend_available_at: string;
  delivery_status: 'sent' | 'delivered' | 'read' | 'failed' | 'simulated_dev';
  mode: 'real_whatsapp' | 'dev_mock';
  is_simulation: boolean;
  phone_masked: string;
  max_attempts: number;
}

export interface VerifyWhatsAppOtpResponse {
  verified: boolean;
  verification_grant: string;
  verified_at: string;
  grant_expires_at: string;
  phone_masked: string;
  is_simulation: boolean;
}

export interface DevOtpSimulationPreviewResponse {
  simulation: true;
  challenge_id: string;
  phone_masked: string;
  otp_code: string;
  template_name: string;
  notice: string;
}

export async function fetchWhatsAppOtpStatus(): Promise<WhatsAppOtpClientStatus> {
  const res = await fetch('/api/otp/whatsapp/status', {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memeriksa status layanan verifikasi WhatsApp.');
  }
  return parseJsonSuccess<WhatsAppOtpClientStatus>(
    res,
    'Respons status layanan OTP WhatsApp tidak valid.'
  );
}

export async function sendWhatsAppOtpOnServer(payload: {
  phone: string;
  purpose?: 'report_submission' | 'contact_verification';
  consent: boolean;
}): Promise<SendWhatsAppOtpResponse> {
  const res = await fetch('/api/otp/whatsapp/send', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'CiGap-Web',
    },
    body: JSON.stringify({
      phone: payload.phone,
      purpose: payload.purpose || 'report_submission',
      consent: payload.consent,
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal mengirim kode verifikasi WhatsApp.');
  }
  return parseJsonSuccess<SendWhatsAppOtpResponse>(
    res,
    'Respons pengiriman OTP WhatsApp tidak valid.'
  );
}

export async function verifyWhatsAppOtpOnServer(payload: {
  challenge_id: string;
  phone: string;
  otp: string;
}): Promise<VerifyWhatsAppOtpResponse> {
  const res = await fetch('/api/otp/whatsapp/verify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'CiGap-Web',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Kode verifikasi tidak sesuai atau sudah kedaluwarsa.');
  }
  return parseJsonSuccess<VerifyWhatsAppOtpResponse>(
    res,
    'Respons verifikasi OTP WhatsApp tidak valid.'
  );
}

/**
 * Strictly development/Live Preview simulation inbox preview.
 * Returns null in Production or when real Meta WhatsApp Cloud API is active.
 */
export async function fetchDevOtpSimulationPreview(
  challengeId: string
): Promise<DevOtpSimulationPreviewResponse | null> {
  const res = await fetch(`/api/otp/dev-simulation/${encodeURIComponent(challengeId)}`, {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!res.ok) return null;
  try {
    return (await res.json()) as DevOtpSimulationPreviewResponse;
  } catch {
    return null;
  }
}

// --- Email OTP Verification (Resend / Development Simulation) ---

export interface SendEmailOtpResponse {
  challenge_id: string;
  expires_at: string;
  resend_available_at: string;
  delivery_status:
    | 'sent'
    | 'delivered'
    | 'read'
    | 'failed'
    | 'simulated_dev'
    | 'bounced'
    | 'complained'
    | 'suppressed';
  mode: 'real_resend' | 'dev_mock';
  is_simulation: boolean;
  email_masked: string;
  max_attempts: number;
}

export interface VerifyEmailOtpResponse {
  verified: boolean;
  verification_grant: string;
  verified_at: string;
  grant_expires_at: string;
  email_masked: string;
  is_simulation: boolean;
}

export interface EmailOtpDevSimulationPreviewResponse {
  simulation: true;
  challenge_id: string;
  email_masked: string;
  otp_code: string;
  notice: string;
}

export async function fetchEmailOtpStatus(): Promise<EmailOtpClientStatus> {
  const res = await fetch('/api/otp/email/status', {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal memeriksa status layanan verifikasi Email.');
  }
  return parseJsonSuccess<EmailOtpClientStatus>(
    res,
    'Respons status layanan OTP Email tidak valid.'
  );
}

export async function sendEmailOtpOnServer(payload: {
  email: string;
  purpose?: 'report_submission' | 'contact_verification';
  consent: boolean;
}): Promise<SendEmailOtpResponse> {
  const res = await fetch('/api/otp/email/send', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'CiGap-Web',
    },
    body: JSON.stringify({
      email: payload.email,
      purpose: payload.purpose || 'report_submission',
      consent: payload.consent,
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gagal mengirim kode verifikasi Email.');
  }
  return parseJsonSuccess<SendEmailOtpResponse>(
    res,
    'Respons pengiriman OTP Email tidak valid.'
  );
}

export async function verifyEmailOtpOnServer(payload: {
  challenge_id: string;
  email: string;
  otp: string;
}): Promise<VerifyEmailOtpResponse> {
  const res = await fetch('/api/otp/email/verify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'CiGap-Web',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Kode verifikasi Email tidak sesuai atau sudah kedaluwarsa.');
  }
  return parseJsonSuccess<VerifyEmailOtpResponse>(
    res,
    'Respons verifikasi OTP Email tidak valid.'
  );
}

/**
 * Development-only Email OTP preview. The backend returns 404 when the
 * simulation preview is unavailable, including in Production.
 */
export async function fetchEmailOtpDevSimulationPreview(
  challengeId: string
): Promise<EmailOtpDevSimulationPreviewResponse | null> {
  const res = await fetch(
    `/api/otp/email/dev-simulation/${encodeURIComponent(challengeId)}`,
    {
      method: 'GET',
      credentials: 'same-origin',
    }
  );
  if (!res.ok) return null;
  try {
    return (await res.json()) as EmailOtpDevSimulationPreviewResponse;
  } catch {
    return null;
  }
}
