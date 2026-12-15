import crypto from 'crypto';

export type SupportedPhotoMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif';

export type PhotoValidationStatus = 'valid' | 'needs_review' | 'invalid';
export type PhotoExifPresence = 'absent' | 'incomplete' | 'present';

export interface PhotoValidationResult {
  status: PhotoValidationStatus;
  validTechnical: boolean;
  detectedMime: SupportedPhotoMime | null;
  declaredMime: string | null;
  declaredExtension: string | null;
  ext: string | null;
  width: number | null;
  height: number | null;
  sizeBytes: number;
  sha256: string;
  exifStatus: PhotoExifPresence;
  exifStripped: boolean;
  reasons: string[];
  reasonCodes: string[];
  userMessage: string;
  checkedAt: string;
  sanitizedBuffer: Buffer;
}

export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
export const PHOTO_MIN_BYTES = 16;
export const PHOTO_MAX_DIMENSION = 16_000;
export const PHOTO_LOW_RES_THRESHOLD = 64;

const MIME_ALIASES: Record<string, SupportedPhotoMime> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
  'image/gif': 'image/gif',
};

const EXT_TO_MIME: Record<string, SupportedPhotoMime> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

const MIME_TO_EXT: Record<SupportedPhotoMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export function normalizeDeclaredMime(rawMime?: string | null): string | null {
  if (!rawMime || typeof rawMime !== 'string') return null;
  const cleaned = rawMime.split(';')[0].trim().toLowerCase();
  if (!cleaned) return null;
  return MIME_ALIASES[cleaned] || cleaned;
}

export function extractFileExtension(fileName?: string | null): string | null {
  if (!fileName || typeof fileName !== 'string') return null;
  const base = fileName.trim().split(/[\\/]/).pop() || '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === base.length - 1) return null;
  const ext = base.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
  return ext || null;
}

/**
 * Pure byte-level magic-byte inspection independent of filename or declared MIME.
 */
export function detectImageMimeFromBytes(buf: Buffer): SupportedPhotoMime | null {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;

  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  if (buf.length >= 6) {
    const hdr = buf.subarray(0, 6).toString('ascii');
    if (hdr === 'GIF87a' || hdr === 'GIF89a') {
      return 'image/gif';
    }
  }

  return null;
}

interface ParsedContainerInfo {
  decodable: boolean;
  width: number | null;
  height: number | null;
  exifStatus: PhotoExifPresence;
  trailingBytes: number;
  sanitizedBuffer?: Buffer;
  exifStripped?: boolean;
  errorCode?: string;
  errorMessage?: string;
  reviewReasons: string[];
  reviewCodes: string[];
}

function parsePngContainer(buf: Buffer): ParsedContainerInfo {
  const reviewReasons: string[] = [];
  const reviewCodes: string[] = [];

  if (buf.length < 29) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: 'absent',
      trailingBytes: 0,
      errorCode: 'PNG_TOO_SHORT',
      errorMessage: 'File PNG rusak atau ukurannya terlalu kecil untuk didekode.',
      reviewReasons,
      reviewCodes,
    };
  }

  let offset = 8;
  let hasIHDR = false;
  let hasIDAT = false;
  let hasIEND = false;
  let width: number | null = null;
  let height: number | null = null;
  let iendEnd = buf.length;

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    if (!/^[A-Za-z]{4}$/.test(type)) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus: 'absent',
        trailingBytes: 0,
        errorCode: 'PNG_CORRUPT_CHUNK_TYPE',
        errorMessage: 'Struktur chunk PNG rusak dan tidak dapat didekode.',
        reviewReasons,
        reviewCodes,
      };
    }

    const chunkTotalEnd = offset + 12 + length;
    if (length > buf.length || chunkTotalEnd > buf.length) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus: 'absent',
        trailingBytes: 0,
        errorCode: 'PNG_TRUNCATED_CHUNK',
        errorMessage: 'File PNG terpotong atau rusak sebelum selesai dibaca.',
        reviewReasons,
        reviewCodes,
      };
    }

    const dataStart = offset + 8;
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus: 'absent',
          trailingBytes: 0,
          errorCode: 'PNG_MISSING_IHDR',
          errorMessage: 'Header IHDR file PNG tidak valid atau tidak ditemukan.',
          reviewReasons,
          reviewCodes,
        };
      }
      hasIHDR = true;
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      const bitDepth = buf[dataStart + 8];
      const colorType = buf[dataStart + 9];
      const validBitDepths = new Set([1, 2, 4, 8, 16]);
      const validColorTypes = new Set([0, 2, 3, 4, 6]);
      if (!validBitDepths.has(bitDepth) || !validColorTypes.has(colorType)) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus: 'absent',
          trailingBytes: 0,
          errorCode: 'PNG_INVALID_IHDR_PARAMS',
          errorMessage: 'Parameter warna atau kedalaman bit PNG tidak valid.',
          reviewReasons,
          reviewCodes,
        };
      }
    } else if (type === 'IDAT' && length > 0) {
      hasIDAT = true;
    } else if (type === 'IEND') {
      hasIEND = true;
      iendEnd = chunkTotalEnd;
      break;
    }

    offset = chunkTotalEnd;
  }

  if (!hasIHDR || !hasIDAT || !hasIEND || !width || !height) {
    return {
      decodable: false,
      width,
      height,
      exifStatus: 'absent',
      trailingBytes: 0,
      errorCode: 'PNG_INCOMPLETE_STRUCTURE',
      errorMessage: 'File PNG tidak memiliki data gambar lengkap (rusak atau terpotong).',
      reviewReasons,
      reviewCodes,
    };
  }

  const trailingBytes = Math.max(0, buf.length - iendEnd);
  if (trailingBytes > 64) {
    reviewCodes.push('TRAILING_BYTES_AFTER_EOF');
    reviewReasons.push(
      'Terdapat byte tambahan setelah penanda akhir berkas PNG (perlu pemeriksaan visual petugas).'
    );
  }

  return {
    decodable: true,
    width,
    height,
    exifStatus: 'absent',
    trailingBytes,
    reviewReasons,
    reviewCodes,
  };
}

function inspectExifApp1Payload(payload: Buffer): PhotoExifPresence {
  // Expected: "Exif\0\0" + TIFF header ("II\x2a\x00" or "MM\x00\x2a" + 4-byte IFD0 offset)
  if (payload.length < 14) return 'incomplete';
  if (payload.subarray(0, 6).toString('ascii') !== 'Exif\0\0') return 'incomplete';
  const tiff = payload.subarray(6);
  const littleEndian = tiff[0] === 0x49 && tiff[1] === 0x49 && tiff[2] === 0x2a && tiff[3] === 0x00;
  const bigEndian = tiff[0] === 0x4d && tiff[1] === 0x4d && tiff[2] === 0x00 && tiff[3] === 0x2a;
  if (!littleEndian && !bigEndian) return 'incomplete';
  const ifd0Offset = littleEndian ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  if (ifd0Offset < 8 || ifd0Offset + 2 > tiff.length) return 'incomplete';
  const entryCount = littleEndian ? tiff.readUInt16LE(ifd0Offset) : tiff.readUInt16BE(ifd0Offset);
  if (entryCount === 0 || ifd0Offset + 2 + entryCount * 12 > tiff.length) {
    return 'incomplete';
  }
  return 'present';
}

function parseJpegContainer(buf: Buffer): ParsedContainerInfo {
  const reviewReasons: string[] = [];
  const reviewCodes: string[] = [];

  if (buf.length < 24 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: 'absent',
      trailingBytes: 0,
      errorCode: 'JPEG_INVALID_SOI',
      errorMessage: 'Header JPEG tidak valid atau rusak.',
      reviewReasons,
      reviewCodes,
    };
  }

  let offset = 2;
  let width: number | null = null;
  let height: number | null = null;
  let hasSOF = false;
  let hasSOS = false;
  let exifStatus: PhotoExifPresence = 'absent';
  const exifSegmentsToStrip: Array<{ start: number; end: number }> = [];

  const sofMarkers = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);

  while (offset < buf.length) {
    if (buf[offset] !== 0xff) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: 'JPEG_CORRUPT_MARKER_STREAM',
        errorMessage: 'Struktur marker JPEG rusak dan tidak dapat didekode.',
        reviewReasons,
        reviewCodes,
      };
    }

    while (offset < buf.length && buf[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buf.length) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: 'JPEG_TRUNCATED_MARKER',
        errorMessage: 'File JPEG terpotong pada bagian header.',
        reviewReasons,
        reviewCodes,
      };
    }

    const marker = buf[offset];
    offset += 1;

    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue;
    }
    if (marker === 0xd9) {
      // Premature EOI before SOS
      break;
    }

    if (offset + 2 > buf.length) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: 'JPEG_TRUNCATED_LENGTH',
        errorMessage: 'Panjang segmen JPEG terpotong atau rusak.',
        reviewReasons,
        reviewCodes,
      };
    }

    const segLength = buf.readUInt16BE(offset);
    if (segLength < 2 || offset + segLength > buf.length) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: 'JPEG_CORRUPT_SEGMENT_LENGTH',
        errorMessage: 'Segmen data JPEG rusak atau melewati batas file.',
        reviewReasons,
        reviewCodes,
      };
    }

    const payloadStart = offset + 2;
    const segmentEnd = offset + segLength;

    if (sofMarkers.has(marker)) {
      if (segLength < 8) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: 'JPEG_INVALID_SOF',
          errorMessage: 'Metadata dimensi JPEG (SOF) tidak valid.',
          reviewReasons,
          reviewCodes,
        };
      }
      const parsedHeight = buf.readUInt16BE(payloadStart + 1);
      const parsedWidth = buf.readUInt16BE(payloadStart + 3);
      const components = buf[payloadStart + 5];
      if (parsedWidth <= 0 || parsedHeight <= 0 || components < 1 || components > 4) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: 'JPEG_INVALID_DIMENSIONS',
          errorMessage: 'Dimensi gambar JPEG tidak valid atau nol.',
          reviewReasons,
          reviewCodes,
        };
      }
      hasSOF = true;
      width = parsedWidth;
      height = parsedHeight;
    } else if (marker === 0xe1) {
      const segPayload = buf.subarray(payloadStart, segmentEnd);
      if (segPayload.subarray(0, 4).toString('ascii') === 'Exif') {
        exifStatus = inspectExifApp1Payload(segPayload);
        // Strip APP1 Exif segment before storing so GPS / device metadata is never retained or leaked
        exifSegmentsToStrip.push({ start: offset - 2, end: segmentEnd });
      }
    } else if (marker === 0xda) {
      // SOS (Start Of Scan)
      hasSOS = true;
      offset = segmentEnd;
      break;
    }

    offset = segmentEnd;
  }

  if (!hasSOF || !hasSOS || !width || !height) {
    return {
      decodable: false,
      width,
      height,
      exifStatus,
      trailingBytes: 0,
      errorCode: 'JPEG_MISSING_FRAME_OR_SCAN',
      errorMessage: 'File JPEG tidak memiliki frame gambar lengkap dan tidak dapat didekode.',
      reviewReasons,
      reviewCodes,
    };
  }

  // Verify EOI (FF D9) exists in entropy-coded scan section
  let eoiOffset = -1;
  for (let i = offset; i < buf.length - 1; i += 1) {
    if (buf[i] === 0xff && buf[i + 1] === 0xd9) {
      eoiOffset = i;
    }
  }

  if (eoiOffset < offset) {
    return {
      decodable: false,
      width,
      height,
      exifStatus,
      trailingBytes: 0,
      errorCode: 'JPEG_MISSING_EOI',
      errorMessage: 'File JPEG terpotong (penanda akhir gambar tidak ditemukan).',
      reviewReasons,
      reviewCodes,
    };
  }

  const trailingBytes = Math.max(0, buf.length - (eoiOffset + 2));
  if (trailingBytes > 64) {
    reviewCodes.push('TRAILING_BYTES_AFTER_EOF');
    reviewReasons.push(
      'Terdapat data tambahan setelah penanda akhir JPEG (perlu pemeriksaan visual petugas).'
    );
  }

  let sanitizedBuffer: Buffer | undefined;
  let exifStripped = false;
  if (exifSegmentsToStrip.length > 0) {
    const pieces: Buffer[] = [];
    let cursor = 0;
    for (const seg of exifSegmentsToStrip) {
      if (seg.start >= cursor && seg.end <= buf.length) {
        if (seg.start > cursor) {
          pieces.push(buf.subarray(cursor, seg.start));
        }
        cursor = seg.end;
      }
    }
    if (cursor < buf.length) {
      pieces.push(buf.subarray(cursor));
    }
    const candidate = Buffer.concat(pieces);
    if (candidate.length >= PHOTO_MIN_BYTES && candidate[0] === 0xff && candidate[1] === 0xd8) {
      sanitizedBuffer = candidate;
      exifStripped = true;
    }
  }

  return {
    decodable: true,
    width,
    height,
    exifStatus,
    trailingBytes,
    sanitizedBuffer,
    exifStripped,
    reviewReasons,
    reviewCodes,
  };
}

function parseWebpContainer(buf: Buffer): ParsedContainerInfo {
  const reviewReasons: string[] = [];
  const reviewCodes: string[] = [];

  if (
    buf.length < 20 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: 'absent',
      trailingBytes: 0,
      errorCode: 'WEBP_INVALID_HEADER',
      errorMessage: 'Header file WebP tidak valid atau rusak.',
      reviewReasons,
      reviewCodes,
    };
  }

  const riffDeclaredSize = buf.readUInt32LE(4);
  if (riffDeclaredSize < 12 || riffDeclaredSize + 8 > buf.length) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: 'absent',
      trailingBytes: 0,
      errorCode: 'WEBP_TRUNCATED_RIFF',
      errorMessage: 'File WebP terpotong atau ukurannya tidak sesuai struktur RIFF.',
      reviewReasons,
      reviewCodes,
    };
  }

  const riffEnd = riffDeclaredSize + 8;
  let offset = 12;
  let width: number | null = null;
  let height: number | null = null;
  let exifStatus: PhotoExifPresence = 'absent';
  const exifChunksToStrip: Array<{ start: number; end: number }> = [];

  while (offset + 8 <= riffEnd) {
    const fourcc = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize % 2);
    const payloadStart = offset + 8;
    const chunkEnd = payloadStart + paddedSize;

    if (chunkSize === 0 || payloadStart + chunkSize > riffEnd) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: 'WEBP_CORRUPT_CHUNK',
        errorMessage: 'Struktur chunk WebP rusak atau terpotong.',
        reviewReasons,
        reviewCodes,
      };
    }

    if (fourcc === 'VP8 ' && width === null) {
      if (chunkSize < 10) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: 'WEBP_INVALID_VP8',
          errorMessage: 'Frame VP8 WebP tidak valid.',
          reviewReasons,
          reviewCodes,
        };
      }
      if (
        buf[payloadStart + 3] !== 0x9d ||
        buf[payloadStart + 4] !== 0x01 ||
        buf[payloadStart + 5] !== 0x2a
      ) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: 'WEBP_INVALID_VP8_KEYFRAME',
          errorMessage: 'Keyframe VP8 WebP tidak valid atau rusak.',
          reviewReasons,
          reviewCodes,
        };
      }
      width = buf.readUInt16LE(payloadStart + 6) & 0x3fff;
      height = buf.readUInt16LE(payloadStart + 8) & 0x3fff;
    } else if (fourcc === 'VP8L' && width === null) {
      if (chunkSize < 5 || buf[payloadStart] !== 0x2f) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: 'WEBP_INVALID_VP8L',
          errorMessage: 'Struktur lossless VP8L WebP tidak valid.',
          reviewReasons,
          reviewCodes,
        };
      }
      const bits = buf.readUInt32LE(payloadStart + 1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    } else if (fourcc === 'VP8X' && width === null) {
      if (chunkSize < 10) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: 'WEBP_INVALID_VP8X',
          errorMessage: 'Header extended VP8X WebP tidak valid.',
          reviewReasons,
          reviewCodes,
        };
      }
      width =
        (buf[payloadStart + 4] |
          (buf[payloadStart + 5] << 8) |
          (buf[payloadStart + 6] << 16)) +
        1;
      height =
        (buf[payloadStart + 7] |
          (buf[payloadStart + 8] << 8) |
          (buf[payloadStart + 9] << 16)) +
        1;
    } else if (fourcc === 'EXIF') {
      exifStatus = chunkSize >= 8 ? 'present' : 'incomplete';
      exifChunksToStrip.push({ start: offset, end: Math.min(riffEnd, chunkEnd) });
    }

    offset = chunkEnd;
  }

  if (!width || !height || width <= 0 || height <= 0) {
    return {
      decodable: false,
      width,
      height,
      exifStatus,
      trailingBytes: 0,
      errorCode: 'WEBP_MISSING_IMAGE_FRAME',
      errorMessage: 'File WebP tidak memuat dimensi gambar yang dapat didekode.',
      reviewReasons,
      reviewCodes,
    };
  }

  const trailingBytes = Math.max(0, buf.length - riffEnd);
  if (trailingBytes > 64) {
    reviewCodes.push('TRAILING_BYTES_AFTER_EOF');
    reviewReasons.push('Terdapat data tambahan di luar container RIFF WebP.');
  }

  return {
    decodable: true,
    width,
    height,
    exifStatus,
    trailingBytes,
    exifStripped: exifChunksToStrip.length > 0 ? false : false,
    reviewReasons,
    reviewCodes,
  };
}

function parseGifContainer(buf: Buffer): ParsedContainerInfo {
  const reviewReasons: string[] = [];
  const reviewCodes: string[] = [];

  if (buf.length < 14) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: 'absent',
      trailingBytes: 0,
      errorCode: 'GIF_TOO_SHORT',
      errorMessage: 'File GIF rusak atau terlalu pendek.',
      reviewReasons,
      reviewCodes,
    };
  }

  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  const hasTrailer = buf[buf.length - 1] === 0x3b;
  if (width <= 0 || height <= 0) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: 'absent',
      trailingBytes: 0,
      errorCode: 'GIF_INVALID_DIMENSIONS',
      errorMessage: 'Dimensi gambar GIF tidak valid.',
      reviewReasons,
      reviewCodes,
    };
  }
  if (!hasTrailer) {
    reviewCodes.push('GIF_MISSING_TRAILER');
    reviewReasons.push('Penanda akhir berkas GIF tidak lengkap; perlu pemeriksaan petugas.');
  }

  return {
    decodable: true,
    width,
    height,
    exifStatus: 'absent',
    trailingBytes: 0,
    reviewReasons,
    reviewCodes,
  };
}

export interface ValidatePhotoInput {
  buffer: Buffer;
  declaredMimeType?: string | null;
  originalFilename?: string | null;
  maxBytes?: number;
}

/**
 * Validates photo evidence technically (magic bytes, MIME/extension match, container decoding,
 * image dimensions, size bounds, and non-blocking EXIF privacy handling).
 */
export function validatePhotoBuffer(input: ValidatePhotoInput): PhotoValidationResult {
  const checkedAt = new Date().toISOString();
  const maxBytes = input.maxBytes ?? PHOTO_MAX_BYTES;
  const buf = input.buffer;
  const sizeBytes = Buffer.isBuffer(buf) ? buf.length : 0;
  const declaredMime = normalizeDeclaredMime(input.declaredMimeType);
  const declaredExtension = extractFileExtension(input.originalFilename);
  const emptySha = crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex');

  if (!Buffer.isBuffer(buf) || sizeBytes === 0) {
    return {
      status: 'invalid',
      validTechnical: false,
      detectedMime: null,
      declaredMime,
      declaredExtension,
      ext: null,
      width: null,
      height: null,
      sizeBytes: 0,
      sha256: emptySha,
      exifStatus: 'absent',
      exifStripped: false,
      reasons: ['Berkas foto kosong atau tidak berisi data gambar.'],
      reasonCodes: ['EMPTY_FILE'],
      userMessage: 'File foto kosong atau gagal dibaca. Pilih foto lain yang jelas.',
      checkedAt,
      sanitizedBuffer: Buffer.alloc(0),
    };
  }

  const sha256Original = crypto.createHash('sha256').update(buf).digest('hex');

  if (sizeBytes > maxBytes) {
    const mb = (sizeBytes / (1024 * 1024)).toFixed(2);
    return {
      status: 'invalid',
      validTechnical: false,
      detectedMime: detectImageMimeFromBytes(buf),
      declaredMime,
      declaredExtension,
      ext: null,
      width: null,
      height: null,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: 'absent',
      exifStripped: false,
      reasons: [`Ukuran file foto (${mb} MB) melebihi batas maksimal 3 MB.`],
      reasonCodes: ['FILE_TOO_LARGE'],
      userMessage: `Ukuran file foto melebihi batas maksimal 3 MB (${mb} MB). Silakan kompres atau pilih foto yang lebih kecil.`,
      checkedAt,
      sanitizedBuffer: buf,
    };
  }

  if (sizeBytes < PHOTO_MIN_BYTES) {
    return {
      status: 'invalid',
      validTechnical: false,
      detectedMime: detectImageMimeFromBytes(buf),
      declaredMime,
      declaredExtension,
      ext: null,
      width: null,
      height: null,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: 'absent',
      exifStripped: false,
      reasons: ['Ukuran berkas foto terlalu kecil atau terpotong.'],
      reasonCodes: ['FILE_TOO_SMALL'],
      userMessage: 'File foto terlalu kecil atau rusak. Pastikan Anda memilih file gambar yang valid.',
      checkedAt,
      sanitizedBuffer: buf,
    };
  }

  const detectedMime = detectImageMimeFromBytes(buf);
  if (!detectedMime) {
    return {
      status: 'invalid',
      validTechnical: false,
      detectedMime: null,
      declaredMime,
      declaredExtension,
      ext: null,
      width: null,
      height: null,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: 'absent',
      exifStripped: false,
      reasons: [
        'Isi berkas sebenarnya bukan gambar JPEG, PNG, WebP, atau GIF yang valid (magic bytes tidak cocok).',
      ],
      reasonCodes: ['UNSUPPORTED_OR_FAKE_CONTENT'],
      userMessage:
        'File yang dipilih bukan gambar yang valid atau berkas rusak. Gunakan foto JPG, PNG, atau WebP asli.',
      checkedAt,
      sanitizedBuffer: buf,
    };
  }

  const ext = MIME_TO_EXT[detectedMime];

  // Check declared MIME type vs actual detected MIME
  if (declaredMime && declaredMime !== detectedMime) {
    return {
      status: 'invalid',
      validTechnical: false,
      detectedMime,
      declaredMime,
      declaredExtension,
      ext,
      width: null,
      height: null,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: 'absent',
      exifStripped: false,
      reasons: [
        `Tipe MIME yang dideklarasikan (${declaredMime}) tidak cocok dengan isi file sebenarnya (${detectedMime}).`,
      ],
      reasonCodes: ['MIME_MISMATCH'],
      userMessage:
        'Format file foto tidak sesuai dengan isi file sebenarnya. Simpan ulang foto sebagai JPG, PNG, atau WebP lalu unggah kembali.',
      checkedAt,
      sanitizedBuffer: buf,
    };
  }

  // Check original filename extension vs actual detected MIME (anti-extension spoofing)
  if (declaredExtension) {
    const extMime = EXT_TO_MIME[declaredExtension] || null;
    if (!extMime || extMime !== detectedMime) {
      return {
        status: 'invalid',
        validTechnical: false,
        detectedMime,
        declaredMime,
        declaredExtension,
        ext,
        width: null,
        height: null,
        sizeBytes,
        sha256: sha256Original,
        exifStatus: 'absent',
        exifStripped: false,
        reasons: [
          `Ekstensi file ".${declaredExtension}" tidak sesuai dengan format gambar sebenarnya (${detectedMime}).`,
        ],
        reasonCodes: ['SPOOFED_EXTENSION'],
        userMessage:
          'Ekstensi nama file foto tidak sesuai dengan format gambar sebenarnya. Gunakan file foto JPG, PNG, atau WebP yang valid.',
        checkedAt,
        sanitizedBuffer: buf,
      };
    }
  }

  // Container decoding & header/dimension inspection
  let parsed: ParsedContainerInfo;
  if (detectedMime === 'image/png') {
    parsed = parsePngContainer(buf);
  } else if (detectedMime === 'image/jpeg') {
    parsed = parseJpegContainer(buf);
  } else if (detectedMime === 'image/webp') {
    parsed = parseWebpContainer(buf);
  } else {
    parsed = parseGifContainer(buf);
  }

  if (!parsed.decodable || !parsed.width || !parsed.height) {
    return {
      status: 'invalid',
      validTechnical: false,
      detectedMime,
      declaredMime,
      declaredExtension,
      ext,
      width: parsed.width,
      height: parsed.height,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: parsed.exifStatus,
      exifStripped: false,
      reasons: [parsed.errorMessage || 'Struktur file gambar rusak dan tidak dapat didekode.'],
      reasonCodes: [parsed.errorCode || 'DECODE_FAILED'],
      userMessage:
        parsed.errorMessage ||
        'File foto tidak dapat dibaca atau rusak. Silakan pilih foto lain atau ambil ulang foto.',
      checkedAt,
      sanitizedBuffer: buf,
    };
  }

  if (parsed.width > PHOTO_MAX_DIMENSION || parsed.height > PHOTO_MAX_DIMENSION) {
    return {
      status: 'invalid',
      validTechnical: false,
      detectedMime,
      declaredMime,
      declaredExtension,
      ext,
      width: parsed.width,
      height: parsed.height,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: parsed.exifStatus,
      exifStripped: false,
      reasons: [`Dimensi foto (${parsed.width}x${parsed.height}) melebihi batas maksimal 16000 px.`],
      reasonCodes: ['DIMENSION_TOO_LARGE'],
      userMessage:
        'Resolusi dimensi foto terlalu besar untuk diproses. Silakan perkecil ukuran gambar sebelum mengunggah.',
      checkedAt,
      sanitizedBuffer: buf,
    };
  }

  const sanitizedBuffer = parsed.sanitizedBuffer || buf;
  const finalSha256 =
    sanitizedBuffer === buf
      ? sha256Original
      : crypto.createHash('sha256').update(sanitizedBuffer).digest('hex');

  const reasons: string[] = [...parsed.reviewReasons];
  const reasonCodes: string[] = [...parsed.reviewCodes];

  if (parsed.width < PHOTO_LOW_RES_THRESHOLD || parsed.height < PHOTO_LOW_RES_THRESHOLD) {
    reasonCodes.push('LOW_RESOLUTION_IMAGE');
    reasons.push(
      `Resolusi foto (${parsed.width}x${parsed.height} px) sangat kecil sehingga perlu pemeriksaan visual petugas.`
    );
  }

  const ratio = Math.max(parsed.width, parsed.height) / Math.max(1, Math.min(parsed.width, parsed.height));
  if (ratio > 10) {
    reasonCodes.push('EXTREME_ASPECT_RATIO');
    reasons.push('Rasio dimensi foto tidak lazim dan perlu pemeriksaan visual petugas.');
  }

  // Note: Missing or incomplete EXIF NEVER disqualifies a photo and NEVER prevents `valid`
  if (parsed.exifStatus === 'absent') {
    reasonCodes.push('EXIF_ABSENT_ACCEPTED');
  } else if (parsed.exifStatus === 'incomplete') {
    reasonCodes.push('EXIF_INCOMPLETE_ACCEPTED');
  }

  const needsReview =
    reasonCodes.includes('LOW_RESOLUTION_IMAGE') ||
    reasonCodes.includes('EXTREME_ASPECT_RATIO') ||
    reasonCodes.includes('TRAILING_BYTES_AFTER_EOF') ||
    reasonCodes.includes('GIF_MISSING_TRAILER');

  if (needsReview) {
    return {
      status: 'needs_review',
      validTechnical: true,
      detectedMime,
      declaredMime,
      declaredExtension,
      ext,
      width: parsed.width,
      height: parsed.height,
      sizeBytes: sanitizedBuffer.length,
      sha256: finalSha256,
      exifStatus: parsed.exifStatus,
      exifStripped: Boolean(parsed.exifStripped),
      reasons,
      reasonCodes,
      userMessage:
        'Foto diterima untuk pemeriksaan petugas karena ukuran resolusi atau struktur file perlu ditinjau lebih lanjut.',
      checkedAt,
      sanitizedBuffer,
    };
  }

  return {
    status: 'valid',
    validTechnical: true,
    detectedMime,
    declaredMime,
    declaredExtension,
    ext,
    width: parsed.width,
    height: parsed.height,
    sizeBytes: sanitizedBuffer.length,
    sha256: finalSha256,
    exifStatus: parsed.exifStatus,
    exifStripped: Boolean(parsed.exifStripped),
    reasons: [
      `Pemeriksaan teknis foto lulus (${detectedMime}, ${parsed.width}x${parsed.height} px).`,
    ],
    reasonCodes: reasonCodes.length > 0 ? reasonCodes : ['TECHNICAL_CHECK_PASSED'],
    userMessage: 'Foto memenuhi syarat teknis dan siap dilampirkan pada laporan.',
    checkedAt,
    sanitizedBuffer,
  };
}
