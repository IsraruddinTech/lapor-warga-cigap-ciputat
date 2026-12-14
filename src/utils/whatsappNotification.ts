import type { ReportCategory, ReportItem, ReportStatus } from '../types';
import { CATEGORY_LABELS, STATUS_LABELS } from '../data/cigapConstants';

export interface StatusShareConditionMeta {
  icon: string;
  conditionText: string;
}

/**
 * Single source of truth for public WhatsApp share condition text,
 * strictly mapped from the current `report.status` (never inferred from `resolvedPhotoUrl` or stale fallbacks).
 */
export const STATUS_SHARE_CONDITION_MAP: Record<ReportStatus, StatusShareConditionMeta> = {
  diterima: {
    icon: '📥',
    conditionText: 'Laporan telah diterima Posko CIGAP dan menunggu proses verifikasi petugas.',
  },
  diverifikasi: {
    icon: '🔎',
    conditionText: 'Laporan sedang diverifikasi kelengkapan data dan lokasinya oleh petugas posko.',
  },
  dalam_peninjauan: {
    icon: '📋',
    conditionText: 'Laporan sedang dalam tahap peninjauan teknis oleh petugas terkait.',
  },
  diteruskan_ke_dinas: {
    icon: '🏢',
    conditionText: 'Laporan telah diteruskan ke dinas teknis terkait untuk segera ditindaklanjuti.',
  },
  tindak_lanjut: {
    icon: '🛠️',
    conditionText: 'Sedang dalam proses penanganan oleh tim petugas di lapangan.',
  },
  menunggu_tindak_lanjut: {
    icon: '⏳',
    conditionText: 'Menunggu tindak lanjut, koordinasi, atau dukungan material lanjutan dari dinas terkait.',
  },
  selesai: {
    icon: '✅',
    conditionText: 'Penanganan laporan telah selesai ditangani oleh petugas dan dinas terkait.',
  },
  ditolak: {
    icon: '❌',
    conditionText: 'Laporan ditolak dan tidak diproses lebih lanjut berdasarkan hasil verifikasi petugas.',
  },
};

const VALID_REPORT_STATUSES = new Set<string>(Object.keys(STATUS_SHARE_CONDITION_MAP));
const PHONE_PATTERN = /(?:\+62|62|0)8[\d\s-]{7,14}/g;
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const TRACKING_TOKEN_PATTERN = /\bCGP-[A-Z0-9]{4,}(?:-[A-Z0-9]{4,})+\b/gi;
const OTP_CODE_PATTERN = /\b(?:otp|kode\s+otp|kode\s+verifikasi)\s*[:#-]?\s*\d{4,8}\b/gi;
const PERSISTED_TICKET_ID_PATTERN = /^CPT-\d{4}-\d{3,}$/i;

function sanitizePublicShareText(value: string | undefined | null, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(TRACKING_TOKEN_PATTERN, '[disamarkan]')
    .replace(OTP_CODE_PATTERN, '[disamarkan]')
    .replace(PHONE_PATTERN, '[disamarkan]')
    .replace(EMAIL_PATTERN, '[disamarkan]')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

function sanitizeMultilineShareText(value: string | undefined | null, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(/\r\n/g, '\n')
    .replace(TRACKING_TOKEN_PATTERN, '[disamarkan]')
    .replace(OTP_CODE_PATTERN, '[disamarkan]')
    .replace(PHONE_PATTERN, '[disamarkan]')
    .replace(EMAIL_PATTERN, '[disamarkan]')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .trim();
  return cleaned || fallback;
}

/**
 * Verifies that a report ID is a real server-issued CiGap ticket number (CPT-YYYY-NNN).
 * Prevents opening WhatsApp confirmation sharing for unsaved or placeholder reports.
 */
export function isPersistedTicketId(id?: string | null): boolean {
  if (typeof id !== 'string') return false;
  return PERSISTED_TICKET_ID_PATTERN.test(id.trim());
}

/**
 * Resolves an explicitly configured official destination WhatsApp number if present.
 * Returns null when no official number is configured — NEVER fabricates a phone number.
 */
export function resolveOfficialWhatsAppDestination(
  overridePhone?: string | null
): string | null {
  let raw = typeof overridePhone === 'string' ? overridePhone.trim() : '';

  if (!raw) {
    try {
      const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
      if (metaEnv && typeof metaEnv.VITE_CIGAP_OFFICIAL_WHATSAPP === 'string') {
        raw = metaEnv.VITE_CIGAP_OFFICIAL_WHATSAPP.trim();
      }
    } catch {
      // Ignore outside Vite runtime
    }
  }

  if (!raw) return null;

  let digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }

  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

function sanitizeOptionalPublicTrackingUrl(rawUrl?: string | null): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (TRACKING_TOKEN_PATTERN.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    for (const key of parsed.searchParams.keys()) {
      if (/token|secret|otp|key|auth/i.test(key)) return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeReportStatusForShare(
  status: ReportStatus | string | undefined | null
): ReportStatus | null {
  if (typeof status !== 'string') return null;
  const normalized = status.trim().toLowerCase();
  if (VALID_REPORT_STATUSES.has(normalized)) {
    return normalized as ReportStatus;
  }
  return null;
}

export function getPublicStatusShareCondition(
  status: ReportStatus | string | undefined | null
): {
  status: ReportStatus | null;
  label: string;
  icon: string;
  conditionText: string;
} {
  const normalizedStatus = normalizeReportStatusForShare(status);
  if (!normalizedStatus) {
    return {
      status: null,
      label: typeof status === 'string' && status.trim() ? status.trim() : 'Status Tidak Diketahui',
      icon: 'ℹ️',
      conditionText: 'Informasi status laporan terbaru tersedia pada halaman pelacakan resmi CIGAP.',
    };
  }

  const label = STATUS_LABELS[normalizedStatus]?.label || normalizedStatus;
  const meta = STATUS_SHARE_CONDITION_MAP[normalizedStatus];
  return {
    status: normalizedStatus,
    label,
    icon: meta.icon,
    conditionText: meta.conditionText,
  };
}

function getSubmissionConfirmationStatusLabel(status: ReportStatus | string | undefined | null): string {
  const normalized = normalizeReportStatusForShare(status);
  if (normalized === 'diterima') {
    return 'Menunggu Verifikasi';
  }
  return getPublicStatusShareCondition(status).label;
}

function formatReportCategoryLabel(category: ReportCategory | string | undefined | null): string {
  if (typeof category === 'string' && category in CATEGORY_LABELS) {
    return CATEGORY_LABELS[category as ReportCategory].label;
  }
  return sanitizePublicShareText(category, 'Laporan Warga');
}

function formatReportLocationLine(locationName?: string | null, kelurahan?: string | null): string {
  const safeLocation = sanitizePublicShareText(locationName, 'Kecamatan Ciputat');
  const safeKelurahan = sanitizePublicShareText(kelurahan, '');
  const parts: string[] = [safeLocation];

  if (
    safeKelurahan &&
    !safeLocation.toLowerCase().includes(safeKelurahan.toLowerCase())
  ) {
    parts.push(`Kel. ${safeKelurahan}`);
  }
  if (!parts.join(', ').toLowerCase().includes('ciputat')) {
    parts.push('Ciputat');
  }
  return parts.join(', ');
}

export type PersistedReportShareInput = Pick<
  ReportItem,
  | 'id'
  | 'category'
  | 'title'
  | 'locationName'
  | 'kelurahan'
  | 'createdAt'
  | 'status'
  | 'description'
> & {
  createdAtIso?: string;
};

export interface ReportSubmissionWhatsAppOptions {
  destinationPhone?: string | null;
  publicTrackingUrl?: string | null;
}

/**
 * Builds a clean, professional WhatsApp confirmation message dynamically from an actually
 * persisted CiGap report. Never includes OTP, personal email, personal phone, secret
 * tracking tokens, or internal system information.
 */
export function buildReportSubmissionWhatsAppMessage(
  report: PersistedReportShareInput,
  options: ReportSubmissionWhatsAppOptions = {}
): string {
  if (!isPersistedTicketId(report.id)) {
    throw new Error(
      'Pesan WhatsApp konfirmasi hanya dapat dibuat setelah laporan tersimpan dan memiliki nomor tiket resmi.'
    );
  }

  const ticketId = report.id.trim();
  const categoryLabel = formatReportCategoryLabel(report.category);
  const safeTitle = sanitizePublicShareText(report.title, 'Laporan Warga Ciputat');
  const safeLocation = formatReportLocationLine(report.locationName, report.kelurahan);
  const safeDate = sanitizePublicShareText(
    report.createdAt || report.createdAtIso,
    '-'
  );
  const statusLabel = getSubmissionConfirmationStatusLabel(report.status);
  const safeDescription = sanitizeMultilineShareText(
    report.description,
    'Tidak ada rincian tambahan.'
  );
  const safePublicTrackingUrl = sanitizeOptionalPublicTrackingUrl(options.publicTrackingUrl);

  const lines: string[] = [
    'Assalamualaikum.',
    '',
    'Saya ingin menyampaikan konfirmasi bahwa laporan telah dikirim melalui sistem CiGap (Lapor Warga CiGap Ciputat).',
    '',
    'INFORMASI LAPORAN',
    '',
    `Nomor Laporan: ${ticketId}`,
    `Kategori: ${categoryLabel}`,
    `Judul: ${safeTitle}`,
    `Lokasi: ${safeLocation}`,
    `Tanggal Laporan: ${safeDate}`,
    `Status: ${statusLabel}`,
    '',
    'Deskripsi:',
    safeDescription,
    '',
    'Laporan tersebut telah berhasil tercatat pada sistem CiGap.',
    '',
  ];

  if (safePublicTrackingUrl) {
    lines.push(
      `Informasi perkembangan laporan dapat dipantau melalui halaman pelacakan publik: ${safePublicTrackingUrl}`
    );
  } else {
    lines.push(
      'Informasi perkembangan laporan dapat dipantau melalui halaman pelacakan laporan apabila tautan pelacakan publik tersedia.'
    );
  }

  lines.push('', 'Terima kasih.');

  return lines.join('\n');
}

/**
 * Generates a manual client-side WhatsApp (`wa.me`) share URL for a persisted report.
 * Uses the configured official destination number when available, or opens an open
 * `https://wa.me/?text=...` share URL so the user picks the recipient and sends manually.
 */
export function generateReportSubmissionWhatsAppUrl(
  report: PersistedReportShareInput,
  options: ReportSubmissionWhatsAppOptions = {}
): string {
  const message = buildReportSubmissionWhatsAppMessage(report, options);
  const destinationPhone = resolveOfficialWhatsAppDestination(options.destinationPhone);
  const encodedText = encodeURIComponent(message);
  return destinationPhone
    ? `https://wa.me/${destinationPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

/**
 * Generates an official WhatsApp notification link from the CIGAP officer to the citizen reporter.
 */
export function generateAdminWhatsAppUrl(report: ReportItem, customNote?: string): string {
  const phone = (report.reporterPhone || '').replace(/[^0-9]/g, '');
  // Format to international 62 if starts with 0
  let formattedPhone = phone;
  if (formattedPhone.startsWith('0')) {
    formattedPhone = '62' + formattedPhone.slice(1);
  }

  const statusMeta = getPublicStatusShareCondition(report.status);
  const dept = report.assignedDepartment || 'Posko Terpadu CIGAP Kecamatan Ciputat';
  const notes =
    customNote?.trim() ||
    report.publicStatusNote?.trim() ||
    report.adminNotes?.trim() ||
    statusMeta.conditionText;

  const message =
`*PEMBERITAHUAN RESMI SISTEM CIGAP CIPUTAT*
_Pemerintah Kota Tangerang Selatan - Kecamatan Ciputat_

Yth. Bpk/Ibu *${report.isAnonymous ? 'Warga Ciputat' : report.reporterName || report.reporterDisplayName || 'Warga Ciputat'}*,

Berikut informasi terkini mengenai laporan pengaduan Anda:
━━━━━━━━━━━━━━━━━━━━
📌 *No. Tiket*: #${report.id}
🏷️ *Perihal*: ${report.title}
📍 *Lokasi*: ${report.locationName} (Kel. ${report.kelurahan})
⚡ *Status Terkini*: *${statusMeta.label.toUpperCase()}*
🏢 *Instansi Pelaksana*: ${dept}
📝 *Catatan Petugas*:
"${notes}"
━━━━━━━━━━━━━━━━━━━━

Anda dapat memantau linimasa pengerjaan dan perkembangan laporan secara transparan melalui sistem LaporWarga Ciputat (CIGAP).

Terima kasih atas kepedulian Anda dalam menjaga fasilitas dan kenyamanan wilayah Ciputat.

_Salam Tanggap, Posko Siaga CIGAP Ciputat_`;

  return `https://wa.me/${formattedPhone}?text=${encodeURIComponent(message)}`;
}

/**
 * Builds the plain-text public WhatsApp share message using ONLY allowlisted public fields
 * and the current report.status as the single source of truth.
 */
export function buildCitizenShareWhatsAppMessage(
  report: Pick<ReportItem, 'id' | 'title' | 'locationName' | 'kelurahan' | 'status'>
): string {
  const statusMeta = getPublicStatusShareCondition(report.status);
  const safeTicketId = sanitizePublicShareText(report.id, '-');
  const safeTitle = sanitizePublicShareText(report.title, 'Laporan Warga Ciputat');
  const safeLocation = sanitizePublicShareText(report.locationName, 'Kecamatan Ciputat');
  const safeKelurahan = sanitizePublicShareText(report.kelurahan, 'Ciputat');

  const introLine =
    statusMeta.status === 'ditolak'
      ? 'Halo tetangga & warga sekalian, berikut pembaruan status laporan pada Posko CIGAP:'
      : statusMeta.status === 'selesai'
      ? 'Halo tetangga & warga sekalian, berikut pembaruan laporan fasilitas lingkungan yang telah tuntas pada Posko CIGAP:'
      : 'Halo tetangga & warga sekalian, berikut informasi terkini laporan fasilitas lingkungan pada Posko CIGAP:';

  const closingLine =
    statusMeta.status === 'ditolak'
      ? 'Informasi status laporan dapat dipantau melalui aplikasi LaporWarga Ciputat (CIGAP).'
      : statusMeta.status === 'selesai'
      ? 'Terima kasih atas kepedulian warga. Riwayat penanganan dapat dilihat di aplikasi LaporWarga Ciputat (CIGAP).'
      : 'Mari pantau bersama perkembangan penanganan lingkungan kita di aplikasi LaporWarga Ciputat (CIGAP).';

  return `📢 *INFO LAPORAN WARGA CIPUTAT (CIGAP)*

${introLine}

📌 *Tiket*: #${safeTicketId}
🏷️ *Masalah*: ${safeTitle}
📍 *Lokasi*: ${safeLocation} (Kel. ${safeKelurahan})
⚡ *Status*: *${statusMeta.label.toUpperCase()}*
${statusMeta.icon} *Kondisi*: ${statusMeta.conditionText}

${closingLine}`;
}

/**
 * Generates a public share WhatsApp link for citizens to share their report status to RT/RW or family groups.
 */
export function generateCitizenShareWhatsAppUrl(
  report: Pick<ReportItem, 'id' | 'title' | 'locationName' | 'kelurahan' | 'status'>
): string {
  const message = buildCitizenShareWhatsAppMessage(report);
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
}
