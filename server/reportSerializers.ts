/**
 * CiGap — Strict Allowlist Report Serializers & Media Visibility Classification
 *
 * Security Invariants:
 * 1. NEVER uses object spread (`...rest`) to project database records into public/tracking/staff responses.
 * 2. Explicitly constructs every DTO key-by-key from a strict allowlist.
 * 3. Public responses NEVER emit internal notes, adminNotes, raw rejectionReason, tracking tokens/hashes,
 *    hasTrackingToken, identityMode, reporterId, phone numbers, verification internals, priority history,
 *    or internal staff account names (including inside timeline actors).
 * 4. Staff responses NEVER emit raw `reporterPhone` (requires audited reveal-contact) or `trackingTokenHash`.
 */
import type {
  ContactVerificationStatus,
  FakeReportVerification,
  IdentityMode,
  KelurahanCiputat,
  PriorityHistoryEntry,
  PublicReportItem,
  PublicReportPhoto,
  PublicReportTimelineStep,
  ReportCategory,
  ReportItem,
  ReportPhoto,
  ReportStatus,
  ReportTimelineStep,
  StaffReportItem,
  TrackingReportItem,
  UrgencyLevel,
  UserFeedback,
} from '../src/types.ts';
import type { PgMediaObjectRecord } from './postgresRepo.ts';

export interface StoredReportRecord extends ReportItem {
  trackingTokenHash?: string;
}

export type MediaVisibilityClassification =
  | 'public_report_evidence'
  | 'private_unlinked'
  | 'private_quarantined'
  | 'private_unreferenced';

export interface MediaVisibilityAssessment {
  classification: MediaVisibilityClassification;
  isPubliclyAccessible: boolean;
  reason: string;
}

const GENERIC_REPORTER_NAMES = new Set([
  'warga anonim',
  'warga ciputat',
  'warga ciputat (anonim)',
  'anonim',
  'tanpa nama',
  'anonymous',
  'warga',
]);

const INTERNAL_NOTE_MARKERS = [
  'peringatan sistem:',
  'skor keaslian',
  'skor validitas',
  'verdict:',
  'audit posko',
  'ditolak oleh sistem & petugas',
  'ditugaskan secara internal',
  'catatan internal',
  'trust score',
  'trustscore',
  'anti-fraud',
  'anti-hoaks',
  'gibberish',
  'duplicate cluster',
  'koordinat gps di luar',
];

const PHONE_LEAK_RE = /(?:\+62|62|0)8[\d\s-]{7,14}/g;
const EMAIL_LEAK_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

export function isReportQuarantinedOrRejected(
  r: Pick<StoredReportRecord, 'status' | 'verification'> | null | undefined
): boolean {
  if (!r) return true;
  const normalizedStatus = typeof r.status === 'string' ? r.status.trim().toLowerCase() : '';
  if (!normalizedStatus || normalizedStatus === 'ditolak') return true;
  if (r.verification?.isSuspectedFake === true) return true;
  const normalizedFraudAction =
    typeof r.verification?.fraudAction === 'string'
      ? r.verification.fraudAction.trim().toLowerCase()
      : '';
  if (normalizedFraudAction === 'ditolak_hoaks') return true;
  return false;
}

export function isRealReporterName(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 2) return false;
  return !GENERIC_REPORTER_NAMES.has(trimmed.toLowerCase());
}

export function maskPublicReporterName(name?: string, isAnonymous?: boolean): string {
  if (isAnonymous) return 'Warga Anonim';
  const cleaned = (name || '').trim();
  if (!cleaned) return 'Warga Ciputat';
  const lower = cleaned.toLowerCase();
  if (lower.startsWith('warga ') || lower === 'warga') {
    return cleaned;
  }
  // Remove parenthetical titles/roles like "(Ketua RT 03)" or "(Mahasiswi)" and honorific prefixes
  const withoutParens = cleaned.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const tokens = withoutParens
    .split(/\s+/)
    .filter((t) => t.length > 0 && !/^(h\.|hj\.|drs\.|dr\.|ir\.|bpk\.|ibu)$/i.test(t));
  if (tokens.length === 0) return 'Warga Ciputat';
  if (tokens.length === 1) {
    const word = tokens[0];
    return word.length <= 2 ? `${word[0]}*` : `${word[0]}${'*'.repeat(Math.min(word.length - 1, 4))}`;
  }
  const firstName = tokens[0];
  const lastInitial = tokens[1][0]?.toUpperCase() || '';
  return lastInitial ? `${firstName} ${lastInitial}.` : firstName;
}

export function resolveEffectiveIdentityMode(r: StoredReportRecord): IdentityMode {
  if (
    r.identityMode === 'identified' ||
    r.identityMode === 'anonymous_public' ||
    r.identityMode === 'fully_anonymous'
  ) {
    return r.identityMode;
  }
  if (r.isAnonymous) {
    return r.reporterPhone || r.reporterId ? 'anonymous_public' : 'fully_anonymous';
  }
  return 'identified';
}

/**
 * Resolves the citizen-facing display name according to privacy mode:
 * - `anonymous_public`, `fully_anonymous`, or `isAnonymous`: always "Warga Anonim"
 * - `identified`: privacy-masked display name (e.g., "Hendra K.", never full raw name/phone/email)
 */
export function resolvePublicReporterDisplayName(r: StoredReportRecord): string {
  const effectiveMode = resolveEffectiveIdentityMode(r);
  const hideFromPublic =
    effectiveMode === 'anonymous_public' ||
    effectiveMode === 'fully_anonymous' ||
    Boolean(r.isAnonymous);

  if (hideFromPublic) {
    return 'Warga Anonim';
  }

  const rawName = (r.reporterDisplayName || r.reporterName || '').trim();
  if (!isRealReporterName(rawName)) {
    return 'Warga Ciputat';
  }
  // Never leak accidental phone/email placed inside name field
  const scrubbed = rawName.replace(PHONE_LEAK_RE, '').replace(EMAIL_LEAK_RE, '').trim();
  return maskPublicReporterName(scrubbed, false);
}

/**
 * Rounds coordinates to 4 decimal places (~11m neighborhood accuracy) for public map display.
 */
export function roundPublicCoordinates(coords: { lat: number; lng: number } | undefined): {
  lat: number;
  lng: number;
} {
  const lat = typeof coords?.lat === 'number' && Number.isFinite(coords.lat) ? coords.lat : -6.3115;
  const lng = typeof coords?.lng === 'number' && Number.isFinite(coords.lng) ? coords.lng : 106.7452;
  return {
    lat: Math.round(lat * 10000) / 10000,
    lng: Math.round(lng * 10000) / 10000,
  };
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripStaffNamesAndContacts(
  text: string,
  staffNamesToRedact: readonly (string | undefined)[]
): string {
  let clean = text
    .replace(PHONE_LEAK_RE, '[kontak disamarkan]')
    .replace(EMAIL_LEAK_RE, '[kontak disamarkan]')
    .replace(/\(\s*Petugas\s*:[^)]*\)/gi, '')
    .replace(/\bditugaskan secara internal kepada\b/gi, 'diteruskan kepada');

  for (const staffName of staffNamesToRedact) {
    const trimmed = staffName?.trim();
    if (!trimmed || trimmed.length < 3) continue;
    // Also extract bare personal name before parenthetical title, e.g. "Budi Santoso (Koordinator...)"
    const bareName = trimmed.replace(/\s*\([^)]*\)\s*/g, '').trim();
    const candidates = new Set([trimmed, bareName].filter((c) => c.length >= 3));
    for (const candidate of candidates) {
      const lower = candidate.toLowerCase();
      if (
        lower.includes('dinas') ||
        lower.includes('posko') ||
        lower.includes('satgas') ||
        lower.includes('sistem') ||
        lower.includes('cigap') ||
        lower.includes('portal') ||
        lower.includes('kelurahan') ||
        lower.includes('kecamatan')
      ) {
        continue;
      }
      clean = clean.replace(new RegExp(escapeRegExp(candidate), 'gi'), 'Petugas Posko CiGap');
    }
  }

  return clean.replace(/\s{2,}/g, ' ').trim();
}

function containsInternalAuditMarker(text: string): boolean {
  const lower = text.toLowerCase();
  return INTERNAL_NOTE_MARKERS.some((marker) => lower.includes(marker));
}

/**
 * Produces a strictly public-safe status progress note (`publicStatusNote`).
 * Never leaks internal audit heuristics, trust scores, staff personal names, or accidental PII.
 */
export function sanitizePublicStatusNote(
  note: string | undefined,
  status: ReportStatus,
  staffNamesToRedact: readonly (string | undefined)[] = []
): string | undefined {
  if (!note || typeof note !== 'string') return undefined;
  const trimmed = note.trim();
  if (!trimmed) return undefined;

  if (containsInternalAuditMarker(trimmed)) {
    return status === 'ditolak'
      ? 'Laporan tidak memenuhi ketentuan verifikasi dan tidak dapat diproses lebih lanjut.'
      : 'Laporan telah diterima dan sedang diproses oleh petugas Posko CiGap.';
  }

  const scrubbed = stripStaffNamesAndContacts(trimmed, staffNamesToRedact);
  return scrubbed || undefined;
}

/**
 * Produces a citizen-safe rejection summary for verified ticket+token owners (`GET /api/tracking/lookup`).
 * STRICT: NEVER emits raw `rejectionReason` (which may contain internal anti-fraud heuristics or officer audit reasons).
 * Uses only an explicitly curated `publicStatusNote` (scrubbed) or a safe standard citizen message.
 */
export function buildSafePublicRejectionSummary(r: StoredReportRecord): string | undefined {
  if (r.status !== 'ditolak') return undefined;
  const fallback =
    'Laporan tidak dapat diproses lebih lanjut karena belum memenuhi ketentuan verifikasi Posko CiGap.';
  const explicitPublicNote = sanitizePublicStatusNote(
    r.publicStatusNote,
    r.status,
    [r.assignedStaffName, r.officerName]
  );
  return explicitPublicNote || fallback;
}

/**
 * Sanitizes timeline step actor so personal staff account names or usernames NEVER appear publicly.
 * Maps to safe institutional labels (Posko / Dinas / Sistem Portal CiGap).
 */
export function sanitizePublicTimelineActor(
  actor: string | undefined,
  assignedDepartment?: string,
  status?: ReportStatus
): string {
  const cleaned = (actor || '').trim();
  const lower = cleaned.toLowerCase();

  if (!cleaned) {
    return 'Posko Terpadu CiGap';
  }
  if (
    lower.includes('sistem') ||
    lower.includes('gerbang api') ||
    lower.includes('portal')
  ) {
    return 'Sistem Portal CiGap';
  }
  if (lower.includes('posko')) {
    return 'Posko Terpadu CiGap';
  }
  // Extract institutional unit inside parentheses if formatted like "Nama Petugas (Dinas X)"
  const parenMatch = cleaned.match(/\(([^)]+)\)/);
  if (parenMatch) {
    const inside = parenMatch[1].trim();
    const insideLower = inside.toLowerCase();
    if (
      insideLower.includes('dinas') ||
      insideLower.includes('dishub') ||
      insideLower.includes('dlh') ||
      insideLower.includes('dsdabmbk') ||
      insideLower.includes('disdukcapil') ||
      insideLower.includes('satgas') ||
      insideLower.includes('posko') ||
      insideLower.includes('sda')
    ) {
      return inside;
    }
  }
  if (
    (lower.startsWith('dinas ') ||
      lower.startsWith('dlh ') ||
      lower.startsWith('dishub ') ||
      lower.startsWith('disdukcapil ') ||
      lower.startsWith('tim ') ||
      lower.startsWith('satgas ') ||
      lower.startsWith('satuan ') ||
      lower.startsWith('pesapon')) &&
    !lower.includes('@')
  ) {
    return cleaned;
  }
  if (
    assignedDepartment &&
    (status === 'diteruskan_ke_dinas' ||
      status === 'tindak_lanjut' ||
      status === 'menunggu_tindak_lanjut' ||
      status === 'selesai')
  ) {
    return assignedDepartment;
  }
  return 'Posko Terpadu CiGap';
}

export interface PublicPhotoSanitizeOptions {
  allowedOrigins?: Iterable<string>;
}

function sanitizeRelativeInternalPhotoPath(rawPath: string): string | undefined {
  if (!rawPath || typeof rawPath !== 'string') return undefined;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\\') || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return undefined;
  }

  if (trimmed.startsWith('/assets/images/')) {
    const pathOnly = trimmed.split('?')[0].split('#')[0];
    const rest = pathOnly.slice('/assets/images/'.length);
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(rest) && !rest.includes('..')) {
      return `/assets/images/${rest}`;
    }
    return undefined;
  }

  if (trimmed.startsWith('/api/media/')) {
    // Strip any query string (?t=...) so signed preview tokens NEVER leak publicly
    const pathOnly = trimmed.split('?')[0].split('#')[0];
    const match = pathOnly.match(/^\/api\/media\/(med-[a-zA-Z0-9_-]{4,64})$/);
    if (match) {
      return `/api/media/${match[1]}`;
    }
    return undefined;
  }

  if (trimmed.startsWith('/uploads/')) {
    const pathOnly = trimmed.split('?')[0].split('#')[0];
    const rest = pathOnly.slice('/uploads/'.length);
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(rest) && !rest.includes('..')) {
      return `/uploads/${rest}`;
    }
    return undefined;
  }

  return undefined;
}

/**
 * Validates that a photo URL is safe for public responses:
 * - Allows static assets (`/assets/images/<safe>`)
 * - Allows clean backend proxy paths (`/api/media/med-...` WITHOUT `?t=` signed preview token)
 * - Allows legacy `/uploads/<safe>` only if safe basename
 * - If `options.allowedOrigins` is explicitly provided, accepts an absolute http(s) URL ONLY when
 *   its exact origin is in `allowedOrigins` and normalizes it to a relative internal path (stripping query/hash).
 * - NEVER allows arbitrary external domains, private Vercel Blob direct URLs (`*.blob.vercel-storage.com`),
 *   S3 direct URLs, raw `data:` URLs, `javascript:` URLs, path traversal, or preview tokens (`?t=...`).
 */
export function sanitizePublicPhotoUrl(
  rawUrl: string | undefined | null,
  options?: PublicPhotoSanitizeOptions
): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\') || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return undefined;
  }

  // Reject protocol-relative URLs (`//example.com/...`) immediately
  if (trimmed.startsWith('//')) {
    return undefined;
  }

  const relativeResult = sanitizeRelativeInternalPhotoPath(trimmed);
  if (relativeResult) {
    return relativeResult;
  }

  // Optional strict same-origin absolute URL normalization (explicit allowlist ONLY)
  if (
    options?.allowedOrigins &&
    (trimmed.startsWith('https://') || trimmed.startsWith('http://'))
  ) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return undefined;
    }

    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username ||
      parsed.password
    ) {
      return undefined;
    }

    const normalizedAllowed = new Set<string>();
    for (const candidate of options.allowedOrigins) {
      if (typeof candidate !== 'string' || !candidate.trim()) continue;
      try {
        normalizedAllowed.add(new URL(candidate.trim()).origin);
      } catch {
        // Ignore malformed allowedOrigins entries
      }
    }

    if (normalizedAllowed.size === 0 || !normalizedAllowed.has(parsed.origin)) {
      return undefined;
    }

    // Normalize to relative internal path ONLY (never returns origin or query string ?t=...)
    return sanitizeRelativeInternalPhotoPath(parsed.pathname);
  }

  return undefined;
}

export function extractMediaIdFromSafeUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const pathOnly = rawUrl.trim().split('?')[0].split('#')[0];
  const match = pathOnly.match(/^\/api\/media\/(med-[a-zA-Z0-9_-]{4,64})$/);
  return match ? match[1] : null;
}

export function isMediaIdReferencedOnReport(report: StoredReportRecord, mediaId: string): boolean {
  if (extractMediaIdFromSafeUrl(report.photoUrl) === mediaId) return true;
  if (extractMediaIdFromSafeUrl(report.resolvedPhotoUrl) === mediaId) return true;
  if (Array.isArray(report.photos)) {
    for (const photo of report.photos) {
      if (extractMediaIdFromSafeUrl(photo?.url) === mediaId) return true;
    }
  }
  if (Array.isArray(report.timeline)) {
    for (const step of report.timeline) {
      if (extractMediaIdFromSafeUrl(step?.photoUrl) === mediaId) return true;
    }
  }
  return false;
}

/**
 * Explicit public vs private media visibility classification based on ALL linked reports
 * (`media_objects.report_id`, `laporan_foto`, `laporan.primary_photo_url`, `laporan.resolved_photo_url`,
 * and `laporan_timeline.photo_url`).
 *
 * Fail-closed rules:
 * 1. If no valid report is linked -> private_unlinked (or private_quarantined if reportId points to missing report).
 * 2. If record.reportId is set but missing from linkedReports -> private_quarantined (unverifiable owner).
 * 3. If ANY linked/referencing report is `ditolak` or quarantined -> private_quarantined.
 * 4. If NO linked report actively references record.id -> private_unreferenced.
 */
export function classifyMediaVisibility(
  record: Pick<PgMediaObjectRecord, 'id' | 'reportId' | 'isPrivate' | 'kind'>,
  linkedReports: StoredReportRecord | readonly StoredReportRecord[] | null | undefined
): MediaVisibilityAssessment {
  const reportsList: StoredReportRecord[] = Array.isArray(linkedReports)
    ? (linkedReports as readonly StoredReportRecord[]).filter((rep): rep is StoredReportRecord =>
        Boolean(rep)
      )
    : linkedReports
    ? [linkedReports as StoredReportRecord]
    : [];

  const normalizedRecordReportId =
    typeof record.reportId === 'string' && record.reportId.trim() ? record.reportId.trim() : null;

  if (reportsList.length === 0) {
    if (!normalizedRecordReportId) {
      return {
        classification: 'private_unlinked',
        isPubliclyAccessible: false,
        reason: 'Media belum terhubung ke laporan publik yang diterbitkan.',
      };
    }
    return {
      classification: 'private_quarantined',
      isPubliclyAccessible: false,
      reason: 'Laporan pemilik media tidak ditemukan atau tidak dapat diverifikasi.',
    };
  }

  if (
    normalizedRecordReportId &&
    !reportsList.some((rep) => rep.id === normalizedRecordReportId)
  ) {
    return {
      classification: 'private_quarantined',
      isPubliclyAccessible: false,
      reason: 'Status laporan pemilik media tidak dapat diverifikasi secara lengkap.',
    };
  }

  // Fail-closed: if ANY report referencing this media is rejected or quarantined, block public access
  if (reportsList.some((rep) => isReportQuarantinedOrRejected(rep))) {
    return {
      classification: 'private_quarantined',
      isPubliclyAccessible: false,
      reason: 'Media terhubung dengan laporan yang ditolak atau sedang dalam karantina.',
    };
  }

  const hasActiveReference = reportsList.some((rep) =>
    isMediaIdReferencedOnReport(rep, record.id)
  );
  if (!hasActiveReference) {
    return {
      classification: 'private_unreferenced',
      isPubliclyAccessible: false,
      reason: 'Media tidak tercantum sebagai lampiran publik aktif pada laporan.',
    };
  }

  return {
    classification: 'public_report_evidence',
    isPubliclyAccessible: true,
    reason: 'Foto bukti/penanganan terhubung pada laporan aktif yang dipublikasikan.',
  };
}

function sanitizePublicPhotos(
  r: StoredReportRecord,
  hideMedia: boolean,
  photoOptions?: PublicPhotoSanitizeOptions
): { photoUrl: string; photos: PublicReportPhoto[]; resolvedPhotoUrl?: string } {
  if (hideMedia) {
    return { photoUrl: '', photos: [], resolvedPhotoUrl: undefined };
  }

  const photos: PublicReportPhoto[] = [];
  if (Array.isArray(r.photos)) {
    for (const p of r.photos) {
      const safeUrl = sanitizePublicPhotoUrl(p?.url, photoOptions);
      if (!safeUrl) continue;
      const item: PublicReportPhoto = {
        id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `ph-${photos.length + 1}`,
        url: safeUrl,
        uploadedAt: typeof p.uploadedAt === 'string' ? p.uploadedAt : r.createdAt,
      };
      if (typeof p.caption === 'string' && p.caption.trim()) {
        item.caption = stripStaffNamesAndContacts(p.caption.trim(), [
          r.assignedStaffName,
          r.officerName,
        ]);
      }
      photos.push(item);
    }
  }

  const primaryUrl = sanitizePublicPhotoUrl(r.photoUrl, photoOptions) || photos[0]?.url || '';
  const resolvedPhotoUrl = sanitizePublicPhotoUrl(r.resolvedPhotoUrl, photoOptions);

  return { photoUrl: primaryUrl, photos, resolvedPhotoUrl };
}

function sanitizePublicTimeline(
  r: StoredReportRecord,
  hideMedia: boolean,
  photoOptions?: PublicPhotoSanitizeOptions
): PublicReportTimelineStep[] {
  if (!Array.isArray(r.timeline)) return [];
  const staffNamesToRedact = [r.assignedStaffName, r.officerName];
  const steps: PublicReportTimelineStep[] = [];

  for (const step of r.timeline) {
    if (!step) continue;
    const rawDesc = typeof step.description === 'string' ? step.description.trim() : '';
    const safeDesc = containsInternalAuditMarker(rawDesc)
      ? step.status === 'ditolak'
        ? 'Laporan tidak dapat diproses lebih lanjut berdasarkan hasil verifikasi.'
        : 'Status laporan diperbarui oleh Posko Terpadu CiGap.'
      : stripStaffNamesAndContacts(rawDesc, staffNamesToRedact);

    const out: PublicReportTimelineStep = {
      id: typeof step.id === 'string' ? step.id : `step-${steps.length + 1}`,
      status: step.status,
      title: typeof step.title === 'string' ? step.title : step.status,
      description: safeDesc,
      timestamp: typeof step.timestamp === 'string' ? step.timestamp : '',
      actor: sanitizePublicTimelineActor(step.actor, r.assignedDepartment, step.status),
    };
    if (typeof step.createdAtIso === 'string' && step.createdAtIso) {
      out.createdAtIso = step.createdAtIso;
    }
    if (!hideMedia) {
      const safeStepPhoto = sanitizePublicPhotoUrl(step.photoUrl, photoOptions);
      if (safeStepPhoto) {
        out.photoUrl = safeStepPhoto;
      }
    }
    steps.push(out);
  }
  return steps;
}

function sanitizePublicFeedback(r: StoredReportRecord): UserFeedback | undefined {
  const fb = r.feedback;
  if (!fb || typeof fb !== 'object') return undefined;
  const rating = Number(fb.rating);
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return undefined;

  const out: UserFeedback = {
    rating,
    comment: typeof fb.comment === 'string'
      ? stripStaffNamesAndContacts(fb.comment.trim(), [r.assignedStaffName, r.officerName])
      : '',
    createdAt: typeof fb.createdAt === 'string' ? fb.createdAt : '',
    upvotes: Number.isFinite(Number(fb.upvotes)) ? Number(fb.upvotes) : 0,
    civicName: r.isAnonymous
      ? 'Warga Anonim'
      : typeof fb.civicName === 'string' && fb.civicName.trim()
      ? maskPublicReporterName(fb.civicName.trim(), false)
      : 'Warga Ciputat',
  };
  return out;
}

function buildPublicReportCore(
  r: StoredReportRecord,
  options: {
    hasSupported?: boolean;
    hideMedia?: boolean;
    allowedOrigins?: Iterable<string>;
    allReports?: readonly StoredReportRecord[];
  } = {}
): PublicReportItem {
  const effectiveMode = resolveEffectiveIdentityMode(r);
  const isAnonymousPublic =
    effectiveMode === 'anonymous_public' ||
    effectiveMode === 'fully_anonymous' ||
    Boolean(r.isAnonymous);

  const staffNamesToRedact = [r.assignedStaffName, r.officerName];
  const hideMedia = Boolean(options.hideMedia ?? isReportQuarantinedOrRejected(r));
  const photoOptions = options.allowedOrigins
    ? { allowedOrigins: options.allowedOrigins }
    : undefined;
  const { photoUrl, photos, resolvedPhotoUrl } = sanitizePublicPhotos(r, hideMedia, photoOptions);
  // STRICT: Only emit explicitly public `publicStatusNote`; NEVER fall back to legacy `adminNotes`.
  const publicStatusNote = sanitizePublicStatusNote(
    r.publicStatusNote,
    r.status,
    staffNamesToRedact
  );
  const feedback = sanitizePublicFeedback(r);

  // STRICT ALLOWLIST — constructed explicitly key-by-key (ZERO `...rest` spreading)
  const dto: PublicReportItem = {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    status: r.status,
    kelurahan: r.kelurahan,
    locationName: r.locationName,
    coordinates: roundPublicCoordinates(r.coordinates),
    isAnonymous: isAnonymousPublic,
    reporterDisplayName: resolvePublicReporterDisplayName(r),
    photoUrl,
    photos,
    createdAt: r.createdAt,
    timeline: sanitizePublicTimeline(r, hideMedia, photoOptions),
    upvotes: Number.isFinite(Number(r.upvotes)) ? Number(r.upvotes) : 0,
  };

  if (r.subtype) dto.subtype = r.subtype;
  if (r.urgency) dto.urgency = r.urgency;
  if (r.assignedDepartment) dto.assignedDepartment = r.assignedDepartment;
  if (publicStatusNote) dto.publicStatusNote = publicStatusNote;
  if (resolvedPhotoUrl) dto.resolvedPhotoUrl = resolvedPhotoUrl;
  if (r.estimatedCompletion) dto.estimatedCompletion = r.estimatedCompletion;
  if (r.estimatedCompletionDate) dto.estimatedCompletionDate = r.estimatedCompletionDate;
  if (r.estimatedUpdatedAt) dto.estimatedUpdatedAt = r.estimatedUpdatedAt;
  if (typeof r.isDelayed === 'boolean') dto.isDelayed = r.isDelayed;
  if (r.delayReason) dto.delayReason = stripStaffNamesAndContacts(r.delayReason, staffNamesToRedact);
  if (r.createdAtIso) dto.createdAtIso = r.createdAtIso;
  if (r.updatedAt) dto.updatedAt = r.updatedAt;
  if (feedback) dto.feedback = feedback;
  if (typeof options.hasSupported === 'boolean') dto.hasSupported = options.hasSupported;

  // Expose ONLY safe relation count/primary link when confirmed; NEVER leak duplicate scores/candidates/EXIF/validation internals
  if (typeof r.supportingReportCount === 'number' && r.supportingReportCount > 0) {
    dto.supportingReportCount = r.supportingReportCount;
  }
  const confirmedPrimaryId =
    r.reportRelation?.relationStatus === 'confirmed_supporting' &&
    typeof r.primaryReportId === 'string' &&
    r.primaryReportId.trim()
      ? r.primaryReportId.trim()
      : undefined;
  if (confirmedPrimaryId) {
    const primaryExistsAndPublic = options.allReports
      ? (() => {
          const primaryRep = options.allReports.find((item) => item.id === confirmedPrimaryId);
          return Boolean(primaryRep && !isReportQuarantinedOrRejected(primaryRep));
        })()
      : true;
    if (primaryExistsAndPublic) {
      dto.primaryReportId = confirmedPrimaryId;
    }
  }

  return dto;
}

/**
 * STRICT ALLOWLIST public serializer for:
 * - GET /api/reports
 * - GET /api/reports/:id
 * - SSE GET /api/events
 */
export function serializePublicReport(
  r: StoredReportRecord,
  options: {
    hasSupported?: boolean;
    allowedOrigins?: Iterable<string>;
    allReports?: readonly StoredReportRecord[];
  } = {}
): PublicReportItem {
  return buildPublicReportCore(r, {
    hasSupported: options.hasSupported,
    hideMedia: isReportQuarantinedOrRejected(r),
    allowedOrigins: options.allowedOrigins,
    allReports: options.allReports,
  });
}

/**
 * STRICT ALLOWLIST citizen tracking serializer for:
 * - GET /api/tracking/lookup (requires verified ticket + secret tracking token)
 *
 * Never echoes raw tracking token, trackingTokenHash, internal notes, or raw anti-fraud heuristics.
 */
export function serializeTrackingReport(
  r: StoredReportRecord,
  options: {
    allowedOrigins?: Iterable<string>;
    allReports?: readonly StoredReportRecord[];
  } = {}
): TrackingReportItem {
  const base = buildPublicReportCore(r, {
    hideMedia: isReportQuarantinedOrRejected(r),
    allowedOrigins: options.allowedOrigins,
    allReports: options.allReports,
  });
  const trackingDto: TrackingReportItem = { ...base };
  const safeRejection = buildSafePublicRejectionSummary(r);
  if (safeRejection) {
    trackingDto.publicRejectionSummary = safeRejection;
  }
  return trackingDto;
}

function sanitizeStaffPhotos(r: StoredReportRecord): ReportPhoto[] {
  if (!Array.isArray(r.photos)) return [];
  const out: ReportPhoto[] = [];
  for (const p of r.photos) {
    if (!p || typeof p.url !== 'string' || !p.url.trim()) continue;
    const item: ReportPhoto = {
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `ph-${out.length + 1}`,
      url: p.url.trim(),
      uploadedAt: typeof p.uploadedAt === 'string' ? p.uploadedAt : r.createdAt,
    };
    if (typeof p.caption === 'string' && p.caption.trim()) {
      item.caption = p.caption.trim();
    }
    if (p.validationStatus) {
      item.validationStatus = p.validationStatus;
    }
    if (p.validationSummary) {
      item.validationSummary = p.validationSummary;
    }
    out.push(item);
  }
  return out;
}

function sanitizeStaffTimeline(r: StoredReportRecord): ReportTimelineStep[] {
  if (!Array.isArray(r.timeline)) return [];
  const out: ReportTimelineStep[] = [];
  for (const step of r.timeline) {
    if (!step) continue;
    const item: ReportTimelineStep = {
      id: typeof step.id === 'string' ? step.id : `step-${out.length + 1}`,
      status: step.status,
      title: typeof step.title === 'string' ? step.title : step.status,
      description: typeof step.description === 'string' ? step.description : '',
      timestamp: typeof step.timestamp === 'string' ? step.timestamp : '',
      actor: typeof step.actor === 'string' ? step.actor : 'Posko Terpadu CiGap',
    };
    if (step.createdAtIso) item.createdAtIso = step.createdAtIso;
    if (step.photoUrl) item.photoUrl = step.photoUrl;
    out.push(item);
  }
  return out;
}

export interface StaffSerializerOptions {
  maskedPhone?: string | null;
  hasReporterPhone: boolean;
  includeInternalNotes?: boolean;
}

/**
 * STRICT ALLOWLIST authenticated staff serializer for:
 * - GET /api/admin/reports
 * - GET /api/admin/reports/:id
 * - GET /api/admin/dashboard/summary
 * - PATCH /api/reports/:id/status
 * - PUT /api/reports/:id
 *
 * NEVER returns raw `reporterPhone` (must use audited reveal-contact) or `trackingTokenHash`.
 */
export function serializeStaffReport(
  r: StoredReportRecord,
  options: Partial<StaffSerializerOptions> = {}
): StaffReportItem {
  const effectiveMode = resolveEffectiveIdentityMode(r);
  const hasReporterPhone = options.hasReporterPhone ?? Boolean(r.reporterPhone);
  const contactStatus: ContactVerificationStatus =
    r.contactVerificationStatus || (hasReporterPhone ? 'unverified' : 'none');
  const includeInternalNotes = options.includeInternalNotes !== false;
  const publicNote = r.publicStatusNote ?? r.adminNotes;

  // STRICT ALLOWLIST — constructed explicitly key-by-key (ZERO `...rest` spreading)
  const dto: StaffReportItem = {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category as ReportCategory,
    status: r.status as ReportStatus,
    kelurahan: r.kelurahan as KelurahanCiputat,
    locationName: r.locationName,
    coordinates: {
      lat: Number(r.coordinates?.lat ?? -6.3115),
      lng: Number(r.coordinates?.lng ?? 106.7452),
    },
    reporterName: r.reporterName,
    reporterDisplayName: resolvePublicReporterDisplayName(r),
    isAnonymous: Boolean(r.isAnonymous),
    identityMode: effectiveMode,
    contactVerificationStatus: contactStatus,
    hasReporterPhone: Boolean(hasReporterPhone),
    hasTrackingToken: Boolean(r.trackingTokenHash || r.hasTrackingToken),
    photoUrl: typeof r.photoUrl === 'string' ? r.photoUrl : '',
    photos: sanitizeStaffPhotos(r),
    createdAt: r.createdAt,
    timeline: sanitizeStaffTimeline(r),
    upvotes: Number.isFinite(Number(r.upvotes)) ? Number(r.upvotes) : 0,
  };

  if (r.subtype) dto.subtype = r.subtype;
  if (r.urgency) dto.urgency = r.urgency as UrgencyLevel;
  if (r.priorityUpdatedAt) dto.priorityUpdatedAt = r.priorityUpdatedAt;
  if (r.priorityAssignedBy) dto.priorityAssignedBy = r.priorityAssignedBy;
  if (Array.isArray(r.priorityHistory)) {
    dto.priorityHistory = r.priorityHistory as PriorityHistoryEntry[];
  }
  if (r.reporterId !== undefined) dto.reporterId = r.reporterId;
  if (options.maskedPhone) dto.reporterPhoneMasked = options.maskedPhone;
  if (r.contactVerifiedAt) dto.contactVerifiedAt = r.contactVerifiedAt;
  if (typeof r.whatsappUpdatesConsent === 'boolean') {
    dto.whatsappUpdatesConsent = r.whatsappUpdatesConsent;
  }
  if (r.whatsappUpdatesConsentAt) dto.whatsappUpdatesConsentAt = r.whatsappUpdatesConsentAt;
  if (r.submissionSource) dto.submissionSource = r.submissionSource;
  if (r.resolvedPhotoUrl) dto.resolvedPhotoUrl = r.resolvedPhotoUrl;
  if (r.createdAtIso) dto.createdAtIso = r.createdAtIso;
  if (r.updatedAt) dto.updatedAt = r.updatedAt;
  if (r.estimatedCompletion) dto.estimatedCompletion = r.estimatedCompletion;
  if (r.estimatedCompletionDate) dto.estimatedCompletionDate = r.estimatedCompletionDate;
  if (r.estimatedUpdatedAt) dto.estimatedUpdatedAt = r.estimatedUpdatedAt;
  if (typeof r.isDelayed === 'boolean') dto.isDelayed = r.isDelayed;
  if (r.delayReason) dto.delayReason = r.delayReason;
  if (r.rejectionReason) dto.rejectionReason = r.rejectionReason;
  if (r.assignedDepartment) dto.assignedDepartment = r.assignedDepartment;
  if (r.assignedStaffId) dto.assignedStaffId = r.assignedStaffId;
  if (r.assignedStaffName) dto.assignedStaffName = r.assignedStaffName;
  if (r.officerName) dto.officerName = r.officerName;
  if (publicNote) {
    dto.publicStatusNote = publicNote;
    dto.adminNotes = publicNote;
  }
  if (includeInternalNotes && r.internalNotes) {
    dto.internalNotes = r.internalNotes;
  }
  if (r.feedback) {
    dto.feedback = r.feedback;
  }
  if (r.verification) {
    dto.verification = r.verification as FakeReportVerification;
  }
  if (r.photoValidationSummary) {
    dto.photoValidationSummary = r.photoValidationSummary;
  }
  if (r.duplicateAnalysis) {
    dto.duplicateAnalysis = r.duplicateAnalysis;
  }
  if (r.reportRelation) {
    dto.reportRelation = r.reportRelation;
  }
  if (typeof r.supportingReportCount === 'number') {
    dto.supportingReportCount = r.supportingReportCount;
  }
  if (r.primaryReportId !== undefined) {
    dto.primaryReportId = r.primaryReportId;
  }

  return dto;
}
