import type {
  DuplicateAnalysisResult,
  FakeReportVerification,
  KelurahanCiputat,
  PhotoValidationStatus,
  ReportCategory,
  ReportItem,
} from '../types.ts';
import {
  CIPUTAT_DISTRICT_BBOX,
  validateCiputatCoordinate,
} from './ciputatGeo.ts';

/**
 * Batas Koordinat Geografis Wilayah Kecamatan Ciputat (berasal dari poligon OpenStreetMap ODbL)
 */
export const CIPUTAT_BOUNDS = CIPUTAT_DISTRICT_BBOX;

/**
 * Kata Kunci Fasilitas Publik Ciputat (Memastikan isi laporan bukan spam/teks acak)
 */
const CIVIC_KEYWORDS = [
  'jalan', 'rusak', 'aspal', 'lubang', 'amblas', 'paving',
  'lampu', 'pju', 'mati', 'padam', 'gelap', 'tiang', 'bohlam',
  'sampah', 'bau', 'tumpukan', 'limbah', 'liar', 'plastik', 'kotor',
  'drainase', 'banjir', 'genangan', 'air', 'got', 'saluran', 'mampet', 'tersumbat', 'gorong',
  'trotoar', 'fasilitas', 'tutup', 'grating', 'halte', 'taman', 'pagar',
  'kelurahan', 'pelayanan', 'antrean', 'ktp', 'kk', 'loket', 'petugas', 'kantor'
];

/**
 * Kata/Pola Terindikasi Spam / Teks Main-main
 */
const SPAM_PATTERNS = [
  /(.)\1{4,}/i, // 5 karakter berturut-turut sama (e.g. "aaaaaa", "zzzzzz")
  /^(test|testing|coba|cobaan|asdf|qwerty|12345|halo|hai|p|tes)\b/i,
  /\b(judi|slot|gacor|pinjol|promo|diskon|bokep|porno)\b/i,
];

/**
 * Menghitung jarak perkiraan (Haversine formula) dalam meter antara 2 titik koordinat
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3; // radius bumi dalam meter
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

export interface VerificationInput {
  title: string;
  description: string;
  category: ReportCategory;
  kelurahan: KelurahanCiputat;
  coordinates: { lat: number; lng: number };
  photoUrl: string;
  photoValidationStatus?: PhotoValidationStatus;
  reporterPhone?: string;
  reporterEmailVerified?: boolean;
  isAnonymous: boolean;
  existingReports?: ReportItem[];
  duplicateAnalysis?: DuplicateAnalysisResult;
}

/**
 * Algoritma Penilaian Indikator Awal & Perlindungan Laporan CIGAP
 */
export function verifyReportAuthenticity(input: VerificationInput): FakeReportVerification {
  const reasons: string[] = [];
  let trustScore = 100;

  // 1. Verifikasi Wilayah Layanan Berbasis Poligon Administratif Kecamatan Ciputat
  const hasValidCoords =
    Boolean(input.coordinates) &&
    typeof input.coordinates.lat === 'number' &&
    Number.isFinite(input.coordinates.lat) &&
    typeof input.coordinates.lng === 'number' &&
    Number.isFinite(input.coordinates.lng);

  const boundaryCheck = hasValidCoords
    ? validateCiputatCoordinate(input.coordinates.lat, input.coordinates.lng)
    : null;

  const isGpsInsideCiputat = Boolean(boundaryCheck?.isInsideServiceArea);

  if (!hasValidCoords) {
    reasons.push('Koordinat titik kejadian belum valid.');
  } else if (boundaryCheck?.status === 'boundary_needs_confirmation') {
    reasons.push(
      `Titik kejadian berada sangat dekat dengan batas administratif Kecamatan Ciputat (±${boundaryCheck.distanceToBoundaryMeters} m dari Kel. ${boundaryCheck.nearestKelurahan}) — perlu konfirmasi petugas.`
    );
  } else if (!isGpsInsideCiputat) {
    reasons.push(
      'Titik koordinat berada di luar batas wilayah layanan Kecamatan Ciputat (bukan indikator hoaks, perlu koreksi cakupan layanan).'
    );
  }

  // 2. Validasi Teknis Foto Bukti (bukan klaim keaslian dunia nyata)
  let isPhotoTechnicallyValid = false;
  if (!input.photoUrl || input.photoUrl.trim() === '') {
    trustScore -= 30;
    reasons.push('Tidak ada foto bukti lapangan yang dilampirkan.');
  } else if (input.photoValidationStatus === 'invalid') {
    trustScore -= 35;
    reasons.push('Berkas foto tidak lolos pemeriksaan teknis format/struktur file gambar.');
  } else if (input.photoValidationStatus === 'needs_review') {
    isPhotoTechnicallyValid = true;
    trustScore -= 5;
    reasons.push('Foto valid secara teknis namun memerlukan pemeriksaan visual oleh petugas.');
  } else {
    isPhotoTechnicallyValid = true;
  }

  // 3. Analisis Anti-Spam & Kualitas Teks
  let antiSpamScore = 100;
  const combinedText = `${input.title} ${input.description}`.toLowerCase();

  if (input.title.trim().length < 8) {
    antiSpamScore -= 30;
    reasons.push('Judul laporan terlalu singkat (kurang dari 8 karakter).');
  }

  if (input.description.trim().length < 15) {
    antiSpamScore -= 20;
    reasons.push('Deskripsi kondisi lapangan kurang spesifik.');
  }

  let hasSpamPattern = false;
  for (const pattern of SPAM_PATTERNS) {
    if (pattern.test(combinedText)) {
      hasSpamPattern = true;
      break;
    }
  }

  if (hasSpamPattern) {
    antiSpamScore -= 45;
    trustScore -= 35;
    reasons.push('Terdeteksi pola kata acak/spam/tidak bermakna pada narasi laporan.');
  }

  const matchedKeywords = CIVIC_KEYWORDS.filter((kw) => combinedText.includes(kw));
  if (matchedKeywords.length === 0) {
    antiSpamScore -= 20;
    trustScore -= 15;
    reasons.push('Tidak ditemukan istilah fasilitas publik/kondisi lingkungan yang relevan.');
  }

  // 4. Deteksi Duplikasi Laporan (Mengutamakan hasil Smart Duplicate Detection jika tersedia)
  let duplicateRisk: 'rendah' | 'sedang' | 'tinggi' = 'rendah';
  let duplicateReportId: string | undefined;

  if (input.duplicateAnalysis && input.duplicateAnalysis.candidates.length > 0) {
    const topCandidate = input.duplicateAnalysis.candidates[0];
    duplicateReportId = topCandidate.candidateReportId;
    if (input.duplicateAnalysis.overallRisk === 'high') {
      duplicateRisk = 'tinggi';
      trustScore -= 8;
      reasons.push(
        `Terdeteksi kandidat laporan serupa (#${topCandidate.candidateReportId}, ${topCandidate.distanceMeters} m, skor kemiripan ${topCandidate.similarityScore}/100) untuk ditinjau petugas tanpa penggabungan otomatis.`
      );
    } else if (input.duplicateAnalysis.overallRisk === 'medium') {
      duplicateRisk = 'sedang';
      reasons.push(
        `Ditemukan laporan berdekatan (#${topCandidate.candidateReportId}, ${topCandidate.distanceMeters} m) sebagai referensi petugas.`
      );
    }
  } else if (hasValidCoords && input.existingReports && input.existingReports.length > 0) {
    const nearbyReports = input.existingReports.filter((rep) => {
      if (rep.status === 'ditolak' || rep.category !== input.category) return false;
      if (
        !rep.coordinates ||
        typeof rep.coordinates.lat !== 'number' ||
        !Number.isFinite(rep.coordinates.lat) ||
        typeof rep.coordinates.lng !== 'number' ||
        !Number.isFinite(rep.coordinates.lng)
      ) {
        return false;
      }
      const distance = calculateDistanceMeters(
        input.coordinates.lat,
        input.coordinates.lng,
        rep.coordinates.lat,
        rep.coordinates.lng
      );
      return distance <= 250;
    });

    if (nearbyReports.length >= 2) {
      duplicateRisk = 'tinggi';
      duplicateReportId = nearbyReports[0].id;
      trustScore -= 8;
      reasons.push(
        `Terdeteksi beberapa laporan kategori sama di radius <=250 m (#${nearbyReports[0].id}) untuk peninjauan petugas.`
      );
    } else if (nearbyReports.length === 1) {
      duplicateRisk = 'sedang';
      duplicateReportId = nearbyReports[0].id;
    }
  }

  // 5. Validasi Kontak Pelapor
  let contactVerified = false;

  if (input.isAnonymous) {
    contactVerified = true;
  } else {
    const emailVerified = input.reporterEmailVerified === true;
    const rawPhone = input.reporterPhone?.trim() ?? '';

    if (rawPhone) {
      const cleanPhone = rawPhone.replace(/[\s-]/g, '');
      const phoneRegex = /^(\+62|62|08)[1-9][0-9]{7,11}$/;

      if (phoneRegex.test(cleanPhone)) {
        contactVerified = true;
      } else {
        trustScore -= 10;
        reasons.push(
          'Format nomor telepon / WhatsApp pelapor tidak valid (bukan standar Indonesia).'
        );
      }
    } else if (!emailVerified) {
      trustScore -= 5;
    }

    if (emailVerified) {
      contactVerified = true;
    }
  }

  // Normalisasi skor (0 - 100)
  trustScore = Math.max(10, Math.min(100, trustScore));

  const isSuspectedFake = trustScore < 50;
  let verdict: 'valid' | 'perlu_tinjauan' | 'terindikasi_palsu' = 'valid';
  if (trustScore >= 80) {
    verdict = 'valid';
  } else if (trustScore >= 50) {
    verdict = 'perlu_tinjauan';
  } else {
    verdict = 'terindikasi_palsu';
  }

  return {
    trustScore,
    isSuspectedFake,
    verdict,
    reasons: reasons.length > 0 ? reasons : ['Semua parameter pemeriksaan teknis memenuhi standar CIGAP.'],
    checks: {
      gpsRadiusValid: isGpsInsideCiputat,
      photoAuthenticity: isPhotoTechnicallyValid,
      antiSpamScore: Math.max(0, antiSpamScore),
      contactVerified,
      duplicateClusterRisk: duplicateRisk,
    },
    duplicateClusterReportId: duplicateReportId,
  };
}

/**
 * Panduan Edukasi 5 Lapisan Perlindungan Laporan & Anti-Spam di CIGAP
 */
export const ANTI_FRAUD_LAYERS = [
  {
    step: '1',
    title: 'Geofencing & Batas Wilayah Kecamatan Ciputat',
    desc: 'Sistem memvalidasi titik koordinat pengaduan agar berada dalam batas 7 Kelurahan Kecamatan Ciputat (Ciputat, Cipayung, Serua, Serua Indah, Sawah Baru, Sawah, Jombang). Koordinat di perbatasan ditandai untuk konfirmasi petugas.',
    tag: 'Geofencing Poligon',
  },
  {
    step: '2',
    title: 'Validasi Teknis Foto & Proteksi Privasi EXIF',
    desc: 'Setiap foto bukti diperiksa tanda tangan file (magic bytes), struktur decode gambar, dimensi, serta kecocokan MIME/ekstensi pada server. Metadata EXIF GPS/perangkat dibersihkan sebelum penyimpanan privat dan tidak pernah menjadi klaim otentisitas foto.',
    tag: 'Validasi Teknis',
  },
  {
    step: '3',
    title: 'Deteksi Laporan Serupa Berbasis Radius & Konteks',
    desc: 'Sistem menandai kandidat laporan serupa dalam radius 250 m berdasarkan jarak Haversine, kategori, kemiripan judul/deskripsi, dan kata kunci fasilitas. Tiket warga tidak pernah dihapus atau digabung otomatis; petugas menentukan relasi pendukung secara teraudit.',
    tag: 'Smart Duplicate Check',
  },
  {
    step: '4',
    title: 'Penyaring Teks Semantik Anti-Spam / Kata Terlarang',
    desc: 'Algoritma mendeteksi teks main-main, spam acak (gibberish), atau narasi tanpa objek fasilitas fisik yang jelas, serta memberikan skor kualitas narasi.',
    tag: 'Text Analytics',
  },
  {
    step: '5',
    title: 'Jejak Audit Digital & Otorisasi Petugas',
    desc: 'Setiap pembuatan laporan, pemeriksaan foto, penandaan laporan serupa, dan keputusan verifikasi dicatat pada log audit terstruktur dengan penindakan sesuai ketentuan Pemkot Tangsel & UU ITE.',
    tag: 'Audit Trail & SOP',
  },
];

