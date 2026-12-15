import crypto from 'node:crypto';
import type { AuditLogEntry } from '../src/types.ts';

export const MAX_AUDIT_LOGS = 2000;

const BULAN_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function formatAuditWibNow(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    const day = get('day');
    const monthIdx = Math.max(0, Number(get('month')) - 1);
    const year = get('year');
    const hour = get('hour');
    const minute = get('minute');
    return `${day} ${BULAN_SHORT_ID[monthIdx]} ${year}, ${hour}:${minute} WIB`;
  } catch {
    return date.toISOString();
  }
}

const AUDIT_SENSITIVE_KEY_RE =
  /(otp|code|token|grant|secret|password|hash|base64|data[-_]?url|phone|telepon|email|exif|gps|latitude|longitude|device|model|imei)/i;

const AUDIT_SENSITIVE_SHORT_GEO_TOKEN_RE = /(?:^|[^a-z])(lat|lng)(?:[^a-z]|$)/i;

export function isSensitiveAuditMetadataKey(key: string): boolean {
  if (key === 'hasTrackingToken') {
    return false;
  }
  if (AUDIT_SENSITIVE_KEY_RE.test(key)) {
    return true;
  }
  const camelSplit = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  return AUDIT_SENSITIVE_SHORT_GEO_TOKEN_RE.test(camelSplit);
}

export function redactAuditText(raw: string): string {
  return raw
    .replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[data-image-redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email-redacted]')
    .replace(/(?:\+62|62|0)8[\d\s-]{7,14}/g, '[phone-redacted]')
    .replace(/\b(?:tok|CIGAP)-[A-Za-z0-9-]{4,}\b/g, '[token-redacted]');
}

export function sanitizeAuditMetadataValue(value: unknown, depth: number = 0): unknown {
  if (depth > 4 || value === undefined) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return typeof value === 'number' && !Number.isFinite(value) ? null : value;
  }
  if (typeof value === 'string') {
    return redactAuditText(value.trim()).slice(0, 300);
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => sanitizeAuditMetadataValue(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveAuditMetadataKey(key)) {
        continue;
      }
      const cleaned = sanitizeAuditMetadataValue(val, depth + 1);
      if (cleaned !== undefined) {
        out[key] = cleaned;
      }
    }
    return out;
  }
  return undefined;
}

export function appendAuditLog<T extends { auditLogs?: AuditLogEntry[] }>(
  database: T,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp' | 'createdAtIso'>
): AuditLogEntry {
  const actorId = typeof entry.actorId === 'string' ? entry.actorId.trim() : '';
  const actorName = typeof entry.actorName === 'string' ? entry.actorName.trim() : '';
  const action = typeof entry.action === 'string' ? entry.action.trim() : '';
  const details = typeof entry.details === 'string' ? redactAuditText(entry.details.trim()) : '';

  if (!actorId || !actorName || !entry.actorRole || !action || !entry.targetType || !details) {
    throw new Error('Entri audit log wajib memiliki actor, role, action, targetType, dan details.');
  }

  const now = new Date();
  const safeReason =
    typeof entry.reason === 'string' && entry.reason.trim()
      ? redactAuditText(entry.reason.trim()).slice(0, 400)
      : undefined;
  const safeMetadataRaw =
    entry.metadata && typeof entry.metadata === 'object'
      ? sanitizeAuditMetadataValue(entry.metadata)
      : undefined;
  const safeMetadata =
    safeMetadataRaw && typeof safeMetadataRaw === 'object' && !Array.isArray(safeMetadataRaw)
      ? (safeMetadataRaw as AuditLogEntry['metadata'])
      : undefined;

  const record: AuditLogEntry = {
    id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
    timestamp: formatAuditWibNow(now),
    createdAtIso: now.toISOString(),
    actorId,
    actorName,
    actorRole: entry.actorRole,
    action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    details: details.slice(0, 1000),
    reason: safeReason,
    metadata: safeMetadata && Object.keys(safeMetadata).length > 0 ? safeMetadata : undefined,
    ip: entry.ip,
  };
  const existing = Array.isArray(database.auditLogs) ? database.auditLogs : [];
  database.auditLogs = [record, ...existing].slice(0, MAX_AUDIT_LOGS);
  return record;
}
