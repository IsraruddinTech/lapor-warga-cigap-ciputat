import type { KelurahanCiputat } from '../types.ts';
import {
  CIPUTAT_ADMINISTRATIVE_GEOJSON,
  type CiputatBoundaryFeature,
} from '../data/ciputatBoundariesData.ts';

export interface GeoBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type ServiceAreaValidationStatus =
  | 'inside'
  | 'boundary_needs_confirmation'
  | 'outside';

export interface CoordinateValidationResult {
  status: ServiceAreaValidationStatus;
  isInsideServiceArea: boolean;
  requiresBoundaryConfirmation: boolean;
  kelurahan: KelurahanCiputat | null;
  nearestKelurahan: KelurahanCiputat;
  distanceToBoundaryMeters: number;
  message: string;
}

export const SERVICE_AREA_OUTSIDE_MESSAGE =
  'Lokasi yang Anda pilih berada di luar wilayah layanan CiGap. Silakan pilih titik kejadian di Kecamatan Ciputat.';

export const SERVICE_AREA_BOUNDARY_MESSAGE =
  'Titik kejadian berada sangat dekat dengan batas administratif Kecamatan Ciputat. Mohon pastikan lokasi masih termasuk wilayah Kecamatan Ciputat sebelum mengirim laporan.';

/**
 * Toleransi batas administratif (meter) untuk deviasi GPS / jalan perbatasan.
 * Titik dalam jarak <= 35 m dari garis tepi poligon Kecamatan Ciputat diberi status
 * "perlu konfirmasi" (tidak langsung dianggap di luar layanan atau palsu).
 */
export const BOUNDARY_TOLERANCE_METERS = 35;

/**
 * Proporsi buffer visual di luar bounding box Kecamatan Ciputat (12% dari bentang poligon OSM ≈ 830–910 m)
 * agar jaringan jalan di perbatasan kecamatan tetap terlihat sebagai konteks geografis.
 */
export const VISUAL_BUFFER_RATIO = 0.12;

export const CIPUTAT_DISTRICT_FEATURE: CiputatBoundaryFeature =
  CIPUTAT_ADMINISTRATIVE_GEOJSON.features.find(
    (f) => f.properties.level === 'kecamatan'
  ) || CIPUTAT_ADMINISTRATIVE_GEOJSON.features[0];

export const CIPUTAT_KELURAHAN_FEATURES: CiputatBoundaryFeature[] =
  CIPUTAT_ADMINISTRATIVE_GEOJSON.features.filter(
    (f) => f.properties.level === 'kelurahan'
  );

export const CIPUTAT_GEO_METADATA = CIPUTAT_ADMINISTRATIVE_GEOJSON.metadata;

function extractPolygonRings(geometry: CiputatBoundaryFeature['geometry']): number[][][][] {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates as number[][][]];
  }
  return geometry.coordinates as number[][][][];
}

function computeFeatureBounds(feature: CiputatBoundaryFeature): GeoBounds {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const polygon of extractPolygonRings(feature.geometry)) {
    const outerRing = polygon[0];
    if (!outerRing) continue;
    for (const coord of outerRing) {
      const lng = coord[0];
      const lat = coord[1];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }

  return { minLat, maxLat, minLng, maxLng };
}

function computeRingCentroid(ring: number[][]): GeoPoint {
  let doubleArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const x0 = ring[i][0];
    const y0 = ring[i][1];
    const x1 = ring[i + 1][0];
    const y1 = ring[i + 1][1];
    const cross = x0 * y1 - x1 * y0;
    doubleArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }

  if (Math.abs(doubleArea) < 1e-12) {
    let sumLng = 0;
    let sumLat = 0;
    for (const pt of ring) {
      sumLng += pt[0];
      sumLat += pt[1];
    }
    return {
      lat: Number((sumLat / Math.max(1, ring.length)).toFixed(6)),
      lng: Number((sumLng / Math.max(1, ring.length)).toFixed(6)),
    };
  }

  return {
    lat: Number((cy / (3 * doubleArea)).toFixed(6)),
    lng: Number((cx / (3 * doubleArea)).toFixed(6)),
  };
}

function computeFeatureCentroid(feature: CiputatBoundaryFeature): GeoPoint {
  const polygons = extractPolygonRings(feature.geometry);
  const largestOuterRing = polygons[0]?.[0] || [];
  return computeRingCentroid(largestOuterRing);
}

/**
 * Bounding box Kecamatan Ciputat yang dihitung langsung dari vertex poligon GeoJSON OpenStreetMap (ODbL).
 */
export const CIPUTAT_DISTRICT_BBOX: GeoBounds = computeFeatureBounds(CIPUTAT_DISTRICT_FEATURE);

/**
 * Titik pusat (area-weighted centroid) poligon Kecamatan Ciputat (OpenStreetMap ODbL).
 */
export const CIPUTAT_DISTRICT_CENTER: GeoPoint = computeFeatureCentroid(CIPUTAT_DISTRICT_FEATURE);

/**
 * Buffer geografis visual dihitung proporsional dari bentang poligon Kecamatan Ciputat (12% lat/lng span).
 */
export const CIPUTAT_MAP_MAX_BOUNDS: GeoBounds = (() => {
  const latSpan = CIPUTAT_DISTRICT_BBOX.maxLat - CIPUTAT_DISTRICT_BBOX.minLat;
  const lngSpan = CIPUTAT_DISTRICT_BBOX.maxLng - CIPUTAT_DISTRICT_BBOX.minLng;
  const latBuffer = latSpan * VISUAL_BUFFER_RATIO;
  const lngBuffer = lngSpan * VISUAL_BUFFER_RATIO;
  return {
    minLat: Number((CIPUTAT_DISTRICT_BBOX.minLat - latBuffer).toFixed(6)),
    maxLat: Number((CIPUTAT_DISTRICT_BBOX.maxLat + latBuffer).toFixed(6)),
    minLng: Number((CIPUTAT_DISTRICT_BBOX.minLng - lngBuffer).toFixed(6)),
    maxLng: Number((CIPUTAT_DISTRICT_BBOX.maxLng + lngBuffer).toFixed(6)),
  };
})();

/**
 * Centroid masing-masing dari 7 kelurahan Kecamatan Ciputat (dihitung dari poligon GeoJSON OSM ODbL).
 */
export const CIPUTAT_KELURAHAN_CENTROIDS: Record<KelurahanCiputat, GeoPoint> = (() => {
  const map = {} as Record<KelurahanCiputat, GeoPoint>;
  for (const feature of CIPUTAT_KELURAHAN_FEATURES) {
    const name = feature.properties.name as KelurahanCiputat;
    map[name] = computeFeatureCentroid(feature);
  }
  return map;
})();

/**
 * GeoJSON poligon masking luar Kecamatan Ciputat (area dunia dengan lubang poligon Kecamatan Ciputat)
 * untuk menonjolkan area layanan tanpa menutupi jalan di sekitar perbatasan.
 */
export function buildOuterMaskGeoJson(): {
  type: 'Feature';
  properties: { role: 'outer-mask' };
  geometry: { type: 'Polygon'; coordinates: number[][][] };
} {
  const worldOuterRing: number[][] = [
    [105.5, -7.2],
    [108.0, -7.2],
    [108.0, -5.4],
    [105.5, -5.4],
    [105.5, -7.2],
  ];
  const districtPolygons = extractPolygonRings(CIPUTAT_DISTRICT_FEATURE.geometry);
  const holes = districtPolygons.map((poly) => poly[0]).filter((ring): ring is number[][] => Boolean(ring));

  return {
    type: 'Feature',
    properties: { role: 'outer-mask' },
    geometry: {
      type: 'Polygon',
      coordinates: [worldOuterRing, ...holes],
    },
  };
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];

    // Check if point lies directly on the segment
    if (pointOnSegment(lng, lat, xi, yi, xj, yj)) {
      return true;
    }

    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointOnSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): boolean {
  const eps = 1e-10;
  const cross = (py - y1) * (x2 - x1) - (px - x1) * (y2 - y1);
  if (Math.abs(cross) > eps) return false;
  const dot = (px - x1) * (px - x2) + (py - y1) * (py - y2);
  return dot <= eps;
}

function pointInFeature(lng: number, lat: number, feature: CiputatBoundaryFeature): boolean {
  if (feature.bbox && feature.bbox.length === 4) {
    const [minLng, minLat, maxLng, maxLat] = feature.bbox;
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) {
      return false;
    }
  }

  for (const polygon of extractPolygonRings(feature.geometry)) {
    const outerRing = polygon[0];
    if (!outerRing || !pointInRing(lng, lat, outerRing)) continue;

    // Exclude interior holes if present
    let insideHole = false;
    for (let h = 1; h < polygon.length; h++) {
      if (pointInRing(lng, lat, polygon[h])) {
        insideHole = true;
        break;
      }
    }
    if (!insideHole) return true;
  }
  return false;
}

/**
 * Menghitung jarak terdekat (meter) dari titik (lat, lng) ke segmen tepi poligon menggunakan proyeksi lokal equirectangular.
 */
function distancePointToSegmentMeters(
  lat: number,
  lng: number,
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const metersPerDegLat = 111132.92;
  const metersPerDegLng = 111319.49 * Math.cos((lat * Math.PI) / 180);

  const px = 0;
  const py = 0;
  const ax = (lng1 - lng) * metersPerDegLng;
  const ay = (lat1 - lat) * metersPerDegLat;
  const bx = (lng2 - lng) * metersPerDegLng;
  const by = (lat2 - lat) * metersPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }

  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function distanceToFeatureBoundaryMeters(
  lat: number,
  lng: number,
  feature: CiputatBoundaryFeature
): number {
  let minDistance = Infinity;
  for (const polygon of extractPolygonRings(feature.geometry)) {
    for (const ring of polygon) {
      for (let i = 0; i < ring.length - 1; i++) {
        const d = distancePointToSegmentMeters(
          lat,
          lng,
          ring[i][1],
          ring[i][0],
          ring[i + 1][1],
          ring[i + 1][0]
        );
        if (d < minDistance) minDistance = d;
      }
    }
  }
  return Number.isFinite(minDistance) ? Math.round(minDistance * 10) / 10 : Infinity;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Mencari kelurahan terdekat berdasarkan jarak ke poligon kelurahan (atau centroid jika sangat jauh).
 */
export function findNearestKelurahanByPolygon(lat: number, lng: number): KelurahanCiputat {
  let closest: KelurahanCiputat = 'Ciputat';
  let minDist = Infinity;

  for (const feature of CIPUTAT_KELURAHAN_FEATURES) {
    const name = feature.properties.name as KelurahanCiputat;
    const dist = distanceToFeatureBoundaryMeters(lat, lng, feature);
    if (dist < minDist) {
      minDist = dist;
      closest = name;
    }
  }
  return closest;
}

/**
 * Deteksi kelurahan berbasis point-in-polygon OpenStreetMap (mengembalikan null jika titik di luar 7 kelurahan).
 */
export function detectKelurahanInPolygon(lat: number, lng: number): KelurahanCiputat | null {
  for (const feature of CIPUTAT_KELURAHAN_FEATURES) {
    if (pointInFeature(lng, lat, feature)) {
      return feature.properties.name as KelurahanCiputat;
    }
  }
  return null;
}

/**
 * Validasi lengkap titik koordinat terhadap poligon administratif Kecamatan Ciputat & 7 Kelurahan.
 * Digunakan secara konsisten oleh frontend (peta formulir, hook GPS) dan backend (POST /api/reports).
 */
export function validateCiputatCoordinate(
  lat: number,
  lng: number
): CoordinateValidationResult {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      status: 'outside',
      isInsideServiceArea: false,
      requiresBoundaryConfirmation: false,
      kelurahan: null,
      nearestKelurahan: 'Ciputat',
      distanceToBoundaryMeters: Infinity,
      message: SERVICE_AREA_OUTSIDE_MESSAGE,
    };
  }

  // 1. Check exact kelurahan polygon containment first
  const matchedKelurahan = detectKelurahanInPolygon(lat, lng);
  if (matchedKelurahan) {
    const distToEdge = distanceToFeatureBoundaryMeters(lat, lng, CIPUTAT_DISTRICT_FEATURE);
    return {
      status: 'inside',
      isInsideServiceArea: true,
      requiresBoundaryConfirmation: false,
      kelurahan: matchedKelurahan,
      nearestKelurahan: matchedKelurahan,
      distanceToBoundaryMeters: distToEdge,
      message: `Titik berada di dalam wilayah layanan CiGap — Kel. ${matchedKelurahan}, Kec. Ciputat.`,
    };
  }

  // 2. Check district outer polygon containment (handles minor topological seams between adjacent kelurahan)
  const insideDistrict = pointInFeature(lng, lat, CIPUTAT_DISTRICT_FEATURE);
  const nearestKelurahan = findNearestKelurahanByPolygon(lat, lng);
  const distToDistrictBoundary = distanceToFeatureBoundaryMeters(
    lat,
    lng,
    CIPUTAT_DISTRICT_FEATURE
  );

  if (insideDistrict) {
    return {
      status: 'inside',
      isInsideServiceArea: true,
      requiresBoundaryConfirmation: false,
      kelurahan: nearestKelurahan,
      nearestKelurahan,
      distanceToBoundaryMeters: distToDistrictBoundary,
      message: `Titik berada di dalam wilayah layanan CiGap — Kel. ${nearestKelurahan}, Kec. Ciputat.`,
    };
  }

  // 3. Boundary tolerance check (<= 35m from Kecamatan Ciputat border): mark as needing confirmation, never fake
  if (distToDistrictBoundary <= BOUNDARY_TOLERANCE_METERS) {
    return {
      status: 'boundary_needs_confirmation',
      isInsideServiceArea: true,
      requiresBoundaryConfirmation: true,
      kelurahan: nearestKelurahan,
      nearestKelurahan,
      distanceToBoundaryMeters: distToDistrictBoundary,
      message: `${SERVICE_AREA_BOUNDARY_MESSAGE} (±${Math.round(distToDistrictBoundary)} m dari batas Kel. ${nearestKelurahan}).`,
    };
  }

  // 4. Strictly outside Kecamatan Ciputat service area
  return {
    status: 'outside',
    isInsideServiceArea: false,
    requiresBoundaryConfirmation: false,
    kelurahan: null,
    nearestKelurahan,
    distanceToBoundaryMeters: distToDistrictBoundary,
    message: SERVICE_AREA_OUTSIDE_MESSAGE,
  };
}

export function isWithinBufferedMapBounds(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= CIPUTAT_MAP_MAX_BOUNDS.minLat &&
    lat <= CIPUTAT_MAP_MAX_BOUNDS.maxLat &&
    lng >= CIPUTAT_MAP_MAX_BOUNDS.minLng &&
    lng <= CIPUTAT_MAP_MAX_BOUNDS.maxLng
  );
}
