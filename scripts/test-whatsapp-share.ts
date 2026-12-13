#!/usr/bin/env tsx
/**
 * CIGAP — Public WhatsApp Share Status Consistency & Privacy Regression Suite
 *
 * Purely local unit test suite (zero DB/network/env side effects):
 * - Verifies all 8 ReportStatus values map accurately to status label & condition text
 * - Verifies `selesai` (with OR without `resolvedPhotoUrl`, e.g., CPT-2026-008) NEVER outputs
 *   "Sedang dalam proses penanganan"
 * - Verifies `tindak_lanjut` outputs active handling condition text
 * - Verifies `ditolak` outputs rejection text and NEVER claims the report is being handled
 * - Verifies status transitions immediately update generated WhatsApp URL & text
 * - Verifies zero leakage of internalNotes, adminNotes, rejectionReason, phone, email, or tracking token
 */

import assert from 'node:assert/strict';
import type { ReportItem, ReportStatus } from '../src/types';
import { STATUS_LABELS } from '../src/data/cigapConstants';
import {
  buildCitizenShareWhatsAppMessage,
  generateAdminWhatsAppUrl,
  generateCitizenShareWhatsAppUrl,
  getPublicStatusShareCondition,
  STATUS_SHARE_CONDITION_MAP,
} from '../src/utils/whatsappNotification';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err instanceof Error ? err.stack || err.message : String(err)}`);
  }
}

function decodeWhatsAppText(url: string): string {
  const parsed = new URL(url);
  const text = parsed.searchParams.get('text');
  assert.ok(text && text.length > 0, `Expected non-empty text query param in URL: ${url}`);
  return text;
}

function makeSyntheticReport(overrides: Partial<ReportItem> = {}): ReportItem {
  return {
    id: 'CPT-2026-008',
    title: 'Perbaikan tutup saluran air di Jl. Dewi Sartika Ciputat',
    description: 'Tutup saluran air retak dan membahayakan pejalan kaki.',
    category: 'infrastruktur_fasilitas',
    status: 'diterima',
    kelurahan: 'Ciputat',
    locationName: 'Jl. Dewi Sartika No. 45 Ciputat',
    coordinates: { lat: -6.3115, lng: 106.7452 },
    reporterName: 'Warga Anonim',
    isAnonymous: true,
    createdAt: '13 Des 2026, 09:00 WIB',
    updatedAt: '13 Des 2026, 14:11 WIB',
    upvotes: 5,
    timeline: [],
    ...overrides,
  };
}

async function main(): Promise<void> {
  console.log('\n=== CIGAP Public WhatsApp Share Status Consistency Regression Suite ===\n');

  const ALL_STATUSES: ReportStatus[] = [
    'diterima',
    'diverifikasi',
    'dalam_peninjauan',
    'diteruskan_ke_dinas',
    'tindak_lanjut',
    'menunggu_tindak_lanjut',
    'selesai',
    'ditolak',
  ];

  // 1. Seluruh 8 status memiliki pemetaan kondisi eksplisit & konsisten dengan STATUS_LABELS
  await runTest('1. All 8 ReportStatus values have explicit condition mappings consistent with STATUS_LABELS', () => {
    for (const status of ALL_STATUSES) {
      assert.ok(STATUS_SHARE_CONDITION_MAP[status], `Missing STATUS_SHARE_CONDITION_MAP entry for ${status}`);
      const meta = getPublicStatusShareCondition(status);
      assert.equal(meta.status, status);
      assert.equal(meta.label, STATUS_LABELS[status].label);
      assert.ok(meta.conditionText.length >= 20, `Condition text too short for ${status}`);

      const url = generateCitizenShareWhatsAppUrl(makeSyntheticReport({ status }));
      assert.ok(url.startsWith('https://api.whatsapp.com/send?text='));
      const decoded = decodeWhatsAppText(url);
      assert.ok(
        decoded.includes(`*Status*: *${STATUS_LABELS[status].label.toUpperCase()}*`),
        `Decoded WA message must include uppercase status label for ${status}`
      );
      assert.ok(
        decoded.includes(`*Kondisi*: ${meta.conditionText}`),
        `Decoded WA message must include mapped conditionText for ${status}`
      );
    }
  });

  // 2. Status selesai (baik TANPA maupun DENGAN resolvedPhotoUrl, kasus CPT-2026-008) tidak boleh menyebut "Sedang dalam proses penanganan"
  await runTest('2. Status selesai (with or without resolvedPhotoUrl) states completed and NEVER outputs "Sedang dalam proses penanganan"', () => {
    const completedWithoutPhoto = makeSyntheticReport({
      id: 'CPT-2026-008',
      status: 'selesai',
      resolvedPhotoUrl: undefined,
    });
    const completedWithPhoto = makeSyntheticReport({
      id: 'CPT-2026-008',
      status: 'selesai',
      resolvedPhotoUrl: '/api/media/med-resolved-1234',
    });

    for (const rep of [completedWithoutPhoto, completedWithPhoto]) {
      const url = generateCitizenShareWhatsAppUrl(rep);
      const decoded = decodeWhatsAppText(url);
      assert.ok(decoded.includes('*SELESAI DITANGANI*'), 'Must include SELESAI DITANGANI status');
      assert.ok(
        decoded.toLowerCase().includes('telah selesai'),
        `Completed status must clearly state penanganan telah selesai (got: ${decoded})`
      );
      assert.equal(
        decoded.toLowerCase().includes('sedang dalam proses penanganan'),
        false,
        'Completed status MUST NEVER output "Sedang dalam proses penanganan"'
      );
    }
  });

  // 3. Status tindak_lanjut (Dalam Penanganan) menghasilkan teks sedang dalam proses penanganan
  await runTest('3. Status tindak_lanjut produces active handling condition text', () => {
    const inProgress = makeSyntheticReport({
      status: 'tindak_lanjut',
      // Even if a stale resolvedPhotoUrl existed on the object, status MUST remain the single source of truth!
      resolvedPhotoUrl: '/api/media/med-stale-9999',
    });
    const decoded = decodeWhatsAppText(generateCitizenShareWhatsAppUrl(inProgress));
    assert.ok(decoded.includes('*DALAM PENANGANAN*'));
    assert.ok(decoded.toLowerCase().includes('sedang dalam proses penanganan'));
    assert.equal(
      decoded.toLowerCase().includes('telah selesai'),
      false,
      'tindak_lanjut must NOT claim selesai even if resolvedPhotoUrl is present'
    );
  });

  // 4. Status ditolak menghasilkan teks penolakan dan TIDAK menyebut sedang ditangani
  await runTest('4. Status ditolak produces rejection condition text and NEVER claims report is being handled', () => {
    const rejected = makeSyntheticReport({
      status: 'ditolak',
      resolvedPhotoUrl: undefined,
    });
    const decoded = decodeWhatsAppText(generateCitizenShareWhatsAppUrl(rejected));
    assert.ok(decoded.includes('*LAPORAN DITOLAK*'));
    assert.ok(decoded.toLowerCase().includes('ditolak') && decoded.toLowerCase().includes('tidak diproses'));
    assert.equal(decoded.toLowerCase().includes('sedang dalam proses penanganan'), false);
    assert.equal(decoded.toLowerCase().includes('sedang ditangani'), false);
    assert.equal(decoded.toLowerCase().includes('telah selesai diperbaiki'), false);
  });

  // 5. Status lain (diterima, diverifikasi, dalam_peninjauan, diteruskan_ke_dinas, menunggu_tindak_lanjut) tidak salah menggunakan "Sedang dalam proses penanganan"
  await runTest('5. Non-tindak_lanjut workflow statuses produce accurate stage-specific condition text', () => {
    const stageChecks: Array<{ status: ReportStatus; expectedSubstring: string }> = [
      { status: 'diterima', expectedSubstring: 'menunggu proses verifikasi' },
      { status: 'diverifikasi', expectedSubstring: 'sedang diverifikasi' },
      { status: 'dalam_peninjauan', expectedSubstring: 'peninjauan teknis' },
      { status: 'diteruskan_ke_dinas', expectedSubstring: 'diteruskan ke dinas teknis' },
      { status: 'menunggu_tindak_lanjut', expectedSubstring: 'menunggu tindak lanjut' },
    ];

    for (const check of stageChecks) {
      const decoded = decodeWhatsAppText(
        generateCitizenShareWhatsAppUrl(makeSyntheticReport({ status: check.status }))
      );
      assert.ok(
        decoded.toLowerCase().includes(check.expectedSubstring),
        `Status ${check.status} must mention "${check.expectedSubstring}"`
      );
      assert.equal(
        decoded.toLowerCase().includes('sedang dalam proses penanganan'),
        false,
        `Status ${check.status} must NOT fall back to "Sedang dalam proses penanganan"`
      );
    }
  });

  // 6. Perubahan status laporan langsung tercermin pada pesan WhatsApp
  await runTest('6. Report status transitions immediately reflect in generated WhatsApp share message', () => {
    const base = makeSyntheticReport({ id: 'CPT-2026-008', status: 'diterima' });
    const msg1 = decodeWhatsAppText(generateCitizenShareWhatsAppUrl(base));
    assert.ok(msg1.includes('*LAPORAN DITERIMA*'));
    assert.ok(msg1.toLowerCase().includes('menunggu proses verifikasi'));

    const updatedInProgress = { ...base, status: 'tindak_lanjut' as ReportStatus };
    const msg2 = decodeWhatsAppText(generateCitizenShareWhatsAppUrl(updatedInProgress));
    assert.ok(msg2.includes('*DALAM PENANGANAN*'));
    assert.ok(msg2.toLowerCase().includes('sedang dalam proses penanganan'));

    const updatedCompleted = { ...updatedInProgress, status: 'selesai' as ReportStatus };
    const msg3 = decodeWhatsAppText(generateCitizenShareWhatsAppUrl(updatedCompleted));
    assert.ok(msg3.includes('*SELESAI DITANGANI*'));
    assert.ok(msg3.toLowerCase().includes('telah selesai'));
    assert.equal(msg3.toLowerCase().includes('sedang dalam proses penanganan'), false);

    const updatedRejected = { ...base, status: 'ditolak' as ReportStatus };
    const msg4 = decodeWhatsAppText(generateCitizenShareWhatsAppUrl(updatedRejected));
    assert.ok(msg4.includes('*LAPORAN DITOLAK*'));
    assert.ok(msg4.toLowerCase().includes('tidak diproses'));
  });

  // 7. Tidak ada kebocoran catatan internal, nomor telepon, email, atau token pelacakan dalam pesan publik
  await runTest('7. Zero leakage of internalNotes, adminNotes, rejectionReason, phone, email, or tracking token', () => {
    const sentinelInternal = 'RAHASIA_INTERNAL_POSKO_9981';
    const sentinelAdmin = 'CATATAN_ADMIN_MENTAH_7742';
    const sentinelRejection = 'HEURISTIK_ANTIFRAUD_SKOR_18PCT';
    const sentinelPhone = '081234567890';
    const sentinelEmail = 'pelapor.rahasia@example.test';
    const sentinelToken = 'CGP-ABCDEF-123456-789XYZ';
    const sentinelTokenHash = 'sha256-hash-secret-abc123';
    const sentinelRawName = 'Nama Rahasia Pelapor';

    const sensitiveReport = makeSyntheticReport({
      status: 'selesai',
      title: `Jalan rusak hubungi ${sentinelPhone} atau ${sentinelEmail} token ${sentinelToken}`,
      locationName: `Jl. Juanda dekat pos (${sentinelPhone})`,
      reporterName: sentinelRawName,
      reporterPhone: sentinelPhone,
      internalNotes: sentinelInternal,
      adminNotes: sentinelAdmin,
      rejectionReason: sentinelRejection,
      publicStatusNote: `Catatan publik ${sentinelInternal}`,
      hasTrackingToken: true,
    }) as ReportItem & { trackingToken?: string; trackingTokenHash?: string };
    sensitiveReport.trackingToken = sentinelToken;
    sensitiveReport.trackingTokenHash = sentinelTokenHash;

    const url = generateCitizenShareWhatsAppUrl(sensitiveReport);
    const decoded = decodeWhatsAppText(url);
    const directMsg = buildCitizenShareWhatsAppMessage(sensitiveReport);

    for (const payload of [url, decoded, directMsg]) {
      assert.equal(payload.includes(sentinelInternal), false, 'internalNotes must NOT leak');
      assert.equal(payload.includes(sentinelAdmin), false, 'adminNotes must NOT leak');
      assert.equal(payload.includes(sentinelRejection), false, 'rejectionReason must NOT leak');
      assert.equal(payload.includes(sentinelPhone), false, 'Phone number must NOT leak');
      assert.equal(payload.includes(sentinelEmail), false, 'Email must NOT leak');
      assert.equal(payload.includes(sentinelToken), false, 'Tracking token must NOT leak');
      assert.equal(payload.includes(sentinelTokenHash), false, 'Tracking token hash must NOT leak');
      assert.equal(payload.includes(sentinelRawName), false, 'Raw reporterName must NOT leak');
    }
  });

  // 8. Fallback status tidak dikenal & fallback generateAdminWhatsAppUrl juga konsisten dengan status terkini
  await runTest('8. Unknown status fallback & admin WA default note never falsely claim "Sedang dalam proses penanganan"', () => {
    const unknownMsg = buildCitizenShareWhatsAppMessage(
      makeSyntheticReport({ status: 'unknown_future_status' as unknown as ReportStatus })
    );
    assert.equal(unknownMsg.toLowerCase().includes('sedang dalam proses penanganan'), false);

    const adminCompletedUrl = generateAdminWhatsAppUrl(
      makeSyntheticReport({
        status: 'selesai',
        reporterPhone: '081200001111',
        publicStatusNote: undefined,
        adminNotes: undefined,
      })
    );
    const adminCompletedText = decodeWhatsAppText(adminCompletedUrl);
    assert.ok(adminCompletedText.includes('*SELESAI DITANGANI*'));
    assert.ok(adminCompletedText.toLowerCase().includes('telah selesai'));
    assert.equal(adminCompletedText.toLowerCase().includes('sedang dalam penanganan'), false);

    const adminRejectedUrl = generateAdminWhatsAppUrl(
      makeSyntheticReport({
        status: 'ditolak',
        reporterPhone: '081200001111',
        publicStatusNote: undefined,
        adminNotes: undefined,
      })
    );
    const adminRejectedText = decodeWhatsAppText(adminRejectedUrl);
    assert.ok(adminRejectedText.includes('*LAPORAN DITOLAK*'));
    assert.ok(adminRejectedText.toLowerCase().includes('ditolak'));
    assert.equal(adminRejectedText.toLowerCase().includes('sedang dalam penanganan'), false);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${passed + failed})\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal WhatsApp share test error:', err);
  process.exit(1);
});
