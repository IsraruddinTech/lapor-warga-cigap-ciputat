#!/usr/bin/env tsx
/**
 * CiGap — Non-Destructive Legacy Photo Migration Script (Local Disk -> Private Vercel Blob / S3)
 *
 * Usage:
 *   Dry-run (default):
 *     npx tsx scripts/migrate-photos-to-storage.ts --dry-run
 *   Apply migration (uploads local uploads/* to private Blob/S3, verifies read-back, updates DB metadata):
 *     npx tsx scripts/migrate-photos-to-storage.ts --apply
 *
 * SAFETY GUARANTEES:
 * - Static seed photos in public/assets/images/* are verified intact and preserved as static_asset.
 * - Legacy files in data/uploads/* are NEVER deleted automatically; they remain on disk as archive
 *   until 100% read-back verification succeeds and operator explicitly archives them.
 */
import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getMediaStorageStatus,
  readPrivateMediaObject,
  storePrivateMediaBuffer,
} from '../server/mediaStorage.ts';
import {
  createServerlessPool,
  getUnpooledDatabaseUrl,
  MIGRATION_POOL_TIMEOUTS,
  upsertMediaObjectInPg,
} from '../server/postgresRepo.ts';

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

async function main() {
  const apply = process.argv.includes('--apply');
  const rootDir = process.cwd();
  const dataDir = process.env.CIGAP_DATA_DIR?.trim() || path.join(rootDir, 'data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const staticDir = path.join(rootDir, 'public', 'assets', 'images');
  const dbFile = path.join(dataDir, 'cigap-db.json');

  const status = getMediaStorageStatus();
  console.log('==============================================================');
  console.log(`CIGAP PHOTO MIGRATION | Mode: ${apply ? 'APPLY' : 'DRY-RUN'} | Driver: ${status.driver}`);
  console.log('==============================================================');

  // 1. Verify all static historical photos referenced in cigap-db.json
  const dbRaw = fs.existsSync(dbFile)
    ? (JSON.parse(fs.readFileSync(dbFile, 'utf-8')) as {
        reports?: Array<{
          id: string;
          photoUrl?: string;
          resolvedPhotoUrl?: string;
          photos?: Array<{ id: string; url: string }>;
        }>;
      })
    : { reports: [] };

  let staticChecked = 0;
  let staticMissing = 0;
  for (const rep of dbRaw.reports || []) {
    const urls = new Set<string>();
    if (rep.photoUrl) urls.add(rep.photoUrl);
    if (rep.resolvedPhotoUrl) urls.add(rep.resolvedPhotoUrl);
    for (const p of rep.photos || []) {
      if (p?.url) urls.add(p.url);
    }
    for (const url of urls) {
      if (url.startsWith('/assets/images/')) {
        staticChecked += 1;
        const filePath = path.join(staticDir, path.basename(url));
        if (!fs.existsSync(filePath)) {
          staticMissing += 1;
          console.error(`[MISSING STATIC ASSET] ${url} (Report ${rep.id})`);
        }
      }
    }
  }
  console.log(`[STATIC ASSETS] Terverifikasi: ${staticChecked - staticMissing}/${staticChecked}`);

  // 2. Scan local uploads directory
  const localFiles = fs.existsSync(uploadsDir)
    ? fs
        .readdirSync(uploadsDir, { withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => e.name)
    : [];

  console.log(`[LOCAL UPLOADS] Ditemukan ${localFiles.length} berkas di ${uploadsDir}`);

  if (!apply) {
    console.log(`[STATUS MEDIA] ${status.statusMessage}`);
    console.log('[DRY-RUN OK] Tidak ada berkas yang diunggah atau diubah.');
    return;
  }

  if (status.driver === 'local_disk' || !status.readyForProduction) {
    console.error(
      `[BLOCKED] Target penyimpanan privat belum siap (${status.statusMessage}). Set CIGAP_MEDIA_DRIVER=vercel_blob + BLOB_READ_WRITE_TOKEN atau S3 sebelum --apply.`
    );
    process.exit(1);
  }

  const unpooledUrl = getUnpooledDatabaseUrl();
  const pool = unpooledUrl ? createServerlessPool(unpooledUrl, 2, MIGRATION_POOL_TIMEOUTS) : null;

  try {
    let migrated = 0;
    for (const fileName of localFiles) {
      const fullPath = path.join(uploadsDir, fileName);
      const ext = path.extname(fileName).toLowerCase();
      const mimeType = EXT_TO_MIME[ext];
      if (!mimeType) {
        console.log(`[SKIP] Format tidak didukung: ${fileName}`);
        continue;
      }
      const buffer = fs.readFileSync(fullPath);
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const kind = fileName.startsWith('officer-resolved') || fileName.startsWith('resolved-')
        ? 'hasil_penanganan'
        : 'bukti_pelapor';

      const uploaded = await storePrivateMediaBuffer({
        buffer,
        mimeType,
        ext: ext.replace(/^\./, ''),
        sha256,
        kind,
        prefix: 'migrated',
        uploadsDir,
        uploadedBy: 'migration-script',
      });

      // Mandatory read-back verification before updating DB records
      const verifyRead = await readPrivateMediaObject(uploaded.record, uploadsDir);
      if (!verifyRead || verifyRead.buffer.length !== buffer.length) {
        throw new Error(`Verifikasi baca-ulang gagal untuk ${fileName} -> ${uploaded.record.blobPathname}`);
      }
      const readBackHash = crypto.createHash('sha256').update(verifyRead.buffer).digest('hex');
      if (readBackHash !== sha256) {
        throw new Error(`Checksum SHA-256 tidak cocok saat baca-ulang untuk ${fileName}`);
      }

      if (pool) {
        await upsertMediaObjectInPg(uploaded.record);
        const legacyUrl = `/uploads/${fileName}`;
        const cleanProxyUrl = `/api/media/${uploaded.record.id}`;
        await pool.query(
          `UPDATE laporan_foto
           SET storage_provider = $1, blob_pathname = $2, url = $3, is_private = TRUE, mime_type = $4, size_bytes = $5
           WHERE url = $6`,
          [
            uploaded.record.storageProvider,
            uploaded.record.blobPathname,
            cleanProxyUrl,
            mimeType,
            buffer.length,
            legacyUrl,
          ]
        );
        await pool.query(
          `UPDATE laporan SET primary_photo_url = $1 WHERE primary_photo_url = $2`,
          [cleanProxyUrl, legacyUrl]
        );
        await pool.query(
          `UPDATE laporan SET resolved_photo_url = $1 WHERE resolved_photo_url = $2`,
          [cleanProxyUrl, legacyUrl]
        );
      }

      migrated += 1;
      console.log(`[OK] ${fileName} -> ${uploaded.record.storageProvider}:${uploaded.record.blobPathname} (SHA-256 terverifikasi)`);
    }

    console.log(`[SUCCESS] ${migrated}/${localFiles.length} foto lokal berhasil dimigrasikan & diverifikasi. File lokal lama TETAP dipertahankan.`);
  } finally {
    if (pool) await pool.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[PHOTO MIGRATION ERROR]', err instanceof Error ? err.message : err);
  process.exit(1);
});
