#!/usr/bin/env tsx
/**
 * CiGap — Non-Destructive Legacy Data Backup & Checksum Manifest Generator
 *
 * Backs up:
 *  - data/cigap-db.json
 *  - data/cigap-sessions.json (if present)
 *  - all files in data/uploads/
 *
 * Generates SHA-256 checksums & exact table/relation counts in backups/<timestamp>/manifest.json.
 * NEVER modifies, overwrites, or deletes original source files.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

function sha256File(filePath: string): { sha256: string; sizeBytes: number } {
  const buf = fs.readFileSync(filePath);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    sizeBytes: buf.length,
  };
}

function formatBackupStamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(
    date.getUTCHours()
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

function runBackup(): void {
  const rootDir = process.cwd();
  const dataDir = process.env.CIGAP_DATA_DIR?.trim() || path.join(rootDir, 'data');
  const dbPath = path.join(dataDir, 'cigap-db.json');
  const sessionsPath = path.join(dataDir, 'cigap-sessions.json');
  const uploadsDir = path.join(dataDir, 'uploads');
  const staticAssetsDir = path.join(rootDir, 'public', 'assets', 'images');

  if (!fs.existsSync(dbPath)) {
    console.error(`[BACKUP FAILED] File sumber tidak ditemukan: ${dbPath}`);
    process.exit(1);
  }

  const outBase = process.env.CIGAP_BACKUP_DIR?.trim() || path.join(rootDir, 'backups');
  const stamp = formatBackupStamp();
  const backupDir = path.join(outBase, stamp);
  const backupUploadsDir = path.join(backupDir, 'uploads');
  fs.mkdirSync(backupUploadsDir, { recursive: true });

  const checksums: Array<{ relativePath: string; sha256: string; sizeBytes: number }> = [];

  // 1. Copy cigap-db.json
  const destDbPath = path.join(backupDir, 'cigap-db.json');
  fs.copyFileSync(dbPath, destDbPath);
  const dbHash = sha256File(destDbPath);
  checksums.push({ relativePath: 'cigap-db.json', ...dbHash });

  // 2. Copy cigap-sessions.json (if exists)
  let sessionCount = 0;
  if (fs.existsSync(sessionsPath)) {
    const destSessPath = path.join(backupDir, 'cigap-sessions.json');
    fs.copyFileSync(sessionsPath, destSessPath);
    const sessHash = sha256File(destSessPath);
    checksums.push({ relativePath: 'cigap-sessions.json', ...sessHash });
    try {
      const parsedSess = JSON.parse(fs.readFileSync(destSessPath, 'utf-8')) as { sessions?: unknown[] };
      sessionCount = Array.isArray(parsedSess.sessions) ? parsedSess.sessions.length : 0;
    } catch {
      sessionCount = 0;
    }
  }

  // 3. Copy all uploads/*
  let uploadedFileCount = 0;
  if (fs.existsSync(uploadsDir)) {
    const entries = fs.readdirSync(uploadsDir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const src = path.join(uploadsDir, ent.name);
      const dst = path.join(backupUploadsDir, ent.name);
      fs.copyFileSync(src, dst);
      const h = sha256File(dst);
      checksums.push({ relativePath: `uploads/${ent.name}`, ...h });
      uploadedFileCount += 1;
    }
  }

  // 4. Parse JSON counts & relational integrity
  const dbRaw = JSON.parse(fs.readFileSync(destDbPath, 'utf-8')) as {
    reports?: Array<{
      id: string;
      reporterId?: string | null;
      photos?: Array<{ url?: string }>;
      resolvedPhotoUrl?: string;
      timeline?: unknown[];
      trackingTokenHash?: string;
    }>;
    reporters?: Array<{ id_pelapor: string }>;
    notifications?: unknown[];
    supports?: unknown[];
    staffUsers?: unknown[];
    auditLogs?: unknown[];
    otpChallenges?: unknown[];
    idempotencyRecords?: unknown[];
  };

  const reports = Array.isArray(dbRaw.reports) ? dbRaw.reports : [];
  const reporters = Array.isArray(dbRaw.reporters) ? dbRaw.reporters : [];
  const photoCount = reports.reduce(
    (sum, r) => sum + (Array.isArray(r.photos) ? r.photos.length : 0) + (r.resolvedPhotoUrl ? 1 : 0),
    0
  );
  const timelineCount = reports.reduce(
    (sum, r) => sum + (Array.isArray(r.timeline) ? r.timeline.length : 0),
    0
  );
  const linkedReportsCount = reports.filter((r) => Boolean(r.reporterId)).length;
  const trackingHashCount = reports.filter((r) => Boolean(r.trackingTokenHash)).length;

  // Verify static images referenced by historical reports exist on disk
  const missingStaticPhotos: string[] = [];
  for (const r of reports) {
    for (const p of r.photos || []) {
      if (p?.url?.startsWith('/assets/images/')) {
        const assetName = p.url.slice('/assets/images/'.length);
        const assetPath = path.join(staticAssetsDir, assetName);
        if (!fs.existsSync(assetPath)) {
          missingStaticPhotos.push(p.url);
        }
      }
    }
  }

  const expectedLegacyIds = [
    'CPT-2026-001',
    'CPT-2026-002',
    'CPT-2026-003',
    'CPT-2026-004',
    'CPT-2026-005',
    'CPT-2026-006',
    'CPT-2026-007',
  ];
  const presentIds = new Set(reports.map((r) => r.id));
  const missingLegacyIds = expectedLegacyIds.filter((id) => !presentIds.has(id));

  const manifest = {
    createdAt: new Date().toISOString(),
    sourceDataDir: dataDir,
    backupDir,
    nonDestructive: true,
    counts: {
      reports: reports.length,
      reporters: reporters.length,
      linkedReportsToReporters: linkedReportsCount,
      unlinkedAnonymousReports: reports.length - linkedReportsCount,
      photos: photoCount,
      timelineSteps: timelineCount,
      notifications: Array.isArray(dbRaw.notifications) ? dbRaw.notifications.length : 0,
      supports: Array.isArray(dbRaw.supports) ? dbRaw.supports.length : 0,
      staffUsers: Array.isArray(dbRaw.staffUsers) ? dbRaw.staffUsers.length : 0,
      auditLogs: Array.isArray(dbRaw.auditLogs) ? dbRaw.auditLogs.length : 0,
      otpChallenges: Array.isArray(dbRaw.otpChallenges) ? dbRaw.otpChallenges.length : 0,
      idempotencyRecords: Array.isArray(dbRaw.idempotencyRecords) ? dbRaw.idempotencyRecords.length : 0,
      trackingTokenHashes: trackingHashCount,
      sessions: sessionCount,
      localUploadFiles: uploadedFileCount,
    },
    legacyIntegrity: {
      hasAllSevenHistoricalReports: missingLegacyIds.length === 0,
      missingLegacyIds,
      hasPlp2026001: reporters.some((rep) => rep.id_pelapor === 'PLP-2026-001'),
      missingStaticPhotos,
    },
    checksums,
  };

  const manifestPath = path.join(backupDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

  console.log('=== CIGAP NON-DESTRUCTIVE BACKUP COMPLETE ===');
  console.log(`Manifest : ${manifestPath}`);
  console.log(`Reports  : ${manifest.counts.reports} (Legacy 001..007 utuh: ${manifest.legacyIntegrity.hasAllSevenHistoricalReports ? 'YA' : 'TIDAK'})`);
  console.log(`Reporters: ${manifest.counts.reporters} (PLP-2026-001 ada: ${manifest.legacyIntegrity.hasPlp2026001 ? 'YA' : 'TIDAK'})`);
  console.log(`Photos   : ${manifest.counts.photos} | Timeline: ${manifest.counts.timelineSteps} | Uploads lokal: ${manifest.counts.localUploadFiles}`);
  console.log(`SHA-256 cigap-db.json: ${dbHash.sha256}`);
}

runBackup();
