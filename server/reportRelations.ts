import type {
  DuplicateAnalysisResult,
  DuplicateCandidateInfo,
  ReportItem,
  ReportRelationInfo,
} from '../src/types.ts';
import { calculateDistanceMeters } from '../src/utils/fakeReportVerifier.ts';

export type PgReportRelationStatus =
  | 'related_pending'
  | 'confirmed_supporting'
  | 'not_duplicate'
  | 'unlinked';

export interface PgReportRelationRow {
  id: string;
  primary_report_id: string;
  related_report_id: string;
  relation_status: PgReportRelationStatus;
  updated_by: string;
  reason?: string | null;
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface DesiredReportRelationRecord {
  id: string;
  primaryReportId: string;
  relatedReportId: string;
  relationStatus: PgReportRelationStatus;
  updatedBy: string;
  reason: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type RelationActionType =
  | 'mark_related'
  | 'confirm_supporting'
  | 'mark_not_duplicate'
  | 'unlink_relation';

export type RelationGraphValidationResult =
  | { ok: true }
  | {
      ok: false;
      statusCode: 400 | 409;
      code:
        | 'SELF_LINK'
        | 'REJECTED_REPORT'
        | 'MULTIPLE_PRIMARY_CONFLICT'
        | 'REVERSE_RELATION_CONFLICT'
        | 'SUPPORTING_HAS_CHILDREN'
        | 'PRIMARY_IS_SUPPORTING'
        | 'RELATION_CYCLE_DETECTED'
        | 'ALREADY_CONFIRMED_PAIR';
      error: string;
    };

export function canonicalPairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export function canonicalPairTuple(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function buildDeterministicRelationId(primaryId: string, relatedId: string): string {
  return `rel:${primaryId}:${relatedId}`;
}

function toIsoStringSafe(raw: Date | string | undefined): string {
  if (!raw) return new Date().toISOString();
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? new Date().toISOString() : raw.toISOString();
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

function toTimestampMs(raw: Date | string | undefined): number {
  if (!raw) return 0;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? 0 : raw.getTime();
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function statusOrderRank(status: PgReportRelationStatus): number {
  switch (status) {
    case 'unlinked':
      return 0;
    case 'not_duplicate':
      return 1;
    case 'related_pending':
      return 2;
    case 'confirmed_supporting':
      return 3;
  }
}

export function sortPgRelationRowsChronologically(
  rows: readonly PgReportRelationRow[]
): PgReportRelationRow[] {
  return [...rows].sort((a, b) => {
    const updDiff = toTimestampMs(a.updated_at) - toTimestampMs(b.updated_at);
    if (updDiff !== 0) return updDiff;
    const crtDiff = toTimestampMs(a.created_at) - toTimestampMs(b.created_at);
    if (crtDiff !== 0) return crtDiff;
    const rankDiff = statusOrderRank(a.relation_status) - statusOrderRank(b.relation_status);
    if (rankDiff !== 0) return rankDiff;
    return a.id.localeCompare(b.id);
  });
}

interface ConfirmedEdgeGraph {
  childrenByPrimary: Map<string, Set<string>>;
  primariesBySupporting: Map<string, Set<string>>;
}

function buildConfirmedEdgeGraph(
  reports: readonly Pick<ReportItem, 'id' | 'primaryReportId' | 'reportRelation' | 'status'>[],
  extraRelationRows: readonly PgReportRelationRow[] = []
): ConfirmedEdgeGraph {
  const childrenByPrimary = new Map<string, Set<string>>();
  const primariesBySupporting = new Map<string, Set<string>>();
  const activePairs = new Set<string>();

  const addEdge = (primaryId: string, supportingId: string) => {
    if (!primaryId || !supportingId || primaryId === supportingId) return;
    activePairs.add(`${primaryId}->${supportingId}`);
    const ch = childrenByPrimary.get(primaryId) || new Set<string>();
    ch.add(supportingId);
    childrenByPrimary.set(primaryId, ch);

    const pr = primariesBySupporting.get(supportingId) || new Set<string>();
    pr.add(primaryId);
    primariesBySupporting.set(supportingId, pr);
  };

  if (extraRelationRows.length > 0) {
    const ordered = sortPgRelationRowsChronologically(extraRelationRows);
    const pairStatus = new Map<string, PgReportRelationRow>();
    for (const row of ordered) {
      if (!row.primary_report_id || !row.related_report_id) continue;
      if (row.primary_report_id === row.related_report_id) continue;
      pairStatus.set(canonicalPairKey(row.primary_report_id, row.related_report_id), row);
    }
    for (const row of pairStatus.values()) {
      if (row.relation_status === 'confirmed_supporting') {
        addEdge(row.primary_report_id, row.related_report_id);
      }
    }
  } else {
    for (const r of reports) {
      if (r.status === 'ditolak') continue;
      const rel = r.reportRelation;
      if (rel?.relationStatus === 'confirmed_supporting') {
        const primary = (r.primaryReportId ?? rel.primaryReportId ?? '').trim();
        if (primary && primary !== r.id) {
          addEdge(primary, r.id);
        }
        if (Array.isArray(rel.supportingReportIds)) {
          for (const sid of rel.supportingReportIds) {
            if (typeof sid === 'string' && sid.trim() && sid.trim() !== r.id) {
              addEdge(r.id, sid.trim());
            }
          }
        }
      }
    }
  }

  return { childrenByPrimary, primariesBySupporting };
}

function isReachableInGraph(
  adjacency: Map<string, Set<string>>,
  startId: string,
  targetId: string
): boolean {
  if (startId === targetId) return true;
  const visited = new Set<string>([startId]);
  const queue: string[] = [startId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const neighbors = adjacency.get(curr);
    if (!neighbors) continue;
    for (const next of neighbors) {
      if (next === targetId) return true;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * Validates all graph invariants before confirming a primary -> supporting relationship:
 * - No self-linking
 * - No rejected (`ditolak`) reports
 * - No reverse conflict (supporting -> primary)
 * - No multiple primaries per supporting report
 * - No supporting report acting as primary of other reports
 * - No primary report acting as supporting of another primary
 * - No multi-hop directed cycles (e.g. A -> B -> C -> A)
 */
export function validateConfirmSupportingGraph(
  reports: readonly Pick<ReportItem, 'id' | 'primaryReportId' | 'reportRelation' | 'status'>[],
  primaryId: string,
  supportingId: string,
  extraRelationRows: readonly PgReportRelationRow[] = []
): RelationGraphValidationResult {
  if (!primaryId || !supportingId || primaryId === supportingId) {
    return {
      ok: false,
      statusCode: 400,
      code: 'SELF_LINK',
      error: 'Laporan tidak dapat dihubungkan dengan dirinya sendiri.',
    };
  }

  const byId = new Map(reports.map((r) => [r.id, r]));
  const primaryRep = byId.get(primaryId);
  const supportingRep = byId.get(supportingId);
  if (primaryRep?.status === 'ditolak' || supportingRep?.status === 'ditolak') {
    return {
      ok: false,
      statusCode: 400,
      code: 'REJECTED_REPORT',
      error: 'Laporan yang berstatus ditolak tidak dapat dikonfirmasi sebagai relasi aktif.',
    };
  }

  const graph = buildConfirmedEdgeGraph(reports, extraRelationRows);

  // 1. Check reverse link (supportingId -> primaryId)
  if (
    graph.childrenByPrimary.get(supportingId)?.has(primaryId) ||
    graph.primariesBySupporting.get(primaryId)?.has(supportingId)
  ) {
    return {
      ok: false,
      statusCode: 409,
      code: 'REVERSE_RELATION_CONFLICT',
      error: `Laporan #${primaryId} saat ini berstatus laporan pendukung dari #${supportingId}. Batalkan relasi tersebut terlebih dahulu sebelum membalik arah relasi.`,
    };
  }

  // 2. Check if supporting report already has a DIFFERENT primary report
  const existingPrimariesOfSupporting = Array.from(
    graph.primariesBySupporting.get(supportingId) || []
  ).filter((pid) => pid !== primaryId);
  if (existingPrimariesOfSupporting.length > 0) {
    return {
      ok: false,
      statusCode: 409,
      code: 'MULTIPLE_PRIMARY_CONFLICT',
      error: `Laporan #${supportingId} sudah terhubung sebagai pendukung dari laporan utama #${existingPrimariesOfSupporting[0]}. Satu laporan pendukung tidak boleh memiliki lebih dari satu laporan utama.`,
    };
  }

  // 3. Check if primary report itself is already supporting another report
  const existingPrimariesOfPrimary = Array.from(
    graph.primariesBySupporting.get(primaryId) || []
  ).filter((pid) => pid !== supportingId);
  if (existingPrimariesOfPrimary.length > 0) {
    return {
      ok: false,
      statusCode: 409,
      code: 'PRIMARY_IS_SUPPORTING',
      error: `Laporan #${primaryId} saat ini berstatus laporan pendukung dari #${existingPrimariesOfPrimary[0]}. Batalkan relasi tersebut terlebih dahulu.`,
    };
  }

  // 4. Check if supporting report already has supporting children of its own
  const existingChildrenOnSupporting = Array.from(
    graph.childrenByPrimary.get(supportingId) || []
  ).filter((cid) => cid !== primaryId);
  if (existingChildrenOnSupporting.length > 0) {
    return {
      ok: false,
      statusCode: 409,
      code: 'SUPPORTING_HAS_CHILDREN',
      error: `Laporan #${supportingId} sudah menjadi laporan utama bagi ${existingChildrenOnSupporting.length} laporan pendukung lain.`,
    };
  }

  // 5. Full multi-hop cycle check: adding primaryId -> supportingId creates a cycle iff primaryId is reachable from supportingId
  if (isReachableInGraph(graph.childrenByPrimary, supportingId, primaryId)) {
    return {
      ok: false,
      statusCode: 409,
      code: 'RELATION_CYCLE_DETECTED',
      error: `Relasi antara #${primaryId} dan #${supportingId} ditolak karena membentuk siklus relasi laporan.`,
    };
  }

  return { ok: true };
}

export function validateMarkRelatedGraph(
  reports: readonly Pick<ReportItem, 'id' | 'primaryReportId' | 'reportRelation' | 'status'>[],
  reportAId: string,
  reportBId: string,
  extraRelationRows: readonly PgReportRelationRow[] = []
): RelationGraphValidationResult {
  if (!reportAId || !reportBId || reportAId === reportBId) {
    return {
      ok: false,
      statusCode: 400,
      code: 'SELF_LINK',
      error: 'Laporan tidak dapat dihubungkan dengan dirinya sendiri.',
    };
  }

  const byId = new Map(reports.map((r) => [r.id, r]));
  const repA = byId.get(reportAId);
  const repB = byId.get(reportBId);
  if (repA?.status === 'ditolak' || repB?.status === 'ditolak') {
    return {
      ok: false,
      statusCode: 400,
      code: 'REJECTED_REPORT',
      error: 'Laporan yang berstatus ditolak tidak dapat ditandai sebagai relasi aktif.',
    };
  }

  const graph = buildConfirmedEdgeGraph(reports, extraRelationRows);
  const alreadyConfirmedPair =
    graph.childrenByPrimary.get(reportAId)?.has(reportBId) ||
    graph.childrenByPrimary.get(reportBId)?.has(reportAId);

  if (alreadyConfirmedPair) {
    return {
      ok: false,
      statusCode: 409,
      code: 'ALREADY_CONFIRMED_PAIR',
      error: `Laporan #${reportAId} dan #${reportBId} sudah terkonfirmasi sebagai relasi utama-pendukung. Gunakan batalkan relasi terlebih dahulu jika ingin mengubah status.`,
    };
  }

  return { ok: true };
}

export function buildManualCandidateEntry(
  owner: Pick<ReportItem, 'category' | 'coordinates'>,
  other: Pick<
    ReportItem,
    | 'id'
    | 'title'
    | 'category'
    | 'subtype'
    | 'status'
    | 'createdAt'
    | 'createdAtIso'
    | 'coordinates'
  >,
  reviewStatus: DuplicateCandidateInfo['reviewStatus'],
  meta: { reviewedBy: string; reviewedAt: string; reviewNote?: string }
): DuplicateCandidateInfo {
  const rawDist = calculateDistanceMeters(
    owner.coordinates?.lat ?? 0,
    owner.coordinates?.lng ?? 0,
    other.coordinates?.lat ?? 0,
    other.coordinates?.lng ?? 0
  );
  const dist = Number.isFinite(rawDist) ? Math.round(rawDist) : 0;

  return {
    candidateReportId: other.id,
    candidateTitle: other.title,
    candidateCategory: other.category,
    candidateSubtype: other.subtype,
    candidateStatus: other.status,
    candidateCreatedAt: other.createdAt,
    candidateCreatedAtIso: other.createdAtIso,
    distanceMeters: dist,
    similarityScore: reviewStatus === 'confirmed_related' ? 60 : 0,
    riskLevel: reviewStatus === 'confirmed_related' ? 'medium' : 'low',
    matchReasons: ['Ditinjau manual oleh petugas posko.'],
    indicators: {
      withinRadius250m: dist <= 250,
      distanceScore: 0,
      categoryMatch: owner.category === other.category,
      categoryFamilyMatch: owner.category === other.category,
      subtypeMatch: false,
      titleSimilarity: 0,
      descriptionSimilarity: 0,
      sharedFacilityKeywords: [],
      timeDeltaHours: null,
      candidateCompleted: other.status === 'selesai',
    },
    checkedAt: meta.reviewedAt,
    reviewStatus,
    reviewedBy: meta.reviewedBy,
    reviewedAt: meta.reviewedAt,
    reviewNote: meta.reviewNote,
  };
}

/**
 * Authoritatively hydrates `reportRelation`, `primaryReportId`, `supportingReportCount`,
 * and candidate `reviewStatus` on `ReportItem[]` from `public.report_relations` rows.
 *
 * Guarantees:
 * - `report_relations` is the primary relational source of truth.
 * - `supportingReportCount` ALWAYS equals the exact count of active `confirmed_supporting` relations.
 * - Reversed, cyclic, or multi-primary anomalies cannot leak into hydrated models.
 * - `unlinked` and `not_duplicate` statuses are respected cleanly without residual active links.
 */
export function hydrateReportsWithPgRelations<T extends ReportItem>(
  reports: readonly T[],
  relationRows: readonly PgReportRelationRow[]
): T[] {
  const reportById = new Map(reports.map((r) => [r.id, r]));
  const orderedRows = sortPgRelationRowsChronologically(relationRows);

  // Latest state per unordered pair {A, B}
  const latestByPair = new Map<string, PgReportRelationRow>();
  for (const row of orderedRows) {
    if (!row.primary_report_id || !row.related_report_id) continue;
    if (row.primary_report_id === row.related_report_id) continue;
    if (!reportById.has(row.primary_report_id) || !reportById.has(row.related_report_id)) {
      continue;
    }
    latestByPair.set(canonicalPairKey(row.primary_report_id, row.related_report_id), row);
  }

  // Enforce acyclic + single-primary invariants on active confirmed_supporting edges
  const confirmedRows = Array.from(latestByPair.values()).filter(
    (r) => r.relation_status === 'confirmed_supporting'
  );
  const supportingOfPrimary = new Map<string, string[]>();
  const primaryOfSupporting = new Map<string, PgReportRelationRow>();
  const latestConfirmedRowByPrimary = new Map<string, PgReportRelationRow>();

  for (const row of confirmedRows) {
    const primaryId = row.primary_report_id;
    const supportingId = row.related_report_id;

    // Supporting report can have at most ONE active primary
    if (primaryOfSupporting.has(supportingId)) continue;
    // Primary cannot also be a supporting report, and supporting cannot already have children
    if (primaryOfSupporting.has(primaryId)) continue;
    if ((supportingOfPrimary.get(supportingId) || []).length > 0) continue;

    const children = supportingOfPrimary.get(primaryId) || [];
    if (children.includes(supportingId)) continue;

    // Multi-hop cycle guard
    const childrenAdjacency = new Map<string, Set<string>>();
    for (const [pid, sids] of supportingOfPrimary.entries()) {
      childrenAdjacency.set(pid, new Set(sids));
    }
    if (isReachableInGraph(childrenAdjacency, supportingId, primaryId)) continue;

    primaryOfSupporting.set(supportingId, row);
    supportingOfPrimary.set(primaryId, [...children, supportingId]);
    latestConfirmedRowByPrimary.set(primaryId, row);
  }

  // Index non-confirmed pair states per report for relationStatus + candidate sync
  const pendingRowsByReport = new Map<string, PgReportRelationRow[]>();
  const notDupRowsByReport = new Map<string, PgReportRelationRow[]>();
  const unlinkedRowsByReport = new Map<string, PgReportRelationRow[]>();
  const pairStateForReport = new Map<string, Map<string, PgReportRelationRow>>();

  for (const row of latestByPair.values()) {
    const pushMap = (map: Map<string, PgReportRelationRow[]>, key: string) => {
      const list = map.get(key) || [];
      list.push(row);
      map.set(key, list);
    };
    const setPeer = (ownerId: string, peerId: string) => {
      const m = pairStateForReport.get(ownerId) || new Map<string, PgReportRelationRow>();
      m.set(peerId, row);
      pairStateForReport.set(ownerId, m);
    };

    setPeer(row.primary_report_id, row.related_report_id);
    setPeer(row.related_report_id, row.primary_report_id);

    if (row.relation_status === 'related_pending') {
      pushMap(pendingRowsByReport, row.primary_report_id);
      pushMap(pendingRowsByReport, row.related_report_id);
    } else if (row.relation_status === 'not_duplicate') {
      pushMap(notDupRowsByReport, row.primary_report_id);
      pushMap(notDupRowsByReport, row.related_report_id);
    } else if (row.relation_status === 'unlinked') {
      pushMap(unlinkedRowsByReport, row.primary_report_id);
      pushMap(unlinkedRowsByReport, row.related_report_id);
    }
  }

  return reports.map((report) => {
    const supportingIds = (supportingOfPrimary.get(report.id) || []).slice().sort();
    const asSupportingRow = primaryOfSupporting.get(report.id);
    const asPrimaryRow = latestConfirmedRowByPrimary.get(report.id);
    const pendingRows = pendingRowsByReport.get(report.id) || [];
    const notDupRows = notDupRowsByReport.get(report.id) || [];
    const unlinkedRows = unlinkedRowsByReport.get(report.id) || [];
    const latestPendingRow = pendingRows[pendingRows.length - 1];
    const latestNotDupRow = notDupRows[notDupRows.length - 1];
    const latestUnlinkedRow = unlinkedRows[unlinkedRows.length - 1];

    let nextRelation: ReportRelationInfo;
    let nextPrimaryReportId: string | null = null;
    const nextSupportingCount = supportingIds.length;

    if (supportingIds.length > 0) {
      nextRelation = {
        relationRole: 'primary',
        primaryReportId: null,
        supportingReportIds: supportingIds,
        relationStatus: 'confirmed_supporting',
        relationUpdatedAt: toIsoStringSafe(asPrimaryRow?.updated_at ?? asPrimaryRow?.created_at),
        relationUpdatedBy: asPrimaryRow?.updated_by || report.reportRelation?.relationUpdatedBy,
        relationReason: asPrimaryRow?.reason ?? report.reportRelation?.relationReason,
      };
    } else if (asSupportingRow) {
      nextPrimaryReportId = asSupportingRow.primary_report_id;
      nextRelation = {
        relationRole: 'supporting',
        primaryReportId: asSupportingRow.primary_report_id,
        supportingReportIds: [],
        relationStatus: 'confirmed_supporting',
        relationUpdatedAt: toIsoStringSafe(asSupportingRow.updated_at ?? asSupportingRow.created_at),
        relationUpdatedBy: asSupportingRow.updated_by || report.reportRelation?.relationUpdatedBy,
        relationReason: asSupportingRow.reason ?? report.reportRelation?.relationReason,
      };
    } else if (latestPendingRow) {
      nextRelation = {
        relationRole: null,
        primaryReportId: null,
        supportingReportIds: [],
        relationStatus: 'related_pending',
        relationUpdatedAt: toIsoStringSafe(latestPendingRow.updated_at ?? latestPendingRow.created_at),
        relationUpdatedBy: latestPendingRow.updated_by,
        relationReason: latestPendingRow.reason ?? undefined,
      };
    } else if (latestNotDupRow && (!latestUnlinkedRow || toTimestampMs(latestNotDupRow.updated_at) >= toTimestampMs(latestUnlinkedRow.updated_at))) {
      nextRelation = {
        relationRole: null,
        primaryReportId: null,
        supportingReportIds: [],
        relationStatus: 'not_duplicate',
        relationUpdatedAt: toIsoStringSafe(latestNotDupRow.updated_at ?? latestNotDupRow.created_at),
        relationUpdatedBy: latestNotDupRow.updated_by,
        relationReason: latestNotDupRow.reason ?? undefined,
      };
    } else if (latestUnlinkedRow) {
      nextRelation = {
        relationRole: null,
        primaryReportId: null,
        supportingReportIds: [],
        relationStatus: 'none',
        relationUpdatedAt: toIsoStringSafe(latestUnlinkedRow.updated_at ?? latestUnlinkedRow.created_at),
        relationUpdatedBy: latestUnlinkedRow.updated_by,
        relationReason: latestUnlinkedRow.reason ?? undefined,
      };
    } else {
      // No rows in report_relations for this report -> deterministic clean non-linked state
      // Never honor stale supporting_report_count or primary_report_id from laporan
      nextRelation = {
        relationRole: null,
        primaryReportId: null,
        supportingReportIds: [],
        relationStatus: 'none',
      };
    }

    // Reconcile duplicateAnalysis.candidates[].reviewStatus against authoritative report_relations
    const peers = pairStateForReport.get(report.id);
    let nextDuplicateAnalysis: DuplicateAnalysisResult | undefined = report.duplicateAnalysis;
    if (peers && peers.size > 0) {
      const existingCandidates = Array.isArray(report.duplicateAnalysis?.candidates)
        ? report.duplicateAnalysis!.candidates
        : [];
      const seenPeers = new Set<string>();
      const updatedCandidates = existingCandidates.map((cand) => {
        seenPeers.add(cand.candidateReportId);
        const relRow = peers.get(cand.candidateReportId);
        if (!relRow) {
          // If candidate previously said confirmed_related but report_relations no longer has active relation, clear to pending
          if (cand.reviewStatus === 'confirmed_related') {
            return { ...cand, reviewStatus: 'unlinked' as const };
          }
          return cand;
        }
        const mappedReviewStatus: DuplicateCandidateInfo['reviewStatus'] =
          relRow.relation_status === 'confirmed_supporting' || relRow.relation_status === 'related_pending'
            ? 'confirmed_related'
            : relRow.relation_status === 'not_duplicate'
            ? 'not_duplicate'
            : 'unlinked';
        return {
          ...cand,
          reviewStatus: mappedReviewStatus,
          reviewedBy: relRow.updated_by || cand.reviewedBy,
          reviewedAt: toIsoStringSafe(relRow.updated_at ?? relRow.created_at),
          reviewNote: relRow.reason ?? cand.reviewNote,
        };
      });

      // Ensure active/reviewed relation rows missing from candidates also reflect accurately
      for (const [peerId, relRow] of peers.entries()) {
        if (seenPeers.has(peerId)) continue;
        const peerReport = reportById.get(peerId);
        if (!peerReport) continue;
        const mappedReviewStatus: DuplicateCandidateInfo['reviewStatus'] =
          relRow.relation_status === 'confirmed_supporting' || relRow.relation_status === 'related_pending'
            ? 'confirmed_related'
            : relRow.relation_status === 'not_duplicate'
            ? 'not_duplicate'
            : 'unlinked';
        updatedCandidates.push(
          buildManualCandidateEntry(report, peerReport, mappedReviewStatus, {
            reviewedBy: relRow.updated_by || 'Posko CiGap',
            reviewedAt: toIsoStringSafe(relRow.updated_at ?? relRow.created_at),
            reviewNote: relRow.reason ?? undefined,
          })
        );
      }

      if (updatedCandidates.length > 0) {
        const base = report.duplicateAnalysis || {
          overallRisk: 'low' as const,
          topScore: 0,
          radiusMeters: 250,
          checkedAt: nextRelation.relationUpdatedAt || new Date().toISOString(),
          candidates: [],
        };
        nextDuplicateAnalysis = {
          ...base,
          candidates: updatedCandidates,
        };
      }
    } else if (report.duplicateAnalysis?.candidates?.some((c) => c.reviewStatus === 'confirmed_related')) {
      // No rows in report_relations for this report, clear stale confirmed_related markers
      nextDuplicateAnalysis = {
        ...report.duplicateAnalysis,
        candidates: report.duplicateAnalysis.candidates.map((c) =>
          c.reviewStatus === 'confirmed_related' ? { ...c, reviewStatus: 'unlinked' as const } : c
        ),
      };
    }

    return {
      ...report,
      primaryReportId: nextPrimaryReportId,
      supportingReportCount: nextSupportingCount,
      reportRelation: nextRelation,
      duplicateAnalysis: nextDuplicateAnalysis,
    };
  });
}

/**
 * Computes the complete set of desired `public.report_relations` upsert records from
 * the snapshot reports + existing `report_relations` rows so that:
 * - `confirmed_supporting`, `related_pending`, `not_duplicate`, and `unlinked` are all synced
 * - stale opposite-direction rows `(B, A)` are transitioned to `'unlinked'`
 * - previously active rows that were detached become `'unlinked'`
 * - cycles and multi-primary configurations fail closed before DB writes (unless migration mode)
 */
export function buildDesiredReportRelationSyncPlan(
  reports: readonly ReportItem[],
  existingPgRows: readonly PgReportRelationRow[],
  options: { idempotentMigrationMode?: boolean } = {}
): DesiredReportRelationRecord[] {
  const reportById = new Map(reports.map((r) => [r.id, r]));
  const validReportIds = new Set(reports.map((r) => r.id));
  const upsertsByDirectionalKey = new Map<string, DesiredReportRelationRecord>();

  const setRecord = (rec: DesiredReportRelationRecord) => {
    if (rec.primaryReportId === rec.relatedReportId) return;
    if (!validReportIds.has(rec.primaryReportId) || !validReportIds.has(rec.relatedReportId)) return;
    upsertsByDirectionalKey.set(`${rec.primaryReportId}->${rec.relatedReportId}`, rec);
  };

  // 1. Collect active confirmed_supporting edges (supporting -> primary)
  const confirmedEdges = new Map<string, { primaryId: string; supportingId: string; updatedBy: string; reason: string | null }>();
  for (const r of reports) {
    if (r.status === 'ditolak') continue;
    const rel = r.reportRelation;
    if (rel?.relationStatus === 'confirmed_supporting') {
      const pId = (r.primaryReportId ?? rel.primaryReportId ?? '').trim();
      if (pId && pId !== r.id && validReportIds.has(pId)) {
        const primaryRep = reportById.get(pId);
        if (primaryRep && primaryRep.status !== 'ditolak') {
          confirmedEdges.set(`${pId}->${r.id}`, {
            primaryId: pId,
            supportingId: r.id,
            updatedBy: rel.relationUpdatedBy || primaryRep.reportRelation?.relationUpdatedBy || 'Posko CiGap',
            reason: rel.relationReason ?? primaryRep.reportRelation?.relationReason ?? null,
          });
        }
      }

      if (Array.isArray(rel.supportingReportIds)) {
        for (const sidRaw of rel.supportingReportIds) {
          const sid = typeof sidRaw === 'string' ? sidRaw.trim() : '';
          if (!sid || sid === r.id || !validReportIds.has(sid)) continue;
          const supRep = reportById.get(sid);
          if (!supRep || supRep.status === 'ditolak') continue;
          // In migration mode only, tolerate legacy stale arrays if supporting report already points elsewhere;
          // in runtime mode, fail closed via the confirmed graph conflict check below.
          if (
            options.idempotentMigrationMode &&
            supRep.primaryReportId &&
            supRep.primaryReportId !== r.id
          ) {
            continue;
          }
          if (!confirmedEdges.has(`${r.id}->${sid}`)) {
            confirmedEdges.set(`${r.id}->${sid}`, {
              primaryId: r.id,
              supportingId: sid,
              updatedBy: rel.relationUpdatedBy || supRep.reportRelation?.relationUpdatedBy || 'Posko CiGap',
              reason: rel.relationReason ?? supRep.reportRelation?.relationReason ?? null,
            });
          }
        }
      }
    }
  }

  // Validate confirmed graph invariants before writing (fail closed!)
  if (!options.idempotentMigrationMode) {
    const primariesSeenForSupporting = new Map<string, string>();
    const childrenSeen = new Map<string, Set<string>>();
    for (const edge of confirmedEdges.values()) {
      const prevPrimary = primariesSeenForSupporting.get(edge.supportingId);
      if (prevPrimary && prevPrimary !== edge.primaryId) {
        throw new Error(
          `Konflik relasi PostgreSQL: laporan #${edge.supportingId} memiliki lebih dari satu laporan utama (#${prevPrimary} dan #${edge.primaryId}).`
        );
      }
      primariesSeenForSupporting.set(edge.supportingId, edge.primaryId);

      const ch = childrenSeen.get(edge.primaryId) || new Set<string>();
      ch.add(edge.supportingId);
      childrenSeen.set(edge.primaryId, ch);
    }

    for (const edge of confirmedEdges.values()) {
      if (primariesSeenForSupporting.has(edge.primaryId)) {
        throw new Error(
          `Konflik rantai relasi PostgreSQL: laporan utama #${edge.primaryId} juga tercatat sebagai pendukung #${primariesSeenForSupporting.get(edge.primaryId)}.`
        );
      }
      if ((childrenSeen.get(edge.supportingId)?.size ?? 0) > 0) {
        throw new Error(
          `Konflik rantai relasi PostgreSQL: laporan pendukung #${edge.supportingId} juga memiliki laporan pendukung.`
        );
      }
    }
  }

  const confirmedPairKeys = new Set<string>();
  for (const edge of confirmedEdges.values()) {
    confirmedPairKeys.add(canonicalPairKey(edge.primaryId, edge.supportingId));
    setRecord({
      id: buildDeterministicRelationId(edge.primaryId, edge.supportingId),
      primaryReportId: edge.primaryId,
      relatedReportId: edge.supportingId,
      relationStatus: 'confirmed_supporting',
      updatedBy: edge.updatedBy,
      reason: edge.reason,
    });

    // If an opposite-direction row exists in PostgreSQL, mark it 'unlinked' so zero stale reverse active links remain
    const oppositeExisting = existingPgRows.find(
      (row) =>
        row.primary_report_id === edge.supportingId &&
        row.related_report_id === edge.primaryId &&
        row.relation_status !== 'unlinked'
    );
    if (oppositeExisting) {
      setRecord({
        id: oppositeExisting.id,
        primaryReportId: oppositeExisting.primary_report_id,
        relatedReportId: oppositeExisting.related_report_id,
        relationStatus: 'unlinked',
        updatedBy: edge.updatedBy,
        reason: 'Arah relasi diperbarui pada transaksi terbaru',
      });
    }
  }

  // 2. Index existing PostgreSQL rows by canonical pair for non-confirmed transition reconciliation
  const existingByPair = new Map<string, PgReportRelationRow[]>();
  for (const row of existingPgRows) {
    const key = canonicalPairKey(row.primary_report_id, row.related_report_id);
    const list = existingByPair.get(key) || [];
    list.push(row);
    existingByPair.set(key, list);
  }

  // 3. Collect symmetric review intents from duplicateAnalysis.candidates (related_pending, not_duplicate, unlinked)
  interface CandidateIntent {
    pairFirst: string;
    pairSecond: string;
    reviewStatus: DuplicateCandidateInfo['reviewStatus'];
    reviewedAtMs: number;
    updatedBy: string;
    reason: string | null;
  }
  const intentByPair = new Map<string, CandidateIntent>();

  for (const r of reports) {
    const cands = r.duplicateAnalysis?.candidates;
    if (!Array.isArray(cands)) continue;
    for (const c of cands) {
      if (!c || !c.candidateReportId || c.candidateReportId === r.id) continue;
      if (!validReportIds.has(c.candidateReportId)) continue;
      if (c.reviewStatus === 'pending') continue;
      const key = canonicalPairKey(r.id, c.candidateReportId);
      if (confirmedPairKeys.has(key)) continue;

      const [pairFirst, pairSecond] = canonicalPairTuple(r.id, c.candidateReportId);
      const tsMs = Math.max(
        toTimestampMs(c.reviewedAt),
        toTimestampMs(r.reportRelation?.relationUpdatedAt)
      );
      const nextIntent: CandidateIntent = {
        pairFirst,
        pairSecond,
        reviewStatus: c.reviewStatus,
        reviewedAtMs: tsMs,
        updatedBy: c.reviewedBy || r.reportRelation?.relationUpdatedBy || 'Posko CiGap',
        reason: c.reviewNote ?? r.reportRelation?.relationReason ?? null,
      };
      const prev = intentByPair.get(key);
      if (!prev || nextIntent.reviewedAtMs >= prev.reviewedAtMs) {
        intentByPair.set(key, nextIntent);
      }
    }
  }

  for (const [pairKey, intent] of intentByPair.entries()) {
    const existingRows = existingByPair.get(pairKey) || [];
    const repFirst = reportById.get(intent.pairFirst);
    const repSecond = reportById.get(intent.pairSecond);

    if (intent.reviewStatus === 'confirmed_related') {
      const bothNonRejected = repFirst?.status !== 'ditolak' && repSecond?.status !== 'ditolak';

      if (bothNonRejected) {
        const canonicalExisting = existingRows.find(
          (row) =>
            row.primary_report_id === intent.pairFirst &&
            row.related_report_id === intent.pairSecond
        );
        setRecord({
          id: canonicalExisting?.id || buildDeterministicRelationId(intent.pairFirst, intent.pairSecond),
          primaryReportId: intent.pairFirst,
          relatedReportId: intent.pairSecond,
          relationStatus: 'related_pending',
          updatedBy: intent.updatedBy,
          reason: intent.reason,
        });
        for (const row of existingRows) {
          if (
            (row.primary_report_id !== intent.pairFirst || row.related_report_id !== intent.pairSecond) &&
            row.relation_status !== 'unlinked'
          ) {
            setRecord({
              id: row.id,
              primaryReportId: row.primary_report_id,
              relatedReportId: row.related_report_id,
              relationStatus: 'unlinked',
              updatedBy: intent.updatedBy,
              reason: intent.reason,
            });
          }
        }
      } else {
        // Rejected report cannot stay active in related_pending -> unlink any previously active DB rows
        for (const row of existingRows) {
          if (row.relation_status === 'confirmed_supporting' || row.relation_status === 'related_pending') {
            setRecord({
              id: row.id,
              primaryReportId: row.primary_report_id,
              relatedReportId: row.related_report_id,
              relationStatus: 'unlinked',
              updatedBy: intent.updatedBy,
              reason: intent.reason,
            });
          }
        }
      }
      continue;
    }

    if (intent.reviewStatus === 'not_duplicate') {
      const targetRow =
        existingRows.find(
          (row) =>
            row.primary_report_id === intent.pairFirst &&
            row.related_report_id === intent.pairSecond
        ) || existingRows[0];

      if (targetRow) {
        setRecord({
          id: targetRow.id,
          primaryReportId: targetRow.primary_report_id,
          relatedReportId: targetRow.related_report_id,
          relationStatus: 'not_duplicate',
          updatedBy: intent.updatedBy,
          reason: intent.reason,
        });
        for (const row of existingRows) {
          if (row.id !== targetRow.id && row.relation_status !== 'unlinked') {
            setRecord({
              id: row.id,
              primaryReportId: row.primary_report_id,
              relatedReportId: row.related_report_id,
              relationStatus: 'unlinked',
              updatedBy: intent.updatedBy,
              reason: intent.reason,
            });
          }
        }
      } else {
        setRecord({
          id: buildDeterministicRelationId(intent.pairFirst, intent.pairSecond),
          primaryReportId: intent.pairFirst,
          relatedReportId: intent.pairSecond,
          relationStatus: 'not_duplicate',
          updatedBy: intent.updatedBy,
          reason: intent.reason,
        });
      }
      continue;
    }

    if (intent.reviewStatus === 'unlinked') {
      if (existingRows.length > 0) {
        for (const row of existingRows) {
          setRecord({
            id: row.id,
            primaryReportId: row.primary_report_id,
            relatedReportId: row.related_report_id,
            relationStatus: 'unlinked',
            updatedBy: intent.updatedBy,
            reason: intent.reason,
          });
        }
      } else {
        setRecord({
          id: buildDeterministicRelationId(intent.pairFirst, intent.pairSecond),
          primaryReportId: intent.pairFirst,
          relatedReportId: intent.pairSecond,
          relationStatus: 'unlinked',
          updatedBy: intent.updatedBy,
          reason: intent.reason,
        });
      }
    }
  }

  // 4. Reconcile any existing active PostgreSQL rows that are no longer active in snapshot.reports -> mark 'unlinked'
  for (const row of existingPgRows) {
    if (!validReportIds.has(row.primary_report_id) || !validReportIds.has(row.related_report_id)) {
      continue;
    }
    const dirKey = `${row.primary_report_id}->${row.related_report_id}`;
    if (upsertsByDirectionalKey.has(dirKey)) continue;
    if (row.relation_status === 'confirmed_supporting' || row.relation_status === 'related_pending') {
      setRecord({
        id: row.id,
        primaryReportId: row.primary_report_id,
        relatedReportId: row.related_report_id,
        relationStatus: 'unlinked',
        updatedBy:
          reportById.get(row.related_report_id)?.reportRelation?.relationUpdatedBy ||
          reportById.get(row.primary_report_id)?.reportRelation?.relationUpdatedBy ||
          row.updated_by ||
          'Posko CiGap',
        reason:
          reportById.get(row.related_report_id)?.reportRelation?.relationReason ||
          'Relasi dinonaktifkan saat sinkronisasi status laporan',
      });
    }
  }

  return Array.from(upsertsByDirectionalKey.values());
}
