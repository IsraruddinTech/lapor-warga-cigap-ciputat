import type {
  DuplicateAnalysisResult,
  DuplicateCandidateInfo,
  DuplicateRiskLevel,
  ReportCategory,
  ReportItem,
} from '../src/types.ts';
import { calculateDistanceMeters } from '../src/utils/fakeReportVerifier.ts';

export const DEFAULT_DUPLICATE_RADIUS_METERS = 250;
export const EXTENDED_CANDIDATE_SEARCH_METERS = 500;

const INDONESIAN_STOPWORDS = new Set([
  'di',
  'ke',
  'dari',
  'yang',
  'dan',
  'atau',
  'pada',
  'untuk',
  'dengan',
  'ini',
  'itu',
  'ada',
  'sudah',
  'belum',
  'sangat',
  'sekali',
  'agak',
  'kurang',
  'warga',
  'ciputat',
  'tangsel',
  'selatan',
  'tangerang',
  'mohon',
  'tolong',
  'segera',
  'lapor',
  'laporan',
  'pengaduan',
  'terkait',
  'masalah',
  'kondisi',
  'lokasi',
  'wilayah',
  'kecamatan',
  'kelurahan',
  'area',
  'sekitar',
  'dekat',
  'depan',
  'belakang',
  'samping',
  'arah',
  'bisa',
  'akan',
  'oleh',
  'karena',
  'agar',
  'supaya',
  'saat',
  'hari',
  'jam',
  'banyak',
  'sering',
  'perlu',
  'tidak',
  'bukan',
  'juga',
  'sudah',
  'masih',
]);

const CIVIC_FACILITY_KEYWORDS = [
  'jalan',
  'aspal',
  'lubang',
  'amblas',
  'paving',
  'trotoar',
  'bahu',
  'lampu',
  'pju',
  'tiang',
  'bohlam',
  'kabel',
  'gelap',
  'sampah',
  'tps',
  'limbah',
  'tumpukan',
  'bau',
  'drainase',
  'got',
  'gorong',
  'saluran',
  'selokan',
  'banjir',
  'genangan',
  'air',
  'jembatan',
  'halte',
  'taman',
  'pagar',
  'rambu',
  'marka',
  'loket',
  'antrean',
  'ktp',
  'kk',
  'puskesmas',
  'sekolah',
  'pasar',
  'masjid',
  'kelurahan',
  'posko',
  'parkir',
  'pk5',
  'pedagang',
  'pohon',
  'tumbang',
];

export type CategoryFamily =
  | 'road_drainage_infra'
  | 'street_lighting'
  | 'waste_environment'
  | 'public_service'
  | 'order_security'
  | 'other';

export function normalizeCategoryFamily(
  category: ReportCategory | string,
  subtype?: string
): CategoryFamily {
  const cat = String(category || '').trim().toLowerCase();
  const sub = String(subtype || '').trim().toLowerCase();

  if (cat === 'lampu_mati' || sub.includes('pju') || sub.includes('lampu')) {
    return 'street_lighting';
  }
  if (cat === 'sampah_menumpuk' || sub.includes('sampah') || sub.includes('limbah') || sub.includes('tps')) {
    return 'waste_environment';
  }
  if (cat === 'drainase_tersumbat' || sub.includes('drainase') || sub.includes('saluran') || sub.includes('banjir') || sub.includes('got')) {
    return 'road_drainage_infra';
  }
  if (cat === 'jalan_rusak' || cat === 'fasilitas_rusak') {
    return 'road_drainage_infra';
  }
  if (cat === 'infrastruktur_fasilitas') {
    if (sub.includes('lampu') || sub.includes('penerangan')) return 'street_lighting';
    return 'road_drainage_infra';
  }
  if (cat === 'lingkungan') {
    if (sub.includes('drainase') || sub.includes('banjir') || sub.includes('saluran')) {
      return 'road_drainage_infra';
    }
    return 'waste_environment';
  }
  if (cat === 'pelayanan_publik') return 'public_service';
  if (cat === 'ketertiban_keamanan') return 'order_security';
  return 'other';
}

function normalizeToken(raw: string): string {
  let token = raw
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
  if (!token) return '';
  // Minimal deterministic Indonesian prefix stripping for common verbs/adjectives
  if (token.length >= 6) {
    if (token.startsWith('ber')) token = token.slice(3);
    else if (token.startsWith('ter')) token = token.slice(3);
    else if (token.startsWith('men')) token = token.slice(3);
    else if (token.startsWith('mem')) token = token.slice(3);
    else if (token.startsWith('meng')) token = token.slice(4);
    else if (token.startsWith('pem')) token = token.slice(3);
  }
  if (token.length >= 6 && token.endsWith('an')) {
    const stem = token.slice(0, -2);
    if (stem.length >= 4) token = stem;
  }
  return token;
}

export function tokenizeIndonesianText(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const rawTokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !INDONESIAN_STOPWORDS.has(t));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawTokens) {
    const norm = normalizeToken(raw);
    if (norm.length >= 2 && !INDONESIAN_STOPWORDS.has(norm) && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

export function extractFacilityKeywords(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const lower = text.toLowerCase();
  const tokens = new Set(tokenizeIndonesianText(lower));
  const matched: string[] = [];
  for (const kw of CIVIC_FACILITY_KEYWORDS) {
    const normKw = normalizeToken(kw);
    if (lower.includes(kw) || tokens.has(kw) || (normKw && tokens.has(normKw))) {
      matched.push(kw);
    }
  }
  return matched;
}

export function computeTokenOverlapSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) {
      overlap += 1;
      continue;
    }
    // Check substring stem match for compound tokens (>= 5 chars)
    if (t.length >= 5) {
      for (const b of setB) {
        if (b.length >= 5 && (b.includes(t) || t.includes(b))) {
          overlap += 0.75;
          break;
        }
      }
    }
  }
  if (overlap <= 0) return 0;
  const unionSize = new Set([...setA, ...setB]).size;
  const jaccard = unionSize > 0 ? overlap / unionSize : 0;
  const dice = (2 * overlap) / (setA.size + setB.size);
  return Math.min(1, Math.round((0.45 * jaccard + 0.55 * dice) * 100) / 100);
}

function parseReportTimestampMs(rep: Pick<ReportItem, 'createdAtIso'>): number | null {
  if (rep.createdAtIso) {
    const parsed = Date.parse(rep.createdAtIso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isValidCoordinates(
  coords: { lat?: number; lng?: number } | null | undefined
): coords is { lat: number; lng: number } {
  return Boolean(
    coords &&
      typeof coords.lat === 'number' &&
      Number.isFinite(coords.lat) &&
      typeof coords.lng === 'number' &&
      Number.isFinite(coords.lng)
  );
}

export interface DuplicateDetectorInput {
  reportId?: string;
  title: string;
  description: string;
  category: ReportCategory;
  subtype?: string;
  locationName?: string;
  coordinates: { lat: number; lng: number };
  submittedAtIso?: string;
  existingReports: readonly ReportItem[];
  radiusMeters?: number;
}

export function analyzeReportDuplicates(
  input: DuplicateDetectorInput
): DuplicateAnalysisResult {
  const checkedAt = input.submittedAtIso || new Date().toISOString();
  const radiusMeters = input.radiusMeters ?? DEFAULT_DUPLICATE_RADIUS_METERS;

  if (!isValidCoordinates(input.coordinates) || !Array.isArray(input.existingReports)) {
    return {
      overallRisk: 'low',
      topScore: 0,
      radiusMeters,
      checkedAt,
      candidates: [],
    };
  }

  const submittedMs = Date.parse(checkedAt);
  const effectiveNowMs = Number.isFinite(submittedMs) ? submittedMs : Date.now();
  const inputTitleTokens = tokenizeIndonesianText(`${input.title} ${input.locationName || ''}`);
  const inputDescTokens = tokenizeIndonesianText(input.description);
  const inputKeywords = extractFacilityKeywords(
    `${input.title} ${input.description} ${input.subtype || ''} ${input.locationName || ''}`
  );
  const inputFamily = normalizeCategoryFamily(input.category, input.subtype);
  const inputSubtypeLower = (input.subtype || '').trim().toLowerCase();

  const candidates: DuplicateCandidateInfo[] = [];

  for (const existing of input.existingReports) {
    if (!existing) continue;
    if (input.reportId && existing.id === input.reportId) continue;
    // Never treat quarantined/rejected reports as primary/duplicate clusters
    if (existing.status === 'ditolak' || existing.verification?.isSuspectedFake) continue;
    if (!isValidCoordinates(existing.coordinates)) continue;

    const distanceMeters = Math.round(
      calculateDistanceMeters(
        input.coordinates.lat,
        input.coordinates.lng,
        existing.coordinates.lat,
        existing.coordinates.lng
      )
    );

    // Beyond extended search radius (500m), treat as distinct geographical event
    if (distanceMeters > EXTENDED_CANDIDATE_SEARCH_METERS) continue;

    const withinRadius250m = distanceMeters <= radiusMeters;
    const categoryMatch = existing.category === input.category;
    const existingFamily = normalizeCategoryFamily(existing.category, existing.subtype);
    const categoryFamilyMatch = categoryMatch || (inputFamily !== 'other' && inputFamily === existingFamily);
    const existingSubtypeLower = (existing.subtype || '').trim().toLowerCase();
    const subtypeMatch =
      Boolean(inputSubtypeLower && existingSubtypeLower) &&
      (inputSubtypeLower === existingSubtypeLower ||
        inputSubtypeLower.includes(existingSubtypeLower) ||
        existingSubtypeLower.includes(inputSubtypeLower));

    const existingTitleTokens = tokenizeIndonesianText(
      `${existing.title} ${existing.locationName || ''}`
    );
    const existingDescTokens = tokenizeIndonesianText(existing.description);
    const existingKeywords = extractFacilityKeywords(
      `${existing.title} ${existing.description} ${existing.subtype || ''} ${existing.locationName || ''}`
    );

    const titleSimilarity = computeTokenOverlapSimilarity(inputTitleTokens, existingTitleTokens);
    const descriptionSimilarity = computeTokenOverlapSimilarity(
      inputDescTokens,
      existingDescTokens
    );
    const sharedFacilityKeywords = inputKeywords.filter((kw) => existingKeywords.includes(kw));

    // Outside initial 250m radius: only surface as candidate when category family aligns AND textual content strongly overlaps
    if (
      !withinRadius250m &&
      (!categoryFamilyMatch || (titleSimilarity < 0.4 && descriptionSimilarity < 0.35))
    ) {
      continue;
    }

    const existingMs = parseReportTimestampMs(existing);
    const timeDeltaHours =
      existingMs !== null
        ? Math.max(0, Math.round(((effectiveNowMs - existingMs) / (1000 * 60 * 60)) * 10) / 10)
        : null;
    const candidateCompleted = existing.status === 'selesai';

    // Deterministic multi-signal score (0-100)
    let score = 0;
    let distanceScore = 0;
    const reasons: string[] = [];

    if (distanceMeters <= 50) {
      distanceScore = 34;
      reasons.push(`Jarak lokasi sangat dekat (${distanceMeters} m, dalam radius <= 250 m).`);
    } else if (distanceMeters <= 125) {
      distanceScore = 28;
      reasons.push(`Jarak lokasi berdekatan (${distanceMeters} m, dalam radius 250 m).`);
    } else if (withinRadius250m) {
      distanceScore = 22;
      reasons.push(`Jarak lokasi berada dalam radius awal 250 m (${distanceMeters} m).`);
    } else {
      distanceScore = 10;
      reasons.push(`Jarak lokasi di batas penyangga (${distanceMeters} m, di luar radius 250 m).`);
    }
    score += distanceScore;

    if (categoryMatch) {
      score += 18;
      reasons.push(`Kategori laporan sama (${input.category.replace(/_/g, ' ')}).`);
    } else if (categoryFamilyMatch) {
      score += 13;
      reasons.push('Rumpun kategori penanganan serupa.');
    } else {
      score -= 12;
    }

    if (subtypeMatch) {
      score += 6;
      reasons.push(`Subkategori sama (${existing.subtype}).`);
    }

    if (titleSimilarity >= 0.6) {
      score += 18;
      reasons.push(`Kemiripan judul tinggi (${Math.round(titleSimilarity * 100)}%).`);
    } else if (titleSimilarity >= 0.3) {
      score += 11;
      reasons.push(`Kemiripan judul sedang (${Math.round(titleSimilarity * 100)}%).`);
    } else if (titleSimilarity >= 0.15) {
      score += 5;
    }

    if (descriptionSimilarity >= 0.5) {
      score += 16;
      reasons.push(`Kemiripan deskripsi tinggi (${Math.round(descriptionSimilarity * 100)}%).`);
    } else if (descriptionSimilarity >= 0.25) {
      score += 10;
      reasons.push(`Kemiripan deskripsi sedang (${Math.round(descriptionSimilarity * 100)}%).`);
    } else if (descriptionSimilarity >= 0.12) {
      score += 4;
    }

    if (sharedFacilityKeywords.length >= 2) {
      score += 12;
      reasons.push(
        `Kata kunci objek/fasilitas sama (${sharedFacilityKeywords.slice(0, 4).join(', ')}).`
      );
    } else if (sharedFacilityKeywords.length === 1) {
      score += 6;
      reasons.push(`Kata kunci objek terkait (${sharedFacilityKeywords[0]}).`);
    }

    if (timeDeltaHours !== null) {
      if (timeDeltaHours <= 72) {
        score += 5;
        reasons.push('Waktu pengiriman berdekatan (<= 72 jam).');
      } else if (timeDeltaHours <= 24 * 14) {
        score += 2;
      } else if (timeDeltaHours > 24 * 30) {
        score -= 12;
        reasons.push('Laporan kandidat dikirim lebih dari 30 hari lalu.');
      }
    }

    if (candidateCompleted) {
      score -= 22;
      reasons.push('Laporan kandidat berstatus selesai sehingga bobot duplikasi diturunkan.');
    }

    // Prevent false high classification from coordinates + category alone without textual/object alignment
    const hasMeaningfulContentOverlap =
      titleSimilarity >= 0.35 ||
      descriptionSimilarity >= 0.22 ||
      sharedFacilityKeywords.length >= 2;

    if (!hasMeaningfulContentOverlap && score > 62) {
      score = 62;
      reasons.push('Konten judul/deskripsi/kata kunci objek berbeda — ditahan pada tingkat sedang.');
    }

    if (!withinRadius250m && score > 65) {
      score = 65;
    }

    if (!categoryFamilyMatch && score > 38) {
      score = 38;
    }

    if (candidateCompleted && score > 60) {
      score = 60;
    }

    const boundedScore = Math.max(0, Math.min(100, Math.round(score)));

    // Keep meaningful candidates: within 250m same-family OR score >= 35
    if (!withinRadius250m && boundedScore < 42) {
      continue;
    }
    if (!categoryFamilyMatch && boundedScore < 32) {
      continue;
    }

    let riskLevel: DuplicateRiskLevel = 'low';
    if (boundedScore >= 72) {
      riskLevel = 'high';
    } else if (boundedScore >= 42) {
      riskLevel = 'medium';
    }

    candidates.push({
      candidateReportId: existing.id,
      candidateTitle: existing.title,
      candidateCategory: existing.category,
      candidateSubtype: existing.subtype,
      candidateStatus: existing.status,
      candidateCreatedAt: existing.createdAt,
      candidateCreatedAtIso: existing.createdAtIso,
      distanceMeters,
      similarityScore: boundedScore,
      riskLevel,
      matchReasons: reasons,
      indicators: {
        withinRadius250m,
        distanceScore,
        categoryMatch,
        categoryFamilyMatch,
        subtypeMatch,
        titleSimilarity,
        descriptionSimilarity,
        sharedFacilityKeywords,
        timeDeltaHours,
        candidateCompleted,
      },
      checkedAt,
      reviewStatus: 'pending',
    });
  }

  candidates.sort((a, b) => {
    if (b.similarityScore !== a.similarityScore) {
      return b.similarityScore - a.similarityScore;
    }
    return a.distanceMeters - b.distanceMeters;
  });

  const topCandidates = candidates.slice(0, 8);
  const topScore = topCandidates[0]?.similarityScore ?? 0;
  let overallRisk: DuplicateRiskLevel = 'low';
  if (topCandidates.some((c) => c.riskLevel === 'high')) {
    overallRisk = 'high';
  } else if (topCandidates.some((c) => c.riskLevel === 'medium')) {
    overallRisk = 'medium';
  }

  return {
    overallRisk,
    topScore,
    radiusMeters,
    checkedAt,
    candidates: topCandidates,
  };
}
