import type { StaffRole, StaffSection } from '../types.ts';

export type StaffPermission =
  | 'canViewDashboard'
  | 'canViewAllReports'
  | 'onlyAssignedReports'
  | 'canVerify'
  | 'canQuarantine'
  | 'canAssignDept'
  | 'canSetPriority'
  | 'canUpdateProgress'
  | 'canComplete'
  | 'canUploadFieldPhoto'
  | 'canEditReport'
  | 'canDeleteReport'
  | 'canResetData'
  | 'canViewReporters'
  | 'canRevealPhone'
  | 'canManageStaff'
  | 'canViewAudit'
  | 'canManageSettings';

export interface StaffRoleDefinition {
  role: StaffRole;
  label: string;
  shortLabel: string;
  description: string;
  badgeTone: string;
  permissions: Record<StaffPermission, boolean>;
  allowedSections: StaffSection[];
}

export const STAFF_ROLE_LIST: StaffRole[] = [
  'SUPER_ADMIN',
  'ADMIN_POSKO',
  'VERIFIKATOR',
  'PETUGAS_LAPANGAN',
];

export const STAFF_ROLE_DEFINITIONS: Record<StaffRole, StaffRoleDefinition> = {
  SUPER_ADMIN: {
    role: 'SUPER_ADMIN',
    label: 'Super Admin',
    shortLabel: 'Super Admin',
    description:
      'Akses penuh ke seluruh fitur operasional posko, data pelapor, manajemen akun petugas, role, audit aktivitas, dan pengaturan sistem.',
    badgeTone: 'bg-indigo-600 text-white',
    permissions: {
      canViewDashboard: true,
      canViewAllReports: true,
      onlyAssignedReports: false,
      canVerify: true,
      canQuarantine: true,
      canAssignDept: true,
      canSetPriority: true,
      canUpdateProgress: true,
      canComplete: true,
      canUploadFieldPhoto: true,
      canEditReport: true,
      canDeleteReport: true,
      canResetData: true,
      canViewReporters: true,
      canRevealPhone: true,
      canManageStaff: true,
      canViewAudit: true,
      canManageSettings: true,
    },
    allowedSections: [
      'dashboard',
      'pengaduan_semua',
      'pengaduan_baru',
      'pengaduan_verifikasi',
      'pengaduan_karantina',
      'penanganan_disposisi',
      'penanganan_proses',
      'penanganan_menunggu',
      'penanganan_terlambat',
      'penanganan_selesai',
      'pelapor_daftar',
      'pelapor_riwayat',
      'peta',
      'statistik',
      'notifikasi',
      'admin_petugas',
      'admin_role',
      'admin_audit',
      'admin_pengaturan',
    ],
  },
  ADMIN_POSKO: {
    role: 'ADMIN_POSKO',
    label: 'Admin Posko',
    shortLabel: 'Admin Posko',
    description:
      'Mengelola pengaduan warga, memverifikasi laporan, menentukan prioritas dan estimasi, menugaskan dinas/petugas lapangan, serta melihat data pelapor.',
    badgeTone: 'bg-sky-700 text-white',
    permissions: {
      canViewDashboard: true,
      canViewAllReports: true,
      onlyAssignedReports: false,
      canVerify: true,
      canQuarantine: true,
      canAssignDept: true,
      canSetPriority: true,
      canUpdateProgress: true,
      canComplete: true,
      canUploadFieldPhoto: true,
      canEditReport: true,
      canDeleteReport: false,
      canResetData: false,
      canViewReporters: true,
      canRevealPhone: true,
      canManageStaff: false,
      canViewAudit: false,
      canManageSettings: false,
    },
    allowedSections: [
      'dashboard',
      'pengaduan_semua',
      'pengaduan_baru',
      'pengaduan_verifikasi',
      'pengaduan_karantina',
      'penanganan_disposisi',
      'penanganan_proses',
      'penanganan_menunggu',
      'penanganan_terlambat',
      'penanganan_selesai',
      'pelapor_daftar',
      'pelapor_riwayat',
      'peta',
      'statistik',
      'notifikasi',
    ],
  },
  VERIFIKATOR: {
    role: 'VERIFIKATOR',
    label: 'Verifikator',
    shortLabel: 'Verifikator',
    description:
      'Memeriksa laporan baru, menilai kevalidan laporan bersama Trust Index, meloloskan ke antrean peninjauan, atau mengkarantina/menolak laporan tidak valid.',
    badgeTone: 'bg-amber-600 text-white',
    permissions: {
      canViewDashboard: true,
      canViewAllReports: true,
      onlyAssignedReports: false,
      canVerify: true,
      canQuarantine: true,
      canAssignDept: false,
      canSetPriority: false,
      canUpdateProgress: false,
      canComplete: false,
      canUploadFieldPhoto: false,
      canEditReport: false,
      canDeleteReport: false,
      canResetData: false,
      canViewReporters: true,
      canRevealPhone: false,
      canManageStaff: false,
      canViewAudit: false,
      canManageSettings: false,
    },
    allowedSections: [
      'dashboard',
      'pengaduan_semua',
      'pengaduan_baru',
      'pengaduan_verifikasi',
      'pengaduan_karantina',
      'pelapor_daftar',
      'pelapor_riwayat',
      'peta',
      'notifikasi',
    ],
  },
  PETUGAS_LAPANGAN: {
    role: 'PETUGAS_LAPANGAN',
    label: 'Petugas Lapangan',
    shortLabel: 'Lapangan',
    description:
      'Hanya mengakses pengaduan yang ditugaskan kepadanya, memperbarui progres penanganan di lokasi, mengunggah foto hasil, dan menandai laporan selesai.',
    badgeTone: 'bg-emerald-600 text-white',
    permissions: {
      canViewDashboard: true,
      canViewAllReports: false,
      onlyAssignedReports: true,
      canVerify: false,
      canQuarantine: false,
      canAssignDept: false,
      canSetPriority: false,
      canUpdateProgress: true,
      canComplete: true,
      canUploadFieldPhoto: true,
      canEditReport: false,
      canDeleteReport: false,
      canResetData: false,
      canViewReporters: false,
      canRevealPhone: false,
      canManageStaff: false,
      canViewAudit: false,
      canManageSettings: false,
    },
    allowedSections: [
      'dashboard',
      'penanganan_disposisi',
      'penanganan_proses',
      'penanganan_menunggu',
      'penanganan_terlambat',
      'penanganan_selesai',
      'peta',
      'notifikasi',
    ],
  },
};

export function hasStaffPermission(
  role: StaffRole | undefined,
  permission: StaffPermission
): boolean {
  if (!role) return false;
  return Boolean(STAFF_ROLE_DEFINITIONS[role]?.permissions[permission]);
}

export function isSectionAllowedForRole(
  role: StaffRole | undefined,
  section: StaffSection
): boolean {
  if (!role) return false;
  return STAFF_ROLE_DEFINITIONS[role]?.allowedSections.includes(section) ?? false;
}

export function maskPhoneNumber(rawPhone?: string | null): string | null {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  const cleaned = rawPhone.replace(/\s+/g, '').trim();
  if (!cleaned) return null;
  const digits = cleaned.replace(/[^\d+]/g, '');
  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}****`;
  }
  if (digits.length <= 7) {
    return `${digits.slice(0, 3)}-****`;
  }
  const prefix = digits.slice(0, 4);
  const suffix = digits.slice(-4);
  return `${prefix}-****-${suffix}`;
}
