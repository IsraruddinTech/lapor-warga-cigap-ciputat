// server.ts
import "dotenv/config";
import express from "express";
import fs3 from "fs";
import path3 from "path";
import crypto8 from "crypto";
import { fileURLToPath } from "url";

// src/data/mockReports.ts
var INITIAL_REPORTS = [
  {
    id: "CPT-2026-001",
    title: "Lubang Aspal Menganga Dekat Pasar Ciputat",
    description: "Terdapat 2 lubang aspal yang cukup dalam (sekitar 15 cm) tepat di lajur kiri arah Pasar Ciputat menuju Jl. Dewi Sartika. Sangat membahayakan pengendara motor saat malam atau hujan tergenang air.",
    category: "jalan_rusak",
    status: "tindak_lanjut",
    urgency: "tinggi",
    kelurahan: "Ciputat",
    locationName: "Jl. Dewi Sartika No. 12, sebelum perempatan Pasar Ciputat",
    coordinates: { lat: -6.3115, lng: 106.7452 },
    reporterName: "Bambang Sudarsono",
    isAnonymous: false,
    photoUrl: "/assets/images/pothole.jpg",
    photos: [
      {
        id: "ph-001-1",
        url: "/assets/images/pothole.jpg",
        caption: "Kondisi lubang aspal berdiameter \xB180cm di lajur kiri arah Pasar Ciputat.",
        uploadedAt: "15 Nov 2026, 08:30 WIB"
      },
      {
        id: "ph-001-2",
        url: "/assets/images/road_pothole_evidence_1789879667430.jpg",
        caption: "Tampak dekat kedalaman lubang tergenang air pasca hujan.",
        uploadedAt: "15 Nov 2026, 08:31 WIB"
      }
    ],
    createdAt: "15 Nov 2026, 08:30 WIB",
    createdAtIso: "2026-11-15T08:30:00+07:00",
    updatedAt: "17 Nov 2026, 09:00 WIB",
    estimatedCompletion: "20 November 2026",
    estimatedCompletionDate: "2026-11-20",
    estimatedUpdatedAt: "17 Nov 2026, 09:00 WIB",
    assignedDepartment: "Dinas Sumber Daya Air, Bina Marga & Bina Konstruksi (DSDABMBK Tangsel)",
    officerName: "Budi Santoso (Koordinator Satgas Jalan)",
    adminNotes: "Laporan diverifikasi prioritas tinggi. Material aspal hotmix dan tim satgas jalan sudah dikerahkan ke lokasi untuk penambalan.",
    upvotes: 42,
    verification: {
      trustScore: 94,
      isSuspectedFake: false,
      verdict: "valid",
      reasons: ["Koordinat GPS valid di Jl. Dewi Sartika Ciputat", "Foto bukti lolos pemeriksaan teknis", "Narasi detail & bebas spam"],
      checks: {
        gpsRadiusValid: true,
        photoAuthenticity: true,
        antiSpamScore: 95,
        contactVerified: true,
        duplicateClusterRisk: "rendah"
      }
    },
    timeline: [
      {
        id: "t1",
        status: "diterima",
        title: "Laporan Diterima",
        description: "Laporan tercatat dengan ID tiket #CPT-2026-001 dan masuk ke antrean sistem CiGap.",
        timestamp: "15 Nov 2026, 08:30 WIB",
        actor: "Sistem Otomatis CIGAP"
      },
      {
        id: "t2",
        status: "diverifikasi",
        title: "Sedang Diverifikasi",
        description: "Laporan divalidasi oleh petugas posko wilayah Ciputat. Kelengkapan bukti dan titik koordinat dinyatakan valid.",
        timestamp: "15 Nov 2026, 10:15 WIB",
        actor: "Budi Santoso (Pengawas Lapangan)"
      },
      {
        id: "t2b",
        status: "dalam_peninjauan",
        title: "Dalam Peninjauan",
        description: "Tim survei teknis menilai kerusakan membutuhkan perbaikan aspal hotmix segera.",
        timestamp: "15 Nov 2026, 14:20 WIB",
        actor: "Tim Survei DSDABMBK"
      },
      {
        id: "t2c",
        status: "diteruskan_ke_dinas",
        title: "Diteruskan ke Dinas",
        description: "Pengaduan resmi didisposisikan ke Dinas Sumber Daya Air, Bina Marga & Bina Konstruksi (DSDABMBK Tangsel).",
        timestamp: "16 Nov 2026, 08:00 WIB",
        actor: "Posko Terpadu CiGap"
      },
      {
        id: "t3",
        status: "tindak_lanjut",
        title: "Dalam Penanganan",
        description: "Tim satgas DSDABMBK telah membawa mesin stamper dan aspal hotmix ke lokasi. Area sudah diberi safety cone.",
        timestamp: "17 Nov 2026, 09:00 WIB",
        actor: "Satgas Jalan Tangsel Regu 2"
      }
    ]
  },
  {
    id: "CPT-2026-002",
    title: "Lampu PJU Mati Total Sepanjang Jalur Situ Gintung",
    description: "Lampu penerangan jalan umum (PJU) padam sebanyak 4 titik berturut-turut di sekitar tikungan jalan akses Danau Situ Gintung. Kondisi gelap gulita rawan kecelakaan dan kejahatan jalanan.",
    category: "lampu_mati",
    status: "selesai",
    urgency: "sedang",
    kelurahan: "Cipayung",
    locationName: "Jl. Pisangan Raya arah Situ Gintung RW 04",
    coordinates: { lat: -6.3056, lng: 106.7584 },
    reporterName: "Warga Peduli Situ Gintung",
    isAnonymous: true,
    photoUrl: "/assets/images/streetlight.jpg",
    photos: [
      {
        id: "ph-002-1",
        url: "/assets/images/streetlight.jpg",
        caption: "Tiang lampu PJU padam total di tikungan Jl. Pisangan Raya.",
        uploadedAt: "10 Nov 2026, 19:40 WIB"
      },
      {
        id: "ph-002-2",
        url: "/assets/images/streetlight_pju_evidence_1789879679606.jpg",
        caption: "Kondisi jalur gelap saat malam hari membahayakan pengendara.",
        uploadedAt: "10 Nov 2026, 19:42 WIB"
      }
    ],
    resolvedPhotoUrl: "/assets/images/streetlight_pju_evidence_1789879679606.jpg",
    createdAt: "10 Nov 2026, 19:40 WIB",
    createdAtIso: "2026-11-10T19:40:00+07:00",
    updatedAt: "12 Nov 2026, 18:00 WIB",
    estimatedCompletion: "Selesai 12 November 2026",
    estimatedCompletionDate: "2026-11-12",
    assignedDepartment: "Dinas Perhubungan (Dishub) Seksi Penerangan Jalan Tangsel",
    officerName: "Hendra Wijaya (Teknisi PJU Tim 1)",
    adminNotes: "Penggantian modul trafo dan lampu LED hemat energi 120W telah rampung dikerjakan.",
    upvotes: 28,
    feedback: {
      rating: 5,
      comment: "Luar biasa respons cepat dari tim Dishub! Kemarin malam lapor, sorenya mobil tangga sudah datang dan malam ini langsung terang benderang. Terima kasih Pemkot Tangsel & CIGAP!",
      createdAt: "12 Nov 2026, 21:10 WIB",
      civicName: "Warga RW 04 Cipayung",
      upvotes: 19
    },
    timeline: [
      {
        id: "t10",
        status: "diterima",
        title: "Laporan Diterima",
        description: "Keluhan PJU padam diterima melalui portal warga CiGap.",
        timestamp: "10 Nov 2026, 19:40 WIB",
        actor: "Portal LaporWarga"
      },
      {
        id: "t11",
        status: "diverifikasi",
        title: "Sedang Diverifikasi",
        description: "Nomor tiang PJU teridentifikasi pada sistem GIS Dishub (Tiang CPT-PJU-889).",
        timestamp: "11 Nov 2026, 08:30 WIB",
        actor: "Admin Dishub Tangsel"
      },
      {
        id: "t11b",
        status: "diteruskan_ke_dinas",
        title: "Diteruskan ke Dinas",
        description: "Diteruskan kepada Dinas Perhubungan Seksi Penerangan Jalan Umum.",
        timestamp: "11 Nov 2026, 10:00 WIB",
        actor: "Posko CiGap"
      },
      {
        id: "t12",
        status: "tindak_lanjut",
        title: "Dalam Penanganan",
        description: "Teknisi dengan armada mobil skylift melakukan penggantian armature LED dan kabel konektor.",
        timestamp: "12 Nov 2026, 14:20 WIB",
        actor: "Hendra Wijaya (Teknisi PJU Tim 1)"
      },
      {
        id: "t13",
        status: "selesai",
        title: "Selesai",
        description: "PJU telah menyala terang kembali dan dilakukan uji nyala kelistrikan.",
        timestamp: "12 Nov 2026, 18:00 WIB",
        actor: "Dishub Tangsel"
      }
    ]
  },
  {
    id: "CPT-2026-003",
    title: "Tumpukan Sampah Liar Mengotori Bahu Jalan Flyover Ciputat",
    description: "Banyak kantong sampah plastik dan limbah sayur basah menumpuk di bawah flyover Ciputat samping halte angkot. Baunya sangat menyengat dan mencemari pemandangan kota.",
    category: "sampah_menumpuk",
    status: "selesai",
    urgency: "sedang",
    kelurahan: "Ciputat",
    locationName: "Kolong Flyover Ciputat, dekat halte angkot D01",
    coordinates: { lat: -6.3138, lng: 106.7431 },
    reporterName: "Siti Rahmawati",
    isAnonymous: false,
    photoUrl: "/assets/images/waste.jpg",
    photos: [
      {
        id: "ph-003-1",
        url: "/assets/images/waste.jpg",
        caption: "Tumpukan kantong sampah di bahu jalan kolong Flyover Ciputat.",
        uploadedAt: "13 Nov 2026, 07:15 WIB"
      },
      {
        id: "ph-003-2",
        url: "/assets/images/waste_cleanup_evidence_1789879692850.jpg",
        caption: "Sisi halte angkot yang terdampak bau dan ceceran limbah.",
        uploadedAt: "13 Nov 2026, 07:16 WIB"
      }
    ],
    resolvedPhotoUrl: "/assets/images/waste_cleanup_evidence_1789879692850.jpg",
    createdAt: "13 Nov 2026, 07:15 WIB",
    createdAtIso: "2026-11-13T07:15:00+07:00",
    updatedAt: "13 Nov 2026, 13:45 WIB",
    estimatedCompletion: "Selesai 13 November 2026",
    estimatedCompletionDate: "2026-11-13",
    assignedDepartment: "Dinas Lingkungan Hidup (DLH) Kota Tangerang Selatan",
    officerName: "Agus Salim (Pengawas DLH Ciputat)",
    adminNotes: "Armada dump truck compactor DLH telah mengangkut seluruh sampah ke TPA Cipeucang, dipasang spanduk larangan membuang sampah liar.",
    upvotes: 35,
    feedback: {
      rating: 5,
      comment: "Cepat sekali diangkut bersih, sekarang tidak bau lagi pas nunggu angkot. Semoga ada patroli Satpol PP biar ga buang sampah sembarangan lagi.",
      createdAt: "13 Nov 2026, 16:30 WIB",
      civicName: "Siti Rahmawati",
      upvotes: 14
    },
    timeline: [
      {
        id: "t20",
        status: "diterima",
        title: "Laporan Diterima",
        description: "Laporan kebersihan lingkungan diterima oleh sistem CiGap.",
        timestamp: "13 Nov 2026, 07:15 WIB",
        actor: "Sistem CIGAP"
      },
      {
        id: "t21",
        status: "diverifikasi",
        title: "Sedang Diverifikasi",
        description: "Pengawas kebersihan memverifikasi volume sampah kurang lebih 1.5 ton.",
        timestamp: "13 Nov 2026, 09:00 WIB",
        actor: "Agus Salim (Pengawas DLH)"
      },
      {
        id: "t22",
        status: "tindak_lanjut",
        title: "Dalam Penanganan",
        description: "Armada truk sampah DLH dan 5 petugas pesapon melakukan pembersihan dan penyemprotan desinfektan.",
        timestamp: "13 Nov 2026, 11:30 WIB",
        actor: "Pesapon & Armada DLH Tangsel"
      },
      {
        id: "t23",
        status: "selesai",
        title: "Selesai",
        description: "Bahu jalan steril dari sampah dan dipasang plang sanksi Perda No. 3 Th 2019.",
        timestamp: "13 Nov 2026, 13:45 WIB",
        actor: "DLH Kota Tangerang Selatan"
      }
    ]
  },
  {
    id: "CPT-2026-004",
    title: "Saluran Drainase Tersumbat Sampah & Sedimen Lumpur di Serua Indah",
    description: "Gorong-gorong tersumbat pekat lumpur dan botol plastik. Setiap kali hujan lebih dari 30 menit, air langsung meluap ke badan jalan setinggi betis orang dewasa.",
    category: "drainase_tersumbat",
    status: "diteruskan_ke_dinas",
    urgency: "darurat",
    kelurahan: "Serua Indah",
    locationName: "Jl. Merpati Raya No. 88, depan SDN Serua Indah 01",
    coordinates: { lat: -6.3198, lng: 106.7291 },
    reporterName: "H. Suwandi (Ketua RT 03)",
    isAnonymous: false,
    photoUrl: "/assets/images/drainage.jpg",
    photos: [
      {
        id: "ph-004-1",
        url: "/assets/images/drainage.jpg",
        caption: "Mulut gorong-gorong tertutup sedimen lumpur dan sampah plastik.",
        uploadedAt: "16 Nov 2026, 06:10 WIB"
      },
      {
        id: "ph-004-2",
        url: "/assets/images/drainage_canal_evidence_1789879710573.jpg",
        caption: "Air saluran meluap hingga ke bahu jalan depan sekolah.",
        uploadedAt: "16 Nov 2026, 06:12 WIB"
      }
    ],
    createdAt: "16 Nov 2026, 06:10 WIB",
    createdAtIso: "2026-11-16T06:10:00+07:00",
    updatedAt: "17 Nov 2026, 07:45 WIB",
    estimatedCompletion: "21 November 2026",
    estimatedCompletionDate: "2026-11-21",
    estimatedUpdatedAt: "17 Nov 2026, 07:45 WIB",
    assignedDepartment: "Tim Drainase & Pengendalian Banjir (DSDABMBK Tangsel)",
    officerName: "Dedi Kurniawan (Satgas SDA Wilayah Selatan)",
    adminNotes: "Laporan telah diteruskan ke dinas teknis. Menunggu penurunan unit mobil pompa lumpur (vacuum sediment) dan koordinasi lalu lintas.",
    upvotes: 51,
    timeline: [
      {
        id: "t30",
        status: "diterima",
        title: "Laporan Diterima",
        description: "Laporan keluhan drainase warga RT 03 Serua Indah masuk ke sistem CiGap.",
        timestamp: "16 Nov 2026, 06:10 WIB",
        actor: "Sistem CIGAP"
      },
      {
        id: "t31",
        status: "diverifikasi",
        title: "Sedang Diverifikasi",
        description: "Telah ditinjau kelengkapan foto dan validitas lokasi di depan SDN Serua Indah 01.",
        timestamp: "16 Nov 2026, 07:45 WIB",
        actor: "Posko Siaga Ciputat"
      },
      {
        id: "t32",
        status: "dalam_peninjauan",
        title: "Dalam Peninjauan",
        description: "Lurah dan pengawas SDA meninjau titik sumbatan saluran air sepanjang 35 meter.",
        timestamp: "16 Nov 2026, 13:20 WIB",
        actor: "Satuan Reaksi Cepat SDA"
      },
      {
        id: "t33",
        status: "diteruskan_ke_dinas",
        title: "Diteruskan ke Dinas",
        description: "Diteruskan ke Tim Drainase & Pengendalian Banjir DSDABMBK Tangsel untuk pengerukan.",
        timestamp: "17 Nov 2026, 07:45 WIB",
        actor: "Dedi Kurniawan (Satgas SDA)"
      }
    ]
  },
  {
    id: "CPT-2026-005",
    title: "Tutup Saluran Trotoar Bolong Rawan Terperosok di Jl. Juanda",
    description: "Grating besi tutup drainase trotoar pejalan kaki hilang dicuri/rusak di depan halte kampus UIN Syarif Hidayatullah. Pejalan kaki dan mahasiswa bisa terperosok ke dalam lubang 1.5 meter.",
    category: "fasilitas_rusak",
    status: "diterima",
    urgency: "tinggi",
    kelurahan: "Cipayung",
    locationName: "Trotoar pejalan kaki Jl. Ir. H. Juanda seberang Kampus UIN Ciputat",
    coordinates: { lat: -6.3087, lng: 106.7533 },
    reporterName: "Ananda Putri (Mahasiswi)",
    isAnonymous: false,
    photoUrl: "/assets/images/pothole.jpg",
    photos: [
      {
        id: "ph-005-1",
        url: "/assets/images/pothole.jpg",
        caption: "Lubang tutup saluran trotoar di depan halte seberang UIN.",
        uploadedAt: "17 Nov 2026, 09:20 WIB"
      }
    ],
    createdAt: "17 Nov 2026, 09:20 WIB",
    createdAtIso: "2026-11-17T09:20:00+07:00",
    updatedAt: "17 Nov 2026, 09:20 WIB",
    assignedDepartment: "Seksi Pemeliharaan Sarana Prasarana Umum",
    adminNotes: "Baru diterima. Menunggu petugas menetapkan jadwal survei dan estimasi penyelesaian.",
    upvotes: 19,
    timeline: [
      {
        id: "t40",
        status: "diterima",
        title: "Laporan Diterima",
        description: "Keluhan fasilitas trotoar rusak tercatat dengan baik di sistem CiGap.",
        timestamp: "17 Nov 2026, 09:20 WIB",
        actor: "Portal LaporWarga CIGAP"
      }
    ]
  },
  {
    id: "CPT-2026-006",
    title: "Pelayanan Antrean e-KTP Kelurahan Sawah Terlalu Lambat & Server Sering Down",
    description: "Warga lansia sudah mengantre sejak pukul 07.30 pagi namun sistem jaringan offline selama lebih dari 3 jam tanpa kejelasan dari petugas loket.",
    category: "pelayanan_publik",
    status: "menunggu_tindak_lanjut",
    urgency: "sedang",
    kelurahan: "Sawah",
    locationName: "Kantor Kelurahan Sawah, Jl. Cendrawasih",
    coordinates: { lat: -6.3021, lng: 106.7329 },
    reporterName: "Drs. Supardi",
    isAnonymous: false,
    photoUrl: "",
    photos: [],
    createdAt: "14 Nov 2026, 11:00 WIB",
    createdAtIso: "2026-11-14T11:00:00+07:00",
    updatedAt: "16 Nov 2026, 16:30 WIB",
    estimatedCompletion: "22 November 2026",
    estimatedCompletionDate: "2026-11-22",
    estimatedUpdatedAt: "16 Nov 2026, 16:30 WIB",
    isDelayed: true,
    delayReason: "Menunggu penggantian perangkat router fiber optic dari penyedia jaringan pusat Disdukcapil.",
    assignedDepartment: "Dinas Kependudukan dan Pencatatan Sipil (Disdukcapil) Kota Tangsel",
    officerName: "Rina Marlina (Tim IT Disdukcapil)",
    adminNotes: "Loket darurat sudah beroperasi sementara, namun penggantian modul jaringan permanen menunggu pengiriman perangkat dari pusat.",
    upvotes: 64,
    timeline: [
      {
        id: "t50",
        status: "diterima",
        title: "Laporan Diterima",
        description: "Keluhan layanan loket kelurahan masuk ke sistem CiGap.",
        timestamp: "14 Nov 2026, 11:00 WIB",
        actor: "Sistem CIGAP"
      },
      {
        id: "t51",
        status: "diverifikasi",
        title: "Sedang Diverifikasi",
        description: "Tim supervisi memverifikasi gangguan konektivitas SIAK di Kelurahan Sawah.",
        timestamp: "14 Nov 2026, 12:30 WIB",
        actor: "Tim IT & Pelayanan Publik Tangsel"
      },
      {
        id: "t52",
        status: "dalam_peninjauan",
        title: "Dalam Peninjauan",
        description: "Audit perangkat jaringan menemukan kerusakan pada switch utama loket.",
        timestamp: "15 Nov 2026, 10:15 WIB",
        actor: "Rina Marlina (IT Disdukcapil)"
      },
      {
        id: "t53",
        status: "menunggu_tindak_lanjut",
        title: "Menunggu Tindak Lanjut",
        description: "Penanganan membutuhkan waktu tambahan menunggu kedatangan modul router fiber optic cadangan.",
        timestamp: "16 Nov 2026, 16:30 WIB",
        actor: "Disdukcapil Tangsel"
      }
    ]
  },
  {
    id: "CPT-2026-007",
    title: "Jalanan hancur parah coba benerin segera wkwk",
    description: "asdfghjkl tolong benerin cepet jangan lelet woy jalanannya ancur parah test testing asdf",
    category: "jalan_rusak",
    status: "ditolak",
    urgency: "tinggi",
    kelurahan: "Ciputat",
    locationName: "Lokasi Acak (Titik Koordinat Terdeteksi di Luar Ciputat)",
    coordinates: { lat: -6.326, lng: 106.716 },
    reporterName: "User_Troll_99",
    isAnonymous: true,
    photoUrl: "",
    photos: [],
    createdAt: "17 Nov 2026, 08:00 WIB",
    createdAtIso: "2026-11-17T08:00:00+07:00",
    updatedAt: "17 Nov 2026, 08:02 WIB",
    estimatedCompletion: "Tidak Diproses (Ditolak)",
    rejectionReason: 'Laporan terindikasi tidak valid/spam: deskripsi berisi kata acak ("asdfghjkl", "test testing") dan tidak melampirkan bukti lokasi yang sesuai.',
    assignedDepartment: "Tim Verifikasi Anti-Fraud Posko CIGAP",
    adminNotes: "DITOLAK OLEH SISTEM & PETUGAS: Deskripsi teridentifikasi spam (gibberish) dan tidak memenuhi kelengkapan informasi lapangan.",
    upvotes: 0,
    verification: {
      trustScore: 28,
      isSuspectedFake: true,
      verdict: "terindikasi_palsu",
      reasons: [
        'Terdeteksi pola kata acak/spam ("asdfghjkl", "test testing") pada deskripsi laporan.',
        "Format judul tidak memenuhi standar deskripsi fasilitas publik."
      ],
      checks: {
        gpsRadiusValid: false,
        photoAuthenticity: false,
        antiSpamScore: 15,
        contactVerified: false,
        duplicateClusterRisk: "rendah"
      },
      rejectionReason: "Laporan Palsu: Teks spam & tidak ada bukti valid.",
      fraudAction: "ditolak_hoaks",
      reviewedByAdmin: true
    },
    timeline: [
      {
        id: "t70",
        status: "diterima",
        title: "Laporan Diterima",
        description: "Laporan masuk ke gerbang validasi awal CiGap.",
        timestamp: "17 Nov 2026, 08:00 WIB",
        actor: "Gerbang API CIGAP"
      },
      {
        id: "t71",
        status: "ditolak",
        title: "Ditolak",
        description: "Laporan ditolak karena terindikasi spam (Trust Score 28%) dan tidak memuat keterangan lokasi atau bukti yang valid.",
        timestamp: "17 Nov 2026, 08:02 WIB",
        actor: "Sistem Deteksi Anti-Hoaks CIGAP"
      }
    ]
  }
];
var INITIAL_NOTIFICATIONS = [
  {
    id: "notif-001",
    reportId: "CPT-2026-001",
    reportTitle: "Lubang Aspal Menganga Dekat Pasar Ciputat",
    status: "tindak_lanjut",
    title: "Petugas di Lokasi Penanganan",
    message: "Petugas sedang melakukan penanganan di lokasi.",
    timestamp: "17 Nov 2026, 09:00 WIB",
    createdAtIso: "2026-11-17T09:00:00+07:00",
    isRead: false,
    type: "status_update"
  },
  {
    id: "notif-002",
    reportId: "CPT-2026-004",
    reportTitle: "Saluran Drainase Tersumbat Sampah & Sedimen Lumpur di Serua Indah",
    status: "diteruskan_ke_dinas",
    title: "Diteruskan ke Dinas Teknis",
    message: "Laporan telah diteruskan kepada Tim Drainase & Pengendalian Banjir (DSDABMBK Tangsel).",
    timestamp: "17 Nov 2026, 07:45 WIB",
    createdAtIso: "2026-11-17T07:45:00+07:00",
    isRead: false,
    type: "status_update"
  },
  {
    id: "notif-003",
    reportId: "CPT-2026-006",
    reportTitle: "Pelayanan Antrean e-KTP Kelurahan Sawah Terlalu Lambat & Server Sering Down",
    status: "menunggu_tindak_lanjut",
    title: "Pembaruan Estimasi Penanganan",
    message: "Penanganan membutuhkan waktu tambahan. Estimasi penyelesaian telah diperbarui.",
    timestamp: "16 Nov 2026, 16:30 WIB",
    createdAtIso: "2026-11-16T16:30:00+07:00",
    isRead: false,
    type: "delay"
  },
  {
    id: "notif-004",
    reportId: "CPT-2026-005",
    reportTitle: "Tutup Saluran Trotoar Bolong Rawan Terperosok di Jl. Juanda",
    status: "diterima",
    title: "Pengaduan Diterima",
    message: "Pengaduan Anda berhasil diterima oleh sistem CiGap.",
    timestamp: "17 Nov 2026, 09:20 WIB",
    createdAtIso: "2026-11-17T09:20:00+07:00",
    isRead: true,
    type: "created"
  },
  {
    id: "notif-005",
    reportId: "CPT-2026-002",
    reportTitle: "Lampu PJU Mati Total Sepanjang Jalur Situ Gintung",
    status: "selesai",
    title: "Penanganan Selesai",
    message: "Penanganan laporan telah selesai. Silakan periksa hasil tindak lanjut.",
    timestamp: "12 Nov 2026, 18:00 WIB",
    createdAtIso: "2026-11-12T18:00:00+07:00",
    isRead: true,
    type: "resolved"
  }
];
var CATEGORY_LABELS = {
  infrastruktur_fasilitas: {
    label: "Infrastruktur & Fasilitas",
    icon: "Building2",
    desc: "Jalan rusak/berlubang, lampu jalan, fasilitas umum, drainase, rambu/marka",
    color: "bg-amber-500/10 text-amber-600 border-amber-500/20 dark:text-amber-400"
  },
  lingkungan: {
    label: "Lingkungan",
    icon: "Trash2",
    desc: "Sampah menumpuk, pembuangan sampah sembarangan, drainase, banjir, pohon tumbang",
    color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20 dark:text-emerald-400"
  },
  pelayanan_publik: {
    label: "Pelayanan Publik",
    icon: "Users",
    desc: "Administrasi kependudukan, kesehatan, pendidikan, perizinan, prosedur pelayanan",
    color: "bg-blue-500/10 text-blue-600 border-blue-500/20 dark:text-blue-400"
  },
  ketertiban_keamanan: {
    label: "Ketertiban & Keamanan",
    icon: "ShieldAlert",
    desc: "Parkir sembarangan, ketertiban umum, keributan, keamanan, bangunan mengganggu",
    color: "bg-rose-500/10 text-rose-600 border-rose-500/20 dark:text-rose-400"
  },
  jalan_rusak: {
    label: "Infrastruktur & Fasilitas",
    icon: "Hammer",
    desc: "Jalan Rusak",
    color: "bg-amber-500/10 text-amber-600 border-amber-500/20 dark:text-amber-400"
  },
  lampu_mati: {
    label: "Infrastruktur & Fasilitas",
    icon: "Lightbulb",
    desc: "Lampu Jalan",
    color: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20 dark:text-yellow-400"
  },
  sampah_menumpuk: {
    label: "Lingkungan",
    icon: "Trash2",
    desc: "Sampah Menumpuk",
    color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20 dark:text-emerald-400"
  },
  drainase_tersumbat: {
    label: "Lingkungan",
    icon: "Waves",
    desc: "Drainase Tersumbat / Banjir",
    color: "bg-blue-500/10 text-blue-600 border-blue-500/20 dark:text-blue-400"
  },
  fasilitas_rusak: {
    label: "Infrastruktur & Fasilitas",
    icon: "Building2",
    desc: "Fasilitas Umum Rusak",
    color: "bg-purple-500/10 text-purple-600 border-purple-500/20 dark:text-purple-400"
  }
};
var STATUS_LABELS = {
  diterima: {
    label: "Laporan Diterima",
    shortLabel: "Diterima",
    badgeClass: "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
    markerGroup: "blue",
    stepIndex: 1,
    description: "Pengaduan berhasil dikirim dan tercatat di sistem CiGap.",
    defaultNotifMessage: "Pengaduan Anda berhasil diterima oleh sistem CiGap."
  },
  diverifikasi: {
    label: "Sedang Diverifikasi",
    shortLabel: "Verifikasi",
    badgeClass: "bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800",
    markerGroup: "purple",
    stepIndex: 2,
    description: "Petugas sedang memeriksa kelengkapan dan kebenaran laporan.",
    defaultNotifMessage: "Laporan Anda sedang dalam proses verifikasi oleh petugas."
  },
  dalam_peninjauan: {
    label: "Dalam Peninjauan",
    shortLabel: "Peninjauan",
    badgeClass: "bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800",
    markerGroup: "purple",
    stepIndex: 3,
    description: "Laporan sedang ditinjau oleh petugas atau dinas terkait.",
    defaultNotifMessage: "Laporan Anda sedang ditinjau oleh Dinas terkait."
  },
  diteruskan_ke_dinas: {
    label: "Diteruskan ke Dinas",
    shortLabel: "Ke Dinas",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    markerGroup: "orange",
    stepIndex: 4,
    description: "Pengaduan telah diteruskan kepada instansi yang berwenang.",
    defaultNotifMessage: "Laporan telah diteruskan kepada dinas teknis terkait."
  },
  tindak_lanjut: {
    label: "Dalam Penanganan",
    shortLabel: "Penanganan",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    markerGroup: "orange",
    stepIndex: 5,
    description: "Petugas sedang melakukan tindakan atau perbaikan di lapangan.",
    defaultNotifMessage: "Petugas sedang melakukan penanganan di lokasi."
  },
  menunggu_tindak_lanjut: {
    label: "Menunggu Tindak Lanjut",
    shortLabel: "Tindak Lanjut",
    badgeClass: "bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800",
    markerGroup: "orange",
    stepIndex: 6,
    description: "Pengaduan membutuhkan koordinasi, material, atau proses lanjutan.",
    defaultNotifMessage: "Pengaduan membutuhkan koordinasi atau material lanjutan dari dinas."
  },
  selesai: {
    label: "Selesai",
    shortLabel: "Selesai",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
    markerGroup: "green",
    stepIndex: 7,
    description: "Permasalahan telah ditangani dan bukti penyelesaian telah dilampirkan.",
    defaultNotifMessage: "Penanganan laporan telah selesai. Silakan periksa hasil tindak lanjut."
  },
  ditolak: {
    label: "Ditolak",
    shortLabel: "Ditolak",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
    markerGroup: "red",
    stepIndex: 0,
    description: "Laporan tidak dapat diproses karena alasan yang ditetapkan petugas.",
    defaultNotifMessage: "Laporan Anda tidak dapat diproses lebih lanjut. Silakan periksa alasan penolakan."
  }
};

// src/data/ciputatBoundariesData.ts
var CIPUTAT_ADMINISTRATIVE_GEOJSON = { "type": "FeatureCollection", "metadata": { "name": "Batas Administratif Kecamatan Ciputat dan 7 Kelurahan, Kota Tangerang Selatan", "primaryPortalChecked": "https://peta.tangerangselatankota.go.id/ (getLayer/11 batas_kecamatan_02112733.kmz & getLayer/25 batas_kelurahan_02112754.kmz \u2014 HTTP 404 pada storage portal saat pengambilan)", "source": "OpenStreetMap Administrative Boundaries (Nominatim Lookup API polygon_geojson=1)", "attribution": "\xA9 OpenStreetMap contributors (ODbL)", "crs": "EPSG:4326 (WGS84, [longitude, latitude])", "retrievedAt": "2026-12-08", "districtRelationId": 10989408, "kelurahanCount": 7 }, "features": [{ "type": "Feature", "properties": { "level": "kecamatan", "name": "Kecamatan Ciputat", "officialName": "Ciputat", "osmType": "relation", "osmId": 10989408, "wikidata": "Q3058349", "wikipedia": "id:Ciputat, Tangerang Selatan", "adminLevel": 6 }, "bbox": [106.6904546, -6.3420544, 106.7590811, -6.2798677], "geometry": { "type": "Polygon", "coordinates": [[[106.6904546, -6.2902675], [106.6904619, -6.2903048], [106.6904621, -6.2903622], [106.6904766, -6.2904238], [106.6905069, -6.2904668], [106.6905328, -6.2905055], [106.6905818, -6.2905642], [106.6906186, -6.2905824], [106.6906688, -6.2906075], [106.6907384, -6.2906426], [106.6908059, -6.2906682], [106.6908663, -6.290691], [106.6909309, -6.290708], [106.6910227, -6.2907164], [106.6911247, -6.2907505], [106.6911894, -6.2907726], [106.6911994, -6.2907761], [106.6912354, -6.2908133], [106.6912571, -6.2908649], [106.6912788, -6.2909308], [106.6913178, -6.2910068], [106.6913537, -6.2910375], [106.691358, -6.2910411], [106.6914457, -6.2910767], [106.6915388, -6.2910348], [106.691609, -6.291013], [106.6916921, -6.2909683], [106.691814, -6.2909621], [106.6918857, -6.2909562], [106.6919287, -6.2909531], [106.6920703, -6.2909867], [106.6920851, -6.2909896], [106.692145, -6.2910014], [106.6921989, -6.2910251], [106.6922409, -6.2910609], [106.6922422, -6.2910794], [106.692244, -6.2911057], [106.6922442, -6.2911715], [106.6922264, -6.2912278], [106.6922205, -6.2912464], [106.6922297, -6.2913151], [106.6922329, -6.2913689], [106.6922811, -6.2914764], [106.6923441, -6.291563], [106.6923832, -6.2916436], [106.6924043, -6.2917063], [106.6923837, -6.2917961], [106.6923182, -6.2918621], [106.6922286, -6.2919043], [106.6921971, -6.2919193], [106.692197, -6.2919193], [106.6921212, -6.2919555], [106.6920765, -6.2919975], [106.6920677, -6.2920573], [106.6920709, -6.2921231], [106.692125, -6.2922126], [106.6921907, -6.2923062], [106.6921941, -6.2923111], [106.6922841, -6.2924215], [106.6923442, -6.292505], [106.6924192, -6.2926034], [106.6925241, -6.2927018], [106.6926022, -6.2928212], [106.6926112, -6.2929129], [106.6926155, -6.2929566], [106.69263, -6.2931052], [106.6926244, -6.293308], [106.692622, -6.2933923], [106.6926286, -6.2935837], [106.6926379, -6.2936883], [106.6925814, -6.2937782], [106.69248, -6.2938443], [106.6923517, -6.2939016], [106.6922083, -6.2939319], [106.6920918, -6.2939562], [106.692063, -6.293961], [106.6919813, -6.2939745], [106.6918677, -6.2939839], [106.6917751, -6.2939932], [106.6916468, -6.2940444], [106.6915544, -6.2941165], [106.6915546, -6.2941853], [106.6915917, -6.2942638], [106.6916141, -6.2942856], [106.6917225, -6.2943623], [106.6917677, -6.2943942], [106.6918149, -6.2944151], [106.6918708, -6.294428], [106.6919011, -6.2944332], [106.6919828, -6.2944471], [106.6920993, -6.2944257], [106.6922367, -6.2944074], [106.6923652, -6.294386], [106.6925236, -6.2943915], [106.6926611, -6.2944], [106.6928106, -6.2944115], [106.6928914, -6.2944351], [106.6929429, -6.2944633], [106.6929513, -6.2944678], [106.6930143, -6.2945573], [106.6930715, -6.2946887], [106.693063, -6.2948323], [106.6930622, -6.2948351], [106.6930364, -6.2949161], [106.6930367, -6.2950059], [106.6930575, -6.2951226], [106.6930597, -6.2951276], [106.6930811, -6.2951552], [106.693118, -6.295203], [106.6931776, -6.2952791], [106.6933071, -6.2954446], [106.6934003, -6.2956267], [106.6934864, -6.2956862], [106.6935771, -6.2957488], [106.6936005, -6.29577], [106.693603, -6.2957721], [106.693643, -6.2958084], [106.6936941, -6.2958859], [106.6937093, -6.2959726], [106.6937125, -6.2960354], [106.6936618, -6.2960804], [106.6936173, -6.2961554], [106.6935668, -6.2962572], [106.693573, -6.2963319], [106.6935672, -6.2963858], [106.6936332, -6.2964573], [106.693717, -6.2965019], [106.6937431, -6.2965144], [106.6937978, -6.2965405], [106.6938994, -6.2965312], [106.6939798, -6.2964173], [106.6940394, -6.2963693], [106.694108, -6.2963332], [106.6942156, -6.2963358], [106.6942905, -6.2963834], [106.6943985, -6.2965027], [106.6944669, -6.2965537], [106.6944704, -6.2965563], [106.6944895, -6.2965708], [106.6945453, -6.2966129], [106.6946441, -6.2966813], [106.6946647, -6.2967018], [106.6947011, -6.296738], [106.6946895, -6.2968109], [106.6946835, -6.2968487], [106.6946121, -6.2969386], [106.6945436, -6.2970196], [106.6944929, -6.2970646], [106.6944963, -6.2971842], [106.6945115, -6.2972649], [106.6944947, -6.297348], [106.6944909, -6.2973667], [106.6944434, -6.2974476], [106.6944047, -6.2975045], [106.6943541, -6.2975615], [106.6943185, -6.2976633], [106.6943026, -6.2977819], [106.6942689, -6.2980313], [106.6942993, -6.2981807], [106.694617, -6.2984519], [106.6946422, -6.2984704], [106.6946979, -6.2985114], [106.6948564, -6.2985318], [106.6950146, -6.2984954], [106.6950957, -6.2984869], [106.695161, -6.29848], [106.6952865, -6.2984646], [106.6954002, -6.2984792], [106.6954523, -6.2985279], [106.6954991, -6.2985716], [106.6955084, -6.2985972], [106.6955262, -6.2986463], [106.6955265, -6.298733], [106.6954969, -6.2988049], [106.6954791, -6.2988348], [106.6954523, -6.2988798], [106.6952971, -6.298967], [106.695124, -6.2990423], [106.6949839, -6.2991505], [106.6949339, -6.2992176], [106.6949207, -6.2992947], [106.6949079, -6.2993695], [106.694913, -6.2994604], [106.6948799, -6.2995801], [106.6948519, -6.2998051], [106.6948454, -6.299821], [106.694776, -6.2999919], [106.6947467, -6.3000456], [106.6947237, -6.3000878], [106.6946693, -6.3001622], [106.6946372, -6.3001861], [106.6945902, -6.3002031], [106.694554, -6.3002314], [106.6945472, -6.3002367], [106.6944469, -6.3002514], [106.6943752, -6.3002564], [106.6943082, -6.3002566], [106.6942508, -6.3002616], [106.6941744, -6.3002858], [106.6941171, -6.3003099], [106.694055, -6.3003388], [106.6939452, -6.3003822], [106.6938544, -6.3004064], [106.6937812, -6.3004414], [106.6937637, -6.3004498], [106.6936921, -6.3005027], [106.6936397, -6.3005746], [106.6936208, -6.3006464], [106.6936689, -6.3007133], [106.6937264, -6.3007418], [106.693851, -6.3008419], [106.693923, -6.3009278], [106.6940405, -6.3011119], [106.6941871, -6.3012618], [106.6942448, -6.301343], [106.6943454, -6.3013953], [106.6944984, -6.3013948], [106.6946275, -6.3013848], [106.6947134, -6.3013367], [106.6947801, -6.3012504], [106.6948562, -6.3011305], [106.6949895, -6.3009482], [106.6952632, -6.3005382], [106.6953169, -6.3005201], [106.695385, -6.3005163], [106.6954819, -6.3005196], [106.6955696, -6.3006199], [106.6956354, -6.3006257], [106.6956833, -6.3006494], [106.6957491, -6.3006701], [106.6958149, -6.3006789], [106.6959044, -6.3006338], [106.6959852, -6.3006664], [106.6960781, -6.3007468], [106.6961892, -6.3009109], [106.6963152, -6.3010332], [106.696411, -6.3011016], [106.6964619, -6.3011194], [106.6965396, -6.3011132], [106.6967815, -6.3010526], [106.6968713, -6.3011001], [106.6969432, -6.3011507], [106.6969912, -6.3012104], [106.6970184, -6.301306], [106.6970993, -6.3013596], [106.697324, -6.3015293], [106.6974376, -6.3015469], [106.6975304, -6.3015765], [106.6977342, -6.3017373], [106.6977703, -6.301809], [106.6977616, -6.3019137], [106.697744, -6.3020004], [106.6977114, -6.3020813], [106.69764, -6.3022041], [106.697548, -6.3023869], [106.6975302, -6.3024407], [106.6975035, -6.3024947], [106.6974025, -6.3026774], [106.6973249, -6.3027315], [106.6972533, -6.3027676], [106.6971907, -6.3028097], [106.6971581, -6.3029025], [106.6971942, -6.3029771], [106.697296, -6.3030366], [106.6973858, -6.3030722], [106.6975628, -6.303275], [106.6977217, -6.303418], [106.6978236, -6.3035014], [106.6979523, -6.3035758], [106.6980152, -6.3036174], [106.698096, -6.3036262], [106.6982204, -6.303593], [106.6983349, -6.3035745], [106.6984527, -6.3035356], [106.6985245, -6.3035394], [106.698559, -6.3035499], [106.6985972, -6.3035947], [106.6985973, -6.3036113], [106.6986469, -6.303614], [106.6986971, -6.3037319], [106.6986883, -6.3037977], [106.6986496, -6.3038427], [106.6986319, -6.3039115], [106.6986809, -6.3042852], [106.6987053, -6.3044316], [106.6987821, -6.3045514], [106.6989543, -6.304697], [106.6989844, -6.3047716], [106.6989996, -6.3048493], [106.6989879, -6.3049301], [106.6989434, -6.305017], [106.6988839, -6.3051069], [106.6987616, -6.305191], [106.6986542, -6.3052392], [106.6985676, -6.3052874], [106.6985291, -6.3053682], [106.6985204, -6.305458], [106.6985178, -6.3055746], [106.6986437, -6.3057088], [106.6987279, -6.305867], [106.6989082, -6.3061595], [106.6989414, -6.3062372], [106.6990014, -6.3063267], [106.6990496, -6.3064222], [106.6990498, -6.306494], [106.6990232, -6.3065898], [106.6990116, -6.3066885], [106.698979, -6.3067933], [106.6989614, -6.306889], [106.6989407, -6.3069669], [106.698947, -6.3070536], [106.698995, -6.3071132], [106.6990728, -6.3071369], [106.6992402, -6.3071393], [106.699306, -6.3071451], [106.6993778, -6.3071837], [106.6994526, -6.3071955], [106.6995422, -6.3071712], [106.6997036, -6.3071707], [106.6998113, -6.3071973], [106.6999427, -6.3071849], [106.7000383, -6.3071696], [106.7001906, -6.3071183], [106.7002561, -6.3070553], [106.7003487, -6.3070131], [106.7004174, -6.3070248], [106.7004743, -6.3070546], [106.7005163, -6.3071053], [106.7005255, -6.3071591], [106.7005107, -6.3072159], [106.700478, -6.3072609], [106.7004154, -6.3073179], [106.7003349, -6.307369], [106.7001679, -6.3074892], [106.7000665, -6.3075493], [106.699989, -6.3076154], [106.6999473, -6.3076753], [106.6999415, -6.3077411], [106.6999447, -6.3078039], [106.6999988, -6.3078845], [106.700068, -6.3079379], [106.7002097, -6.3079968], [106.700359, -6.3080384], [106.7004988, -6.3080667], [106.7006328, -6.3080988], [106.7007399, -6.3080927], [106.7008545, -6.3080578], [106.7009633, -6.3079733], [106.7011024, -6.307857], [106.7011634, -6.3077975], [106.7012319, -6.3076977], [106.701291, -6.3076287], [106.7013616, -6.3075653], [106.7014456, -6.3075324], [106.7015222, -6.3075341], [106.7015794, -6.3075482], [106.7017073, -6.307633], [106.7018979, -6.307797], [106.7020043, -6.3078541], [106.7021072, -6.307892], [106.7022077, -6.3079132], [106.7022507, -6.3079059], [106.7023604, -6.3078099], [106.7024487, -6.3077545], [106.7024892, -6.3076946], [106.7025344, -6.307637], [106.7026107, -6.3075602], [106.7026942, -6.3075217], [106.7027659, -6.3074951], [106.7028519, -6.3074901], [106.7029309, -6.3075137], [106.7030338, -6.3075301], [106.7031966, -6.3075918], [106.7032468, -6.3075964], [106.7034454, -6.3076364], [106.7035365, -6.3077055], [106.7035917, -6.3077795], [106.7036254, -6.3078488], [106.7036138, -6.3079373], [106.7035518, -6.3079902], [106.7034065, -6.3081581], [106.7033851, -6.3081965], [106.7033757, -6.3082515], [106.7033735, -6.3083209], [106.7033501, -6.3084789], [106.703336, -6.3085459], [106.7033171, -6.3086249], [106.7032723, -6.3086861], [106.7032964, -6.308782], [106.7033853, -6.3089786], [106.7034428, -6.3090004], [106.7034921, -6.3090124], [106.7035126, -6.3090083], [106.703533, -6.3090299], [106.7038423, -6.3088467], [106.7039232, -6.3088324], [106.7040565, -6.3088253], [106.7041564, -6.3088562], [106.7042659, -6.3089585], [106.7043325, -6.3090703], [106.7043991, -6.3091608], [106.7044895, -6.3093226], [106.7045324, -6.3096176], [106.7045728, -6.3097651], [106.7046299, -6.3098175], [106.7048512, -6.3099793], [106.7049297, -6.3099864], [106.7050225, -6.309965], [106.7051034, -6.3099103], [106.7052129, -6.3098794], [106.7053522, -6.3098593], [106.7054818, -6.309996], [106.7055698, -6.3101102], [106.7055936, -6.3101839], [106.7055746, -6.3103386], [106.7054056, -6.3107003], [106.7053176, -6.3107407], [106.7051843, -6.3107598], [106.7047417, -6.3107621], [106.7046513, -6.3108073], [106.7046751, -6.3114427], [106.7046731, -6.3115975], [106.7050117, -6.3115983], [106.7051192, -6.311565], [106.70517, -6.3115529], [106.7052627, -6.3115705], [106.7053495, -6.3116091], [106.7054633, -6.3116775], [106.7055682, -6.3117789], [106.7056582, -6.3118832], [106.7057781, -6.3119905], [106.7058712, -6.3121248], [106.7058746, -6.3122474], [106.7058599, -6.3123162], [106.7058453, -6.3124209], [106.7058098, -6.3125377], [106.7057772, -6.3126155], [106.7055776, -6.3128106], [106.7054821, -6.3128677], [106.7054076, -6.3129367], [106.705375, -6.3130176], [106.7053218, -6.3132002], [106.7053372, -6.3133407], [106.7054036, -6.3135229], [106.7054576, -6.3136095], [106.7054939, -6.3137379], [106.7055362, -6.3138664], [106.7055665, -6.3139859], [106.7055965, -6.3140337], [106.7056087, -6.3140874], [106.7055819, -6.3141324], [106.7055521, -6.3141714], [106.7055642, -6.3142072], [106.7056002, -6.314246], [106.705508, -6.3143988], [106.7054724, -6.3144707], [106.7055145, -6.3145363], [106.7054879, -6.3146351], [106.705497, -6.314671], [106.7055215, -6.3148533], [106.705519, -6.3150058], [106.7054668, -6.3154845], [106.705465, -6.3156299], [106.7054633, -6.3157642], [106.7054581, -6.3161888], [106.7054573, -6.3162531], [106.7054847, -6.3163876], [106.7056345, -6.3165127], [106.706018, -6.3167985], [106.7060128, -6.3168357], [106.7059197, -6.3168982], [106.7058386, -6.3169368], [106.7057717, -6.3169645], [106.7057065, -6.3169877], [106.7056459, -6.3169867], [106.7056295, -6.3169709], [106.7055923, -6.3169292], [106.7055455, -6.3168779], [106.7055263, -6.3168564], [106.7054879, -6.3168386], [106.7054604, -6.3168351], [106.7054222, -6.3168496], [106.7053781, -6.3168797], [106.7053424, -6.3169216], [106.7053279, -6.3170486], [106.7053552, -6.3171771], [106.7054124, -6.3173026], [106.7055115, -6.3174398], [106.7057666, -6.317744], [106.7058418, -6.3179142], [106.7058784, -6.3181264], [106.7058796, -6.3181682], [106.7058596, -6.3182883], [106.705814, -6.3184671], [106.7057289, -6.3185754], [106.7057218, -6.3185845], [106.7057173, -6.3185853], [106.7056648, -6.3186206], [106.7055722, -6.3186478], [106.7054472, -6.3186919], [106.7054435, -6.3186968], [106.7054346, -6.3187051], [106.7053814, -6.318774], [106.705328, -6.3189088], [106.7052691, -6.3191631], [106.7052193, -6.3193318], [106.7052011, -6.3193936], [106.7051131, -6.3195571], [106.705106, -6.3195704], [106.7049752, -6.3197832], [106.7048649, -6.3198702], [106.7047277, -6.3199724], [106.7045096, -6.3199761], [106.7043538, -6.3198899], [106.704276, -6.3198542], [106.7042252, -6.3198454], [106.7041743, -6.3198366], [106.7040906, -6.319813], [106.7040068, -6.3197893], [106.7039021, -6.3197687], [106.7038184, -6.31976], [106.7037407, -6.3197752], [106.7037259, -6.3197854], [106.7037031, -6.319801], [106.7036662, -6.3198263], [106.7036276, -6.3199251], [106.7036399, -6.3200268], [106.7036731, -6.3201194], [106.7038788, -6.3204796], [106.7038884, -6.3204878], [106.7038865, -6.3204932], [106.7039407, -6.320588], [106.7039366, -6.3205933], [106.7037131, -6.3208868], [106.7036073, -6.3210257], [106.7035957, -6.3211215], [106.7035572, -6.3212322], [106.7034918, -6.3213401], [106.7034235, -6.3214659], [106.7033521, -6.3215679], [106.7032658, -6.3216818], [106.7032122, -6.3217717], [106.7031139, -6.3218587], [106.7029975, -6.3219189], [106.7029807, -6.3219335], [106.7029605, -6.321951], [106.7028902, -6.322012], [106.7027499, -6.3220588], [106.7026842, -6.3220829], [106.7026516, -6.3221488], [106.7025862, -6.3222567], [106.7025507, -6.3223675], [106.7025123, -6.3225261], [106.7024589, -6.3226369], [106.7024113, -6.3227238], [106.7023608, -6.3227987], [106.7023292, -6.322821], [106.7023011, -6.3228408], [106.7022444, -6.3228559], [106.7021786, -6.3228472], [106.7020682, -6.3229044], [106.7020439, -6.3229548], [106.7020372, -6.3229687], [106.7020224, -6.3229993], [106.7020148, -6.3230152], [106.7020001, -6.32309], [106.7020164, -6.3231306], [106.7020302, -6.3231647], [106.7020273, -6.3232118], [106.7020245, -6.3232574], [106.702004, -6.3233681], [106.7019774, -6.3234729], [106.7018791, -6.3235689], [106.7018731, -6.3235783], [106.7018374, -6.3236348], [106.7017928, -6.3236798], [106.7017929, -6.3237277], [106.7017931, -6.3237736], [106.7017931, -6.3237784], [106.7017931, -6.3237825], [106.7017931, -6.3237964], [106.7017815, -6.3238832], [106.7017838, -6.3238898], [106.7018003, -6.3239374], [106.7018116, -6.3239698], [106.7018485, -6.3239918], [106.7018865, -6.3240144], [106.7019733, -6.32405], [106.7020929, -6.3240497], [106.7022244, -6.3240462], [106.702332, -6.3240429], [106.7024575, -6.3240395], [106.7025232, -6.3240333], [106.702607, -6.3240599], [106.7026818, -6.3240806], [106.7027864, -6.3240803], [106.7029178, -6.3240499], [106.7029506, -6.32404], [106.7030022, -6.3240243], [106.7030373, -6.3240137], [106.703073, -6.3239777], [106.7031656, -6.3239714], [106.7032135, -6.3239832], [106.7032644, -6.3240189], [106.7033512, -6.3240425], [106.703459, -6.324099], [106.7035428, -6.3241526], [106.7036059, -6.3242271], [106.7036749, -6.3243226], [106.7036969, -6.3243662], [106.7037096, -6.3243915], [106.7037321, -6.324436], [106.7038253, -6.3246002], [106.7038461, -6.3246456], [106.7038703, -6.3246985], [106.7038704, -6.3246988], [106.7038939, -6.3247937], [106.7038053, -6.3253223], [106.7037839, -6.3255569], [106.7038114, -6.3260037], [106.7040122, -6.325659], [106.7040461, -6.3255797], [106.7041427, -6.3254138], [106.7048235, -6.3248498], [106.70492, -6.3247338], [106.705016, -6.3245781], [106.7053804, -6.3235555], [106.7054357, -6.3234446], [106.7055032, -6.3233515], [106.7056004, -6.3232747], [106.7058035, -6.3232604], [106.7059248, -6.3230522], [106.7062845, -6.3229248], [106.7064895, -6.3230953], [106.7065868, -6.3231766], [106.7066741, -6.3232441], [106.7069042, -6.3231057], [106.7069639, -6.3230909], [106.7070249, -6.3230829], [106.7070864, -6.3230816], [106.7071477, -6.3230871], [106.707208, -6.3230993], [106.7072666, -6.3231181], [106.7073228, -6.3231432], [106.7078494, -6.3233209], [106.7079361, -6.3233445], [106.7080239, -6.3233632], [106.7081126, -6.3233769], [106.7087379, -6.323428], [106.7088832, -6.3234398], [106.7091582, -6.3234455], [106.7091923, -6.3235541], [106.7094101, -6.3235621], [106.709435, -6.3233868], [106.7095957, -6.3234012], [106.7096918, -6.3233591], [106.7098108, -6.3232084], [106.7100324, -6.3233364], [106.710113, -6.3233192], [106.7108233, -6.3232571], [106.7112207, -6.3232474], [106.7112448, -6.3233284], [106.711252, -6.3233728], [106.7112788, -6.3234668], [106.7112764, -6.3235228], [106.711268, -6.3235815], [106.711278, -6.3236173], [106.711318, -6.3236488], [106.7114138, -6.3237189], [106.7114295, -6.3237546], [106.7114311, -6.3238062], [106.7114177, -6.3239957], [106.711413, -6.3240145], [106.7114005, -6.3242262], [106.7113045, -6.3242967], [106.7113076, -6.3243548], [106.7113155, -6.3244306], [106.7113897, -6.3244677], [106.7114889, -6.3244798], [106.711633, -6.3244725], [106.7118084, -6.3244452], [106.7119032, -6.3244421], [106.7121696, -6.3245259], [106.7124902, -6.3246931], [106.7126758, -6.3247431], [106.7130491, -6.3249003], [106.7131833, -6.3249689], [106.7132176, -6.3250218], [106.7133132, -6.3251044], [106.7134031, -6.3251501], [106.7135973, -6.3252301], [106.7137058, -6.3252701], [106.7138171, -6.325313], [106.7139405, -6.3253344], [106.7139631, -6.3252536], [106.7140314, -6.3249832], [106.7141275, -6.324518], [106.7141556, -6.3243865], [106.7151719, -6.3246191], [106.7155182, -6.3246856], [106.7169074, -6.3249805], [106.7178799, -6.3251897], [106.7178864, -6.3251211], [106.717935, -6.3251319], [106.7179473, -6.3250888], [106.7192131, -6.325351], [106.7195889, -6.3254081], [106.7195924, -6.3253375], [106.7197253, -6.3252351], [106.7199272, -6.3252147], [106.7201481, -6.3252364], [106.7203921, -6.3253713], [106.7211049, -6.3255364], [106.7214877, -6.3254816], [106.7219974, -6.3254196], [106.7230551, -6.3252127], [106.7236482, -6.3249673], [106.7237029, -6.3249428], [106.7243795, -6.3246401], [106.7253835, -6.324002], [106.7257083, -6.3238293], [106.7258752, -6.3237809], [106.7259701, -6.3237858], [106.7261381, -6.3238166], [106.7264, -6.3238704], [106.7264979, -6.3237139], [106.7265469, -6.3236005], [106.7271396, -6.3235404], [106.7281882, -6.323588], [106.7290599, -6.3234823], [106.7292599, -6.3234408], [106.7294199, -6.3233191], [106.7296757, -6.3233458], [106.7302584, -6.3233861], [106.7303881, -6.3233766], [106.7303457, -6.322932], [106.7303784, -6.3226223], [106.7303995, -6.3224942], [106.7303425, -6.3224062], [106.7303426, -6.3223431], [106.7303906, -6.3220161], [106.7305093, -6.3215341], [106.7308757, -6.3207953], [106.73107, -6.3206728], [106.7312608, -6.3203204], [106.7314343, -6.3201289], [106.7314572, -6.3200235], [106.731387, -6.3198605], [106.7313529, -6.3197877], [106.7313, -6.3194291], [106.7312906, -6.3193601], [106.7312888, -6.3193121], [106.731325, -6.3192585], [106.7313726, -6.3192163], [106.7314411, -6.3191665], [106.7315409, -6.3191504], [106.7318266, -6.3190804], [106.7319284, -6.3190328], [106.732235, -6.3190182], [106.7327884, -6.3190066], [106.7331075, -6.3189159], [106.7331721, -6.3188891], [106.7332461, -6.3188181], [106.733288, -6.3188066], [106.7333677, -6.3188078], [106.7335559, -6.3188105], [106.7336017, -6.3187897], [106.7337668, -6.3187146], [106.7338591, -6.3187023], [106.7340169, -6.3187049], [106.7341787, -6.3187572], [106.7342191, -6.3187358], [106.7342704, -6.3186438], [106.7343007, -6.3183964], [106.734312, -6.3182909], [106.7343538, -6.3182468], [106.734435, -6.318237], [106.7346855, -6.3182378], [106.7347175, -6.3182379], [106.7351243, -6.3182392], [106.7359126, -6.3182483], [106.7361992, -6.3182647], [106.7362843, -6.3182696], [106.7362877, -6.3182565], [106.7363049, -6.3182567], [106.7363044, -6.3182248], [106.7363102, -6.3181839], [106.7363454, -6.317898], [106.73638, -6.3177008], [106.7364115, -6.3175031], [106.7364183, -6.3174396], [106.7364267, -6.3173621], [106.7364295, -6.3173465], [106.7364287, -6.3173433], [106.7364369, -6.317267], [106.7363988, -6.3172453], [106.7363528, -6.3172118], [106.7363107, -6.3171734], [106.7362732, -6.3171306], [106.7362406, -6.3170839], [106.7362053, -6.3170335], [106.7361273, -6.316922], [106.7360929, -6.3168727], [106.7359489, -6.3167368], [106.7356542, -6.3165512], [106.7355163, -6.3164363], [106.7353881, -6.3163296], [106.7351506, -6.3161186], [106.7350287, -6.3159716], [106.7349814, -6.3159147], [106.7348999, -6.3157604], [106.7348659, -6.3156961], [106.7347069, -6.3153571], [106.7346961, -6.3153342], [106.7346021, -6.3151013], [106.7345405, -6.3149077], [106.7345364, -6.3148812], [106.7345278, -6.3148247], [106.7345085, -6.314743], [106.7344828, -6.314663], [106.7344508, -6.3145854], [106.7344127, -6.3145106], [106.7343687, -6.314439], [106.7343192, -6.3143712], [106.7343168, -6.3143685], [106.7342644, -6.3143076], [106.7342047, -6.3142485], [106.7341067, -6.3141604], [106.7338666, -6.3139446], [106.7334819, -6.3136911], [106.7333954, -6.3136463], [106.7333123, -6.3135955], [106.7332665, -6.3135628], [106.7332329, -6.3135389], [106.7332031, -6.3135142], [106.7331578, -6.3134768], [106.7330873, -6.3134095], [106.7330217, -6.3133374], [106.7329887, -6.3132851], [106.7329508, -6.3132364], [106.7329084, -6.3131914], [106.7328618, -6.3131509], [106.7328115, -6.313115], [106.732758, -6.3130841], [106.7327018, -6.3130586], [106.7326434, -6.3130386], [106.7325833, -6.3130244], [106.7325221, -6.3130161], [106.7323859, -6.3130014], [106.7323806, -6.3129886], [106.7324873, -6.3118889], [106.7324458, -6.3117068], [106.732465, -6.311392], [106.7322091, -6.3113362], [106.7321574, -6.3112403], [106.7321633, -6.3109154], [106.7320236, -6.3108129], [106.7318923, -6.3107454], [106.731841, -6.3106062], [106.7316904, -6.3102456], [106.7316936, -6.3097565], [106.7317875, -6.308869], [106.7318357, -6.3085774], [106.7319146, -6.3080508], [106.7319839, -6.3075963], [106.732008, -6.3073256], [106.7319113, -6.3071065], [106.7319977, -6.3070116], [106.7321483, -6.3069206], [106.732077, -6.3066011], [106.7320504, -6.306271], [106.7320449, -6.3062467], [106.7322896, -6.3062259], [106.7323025, -6.3062202], [106.7322462, -6.3056413], [106.7323277, -6.305633], [106.7323507, -6.3056262], [106.7325678, -6.3055312], [106.7330624, -6.3054803], [106.7334384, -6.3054273], [106.7340006, -6.3053124], [106.7340407, -6.3052745], [106.7340458, -6.3052255], [106.7340474, -6.3052096], [106.7340678, -6.3052071], [106.7344398, -6.3051622], [106.7345063, -6.3051542], [106.7345409, -6.3051452], [106.7349829, -6.3050306], [106.7351094, -6.3050007], [106.735137, -6.3049942], [106.7353011, -6.3050291], [106.73532, -6.3050331], [106.7354534, -6.3050902], [106.7354781, -6.3051007], [106.7359552, -6.3051386], [106.7361853, -6.3051698], [106.7361941, -6.305171], [106.7362196, -6.3051745], [106.7363427, -6.3051912], [106.7367195, -6.3052366], [106.7369268, -6.3052624], [106.737028, -6.305275], [106.737186, -6.3053211], [106.7373155, -6.3054427], [106.7374318, -6.3054791], [106.7374611, -6.3054883], [106.7377464, -6.3055776], [106.7377655, -6.3055808], [106.7379832, -6.3056167], [106.7381519, -6.3056445], [106.738229, -6.3056755], [106.7384176, -6.3057512], [106.7384648, -6.3057693], [106.7385185, -6.3057898], [106.7385756, -6.3058117], [106.7387303, -6.3059018], [106.7387409, -6.3059081], [106.7387566, -6.305914], [106.7387611, -6.3059157], [106.7388918, -6.305965], [106.7390731, -6.3060166], [106.7390776, -6.3059992], [106.7390472, -6.3059547], [106.7390176, -6.3059102], [106.7389108, -6.3058155], [106.7388933, -6.3057264], [106.7389381, -6.3056669], [106.738989, -6.3055924], [106.7391485, -6.3052089], [106.7391935, -6.3051436], [106.7392916, -6.3051399], [106.7394048, -6.3051456], [106.739913, -6.3051623], [106.7404165, -6.305178], [106.74058, -6.3051831], [106.7405817, -6.3051756], [106.7406083, -6.3051756], [106.7406247, -6.3050966], [106.740654, -6.305074], [106.7406963, -6.3050414], [106.7411292, -6.3050019], [106.7411462, -6.3049508], [106.7411547, -6.3049252], [106.7411725, -6.3048181], [106.7411993, -6.3047408], [106.7412141, -6.3047259], [106.7412209, -6.3047191], [106.7412545, -6.3046856], [106.7412588, -6.3046813], [106.7412698, -6.3046803], [106.7413932, -6.304669], [106.7414262, -6.304666], [106.7416172, -6.3046485], [106.7416265, -6.3046476], [106.7416268, -6.3046476], [106.7416484, -6.3046456], [106.7417719, -6.3046282], [106.7418351, -6.3046193], [106.7421679, -6.3045723], [106.7426809, -6.3044999], [106.7427701, -6.3044873], [106.7427976, -6.3044825], [106.7431234, -6.3044076], [106.7434486, -6.3043976], [106.7435665, -6.3046364], [106.7436062, -6.3048144], [106.7435914, -6.3051173], [106.743578, -6.3053003], [106.7436764, -6.3052422], [106.743847, -6.305212], [106.7439995, -6.3052107], [106.744175, -6.3052435], [106.7442602, -6.3052874], [106.7443353, -6.3053672], [106.7444153, -6.3054791], [106.7444673, -6.305535], [106.7446617, -6.3056457], [106.7447139, -6.3056336], [106.7448152, -6.3056005], [106.7449566, -6.3056493], [106.7450598, -6.3056732], [106.7451321, -6.3056362], [106.7451883, -6.3055477], [106.7452263, -6.3056608], [106.7452272, -6.3056837], [106.745182, -6.3057555], [106.7451099, -6.3060375], [106.745112, -6.3061275], [106.7451571, -6.3062413], [106.7451712, -6.306367], [106.745076, -6.3075277], [106.7450343, -6.3080357], [106.7449331, -6.3086052], [106.7448517, -6.3088402], [106.74478, -6.309], [106.7447826, -6.3094147], [106.7448851, -6.3095292], [106.7449185, -6.3096105], [106.744902, -6.3097158], [106.7447717, -6.3099426], [106.7447576, -6.3100328], [106.7448194, -6.3101627], [106.7448598, -6.3102454], [106.7448096, -6.3103116], [106.7447189, -6.3103874], [106.7447068, -6.3104489], [106.7447375, -6.3105458], [106.7448253, -6.3106994], [106.7448349, -6.3107633], [106.7448327, -6.3108105], [106.7447473, -6.310845], [106.7441715, -6.3108037], [106.7441265, -6.3108296], [106.7441174, -6.3108954], [106.7441269, -6.3115831], [106.7441246, -6.3116349], [106.7440415, -6.3117434], [106.7437379, -6.3124126], [106.7436739, -6.3127183], [106.7435285, -6.3136687], [106.7434876, -6.3138117], [106.7433274, -6.3140374], [106.7431903, -6.3144067], [106.7427549, -6.316289], [106.7428759, -6.3164044], [106.7429459, -6.3163966], [106.7430249, -6.316487], [106.7432352, -6.3167389], [106.7433375, -6.3168187], [106.7433663, -6.3168593], [106.743394, -6.3169321], [106.7434123, -6.3170302], [106.7434201, -6.3172191], [106.7434268, -6.3174476], [106.74342, -6.3175373], [106.7433975, -6.3175996], [106.7433499, -6.3176655], [106.7433411, -6.3176754], [106.7433251, -6.3177052], [106.743203, -6.3178209], [106.7431522, -6.3178935], [106.7430641, -6.3180218], [106.7430189, -6.3180985], [106.742963, -6.3181472], [106.7429147, -6.3181944], [106.7429073, -6.3182017], [106.7428593, -6.3182661], [106.7428535, -6.3183263], [106.7428417, -6.3183742], [106.7428409, -6.3184843], [106.7427877, -6.3186651], [106.7427366, -6.3187466], [106.7427223, -6.3187813], [106.7427272, -6.3188148], [106.7427524, -6.3188458], [106.7427752, -6.3188685], [106.7428052, -6.3188815], [106.7428482, -6.3188862], [106.7428709, -6.3188885], [106.7428889, -6.318904], [106.7428962, -6.3189398], [106.7428992, -6.3189983], [106.7429065, -6.3191443], [106.7428966, -6.3194087], [106.742883, -6.3196456], [106.7428454, -6.3198312], [106.7428373, -6.3199185], [106.7428353, -6.3200106], [106.7428021, -6.3201208], [106.7428028, -6.3203265], [106.742812, -6.3204675], [106.7428142, -6.3205011], [106.7428307, -6.3207786], [106.7428721, -6.3210225], [106.7429025, -6.3211629], [106.7429197, -6.3213004], [106.74293, -6.3215301], [106.7429159, -6.3223167], [106.7429048, -6.3228421], [106.7429035, -6.3228835], [106.7428956, -6.3231502], [106.7428932, -6.3232343], [106.7428897, -6.3234362], [106.7428872, -6.3235846], [106.7428981, -6.323863], [106.74288, -6.3240311], [106.7428589, -6.324133], [106.7428763, -6.3242134], [106.7428665, -6.3242679], [106.742848, -6.3243297], [106.7428038, -6.3244017], [106.7426994, -6.3244996], [106.7425748, -6.3245675], [106.7425032, -6.3246194], [106.7424374, -6.324667], [106.7422556, -6.3247853], [106.742168, -6.32482], [106.7421368, -6.3248422], [106.7420623, -6.3248619], [106.7420436, -6.3248693], [106.7418174, -6.3249352], [106.741564, -6.3250258], [106.7411362, -6.3251116], [106.7409742, -6.3251484], [106.7409209, -6.3251631], [106.7408302, -6.3252017], [106.7407874, -6.3252927], [106.7407593, -6.3254651], [106.7407262, -6.3255752], [106.7406983, -6.3257124], [106.7407239, -6.3259625], [106.7407539, -6.3259829], [106.7407802, -6.3260009], [106.740852, -6.326015], [106.740824, -6.3262065], [106.7407336, -6.3263504], [106.7406858, -6.3264565], [106.7406367, -6.3269422], [106.7406207, -6.3273974], [106.7406587, -6.3275678], [106.7406783, -6.3275769], [106.7409646, -6.3277099], [106.7413335, -6.3278519], [106.7415504, -6.327979], [106.7416914, -6.3282426], [106.7417084, -6.3283518], [106.7417214, -6.328433], [106.7416574, -6.3285042], [106.7414515, -6.3285794], [106.7412985, -6.3286547], [106.7412375, -6.3287489], [106.7412985, -6.3289061], [106.7413745, -6.3290263], [106.7415504, -6.3292076], [106.7417254, -6.3292967], [106.7418303, -6.3293507], [106.7418883, -6.3294739], [106.7418943, -6.3296362], [106.7418593, -6.3298315], [106.7418293, -6.3301089], [106.7419113, -6.3302641], [106.7421152, -6.3304634], [106.7424481, -6.3307999], [106.74266, -6.330857], [106.742891, -6.3309751], [106.7431449, -6.3311194], [106.7432268, -6.3313167], [106.7433068, -6.331512], [106.7435147, -6.3318254], [106.7436746, -6.3319697], [106.7438216, -6.3320208], [106.7439685, -6.332134], [106.7440815, -6.3322673], [106.7443404, -6.3324717], [106.7443695, -6.3324884], [106.7446253, -6.3326351], [106.7448422, -6.3327604], [106.7455689, -6.3328923], [106.7457788, -6.3329806], [106.7459457, -6.333174], [106.7459537, -6.3331961], [106.7461985, -6.3337921], [106.7463584, -6.33454], [106.7464513, -6.3348884], [106.7465142, -6.3351557], [106.7466541, -6.3355012], [106.746851, -6.3356656], [106.7469723, -6.3357621], [106.7471157, -6.3362497], [106.7471546, -6.3364991], [106.7472091, -6.3373036], [106.7473097, -6.338118], [106.7473906, -6.3384491], [106.7475246, -6.3391146], [106.7477356, -6.3397888], [106.7479924, -6.3400501], [106.7482873, -6.3404965], [106.748743, -6.3410263], [106.7491078, -6.341358], [106.7497121, -6.3415979], [106.7497512, -6.3416017], [106.7497507, -6.3416556], [106.7521371, -6.3415325], [106.7522514, -6.3415611], [106.755265, -6.3420544], [106.7563088, -6.3419841], [106.7565404, -6.3419274], [106.7567094, -6.3419401], [106.7571581, -6.3419739], [106.7574016, -6.3419639], [106.757424, -6.34171], [106.757451, -6.3415221], [106.7576879, -6.3414733], [106.7577989, -6.3409889], [106.7580918, -6.3409477], [106.7581377, -6.3398109], [106.7580396, -6.3387959], [106.7580396, -6.3381599], [106.7580805, -6.3374472], [106.7579186, -6.3372216], [106.7578526, -6.336877], [106.7578126, -6.336078], [106.7579314, -6.3353581], [106.7577645, -6.3349766], [106.7577194, -6.3344229], [106.7577404, -6.3339364], [106.7578122, -6.333692], [106.75805, -6.3335638], [106.7584645, -6.3335461], [106.758462, -6.3334807], [106.7584233, -6.333342], [106.7581879, -6.3330438], [106.758135, -6.3329363], [106.7580893, -6.3328551], [106.7580437, -6.3328074], [106.7579862, -6.3327885], [106.7579047, -6.3327409], [106.7578878, -6.3326692], [106.7578822, -6.3324348], [106.7578843, -6.332363], [106.7578985, -6.332296], [106.7579078, -6.3322289], [106.7579363, -6.3321714], [106.75796, -6.3320996], [106.7579319, -6.33193], [106.7579796, -6.3318915], [106.7580177, -6.3318483], [106.7580797, -6.3317955], [106.7581369, -6.3317307], [106.7581821, -6.3316875], [106.7581892, -6.3316444], [106.7581723, -6.3315966], [106.7581243, -6.3315417], [106.7581049, -6.3314724], [106.7581548, -6.331379], [106.7582072, -6.331319], [106.7582356, -6.3312423], [106.7582258, -6.3311754], [106.7581369, -6.3310441], [106.7581391, -6.3309819], [106.758177, -6.3308717], [106.7582102, -6.3307903], [106.7582124, -6.3307352], [106.7581931, -6.3306922], [106.7581737, -6.3306062], [106.7581544, -6.330556], [106.7581422, -6.3304962], [106.7581181, -6.3304365], [106.7581059, -6.3303624], [106.7580842, -6.3302978], [106.7581104, -6.3302691], [106.7583351, -6.3302539], [106.7584761, -6.3302176], [106.7585429, -6.3301791], [106.7585499, -6.3301384], [106.7585519, -6.3300116], [106.7585637, -6.3299661], [106.7585563, -6.3298919], [106.758678, -6.3294848], [106.7587387, -6.3293841], [106.7588113, -6.32911], [106.7588014, -6.3290334], [106.7588203, -6.3289616], [106.758863, -6.3288658], [106.7589009, -6.328746], [106.7589771, -6.3286644], [106.7590484, -6.3285254], [106.7590768, -6.3284296], [106.7590811, -6.32831], [106.7590378, -6.3282144], [106.7589561, -6.3281142], [106.758841, -6.3280094], [106.758726, -6.327938], [106.7586596, -6.3279023], [106.758548, -6.327869], [106.7585297, -6.3278669], [106.7582714, -6.3278678], [106.7580514, -6.3278398], [106.7578361, -6.327807], [106.7574342, -6.3277653], [106.7573147, -6.3277657], [106.757238, -6.3277277], [106.7572425, -6.327632], [106.7572659, -6.3274932], [106.7572656, -6.3273879], [106.7572175, -6.3273115], [106.7571121, -6.3272736], [106.7569782, -6.3272549], [106.7568872, -6.3272361], [106.7566816, -6.3272368], [106.7565573, -6.3272468], [106.7564711, -6.3272183], [106.7564422, -6.3271419], [106.7564749, -6.3269121], [106.7565032, -6.3268115], [106.7565028, -6.3266776], [106.7564737, -6.326558], [106.7564785, -6.3262821], [106.7563068, -6.3262927], [106.7557167, -6.3261807], [106.7554699, -6.3261701], [106.7547833, -6.3260421], [106.7544829, -6.3258928], [106.7539734, -6.3258342], [106.7535442, -6.3257702], [106.753292, -6.3256315], [106.7528735, -6.3252317], [106.7527394, -6.3248371], [106.7526214, -6.3246718], [106.7524176, -6.3247411], [106.7520475, -6.3248318], [106.7514682, -6.3247145], [106.7512429, -6.3245439], [106.7510712, -6.324288], [106.7510176, -6.3237975], [106.7514467, -6.3234242], [106.7516291, -6.3230403], [106.7515218, -6.3226671], [106.7512643, -6.3224645], [106.7512321, -6.3219846], [106.7511195, -6.3209876], [106.7505509, -6.3208436], [106.7501432, -6.3207423], [106.7501914, -6.3203691], [106.7499554, -6.3201292], [106.7494351, -6.3195587], [106.7493117, -6.3189988], [106.7494136, -6.3182097], [106.7497086, -6.3176179], [106.7502934, -6.3174153], [106.7507172, -6.317154], [106.7511195, -6.317074], [106.7511088, -6.3169354], [106.7511141, -6.3163756], [106.7510605, -6.3162156], [106.7510819, -6.315949], [106.7509049, -6.3155651], [106.7508459, -6.3151332], [106.7510174, -6.3148186], [106.7510819, -6.3141682], [106.7510498, -6.3136776], [106.751318, -6.3130112], [106.7513502, -6.3121527], [106.7506635, -6.3122487], [106.7498964, -6.3121154], [106.7501861, -6.3114223], [106.7503416, -6.3112463], [106.7504114, -6.3107558], [106.7505455, -6.3105532], [106.7507252, -6.3104652], [106.7508808, -6.3104065], [106.7508888, -6.3100759], [106.7509693, -6.3099], [106.7509907, -6.3095921], [106.7510256, -6.3093375], [106.7510283, -6.3090709], [106.7509532, -6.3089536], [106.7508727, -6.308751], [106.7509264, -6.308591], [106.7511839, -6.3085324], [106.7512912, -6.3080845], [106.7512858, -6.3078979], [106.751326, -6.3075392], [106.7511275, -6.3074727], [106.7511463, -6.3072847], [106.7509934, -6.3070834], [106.7509639, -6.3069434], [106.7509559, -6.3066781], [106.7508968, -6.3064542], [106.7506877, -6.3062302], [106.7505535, -6.3060009], [106.750634, -6.3054838], [106.7506715, -6.3049506], [106.7505991, -6.3047253], [106.7503256, -6.304656], [106.750052, -6.30456], [106.7499393, -6.3043468], [106.7497623, -6.3042295], [106.7493868, -6.3040428], [106.7492098, -6.3039682], [106.7491105, -6.3039282], [106.7490385, -6.3038676], [106.7490209, -6.3037859], [106.7489996, -6.3036934], [106.7489826, -6.3035654], [106.7489755, -6.3034972], [106.7489402, -6.303435], [106.7488837, -6.3033924], [106.7488737, -6.3033344], [106.7489059, -6.3031435], [106.748913, -6.3030755], [106.748903, -6.3030115], [106.748838, -6.3029424], [106.7487789, -6.3029174], [106.7486318, -6.3028333], [106.7485637, -6.3028002], [106.7485046, -6.3027612], [106.7483215, -6.302639], [106.7482844, -6.302614], [106.7482284, -6.302586], [106.7481473, -6.3025339], [106.7481023, -6.3024879], [106.7480132, -6.3024418], [106.7478741, -6.3023707], [106.7478421, -6.3023077], [106.7477972, -6.3021765], [106.7477663, -6.3021035], [106.7476813, -6.3019823], [106.7476033, -6.3019022], [106.7475783, -6.3018612], [106.7475364, -6.301757], [106.7474195, -6.3016288], [106.7473644, -6.3015958], [106.7472225, -6.3014595], [106.7469727, -6.3011439], [106.7467269, -6.3008623], [106.7466011, -6.3006969], [106.7464952, -6.3005896], [106.7464152, -6.300555], [106.7463327, -6.300442], [106.7462081, -6.3002672], [106.7460171, -6.299984], [106.745909, -6.2998721], [106.7459057, -6.299868], [106.7458727, -6.2998279], [106.7458639, -6.2998173], [106.7457806, -6.2996092], [106.7455712, -6.2991118], [106.7455405, -6.2990451], [106.7455097, -6.2990046], [106.7454729, -6.2989628], [106.7454421, -6.2989271], [106.7453934, -6.2988925], [106.7453286, -6.2988781], [106.7453037, -6.2988316], [106.7452752, -6.2987994], [106.7452599, -6.2987613], [106.7452171, -6.2987291], [106.7451922, -6.2987135], [106.7451673, -6.2986813], [106.745165, -6.2986456], [106.7451474, -6.2985896], [106.7451082, -6.298561], [106.7450693, -6.2985244], [106.745031, -6.2985179], [106.7449964, -6.2985405], [106.7449654, -6.298575], [106.7449339, -6.2986291], [106.7448279, -6.2987214], [106.7448149, -6.2987213], [106.7447791, -6.298634], [106.7447446, -6.2984534], [106.7446612, -6.2982726], [106.7445924, -6.2982257], [106.7444977, -6.2982096], [106.7443045, -6.2981317], [106.744253, -6.2974258], [106.7439794, -6.2971166], [106.743325, -6.2964074], [106.7433625, -6.2960661], [106.7432606, -6.2959222], [106.7430407, -6.2956662], [106.7426759, -6.2955436], [106.7424891, -6.295535], [106.7423925, -6.295515], [106.7422881, -6.2954995], [106.7421554, -6.2954936], [106.7419259, -6.2954637], [106.7417882, -6.2954516], [106.7417111, -6.295436], [106.741666, -6.2954145], [106.7416234, -6.2953691], [106.7414935, -6.2952889], [106.7414069, -6.2952601], [106.741299, -6.295254], [106.7409675, -6.2952559], [106.7408738, -6.2952342], [106.7408264, -6.2951744], [106.740779, -6.2951074], [106.7407389, -6.294952], [106.7407115, -6.2947705], [106.7406506, -6.29469], [106.7405278, -6.2945532], [106.74037, -6.2943893], [106.7402592, -6.2942565], [106.7401454, -6.294141], [106.7400346, -6.2940446], [106.7399348, -6.2939028], [106.7398019, -6.2938926], [106.7397099, -6.2939063], [106.7395479, -6.2939237], [106.7394279, -6.2939246], [106.7393299, -6.2939254], [106.7392239, -6.293912], [106.739151, -6.2938762], [106.7390811, -6.2938372], [106.7390432, -6.293793], [106.7389963, -6.2937356], [106.7389694, -6.2936437], [106.7389132, -6.2935248], [106.7388841, -6.2934977], [106.7388221, -6.2935123], [106.7387322, -6.2935413], [106.7386772, -6.2935964], [106.7385682, -6.2936248], [106.738373, -6.2936195], [106.738234, -6.2936117], [106.7381029, -6.2935794], [106.7380159, -6.2935437], [106.7379527, -6.2934772], [106.7378573, -6.2933736], [106.7377037, -6.2932838], [106.7376204, -6.2932531], [106.7375773, -6.2932383], [106.7375365, -6.2932579], [106.7374811, -6.2933283], [106.7374283, -6.2933633], [106.7373594, -6.293365], [106.7372207, -6.2933022], [106.7370704, -6.293228], [106.7369531, -6.2932389], [106.7367809, -6.2933822], [106.7367482, -6.2934523], [106.7367667, -6.2935173], [106.7368293, -6.2936072], [106.7368303, -6.293733], [106.7367585, -6.2939173], [106.7366583, -6.294002], [106.7364282, -6.2940792], [106.7363723, -6.2940731], [106.7362224, -6.2940247], [106.7360868, -6.2940159], [106.7359641, -6.2939366], [106.7358792, -6.2938108], [106.7358667, -6.2937111], [106.7358641, -6.2936232], [106.7360208, -6.2935135], [106.7361407, -6.2934852], [106.7362097, -6.2934132], [106.736134, -6.2932118], [106.7360002, -6.2931331], [106.7357359, -6.2931514], [106.7355425, -6.2932137], [106.7353432, -6.2932143], [106.7352396, -6.2931682], [106.7350489, -6.2929617], [106.7349017, -6.2929421], [106.7346567, -6.2930761], [106.7345679, -6.2930986], [106.734316, -6.292921], [106.7341648, -6.292751], [106.7340221, -6.2924047], [106.7339928, -6.2921652], [106.7340036, -6.2920861], [106.734045, -6.2919815], [106.7340598, -6.2919087], [106.7340675, -6.2918075], [106.7340427, -6.2916684], [106.7340502, -6.29161], [106.7340835, -6.2915427], [106.7341239, -6.2914679], [106.7341587, -6.2913722], [106.7341862, -6.291153], [106.7341742, -6.2910671], [106.7340279, -6.2908868], [106.7339457, -6.2908116], [106.7338564, -6.2907635], [106.7337278, -6.2907327], [106.7335676, -6.2907195], [106.733531, -6.2906364], [106.73353, -6.2905556], [106.7335436, -6.2904496], [106.7335785, -6.2903694], [106.7336333, -6.2903193], [106.7337209, -6.2902939], [106.7337822, -6.2902481], [106.7338292, -6.2901925], [106.7338391, -6.2901271], [106.7338219, -6.2899834], [106.7337976, -6.2899051], [106.7337306, -6.2898269], [106.7336267, -6.2897684], [106.733455, -6.2897022], [106.7332708, -6.2896978], [106.7330525, -6.2896018], [106.7329216, -6.2895102], [106.7328588, -6.2894185], [106.7328008, -6.289334], [106.7327848, -6.2893106], [106.7326812, -6.2890305], [106.7324919, -6.288684], [106.7322588, -6.288661], [106.7321319, -6.2884941], [106.7320011, -6.2883714], [106.7317364, -6.2882901], [106.7315582, -6.288216], [106.7314479, -6.2880331], [106.7313706, -6.2878455], [106.7313473, -6.2876555], [106.7313588, -6.2874783], [106.7311999, -6.2872074], [106.7311768, -6.2871679], [106.7311495, -6.287109], [106.730437, -6.2876332], [106.7293545, -6.2884157], [106.7291987, -6.288526], [106.7287702, -6.2888269], [106.72833, -6.2883794], [106.7282861, -6.2883412], [106.7281207, -6.2881969], [106.7279284, -6.2880293], [106.7278077, -6.287924], [106.7277437, -6.2878682], [106.7276889, -6.2878245], [106.7272007, -6.2874358], [106.7268303, -6.2871284], [106.7267364, -6.2870153], [106.7266431, -6.2869029], [106.7265969, -6.2868146], [106.726537, -6.2867002], [106.7264482, -6.2865303], [106.7263001, -6.2862055], [106.7262348, -6.2860263], [106.7262156, -6.2859737], [106.7261548, -6.2856605], [106.7261176, -6.2854608], [106.7260784, -6.2852506], [106.7260282, -6.2849814], [106.7259937, -6.2846753], [106.725993, -6.2846108], [106.725997, -6.2845465], [106.7260057, -6.2844826], [106.7260192, -6.2844192], [106.7259914, -6.2844094], [106.725962, -6.2843933], [106.7259355, -6.2843726], [106.7259128, -6.2843479], [106.7258944, -6.2843198], [106.7258619, -6.2842338], [106.725756, -6.2839714], [106.7256931, -6.2838156], [106.7256611, -6.2837332], [106.7255986, -6.2835718], [106.7254118, -6.2830905], [106.7253826, -6.2830152], [106.7253104, -6.2828167], [106.725243, -6.2826165], [106.7251804, -6.2824148], [106.7251238, -6.282133], [106.7250977, -6.282003], [106.7250597, -6.2818142], [106.7250031, -6.2814717], [106.7249996, -6.2814438], [106.724998, -6.2814385], [106.7250009, -6.2814381], [106.7249913, -6.2814109], [106.7249827, -6.2813993], [106.7249646, -6.2813748], [106.7249188, -6.2813407], [106.72487, -6.2813153], [106.7248661, -6.2813142], [106.7248381, -6.2813115], [106.7247623, -6.2813167], [106.7247393, -6.2813181], [106.7245795, -6.2813281], [106.7245142, -6.2813324], [106.7244488, -6.281331], [106.7244434, -6.2813304], [106.7244156, -6.2813339], [106.7243806, -6.2813234], [106.7243195, -6.2813115], [106.7242566, -6.2812934], [106.7241955, -6.2812699], [106.7241852, -6.2812649], [106.724167, -6.2812595], [106.7241473, -6.2812464], [106.7241367, -6.2812413], [106.7240806, -6.2812077], [106.7238972, -6.2810827], [106.7234836, -6.2807073], [106.7230699, -6.2803498], [106.7231052, -6.2803896], [106.7229131, -6.2802634], [106.7228924, -6.2802521], [106.7227717, -6.2801857], [106.7222186, -6.2799291], [106.7221757, -6.2799067], [106.7221307, -6.2798892], [106.7220839, -6.2798767], [106.7220361, -6.2798695], [106.7219878, -6.2798677], [106.7219396, -6.2798711], [106.7218921, -6.2798799], [106.7217812, -6.2799258], [106.721668, -6.2799654], [106.7215527, -6.2799987], [106.7214358, -6.2800255], [106.7213176, -6.2800457], [106.72102, -6.2800643], [106.7208368, -6.2800757], [106.7202148, -6.2801145], [106.7200623, -6.2801313], [106.7199107, -6.2801552], [106.7197603, -6.2801861], [106.7196116, -6.280224], [106.7194647, -6.2802688], [106.7193201, -6.2803203], [106.7191781, -6.2803785], [106.7190389, -6.2804432], [106.7189954, -6.280466], [106.7188454, -6.2805308], [106.7184174, -6.2808016], [106.7180426, -6.281017], [106.7178477, -6.2811637], [106.7174184, -6.2821441], [106.7173871, -6.2822433], [106.7169183, -6.2833547], [106.7168591, -6.2837124], [106.7168152, -6.2841015], [106.7167961, -6.2843042], [106.7167292, -6.284485], [106.7157418, -6.2852033], [106.7157003, -6.2852112], [106.7155718, -6.2854363], [106.7155158, -6.2857055], [106.7155762, -6.2859331], [106.7157633, -6.2866385], [106.7156633, -6.2876469], [106.7155979, -6.2888636], [106.715191, -6.2903629], [106.7151768, -6.2905265], [106.7152204, -6.2908963], [106.7152448, -6.2910925], [106.7152991, -6.2915295], [106.715334, -6.2916549], [106.7154412, -6.2918068], [106.7157208, -6.2921352], [106.7159592, -6.292415], [106.7159763, -6.2924999], [106.7154715, -6.2927973], [106.71527, -6.2929055], [106.7150644, -6.2930158], [106.7142967, -6.2934531], [106.7142229, -6.2934744], [106.713653, -6.2936396], [106.7132673, -6.2936715], [106.7128889, -6.2937027], [106.7125835, -6.2937279], [106.7124989, -6.2937437], [106.7121175, -6.2938031], [106.7117357, -6.2938626], [106.711426, -6.2939109], [106.7112503, -6.2939383], [106.7111223, -6.2939626], [106.7103947, -6.2941389], [106.7098904, -6.2941642], [106.7094741, -6.2942158], [106.7088376, -6.2942281], [106.708758, -6.2942238], [106.7086936, -6.2942106], [106.7085341, -6.2941518], [106.7076931, -6.2935467], [106.7073525, -6.29324], [106.7072499, -6.2931136], [106.7071529, -6.292994], [106.7069502, -6.2927441], [106.7068321, -6.2926028], [106.70669, -6.2925095], [106.7058934, -6.2920723], [106.7057941, -6.2919923], [106.7057003, -6.2919017], [106.7054481, -6.2915711], [106.7053945, -6.2914698], [106.7053489, -6.2913418], [106.705314, -6.2911898], [106.705255, -6.2908806], [106.7051783, -6.2903587], [106.7050807, -6.2900701], [106.7049132, -6.2898494], [106.7047054, -6.2895755], [106.7043377, -6.2891263], [106.7041902, -6.2889797], [106.7033721, -6.288368], [106.7033252, -6.288424], [106.7020163, -6.2887132], [106.7007962, -6.2889306], [106.7004327, -6.288926], [106.7003988, -6.288998], [106.7002236, -6.2889704], [106.7000275, -6.2889077], [106.699641, -6.288814], [106.6992085, -6.2887268], [106.6990021, -6.2887331], [106.6988304, -6.2887519], [106.6987882, -6.2888045], [106.6981982, -6.2887911], [106.6982491, -6.2890151], [106.6975719, -6.2890979], [106.697005, -6.289153], [106.696444, -6.2891657], [106.6950616, -6.289182], [106.6939603, -6.289215], [106.6935821, -6.289271], [106.6934292, -6.289207], [106.6932522, -6.2892177], [106.6921616, -6.2895419], [106.6913914, -6.2898268], [106.6906128, -6.2898724], [106.6906085, -6.2899598], [106.6905844, -6.2900345], [106.6905531, -6.2901021], [106.6904945, -6.2901869], [106.6904546, -6.2902675]]] } }, { "type": "Feature", "properties": { "level": "kelurahan", "name": "Ciputat", "officialName": "Ciputat", "osmType": "relation", "osmId": 10989446, "wikidata": "Q12479283", "wikipedia": "id:Ciputat, Ciputat, Tangerang Selatan", "adminLevel": 7 }, "bbox": [106.7406207, -6.3331961, 106.751326, -6.3038676], "geometry": { "type": "Polygon", "coordinates": [[[106.7406207, -6.3273974], [106.7406587, -6.3275678], [106.7406783, -6.3275769], [106.7409646, -6.3277099], [106.7413335, -6.3278519], [106.7415504, -6.327979], [106.7416914, -6.3282426], [106.7417084, -6.3283518], [106.7417214, -6.328433], [106.7416574, -6.3285042], [106.7414515, -6.3285794], [106.7412985, -6.3286547], [106.7412375, -6.3287489], [106.7412985, -6.3289061], [106.7413745, -6.3290263], [106.7415504, -6.3292076], [106.7417254, -6.3292967], [106.7418303, -6.3293507], [106.7418883, -6.3294739], [106.7418943, -6.3296362], [106.7418593, -6.3298315], [106.7418293, -6.3301089], [106.7419113, -6.3302641], [106.7421152, -6.3304634], [106.7424481, -6.3307999], [106.74266, -6.330857], [106.742891, -6.3309751], [106.7431449, -6.3311194], [106.7432268, -6.3313167], [106.7433068, -6.331512], [106.7435147, -6.3318254], [106.7436746, -6.3319697], [106.7438216, -6.3320208], [106.7439685, -6.332134], [106.7440815, -6.3322673], [106.7443404, -6.3324717], [106.7443695, -6.3324884], [106.7446253, -6.3326351], [106.7448422, -6.3327604], [106.7455689, -6.3328923], [106.7457788, -6.3329806], [106.7459457, -6.333174], [106.7459537, -6.3331961], [106.7479687, -6.3322698], [106.7483136, -6.3314418], [106.7479788, -6.3307505], [106.7475331, -6.3298475], [106.7474752, -6.3293882], [106.7476528, -6.3293137], [106.7475725, -6.3291813], [106.7474785, -6.3289556], [106.7474132, -6.3287369], [106.7473586, -6.3284859], [106.7473075, -6.3282276], [106.7470549, -6.3266998], [106.7467843, -6.3251648], [106.7466087, -6.3241426], [106.7465351, -6.3235759], [106.7464756, -6.3229624], [106.746427, -6.3223776], [106.746383, -6.3220763], [106.746292, -6.3216675], [106.7460559, -6.3207855], [106.7460274, -6.320704], [106.7460045, -6.3206206], [106.7459874, -6.320536], [106.745976, -6.3204503], [106.7459705, -6.3203641], [106.7459708, -6.3202777], [106.7459769, -6.3201915], [106.7460104, -6.3200064], [106.7461695, -6.3193713], [106.7463247, -6.3186028], [106.7464147, -6.3180111], [106.7465603, -6.3171845], [106.7467533, -6.315935], [106.7468861, -6.3148759], [106.7470216, -6.3135728], [106.7471046, -6.3126611], [106.7471537, -6.3123307], [106.7472391, -6.3121331], [106.7476281, -6.3115361], [106.7476664, -6.3114938], [106.7477092, -6.311456], [106.7477559, -6.3114232], [106.7478059, -6.3113956], [106.7478586, -6.3113738], [106.7479134, -6.3113578], [106.7479696, -6.311348], [106.7480265, -6.3113444], [106.7480835, -6.3113471], [106.7481399, -6.3113561], [106.7481949, -6.3113712], [106.748248, -6.3113922], [106.7482984, -6.311419], [106.7484745, -6.3115404], [106.7487585, -6.3117189], [106.749132, -6.3118899], [106.7496741, -6.3120352], [106.7498964, -6.3121154], [106.7501861, -6.3114223], [106.7503416, -6.3112463], [106.7504114, -6.3107558], [106.7505455, -6.3105532], [106.7507252, -6.3104652], [106.7508808, -6.3104065], [106.7508888, -6.3100759], [106.7509693, -6.3099], [106.7509907, -6.3095921], [106.7510256, -6.3093375], [106.7510283, -6.3090709], [106.7509532, -6.3089536], [106.7508727, -6.308751], [106.7509264, -6.308591], [106.7511839, -6.3085324], [106.7512912, -6.3080845], [106.7512858, -6.3078979], [106.751326, -6.3075392], [106.7511275, -6.3074727], [106.7511463, -6.3072847], [106.7509934, -6.3070834], [106.7509639, -6.3069434], [106.7509559, -6.3066781], [106.7508968, -6.3064542], [106.7506877, -6.3062302], [106.7505535, -6.3060009], [106.750634, -6.3054838], [106.7506715, -6.3049506], [106.7505991, -6.3047253], [106.7503256, -6.304656], [106.750052, -6.30456], [106.7499393, -6.3043468], [106.7497623, -6.3042295], [106.7493868, -6.3040428], [106.7492098, -6.3039682], [106.7491105, -6.3039282], [106.7490385, -6.3038676], [106.7487778, -6.3039384], [106.7478771, -6.3041757], [106.7469586, -6.3044128], [106.7462515, -6.3045949], [106.7458753, -6.3046888], [106.7458773, -6.30468], [106.745871, -6.3046852], [106.745226, -6.3048294], [106.7452251, -6.3048308], [106.7452241, -6.3048698], [106.7452229, -6.3049278], [106.7451756, -6.3050227], [106.7451684, -6.3050837], [106.7451061, -6.3051456], [106.7450689, -6.3051896], [106.7450747, -6.3052616], [106.7451067, -6.3053355], [106.7451897, -6.3054224], [106.7452025, -6.3055253], [106.7451883, -6.3055477], [106.7452263, -6.3056608], [106.7452272, -6.3056837], [106.745182, -6.3057555], [106.7451099, -6.3060375], [106.745112, -6.3061275], [106.7451571, -6.3062413], [106.7451712, -6.306367], [106.745076, -6.3075277], [106.7450343, -6.3080357], [106.7449331, -6.3086052], [106.7448517, -6.3088402], [106.74478, -6.309], [106.7447826, -6.3094147], [106.7448851, -6.3095292], [106.7449185, -6.3096105], [106.744902, -6.3097158], [106.7447717, -6.3099426], [106.7447576, -6.3100328], [106.7448194, -6.3101627], [106.7448598, -6.3102454], [106.7448096, -6.3103116], [106.7447189, -6.3103874], [106.7447068, -6.3104489], [106.7447375, -6.3105458], [106.7448253, -6.3106994], [106.7448349, -6.3107633], [106.7448327, -6.3108105], [106.7447473, -6.310845], [106.7441715, -6.3108037], [106.7441265, -6.3108296], [106.7441174, -6.3108954], [106.7441269, -6.3115831], [106.7441246, -6.3116349], [106.7440415, -6.3117434], [106.7437379, -6.3124126], [106.7436739, -6.3127183], [106.7435285, -6.3136687], [106.7434876, -6.3138117], [106.7433274, -6.3140374], [106.7431903, -6.3144067], [106.7427549, -6.316289], [106.7428759, -6.3164044], [106.7429459, -6.3163966], [106.7430249, -6.316487], [106.7432352, -6.3167389], [106.7433375, -6.3168187], [106.7433663, -6.3168593], [106.743394, -6.3169321], [106.7434123, -6.3170302], [106.7434201, -6.3172191], [106.7434268, -6.3174476], [106.74342, -6.3175373], [106.7433975, -6.3175996], [106.7433499, -6.3176655], [106.7433411, -6.3176754], [106.7433251, -6.3177052], [106.743203, -6.3178209], [106.7431522, -6.3178935], [106.7430641, -6.3180218], [106.7430189, -6.3180985], [106.742963, -6.3181472], [106.7429147, -6.3181944], [106.7429073, -6.3182017], [106.7428593, -6.3182661], [106.7428535, -6.3183263], [106.7428417, -6.3183742], [106.7428409, -6.3184843], [106.7427877, -6.3186651], [106.7427366, -6.3187466], [106.7427223, -6.3187813], [106.7427272, -6.3188148], [106.7427524, -6.3188458], [106.7427752, -6.3188685], [106.7428052, -6.3188815], [106.7428482, -6.3188862], [106.7428709, -6.3188885], [106.7428889, -6.318904], [106.7428962, -6.3189398], [106.7428992, -6.3189983], [106.7429065, -6.3191443], [106.7428966, -6.3194087], [106.742883, -6.3196456], [106.7428454, -6.3198312], [106.7428373, -6.3199185], [106.7428353, -6.3200106], [106.7428021, -6.3201208], [106.7428028, -6.3203265], [106.742812, -6.3204675], [106.7428142, -6.3205011], [106.7428307, -6.3207786], [106.7428721, -6.3210225], [106.7429025, -6.3211629], [106.7429197, -6.3213004], [106.74293, -6.3215301], [106.7429159, -6.3223167], [106.7429048, -6.3228421], [106.7429035, -6.3228835], [106.7428956, -6.3231502], [106.7428932, -6.3232343], [106.7428897, -6.3234362], [106.7428872, -6.3235846], [106.7428981, -6.323863], [106.74288, -6.3240311], [106.7428589, -6.324133], [106.7428763, -6.3242134], [106.7428665, -6.3242679], [106.742848, -6.3243297], [106.7428038, -6.3244017], [106.7426994, -6.3244996], [106.7425748, -6.3245675], [106.7425032, -6.3246194], [106.7424374, -6.324667], [106.7422556, -6.3247853], [106.742168, -6.32482], [106.7421368, -6.3248422], [106.7420623, -6.3248619], [106.7420436, -6.3248693], [106.7418174, -6.3249352], [106.741564, -6.3250258], [106.7411362, -6.3251116], [106.7409742, -6.3251484], [106.7409209, -6.3251631], [106.7408302, -6.3252017], [106.7407874, -6.3252927], [106.7407593, -6.3254651], [106.7407262, -6.3255752], [106.7406983, -6.3257124], [106.7407239, -6.3259625], [106.7407539, -6.3259829], [106.7407802, -6.3260009], [106.740852, -6.326015], [106.740824, -6.3262065], [106.7407336, -6.3263504], [106.7406858, -6.3264565], [106.7406367, -6.3269422], [106.7406207, -6.3273974]]] } }, { "type": "Feature", "properties": { "level": "kelurahan", "name": "Cipayung", "officialName": "Cipayung", "osmType": "relation", "osmId": 10989411, "wikidata": "Q13547140", "wikipedia": "id:Cipayung, Ciputat, Tangerang Selatan", "adminLevel": 7 }, "bbox": [106.7459537, -6.3420544, 106.7590811, -6.3113444], "geometry": { "type": "Polygon", "coordinates": [[[106.7459537, -6.3331961], [106.7461985, -6.3337921], [106.7463584, -6.33454], [106.7464513, -6.3348884], [106.7465142, -6.3351557], [106.7466541, -6.3355012], [106.746851, -6.3356656], [106.7469723, -6.3357621], [106.7471157, -6.3362497], [106.7471546, -6.3364991], [106.7472091, -6.3373036], [106.7473097, -6.338118], [106.7473906, -6.3384491], [106.7475246, -6.3391146], [106.7477356, -6.3397888], [106.7479924, -6.3400501], [106.7482873, -6.3404965], [106.748743, -6.3410263], [106.7491078, -6.341358], [106.7497121, -6.3415979], [106.7497512, -6.3416017], [106.7497507, -6.3416556], [106.7521371, -6.3415325], [106.7522514, -6.3415611], [106.755265, -6.3420544], [106.7563088, -6.3419841], [106.7565404, -6.3419274], [106.7567094, -6.3419401], [106.7571581, -6.3419739], [106.7574016, -6.3419639], [106.757424, -6.34171], [106.757451, -6.3415221], [106.7576879, -6.3414733], [106.7577989, -6.3409889], [106.7580918, -6.3409477], [106.7581377, -6.3398109], [106.7580396, -6.3387959], [106.7580396, -6.3381599], [106.7580805, -6.3374472], [106.7579186, -6.3372216], [106.7578526, -6.336877], [106.7578126, -6.336078], [106.7579314, -6.3353581], [106.7577645, -6.3349766], [106.7577194, -6.3344229], [106.7577404, -6.3339364], [106.7578122, -6.333692], [106.75805, -6.3335638], [106.7584645, -6.3335461], [106.758462, -6.3334807], [106.7584233, -6.333342], [106.7581879, -6.3330438], [106.758135, -6.3329363], [106.7580893, -6.3328551], [106.7580437, -6.3328074], [106.7579862, -6.3327885], [106.7579047, -6.3327409], [106.7578878, -6.3326692], [106.7578822, -6.3324348], [106.7578843, -6.332363], [106.7578985, -6.332296], [106.7579078, -6.3322289], [106.7579363, -6.3321714], [106.75796, -6.3320996], [106.7579319, -6.33193], [106.7579796, -6.3318915], [106.7580177, -6.3318483], [106.7580797, -6.3317955], [106.7581369, -6.3317307], [106.7581821, -6.3316875], [106.7581892, -6.3316444], [106.7581723, -6.3315966], [106.7581243, -6.3315417], [106.7581049, -6.3314724], [106.7581548, -6.331379], [106.7582072, -6.331319], [106.7582356, -6.3312423], [106.7582258, -6.3311754], [106.7581369, -6.3310441], [106.7581391, -6.3309819], [106.758177, -6.3308717], [106.7582102, -6.3307903], [106.7582124, -6.3307352], [106.7581931, -6.3306922], [106.7581737, -6.3306062], [106.7581544, -6.330556], [106.7581422, -6.3304962], [106.7581181, -6.3304365], [106.7581059, -6.3303624], [106.7580842, -6.3302978], [106.7581104, -6.3302691], [106.7583351, -6.3302539], [106.7584761, -6.3302176], [106.7585429, -6.3301791], [106.7585499, -6.3301384], [106.7585519, -6.3300116], [106.7585637, -6.3299661], [106.7585563, -6.3298919], [106.758678, -6.3294848], [106.7587387, -6.3293841], [106.7588113, -6.32911], [106.7588014, -6.3290334], [106.7588203, -6.3289616], [106.758863, -6.3288658], [106.7589009, -6.328746], [106.7589771, -6.3286644], [106.7590484, -6.3285254], [106.7590768, -6.3284296], [106.7590811, -6.32831], [106.7590378, -6.3282144], [106.7589561, -6.3281142], [106.758841, -6.3280094], [106.758726, -6.327938], [106.7586596, -6.3279023], [106.758548, -6.327869], [106.7585297, -6.3278669], [106.7582714, -6.3278678], [106.7580514, -6.3278398], [106.7578361, -6.327807], [106.7574342, -6.3277653], [106.7573147, -6.3277657], [106.757238, -6.3277277], [106.7572425, -6.327632], [106.7572659, -6.3274932], [106.7572656, -6.3273879], [106.7572175, -6.3273115], [106.7571121, -6.3272736], [106.7569782, -6.3272549], [106.7568872, -6.3272361], [106.7566816, -6.3272368], [106.7565573, -6.3272468], [106.7564711, -6.3272183], [106.7564422, -6.3271419], [106.7564749, -6.3269121], [106.7565032, -6.3268115], [106.7565028, -6.3266776], [106.7564737, -6.326558], [106.7564785, -6.3262821], [106.7563068, -6.3262927], [106.7557167, -6.3261807], [106.7554699, -6.3261701], [106.7547833, -6.3260421], [106.7544829, -6.3258928], [106.7539734, -6.3258342], [106.7535442, -6.3257702], [106.753292, -6.3256315], [106.7528735, -6.3252317], [106.7527394, -6.3248371], [106.7526214, -6.3246718], [106.7524176, -6.3247411], [106.7520475, -6.3248318], [106.7514682, -6.3247145], [106.7512429, -6.3245439], [106.7510712, -6.324288], [106.7510176, -6.3237975], [106.7514467, -6.3234242], [106.7516291, -6.3230403], [106.7515218, -6.3226671], [106.7512643, -6.3224645], [106.7512321, -6.3219846], [106.7511195, -6.3209876], [106.7505509, -6.3208436], [106.7501432, -6.3207423], [106.7501914, -6.3203691], [106.7499554, -6.3201292], [106.7494351, -6.3195587], [106.7493117, -6.3189988], [106.7494136, -6.3182097], [106.7497086, -6.3176179], [106.7502934, -6.3174153], [106.7507172, -6.317154], [106.7511195, -6.317074], [106.7511088, -6.3169354], [106.7511141, -6.3163756], [106.7510605, -6.3162156], [106.7510819, -6.315949], [106.7509049, -6.3155651], [106.7508459, -6.3151332], [106.7510174, -6.3148186], [106.7510819, -6.3141682], [106.7510498, -6.3136776], [106.751318, -6.3130112], [106.7513502, -6.3121527], [106.7506635, -6.3122487], [106.7498964, -6.3121154], [106.7496741, -6.3120352], [106.749132, -6.3118899], [106.7487585, -6.3117189], [106.7484745, -6.3115404], [106.7482984, -6.311419], [106.748248, -6.3113922], [106.7481949, -6.3113712], [106.7481399, -6.3113561], [106.7480835, -6.3113471], [106.7480265, -6.3113444], [106.7479696, -6.311348], [106.7479134, -6.3113578], [106.7478586, -6.3113738], [106.7478059, -6.3113956], [106.7477559, -6.3114232], [106.7477092, -6.311456], [106.7476664, -6.3114938], [106.7476281, -6.3115361], [106.7472391, -6.3121331], [106.7471537, -6.3123307], [106.7471046, -6.3126611], [106.7470216, -6.3135728], [106.7468861, -6.3148759], [106.7467533, -6.315935], [106.7465603, -6.3171845], [106.7464147, -6.3180111], [106.7463247, -6.3186028], [106.7461695, -6.3193713], [106.7460104, -6.3200064], [106.7459769, -6.3201915], [106.7459708, -6.3202777], [106.7459705, -6.3203641], [106.745976, -6.3204503], [106.7459874, -6.320536], [106.7460045, -6.3206206], [106.7460274, -6.320704], [106.7460559, -6.3207855], [106.746292, -6.3216675], [106.746383, -6.3220763], [106.746427, -6.3223776], [106.7464756, -6.3229624], [106.7465351, -6.3235759], [106.7466087, -6.3241426], [106.7467843, -6.3251648], [106.7470549, -6.3266998], [106.7473075, -6.3282276], [106.7473586, -6.3284859], [106.7474132, -6.3287369], [106.7474785, -6.3289556], [106.7475725, -6.3291813], [106.7476528, -6.3293137], [106.7474752, -6.3293882], [106.7475331, -6.3298475], [106.7479788, -6.3307505], [106.7483136, -6.3314418], [106.7479687, -6.3322698], [106.7459537, -6.3331961]]] } }, { "type": "Feature", "properties": { "level": "kelurahan", "name": "Jombang", "officialName": "Jombang", "osmType": "relation", "osmId": 10989427, "wikidata": "Q14124477", "wikipedia": "id:Jombang, Ciputat, Tangerang Selatan", "adminLevel": 7 }, "bbox": [106.6904546, -6.3056775, 106.717885, -6.288368], "geometry": { "type": "Polygon", "coordinates": [[[106.6904546, -6.2902675], [106.6904619, -6.2903048], [106.6904621, -6.2903622], [106.6904766, -6.2904238], [106.6905069, -6.2904668], [106.6905328, -6.2905055], [106.6905818, -6.2905642], [106.6906186, -6.2905824], [106.6906688, -6.2906075], [106.6907384, -6.2906426], [106.6908059, -6.2906682], [106.6908663, -6.290691], [106.6909309, -6.290708], [106.6910227, -6.2907164], [106.6911247, -6.2907505], [106.6911894, -6.2907726], [106.6911994, -6.2907761], [106.6912354, -6.2908133], [106.6912571, -6.2908649], [106.6912788, -6.2909308], [106.6913178, -6.2910068], [106.6913537, -6.2910375], [106.691358, -6.2910411], [106.6914457, -6.2910767], [106.6915388, -6.2910348], [106.691609, -6.291013], [106.6916921, -6.2909683], [106.691814, -6.2909621], [106.6918857, -6.2909562], [106.6919287, -6.2909531], [106.6920703, -6.2909867], [106.6920851, -6.2909896], [106.692145, -6.2910014], [106.6921989, -6.2910251], [106.6922409, -6.2910609], [106.6922422, -6.2910794], [106.692244, -6.2911057], [106.6922442, -6.2911715], [106.6922264, -6.2912278], [106.6922205, -6.2912464], [106.6922297, -6.2913151], [106.6922329, -6.2913689], [106.6922811, -6.2914764], [106.6923441, -6.291563], [106.6923832, -6.2916436], [106.6924043, -6.2917063], [106.6923837, -6.2917961], [106.6923182, -6.2918621], [106.6922286, -6.2919043], [106.6921971, -6.2919193], [106.692197, -6.2919193], [106.6921212, -6.2919555], [106.6920765, -6.2919975], [106.6920677, -6.2920573], [106.6920709, -6.2921231], [106.692125, -6.2922126], [106.6921907, -6.2923062], [106.6921941, -6.2923111], [106.6922841, -6.2924215], [106.6923442, -6.292505], [106.6924192, -6.2926034], [106.6925241, -6.2927018], [106.6926022, -6.2928212], [106.6926112, -6.2929129], [106.6926155, -6.2929566], [106.69263, -6.2931052], [106.6926244, -6.293308], [106.692622, -6.2933923], [106.6926286, -6.2935837], [106.6926379, -6.2936883], [106.6925814, -6.2937782], [106.69248, -6.2938443], [106.6923517, -6.2939016], [106.6922083, -6.2939319], [106.6920918, -6.2939562], [106.692063, -6.293961], [106.6919813, -6.2939745], [106.6918677, -6.2939839], [106.6917751, -6.2939932], [106.6916468, -6.2940444], [106.6915544, -6.2941165], [106.6915546, -6.2941853], [106.6915917, -6.2942638], [106.6916141, -6.2942856], [106.6917225, -6.2943623], [106.6917677, -6.2943942], [106.6918149, -6.2944151], [106.6918708, -6.294428], [106.6919011, -6.2944332], [106.6919828, -6.2944471], [106.6920993, -6.2944257], [106.6922367, -6.2944074], [106.6923652, -6.294386], [106.6925236, -6.2943915], [106.6926611, -6.2944], [106.6928106, -6.2944115], [106.6928914, -6.2944351], [106.6929429, -6.2944633], [106.6929513, -6.2944678], [106.6930143, -6.2945573], [106.6930715, -6.2946887], [106.693063, -6.2948323], [106.6930622, -6.2948351], [106.6930364, -6.2949161], [106.6930367, -6.2950059], [106.6930575, -6.2951226], [106.6930597, -6.2951276], [106.6930811, -6.2951552], [106.693118, -6.295203], [106.6931776, -6.2952791], [106.6933071, -6.2954446], [106.6934003, -6.2956267], [106.6934864, -6.2956862], [106.6935771, -6.2957488], [106.6936005, -6.29577], [106.693603, -6.2957721], [106.693643, -6.2958084], [106.6936941, -6.2958859], [106.6937093, -6.2959726], [106.6937125, -6.2960354], [106.6936618, -6.2960804], [106.6936173, -6.2961554], [106.6935668, -6.2962572], [106.693573, -6.2963319], [106.6935672, -6.2963858], [106.6936332, -6.2964573], [106.693717, -6.2965019], [106.6937431, -6.2965144], [106.6937978, -6.2965405], [106.6938994, -6.2965312], [106.6939798, -6.2964173], [106.6940394, -6.2963693], [106.694108, -6.2963332], [106.6942156, -6.2963358], [106.6942905, -6.2963834], [106.6943985, -6.2965027], [106.6944669, -6.2965537], [106.6944704, -6.2965563], [106.6944895, -6.2965708], [106.6945453, -6.2966129], [106.6946441, -6.2966813], [106.6946647, -6.2967018], [106.6947011, -6.296738], [106.6946895, -6.2968109], [106.6946835, -6.2968487], [106.6946121, -6.2969386], [106.6945436, -6.2970196], [106.6944929, -6.2970646], [106.6944963, -6.2971842], [106.6945115, -6.2972649], [106.6944947, -6.297348], [106.6944909, -6.2973667], [106.6944434, -6.2974476], [106.6944047, -6.2975045], [106.6943541, -6.2975615], [106.6943185, -6.2976633], [106.6943026, -6.2977819], [106.6942689, -6.2980313], [106.6942993, -6.2981807], [106.694617, -6.2984519], [106.6946422, -6.2984704], [106.6946979, -6.2985114], [106.6948564, -6.2985318], [106.6950146, -6.2984954], [106.6950957, -6.2984869], [106.695161, -6.29848], [106.6952865, -6.2984646], [106.6954002, -6.2984792], [106.6954523, -6.2985279], [106.6954991, -6.2985716], [106.6955084, -6.2985972], [106.6955262, -6.2986463], [106.6955265, -6.298733], [106.6954969, -6.2988049], [106.6954791, -6.2988348], [106.6954523, -6.2988798], [106.6952971, -6.298967], [106.695124, -6.2990423], [106.6949839, -6.2991505], [106.6949339, -6.2992176], [106.6949207, -6.2992947], [106.6949079, -6.2993695], [106.694913, -6.2994604], [106.6948799, -6.2995801], [106.6948519, -6.2998051], [106.6948454, -6.299821], [106.694776, -6.2999919], [106.6947467, -6.3000456], [106.6947237, -6.3000878], [106.6946693, -6.3001622], [106.6946372, -6.3001861], [106.6945902, -6.3002031], [106.694554, -6.3002314], [106.6945472, -6.3002367], [106.6944469, -6.3002514], [106.6943752, -6.3002564], [106.6943082, -6.3002566], [106.6942508, -6.3002616], [106.6941744, -6.3002858], [106.6941171, -6.3003099], [106.694055, -6.3003388], [106.6939452, -6.3003822], [106.6938544, -6.3004064], [106.6937812, -6.3004414], [106.6937637, -6.3004498], [106.6936921, -6.3005027], [106.6936397, -6.3005746], [106.6936208, -6.3006464], [106.6936689, -6.3007133], [106.6937264, -6.3007418], [106.693851, -6.3008419], [106.693923, -6.3009278], [106.6940405, -6.3011119], [106.6941871, -6.3012618], [106.6942448, -6.301343], [106.6943454, -6.3013953], [106.6944984, -6.3013948], [106.6946275, -6.3013848], [106.6947134, -6.3013367], [106.6947801, -6.3012504], [106.6948562, -6.3011305], [106.6949895, -6.3009482], [106.6952632, -6.3005382], [106.6953169, -6.3005201], [106.695385, -6.3005163], [106.6954819, -6.3005196], [106.6955696, -6.3006199], [106.6956354, -6.3006257], [106.6956833, -6.3006494], [106.6957491, -6.3006701], [106.6958149, -6.3006789], [106.6959044, -6.3006338], [106.6959852, -6.3006664], [106.6960781, -6.3007468], [106.6961892, -6.3009109], [106.6963152, -6.3010332], [106.696411, -6.3011016], [106.6964619, -6.3011194], [106.6965396, -6.3011132], [106.6967815, -6.3010526], [106.6968713, -6.3011001], [106.6969432, -6.3011507], [106.6969912, -6.3012104], [106.6970184, -6.301306], [106.6970993, -6.3013596], [106.697324, -6.3015293], [106.6974376, -6.3015469], [106.6975304, -6.3015765], [106.6977342, -6.3017373], [106.6977703, -6.301809], [106.6977616, -6.3019137], [106.697744, -6.3020004], [106.6977114, -6.3020813], [106.69764, -6.3022041], [106.697548, -6.3023869], [106.6975302, -6.3024407], [106.6975035, -6.3024947], [106.6974025, -6.3026774], [106.6973249, -6.3027315], [106.6972533, -6.3027676], [106.6971907, -6.3028097], [106.6971581, -6.3029025], [106.6971942, -6.3029771], [106.697296, -6.3030366], [106.6973858, -6.3030722], [106.6975628, -6.303275], [106.6977217, -6.303418], [106.6978236, -6.3035014], [106.6979523, -6.3035758], [106.6980152, -6.3036174], [106.698096, -6.3036262], [106.6982204, -6.303593], [106.6983349, -6.3035745], [106.6984527, -6.3035356], [106.6985245, -6.3035394], [106.698559, -6.3035499], [106.6985972, -6.3035947], [106.6985973, -6.3036113], [106.6986469, -6.303614], [106.6995871, -6.303672], [106.6997712, -6.3036834], [106.7015415, -6.3037917], [106.7021606, -6.3038508], [106.7032449, -6.3037997], [106.7037798, -6.3037755], [106.7038694, -6.3038617], [106.7044799, -6.3043762], [106.7051128, -6.3050146], [106.7052371, -6.3051374], [106.7054254, -6.3051731], [106.7055968, -6.305166], [106.7059932, -6.3051998], [106.7063058, -6.305201], [106.707502, -6.3053008], [106.7094527, -6.3054129], [106.7118525, -6.3054613], [106.7121358, -6.3055345], [106.7128307, -6.3055879], [106.7139643, -6.3056775], [106.7145989, -6.3055126], [106.7149774, -6.3052322], [106.7149806, -6.3052283], [106.7152219, -6.3049332], [106.7156027, -6.3043936], [106.7161442, -6.3038358], [106.7161449, -6.3038354], [106.7163704, -6.3036682], [106.717374, -6.3030618], [106.717885, -6.3027622], [106.717405, -6.3019065], [106.7173605, -6.301607], [106.7172281, -6.3006284], [106.7172249, -6.3005772], [106.7171456, -6.2993315], [106.7170151, -6.2990163], [106.716714, -6.2983912], [106.7166286, -6.2982139], [106.7165634, -6.2975615], [106.7165832, -6.2970357], [106.716667, -6.2963652], [106.716683, -6.2961909], [106.7165708, -6.2958571], [106.7161355, -6.2951708], [106.7157767, -6.2949672], [106.7156019, -6.2945298], [106.7156533, -6.2937898], [106.715659, -6.2936439], [106.7156638, -6.2935216], [106.715604, -6.2932118], [106.7154426, -6.2930725], [106.71527, -6.2929055], [106.7150644, -6.2930158], [106.7142967, -6.2934531], [106.7142229, -6.2934744], [106.713653, -6.2936396], [106.7132673, -6.2936715], [106.7128889, -6.2937027], [106.7125835, -6.2937279], [106.7124989, -6.2937437], [106.7121175, -6.2938031], [106.7117357, -6.2938626], [106.711426, -6.2939109], [106.7112503, -6.2939383], [106.7111223, -6.2939626], [106.7103947, -6.2941389], [106.7098904, -6.2941642], [106.7094741, -6.2942158], [106.7088376, -6.2942281], [106.708758, -6.2942238], [106.7086936, -6.2942106], [106.7085341, -6.2941518], [106.7076931, -6.2935467], [106.7073525, -6.29324], [106.7072499, -6.2931136], [106.7071529, -6.292994], [106.7069502, -6.2927441], [106.7068321, -6.2926028], [106.70669, -6.2925095], [106.7058934, -6.2920723], [106.7057941, -6.2919923], [106.7057003, -6.2919017], [106.7054481, -6.2915711], [106.7053945, -6.2914698], [106.7053489, -6.2913418], [106.705314, -6.2911898], [106.705255, -6.2908806], [106.7051783, -6.2903587], [106.7050807, -6.2900701], [106.7049132, -6.2898494], [106.7047054, -6.2895755], [106.7043377, -6.2891263], [106.7041902, -6.2889797], [106.7033721, -6.288368], [106.7033252, -6.288424], [106.7020163, -6.2887132], [106.7007962, -6.2889306], [106.7004327, -6.288926], [106.7003988, -6.288998], [106.7002236, -6.2889704], [106.7000275, -6.2889077], [106.699641, -6.288814], [106.6992085, -6.2887268], [106.6990021, -6.2887331], [106.6988304, -6.2887519], [106.6987882, -6.2888045], [106.6981982, -6.2887911], [106.6982491, -6.2890151], [106.6975719, -6.2890979], [106.697005, -6.289153], [106.696444, -6.2891657], [106.6950616, -6.289182], [106.6939603, -6.289215], [106.6935821, -6.289271], [106.6934292, -6.289207], [106.6932522, -6.2892177], [106.6921616, -6.2895419], [106.6913914, -6.2898268], [106.6906128, -6.2898724], [106.6906085, -6.2899598], [106.6905844, -6.2900345], [106.6905531, -6.2901021], [106.6904945, -6.2901869], [106.6904546, -6.2902675]]] } }, { "type": "Feature", "properties": { "level": "kelurahan", "name": "Sawah", "officialName": "Sawah Lama", "osmType": "relation", "osmId": 10989432, "wikidata": "Q12512430", "wikipedia": "id:Sawah Lama, Ciputat, Tangerang Selatan", "adminLevel": 7 }, "bbox": [106.7241911, -6.3060971, 106.7490385, -6.287109], "geometry": { "type": "Polygon", "coordinates": [[[106.7241911, -6.3058845], [106.7246694, -6.3059201], [106.7264299, -6.3060284], [106.7278509, -6.3060971], [106.7284534, -6.3060274], [106.7302304, -6.3058484], [106.7322462, -6.3056413], [106.7323277, -6.305633], [106.7323507, -6.3056262], [106.7325678, -6.3055312], [106.7330624, -6.3054803], [106.7334384, -6.3054273], [106.7340006, -6.3053124], [106.7340407, -6.3052745], [106.7340458, -6.3052255], [106.7340474, -6.3052096], [106.7340678, -6.3052071], [106.7344398, -6.3051622], [106.7345063, -6.3051542], [106.7345409, -6.3051452], [106.7349829, -6.3050306], [106.7351094, -6.3050007], [106.735137, -6.3049942], [106.7353011, -6.3050291], [106.73532, -6.3050331], [106.7354534, -6.3050902], [106.7354781, -6.3051007], [106.7359552, -6.3051386], [106.7361853, -6.3051698], [106.7361941, -6.305171], [106.7362196, -6.3051745], [106.7363427, -6.3051912], [106.7367195, -6.3052366], [106.7369268, -6.3052624], [106.737028, -6.305275], [106.737186, -6.3053211], [106.7373155, -6.3054427], [106.7374318, -6.3054791], [106.7374611, -6.3054883], [106.7377464, -6.3055776], [106.7377655, -6.3055808], [106.7379832, -6.3056167], [106.7381519, -6.3056445], [106.738229, -6.3056755], [106.7384176, -6.3057512], [106.7384648, -6.3057693], [106.7385185, -6.3057898], [106.7385756, -6.3058117], [106.7387303, -6.3059018], [106.7387409, -6.3059081], [106.7387566, -6.305914], [106.7387611, -6.3059157], [106.7388918, -6.305965], [106.7390731, -6.3060166], [106.7390776, -6.3059992], [106.7390472, -6.3059547], [106.7390176, -6.3059102], [106.7389108, -6.3058155], [106.7388933, -6.3057264], [106.7389381, -6.3056669], [106.738989, -6.3055924], [106.7391485, -6.3052089], [106.7391935, -6.3051436], [106.7392916, -6.3051399], [106.7394048, -6.3051456], [106.739913, -6.3051623], [106.7404165, -6.305178], [106.74058, -6.3051831], [106.7405817, -6.3051756], [106.7406083, -6.3051756], [106.7406247, -6.3050966], [106.740654, -6.305074], [106.7406963, -6.3050414], [106.7411292, -6.3050019], [106.7411462, -6.3049508], [106.7411547, -6.3049252], [106.7411725, -6.3048181], [106.7411993, -6.3047408], [106.7412141, -6.3047259], [106.7412209, -6.3047191], [106.7412545, -6.3046856], [106.7412588, -6.3046813], [106.7412698, -6.3046803], [106.7413932, -6.304669], [106.7414262, -6.304666], [106.7416172, -6.3046485], [106.7416265, -6.3046476], [106.7416268, -6.3046476], [106.7416484, -6.3046456], [106.7417719, -6.3046282], [106.7418351, -6.3046193], [106.7421679, -6.3045723], [106.7426809, -6.3044999], [106.7427701, -6.3044873], [106.7427976, -6.3044825], [106.7431234, -6.3044076], [106.7434486, -6.3043976], [106.7435665, -6.3046364], [106.7436062, -6.3048144], [106.7435914, -6.3051173], [106.743578, -6.3053003], [106.7436764, -6.3052422], [106.743847, -6.305212], [106.7439995, -6.3052107], [106.744175, -6.3052435], [106.7442602, -6.3052874], [106.7443353, -6.3053672], [106.7444153, -6.3054791], [106.7444673, -6.305535], [106.7446617, -6.3056457], [106.7447139, -6.3056336], [106.7448152, -6.3056005], [106.7449566, -6.3056493], [106.7450598, -6.3056732], [106.7451321, -6.3056362], [106.7451883, -6.3055477], [106.7452025, -6.3055253], [106.7451897, -6.3054224], [106.7451067, -6.3053355], [106.7450747, -6.3052616], [106.7450689, -6.3051896], [106.7451061, -6.3051456], [106.7451684, -6.3050837], [106.7451756, -6.3050227], [106.7452229, -6.3049278], [106.7452241, -6.3048698], [106.7452251, -6.3048308], [106.745226, -6.3048294], [106.745871, -6.3046852], [106.7458773, -6.30468], [106.7458753, -6.3046888], [106.7462515, -6.3045949], [106.7469586, -6.3044128], [106.7478771, -6.3041757], [106.7487778, -6.3039384], [106.7490385, -6.3038676], [106.7490209, -6.3037859], [106.7489996, -6.3036934], [106.7489826, -6.3035654], [106.7489755, -6.3034972], [106.7489402, -6.303435], [106.7488837, -6.3033924], [106.7488737, -6.3033344], [106.7489059, -6.3031435], [106.748913, -6.3030755], [106.748903, -6.3030115], [106.748838, -6.3029424], [106.7487789, -6.3029174], [106.7486318, -6.3028333], [106.7485637, -6.3028002], [106.7485046, -6.3027612], [106.7483215, -6.302639], [106.7482844, -6.302614], [106.7482284, -6.302586], [106.7481473, -6.3025339], [106.7481023, -6.3024879], [106.7480132, -6.3024418], [106.7478741, -6.3023707], [106.7478421, -6.3023077], [106.7477972, -6.3021765], [106.7477663, -6.3021035], [106.7476813, -6.3019823], [106.7476033, -6.3019022], [106.7475783, -6.3018612], [106.7475364, -6.301757], [106.7474195, -6.3016288], [106.7473644, -6.3015958], [106.7472225, -6.3014595], [106.7469727, -6.3011439], [106.7467269, -6.3008623], [106.7466011, -6.3006969], [106.7464952, -6.3005896], [106.7464152, -6.300555], [106.7463327, -6.300442], [106.7462081, -6.3002672], [106.7460171, -6.299984], [106.745909, -6.2998721], [106.7459057, -6.299868], [106.7458727, -6.2998279], [106.7458639, -6.2998173], [106.7457806, -6.2996092], [106.7455712, -6.2991118], [106.7455405, -6.2990451], [106.7455097, -6.2990046], [106.7454729, -6.2989628], [106.7454421, -6.2989271], [106.7453934, -6.2988925], [106.7453286, -6.2988781], [106.7453037, -6.2988316], [106.7452752, -6.2987994], [106.7452599, -6.2987613], [106.7452171, -6.2987291], [106.7451922, -6.2987135], [106.7451673, -6.2986813], [106.745165, -6.2986456], [106.7451474, -6.2985896], [106.7451082, -6.298561], [106.7450693, -6.2985244], [106.745031, -6.2985179], [106.7449964, -6.2985405], [106.7449654, -6.298575], [106.7449339, -6.2986291], [106.7448279, -6.2987214], [106.7448149, -6.2987213], [106.7447791, -6.298634], [106.7447446, -6.2984534], [106.7446612, -6.2982726], [106.7445924, -6.2982257], [106.7444977, -6.2982096], [106.7443045, -6.2981317], [106.744253, -6.2974258], [106.7439794, -6.2971166], [106.743325, -6.2964074], [106.7433625, -6.2960661], [106.7432606, -6.2959222], [106.7430407, -6.2956662], [106.7426759, -6.2955436], [106.7424891, -6.295535], [106.7423925, -6.295515], [106.7422881, -6.2954995], [106.7421554, -6.2954936], [106.7419259, -6.2954637], [106.7417882, -6.2954516], [106.7417111, -6.295436], [106.741666, -6.2954145], [106.7416234, -6.2953691], [106.7414935, -6.2952889], [106.7414069, -6.2952601], [106.741299, -6.295254], [106.7409675, -6.2952559], [106.7408738, -6.2952342], [106.7408264, -6.2951744], [106.740779, -6.2951074], [106.7407389, -6.294952], [106.7407115, -6.2947705], [106.7406506, -6.29469], [106.7405278, -6.2945532], [106.74037, -6.2943893], [106.7402592, -6.2942565], [106.7401454, -6.294141], [106.7400346, -6.2940446], [106.7399348, -6.2939028], [106.7398019, -6.2938926], [106.7397099, -6.2939063], [106.7395479, -6.2939237], [106.7394279, -6.2939246], [106.7393299, -6.2939254], [106.7392239, -6.293912], [106.739151, -6.2938762], [106.7390811, -6.2938372], [106.7390432, -6.293793], [106.7389963, -6.2937356], [106.7389694, -6.2936437], [106.7389132, -6.2935248], [106.7388841, -6.2934977], [106.7388221, -6.2935123], [106.7387322, -6.2935413], [106.7386772, -6.2935964], [106.7385682, -6.2936248], [106.738373, -6.2936195], [106.738234, -6.2936117], [106.7381029, -6.2935794], [106.7380159, -6.2935437], [106.7379527, -6.2934772], [106.7378573, -6.2933736], [106.7377037, -6.2932838], [106.7376204, -6.2932531], [106.7375773, -6.2932383], [106.7375365, -6.2932579], [106.7374811, -6.2933283], [106.7374283, -6.2933633], [106.7373594, -6.293365], [106.7372207, -6.2933022], [106.7370704, -6.293228], [106.7369531, -6.2932389], [106.7367809, -6.2933822], [106.7367482, -6.2934523], [106.7367667, -6.2935173], [106.7368293, -6.2936072], [106.7368303, -6.293733], [106.7367585, -6.2939173], [106.7366583, -6.294002], [106.7364282, -6.2940792], [106.7363723, -6.2940731], [106.7362224, -6.2940247], [106.7360868, -6.2940159], [106.7359641, -6.2939366], [106.7358792, -6.2938108], [106.7358667, -6.2937111], [106.7358641, -6.2936232], [106.7360208, -6.2935135], [106.7361407, -6.2934852], [106.7362097, -6.2934132], [106.736134, -6.2932118], [106.7360002, -6.2931331], [106.7357359, -6.2931514], [106.7355425, -6.2932137], [106.7353432, -6.2932143], [106.7352396, -6.2931682], [106.7350489, -6.2929617], [106.7349017, -6.2929421], [106.7346567, -6.2930761], [106.7345679, -6.2930986], [106.734316, -6.292921], [106.7341648, -6.292751], [106.7340221, -6.2924047], [106.7339928, -6.2921652], [106.7340036, -6.2920861], [106.734045, -6.2919815], [106.7340598, -6.2919087], [106.7340675, -6.2918075], [106.7340427, -6.2916684], [106.7340502, -6.29161], [106.7340835, -6.2915427], [106.7341239, -6.2914679], [106.7341587, -6.2913722], [106.7341862, -6.291153], [106.7341742, -6.2910671], [106.7340279, -6.2908868], [106.7339457, -6.2908116], [106.7338564, -6.2907635], [106.7337278, -6.2907327], [106.7335676, -6.2907195], [106.733531, -6.2906364], [106.73353, -6.2905556], [106.7335436, -6.2904496], [106.7335785, -6.2903694], [106.7336333, -6.2903193], [106.7337209, -6.2902939], [106.7337822, -6.2902481], [106.7338292, -6.2901925], [106.7338391, -6.2901271], [106.7338219, -6.2899834], [106.7337976, -6.2899051], [106.7337306, -6.2898269], [106.7336267, -6.2897684], [106.733455, -6.2897022], [106.7332708, -6.2896978], [106.7330525, -6.2896018], [106.7329216, -6.2895102], [106.7328588, -6.2894185], [106.7328008, -6.289334], [106.7327848, -6.2893106], [106.7326812, -6.2890305], [106.7324919, -6.288684], [106.7322588, -6.288661], [106.7321319, -6.2884941], [106.7320011, -6.2883714], [106.7317364, -6.2882901], [106.7315582, -6.288216], [106.7314479, -6.2880331], [106.7313706, -6.2878455], [106.7313473, -6.2876555], [106.7313588, -6.2874783], [106.7311999, -6.2872074], [106.7311768, -6.2871679], [106.7311495, -6.287109], [106.730437, -6.2876332], [106.7293545, -6.2884157], [106.7291987, -6.288526], [106.7287702, -6.2888269], [106.7275405, -6.2896915], [106.7269575, -6.2900553], [106.7268813, -6.2901406], [106.7269384, -6.2903171], [106.7269367, -6.2907627], [106.7266888, -6.2914918], [106.7262523, -6.2927303], [106.7259558, -6.2940962], [106.7259218, -6.294748], [106.7258102, -6.2954849], [106.7258554, -6.2962], [106.7259348, -6.2967864], [106.7259639, -6.2975401], [106.7256088, -6.2986304], [106.7254621, -6.2991113], [106.7250438, -6.2997911], [106.7248725, -6.3002532], [106.724743, -6.3008175], [106.7247063, -6.3016861], [106.7247495, -6.302983], [106.7246823, -6.3033999], [106.7244606, -6.3049299], [106.7241911, -6.3058845]]] } }, { "type": "Feature", "properties": { "level": "kelurahan", "name": "Sawah Baru", "officialName": "Sawah Baru", "osmType": "relation", "osmId": 10989426, "wikidata": "Q12512426", "wikipedia": "id:Sawah Baru, Ciputat, Tangerang Selatan", "adminLevel": 7 }, "bbox": [106.7151768, -6.3058845, 106.7287702, -6.2798677], "geometry": { "type": "Polygon", "coordinates": [[[106.7151768, -6.2905265], [106.7152204, -6.2908963], [106.7152448, -6.2910925], [106.7152991, -6.2915295], [106.715334, -6.2916549], [106.7154412, -6.2918068], [106.7157208, -6.2921352], [106.7159592, -6.292415], [106.7159763, -6.2924999], [106.7154715, -6.2927973], [106.71527, -6.2929055], [106.7154426, -6.2930725], [106.715604, -6.2932118], [106.7156638, -6.2935216], [106.715659, -6.2936439], [106.7156533, -6.2937898], [106.7156019, -6.2945298], [106.7157767, -6.2949672], [106.7161355, -6.2951708], [106.7165708, -6.2958571], [106.716683, -6.2961909], [106.716667, -6.2963652], [106.7165832, -6.2970357], [106.7165634, -6.2975615], [106.7166286, -6.2982139], [106.716714, -6.2983912], [106.7170151, -6.2990163], [106.7171456, -6.2993315], [106.7172249, -6.3005772], [106.7172281, -6.3006284], [106.7173605, -6.301607], [106.717405, -6.3019065], [106.717885, -6.3027622], [106.7180115, -6.3031527], [106.7182519, -6.3039058], [106.7184262, -6.3044833], [106.7185698, -6.3046615], [106.7186574, -6.304795], [106.7186911, -6.3048617], [106.7186945, -6.3048969], [106.7186959, -6.3049118], [106.7187002, -6.3049561], [106.7186863, -6.3050597], [106.7186655, -6.3051325], [106.7186332, -6.3051937], [106.718673, -6.3052367], [106.7199715, -6.3053269], [106.7219541, -6.3054581], [106.7230048, -6.3056532], [106.7241911, -6.3058845], [106.7244606, -6.3049299], [106.7246823, -6.3033999], [106.7247495, -6.302983], [106.7247063, -6.3016861], [106.724743, -6.3008175], [106.7248725, -6.3002532], [106.7250438, -6.2997911], [106.7254621, -6.2991113], [106.7256088, -6.2986304], [106.7259639, -6.2975401], [106.7259348, -6.2967864], [106.7258554, -6.2962], [106.7258102, -6.2954849], [106.7259218, -6.294748], [106.7259558, -6.2940962], [106.7262523, -6.2927303], [106.7266888, -6.2914918], [106.7269367, -6.2907627], [106.7269384, -6.2903171], [106.7268813, -6.2901406], [106.7269575, -6.2900553], [106.7275405, -6.2896915], [106.7287702, -6.2888269], [106.72833, -6.2883794], [106.7282861, -6.2883412], [106.7281207, -6.2881969], [106.7279284, -6.2880293], [106.7278077, -6.287924], [106.7277437, -6.2878682], [106.7276889, -6.2878245], [106.7272007, -6.2874358], [106.7268303, -6.2871284], [106.7267364, -6.2870153], [106.7266431, -6.2869029], [106.7265969, -6.2868146], [106.726537, -6.2867002], [106.7264482, -6.2865303], [106.7263001, -6.2862055], [106.7262348, -6.2860263], [106.7262156, -6.2859737], [106.7261548, -6.2856605], [106.7261176, -6.2854608], [106.7260784, -6.2852506], [106.7260282, -6.2849814], [106.7259937, -6.2846753], [106.725993, -6.2846108], [106.725997, -6.2845465], [106.7260057, -6.2844826], [106.7260192, -6.2844192], [106.7259914, -6.2844094], [106.725962, -6.2843933], [106.7259355, -6.2843726], [106.7259128, -6.2843479], [106.7258944, -6.2843198], [106.7258619, -6.2842338], [106.725756, -6.2839714], [106.7256931, -6.2838156], [106.7256611, -6.2837332], [106.7255986, -6.2835718], [106.7254118, -6.2830905], [106.7253826, -6.2830152], [106.7253104, -6.2828167], [106.725243, -6.2826165], [106.7251804, -6.2824148], [106.7251238, -6.282133], [106.7250977, -6.282003], [106.7250597, -6.2818142], [106.7250031, -6.2814717], [106.7249996, -6.2814438], [106.724998, -6.2814385], [106.7250009, -6.2814381], [106.7249913, -6.2814109], [106.7249827, -6.2813993], [106.7249646, -6.2813748], [106.7249188, -6.2813407], [106.72487, -6.2813153], [106.7248661, -6.2813142], [106.7248381, -6.2813115], [106.7247623, -6.2813167], [106.7247393, -6.2813181], [106.7245795, -6.2813281], [106.7245142, -6.2813324], [106.7244488, -6.281331], [106.7244434, -6.2813304], [106.7244156, -6.2813339], [106.7243806, -6.2813234], [106.7243195, -6.2813115], [106.7242566, -6.2812934], [106.7241955, -6.2812699], [106.7241852, -6.2812649], [106.724167, -6.2812595], [106.7241473, -6.2812464], [106.7241367, -6.2812413], [106.7240806, -6.2812077], [106.7238972, -6.2810827], [106.7234836, -6.2807073], [106.7230699, -6.2803498], [106.7231052, -6.2803896], [106.7229131, -6.2802634], [106.7228924, -6.2802521], [106.7227717, -6.2801857], [106.7222186, -6.2799291], [106.7221757, -6.2799067], [106.7221307, -6.2798892], [106.7220839, -6.2798767], [106.7220361, -6.2798695], [106.7219878, -6.2798677], [106.7219396, -6.2798711], [106.7218921, -6.2798799], [106.7217812, -6.2799258], [106.721668, -6.2799654], [106.7215527, -6.2799987], [106.7214358, -6.2800255], [106.7213176, -6.2800457], [106.72102, -6.2800643], [106.7208368, -6.2800757], [106.7202148, -6.2801145], [106.7200623, -6.2801313], [106.7199107, -6.2801552], [106.7197603, -6.2801861], [106.7196116, -6.280224], [106.7194647, -6.2802688], [106.7193201, -6.2803203], [106.7191781, -6.2803785], [106.7190389, -6.2804432], [106.7189954, -6.280466], [106.7188454, -6.2805308], [106.7184174, -6.2808016], [106.7180426, -6.281017], [106.7178477, -6.2811637], [106.7174184, -6.2821441], [106.7173871, -6.2822433], [106.7169183, -6.2833547], [106.7168591, -6.2837124], [106.7168152, -6.2841015], [106.7167961, -6.2843042], [106.7167292, -6.284485], [106.7157418, -6.2852033], [106.7157003, -6.2852112], [106.7155718, -6.2854363], [106.7155158, -6.2857055], [106.7155762, -6.2859331], [106.7157633, -6.2866385], [106.7156633, -6.2876469], [106.7155979, -6.2888636], [106.715191, -6.2903629], [106.7151768, -6.2905265]]] } }, { "type": "Feature", "properties": { "level": "kelurahan", "name": "Serua", "officialName": "Serua", "osmType": "relation", "osmId": 10989434, "wikidata": "Q12513870", "wikipedia": "id:Serua, Ciputat, Tangerang Selatan", "adminLevel": 7 }, "bbox": [106.6985178, -6.3260037, 106.7230551, -6.3027622], "geometry": { "type": "Polygon", "coordinates": [[[106.6985178, -6.3055746], [106.6986437, -6.3057088], [106.6987279, -6.305867], [106.6989082, -6.3061595], [106.6989414, -6.3062372], [106.6990014, -6.3063267], [106.6990496, -6.3064222], [106.6990498, -6.306494], [106.6990232, -6.3065898], [106.6990116, -6.3066885], [106.698979, -6.3067933], [106.6989614, -6.306889], [106.6989407, -6.3069669], [106.698947, -6.3070536], [106.698995, -6.3071132], [106.6990728, -6.3071369], [106.6992402, -6.3071393], [106.699306, -6.3071451], [106.6993778, -6.3071837], [106.6994526, -6.3071955], [106.6995422, -6.3071712], [106.6997036, -6.3071707], [106.6998113, -6.3071973], [106.6999427, -6.3071849], [106.7000383, -6.3071696], [106.7001906, -6.3071183], [106.7002561, -6.3070553], [106.7003487, -6.3070131], [106.7004174, -6.3070248], [106.7004743, -6.3070546], [106.7005163, -6.3071053], [106.7005255, -6.3071591], [106.7005107, -6.3072159], [106.700478, -6.3072609], [106.7004154, -6.3073179], [106.7003349, -6.307369], [106.7001679, -6.3074892], [106.7000665, -6.3075493], [106.699989, -6.3076154], [106.6999473, -6.3076753], [106.6999415, -6.3077411], [106.6999447, -6.3078039], [106.6999988, -6.3078845], [106.700068, -6.3079379], [106.7002097, -6.3079968], [106.700359, -6.3080384], [106.7004988, -6.3080667], [106.7006328, -6.3080988], [106.7007399, -6.3080927], [106.7008545, -6.3080578], [106.7009633, -6.3079733], [106.7011024, -6.307857], [106.7011634, -6.3077975], [106.7012319, -6.3076977], [106.701291, -6.3076287], [106.7013616, -6.3075653], [106.7014456, -6.3075324], [106.7015222, -6.3075341], [106.7015794, -6.3075482], [106.7017073, -6.307633], [106.7018979, -6.307797], [106.7020043, -6.3078541], [106.7021072, -6.307892], [106.7022077, -6.3079132], [106.7022507, -6.3079059], [106.7023604, -6.3078099], [106.7024487, -6.3077545], [106.7024892, -6.3076946], [106.7025344, -6.307637], [106.7026107, -6.3075602], [106.7026942, -6.3075217], [106.7027659, -6.3074951], [106.7028519, -6.3074901], [106.7029309, -6.3075137], [106.7030338, -6.3075301], [106.7031966, -6.3075918], [106.7032468, -6.3075964], [106.7034454, -6.3076364], [106.7035365, -6.3077055], [106.7035917, -6.3077795], [106.7036254, -6.3078488], [106.7036138, -6.3079373], [106.7035518, -6.3079902], [106.7034065, -6.3081581], [106.7033851, -6.3081965], [106.7033757, -6.3082515], [106.7033735, -6.3083209], [106.7033501, -6.3084789], [106.703336, -6.3085459], [106.7033171, -6.3086249], [106.7032723, -6.3086861], [106.7032964, -6.308782], [106.7033853, -6.3089786], [106.7034428, -6.3090004], [106.7034921, -6.3090124], [106.7035126, -6.3090083], [106.703533, -6.3090299], [106.7038423, -6.3088467], [106.7039232, -6.3088324], [106.7040565, -6.3088253], [106.7041564, -6.3088562], [106.7042659, -6.3089585], [106.7043325, -6.3090703], [106.7043991, -6.3091608], [106.7044895, -6.3093226], [106.7045324, -6.3096176], [106.7045728, -6.3097651], [106.7046299, -6.3098175], [106.7048512, -6.3099793], [106.7049297, -6.3099864], [106.7050225, -6.309965], [106.7051034, -6.3099103], [106.7052129, -6.3098794], [106.7053522, -6.3098593], [106.7054818, -6.309996], [106.7055698, -6.3101102], [106.7055936, -6.3101839], [106.7055746, -6.3103386], [106.7054056, -6.3107003], [106.7053176, -6.3107407], [106.7051843, -6.3107598], [106.7047417, -6.3107621], [106.7046513, -6.3108073], [106.7046751, -6.3114427], [106.7046731, -6.3115975], [106.7050117, -6.3115983], [106.7051192, -6.311565], [106.70517, -6.3115529], [106.7052627, -6.3115705], [106.7053495, -6.3116091], [106.7054633, -6.3116775], [106.7055682, -6.3117789], [106.7056582, -6.3118832], [106.7057781, -6.3119905], [106.7058712, -6.3121248], [106.7058746, -6.3122474], [106.7058599, -6.3123162], [106.7058453, -6.3124209], [106.7058098, -6.3125377], [106.7057772, -6.3126155], [106.7055776, -6.3128106], [106.7054821, -6.3128677], [106.7054076, -6.3129367], [106.705375, -6.3130176], [106.7053218, -6.3132002], [106.7053372, -6.3133407], [106.7054036, -6.3135229], [106.7054576, -6.3136095], [106.7054939, -6.3137379], [106.7055362, -6.3138664], [106.7055665, -6.3139859], [106.7055965, -6.3140337], [106.7056087, -6.3140874], [106.7055819, -6.3141324], [106.7055521, -6.3141714], [106.7055642, -6.3142072], [106.7056002, -6.314246], [106.705508, -6.3143988], [106.7054724, -6.3144707], [106.7055145, -6.3145363], [106.7054879, -6.3146351], [106.705497, -6.314671], [106.7055215, -6.3148533], [106.705519, -6.3150058], [106.7054668, -6.3154845], [106.705465, -6.3156299], [106.7054633, -6.3157642], [106.7054581, -6.3161888], [106.7054573, -6.3162531], [106.7054847, -6.3163876], [106.7056345, -6.3165127], [106.706018, -6.3167985], [106.7060128, -6.3168357], [106.7059197, -6.3168982], [106.7058386, -6.3169368], [106.7057717, -6.3169645], [106.7057065, -6.3169877], [106.7056459, -6.3169867], [106.7056295, -6.3169709], [106.7055923, -6.3169292], [106.7055455, -6.3168779], [106.7055263, -6.3168564], [106.7054879, -6.3168386], [106.7054604, -6.3168351], [106.7054222, -6.3168496], [106.7053781, -6.3168797], [106.7053424, -6.3169216], [106.7053279, -6.3170486], [106.7053552, -6.3171771], [106.7054124, -6.3173026], [106.7055115, -6.3174398], [106.7057666, -6.317744], [106.7058418, -6.3179142], [106.7058784, -6.3181264], [106.7058796, -6.3181682], [106.7058596, -6.3182883], [106.705814, -6.3184671], [106.7057289, -6.3185754], [106.7057218, -6.3185845], [106.7057173, -6.3185853], [106.7056648, -6.3186206], [106.7055722, -6.3186478], [106.7054472, -6.3186919], [106.7054435, -6.3186968], [106.7054346, -6.3187051], [106.7053814, -6.318774], [106.705328, -6.3189088], [106.7052691, -6.3191631], [106.7052193, -6.3193318], [106.7052011, -6.3193936], [106.7051131, -6.3195571], [106.705106, -6.3195704], [106.7049752, -6.3197832], [106.7048649, -6.3198702], [106.7047277, -6.3199724], [106.7045096, -6.3199761], [106.7043538, -6.3198899], [106.704276, -6.3198542], [106.7042252, -6.3198454], [106.7041743, -6.3198366], [106.7040906, -6.319813], [106.7040068, -6.3197893], [106.7039021, -6.3197687], [106.7038184, -6.31976], [106.7037407, -6.3197752], [106.7037259, -6.3197854], [106.7037031, -6.319801], [106.7036662, -6.3198263], [106.7036276, -6.3199251], [106.7036399, -6.3200268], [106.7036731, -6.3201194], [106.7038788, -6.3204796], [106.7038884, -6.3204878], [106.7038865, -6.3204932], [106.7039407, -6.320588], [106.7039366, -6.3205933], [106.7037131, -6.3208868], [106.7036073, -6.3210257], [106.7035957, -6.3211215], [106.7035572, -6.3212322], [106.7034918, -6.3213401], [106.7034235, -6.3214659], [106.7033521, -6.3215679], [106.7032658, -6.3216818], [106.7032122, -6.3217717], [106.7031139, -6.3218587], [106.7029975, -6.3219189], [106.7029807, -6.3219335], [106.7029605, -6.321951], [106.7028902, -6.322012], [106.7027499, -6.3220588], [106.7026842, -6.3220829], [106.7026516, -6.3221488], [106.7025862, -6.3222567], [106.7025507, -6.3223675], [106.7025123, -6.3225261], [106.7024589, -6.3226369], [106.7024113, -6.3227238], [106.7023608, -6.3227987], [106.7023292, -6.322821], [106.7023011, -6.3228408], [106.7022444, -6.3228559], [106.7021786, -6.3228472], [106.7020682, -6.3229044], [106.7020439, -6.3229548], [106.7020372, -6.3229687], [106.7020224, -6.3229993], [106.7020148, -6.3230152], [106.7020001, -6.32309], [106.7020164, -6.3231306], [106.7020302, -6.3231647], [106.7020273, -6.3232118], [106.7020245, -6.3232574], [106.702004, -6.3233681], [106.7019774, -6.3234729], [106.7018791, -6.3235689], [106.7018731, -6.3235783], [106.7018374, -6.3236348], [106.7017928, -6.3236798], [106.7017929, -6.3237277], [106.7017931, -6.3237736], [106.7017931, -6.3237784], [106.7017931, -6.3237825], [106.7017931, -6.3237964], [106.7017815, -6.3238832], [106.7017838, -6.3238898], [106.7018003, -6.3239374], [106.7018116, -6.3239698], [106.7018485, -6.3239918], [106.7018865, -6.3240144], [106.7019733, -6.32405], [106.7020929, -6.3240497], [106.7022244, -6.3240462], [106.702332, -6.3240429], [106.7024575, -6.3240395], [106.7025232, -6.3240333], [106.702607, -6.3240599], [106.7026818, -6.3240806], [106.7027864, -6.3240803], [106.7029178, -6.3240499], [106.7029506, -6.32404], [106.7030022, -6.3240243], [106.7030373, -6.3240137], [106.703073, -6.3239777], [106.7031656, -6.3239714], [106.7032135, -6.3239832], [106.7032644, -6.3240189], [106.7033512, -6.3240425], [106.703459, -6.324099], [106.7035428, -6.3241526], [106.7036059, -6.3242271], [106.7036749, -6.3243226], [106.7036969, -6.3243662], [106.7037096, -6.3243915], [106.7037321, -6.324436], [106.7038253, -6.3246002], [106.7038461, -6.3246456], [106.7038703, -6.3246985], [106.7038704, -6.3246988], [106.7038939, -6.3247937], [106.7038053, -6.3253223], [106.7037839, -6.3255569], [106.7038114, -6.3260037], [106.7040122, -6.325659], [106.7040461, -6.3255797], [106.7041427, -6.3254138], [106.7048235, -6.3248498], [106.70492, -6.3247338], [106.705016, -6.3245781], [106.7053804, -6.3235555], [106.7054357, -6.3234446], [106.7055032, -6.3233515], [106.7056004, -6.3232747], [106.7058035, -6.3232604], [106.7059248, -6.3230522], [106.7062845, -6.3229248], [106.7064895, -6.3230953], [106.7065868, -6.3231766], [106.7066741, -6.3232441], [106.7069042, -6.3231057], [106.7069639, -6.3230909], [106.7070249, -6.3230829], [106.7070864, -6.3230816], [106.7071477, -6.3230871], [106.707208, -6.3230993], [106.7072666, -6.3231181], [106.7073228, -6.3231432], [106.7078494, -6.3233209], [106.7079361, -6.3233445], [106.7080239, -6.3233632], [106.7081126, -6.3233769], [106.7087379, -6.323428], [106.7088832, -6.3234398], [106.7091582, -6.3234455], [106.7091923, -6.3235541], [106.7094101, -6.3235621], [106.709435, -6.3233868], [106.7095957, -6.3234012], [106.7096918, -6.3233591], [106.7098108, -6.3232084], [106.7100324, -6.3233364], [106.710113, -6.3233192], [106.7108233, -6.3232571], [106.7112207, -6.3232474], [106.7112448, -6.3233284], [106.711252, -6.3233728], [106.7112788, -6.3234668], [106.7112764, -6.3235228], [106.711268, -6.3235815], [106.711278, -6.3236173], [106.711318, -6.3236488], [106.7114138, -6.3237189], [106.7114295, -6.3237546], [106.7114311, -6.3238062], [106.7114177, -6.3239957], [106.711413, -6.3240145], [106.7114005, -6.3242262], [106.7113045, -6.3242967], [106.7113076, -6.3243548], [106.7113155, -6.3244306], [106.7113897, -6.3244677], [106.7114889, -6.3244798], [106.711633, -6.3244725], [106.7118084, -6.3244452], [106.7119032, -6.3244421], [106.7121696, -6.3245259], [106.7124902, -6.3246931], [106.7126758, -6.3247431], [106.7130491, -6.3249003], [106.7131833, -6.3249689], [106.7132176, -6.3250218], [106.7133132, -6.3251044], [106.7134031, -6.3251501], [106.7135973, -6.3252301], [106.7137058, -6.3252701], [106.7138171, -6.325313], [106.7139405, -6.3253344], [106.7139631, -6.3252536], [106.7140314, -6.3249832], [106.7141275, -6.324518], [106.7141556, -6.3243865], [106.7151719, -6.3246191], [106.7155182, -6.3246856], [106.7169074, -6.3249805], [106.7178799, -6.3251897], [106.7178864, -6.3251211], [106.717935, -6.3251319], [106.7179473, -6.3250888], [106.7192131, -6.325351], [106.7195889, -6.3254081], [106.7195924, -6.3253375], [106.7197253, -6.3252351], [106.7199272, -6.3252147], [106.7201481, -6.3252364], [106.7203921, -6.3253713], [106.7211049, -6.3255364], [106.7214877, -6.3254816], [106.7219974, -6.3254196], [106.7230551, -6.3252127], [106.7230208, -6.3251716], [106.7230098, -6.3250521], [106.7229741, -6.3246642], [106.7228312, -6.3243841], [106.7222655, -6.3238065], [106.7217479, -6.3233731], [106.7217248, -6.3233538], [106.7216725, -6.3233407], [106.721278, -6.3232537], [106.7212138, -6.3232287], [106.7211614, -6.3231786], [106.7211185, -6.3230761], [106.721091, -6.322908], [106.7210202, -6.3220946], [106.7209905, -6.3220336], [106.7207276, -6.3217119], [106.7206206, -6.3215647], [106.7205379, -6.3214307], [106.720507, -6.3213218], [106.7204691, -6.3211769], [106.7204764, -6.320881], [106.7205221, -6.3204555], [106.7205084, -6.320026], [106.7205443, -6.3198471], [106.7205723, -6.3197079], [106.7204923, -6.3196551], [106.7203162, -6.3195963], [106.7202008, -6.3195699], [106.7201782, -6.3195219], [106.7202345, -6.3192397], [106.7202551, -6.3190463], [106.7202338, -6.3189922], [106.7201372, -6.3187808], [106.7200921, -6.3187472], [106.7200005, -6.3186763], [106.7199602, -6.3186138], [106.7197587, -6.3182196], [106.7197397, -6.3181631], [106.7197619, -6.3172201], [106.7200211, -6.3172581], [106.7202996, -6.3173009], [106.7205138, -6.3173615], [106.7206459, -6.3173829], [106.7207603, -6.3173605], [106.7208909, -6.317282], [106.7209145, -6.3172664], [106.7213143, -6.3169148], [106.7213301, -6.3168904], [106.7213791, -6.316778], [106.7214044, -6.3162027], [106.7214377, -6.3157903], [106.7214601, -6.3156328], [106.7214678, -6.3156291], [106.7214766, -6.3155203], [106.7214815, -6.3154905], [106.7214816, -6.31549], [106.7216032, -6.3147495], [106.721766, -6.3141006], [106.7217803, -6.3139953], [106.72185, -6.3134807], [106.7218214, -6.3132426], [106.7218076, -6.313128], [106.7218009, -6.3130718], [106.7218051, -6.3130568], [106.7218045, -6.3130538], [106.7218094, -6.3130414], [106.7218135, -6.3130266], [106.7218327, -6.3129837], [106.721858, -6.3129442], [106.7218888, -6.3129088], [106.7222013, -6.3126757], [106.7223003, -6.3125914], [106.7223086, -6.3125844], [106.7223153, -6.3125757], [106.7224133, -6.3124477], [106.7224391, -6.312404], [106.7224537, -6.3123708], [106.7224564, -6.3123647], [106.7224595, -6.3123576], [106.7224603, -6.312355], [106.7224605, -6.3123543], [106.7224623, -6.3123484], [106.7224741, -6.3123089], [106.7224777, -6.3122884], [106.7224828, -6.3122589], [106.7224853, -6.3122082], [106.7224817, -6.3121576], [106.722472, -6.3121078], [106.7224066, -6.3118759], [106.7223486, -6.3116824], [106.7222203, -6.3110421], [106.7222068, -6.3110358], [106.7221659, -6.3110103], [106.7221436, -6.3109922], [106.7221285, -6.3109799], [106.7215354, -6.3105907], [106.7211041, -6.3103158], [106.7207737, -6.3101985], [106.7204818, -6.3100489], [106.7201523, -6.30988], [106.7197324, -6.3096648], [106.7196836, -6.3096398], [106.7196376, -6.3096098], [106.7195948, -6.3095753], [106.7195559, -6.3095366], [106.7195211, -6.3094941], [106.7194909, -6.3094483], [106.7194655, -6.3093995], [106.719333, -6.309089], [106.7193261, -6.3090706], [106.7193013, -6.3090053], [106.7191883, -6.3087067], [106.7190919, -6.3084887], [106.7190425, -6.3083921], [106.718999, -6.3082927], [106.7189617, -6.3081908], [106.7189306, -6.3080869], [106.7189059, -6.3079812], [106.7188877, -6.3078743], [106.7188761, -6.3077664], [106.718871, -6.307658], [106.7188654, -6.3075407], [106.7188529, -6.307424], [106.7188448, -6.3073758], [106.7188334, -6.3073082], [106.7188071, -6.3071938], [106.718774, -6.3070811], [106.7187547, -6.3070274], [106.7187423, -6.3069931], [106.7187296, -6.3069871], [106.7187014, -6.3068284], [106.7186735, -6.3067172], [106.7186109, -6.3062936], [106.7186071, -6.3060716], [106.7186034, -6.3058496], [106.7186155, -6.3053248], [106.7186332, -6.3051937], [106.7186655, -6.3051325], [106.7186863, -6.3050597], [106.7187002, -6.3049561], [106.7186959, -6.3049118], [106.7186945, -6.3048969], [106.7186911, -6.3048617], [106.7186574, -6.304795], [106.7185698, -6.3046615], [106.7184262, -6.3044833], [106.7182519, -6.3039058], [106.7180115, -6.3031527], [106.717885, -6.3027622], [106.717374, -6.3030618], [106.7163704, -6.3036682], [106.7161449, -6.3038354], [106.7161442, -6.3038358], [106.7156027, -6.3043936], [106.7152219, -6.3049332], [106.7149806, -6.3052283], [106.7149774, -6.3052322], [106.7145989, -6.3055126], [106.7139643, -6.3056775], [106.7128307, -6.3055879], [106.7121358, -6.3055345], [106.7118525, -6.3054613], [106.7094527, -6.3054129], [106.707502, -6.3053008], [106.7063058, -6.305201], [106.7059932, -6.3051998], [106.7055968, -6.305166], [106.7054254, -6.3051731], [106.7052371, -6.3051374], [106.7051128, -6.3050146], [106.7044799, -6.3043762], [106.7038694, -6.3038617], [106.7037798, -6.3037755], [106.7032449, -6.3037997], [106.7021606, -6.3038508], [106.7015415, -6.3037917], [106.6997712, -6.3036834], [106.6995871, -6.303672], [106.6986469, -6.303614], [106.6986971, -6.3037319], [106.6986883, -6.3037977], [106.6986496, -6.3038427], [106.6986319, -6.3039115], [106.6986809, -6.3042852], [106.6987053, -6.3044316], [106.6987821, -6.3045514], [106.6989543, -6.304697], [106.6989844, -6.3047716], [106.6989996, -6.3048493], [106.6989879, -6.3049301], [106.6989434, -6.305017], [106.6988839, -6.3051069], [106.6987616, -6.305191], [106.6986542, -6.3052392], [106.6985676, -6.3052874], [106.6985291, -6.3053682], [106.6985204, -6.305458], [106.6985178, -6.3055746]]] } }, { "type": "Feature", "properties": { "level": "kelurahan", "name": "Serua Indah", "officialName": "Serua Indah", "osmType": "relation", "osmId": 10989448, "wikidata": "Q12513871", "wikipedia": "id:Serua Indah, Ciputat, Tangerang Selatan", "adminLevel": 7 }, "bbox": [106.7186034, -6.3252127, 106.7364369, -6.3051937], "geometry": { "type": "Polygon", "coordinates": [[[106.7186034, -6.3058496], [106.7186071, -6.3060716], [106.7186109, -6.3062936], [106.7186735, -6.3067172], [106.7187014, -6.3068284], [106.7187296, -6.3069871], [106.7187423, -6.3069931], [106.7187547, -6.3070274], [106.718774, -6.3070811], [106.7188071, -6.3071938], [106.7188334, -6.3073082], [106.7188448, -6.3073758], [106.7188529, -6.307424], [106.7188654, -6.3075407], [106.718871, -6.307658], [106.7188761, -6.3077664], [106.7188877, -6.3078743], [106.7189059, -6.3079812], [106.7189306, -6.3080869], [106.7189617, -6.3081908], [106.718999, -6.3082927], [106.7190425, -6.3083921], [106.7190919, -6.3084887], [106.7191883, -6.3087067], [106.7193013, -6.3090053], [106.7193261, -6.3090706], [106.719333, -6.309089], [106.7194655, -6.3093995], [106.7194909, -6.3094483], [106.7195211, -6.3094941], [106.7195559, -6.3095366], [106.7195948, -6.3095753], [106.7196376, -6.3096098], [106.7196836, -6.3096398], [106.7197324, -6.3096648], [106.7201523, -6.30988], [106.7204818, -6.3100489], [106.7207737, -6.3101985], [106.7211041, -6.3103158], [106.7215354, -6.3105907], [106.7221285, -6.3109799], [106.7221436, -6.3109922], [106.7221659, -6.3110103], [106.7222068, -6.3110358], [106.7222203, -6.3110421], [106.7223486, -6.3116824], [106.7224066, -6.3118759], [106.722472, -6.3121078], [106.7224817, -6.3121576], [106.7224853, -6.3122082], [106.7224828, -6.3122589], [106.7224777, -6.3122884], [106.7224741, -6.3123089], [106.7224623, -6.3123484], [106.7224605, -6.3123543], [106.7224603, -6.312355], [106.7224595, -6.3123576], [106.7224564, -6.3123647], [106.7224537, -6.3123708], [106.7224391, -6.312404], [106.7224133, -6.3124477], [106.7223153, -6.3125757], [106.7223086, -6.3125844], [106.7223003, -6.3125914], [106.7222013, -6.3126757], [106.7218888, -6.3129088], [106.721858, -6.3129442], [106.7218327, -6.3129837], [106.7218135, -6.3130266], [106.7218094, -6.3130414], [106.7218045, -6.3130538], [106.7218051, -6.3130568], [106.7218009, -6.3130718], [106.7218076, -6.313128], [106.7218214, -6.3132426], [106.72185, -6.3134807], [106.7217803, -6.3139953], [106.721766, -6.3141006], [106.7216032, -6.3147495], [106.7214816, -6.31549], [106.7214815, -6.3154905], [106.7214766, -6.3155203], [106.7214678, -6.3156291], [106.7214601, -6.3156328], [106.7214377, -6.3157903], [106.7214044, -6.3162027], [106.7213791, -6.316778], [106.7213301, -6.3168904], [106.7213143, -6.3169148], [106.7209145, -6.3172664], [106.7208909, -6.317282], [106.7207603, -6.3173605], [106.7206459, -6.3173829], [106.7205138, -6.3173615], [106.7202996, -6.3173009], [106.7200211, -6.3172581], [106.7197619, -6.3172201], [106.7197397, -6.3181631], [106.7197587, -6.3182196], [106.7199602, -6.3186138], [106.7200005, -6.3186763], [106.7200921, -6.3187472], [106.7201372, -6.3187808], [106.7202338, -6.3189922], [106.7202551, -6.3190463], [106.7202345, -6.3192397], [106.7201782, -6.3195219], [106.7202008, -6.3195699], [106.7203162, -6.3195963], [106.7204923, -6.3196551], [106.7205723, -6.3197079], [106.7205443, -6.3198471], [106.7205084, -6.320026], [106.7205221, -6.3204555], [106.7204764, -6.320881], [106.7204691, -6.3211769], [106.720507, -6.3213218], [106.7205379, -6.3214307], [106.7206206, -6.3215647], [106.7207276, -6.3217119], [106.7209905, -6.3220336], [106.7210202, -6.3220946], [106.721091, -6.322908], [106.7211185, -6.3230761], [106.7211614, -6.3231786], [106.7212138, -6.3232287], [106.721278, -6.3232537], [106.7216725, -6.3233407], [106.7217248, -6.3233538], [106.7217479, -6.3233731], [106.7222655, -6.3238065], [106.7228312, -6.3243841], [106.7229741, -6.3246642], [106.7230098, -6.3250521], [106.7230208, -6.3251716], [106.7230551, -6.3252127], [106.7236482, -6.3249673], [106.7237029, -6.3249428], [106.7243795, -6.3246401], [106.7253835, -6.324002], [106.7257083, -6.3238293], [106.7258752, -6.3237809], [106.7259701, -6.3237858], [106.7261381, -6.3238166], [106.7264, -6.3238704], [106.7264979, -6.3237139], [106.7265469, -6.3236005], [106.7271396, -6.3235404], [106.7281882, -6.323588], [106.7290599, -6.3234823], [106.7292599, -6.3234408], [106.7294199, -6.3233191], [106.7296757, -6.3233458], [106.7302584, -6.3233861], [106.7303881, -6.3233766], [106.7303457, -6.322932], [106.7303784, -6.3226223], [106.7303995, -6.3224942], [106.7303425, -6.3224062], [106.7303426, -6.3223431], [106.7303906, -6.3220161], [106.7305093, -6.3215341], [106.7308757, -6.3207953], [106.73107, -6.3206728], [106.7312608, -6.3203204], [106.7314343, -6.3201289], [106.7314572, -6.3200235], [106.731387, -6.3198605], [106.7313529, -6.3197877], [106.7313, -6.3194291], [106.7312906, -6.3193601], [106.7312888, -6.3193121], [106.731325, -6.3192585], [106.7313726, -6.3192163], [106.7314411, -6.3191665], [106.7315409, -6.3191504], [106.7318266, -6.3190804], [106.7319284, -6.3190328], [106.732235, -6.3190182], [106.7327884, -6.3190066], [106.7331075, -6.3189159], [106.7331721, -6.3188891], [106.7332461, -6.3188181], [106.733288, -6.3188066], [106.7333677, -6.3188078], [106.7335559, -6.3188105], [106.7336017, -6.3187897], [106.7337668, -6.3187146], [106.7338591, -6.3187023], [106.7340169, -6.3187049], [106.7341787, -6.3187572], [106.7342191, -6.3187358], [106.7342704, -6.3186438], [106.7343007, -6.3183964], [106.734312, -6.3182909], [106.7343538, -6.3182468], [106.734435, -6.318237], [106.7346855, -6.3182378], [106.7347175, -6.3182379], [106.7351243, -6.3182392], [106.7359126, -6.3182483], [106.7361992, -6.3182647], [106.7362843, -6.3182696], [106.7362877, -6.3182565], [106.7363049, -6.3182567], [106.7363044, -6.3182248], [106.7363102, -6.3181839], [106.7363454, -6.317898], [106.73638, -6.3177008], [106.7364115, -6.3175031], [106.7364183, -6.3174396], [106.7364267, -6.3173621], [106.7364295, -6.3173465], [106.7364287, -6.3173433], [106.7364369, -6.317267], [106.7363988, -6.3172453], [106.7363528, -6.3172118], [106.7363107, -6.3171734], [106.7362732, -6.3171306], [106.7362406, -6.3170839], [106.7362053, -6.3170335], [106.7361273, -6.316922], [106.7360929, -6.3168727], [106.7359489, -6.3167368], [106.7356542, -6.3165512], [106.7355163, -6.3164363], [106.7353881, -6.3163296], [106.7351506, -6.3161186], [106.7350287, -6.3159716], [106.7349814, -6.3159147], [106.7348999, -6.3157604], [106.7348659, -6.3156961], [106.7347069, -6.3153571], [106.7346961, -6.3153342], [106.7346021, -6.3151013], [106.7345405, -6.3149077], [106.7345364, -6.3148812], [106.7345278, -6.3148247], [106.7345085, -6.314743], [106.7344828, -6.314663], [106.7344508, -6.3145854], [106.7344127, -6.3145106], [106.7343687, -6.314439], [106.7343192, -6.3143712], [106.7343168, -6.3143685], [106.7342644, -6.3143076], [106.7342047, -6.3142485], [106.7341067, -6.3141604], [106.7338666, -6.3139446], [106.7334819, -6.3136911], [106.7333954, -6.3136463], [106.7333123, -6.3135955], [106.7332665, -6.3135628], [106.7332329, -6.3135389], [106.7332031, -6.3135142], [106.7331578, -6.3134768], [106.7330873, -6.3134095], [106.7330217, -6.3133374], [106.7329887, -6.3132851], [106.7329508, -6.3132364], [106.7329084, -6.3131914], [106.7328618, -6.3131509], [106.7328115, -6.313115], [106.732758, -6.3130841], [106.7327018, -6.3130586], [106.7326434, -6.3130386], [106.7325833, -6.3130244], [106.7325221, -6.3130161], [106.7323859, -6.3130014], [106.7323806, -6.3129886], [106.7324873, -6.3118889], [106.7324458, -6.3117068], [106.732465, -6.311392], [106.7322091, -6.3113362], [106.7321574, -6.3112403], [106.7321633, -6.3109154], [106.7320236, -6.3108129], [106.7318923, -6.3107454], [106.731841, -6.3106062], [106.7316904, -6.3102456], [106.7316936, -6.3097565], [106.7317875, -6.308869], [106.7318357, -6.3085774], [106.7319146, -6.3080508], [106.7319839, -6.3075963], [106.732008, -6.3073256], [106.7319113, -6.3071065], [106.7319977, -6.3070116], [106.7321483, -6.3069206], [106.732077, -6.3066011], [106.7320504, -6.306271], [106.7320449, -6.3062467], [106.7322896, -6.3062259], [106.7323025, -6.3062202], [106.7322462, -6.3056413], [106.7302304, -6.3058484], [106.7284534, -6.3060274], [106.7278509, -6.3060971], [106.7264299, -6.3060284], [106.7246694, -6.3059201], [106.7241911, -6.3058845], [106.7230048, -6.3056532], [106.7219541, -6.3054581], [106.7199715, -6.3053269], [106.718673, -6.3052367], [106.7186332, -6.3051937], [106.7186155, -6.3053248], [106.7186034, -6.3058496]]] } }] };

// src/utils/ciputatGeo.ts
var SERVICE_AREA_OUTSIDE_MESSAGE = "Lokasi yang Anda pilih berada di luar wilayah layanan CiGap. Silakan pilih titik kejadian di Kecamatan Ciputat.";
var SERVICE_AREA_BOUNDARY_MESSAGE = "Titik kejadian berada sangat dekat dengan batas administratif Kecamatan Ciputat. Mohon pastikan lokasi masih termasuk wilayah Kecamatan Ciputat sebelum mengirim laporan.";
var BOUNDARY_TOLERANCE_METERS = 35;
var VISUAL_BUFFER_RATIO = 0.12;
var CIPUTAT_DISTRICT_FEATURE = CIPUTAT_ADMINISTRATIVE_GEOJSON.features.find(
  (f) => f.properties.level === "kecamatan"
) || CIPUTAT_ADMINISTRATIVE_GEOJSON.features[0];
var CIPUTAT_KELURAHAN_FEATURES = CIPUTAT_ADMINISTRATIVE_GEOJSON.features.filter(
  (f) => f.properties.level === "kelurahan"
);
var CIPUTAT_GEO_METADATA = CIPUTAT_ADMINISTRATIVE_GEOJSON.metadata;
function extractPolygonRings(geometry) {
  if (geometry.type === "Polygon") {
    return [geometry.coordinates];
  }
  return geometry.coordinates;
}
function computeFeatureBounds(feature) {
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
function computeRingCentroid(ring) {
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
      lng: Number((sumLng / Math.max(1, ring.length)).toFixed(6))
    };
  }
  return {
    lat: Number((cy / (3 * doubleArea)).toFixed(6)),
    lng: Number((cx / (3 * doubleArea)).toFixed(6))
  };
}
function computeFeatureCentroid(feature) {
  const polygons = extractPolygonRings(feature.geometry);
  const largestOuterRing = polygons[0]?.[0] || [];
  return computeRingCentroid(largestOuterRing);
}
var CIPUTAT_DISTRICT_BBOX = computeFeatureBounds(CIPUTAT_DISTRICT_FEATURE);
var CIPUTAT_DISTRICT_CENTER = computeFeatureCentroid(CIPUTAT_DISTRICT_FEATURE);
var CIPUTAT_MAP_MAX_BOUNDS = (() => {
  const latSpan = CIPUTAT_DISTRICT_BBOX.maxLat - CIPUTAT_DISTRICT_BBOX.minLat;
  const lngSpan = CIPUTAT_DISTRICT_BBOX.maxLng - CIPUTAT_DISTRICT_BBOX.minLng;
  const latBuffer = latSpan * VISUAL_BUFFER_RATIO;
  const lngBuffer = lngSpan * VISUAL_BUFFER_RATIO;
  return {
    minLat: Number((CIPUTAT_DISTRICT_BBOX.minLat - latBuffer).toFixed(6)),
    maxLat: Number((CIPUTAT_DISTRICT_BBOX.maxLat + latBuffer).toFixed(6)),
    minLng: Number((CIPUTAT_DISTRICT_BBOX.minLng - lngBuffer).toFixed(6)),
    maxLng: Number((CIPUTAT_DISTRICT_BBOX.maxLng + lngBuffer).toFixed(6))
  };
})();
var CIPUTAT_KELURAHAN_CENTROIDS = (() => {
  const map = {};
  for (const feature of CIPUTAT_KELURAHAN_FEATURES) {
    const name = feature.properties.name;
    map[name] = computeFeatureCentroid(feature);
  }
  return map;
})();
function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (pointOnSegment(lng, lat, xi, yi, xj, yj)) {
      return true;
    }
    const intersect = yi > lat !== yj > lat && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
function pointOnSegment(px, py, x1, y1, x2, y2) {
  const eps = 1e-10;
  const cross = (py - y1) * (x2 - x1) - (px - x1) * (y2 - y1);
  if (Math.abs(cross) > eps) return false;
  const dot = (px - x1) * (px - x2) + (py - y1) * (py - y2);
  return dot <= eps;
}
function pointInFeature(lng, lat, feature) {
  if (feature.bbox && feature.bbox.length === 4) {
    const [minLng, minLat, maxLng, maxLat] = feature.bbox;
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) {
      return false;
    }
  }
  for (const polygon of extractPolygonRings(feature.geometry)) {
    const outerRing = polygon[0];
    if (!outerRing || !pointInRing(lng, lat, outerRing)) continue;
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
function distancePointToSegmentMeters(lat, lng, lat1, lng1, lat2, lng2) {
  const metersPerDegLat = 111132.92;
  const metersPerDegLng = 111319.49 * Math.cos(lat * Math.PI / 180);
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
function distanceToFeatureBoundaryMeters(lat, lng, feature) {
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
function findNearestKelurahanByPolygon(lat, lng) {
  let closest = "Ciputat";
  let minDist = Infinity;
  for (const feature of CIPUTAT_KELURAHAN_FEATURES) {
    const name = feature.properties.name;
    const dist = distanceToFeatureBoundaryMeters(lat, lng, feature);
    if (dist < minDist) {
      minDist = dist;
      closest = name;
    }
  }
  return closest;
}
function detectKelurahanInPolygon(lat, lng) {
  for (const feature of CIPUTAT_KELURAHAN_FEATURES) {
    if (pointInFeature(lng, lat, feature)) {
      return feature.properties.name;
    }
  }
  return null;
}
function validateCiputatCoordinate(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      status: "outside",
      isInsideServiceArea: false,
      requiresBoundaryConfirmation: false,
      kelurahan: null,
      nearestKelurahan: "Ciputat",
      distanceToBoundaryMeters: Infinity,
      message: SERVICE_AREA_OUTSIDE_MESSAGE
    };
  }
  const matchedKelurahan = detectKelurahanInPolygon(lat, lng);
  if (matchedKelurahan) {
    const distToEdge = distanceToFeatureBoundaryMeters(lat, lng, CIPUTAT_DISTRICT_FEATURE);
    return {
      status: "inside",
      isInsideServiceArea: true,
      requiresBoundaryConfirmation: false,
      kelurahan: matchedKelurahan,
      nearestKelurahan: matchedKelurahan,
      distanceToBoundaryMeters: distToEdge,
      message: `Titik berada di dalam wilayah layanan CiGap \u2014 Kel. ${matchedKelurahan}, Kec. Ciputat.`
    };
  }
  const insideDistrict = pointInFeature(lng, lat, CIPUTAT_DISTRICT_FEATURE);
  const nearestKelurahan = findNearestKelurahanByPolygon(lat, lng);
  const distToDistrictBoundary = distanceToFeatureBoundaryMeters(
    lat,
    lng,
    CIPUTAT_DISTRICT_FEATURE
  );
  if (insideDistrict) {
    return {
      status: "inside",
      isInsideServiceArea: true,
      requiresBoundaryConfirmation: false,
      kelurahan: nearestKelurahan,
      nearestKelurahan,
      distanceToBoundaryMeters: distToDistrictBoundary,
      message: `Titik berada di dalam wilayah layanan CiGap \u2014 Kel. ${nearestKelurahan}, Kec. Ciputat.`
    };
  }
  if (distToDistrictBoundary <= BOUNDARY_TOLERANCE_METERS) {
    return {
      status: "boundary_needs_confirmation",
      isInsideServiceArea: true,
      requiresBoundaryConfirmation: true,
      kelurahan: nearestKelurahan,
      nearestKelurahan,
      distanceToBoundaryMeters: distToDistrictBoundary,
      message: `${SERVICE_AREA_BOUNDARY_MESSAGE} (\xB1${Math.round(distToDistrictBoundary)} m dari batas Kel. ${nearestKelurahan}).`
    };
  }
  return {
    status: "outside",
    isInsideServiceArea: false,
    requiresBoundaryConfirmation: false,
    kelurahan: null,
    nearestKelurahan,
    distanceToBoundaryMeters: distToDistrictBoundary,
    message: SERVICE_AREA_OUTSIDE_MESSAGE
  };
}
function isWithinBufferedMapBounds(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= CIPUTAT_MAP_MAX_BOUNDS.minLat && lat <= CIPUTAT_MAP_MAX_BOUNDS.maxLat && lng >= CIPUTAT_MAP_MAX_BOUNDS.minLng && lng <= CIPUTAT_MAP_MAX_BOUNDS.maxLng;
}

// src/utils/fakeReportVerifier.ts
var CIVIC_KEYWORDS = [
  "jalan",
  "rusak",
  "aspal",
  "lubang",
  "amblas",
  "paving",
  "lampu",
  "pju",
  "mati",
  "padam",
  "gelap",
  "tiang",
  "bohlam",
  "sampah",
  "bau",
  "tumpukan",
  "limbah",
  "liar",
  "plastik",
  "kotor",
  "drainase",
  "banjir",
  "genangan",
  "air",
  "got",
  "saluran",
  "mampet",
  "tersumbat",
  "gorong",
  "trotoar",
  "fasilitas",
  "tutup",
  "grating",
  "halte",
  "taman",
  "pagar",
  "kelurahan",
  "pelayanan",
  "antrean",
  "ktp",
  "kk",
  "loket",
  "petugas",
  "kantor"
];
var SPAM_PATTERNS = [
  /(.)\1{4,}/i,
  // 5 karakter berturut-turut sama (e.g. "aaaaaa", "zzzzzz")
  /^(test|testing|coba|cobaan|asdf|qwerty|12345|halo|hai|p|tes)\b/i,
  /\b(judi|slot|gacor|pinjol|promo|diskon|bokep|porno)\b/i
];
function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const phi1 = lat1 * Math.PI / 180;
  const phi2 = lat2 * Math.PI / 180;
  const deltaPhi = (lat2 - lat1) * Math.PI / 180;
  const deltaLambda = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) + Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
function verifyReportAuthenticity(input) {
  const reasons = [];
  let trustScore = 100;
  const hasValidCoords = Boolean(input.coordinates) && typeof input.coordinates.lat === "number" && Number.isFinite(input.coordinates.lat) && typeof input.coordinates.lng === "number" && Number.isFinite(input.coordinates.lng);
  const boundaryCheck = hasValidCoords ? validateCiputatCoordinate(input.coordinates.lat, input.coordinates.lng) : null;
  const isGpsInsideCiputat = Boolean(boundaryCheck?.isInsideServiceArea);
  if (!hasValidCoords) {
    reasons.push("Koordinat titik kejadian belum valid.");
  } else if (boundaryCheck?.status === "boundary_needs_confirmation") {
    reasons.push(
      `Titik kejadian berada sangat dekat dengan batas administratif Kecamatan Ciputat (\xB1${boundaryCheck.distanceToBoundaryMeters} m dari Kel. ${boundaryCheck.nearestKelurahan}) \u2014 perlu konfirmasi petugas.`
    );
  } else if (!isGpsInsideCiputat) {
    reasons.push(
      "Titik koordinat berada di luar batas wilayah layanan Kecamatan Ciputat (bukan indikator hoaks, perlu koreksi cakupan layanan)."
    );
  }
  let isPhotoTechnicallyValid = false;
  if (!input.photoUrl || input.photoUrl.trim() === "") {
    trustScore -= 30;
    reasons.push("Tidak ada foto bukti lapangan yang dilampirkan.");
  } else if (input.photoValidationStatus === "invalid") {
    trustScore -= 35;
    reasons.push("Berkas foto tidak lolos pemeriksaan teknis format/struktur file gambar.");
  } else if (input.photoValidationStatus === "needs_review") {
    isPhotoTechnicallyValid = true;
    trustScore -= 5;
    reasons.push("Foto valid secara teknis namun memerlukan pemeriksaan visual oleh petugas.");
  } else {
    isPhotoTechnicallyValid = true;
  }
  let antiSpamScore = 100;
  const combinedText = `${input.title} ${input.description}`.toLowerCase();
  if (input.title.trim().length < 8) {
    antiSpamScore -= 30;
    reasons.push("Judul laporan terlalu singkat (kurang dari 8 karakter).");
  }
  if (input.description.trim().length < 15) {
    antiSpamScore -= 20;
    reasons.push("Deskripsi kondisi lapangan kurang spesifik.");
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
    reasons.push("Terdeteksi pola kata acak/spam/tidak bermakna pada narasi laporan.");
  }
  const matchedKeywords = CIVIC_KEYWORDS.filter((kw) => combinedText.includes(kw));
  if (matchedKeywords.length === 0) {
    antiSpamScore -= 20;
    trustScore -= 15;
    reasons.push("Tidak ditemukan istilah fasilitas publik/kondisi lingkungan yang relevan.");
  }
  let duplicateRisk = "rendah";
  let duplicateReportId;
  if (input.duplicateAnalysis && input.duplicateAnalysis.candidates.length > 0) {
    const topCandidate = input.duplicateAnalysis.candidates[0];
    duplicateReportId = topCandidate.candidateReportId;
    if (input.duplicateAnalysis.overallRisk === "high") {
      duplicateRisk = "tinggi";
      trustScore -= 8;
      reasons.push(
        `Terdeteksi kandidat laporan serupa (#${topCandidate.candidateReportId}, ${topCandidate.distanceMeters} m, skor kemiripan ${topCandidate.similarityScore}/100) untuk ditinjau petugas tanpa penggabungan otomatis.`
      );
    } else if (input.duplicateAnalysis.overallRisk === "medium") {
      duplicateRisk = "sedang";
      reasons.push(
        `Ditemukan laporan berdekatan (#${topCandidate.candidateReportId}, ${topCandidate.distanceMeters} m) sebagai referensi petugas.`
      );
    }
  } else if (hasValidCoords && input.existingReports && input.existingReports.length > 0) {
    const nearbyReports = input.existingReports.filter((rep) => {
      if (rep.status === "ditolak" || rep.category !== input.category) return false;
      if (!rep.coordinates || typeof rep.coordinates.lat !== "number" || !Number.isFinite(rep.coordinates.lat) || typeof rep.coordinates.lng !== "number" || !Number.isFinite(rep.coordinates.lng)) {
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
      duplicateRisk = "tinggi";
      duplicateReportId = nearbyReports[0].id;
      trustScore -= 8;
      reasons.push(
        `Terdeteksi beberapa laporan kategori sama di radius <=250 m (#${nearbyReports[0].id}) untuk peninjauan petugas.`
      );
    } else if (nearbyReports.length === 1) {
      duplicateRisk = "sedang";
      duplicateReportId = nearbyReports[0].id;
    }
  }
  let contactVerified = false;
  if (input.isAnonymous) {
    contactVerified = true;
  } else {
    const emailVerified = input.reporterEmailVerified === true;
    const rawPhone = input.reporterPhone?.trim() ?? "";
    if (rawPhone) {
      const cleanPhone = rawPhone.replace(/[\s-]/g, "");
      const phoneRegex = /^(\+62|62|08)[1-9][0-9]{7,11}$/;
      if (phoneRegex.test(cleanPhone)) {
        contactVerified = true;
      } else {
        trustScore -= 10;
        reasons.push(
          "Format nomor telepon / WhatsApp pelapor tidak valid (bukan standar Indonesia)."
        );
      }
    } else if (!emailVerified) {
      trustScore -= 5;
    }
    if (emailVerified) {
      contactVerified = true;
    }
  }
  trustScore = Math.max(10, Math.min(100, trustScore));
  const isSuspectedFake = trustScore < 50;
  let verdict = "valid";
  if (trustScore >= 80) {
    verdict = "valid";
  } else if (trustScore >= 50) {
    verdict = "perlu_tinjauan";
  } else {
    verdict = "terindikasi_palsu";
  }
  return {
    trustScore,
    isSuspectedFake,
    verdict,
    reasons: reasons.length > 0 ? reasons : ["Semua parameter pemeriksaan teknis memenuhi standar CIGAP."],
    checks: {
      gpsRadiusValid: isGpsInsideCiputat,
      photoAuthenticity: isPhotoTechnicallyValid,
      antiSpamScore: Math.max(0, antiSpamScore),
      contactVerified,
      duplicateClusterRisk: duplicateRisk
    },
    duplicateClusterReportId: duplicateReportId
  };
}

// src/utils/rbac.ts
var STAFF_ROLE_LIST = [
  "SUPER_ADMIN",
  "ADMIN_POSKO",
  "VERIFIKATOR",
  "PETUGAS_LAPANGAN"
];
var STAFF_ROLE_DEFINITIONS = {
  SUPER_ADMIN: {
    role: "SUPER_ADMIN",
    label: "Super Admin",
    shortLabel: "Super Admin",
    description: "Akses penuh ke seluruh fitur operasional posko, data pelapor, manajemen akun petugas, role, audit aktivitas, dan pengaturan sistem.",
    badgeTone: "bg-indigo-600 text-white",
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
      canManageSettings: true
    },
    allowedSections: [
      "dashboard",
      "pengaduan_semua",
      "pengaduan_baru",
      "pengaduan_verifikasi",
      "pengaduan_karantina",
      "penanganan_disposisi",
      "penanganan_proses",
      "penanganan_menunggu",
      "penanganan_terlambat",
      "penanganan_selesai",
      "pelapor_daftar",
      "pelapor_riwayat",
      "peta",
      "statistik",
      "notifikasi",
      "admin_petugas",
      "admin_role",
      "admin_audit",
      "admin_pengaturan"
    ]
  },
  ADMIN_POSKO: {
    role: "ADMIN_POSKO",
    label: "Admin Posko",
    shortLabel: "Admin Posko",
    description: "Mengelola pengaduan warga, memverifikasi laporan, menentukan prioritas dan estimasi, menugaskan dinas/petugas lapangan, serta melihat data pelapor.",
    badgeTone: "bg-sky-700 text-white",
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
      canManageSettings: false
    },
    allowedSections: [
      "dashboard",
      "pengaduan_semua",
      "pengaduan_baru",
      "pengaduan_verifikasi",
      "pengaduan_karantina",
      "penanganan_disposisi",
      "penanganan_proses",
      "penanganan_menunggu",
      "penanganan_terlambat",
      "penanganan_selesai",
      "pelapor_daftar",
      "pelapor_riwayat",
      "peta",
      "statistik",
      "notifikasi"
    ]
  },
  VERIFIKATOR: {
    role: "VERIFIKATOR",
    label: "Verifikator",
    shortLabel: "Verifikator",
    description: "Memeriksa laporan baru, menilai kevalidan laporan bersama Trust Index, meloloskan ke antrean peninjauan, atau mengkarantina/menolak laporan tidak valid.",
    badgeTone: "bg-amber-600 text-white",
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
      canManageSettings: false
    },
    allowedSections: [
      "dashboard",
      "pengaduan_semua",
      "pengaduan_baru",
      "pengaduan_verifikasi",
      "pengaduan_karantina",
      "pelapor_daftar",
      "pelapor_riwayat",
      "peta",
      "notifikasi"
    ]
  },
  PETUGAS_LAPANGAN: {
    role: "PETUGAS_LAPANGAN",
    label: "Petugas Lapangan",
    shortLabel: "Lapangan",
    description: "Hanya mengakses pengaduan yang ditugaskan kepadanya, memperbarui progres penanganan di lokasi, mengunggah foto hasil, dan menandai laporan selesai.",
    badgeTone: "bg-emerald-600 text-white",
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
      canManageSettings: false
    },
    allowedSections: [
      "dashboard",
      "penanganan_disposisi",
      "penanganan_proses",
      "penanganan_menunggu",
      "penanganan_terlambat",
      "penanganan_selesai",
      "peta",
      "notifikasi"
    ]
  }
};
function hasStaffPermission(role, permission) {
  if (!role) return false;
  return Boolean(STAFF_ROLE_DEFINITIONS[role]?.permissions[permission]);
}
function maskPhoneNumber(rawPhone) {
  if (!rawPhone || typeof rawPhone !== "string") return null;
  const cleaned = rawPhone.replace(/\s+/g, "").trim();
  if (!cleaned) return null;
  const digits = cleaned.replace(/[^\d+]/g, "");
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

// server/contactPhone.ts
import crypto from "crypto";
var EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString("hex");
function getPhoneHashSecret() {
  const envSecret = process.env.OTP_HASH_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  return EPHEMERAL_DEV_SECRET;
}
function getContactEncryptionKey() {
  const raw = process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() || process.env.OTP_HASH_SECRET?.trim() || EPHEMERAL_DEV_SECRET;
  return crypto.createHash("sha256").update(`cigap-contact-v1:${raw}`, "utf8").digest();
}
function encryptContactPhone(plainPhone) {
  if (!plainPhone || typeof plainPhone !== "string") return void 0;
  const trimmed = plainPhone.trim();
  if (!trimmed) return void 0;
  if (trimmed.startsWith("enc:v1:")) return trimmed;
  const key = getContactEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}
function decryptContactPhone(stored) {
  if (!stored || typeof stored !== "string") return null;
  const trimmed = stored.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith("enc:v1:")) {
    return trimmed;
  }
  const parts = trimmed.split(":");
  if (parts.length !== 5 || !/^[0-9a-f]{24}$/i.test(parts[2]) || !/^[0-9a-f]{32}$/i.test(parts[3]) || !/^[0-9a-f]+$/i.test(parts[4]) || parts[4].length % 2 !== 0) {
    return null;
  }
  try {
    const iv = Buffer.from(parts[2], "hex");
    const tag = Buffer.from(parts[3], "hex");
    const ciphertext = Buffer.from(parts[4], "hex");
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;
    const key = getContactEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}
function normalizePhoneToE164(raw) {
  if (!raw || typeof raw !== "string") return null;
  const stripped = raw.replace(/[\s\-().]/g, "").trim();
  if (!stripped) return null;
  let digits = stripped;
  if (digits.startsWith("+")) {
    digits = digits.slice(1);
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith("0")) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith("8") && digits.length >= 9 && digits.length <= 13) {
    digits = `62${digits}`;
  }
  if (digits.length < 10 || digits.length > 15) return null;
  if (digits.startsWith("62") && (digits.length < 11 || digits.length > 15)) {
    return null;
  }
  return `+${digits}`;
}
function maskE164Phone(e164OrRaw) {
  if (!e164OrRaw) return "***";
  const normalized = normalizePhoneToE164(e164OrRaw) || e164OrRaw.trim();
  if (normalized.length <= 6) return "***";
  const prefix = normalized.slice(0, 6);
  const suffix = normalized.slice(-3);
  const hiddenLen = Math.max(3, normalized.length - prefix.length - suffix.length);
  return `${prefix}${"*".repeat(hiddenLen)}${suffix}`;
}
function hashNormalizedPhone(e164Phone) {
  return crypto.createHmac("sha256", getPhoneHashSecret()).update(`cigap-phone-e164:${e164Phone}`, "utf8").digest("hex");
}
function timingSafeHexEquals(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    const bufA = Buffer.from(a, "hex");
    const bufB = Buffer.from(b, "hex");
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

// server/emailOtp.ts
import crypto2 from "crypto";
import nodemailer from "nodemailer";

// server/runtimeEnv.ts
function isVercelRuntime(env = process.env) {
  const raw = (env.VERCEL || "").trim().toLowerCase();
  return Boolean(raw && raw !== "0" && raw !== "false");
}
function resolveDeploymentEnvironment(env = process.env) {
  const rawVercelEnv = (env.VERCEL_ENV || "").trim().toLowerCase();
  const onVercel = isVercelRuntime(env);
  if (rawVercelEnv === "production") return "production";
  if (rawVercelEnv === "preview") return "preview";
  if (rawVercelEnv === "development") return "development";
  if (onVercel) {
    return "unknown";
  }
  if (rawVercelEnv !== "") {
    return "unknown";
  }
  const rawNodeEnv = (env.NODE_ENV || "").trim().toLowerCase();
  return rawNodeEnv === "production" ? "production" : "development";
}
function isHardenedCloudRuntime(env = process.env) {
  const rawNodeEnv = (env.NODE_ENV || "").trim().toLowerCase();
  return rawNodeEnv === "production" || isVercelRuntime(env);
}
function getDeploymentEnvironmentDetails(env = process.env) {
  const onVercel = isVercelRuntime(env);
  const environment = resolveDeploymentEnvironment(env);
  const vercelEnv = (env.VERCEL_ENV || "").trim() || null;
  const nodeEnv = (env.NODE_ENV || "").trim() || null;
  const gitBranch = (env.VERCEL_GIT_COMMIT_REF || "").trim() || null;
  return {
    environment,
    isVercel: onVercel,
    isHardenedCloudRuntime: isHardenedCloudRuntime(env),
    vercelEnv,
    nodeEnv,
    gitBranch
  };
}

// server/emailOtp.ts
var EPHEMERAL_FALLBACK_SECRET = crypto2.randomBytes(32).toString("hex");
var ALLOWED_GMAIL_SMTP_HOST = "smtp.gmail.com";
var REQUIRED_GMAIL_SMTP_PORT = 465;
function isEmailOtpProductionRuntime() {
  return isHardenedCloudRuntime();
}
function getEmailOtpConfigValues() {
  const ttlSeconds = Math.min(
    900,
    Math.max(60, Number(process.env.EMAIL_OTP_TTL_SECONDS || process.env.OTP_TTL_SECONDS) || 300)
  );
  const resendCooldownSeconds = Math.min(
    300,
    Math.max(
      15,
      Number(
        process.env.EMAIL_OTP_RESEND_COOLDOWN_SECONDS || process.env.OTP_RESEND_COOLDOWN_SECONDS
      ) || 60
    )
  );
  const maxAttempts = Math.min(
    10,
    Math.max(3, Number(process.env.EMAIL_OTP_MAX_ATTEMPTS || process.env.OTP_MAX_ATTEMPTS) || 5)
  );
  const maxSendsPerWindow = Math.min(
    10,
    Math.max(
      1,
      Number(process.env.EMAIL_OTP_MAX_SENDS_PER_WINDOW || process.env.OTP_MAX_SENDS_PER_WINDOW) || 3
    )
  );
  const windowMs = 15 * 60 * 1e3;
  return {
    ttlSeconds,
    resendCooldownSeconds,
    maxAttempts,
    maxSendsPerWindow,
    ipMaxSendsPerWindow: Math.max(maxSendsPerWindow * 3, 10),
    ipMaxVerifyAttemptsPerWindow: Math.min(
      100,
      Math.max(5, Number(process.env.EMAIL_OTP_MAX_VERIFY_PER_IP) || 15)
    ),
    windowMs,
    grantTtlMs: 15 * 60 * 1e3
  };
}
function normalizeEmailAddress(raw) {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  const forbiddenCharacters = ["<", ">", "(", ")", ",", ";", ":", '"', "[", "]", "\\"];
  if (!email || email.length > 254 || /\s/.test(email) || forbiddenCharacters.some((character) => email.includes(character))) {
    return null;
  }
  const firstAt = email.indexOf("@");
  if (firstAt <= 0 || firstAt !== email.lastIndexOf("@")) return null;
  const local = email.slice(0, firstAt);
  const domain = email.slice(firstAt + 1);
  if (!local || local.length > 64 || !domain || domain.length > 253) return null;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
  const labels = domain.split(".");
  if (labels.length < 2) return null;
  if (labels.some(
    (label) => !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  )) {
    return null;
  }
  return email;
}
function normalizeGmailAppPassword(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, "");
}
function maskEmailAddress(raw) {
  const email = normalizeEmailAddress(raw);
  if (!email) return "***";
  const [local, domain] = email.split("@");
  const visible = local.length <= 2 ? local.slice(0, 1) : `${local.slice(0, 2)}`;
  return `${visible}***@${domain}`;
}
function getOtpHashSecret() {
  const configured = process.env.OTP_HASH_SECRET?.trim();
  if (configured && configured.length >= 32) return configured;
  return EPHEMERAL_FALLBACK_SECRET;
}
function getEmailEncryptionKey() {
  const configured = process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim() || process.env.OTP_HASH_SECRET?.trim() || EPHEMERAL_FALLBACK_SECRET;
  return crypto2.createHash("sha256").update(`cigap-email-encryption-v1:${configured}`, "utf8").digest();
}
function hashNormalizedEmail(normalizedEmail) {
  const email = normalizeEmailAddress(normalizedEmail);
  if (!email) throw new Error("Alamat email tidak valid untuk proses hashing.");
  return crypto2.createHmac("sha256", getOtpHashSecret()).update(`cigap-email-address-v1:${email}`, "utf8").digest("hex");
}
function encryptContactEmail(plainEmail) {
  if (typeof plainEmail === "string" && plainEmail.trim().startsWith("enc:v1:")) {
    return plainEmail.trim();
  }
  const email = normalizeEmailAddress(plainEmail);
  if (!email) return void 0;
  const iv = crypto2.randomBytes(12);
  const cipher = crypto2.createCipheriv("aes-256-gcm", getEmailEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(email, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}
function generateEmailOtpCode() {
  return String(crypto2.randomInt(0, 1e6)).padStart(6, "0");
}
function computeEmailOtpHmac(params) {
  const payload = [
    "cigap-email-otp-v1",
    params.challengeId,
    params.recipientHash,
    params.purpose,
    params.otpCode
  ].join(":");
  return crypto2.createHmac("sha256", getOtpHashSecret()).update(payload, "utf8").digest("hex");
}
function timingSafeEmailOtpHashEquals(candidate, expected) {
  if (typeof candidate !== "string" || typeof expected !== "string" || !/^[0-9a-f]{64}$/i.test(candidate) || !/^[0-9a-f]{64}$/i.test(expected)) {
    return false;
  }
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto2.timingSafeEqual(a, b);
}
function createSignedEmailVerificationGrant(params) {
  const payloadObject = {
    cid: params.challengeId,
    rh: params.recipientHash,
    pur: params.purpose,
    vat: params.verifiedAt,
    exp: params.expiresAtMs,
    n: crypto2.randomBytes(12).toString("hex")
  };
  const encodedPayload = Buffer.from(JSON.stringify(payloadObject), "utf8").toString("base64url");
  const signature = crypto2.createHmac("sha256", getOtpHashSecret()).update(`cigap-email-otp-grant-v1:${encodedPayload}`, "utf8").digest("base64url");
  const grantToken = `${encodedPayload}.${signature}`;
  return {
    grantToken,
    grantTokenHash: crypto2.createHash("sha256").update(grantToken, "utf8").digest("hex")
  };
}
function verifySignedEmailVerificationGrant(grantToken) {
  if (typeof grantToken !== "string" || !grantToken.trim()) return { valid: false };
  const parts = grantToken.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { valid: false };
  const [encodedPayload, providedSignature] = parts;
  const expectedSignature = crypto2.createHmac("sha256", getOtpHashSecret()).update(`cigap-email-otp-grant-v1:${encodedPayload}`, "utf8").digest("base64url");
  const provided = Buffer.from(providedSignature, "utf8");
  const expected = Buffer.from(expectedSignature, "utf8");
  if (provided.length !== expected.length || !crypto2.timingSafeEqual(provided, expected)) {
    return { valid: false };
  }
  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (typeof payload.cid !== "string" || !payload.cid || typeof payload.rh !== "string" || !/^[0-9a-f]{64}$/.test(payload.rh) || payload.pur !== "report_submission" && payload.pur !== "contact_verification" || typeof payload.vat !== "string" || typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || typeof payload.n !== "string" || !payload.n) {
      return { valid: false };
    }
    if (Date.now() > payload.exp) return { valid: false };
    return {
      valid: true,
      challengeId: payload.cid,
      recipientHash: payload.rh,
      purpose: payload.pur,
      verifiedAt: payload.vat,
      expiresAtMs: payload.exp,
      grantTokenHash: crypto2.createHash("sha256").update(grantToken.trim(), "utf8").digest("hex")
    };
  } catch {
    return { valid: false };
  }
}
function readGmailSmtpEnv() {
  const host = (process.env.GMAIL_SMTP_HOST || "").trim().toLowerCase();
  const portRaw = (process.env.GMAIL_SMTP_PORT || "").trim();
  const port = /^\d+$/.test(portRaw) ? Number(portRaw) : NaN;
  const secureRaw = (process.env.GMAIL_SMTP_SECURE || "").trim().toLowerCase();
  const userRaw = (process.env.GMAIL_SMTP_USER || "").trim();
  const normalizedUser = normalizeEmailAddress(userRaw);
  const appPassword = normalizeGmailAppPassword(process.env.GMAIL_SMTP_APP_PASSWORD);
  const errors = [];
  if (!host) {
    errors.push("GMAIL_SMTP_HOST belum dikonfigurasi (wajib smtp.gmail.com).");
  } else if (host !== ALLOWED_GMAIL_SMTP_HOST) {
    errors.push(`GMAIL_SMTP_HOST tidak valid (wajib ${ALLOWED_GMAIL_SMTP_HOST}).`);
  }
  if (!portRaw || !Number.isInteger(port) || port !== REQUIRED_GMAIL_SMTP_PORT) {
    errors.push(`GMAIL_SMTP_PORT tidak valid (wajib ${REQUIRED_GMAIL_SMTP_PORT}).`);
  }
  if (secureRaw !== "true") {
    errors.push('GMAIL_SMTP_SECURE wajib bernilai "true".');
  }
  if (!userRaw) {
    errors.push("GMAIL_SMTP_USER belum dikonfigurasi di server.");
  } else if (!normalizedUser) {
    errors.push("Format alamat email pada GMAIL_SMTP_USER tidak valid.");
  }
  if (!appPassword) {
    errors.push("GMAIL_SMTP_APP_PASSWORD belum dikonfigurasi di server.");
  } else if (appPassword.length < 16) {
    errors.push("GMAIL_SMTP_APP_PASSWORD tidak valid (Google App Password minimal 16 karakter).");
  }
  if (errors.length > 0 || !normalizedUser) {
    return {
      config: null,
      errors,
      smtpUserConfigured: Boolean(normalizedUser)
    };
  }
  return {
    config: {
      host,
      port,
      secure: true,
      user: normalizedUser,
      appPassword,
      fromHeader: `CiGap <${normalizedUser}>`
    },
    errors: [],
    smtpUserConfigured: true
  };
}
function getEmailOtpRuntimeStatus() {
  const isProduction = isEmailOtpProductionRuntime();
  const providerSetting = (process.env.EMAIL_OTP_PROVIDER || "").trim().toLowerCase();
  const smtpEnv = readGmailSmtpEnv();
  const otpHashSecret = process.env.OTP_HASH_SECRET?.trim() || "";
  const emailEncryptionKey = process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim() || "";
  const phoneEncryptionKey = process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() || "";
  const persistentDbReady = Boolean(process.env.DATABASE_URL?.trim()) && process.env.CIGAP_STORAGE_DRIVER?.trim().toLowerCase() === "postgres";
  const missingRequirements = [];
  if (!providerSetting) {
    missingRequirements.push('EMAIL_OTP_PROVIDER belum dikonfigurasi (wajib "gmail_smtp").');
  } else if (providerSetting !== "gmail_smtp") {
    missingRequirements.push(
      `EMAIL_OTP_PROVIDER wajib bernilai "gmail_smtp" (nilai saat ini "${providerSetting}" tidak didukung).`
    );
  }
  missingRequirements.push(...smtpEnv.errors);
  if (otpHashSecret.length < 32) {
    missingRequirements.push("OTP_HASH_SECRET minimal 32 karakter acak belum dikonfigurasi.");
  }
  if (emailEncryptionKey.length < 32) {
    missingRequirements.push(
      "CIGAP_EMAIL_ENCRYPTION_KEY minimal 32 karakter acak terpisah belum dikonfigurasi."
    );
  } else if (otpHashSecret && emailEncryptionKey === otpHashSecret || phoneEncryptionKey && emailEncryptionKey === phoneEncryptionKey) {
    missingRequirements.push(
      "CIGAP_EMAIL_ENCRYPTION_KEY wajib berbeda dari OTP_HASH_SECRET dan CIGAP_PHONE_ENCRYPTION_KEY."
    );
  }
  if (!persistentDbReady) {
    missingRequirements.push(
      "Penyimpanan OTP Email PostgreSQL persisten belum aktif (DATABASE_URL + CIGAP_STORAGE_DRIVER=postgres)."
    );
  }
  const realGmailSmtpReady = missingRequirements.length === 0 && smtpEnv.config !== null;
  if (realGmailSmtpReady) {
    return {
      mode: "real_gmail_smtp",
      provider: "gmail_smtp",
      isProduction,
      realGmailSmtpReady: true,
      persistentDbReady: true,
      smtpUserConfigured: true,
      ...getEmailOtpConfigValues(),
      missingRequirements: [],
      statusMessage: "Konfigurasi Email OTP melalui Gmail SMTP dan PostgreSQL persisten telah tersedia di server."
    };
  }
  return {
    mode: "unconfigured_blocked",
    provider: "gmail_smtp",
    isProduction,
    realGmailSmtpReady: false,
    persistentDbReady,
    smtpUserConfigured: smtpEnv.smtpUserConfigured,
    ...getEmailOtpConfigValues(),
    missingRequirements,
    statusMessage: "Layanan Email OTP belum dapat mengirim kode karena konfigurasi Gmail SMTP, kunci enkripsi, atau PostgreSQL persisten di server belum lengkap."
  };
}
var EMAIL_OTP_MASCOT_PUBLIC_PATH = "/assets/images/cigap-mascot-email.png";
function isPrivateOrNonPublicHostname(hostname) {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host === "0.0.0.0" || host === "::1" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".invalid") || host.endsWith(".example") || host.endsWith(".test")) {
    return true;
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  if (!host.includes(".")) return true;
  return false;
}
function parsePublicHttpsOrigin(rawUrl) {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith("https://") || trimmed.startsWith("http://") ? trimmed : "";
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrNonPublicHostname(parsed.hostname)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}
function resolvePublicEmailMascotUrl(overrideAppUrl) {
  const explicitOrigin = parsePublicHttpsOrigin(overrideAppUrl ?? process.env.APP_URL);
  if (explicitOrigin) {
    return `${explicitOrigin}${EMAIL_OTP_MASCOT_PUBLIC_PATH}`;
  }
  const vercelEnv = (process.env.VERCEL_ENV || "").trim().toLowerCase();
  const vercelProdHost = (process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim();
  if (vercelEnv === "production" && vercelProdHost) {
    const candidate = vercelProdHost.startsWith("https://") ? vercelProdHost : `https://${vercelProdHost}`;
    const prodOrigin = parsePublicHttpsOrigin(candidate);
    if (prodOrigin) {
      return `${prodOrigin}${EMAIL_OTP_MASCOT_PUBLIC_PATH}`;
    }
  }
  return null;
}
function escapeHtmlAttribute(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function buildCigapOtpEmailContent(otpCode, ttlMinutes, options) {
  const safeOtpCode = otpCode.replace(/\D/g, "").slice(0, 6);
  const safeTtlMinutes = Math.max(1, Math.min(15, Math.round(ttlMinutes)));
  const mascotImageUrl = options && "mascotImageUrl" in options ? parsePublicHttpsOrigin(options.mascotImageUrl || "") ? options.mascotImageUrl || null : null : resolvePublicEmailMascotUrl();
  const medallionInnerHtml = mascotImageUrl ? [
    `<img src="${escapeHtmlAttribute(mascotImageUrl)}"`,
    ' alt="Maskot CiGap \u2014 Lapor Warga CiGap Ciputat"',
    ' width="108" height="108"',
    ' style="display:block;width:108px;height:108px;max-width:108px;border-radius:50%;border:5px solid #FFFFFF;background-color:#E8F0E8;object-fit:cover;object-position:center 45%;box-shadow:0 6px 18px rgba(38,59,53,0.18);outline:none;text-decoration:none;" />'
  ].join("") : [
    '<table role="presentation" width="108" height="108" cellspacing="0" cellpadding="0" border="0" align="center" style="width:108px;height:108px;border-radius:50%;border:5px solid #FFFFFF;background-color:#263B35;box-shadow:0 6px 18px rgba(38,59,53,0.18);">',
    `<tr><td align="center" valign="middle" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:20px;font-weight:800;letter-spacing:0.4px;color:#FFFFFF;line-height:1;">CiGap</td></tr>`,
    "</table>"
  ].join("");
  const html = [
    "<!DOCTYPE html>",
    '<html lang="id" xmlns="http://www.w3.org/1999/xhtml">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1.0">',
    '<meta http-equiv="X-UA-Compatible" content="IE=edge">',
    '<meta name="x-apple-disable-message-reformatting">',
    "<title>Verifikasi Email Anda \u2014 CiGap</title>",
    "</head>",
    `<body style="margin:0;padding:0;width:100%;background-color:#F7F6F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#202A27;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#F7F6F0;">Kode verifikasi email CiGap Anda berlaku selama ${safeTtlMinutes} menit. Jangan bagikan kode ini kepada siapa pun.</div>`,
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background-color:#F7F6F0;border-collapse:collapse;">',
    "<tr>",
    '<td align="center" style="padding:28px 14px;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:560px;background-color:#FFFFFF;border:1px solid #E2E8E2;border-radius:20px;overflow:hidden;border-collapse:separate;box-shadow:0 10px 30px rgba(38,59,53,0.08);">',
    // Top Header — Forest Green #263B35
    "<tr>",
    '<td align="center" style="background-color:#263B35;background-image:linear-gradient(180deg,#263B35 0%,#2E4740 100%);padding:34px 28px 22px 28px;text-align:center;">',
    '<div style="font-size:32px;font-weight:800;letter-spacing:-0.4px;line-height:1.15;color:#FFFFFF;margin:0;">CiGap</div>',
    '<div style="font-size:14px;font-weight:500;letter-spacing:0.2px;line-height:1.45;color:#E8F0E8;margin:6px 0 0 0;">Lapor Warga CiGap Ciputat</div>',
    "</td>",
    "</tr>",
    // Overlapping Circular Mascot Band (Split-background row: top half #263B35, bottom half #FFFFFF)
    "<tr>",
    '<td align="center" style="background-color:#263B35;background-image:linear-gradient(180deg,#2E4740 0%,#2E4740 50%,#FFFFFF 50%,#FFFFFF 100%);padding:0 24px 6px 24px;text-align:center;">',
    '<table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin:0 auto;border-collapse:collapse;">',
    "<tr>",
    `<td align="center" style="padding:0;line-height:0;">${medallionInnerHtml}</td>`,
    "</tr>",
    "</table>",
    "</td>",
    "</tr>",
    // Main White Card Content
    "<tr>",
    '<td align="center" style="background-color:#FFFFFF;padding:20px 32px 30px 32px;">',
    '<h1 style="margin:0 0 12px 0;font-size:24px;font-weight:800;line-height:1.3;color:#202A27;text-align:center;letter-spacing:-0.2px;">Halo, Warga Ciputat!</h1>',
    '<p style="margin:0 0 8px 0;font-size:15px;line-height:1.65;color:#3B4A45;text-align:center;">Kami menerima permintaan verifikasi alamat email Anda untuk melanjutkan proses pengiriman laporan melalui CiGap.</p>',
    '<p style="margin:0 0 24px 0;font-size:15px;line-height:1.65;color:#3B4A45;text-align:center;">Gunakan kode verifikasi berikut untuk menyelesaikan proses tersebut.</p>',
    // Highlighted OTP Card with Sage Green (#78977A) Accent
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:440px;margin:0 auto 22px auto;background-color:#FFFFFF;border:1px solid #D7E2D8;border-left:5px solid #78977A;border-radius:14px;box-shadow:0 6px 18px rgba(38,59,53,0.07);border-collapse:separate;">',
    "<tr>",
    '<td align="center" style="padding:24px 18px 20px 18px;text-align:center;">',
    `<div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,Courier,monospace;font-size:38px;font-weight:800;letter-spacing:10px;padding-left:10px;line-height:1.2;color:#202A27;text-align:center;">${safeOtpCode}</div>`,
    `<div style="margin:12px 0 0 0;font-size:13px;font-weight:600;line-height:1.4;color:#557258;text-align:center;">Berlaku selama ${safeTtlMinutes} menit.</div>`,
    "</td>",
    "</tr>",
    "</table>",
    // Security Notice Banner — Soft Green #E8F0E8
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:440px;margin:0 auto;background-color:#E8F0E8;border:1px solid #D3E2D4;border-radius:12px;border-collapse:separate;">',
    "<tr>",
    '<td style="padding:14px 18px;text-align:center;">',
    '<p style="margin:0 0 6px 0;font-size:13px;font-weight:600;line-height:1.6;color:#263B35;text-align:center;">Demi keamanan akun Anda, jangan membagikan kode verifikasi ini kepada siapa pun, termasuk pihak yang mengaku sebagai petugas CiGap.</p>',
    '<p style="margin:0;font-size:12.5px;font-weight:400;line-height:1.55;color:#475B54;text-align:center;">Jika Anda tidak merasa melakukan permintaan verifikasi, abaikan email ini.</p>',
    "</td>",
    "</tr>",
    "</table>",
    "</td>",
    "</tr>",
    // Official CiGap Footer (No unverified contact/support addresses)
    "<tr>",
    '<td align="center" style="background-color:#FAFBF9;border-top:1px solid #E6ECE6;padding:20px 28px 24px 28px;text-align:center;">',
    '<p style="margin:0 0 4px 0;font-size:13px;font-weight:700;line-height:1.5;color:#263B35;">CiGap \u2014 Lapor Warga CiGap Ciputat</p>',
    '<p style="margin:0 0 8px 0;font-size:12px;line-height:1.55;color:#52645D;">Mewujudkan pelayanan publik yang lebih responsif, transparan, dan terintegrasi.</p>',
    '<p style="margin:0;font-size:11.5px;line-height:1.5;color:#73847D;">Email ini dikirim secara otomatis. Mohon tidak membalas email ini.</p>',
    "</td>",
    "</tr>",
    "</table>",
    "</td>",
    "</tr>",
    "</table>",
    "</body>",
    "</html>"
  ].join("");
  const text = [
    "CiGap \u2014 Lapor Warga CiGap Ciputat",
    "",
    "Halo, Warga Ciputat!",
    "",
    "Kami menerima permintaan verifikasi alamat email Anda untuk melanjutkan proses pengiriman laporan melalui CiGap.",
    "Gunakan kode verifikasi berikut untuk menyelesaikan proses tersebut.",
    "",
    safeOtpCode,
    "",
    `Berlaku selama ${safeTtlMinutes} menit.`,
    "",
    "Demi keamanan akun Anda, jangan membagikan kode verifikasi ini kepada siapa pun, termasuk pihak yang mengaku sebagai petugas CiGap.",
    "Jika Anda tidak merasa melakukan permintaan verifikasi, abaikan email ini.",
    "",
    "---",
    "CiGap \u2014 Lapor Warga CiGap Ciputat",
    "Mewujudkan pelayanan publik yang lebih responsif, transparan, dan terintegrasi.",
    "Email ini dikirim secara otomatis. Mohon tidak membalas email ini."
  ].join("\n");
  return {
    subject: "Verifikasi Email Anda \u2014 CiGap",
    html,
    text,
    mascotImageUrl
  };
}
function defaultCreateSmtpTransport(options) {
  return nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.secure,
    auth: options.auth,
    connectionTimeout: options.connectionTimeout,
    greetingTimeout: options.greetingTimeout,
    socketTimeout: options.socketTimeout
  });
}
function extractAddressList(list) {
  if (!Array.isArray(list)) return [];
  return list.map((entry) => typeof entry === "string" ? entry : entry?.address || "").map((addr) => normalizeEmailAddress(addr) || addr.trim().toLowerCase()).filter(Boolean);
}
var GmailSmtpEmailOtpProvider = class {
  name = "gmail_smtp";
  createTransportFn;
  constructor(createTransportFn = defaultCreateSmtpTransport) {
    this.createTransportFn = createTransportFn;
  }
  async sendAuthenticationOtp(params) {
    const recipientEmail = normalizeEmailAddress(params.email);
    const smtpEnv = readGmailSmtpEnv();
    if (!smtpEnv.config || !recipientEmail) {
      return {
        ok: false,
        provider: "gmail_smtp",
        deliveryStatus: "failed",
        apiDeliveryStatus: "failed",
        errorCode: "SMTP_NOT_CONFIGURED",
        safeErrorMessage: "Layanan pengiriman Email OTP melalui Gmail SMTP belum dikonfigurasi di server."
      };
    }
    const { subject, html, text } = buildCigapOtpEmailContent(params.otpCode, params.ttlMinutes);
    const transporter = this.createTransportFn({
      host: smtpEnv.config.host,
      port: smtpEnv.config.port,
      secure: smtpEnv.config.secure,
      auth: {
        user: smtpEnv.config.user,
        pass: smtpEnv.config.appPassword
      },
      connectionTimeout: 1e4,
      greetingTimeout: 1e4,
      socketTimeout: 15e3
    });
    try {
      const info = await transporter.sendMail({
        from: smtpEnv.config.fromHeader,
        to: recipientEmail,
        subject,
        text,
        html
      });
      const accepted = extractAddressList(info?.accepted);
      const rejected = extractAddressList(info?.rejected);
      const messageId = typeof info?.messageId === "string" && info.messageId.trim().length > 0 ? info.messageId.trim() : void 0;
      if (!messageId || accepted.length === 0 || !accepted.includes(recipientEmail) || rejected.includes(recipientEmail)) {
        return {
          ok: false,
          provider: "gmail_smtp",
          deliveryStatus: "failed",
          apiDeliveryStatus: "failed",
          errorCode: "SMTP_RECIPIENT_REJECTED",
          safeErrorMessage: "Server email tidak menerima alamat tujuan ini. Periksa kembali alamat email Anda."
        };
      }
      return {
        ok: true,
        provider: "gmail_smtp",
        providerMessageId: messageId,
        deliveryStatus: "sent",
        apiDeliveryStatus: "accepted_by_smtp_server"
      };
    } catch (error) {
      const smtpErr = error;
      const code = typeof smtpErr?.code === "string" ? smtpErr.code.toUpperCase() : "";
      const responseCode = typeof smtpErr?.responseCode === "number" ? smtpErr.responseCode : void 0;
      const errMsg = typeof smtpErr?.message === "string" ? smtpErr.message.toLowerCase() : "";
      const errName = typeof smtpErr?.name === "string" ? smtpErr.name : "";
      let errorCode = "SMTP_DELIVERY_FAILED";
      let safeErrorMessage = "Email verifikasi gagal dikirim melalui server email. Silakan coba kembali nanti.";
      if (code === "EAUTH" || responseCode === 535 || responseCode === 534 || errMsg.includes("invalid login") || errMsg.includes("username and password not accepted")) {
        errorCode = "SMTP_AUTH_FAILED";
        safeErrorMessage = "Autentikasi layanan Gmail SMTP di server ditolak. Silakan hubungi administrator CiGap.";
      } else if (code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT" || errName === "TimeoutError" || errName === "AbortError" || errMsg.includes("timeout") || errMsg.includes("timed out")) {
        errorCode = "SMTP_TIMEOUT";
        safeErrorMessage = "Server email tidak merespons tepat waktu. Silakan coba kembali beberapa saat lagi.";
      } else if (code === "ECONNECTION" || code === "ECONNREFUSED" || code === "ECONNRESET" || code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "EDNS" || code === "ESOCKET") {
        errorCode = "SMTP_CONNECTION_ERROR";
        safeErrorMessage = "Tidak dapat terhubung ke server Gmail SMTP saat ini. Silakan coba kembali nanti.";
      } else if (responseCode === 421 || responseCode === 450 || responseCode === 451 || responseCode === 452 || responseCode === 454) {
        errorCode = "SMTP_RATE_LIMITED";
        safeErrorMessage = "Layanan pengiriman email sedang sibuk. Silakan tunggu beberapa saat sebelum mencoba kembali.";
      }
      return {
        ok: false,
        provider: "gmail_smtp",
        deliveryStatus: "failed",
        apiDeliveryStatus: "failed",
        errorCode,
        safeErrorMessage
      };
    } finally {
      try {
        transporter.close?.();
      } catch {
      }
    }
  }
};
function resolveActiveEmailOtpProvider() {
  const status = getEmailOtpRuntimeStatus();
  if (status.mode === "real_gmail_smtp") {
    return { status, provider: new GmailSmtpEmailOtpProvider() };
  }
  return { status, provider: null };
}

// server/postgresRepo.ts
import { AsyncLocalStorage } from "async_hooks";
import pg from "pg";

// server/mediaStorage.ts
import crypto4 from "crypto";
import fs from "fs";
import path from "path";
import {
  BlobFileTooLargeError,
  BlobNotFoundError,
  BlobStoreNotFoundError,
  BlobStoreSuspendedError,
  del as sdkDel,
  get as sdkGet,
  list as sdkList,
  put as sdkPut
} from "@vercel/blob";

// server/photoValidator.ts
import crypto3 from "crypto";
var PHOTO_MAX_BYTES = 3 * 1024 * 1024;
var PHOTO_MIN_BYTES = 16;
var PHOTO_MAX_DIMENSION = 16e3;
var PHOTO_LOW_RES_THRESHOLD = 64;
var MIME_ALIASES = {
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/png": "image/png",
  "image/webp": "image/webp",
  "image/gif": "image/gif"
};
var EXT_TO_MIME = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif"
};
var MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif"
};
function normalizeDeclaredMime(rawMime) {
  if (!rawMime || typeof rawMime !== "string") return null;
  const cleaned = rawMime.split(";")[0].trim().toLowerCase();
  if (!cleaned) return null;
  return MIME_ALIASES[cleaned] || cleaned;
}
function extractFileExtension(fileName) {
  if (!fileName || typeof fileName !== "string") return null;
  const base = fileName.trim().split(/[\\/]/).pop() || "";
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === base.length - 1) return null;
  const ext = base.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
  return ext || null;
}
function detectImageMimeFromBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  if (buf.length >= 8 && buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71 && buf[4] === 13 && buf[5] === 10 && buf[6] === 26 && buf[7] === 10) {
    return "image/png";
  }
  if (buf.length >= 3 && buf[0] === 255 && buf[1] === 216 && buf[2] === 255) {
    return "image/jpeg";
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  if (buf.length >= 6) {
    const hdr = buf.subarray(0, 6).toString("ascii");
    if (hdr === "GIF87a" || hdr === "GIF89a") {
      return "image/gif";
    }
  }
  return null;
}
function parsePngContainer(buf) {
  const reviewReasons = [];
  const reviewCodes = [];
  if (buf.length < 29) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: "absent",
      trailingBytes: 0,
      errorCode: "PNG_TOO_SHORT",
      errorMessage: "File PNG rusak atau ukurannya terlalu kecil untuk didekode.",
      reviewReasons,
      reviewCodes
    };
  }
  let offset = 8;
  let hasIHDR = false;
  let hasIDAT = false;
  let hasIEND = false;
  let width = null;
  let height = null;
  let iendEnd = buf.length;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    if (!/^[A-Za-z]{4}$/.test(type)) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus: "absent",
        trailingBytes: 0,
        errorCode: "PNG_CORRUPT_CHUNK_TYPE",
        errorMessage: "Struktur chunk PNG rusak dan tidak dapat didekode.",
        reviewReasons,
        reviewCodes
      };
    }
    const chunkTotalEnd = offset + 12 + length;
    if (length > buf.length || chunkTotalEnd > buf.length) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus: "absent",
        trailingBytes: 0,
        errorCode: "PNG_TRUNCATED_CHUNK",
        errorMessage: "File PNG terpotong atau rusak sebelum selesai dibaca.",
        reviewReasons,
        reviewCodes
      };
    }
    const dataStart = offset + 8;
    if (offset === 8) {
      if (type !== "IHDR" || length !== 13) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus: "absent",
          trailingBytes: 0,
          errorCode: "PNG_MISSING_IHDR",
          errorMessage: "Header IHDR file PNG tidak valid atau tidak ditemukan.",
          reviewReasons,
          reviewCodes
        };
      }
      hasIHDR = true;
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      const bitDepth = buf[dataStart + 8];
      const colorType = buf[dataStart + 9];
      const validBitDepths = /* @__PURE__ */ new Set([1, 2, 4, 8, 16]);
      const validColorTypes = /* @__PURE__ */ new Set([0, 2, 3, 4, 6]);
      if (!validBitDepths.has(bitDepth) || !validColorTypes.has(colorType)) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus: "absent",
          trailingBytes: 0,
          errorCode: "PNG_INVALID_IHDR_PARAMS",
          errorMessage: "Parameter warna atau kedalaman bit PNG tidak valid.",
          reviewReasons,
          reviewCodes
        };
      }
    } else if (type === "IDAT" && length > 0) {
      hasIDAT = true;
    } else if (type === "IEND") {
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
      exifStatus: "absent",
      trailingBytes: 0,
      errorCode: "PNG_INCOMPLETE_STRUCTURE",
      errorMessage: "File PNG tidak memiliki data gambar lengkap (rusak atau terpotong).",
      reviewReasons,
      reviewCodes
    };
  }
  const trailingBytes = Math.max(0, buf.length - iendEnd);
  if (trailingBytes > 64) {
    reviewCodes.push("TRAILING_BYTES_AFTER_EOF");
    reviewReasons.push(
      "Terdapat byte tambahan setelah penanda akhir berkas PNG (perlu pemeriksaan visual petugas)."
    );
  }
  return {
    decodable: true,
    width,
    height,
    exifStatus: "absent",
    trailingBytes,
    reviewReasons,
    reviewCodes
  };
}
function inspectExifApp1Payload(payload) {
  if (payload.length < 14) return "incomplete";
  if (payload.subarray(0, 6).toString("ascii") !== "Exif\0\0") return "incomplete";
  const tiff = payload.subarray(6);
  const littleEndian = tiff[0] === 73 && tiff[1] === 73 && tiff[2] === 42 && tiff[3] === 0;
  const bigEndian = tiff[0] === 77 && tiff[1] === 77 && tiff[2] === 0 && tiff[3] === 42;
  if (!littleEndian && !bigEndian) return "incomplete";
  const ifd0Offset = littleEndian ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  if (ifd0Offset < 8 || ifd0Offset + 2 > tiff.length) return "incomplete";
  const entryCount = littleEndian ? tiff.readUInt16LE(ifd0Offset) : tiff.readUInt16BE(ifd0Offset);
  if (entryCount === 0 || ifd0Offset + 2 + entryCount * 12 > tiff.length) {
    return "incomplete";
  }
  return "present";
}
function parseJpegContainer(buf) {
  const reviewReasons = [];
  const reviewCodes = [];
  if (buf.length < 24 || buf[0] !== 255 || buf[1] !== 216) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: "absent",
      trailingBytes: 0,
      errorCode: "JPEG_INVALID_SOI",
      errorMessage: "Header JPEG tidak valid atau rusak.",
      reviewReasons,
      reviewCodes
    };
  }
  let offset = 2;
  let width = null;
  let height = null;
  let hasSOF = false;
  let hasSOS = false;
  let exifStatus = "absent";
  const exifSegmentsToStrip = [];
  const sofMarkers = /* @__PURE__ */ new Set([
    192,
    193,
    194,
    195,
    197,
    198,
    199,
    201,
    202,
    203,
    205,
    206,
    207
  ]);
  while (offset < buf.length) {
    if (buf[offset] !== 255) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: "JPEG_CORRUPT_MARKER_STREAM",
        errorMessage: "Struktur marker JPEG rusak dan tidak dapat didekode.",
        reviewReasons,
        reviewCodes
      };
    }
    while (offset < buf.length && buf[offset] === 255) {
      offset += 1;
    }
    if (offset >= buf.length) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: "JPEG_TRUNCATED_MARKER",
        errorMessage: "File JPEG terpotong pada bagian header.",
        reviewReasons,
        reviewCodes
      };
    }
    const marker = buf[offset];
    offset += 1;
    if (marker === 0 || marker === 1 || marker >= 208 && marker <= 216) {
      continue;
    }
    if (marker === 217) {
      break;
    }
    if (offset + 2 > buf.length) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: "JPEG_TRUNCATED_LENGTH",
        errorMessage: "Panjang segmen JPEG terpotong atau rusak.",
        reviewReasons,
        reviewCodes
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
        errorCode: "JPEG_CORRUPT_SEGMENT_LENGTH",
        errorMessage: "Segmen data JPEG rusak atau melewati batas file.",
        reviewReasons,
        reviewCodes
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
          errorCode: "JPEG_INVALID_SOF",
          errorMessage: "Metadata dimensi JPEG (SOF) tidak valid.",
          reviewReasons,
          reviewCodes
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
          errorCode: "JPEG_INVALID_DIMENSIONS",
          errorMessage: "Dimensi gambar JPEG tidak valid atau nol.",
          reviewReasons,
          reviewCodes
        };
      }
      hasSOF = true;
      width = parsedWidth;
      height = parsedHeight;
    } else if (marker === 225) {
      const segPayload = buf.subarray(payloadStart, segmentEnd);
      if (segPayload.subarray(0, 4).toString("ascii") === "Exif") {
        exifStatus = inspectExifApp1Payload(segPayload);
        exifSegmentsToStrip.push({ start: offset - 2, end: segmentEnd });
      }
    } else if (marker === 218) {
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
      errorCode: "JPEG_MISSING_FRAME_OR_SCAN",
      errorMessage: "File JPEG tidak memiliki frame gambar lengkap dan tidak dapat didekode.",
      reviewReasons,
      reviewCodes
    };
  }
  let eoiOffset = -1;
  for (let i = offset; i < buf.length - 1; i += 1) {
    if (buf[i] === 255 && buf[i + 1] === 217) {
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
      errorCode: "JPEG_MISSING_EOI",
      errorMessage: "File JPEG terpotong (penanda akhir gambar tidak ditemukan).",
      reviewReasons,
      reviewCodes
    };
  }
  const trailingBytes = Math.max(0, buf.length - (eoiOffset + 2));
  if (trailingBytes > 64) {
    reviewCodes.push("TRAILING_BYTES_AFTER_EOF");
    reviewReasons.push(
      "Terdapat data tambahan setelah penanda akhir JPEG (perlu pemeriksaan visual petugas)."
    );
  }
  let sanitizedBuffer;
  let exifStripped = false;
  if (exifSegmentsToStrip.length > 0) {
    const pieces = [];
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
    if (candidate.length >= PHOTO_MIN_BYTES && candidate[0] === 255 && candidate[1] === 216) {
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
    reviewCodes
  };
}
function parseWebpContainer(buf) {
  const reviewReasons = [];
  const reviewCodes = [];
  if (buf.length < 20 || buf.subarray(0, 4).toString("ascii") !== "RIFF" || buf.subarray(8, 12).toString("ascii") !== "WEBP") {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: "absent",
      trailingBytes: 0,
      errorCode: "WEBP_INVALID_HEADER",
      errorMessage: "Header file WebP tidak valid atau rusak.",
      reviewReasons,
      reviewCodes
    };
  }
  const riffDeclaredSize = buf.readUInt32LE(4);
  if (riffDeclaredSize < 12 || riffDeclaredSize + 8 > buf.length) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: "absent",
      trailingBytes: 0,
      errorCode: "WEBP_TRUNCATED_RIFF",
      errorMessage: "File WebP terpotong atau ukurannya tidak sesuai struktur RIFF.",
      reviewReasons,
      reviewCodes
    };
  }
  const riffEnd = riffDeclaredSize + 8;
  let offset = 12;
  let width = null;
  let height = null;
  let exifStatus = "absent";
  const exifChunksToStrip = [];
  while (offset + 8 <= riffEnd) {
    const fourcc = buf.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = buf.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + chunkSize % 2;
    const payloadStart = offset + 8;
    const chunkEnd = payloadStart + paddedSize;
    if (chunkSize === 0 || payloadStart + chunkSize > riffEnd) {
      return {
        decodable: false,
        width: null,
        height: null,
        exifStatus,
        trailingBytes: 0,
        errorCode: "WEBP_CORRUPT_CHUNK",
        errorMessage: "Struktur chunk WebP rusak atau terpotong.",
        reviewReasons,
        reviewCodes
      };
    }
    if (fourcc === "VP8 " && width === null) {
      if (chunkSize < 10) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: "WEBP_INVALID_VP8",
          errorMessage: "Frame VP8 WebP tidak valid.",
          reviewReasons,
          reviewCodes
        };
      }
      if (buf[payloadStart + 3] !== 157 || buf[payloadStart + 4] !== 1 || buf[payloadStart + 5] !== 42) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: "WEBP_INVALID_VP8_KEYFRAME",
          errorMessage: "Keyframe VP8 WebP tidak valid atau rusak.",
          reviewReasons,
          reviewCodes
        };
      }
      width = buf.readUInt16LE(payloadStart + 6) & 16383;
      height = buf.readUInt16LE(payloadStart + 8) & 16383;
    } else if (fourcc === "VP8L" && width === null) {
      if (chunkSize < 5 || buf[payloadStart] !== 47) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: "WEBP_INVALID_VP8L",
          errorMessage: "Struktur lossless VP8L WebP tidak valid.",
          reviewReasons,
          reviewCodes
        };
      }
      const bits = buf.readUInt32LE(payloadStart + 1);
      width = (bits & 16383) + 1;
      height = (bits >> 14 & 16383) + 1;
    } else if (fourcc === "VP8X" && width === null) {
      if (chunkSize < 10) {
        return {
          decodable: false,
          width: null,
          height: null,
          exifStatus,
          trailingBytes: 0,
          errorCode: "WEBP_INVALID_VP8X",
          errorMessage: "Header extended VP8X WebP tidak valid.",
          reviewReasons,
          reviewCodes
        };
      }
      width = (buf[payloadStart + 4] | buf[payloadStart + 5] << 8 | buf[payloadStart + 6] << 16) + 1;
      height = (buf[payloadStart + 7] | buf[payloadStart + 8] << 8 | buf[payloadStart + 9] << 16) + 1;
    } else if (fourcc === "EXIF") {
      exifStatus = chunkSize >= 8 ? "present" : "incomplete";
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
      errorCode: "WEBP_MISSING_IMAGE_FRAME",
      errorMessage: "File WebP tidak memuat dimensi gambar yang dapat didekode.",
      reviewReasons,
      reviewCodes
    };
  }
  const trailingBytes = Math.max(0, buf.length - riffEnd);
  if (trailingBytes > 64) {
    reviewCodes.push("TRAILING_BYTES_AFTER_EOF");
    reviewReasons.push("Terdapat data tambahan di luar container RIFF WebP.");
  }
  return {
    decodable: true,
    width,
    height,
    exifStatus,
    trailingBytes,
    exifStripped: exifChunksToStrip.length > 0 ? false : false,
    reviewReasons,
    reviewCodes
  };
}
function parseGifContainer(buf) {
  const reviewReasons = [];
  const reviewCodes = [];
  if (buf.length < 14) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: "absent",
      trailingBytes: 0,
      errorCode: "GIF_TOO_SHORT",
      errorMessage: "File GIF rusak atau terlalu pendek.",
      reviewReasons,
      reviewCodes
    };
  }
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  const hasTrailer = buf[buf.length - 1] === 59;
  if (width <= 0 || height <= 0) {
    return {
      decodable: false,
      width: null,
      height: null,
      exifStatus: "absent",
      trailingBytes: 0,
      errorCode: "GIF_INVALID_DIMENSIONS",
      errorMessage: "Dimensi gambar GIF tidak valid.",
      reviewReasons,
      reviewCodes
    };
  }
  if (!hasTrailer) {
    reviewCodes.push("GIF_MISSING_TRAILER");
    reviewReasons.push("Penanda akhir berkas GIF tidak lengkap; perlu pemeriksaan petugas.");
  }
  return {
    decodable: true,
    width,
    height,
    exifStatus: "absent",
    trailingBytes: 0,
    reviewReasons,
    reviewCodes
  };
}
function validatePhotoBuffer(input) {
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const maxBytes = input.maxBytes ?? PHOTO_MAX_BYTES;
  const buf = input.buffer;
  const sizeBytes = Buffer.isBuffer(buf) ? buf.length : 0;
  const declaredMime = normalizeDeclaredMime(input.declaredMimeType);
  const declaredExtension = extractFileExtension(input.originalFilename);
  const emptySha = crypto3.createHash("sha256").update(Buffer.alloc(0)).digest("hex");
  if (!Buffer.isBuffer(buf) || sizeBytes === 0) {
    return {
      status: "invalid",
      validTechnical: false,
      detectedMime: null,
      declaredMime,
      declaredExtension,
      ext: null,
      width: null,
      height: null,
      sizeBytes: 0,
      sha256: emptySha,
      exifStatus: "absent",
      exifStripped: false,
      reasons: ["Berkas foto kosong atau tidak berisi data gambar."],
      reasonCodes: ["EMPTY_FILE"],
      userMessage: "File foto kosong atau gagal dibaca. Pilih foto lain yang jelas.",
      checkedAt,
      sanitizedBuffer: Buffer.alloc(0)
    };
  }
  const sha256Original = crypto3.createHash("sha256").update(buf).digest("hex");
  if (sizeBytes > maxBytes) {
    const mb = (sizeBytes / (1024 * 1024)).toFixed(2);
    return {
      status: "invalid",
      validTechnical: false,
      detectedMime: detectImageMimeFromBytes(buf),
      declaredMime,
      declaredExtension,
      ext: null,
      width: null,
      height: null,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: "absent",
      exifStripped: false,
      reasons: [`Ukuran file foto (${mb} MB) melebihi batas maksimal 3 MB.`],
      reasonCodes: ["FILE_TOO_LARGE"],
      userMessage: `Ukuran file foto melebihi batas maksimal 3 MB (${mb} MB). Silakan kompres atau pilih foto yang lebih kecil.`,
      checkedAt,
      sanitizedBuffer: buf
    };
  }
  if (sizeBytes < PHOTO_MIN_BYTES) {
    return {
      status: "invalid",
      validTechnical: false,
      detectedMime: detectImageMimeFromBytes(buf),
      declaredMime,
      declaredExtension,
      ext: null,
      width: null,
      height: null,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: "absent",
      exifStripped: false,
      reasons: ["Ukuran berkas foto terlalu kecil atau terpotong."],
      reasonCodes: ["FILE_TOO_SMALL"],
      userMessage: "File foto terlalu kecil atau rusak. Pastikan Anda memilih file gambar yang valid.",
      checkedAt,
      sanitizedBuffer: buf
    };
  }
  const detectedMime = detectImageMimeFromBytes(buf);
  if (!detectedMime) {
    return {
      status: "invalid",
      validTechnical: false,
      detectedMime: null,
      declaredMime,
      declaredExtension,
      ext: null,
      width: null,
      height: null,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: "absent",
      exifStripped: false,
      reasons: [
        "Isi berkas sebenarnya bukan gambar JPEG, PNG, WebP, atau GIF yang valid (magic bytes tidak cocok)."
      ],
      reasonCodes: ["UNSUPPORTED_OR_FAKE_CONTENT"],
      userMessage: "File yang dipilih bukan gambar yang valid atau berkas rusak. Gunakan foto JPG, PNG, atau WebP asli.",
      checkedAt,
      sanitizedBuffer: buf
    };
  }
  const ext = MIME_TO_EXT[detectedMime];
  if (declaredMime && declaredMime !== detectedMime) {
    return {
      status: "invalid",
      validTechnical: false,
      detectedMime,
      declaredMime,
      declaredExtension,
      ext,
      width: null,
      height: null,
      sizeBytes,
      sha256: sha256Original,
      exifStatus: "absent",
      exifStripped: false,
      reasons: [
        `Tipe MIME yang dideklarasikan (${declaredMime}) tidak cocok dengan isi file sebenarnya (${detectedMime}).`
      ],
      reasonCodes: ["MIME_MISMATCH"],
      userMessage: "Format file foto tidak sesuai dengan isi file sebenarnya. Simpan ulang foto sebagai JPG, PNG, atau WebP lalu unggah kembali.",
      checkedAt,
      sanitizedBuffer: buf
    };
  }
  if (declaredExtension) {
    const extMime = EXT_TO_MIME[declaredExtension] || null;
    if (!extMime || extMime !== detectedMime) {
      return {
        status: "invalid",
        validTechnical: false,
        detectedMime,
        declaredMime,
        declaredExtension,
        ext,
        width: null,
        height: null,
        sizeBytes,
        sha256: sha256Original,
        exifStatus: "absent",
        exifStripped: false,
        reasons: [
          `Ekstensi file ".${declaredExtension}" tidak sesuai dengan format gambar sebenarnya (${detectedMime}).`
        ],
        reasonCodes: ["SPOOFED_EXTENSION"],
        userMessage: "Ekstensi nama file foto tidak sesuai dengan format gambar sebenarnya. Gunakan file foto JPG, PNG, atau WebP yang valid.",
        checkedAt,
        sanitizedBuffer: buf
      };
    }
  }
  let parsed;
  if (detectedMime === "image/png") {
    parsed = parsePngContainer(buf);
  } else if (detectedMime === "image/jpeg") {
    parsed = parseJpegContainer(buf);
  } else if (detectedMime === "image/webp") {
    parsed = parseWebpContainer(buf);
  } else {
    parsed = parseGifContainer(buf);
  }
  if (!parsed.decodable || !parsed.width || !parsed.height) {
    return {
      status: "invalid",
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
      reasons: [parsed.errorMessage || "Struktur file gambar rusak dan tidak dapat didekode."],
      reasonCodes: [parsed.errorCode || "DECODE_FAILED"],
      userMessage: parsed.errorMessage || "File foto tidak dapat dibaca atau rusak. Silakan pilih foto lain atau ambil ulang foto.",
      checkedAt,
      sanitizedBuffer: buf
    };
  }
  if (parsed.width > PHOTO_MAX_DIMENSION || parsed.height > PHOTO_MAX_DIMENSION) {
    return {
      status: "invalid",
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
      reasonCodes: ["DIMENSION_TOO_LARGE"],
      userMessage: "Resolusi dimensi foto terlalu besar untuk diproses. Silakan perkecil ukuran gambar sebelum mengunggah.",
      checkedAt,
      sanitizedBuffer: buf
    };
  }
  const sanitizedBuffer = parsed.sanitizedBuffer || buf;
  const finalSha256 = sanitizedBuffer === buf ? sha256Original : crypto3.createHash("sha256").update(sanitizedBuffer).digest("hex");
  const reasons = [...parsed.reviewReasons];
  const reasonCodes = [...parsed.reviewCodes];
  if (parsed.width < PHOTO_LOW_RES_THRESHOLD || parsed.height < PHOTO_LOW_RES_THRESHOLD) {
    reasonCodes.push("LOW_RESOLUTION_IMAGE");
    reasons.push(
      `Resolusi foto (${parsed.width}x${parsed.height} px) sangat kecil sehingga perlu pemeriksaan visual petugas.`
    );
  }
  const ratio = Math.max(parsed.width, parsed.height) / Math.max(1, Math.min(parsed.width, parsed.height));
  if (ratio > 10) {
    reasonCodes.push("EXTREME_ASPECT_RATIO");
    reasons.push("Rasio dimensi foto tidak lazim dan perlu pemeriksaan visual petugas.");
  }
  if (parsed.exifStatus === "absent") {
    reasonCodes.push("EXIF_ABSENT_ACCEPTED");
  } else if (parsed.exifStatus === "incomplete") {
    reasonCodes.push("EXIF_INCOMPLETE_ACCEPTED");
  }
  const needsReview = reasonCodes.includes("LOW_RESOLUTION_IMAGE") || reasonCodes.includes("EXTREME_ASPECT_RATIO") || reasonCodes.includes("TRAILING_BYTES_AFTER_EOF") || reasonCodes.includes("GIF_MISSING_TRAILER");
  if (needsReview) {
    return {
      status: "needs_review",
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
      userMessage: "Foto diterima untuk pemeriksaan petugas karena ukuran resolusi atau struktur file perlu ditinjau lebih lanjut.",
      checkedAt,
      sanitizedBuffer
    };
  }
  return {
    status: "valid",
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
      `Pemeriksaan teknis foto lulus (${detectedMime}, ${parsed.width}x${parsed.height} px).`
    ],
    reasonCodes: reasonCodes.length > 0 ? reasonCodes : ["TECHNICAL_CHECK_PASSED"],
    userMessage: "Foto memenuhi syarat teknis dan siap dilampirkan pada laporan.",
    checkedAt,
    sanitizedBuffer
  };
}

// server/mediaStorage.ts
function resolveRequiredVercelBlobToken(explicitToken) {
  const token = (explicitToken ?? process.env.BLOB_READ_WRITE_TOKEN ?? "").trim();
  if (!token) {
    throw new MediaStorageUnavailableError(
      "Konfigurasi Vercel Blob belum lengkap: BLOB_READ_WRITE_TOKEN belum tersedia."
    );
  }
  return token;
}
function isVercelBlobError(err, ErrorClass, expectedName) {
  if (err instanceof ErrorClass) {
    return true;
  }
  if (err instanceof Error) {
    return err.name === expectedName || err.constructor?.name === expectedName;
  }
  return false;
}
function createProductionVercelBlobClient() {
  return {
    async put(pathname, body, options) {
      const token = resolveRequiredVercelBlobToken(options?.token);
      const normalizedBody = body instanceof Uint8Array && !Buffer.isBuffer(body) ? Buffer.from(body.buffer, body.byteOffset, body.byteLength) : body;
      return sdkPut(pathname, normalizedBody, {
        ...options,
        access: "private",
        addRandomSuffix: options?.addRandomSuffix ?? false,
        allowOverwrite: options?.allowOverwrite ?? false,
        token,
        abortSignal: options?.abortSignal ?? AbortSignal.timeout(15e3)
      });
    },
    async get(urlOrPathname, options) {
      const token = resolveRequiredVercelBlobToken(options?.token);
      return sdkGet(urlOrPathname, {
        ...options,
        access: "private",
        token,
        abortSignal: options?.abortSignal ?? AbortSignal.timeout(15e3)
      });
    },
    async list(options) {
      const token = resolveRequiredVercelBlobToken(options?.token);
      return sdkList({
        ...options,
        token,
        abortSignal: options?.abortSignal ?? AbortSignal.timeout(1e4)
      });
    },
    async del(urlOrPathname, options) {
      const token = resolveRequiredVercelBlobToken(options?.token);
      return sdkDel(urlOrPathname, {
        ...options,
        token,
        abortSignal: options?.abortSignal ?? AbortSignal.timeout(1e4)
      });
    }
  };
}
var defaultVercelBlobClient = createProductionVercelBlobClient();
var activeVercelBlobClient = defaultVercelBlobClient;
var MAX_IMAGE_MB = 3;
var MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;
var MIN_IMAGE_BYTES = 16;
var MAX_IMAGE_DATA_URL_LENGTH = Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 512;
function toReportPhotoValidationSummary(meta) {
  return {
    status: meta.status,
    detectedMime: meta.detectedMime,
    width: meta.width,
    height: meta.height,
    sizeBytes: meta.sizeBytes,
    exifStatus: meta.exifStatus,
    reasons: [...meta.reasons],
    userMessage: meta.userMessage,
    checkedAt: meta.checkedAt
  };
}
var MediaValidationError = class extends Error {
  statusCode;
  validation;
  constructor(message, statusCode = 400, validation) {
    super(message);
    this.name = "MediaValidationError";
    this.statusCode = statusCode;
    this.validation = validation;
  }
};
var MediaStorageUnavailableError = class extends Error {
  statusCode = 503;
  constructor(message) {
    super(message);
    this.name = "MediaStorageUnavailableError";
  }
};
var MIME_TO_EXT2 = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif"
};
function getS3Config(env = process.env) {
  const endpoint = env.S3_ENDPOINT?.trim() || "";
  const bucket = env.S3_BUCKET?.trim() || "";
  const region = env.S3_REGION?.trim() || "auto";
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim() || "";
  const configured = Boolean(endpoint && bucket && accessKeyId && secretAccessKey);
  return { endpoint, bucket, region, accessKeyId, secretAccessKey, configured };
}
function resolveConfiguredMediaDriver(env = process.env) {
  const rawDriver = (env.CIGAP_MEDIA_DRIVER || "").trim().toLowerCase();
  if (rawDriver === "vercel_blob") {
    return "vercel_blob";
  }
  if (rawDriver === "s3") {
    return "s3";
  }
  return "local_disk";
}
function getMediaStorageStatus(env = process.env) {
  const isVercel = Boolean(env.VERCEL);
  const rawDriver = (env.CIGAP_MEDIA_DRIVER || "").trim().toLowerCase();
  const blobToken = env.BLOB_READ_WRITE_TOKEN?.trim() || "";
  const s3 = getS3Config(env);
  const driver = resolveConfiguredMediaDriver(env);
  if (driver === "vercel_blob") {
    const ready = Boolean(blobToken);
    return {
      driver,
      configuredDriverRaw: "vercel_blob",
      isPrivateByDefault: true,
      isPersistentOnVercel: ready,
      readyForProduction: ready,
      vercelBlobConfigured: ready,
      s3Configured: s3.configured,
      statusMessage: ready ? "Vercel Blob Private Storage aktif. Foto disimpan privat dan dilayani melalui proxy backend terotorisasi (/api/media/:id)." : "CIGAP_MEDIA_DRIVER=vercel_blob diset tetapi BLOB_READ_WRITE_TOKEN belum dikonfigurasi. Unggahan dinonaktifkan hingga token tersedia."
    };
  }
  if (driver === "s3") {
    return {
      driver,
      configuredDriverRaw: "s3",
      isPrivateByDefault: true,
      isPersistentOnVercel: s3.configured,
      readyForProduction: s3.configured,
      vercelBlobConfigured: Boolean(blobToken),
      s3Configured: s3.configured,
      statusMessage: s3.configured ? "S3-Compatible Private Bucket aktif. Foto disimpan privat dan diakses melalui proxy backend terotorisasi." : "CIGAP_MEDIA_DRIVER=s3 diset tetapi kredensial S3 (S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY) belum lengkap."
    };
  }
  return {
    driver: "local_disk",
    configuredDriverRaw: rawDriver || "local_disk",
    isPrivateByDefault: true,
    isPersistentOnVercel: false,
    readyForProduction: false,
    vercelBlobConfigured: Boolean(blobToken),
    s3Configured: s3.configured,
    statusMessage: isVercel ? 'Driver media privat belum diaktifkan secara eksplisit (CIGAP_MEDIA_DRIVER belum diset ke "vercel_blob" atau "s3"). Penulisan ke filesystem sementara Vercel (/tmp) diblokir (fail-closed).' : "Penyimpanan foto menggunakan disk lokal pengembangan (data/uploads). Untuk lingkungan Vercel, set CIGAP_MEDIA_DRIVER=vercel_blob beserta BLOB_READ_WRITE_TOKEN."
  };
}
function decodeAndValidateDataUrl(dataUrl, options = {}) {
  if (typeof dataUrl !== "string" || !dataUrl.trim()) {
    throw new MediaValidationError(
      "Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.",
      400
    );
  }
  const headerMatch = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,/i);
  if (!headerMatch) {
    throw new MediaValidationError(
      "Format gambar tidak valid atau tidak didukung. Gunakan file JPG, PNG, atau WebP.",
      400
    );
  }
  const rawBase64 = dataUrl.slice(headerMatch[0].length).replace(/\s+/g, "");
  if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
    throw new MediaValidationError(
      "Data gambar rusak atau tidak lengkap. Silakan pilih ulang foto Anda.",
      400
    );
  }
  const estimatedDecodedBytes = Math.floor(rawBase64.length * 3 / 4);
  if (dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH || estimatedDecodedBytes > MAX_IMAGE_BYTES + 4) {
    throw new MediaValidationError(
      `Ukuran file foto terlalu besar (maksimal ${MAX_IMAGE_MB} MB agar aman diproses pada server). Silakan kompres atau pilih foto yang lebih kecil.`,
      413
    );
  }
  const rawDataUrlMime = headerMatch[1].toLowerCase();
  const normalizedDataUrlMime = rawDataUrlMime === "image/jpg" ? "image/jpeg" : rawDataUrlMime;
  const declaredMime = options.declaredMimeType && options.declaredMimeType.trim() ? options.declaredMimeType.trim().toLowerCase() === "image/jpg" ? "image/jpeg" : options.declaredMimeType.trim().toLowerCase() : normalizedDataUrlMime;
  const decodedBuffer = Buffer.from(rawBase64, "base64");
  if (declaredMime !== normalizedDataUrlMime) {
    throw new MediaValidationError(
      "Tipe file yang dikirim tidak konsisten dengan format data gambar.",
      400
    );
  }
  const validationFull = validatePhotoBuffer({
    buffer: decodedBuffer,
    declaredMimeType: declaredMime,
    originalFilename: options.originalFilename,
    maxBytes: MAX_IMAGE_BYTES
  });
  const { sanitizedBuffer, ...safeMeta } = validationFull;
  if (validationFull.status === "invalid" || !validationFull.detectedMime) {
    const isOversized = validationFull.reasonCodes.includes("FILE_TOO_LARGE");
    throw new MediaValidationError(
      validationFull.userMessage || validationFull.reasons[0] || "File foto tidak valid.",
      isOversized ? 413 : 400,
      safeMeta
    );
  }
  const mimeType = validationFull.detectedMime;
  const ext = validationFull.ext || MIME_TO_EXT2[mimeType] || "jpg";
  return {
    buffer: sanitizedBuffer,
    mimeType,
    ext,
    sha256: validationFull.sha256,
    validation: safeMeta,
    status: validationFull.status
  };
}
function hmacSha256(key, data) {
  return crypto4.createHmac("sha256", key).update(data, "utf8").digest();
}
function sha256Hex(data) {
  return crypto4.createHash("sha256").update(data).digest("hex");
}
function buildS3SignedHeaders(params) {
  const s3 = getS3Config();
  if (!s3.configured) {
    throw new MediaStorageUnavailableError("Konfigurasi S3 private bucket belum lengkap.");
  }
  const base = s3.endpoint.replace(/\/+$/, "");
  const cleanKey = params.objectKey.replace(/^\/+/, "");
  const encodedKey = cleanKey.split("/").map((seg) => encodeURIComponent(seg)).join("/");
  const targetUrl = new URL(`${base}/${encodeURIComponent(s3.bucket)}/${encodedKey}`);
  const now = /* @__PURE__ */ new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(params.body);
  const canonicalHeadersList = [
    ["host", targetUrl.host],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", amzDate]
  ];
  if (params.contentType) {
    canonicalHeadersList.push(["content-type", params.contentType]);
  }
  canonicalHeadersList.sort((a, b) => a[0].localeCompare(b[0]));
  const canonicalHeaders = canonicalHeadersList.map(([k, v]) => `${k}:${v}
`).join("");
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(";");
  const canonicalRequest = [
    params.method,
    targetUrl.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join("\n");
  const credentialScope = `${dateStamp}/${s3.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join("\n");
  const kDate = hmacSha256(`AWS4${s3.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, s3.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto4.createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
  const headers = {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${s3.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  };
  if (params.contentType) {
    headers["Content-Type"] = params.contentType;
  }
  return { url: targetUrl.toString(), headers };
}
async function storePrivateMediaBuffer(params) {
  if (params.buffer.length > MAX_IMAGE_BYTES) {
    throw new MediaValidationError(
      `Ukuran file foto melebihi batas maksimal ${MAX_IMAGE_MB} MB.`,
      413
    );
  }
  if (params.buffer.length < MIN_IMAGE_BYTES) {
    throw new MediaValidationError("Ukuran file foto terlalu kecil atau kosong.", 400);
  }
  const status = getMediaStorageStatus();
  const isVercel = Boolean(process.env.VERCEL);
  const now = /* @__PURE__ */ new Date();
  const year = now.getUTCFullYear();
  const mediaId = `med-${Date.now()}-${crypto4.randomBytes(6).toString("hex")}`;
  const safePrefix = params.prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "evidence";
  const fileName = `${safePrefix}-${mediaId}.${params.ext}`;
  const folder = params.kind === "hasil_penanganan" ? "resolved" : "evidence";
  const pathname = `cigap/${folder}/${year}/${fileName}`;
  const createdAt = now.toISOString();
  const rawPreviewToken = crypto4.randomBytes(16).toString("hex");
  const accessTokenHash = crypto4.createHash("sha256").update(rawPreviewToken, "utf8").digest("hex");
  if (status.driver === "vercel_blob") {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      throw new MediaStorageUnavailableError(
        "Konfigurasi Vercel Blob belum lengkap: BLOB_READ_WRITE_TOKEN belum tersedia untuk CIGAP_MEDIA_DRIVER=vercel_blob."
      );
    }
    let putResult;
    try {
      putResult = await activeVercelBlobClient.put(pathname, params.buffer, {
        access: "private",
        contentType: params.mimeType,
        addRandomSuffix: false,
        allowOverwrite: false,
        token
      });
    } catch (err) {
      if (err instanceof MediaStorageUnavailableError) {
        throw err;
      }
      if (isVercelBlobError(err, BlobStoreSuspendedError, "BlobStoreSuspendedError")) {
        throw new MediaStorageUnavailableError(
          "Layanan penyimpanan foto privat sedang ditangguhkan sementara."
        );
      }
      if (isVercelBlobError(err, BlobFileTooLargeError, "BlobFileTooLargeError")) {
        throw new MediaValidationError(
          `Ukuran file foto melebihi batas maksimal ${MAX_IMAGE_MB} MB.`,
          413
        );
      }
      throw new MediaStorageUnavailableError(
        "Layanan penyimpanan foto privat (Vercel Blob) sedang tidak tersedia. Silakan coba beberapa saat lagi."
      );
    }
    const validationSummary2 = params.validation ? toReportPhotoValidationSummary(params.validation) : void 0;
    const record2 = {
      id: mediaId,
      storageProvider: "vercel_blob",
      blobPathname: putResult.pathname,
      originalUrl: putResult.url,
      isPrivate: true,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.length,
      sha256Hash: params.sha256,
      kind: params.kind,
      reportId: params.reportId || null,
      accessTokenHash,
      uploadedBy: params.uploadedBy || null,
      validationStatus: params.validation?.status,
      validationSummary: validationSummary2,
      createdAt
    };
    return {
      record: record2,
      proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`
    };
  }
  if (status.driver === "s3") {
    if (!status.s3Configured) {
      throw new MediaStorageUnavailableError(
        "Konfigurasi S3 Private Bucket belum lengkap untuk CIGAP_MEDIA_DRIVER=s3."
      );
    }
    const { url, headers } = buildS3SignedHeaders({
      method: "PUT",
      objectKey: pathname,
      body: params.buffer,
      contentType: params.mimeType
    });
    let res;
    try {
      res = await fetch(url, {
        method: "PUT",
        headers,
        body: new Uint8Array(params.buffer),
        signal: AbortSignal.timeout(15e3)
      });
    } catch {
      throw new MediaStorageUnavailableError(
        "Layanan penyimpanan foto privat (S3) tidak dapat dijangkau saat ini."
      );
    }
    if (!res.ok) {
      throw new MediaStorageUnavailableError(
        `Gagal mengunggah objek media ke S3 private bucket (HTTP ${res.status}).`
      );
    }
    const validationSummary2 = params.validation ? toReportPhotoValidationSummary(params.validation) : void 0;
    const record2 = {
      id: mediaId,
      storageProvider: "s3",
      blobPathname: pathname,
      isPrivate: true,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.length,
      sha256Hash: params.sha256,
      kind: params.kind,
      reportId: params.reportId || null,
      accessTokenHash,
      uploadedBy: params.uploadedBy || null,
      validationStatus: params.validation?.status,
      validationSummary: validationSummary2,
      createdAt
    };
    return {
      record: record2,
      proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`
    };
  }
  if (isVercel && process.env.CIGAP_ALLOW_EPHEMERAL_UPLOADS !== "true") {
    throw new MediaStorageUnavailableError(
      "Penyimpanan foto permanen (CIGAP_MEDIA_DRIVER=vercel_blob atau s3) belum diaktifkan pada Vercel. Unggahan ke filesystem sementara (/tmp) dinonaktifkan."
    );
  }
  if (!fs.existsSync(params.uploadsDir)) {
    fs.mkdirSync(params.uploadsDir, { recursive: true });
  }
  const resolvedBase = path.resolve(params.uploadsDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new MediaValidationError("Path berkas unggahan tidak valid.", 400);
  }
  fs.writeFileSync(resolvedTarget, params.buffer);
  const validationSummary = params.validation ? toReportPhotoValidationSummary(params.validation) : void 0;
  const record = {
    id: mediaId,
    storageProvider: "local_disk",
    blobPathname: fileName,
    originalUrl: `/uploads/${fileName}`,
    isPrivate: true,
    mimeType: params.mimeType,
    sizeBytes: params.buffer.length,
    sha256Hash: params.sha256,
    kind: params.kind,
    reportId: params.reportId || null,
    accessTokenHash,
    uploadedBy: params.uploadedBy || null,
    validationStatus: params.validation?.status,
    validationSummary,
    createdAt
  };
  return {
    record,
    proxyUrl: `/api/media/${mediaId}?t=${rawPreviewToken}`
  };
}
async function readPrivateMediaObject(record, uploadsDir) {
  if (record.storageProvider === "vercel_blob") {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      throw new MediaStorageUnavailableError(
        "Layanan penyimpanan foto privat belum tersedia untuk membaca objek Vercel Blob."
      );
    }
    const target = record.originalUrl || record.blobPathname;
    let blobResult;
    try {
      blobResult = await activeVercelBlobClient.get(target, {
        access: "private",
        token
      });
    } catch (err) {
      if (isVercelBlobError(err, BlobNotFoundError, "BlobNotFoundError")) {
        return null;
      }
      if (err instanceof MediaStorageUnavailableError) {
        throw err;
      }
      throw new MediaStorageUnavailableError(
        "Gagal menjangkau layanan Vercel Blob Private saat memuat foto."
      );
    }
    if (!blobResult) {
      return null;
    }
    if (blobResult.statusCode !== 200 || !blobResult.stream) {
      throw new MediaStorageUnavailableError(
        "Layanan Vercel Blob Private mengembalikan respons yang tidak dapat dibaca."
      );
    }
    const chunks = [];
    const reader = blobResult.stream.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
    } catch {
      throw new MediaStorageUnavailableError(
        "Aliran data foto dari Vercel Blob Private terputus saat dibaca."
      );
    } finally {
      reader.releaseLock();
    }
    return {
      buffer: Buffer.concat(chunks),
      mimeType: blobResult.blob.contentType || record.mimeType || "application/octet-stream"
    };
  }
  if (record.storageProvider === "s3") {
    const { url, headers } = buildS3SignedHeaders({
      method: "GET",
      objectKey: record.blobPathname,
      body: ""
    });
    let res;
    try {
      res = await fetch(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(15e3)
      });
    } catch {
      throw new MediaStorageUnavailableError(
        "Gagal menjangkau layanan S3 Private Bucket saat memuat foto."
      );
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new MediaStorageUnavailableError(
        `Layanan S3 Private Bucket mengembalikan HTTP ${res.status}.`
      );
    }
    const ab = await res.arrayBuffer();
    return {
      buffer: Buffer.from(ab),
      mimeType: res.headers.get("content-type") || record.mimeType || "application/octet-stream"
    };
  }
  if (record.storageProvider === "local_disk") {
    const resolvedBase = path.resolve(uploadsDir);
    const safeFile = path.basename(record.blobPathname);
    const resolvedPath = path.resolve(resolvedBase, safeFile);
    if (!resolvedPath.startsWith(resolvedBase + path.sep) || !fs.existsSync(resolvedPath)) {
      return null;
    }
    return {
      buffer: fs.readFileSync(resolvedPath),
      mimeType: record.mimeType || "application/octet-stream"
    };
  }
  return null;
}
function sleepMs(ms) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function sanitizeCleanupError(err) {
  const raw = err instanceof Error ? err.message : String(err || "Unknown cleanup error");
  const activeToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  const withoutExactToken = activeToken ? raw.split(activeToken).join("[REDACTED_BLOB_TOKEN]") : raw;
  return withoutExactToken.replace(/vercel_blob_rw_[A-Za-z0-9_-]+/gi, "[REDACTED_BLOB_TOKEN]").replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]").slice(0, 200);
}
async function deletePrivateMediaObject(record, uploadsDir, options = {}) {
  if (record.storageProvider === "static_asset") {
    return { deleted: false, skipped: true, attempts: 0 };
  }
  const maxRetries = Math.max(0, Math.min(options.maxRetries ?? 2, 5));
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 150);
  if (record.storageProvider === "vercel_blob") {
    const target = (record.originalUrl || record.blobPathname || "").trim();
    if (!target) {
      return {
        deleted: false,
        skipped: true,
        attempts: 0,
        error: "Target objek Vercel Blob kosong."
      };
    }
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      return {
        deleted: false,
        retryable: true,
        attempts: 0,
        error: "BLOB_READ_WRITE_TOKEN tidak tersedia saat pembersihan objek Blob."
      };
    }
    let lastError = "";
    for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
      try {
        await activeVercelBlobClient.del(target, { token });
        return { deleted: true, attempts: attempt };
      } catch (err) {
        if (isVercelBlobError(err, BlobNotFoundError, "BlobNotFoundError")) {
          return { deleted: true, attempts: attempt };
        }
        lastError = sanitizeCleanupError(err);
        if (attempt <= maxRetries) {
          await sleepMs(retryDelayMs * attempt);
        }
      }
    }
    return {
      deleted: false,
      retryable: true,
      attempts: maxRetries + 1,
      error: lastError || "Gagal menghapus objek pada Vercel Blob."
    };
  }
  if (record.storageProvider === "s3") {
    const objectKey = (record.blobPathname || "").trim();
    if (!objectKey) {
      return { deleted: false, skipped: true, attempts: 0 };
    }
    const s3 = getS3Config();
    if (!s3.configured) {
      return {
        deleted: false,
        retryable: true,
        attempts: 0,
        error: "Konfigurasi S3 tidak lengkap saat pembersihan objek."
      };
    }
    let lastError = "";
    for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
      try {
        const { url, headers } = buildS3SignedHeaders({
          method: "DELETE",
          objectKey,
          body: ""
        });
        const res = await fetch(url, {
          method: "DELETE",
          headers,
          signal: AbortSignal.timeout(1e4)
        });
        if (res.ok || res.status === 404 || res.status === 204) {
          return { deleted: true, attempts: attempt };
        }
        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = sanitizeCleanupError(err);
      }
      if (attempt <= maxRetries) {
        await sleepMs(retryDelayMs * attempt);
      }
    }
    return {
      deleted: false,
      retryable: true,
      attempts: maxRetries + 1,
      error: lastError || "Gagal menghapus objek pada S3 Private Bucket."
    };
  }
  if (record.storageProvider === "local_disk") {
    const resolvedBase = path.resolve(uploadsDir);
    const safeFile = path.basename(record.blobPathname || "");
    if (!safeFile) {
      return { deleted: false, skipped: true, attempts: 0 };
    }
    const resolvedPath = path.resolve(resolvedBase, safeFile);
    if (!resolvedPath.startsWith(resolvedBase + path.sep)) {
      return {
        deleted: false,
        skipped: true,
        attempts: 0,
        error: "Path berkas lokal di luar direktori unggahan."
      };
    }
    if (!fs.existsSync(resolvedPath)) {
      return { deleted: true, attempts: 1 };
    }
    try {
      fs.unlinkSync(resolvedPath);
      return { deleted: true, attempts: 1 };
    } catch (err) {
      return {
        deleted: false,
        retryable: true,
        attempts: 1,
        error: sanitizeCleanupError(err)
      };
    }
  }
  return { deleted: false, skipped: true, attempts: 0 };
}
async function processPendingMediaCleanups(queue, uploadsDir, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const maxBatch = Math.max(1, Math.min(options.maxBatch ?? 10, 50));
  const retryDelayMs = options.retryDelayMs ?? 100;
  const remaining = [];
  const succeededIds = [];
  const failedIds = [];
  const exhaustedIds = [];
  let processedCount = 0;
  for (const item of queue) {
    const dueMs = Date.parse(item.nextRetryAt || "");
    const isDue = !Number.isFinite(dueMs) || dueMs <= nowMs;
    if (!isDue || processedCount >= maxBatch) {
      remaining.push(item);
      continue;
    }
    processedCount += 1;
    const result = await deletePrivateMediaObject(
      {
        id: item.id,
        storageProvider: item.storageProvider,
        blobPathname: item.target,
        originalUrl: item.storageProvider === "vercel_blob" ? item.target : void 0
      },
      uploadsDir,
      { maxRetries: 1, retryDelayMs }
    );
    if (result.deleted || result.skipped) {
      succeededIds.push(item.id);
      continue;
    }
    const nextAttempts = item.attempts + Math.max(1, result.attempts);
    if (nextAttempts >= item.maxAttempts) {
      exhaustedIds.push(item.id);
      remaining.push({
        ...item,
        attempts: nextAttempts,
        lastError: result.error || item.lastError,
        nextRetryAt: new Date(nowMs + 24 * 60 * 60 * 1e3).toISOString()
      });
    } else {
      failedIds.push(item.id);
      const backoffMs = Math.min(60 * 60 * 1e3, 5 * 60 * 1e3 * nextAttempts);
      remaining.push({
        ...item,
        attempts: nextAttempts,
        lastError: result.error || item.lastError,
        nextRetryAt: new Date(nowMs + backoffMs).toISOString()
      });
    }
  }
  return { remaining, succeededIds, failedIds, exhaustedIds };
}
async function probeMediaStorageConnectivity() {
  const status = getMediaStorageStatus();
  if (status.driver === "vercel_blob") {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      return { ok: false, detail: "BLOB_READ_WRITE_TOKEN belum diatur." };
    }
    if (!token.startsWith("vercel_blob_rw_") || token.length < 24) {
      return {
        ok: false,
        detail: "Format BLOB_READ_WRITE_TOKEN tidak sesuai standar token Vercel Blob."
      };
    }
    try {
      await activeVercelBlobClient.list({ limit: 1, token });
      return { ok: true, detail: "Vercel Blob Private Storage terhubung dan kredensial terverifikasi." };
    } catch (err) {
      if (isVercelBlobError(err, BlobStoreSuspendedError, "BlobStoreSuspendedError")) {
        return { ok: false, detail: "Vercel Blob Store sedang ditangguhkan (suspended)." };
      }
      if (isVercelBlobError(err, BlobStoreNotFoundError, "BlobStoreNotFoundError")) {
        return { ok: false, detail: "Vercel Blob Store tidak ditemukan untuk token ini." };
      }
      return {
        ok: false,
        detail: "Token Vercel Blob ditolak atau layanan tidak dapat dijangkau."
      };
    }
  }
  if (status.driver === "s3") {
    if (!status.s3Configured) {
      return { ok: false, detail: "Kredensial S3 belum lengkap." };
    }
    try {
      const { url, headers } = buildS3SignedHeaders({
        method: "HEAD",
        objectKey: "cigap/__preflight_probe_nonexistent__.txt",
        body: ""
      });
      const res = await fetch(url, {
        method: "HEAD",
        headers,
        signal: AbortSignal.timeout(8e3)
      });
      if (res.ok || res.status === 404) {
        return { ok: true, detail: "S3 Private Bucket terhubung dan kredensial valid." };
      }
      return {
        ok: false,
        detail: `S3 Private Bucket mengembalikan HTTP ${res.status}. Periksa akses bucket & kredensial.`
      };
    } catch {
      return { ok: false, detail: "Gagal menjangkau endpoint S3 Private Bucket." };
    }
  }
  return { ok: false, detail: status.statusMessage };
}
function extractMediaIdFromUrl(url) {
  if (!url || typeof url !== "string") return null;
  const match = url.match(/^\/api\/media\/(med-[a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

// server/reportRelations.ts
function canonicalPairKey(a, b) {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}
function canonicalPairTuple(a, b) {
  return a < b ? [a, b] : [b, a];
}
function buildDeterministicRelationId(primaryId, relatedId) {
  return `rel:${primaryId}:${relatedId}`;
}
function toIsoStringSafe(raw) {
  if (!raw) return (/* @__PURE__ */ new Date()).toISOString();
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? (/* @__PURE__ */ new Date()).toISOString() : raw.toISOString();
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : (/* @__PURE__ */ new Date()).toISOString();
}
function toTimestampMs(raw) {
  if (!raw) return 0;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? 0 : raw.getTime();
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}
function statusOrderRank(status) {
  switch (status) {
    case "unlinked":
      return 0;
    case "not_duplicate":
      return 1;
    case "related_pending":
      return 2;
    case "confirmed_supporting":
      return 3;
  }
}
function sortPgRelationRowsChronologically(rows) {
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
function buildConfirmedEdgeGraph(reports, extraRelationRows = []) {
  const childrenByPrimary = /* @__PURE__ */ new Map();
  const primariesBySupporting = /* @__PURE__ */ new Map();
  const activePairs = /* @__PURE__ */ new Set();
  const addEdge = (primaryId, supportingId) => {
    if (!primaryId || !supportingId || primaryId === supportingId) return;
    activePairs.add(`${primaryId}->${supportingId}`);
    const ch = childrenByPrimary.get(primaryId) || /* @__PURE__ */ new Set();
    ch.add(supportingId);
    childrenByPrimary.set(primaryId, ch);
    const pr = primariesBySupporting.get(supportingId) || /* @__PURE__ */ new Set();
    pr.add(primaryId);
    primariesBySupporting.set(supportingId, pr);
  };
  if (extraRelationRows.length > 0) {
    const ordered = sortPgRelationRowsChronologically(extraRelationRows);
    const pairStatus = /* @__PURE__ */ new Map();
    for (const row of ordered) {
      if (!row.primary_report_id || !row.related_report_id) continue;
      if (row.primary_report_id === row.related_report_id) continue;
      pairStatus.set(canonicalPairKey(row.primary_report_id, row.related_report_id), row);
    }
    for (const row of pairStatus.values()) {
      if (row.relation_status === "confirmed_supporting") {
        addEdge(row.primary_report_id, row.related_report_id);
      }
    }
  } else {
    for (const r of reports) {
      if (r.status === "ditolak") continue;
      const rel = r.reportRelation;
      if (rel?.relationStatus === "confirmed_supporting") {
        const primary = (r.primaryReportId ?? rel.primaryReportId ?? "").trim();
        if (primary && primary !== r.id) {
          addEdge(primary, r.id);
        }
        if (Array.isArray(rel.supportingReportIds)) {
          for (const sid of rel.supportingReportIds) {
            if (typeof sid === "string" && sid.trim() && sid.trim() !== r.id) {
              addEdge(r.id, sid.trim());
            }
          }
        }
      }
    }
  }
  return { childrenByPrimary, primariesBySupporting };
}
function isReachableInGraph(adjacency, startId, targetId) {
  if (startId === targetId) return true;
  const visited = /* @__PURE__ */ new Set([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const curr = queue.shift();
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
function validateConfirmSupportingGraph(reports, primaryId, supportingId, extraRelationRows = []) {
  if (!primaryId || !supportingId || primaryId === supportingId) {
    return {
      ok: false,
      statusCode: 400,
      code: "SELF_LINK",
      error: "Laporan tidak dapat dihubungkan dengan dirinya sendiri."
    };
  }
  const byId = new Map(reports.map((r) => [r.id, r]));
  const primaryRep = byId.get(primaryId);
  const supportingRep = byId.get(supportingId);
  if (primaryRep?.status === "ditolak" || supportingRep?.status === "ditolak") {
    return {
      ok: false,
      statusCode: 400,
      code: "REJECTED_REPORT",
      error: "Laporan yang berstatus ditolak tidak dapat dikonfirmasi sebagai relasi aktif."
    };
  }
  const graph = buildConfirmedEdgeGraph(reports, extraRelationRows);
  if (graph.childrenByPrimary.get(supportingId)?.has(primaryId) || graph.primariesBySupporting.get(primaryId)?.has(supportingId)) {
    return {
      ok: false,
      statusCode: 409,
      code: "REVERSE_RELATION_CONFLICT",
      error: `Laporan #${primaryId} saat ini berstatus laporan pendukung dari #${supportingId}. Batalkan relasi tersebut terlebih dahulu sebelum membalik arah relasi.`
    };
  }
  const existingPrimariesOfSupporting = Array.from(
    graph.primariesBySupporting.get(supportingId) || []
  ).filter((pid) => pid !== primaryId);
  if (existingPrimariesOfSupporting.length > 0) {
    return {
      ok: false,
      statusCode: 409,
      code: "MULTIPLE_PRIMARY_CONFLICT",
      error: `Laporan #${supportingId} sudah terhubung sebagai pendukung dari laporan utama #${existingPrimariesOfSupporting[0]}. Satu laporan pendukung tidak boleh memiliki lebih dari satu laporan utama.`
    };
  }
  const existingPrimariesOfPrimary = Array.from(
    graph.primariesBySupporting.get(primaryId) || []
  ).filter((pid) => pid !== supportingId);
  if (existingPrimariesOfPrimary.length > 0) {
    return {
      ok: false,
      statusCode: 409,
      code: "PRIMARY_IS_SUPPORTING",
      error: `Laporan #${primaryId} saat ini berstatus laporan pendukung dari #${existingPrimariesOfPrimary[0]}. Batalkan relasi tersebut terlebih dahulu.`
    };
  }
  const existingChildrenOnSupporting = Array.from(
    graph.childrenByPrimary.get(supportingId) || []
  ).filter((cid) => cid !== primaryId);
  if (existingChildrenOnSupporting.length > 0) {
    return {
      ok: false,
      statusCode: 409,
      code: "SUPPORTING_HAS_CHILDREN",
      error: `Laporan #${supportingId} sudah menjadi laporan utama bagi ${existingChildrenOnSupporting.length} laporan pendukung lain.`
    };
  }
  if (isReachableInGraph(graph.childrenByPrimary, supportingId, primaryId)) {
    return {
      ok: false,
      statusCode: 409,
      code: "RELATION_CYCLE_DETECTED",
      error: `Relasi antara #${primaryId} dan #${supportingId} ditolak karena membentuk siklus relasi laporan.`
    };
  }
  return { ok: true };
}
function validateMarkRelatedGraph(reports, reportAId, reportBId, extraRelationRows = []) {
  if (!reportAId || !reportBId || reportAId === reportBId) {
    return {
      ok: false,
      statusCode: 400,
      code: "SELF_LINK",
      error: "Laporan tidak dapat dihubungkan dengan dirinya sendiri."
    };
  }
  const byId = new Map(reports.map((r) => [r.id, r]));
  const repA = byId.get(reportAId);
  const repB = byId.get(reportBId);
  if (repA?.status === "ditolak" || repB?.status === "ditolak") {
    return {
      ok: false,
      statusCode: 400,
      code: "REJECTED_REPORT",
      error: "Laporan yang berstatus ditolak tidak dapat ditandai sebagai relasi aktif."
    };
  }
  const graph = buildConfirmedEdgeGraph(reports, extraRelationRows);
  const alreadyConfirmedPair = graph.childrenByPrimary.get(reportAId)?.has(reportBId) || graph.childrenByPrimary.get(reportBId)?.has(reportAId);
  if (alreadyConfirmedPair) {
    return {
      ok: false,
      statusCode: 409,
      code: "ALREADY_CONFIRMED_PAIR",
      error: `Laporan #${reportAId} dan #${reportBId} sudah terkonfirmasi sebagai relasi utama-pendukung. Gunakan batalkan relasi terlebih dahulu jika ingin mengubah status.`
    };
  }
  return { ok: true };
}
function buildManualCandidateEntry(owner, other, reviewStatus, meta) {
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
    similarityScore: reviewStatus === "confirmed_related" ? 60 : 0,
    riskLevel: reviewStatus === "confirmed_related" ? "medium" : "low",
    matchReasons: ["Ditinjau manual oleh petugas posko."],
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
      candidateCompleted: other.status === "selesai"
    },
    checkedAt: meta.reviewedAt,
    reviewStatus,
    reviewedBy: meta.reviewedBy,
    reviewedAt: meta.reviewedAt,
    reviewNote: meta.reviewNote
  };
}
function hydrateReportsWithPgRelations(reports, relationRows) {
  const reportById = new Map(reports.map((r) => [r.id, r]));
  const orderedRows = sortPgRelationRowsChronologically(relationRows);
  const latestByPair = /* @__PURE__ */ new Map();
  for (const row of orderedRows) {
    if (!row.primary_report_id || !row.related_report_id) continue;
    if (row.primary_report_id === row.related_report_id) continue;
    if (!reportById.has(row.primary_report_id) || !reportById.has(row.related_report_id)) {
      continue;
    }
    latestByPair.set(canonicalPairKey(row.primary_report_id, row.related_report_id), row);
  }
  const confirmedRows = Array.from(latestByPair.values()).filter(
    (r) => r.relation_status === "confirmed_supporting"
  );
  const supportingOfPrimary = /* @__PURE__ */ new Map();
  const primaryOfSupporting = /* @__PURE__ */ new Map();
  const latestConfirmedRowByPrimary = /* @__PURE__ */ new Map();
  for (const row of confirmedRows) {
    const primaryId = row.primary_report_id;
    const supportingId = row.related_report_id;
    if (primaryOfSupporting.has(supportingId)) continue;
    if (primaryOfSupporting.has(primaryId)) continue;
    if ((supportingOfPrimary.get(supportingId) || []).length > 0) continue;
    const children = supportingOfPrimary.get(primaryId) || [];
    if (children.includes(supportingId)) continue;
    const childrenAdjacency = /* @__PURE__ */ new Map();
    for (const [pid, sids] of supportingOfPrimary.entries()) {
      childrenAdjacency.set(pid, new Set(sids));
    }
    if (isReachableInGraph(childrenAdjacency, supportingId, primaryId)) continue;
    primaryOfSupporting.set(supportingId, row);
    supportingOfPrimary.set(primaryId, [...children, supportingId]);
    latestConfirmedRowByPrimary.set(primaryId, row);
  }
  const pendingRowsByReport = /* @__PURE__ */ new Map();
  const notDupRowsByReport = /* @__PURE__ */ new Map();
  const unlinkedRowsByReport = /* @__PURE__ */ new Map();
  const pairStateForReport = /* @__PURE__ */ new Map();
  for (const row of latestByPair.values()) {
    const pushMap = (map, key) => {
      const list = map.get(key) || [];
      list.push(row);
      map.set(key, list);
    };
    const setPeer = (ownerId, peerId) => {
      const m = pairStateForReport.get(ownerId) || /* @__PURE__ */ new Map();
      m.set(peerId, row);
      pairStateForReport.set(ownerId, m);
    };
    setPeer(row.primary_report_id, row.related_report_id);
    setPeer(row.related_report_id, row.primary_report_id);
    if (row.relation_status === "related_pending") {
      pushMap(pendingRowsByReport, row.primary_report_id);
      pushMap(pendingRowsByReport, row.related_report_id);
    } else if (row.relation_status === "not_duplicate") {
      pushMap(notDupRowsByReport, row.primary_report_id);
      pushMap(notDupRowsByReport, row.related_report_id);
    } else if (row.relation_status === "unlinked") {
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
    let nextRelation;
    let nextPrimaryReportId = null;
    const nextSupportingCount = supportingIds.length;
    if (supportingIds.length > 0) {
      nextRelation = {
        relationRole: "primary",
        primaryReportId: null,
        supportingReportIds: supportingIds,
        relationStatus: "confirmed_supporting",
        relationUpdatedAt: toIsoStringSafe(asPrimaryRow?.updated_at ?? asPrimaryRow?.created_at),
        relationUpdatedBy: asPrimaryRow?.updated_by || report.reportRelation?.relationUpdatedBy,
        relationReason: asPrimaryRow?.reason ?? report.reportRelation?.relationReason
      };
    } else if (asSupportingRow) {
      nextPrimaryReportId = asSupportingRow.primary_report_id;
      nextRelation = {
        relationRole: "supporting",
        primaryReportId: asSupportingRow.primary_report_id,
        supportingReportIds: [],
        relationStatus: "confirmed_supporting",
        relationUpdatedAt: toIsoStringSafe(asSupportingRow.updated_at ?? asSupportingRow.created_at),
        relationUpdatedBy: asSupportingRow.updated_by || report.reportRelation?.relationUpdatedBy,
        relationReason: asSupportingRow.reason ?? report.reportRelation?.relationReason
      };
    } else if (latestPendingRow) {
      nextRelation = {
        relationRole: null,
        primaryReportId: null,
        supportingReportIds: [],
        relationStatus: "related_pending",
        relationUpdatedAt: toIsoStringSafe(latestPendingRow.updated_at ?? latestPendingRow.created_at),
        relationUpdatedBy: latestPendingRow.updated_by,
        relationReason: latestPendingRow.reason ?? void 0
      };
    } else if (latestNotDupRow && (!latestUnlinkedRow || toTimestampMs(latestNotDupRow.updated_at) >= toTimestampMs(latestUnlinkedRow.updated_at))) {
      nextRelation = {
        relationRole: null,
        primaryReportId: null,
        supportingReportIds: [],
        relationStatus: "not_duplicate",
        relationUpdatedAt: toIsoStringSafe(latestNotDupRow.updated_at ?? latestNotDupRow.created_at),
        relationUpdatedBy: latestNotDupRow.updated_by,
        relationReason: latestNotDupRow.reason ?? void 0
      };
    } else if (latestUnlinkedRow) {
      nextRelation = {
        relationRole: null,
        primaryReportId: null,
        supportingReportIds: [],
        relationStatus: "none",
        relationUpdatedAt: toIsoStringSafe(latestUnlinkedRow.updated_at ?? latestUnlinkedRow.created_at),
        relationUpdatedBy: latestUnlinkedRow.updated_by,
        relationReason: latestUnlinkedRow.reason ?? void 0
      };
    } else {
      nextRelation = {
        relationRole: null,
        primaryReportId: null,
        supportingReportIds: [],
        relationStatus: "none"
      };
    }
    const peers = pairStateForReport.get(report.id);
    let nextDuplicateAnalysis = report.duplicateAnalysis;
    if (peers && peers.size > 0) {
      const existingCandidates = Array.isArray(report.duplicateAnalysis?.candidates) ? report.duplicateAnalysis.candidates : [];
      const seenPeers = /* @__PURE__ */ new Set();
      const updatedCandidates = existingCandidates.map((cand) => {
        seenPeers.add(cand.candidateReportId);
        const relRow = peers.get(cand.candidateReportId);
        if (!relRow) {
          if (cand.reviewStatus === "confirmed_related") {
            return { ...cand, reviewStatus: "unlinked" };
          }
          return cand;
        }
        const mappedReviewStatus = relRow.relation_status === "confirmed_supporting" || relRow.relation_status === "related_pending" ? "confirmed_related" : relRow.relation_status === "not_duplicate" ? "not_duplicate" : "unlinked";
        return {
          ...cand,
          reviewStatus: mappedReviewStatus,
          reviewedBy: relRow.updated_by || cand.reviewedBy,
          reviewedAt: toIsoStringSafe(relRow.updated_at ?? relRow.created_at),
          reviewNote: relRow.reason ?? cand.reviewNote
        };
      });
      for (const [peerId, relRow] of peers.entries()) {
        if (seenPeers.has(peerId)) continue;
        const peerReport = reportById.get(peerId);
        if (!peerReport) continue;
        const mappedReviewStatus = relRow.relation_status === "confirmed_supporting" || relRow.relation_status === "related_pending" ? "confirmed_related" : relRow.relation_status === "not_duplicate" ? "not_duplicate" : "unlinked";
        updatedCandidates.push(
          buildManualCandidateEntry(report, peerReport, mappedReviewStatus, {
            reviewedBy: relRow.updated_by || "Posko CiGap",
            reviewedAt: toIsoStringSafe(relRow.updated_at ?? relRow.created_at),
            reviewNote: relRow.reason ?? void 0
          })
        );
      }
      if (updatedCandidates.length > 0) {
        const base = report.duplicateAnalysis || {
          overallRisk: "low",
          topScore: 0,
          radiusMeters: 250,
          checkedAt: nextRelation.relationUpdatedAt || (/* @__PURE__ */ new Date()).toISOString(),
          candidates: []
        };
        nextDuplicateAnalysis = {
          ...base,
          candidates: updatedCandidates
        };
      }
    } else if (report.duplicateAnalysis?.candidates?.some((c) => c.reviewStatus === "confirmed_related")) {
      nextDuplicateAnalysis = {
        ...report.duplicateAnalysis,
        candidates: report.duplicateAnalysis.candidates.map(
          (c) => c.reviewStatus === "confirmed_related" ? { ...c, reviewStatus: "unlinked" } : c
        )
      };
    }
    return {
      ...report,
      primaryReportId: nextPrimaryReportId,
      supportingReportCount: nextSupportingCount,
      reportRelation: nextRelation,
      duplicateAnalysis: nextDuplicateAnalysis
    };
  });
}
function buildDesiredReportRelationSyncPlan(reports, existingPgRows, options = {}) {
  const reportById = new Map(reports.map((r) => [r.id, r]));
  const validReportIds = new Set(reports.map((r) => r.id));
  const upsertsByDirectionalKey = /* @__PURE__ */ new Map();
  const setRecord = (rec) => {
    if (rec.primaryReportId === rec.relatedReportId) return;
    if (!validReportIds.has(rec.primaryReportId) || !validReportIds.has(rec.relatedReportId)) return;
    upsertsByDirectionalKey.set(`${rec.primaryReportId}->${rec.relatedReportId}`, rec);
  };
  const confirmedEdges = /* @__PURE__ */ new Map();
  for (const r of reports) {
    if (r.status === "ditolak") continue;
    const rel = r.reportRelation;
    if (rel?.relationStatus === "confirmed_supporting") {
      const pId = (r.primaryReportId ?? rel.primaryReportId ?? "").trim();
      if (pId && pId !== r.id && validReportIds.has(pId)) {
        const primaryRep = reportById.get(pId);
        if (primaryRep && primaryRep.status !== "ditolak") {
          confirmedEdges.set(`${pId}->${r.id}`, {
            primaryId: pId,
            supportingId: r.id,
            updatedBy: rel.relationUpdatedBy || primaryRep.reportRelation?.relationUpdatedBy || "Posko CiGap",
            reason: rel.relationReason ?? primaryRep.reportRelation?.relationReason ?? null
          });
        }
      }
      if (Array.isArray(rel.supportingReportIds)) {
        for (const sidRaw of rel.supportingReportIds) {
          const sid = typeof sidRaw === "string" ? sidRaw.trim() : "";
          if (!sid || sid === r.id || !validReportIds.has(sid)) continue;
          const supRep = reportById.get(sid);
          if (!supRep || supRep.status === "ditolak") continue;
          if (options.idempotentMigrationMode && supRep.primaryReportId && supRep.primaryReportId !== r.id) {
            continue;
          }
          if (!confirmedEdges.has(`${r.id}->${sid}`)) {
            confirmedEdges.set(`${r.id}->${sid}`, {
              primaryId: r.id,
              supportingId: sid,
              updatedBy: rel.relationUpdatedBy || supRep.reportRelation?.relationUpdatedBy || "Posko CiGap",
              reason: rel.relationReason ?? supRep.reportRelation?.relationReason ?? null
            });
          }
        }
      }
    }
  }
  if (!options.idempotentMigrationMode) {
    const primariesSeenForSupporting = /* @__PURE__ */ new Map();
    const childrenSeen = /* @__PURE__ */ new Map();
    for (const edge of confirmedEdges.values()) {
      const prevPrimary = primariesSeenForSupporting.get(edge.supportingId);
      if (prevPrimary && prevPrimary !== edge.primaryId) {
        throw new Error(
          `Konflik relasi PostgreSQL: laporan #${edge.supportingId} memiliki lebih dari satu laporan utama (#${prevPrimary} dan #${edge.primaryId}).`
        );
      }
      primariesSeenForSupporting.set(edge.supportingId, edge.primaryId);
      const ch = childrenSeen.get(edge.primaryId) || /* @__PURE__ */ new Set();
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
  const confirmedPairKeys = /* @__PURE__ */ new Set();
  for (const edge of confirmedEdges.values()) {
    confirmedPairKeys.add(canonicalPairKey(edge.primaryId, edge.supportingId));
    setRecord({
      id: buildDeterministicRelationId(edge.primaryId, edge.supportingId),
      primaryReportId: edge.primaryId,
      relatedReportId: edge.supportingId,
      relationStatus: "confirmed_supporting",
      updatedBy: edge.updatedBy,
      reason: edge.reason
    });
    const oppositeExisting = existingPgRows.find(
      (row) => row.primary_report_id === edge.supportingId && row.related_report_id === edge.primaryId && row.relation_status !== "unlinked"
    );
    if (oppositeExisting) {
      setRecord({
        id: oppositeExisting.id,
        primaryReportId: oppositeExisting.primary_report_id,
        relatedReportId: oppositeExisting.related_report_id,
        relationStatus: "unlinked",
        updatedBy: edge.updatedBy,
        reason: "Arah relasi diperbarui pada transaksi terbaru"
      });
    }
  }
  const existingByPair = /* @__PURE__ */ new Map();
  for (const row of existingPgRows) {
    const key = canonicalPairKey(row.primary_report_id, row.related_report_id);
    const list = existingByPair.get(key) || [];
    list.push(row);
    existingByPair.set(key, list);
  }
  const intentByPair = /* @__PURE__ */ new Map();
  for (const r of reports) {
    const cands = r.duplicateAnalysis?.candidates;
    if (!Array.isArray(cands)) continue;
    for (const c of cands) {
      if (!c || !c.candidateReportId || c.candidateReportId === r.id) continue;
      if (!validReportIds.has(c.candidateReportId)) continue;
      if (c.reviewStatus === "pending") continue;
      const key = canonicalPairKey(r.id, c.candidateReportId);
      if (confirmedPairKeys.has(key)) continue;
      const [pairFirst, pairSecond] = canonicalPairTuple(r.id, c.candidateReportId);
      const tsMs = Math.max(
        toTimestampMs(c.reviewedAt),
        toTimestampMs(r.reportRelation?.relationUpdatedAt)
      );
      const nextIntent = {
        pairFirst,
        pairSecond,
        reviewStatus: c.reviewStatus,
        reviewedAtMs: tsMs,
        updatedBy: c.reviewedBy || r.reportRelation?.relationUpdatedBy || "Posko CiGap",
        reason: c.reviewNote ?? r.reportRelation?.relationReason ?? null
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
    if (intent.reviewStatus === "confirmed_related") {
      const bothNonRejected = repFirst?.status !== "ditolak" && repSecond?.status !== "ditolak";
      if (bothNonRejected) {
        const canonicalExisting = existingRows.find(
          (row) => row.primary_report_id === intent.pairFirst && row.related_report_id === intent.pairSecond
        );
        setRecord({
          id: canonicalExisting?.id || buildDeterministicRelationId(intent.pairFirst, intent.pairSecond),
          primaryReportId: intent.pairFirst,
          relatedReportId: intent.pairSecond,
          relationStatus: "related_pending",
          updatedBy: intent.updatedBy,
          reason: intent.reason
        });
        for (const row of existingRows) {
          if ((row.primary_report_id !== intent.pairFirst || row.related_report_id !== intent.pairSecond) && row.relation_status !== "unlinked") {
            setRecord({
              id: row.id,
              primaryReportId: row.primary_report_id,
              relatedReportId: row.related_report_id,
              relationStatus: "unlinked",
              updatedBy: intent.updatedBy,
              reason: intent.reason
            });
          }
        }
      } else {
        for (const row of existingRows) {
          if (row.relation_status === "confirmed_supporting" || row.relation_status === "related_pending") {
            setRecord({
              id: row.id,
              primaryReportId: row.primary_report_id,
              relatedReportId: row.related_report_id,
              relationStatus: "unlinked",
              updatedBy: intent.updatedBy,
              reason: intent.reason
            });
          }
        }
      }
      continue;
    }
    if (intent.reviewStatus === "not_duplicate") {
      const targetRow = existingRows.find(
        (row) => row.primary_report_id === intent.pairFirst && row.related_report_id === intent.pairSecond
      ) || existingRows[0];
      if (targetRow) {
        setRecord({
          id: targetRow.id,
          primaryReportId: targetRow.primary_report_id,
          relatedReportId: targetRow.related_report_id,
          relationStatus: "not_duplicate",
          updatedBy: intent.updatedBy,
          reason: intent.reason
        });
        for (const row of existingRows) {
          if (row.id !== targetRow.id && row.relation_status !== "unlinked") {
            setRecord({
              id: row.id,
              primaryReportId: row.primary_report_id,
              relatedReportId: row.related_report_id,
              relationStatus: "unlinked",
              updatedBy: intent.updatedBy,
              reason: intent.reason
            });
          }
        }
      } else {
        setRecord({
          id: buildDeterministicRelationId(intent.pairFirst, intent.pairSecond),
          primaryReportId: intent.pairFirst,
          relatedReportId: intent.pairSecond,
          relationStatus: "not_duplicate",
          updatedBy: intent.updatedBy,
          reason: intent.reason
        });
      }
      continue;
    }
    if (intent.reviewStatus === "unlinked") {
      if (existingRows.length > 0) {
        for (const row of existingRows) {
          setRecord({
            id: row.id,
            primaryReportId: row.primary_report_id,
            relatedReportId: row.related_report_id,
            relationStatus: "unlinked",
            updatedBy: intent.updatedBy,
            reason: intent.reason
          });
        }
      } else {
        setRecord({
          id: buildDeterministicRelationId(intent.pairFirst, intent.pairSecond),
          primaryReportId: intent.pairFirst,
          relatedReportId: intent.pairSecond,
          relationStatus: "unlinked",
          updatedBy: intent.updatedBy,
          reason: intent.reason
        });
      }
    }
  }
  for (const row of existingPgRows) {
    if (!validReportIds.has(row.primary_report_id) || !validReportIds.has(row.related_report_id)) {
      continue;
    }
    const dirKey = `${row.primary_report_id}->${row.related_report_id}`;
    if (upsertsByDirectionalKey.has(dirKey)) continue;
    if (row.relation_status === "confirmed_supporting" || row.relation_status === "related_pending") {
      setRecord({
        id: row.id,
        primaryReportId: row.primary_report_id,
        relatedReportId: row.related_report_id,
        relationStatus: "unlinked",
        updatedBy: reportById.get(row.related_report_id)?.reportRelation?.relationUpdatedBy || reportById.get(row.primary_report_id)?.reportRelation?.relationUpdatedBy || row.updated_by || "Posko CiGap",
        reason: reportById.get(row.related_report_id)?.reportRelation?.relationReason || "Relasi dinonaktifkan saat sinkronisasi status laporan"
      });
    }
  }
  return Array.from(upsertsByDirectionalKey.values());
}

// server/postgresRepo.ts
var { Pool: PgPool } = pg;
var REQUIRED_POSTGRES_TABLES = [
  "staff_users",
  "staff_sessions",
  "warga_pelapor",
  "laporan",
  "laporan_foto",
  "laporan_timeline",
  "report_supports",
  "notifications",
  "idempotency_records",
  "ticket_sequences",
  "otp_challenges",
  "push_subscriptions",
  "notification_deliveries",
  "email_suppression_list",
  "audit_logs",
  "system_settings",
  "media_objects",
  "webhook_events",
  "otp_rate_limits",
  "schema_migrations"
];
var cachedPool = null;
var cachedPoolUrl = null;
var activePgTxClientStorage = new AsyncLocalStorage();
var CIGAP_PG_MUTATION_ADVISORY_LOCK_KEY = 420260711;
var DEFAULT_RUNTIME_POOL_TIMEOUTS = {
  connectionTimeoutMs: 8e3,
  idleTimeoutMs: 1e4,
  queryTimeoutMs: 15e3,
  statementTimeoutMs: 15e3
};
function getActivePgTxClient() {
  return activePgTxClientStorage.getStore();
}
function getConfiguredStorageDriver() {
  const raw = (process.env.CIGAP_STORAGE_DRIVER || "json").trim().toLowerCase();
  return raw === "postgres" ? "postgres" : "json";
}
function getPooledDatabaseUrl() {
  return process.env.DATABASE_URL?.trim() || "";
}
function isPostgresDriverEnabled() {
  return getConfiguredStorageDriver() === "postgres" && Boolean(getPooledDatabaseUrl());
}
function shouldUseSslForConnectionString(connectionString) {
  const lower = connectionString.toLowerCase();
  if (lower.includes("sslmode=disable")) return false;
  if (lower.includes("localhost") || lower.includes("127.0.0.1")) return false;
  return true;
}
function createServerlessPool(connectionString, maxConnections = 5, timeoutOptions = {}) {
  const useSsl = shouldUseSslForConnectionString(connectionString);
  const timeouts = { ...DEFAULT_RUNTIME_POOL_TIMEOUTS, ...timeoutOptions };
  try {
    return new PgPool({
      connectionString,
      max: maxConnections,
      idleTimeoutMillis: timeouts.idleTimeoutMs,
      connectionTimeoutMillis: timeouts.connectionTimeoutMs,
      query_timeout: timeouts.queryTimeoutMs,
      statement_timeout: timeouts.statementTimeoutMs,
      allowExitOnIdle: true,
      ssl: useSsl ? { rejectUnauthorized: false } : void 0
    });
  } catch {
    console.warn("[AI Studio] PostgreSQL pool unavailable \u2014 using mock fallback");
    return {
      query: async () => ({ rows: [], rowCount: 0 }),
      connect: async () => ({
        query: async () => ({ rows: [], rowCount: 0 }),
        release: () => {
        }
      }),
      end: async () => {
      }
    };
  }
}
var testPoolOverride = null;
function getPostgresPool() {
  if (testPoolOverride) {
    return testPoolOverride;
  }
  const url = getPooledDatabaseUrl();
  if (!url) return null;
  if (cachedPool && cachedPoolUrl === url) {
    return cachedPool;
  }
  if (cachedPool) {
    void cachedPool.end().catch(() => {
    });
  }
  cachedPool = createServerlessPool(url, 5);
  cachedPoolUrl = url;
  return cachedPool;
}
async function withPgTransaction(fn, overridePool) {
  const pool = overridePool || getPostgresPool();
  if (!pool) {
    throw new Error("PostgreSQL pool belum dikonfigurasi (DATABASE_URL kosong).");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
    }
    throw err;
  } finally {
    client.release();
  }
}
async function withPgLockedMutationTransaction(fn, overridePool) {
  const existingClient = activePgTxClientStorage.getStore();
  if (existingClient) {
    return fn(existingClient);
  }
  return withPgTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [CIGAP_PG_MUTATION_ADVISORY_LOCK_KEY]);
    return activePgTxClientStorage.run(client, () => fn(client));
  }, overridePool);
}
async function allocateNextSequenceTx(client, entityType, year, minimumFloor = 0) {
  const res = await client.query(
    `INSERT INTO ticket_sequences (entity_type, year, last_seq, updated_at)
     VALUES ($1, $2, GREATEST($3::integer, 0) + 1, NOW())
     ON CONFLICT (entity_type, year)
     DO UPDATE SET
       last_seq = GREATEST(ticket_sequences.last_seq, $3::integer) + 1,
       updated_at = NOW()
     RETURNING last_seq`,
    [entityType, year, minimumFloor]
  );
  return Number(res.rows[0]?.last_seq || 1);
}
async function allocateUniqueTicketIdTx(client, year, existingIds, minimumFloor = 0) {
  let seq = await allocateNextSequenceTx(client, "report", year, minimumFloor);
  let candidate = `CPT-${year}-${String(seq).padStart(3, "0")}`;
  while (existingIds.has(candidate)) {
    seq = await allocateNextSequenceTx(client, "report", year, seq);
    candidate = `CPT-${year}-${String(seq).padStart(3, "0")}`;
  }
  return { id: candidate, seq };
}
async function allocateUniqueReporterIdTx(client, year, existingIds, minimumFloor = 0) {
  let seq = await allocateNextSequenceTx(client, "reporter", year, minimumFloor);
  let candidate = `PLP-${year}-${String(seq).padStart(3, "0")}`;
  while (existingIds.has(candidate)) {
    seq = await allocateNextSequenceTx(client, "reporter", year, seq);
    candidate = `PLP-${year}-${String(seq).padStart(3, "0")}`;
  }
  return { id: candidate, seq };
}
function normalizeTimelineStepId(reportId, rawStepId, index) {
  const prefix = `${reportId}:`;
  let clean = typeof rawStepId === "string" ? rawStepId.trim() : "";
  while (clean.startsWith(prefix)) {
    clean = clean.slice(prefix.length);
  }
  if (!clean) {
    return `${prefix}tl-${index + 1}`;
  }
  return `${prefix}${clean}`;
}
function resolvePhotoStorageMetadata(photoUrl, mediaById, fallbackPrivateDriver) {
  if (photoUrl.startsWith("/assets/")) {
    return {
      storageProvider: "static_asset",
      blobPathname: photoUrl,
      isPrivate: false,
      mimeType: null,
      sizeBytes: null
    };
  }
  const mediaMatch = photoUrl.match(/^\/api\/media\/(med-[a-zA-Z0-9_-]+)/);
  if (mediaMatch) {
    const mediaId = mediaMatch[1];
    const mediaObj = mediaById.get(mediaId);
    if (mediaObj) {
      return {
        storageProvider: mediaObj.storageProvider,
        blobPathname: mediaObj.blobPathname,
        isPrivate: Boolean(mediaObj.isPrivate),
        mimeType: mediaObj.mimeType || null,
        sizeBytes: typeof mediaObj.sizeBytes === "number" ? mediaObj.sizeBytes : null
      };
    }
    return {
      storageProvider: fallbackPrivateDriver,
      blobPathname: photoUrl,
      isPrivate: true,
      mimeType: null,
      sizeBytes: null
    };
  }
  return {
    storageProvider: "local_disk",
    blobPathname: photoUrl,
    isPrivate: true,
    mimeType: null,
    sizeBytes: null
  };
}
function getFallbackMediaDriverFromEnv() {
  return resolveConfiguredMediaDriver(process.env);
}
async function checkAndConsumePgRateLimit(params) {
  if (typeof params.rateKey !== "string" || !params.rateKey.trim() || params.rateKey.length > 512 || !Number.isInteger(params.maxRequests) || params.maxRequests < 1 || !Number.isFinite(params.windowMs) || params.windowMs <= 0) {
    throw new Error("Parameter PostgreSQL rate limit tidak valid.");
  }
  const pool = getPostgresPool();
  if (!pool) {
    throw new Error("PostgreSQL rate limiter tidak tersedia; permintaan ditolak (fail-closed).");
  }
  return withPgTransaction(async (client) => {
    const now = /* @__PURE__ */ new Date();
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [params.rateKey]);
    const res = await client.query(
      `SELECT window_start, request_count
       FROM otp_rate_limits
       WHERE rate_key = $1
       FOR UPDATE`,
      [params.rateKey]
    );
    if (res.rowCount === 0) {
      await client.query(
        `INSERT INTO otp_rate_limits (rate_key, window_start, request_count, updated_at)
         VALUES ($1, $2, 1, $2)`,
        [params.rateKey, now]
      );
      return { allowed: true, count: 1, retryAfterSeconds: 0 };
    }
    const row = res.rows[0];
    const windowStartMs = new Date(row.window_start).getTime();
    const elapsedMs = now.getTime() - windowStartMs;
    const currentCount = Number(row.request_count);
    if (elapsedMs >= params.windowMs) {
      await client.query(
        `UPDATE otp_rate_limits
         SET window_start = $2, request_count = 1, updated_at = $2
         WHERE rate_key = $1`,
        [params.rateKey, now]
      );
      return { allowed: true, count: 1, retryAfterSeconds: 0 };
    }
    if (currentCount >= params.maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((windowStartMs + params.windowMs - now.getTime()) / 1e3)
      );
      return { allowed: false, count: currentCount, retryAfterSeconds };
    }
    const nextCount = currentCount + 1;
    await client.query(
      `UPDATE otp_rate_limits
       SET request_count = $2, updated_at = $3
       WHERE rate_key = $1`,
      [params.rateKey, nextCount, now]
    );
    return { allowed: true, count: nextCount, retryAfterSeconds: 0 };
  }, pool);
}
async function getStaffSessionFromPg(sessionIdHash) {
  const pool = getPostgresPool();
  if (!pool) return null;
  const res = await pool.query(
    `SELECT session_id_hash, csrf_token_hash, staff_id, actor_staff_key, username, full_name,
            actor_role, department, is_pin_session, created_at, expires_at
     FROM staff_sessions
     WHERE session_id_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
    [sessionIdHash]
  );
  if (res.rowCount === 0) return null;
  const r = res.rows[0];
  const isLegacyPin = Boolean(
    r.is_pin_session || !r.staff_id || r.actor_staff_key === "pin-super-admin" || (r.username || "").trim().toLowerCase() === "posko-pin"
  );
  return {
    sessionIdHash: r.session_id_hash,
    csrfTokenHash: r.csrf_token_hash,
    staffId: r.staff_id || "",
    username: r.username,
    fullName: r.full_name,
    role: r.actor_role,
    department: r.department || void 0,
    isPinSession: isLegacyPin,
    createdAtMs: new Date(r.created_at).getTime(),
    expiresAtMs: new Date(r.expires_at).getTime()
  };
}
async function upsertStaffSessionInPg(session) {
  const pool = getPostgresPool();
  if (!pool) return;
  const cleanStaffId = typeof session.staffId === "string" ? session.staffId.trim() : "";
  const cleanUsername = typeof session.username === "string" ? session.username.trim().toLowerCase() : "";
  if (session.isPinSession === true || !cleanStaffId || cleanStaffId === "pin-super-admin" || cleanUsername === "posko-pin") {
    throw new Error("Legacy PIN sessions are disabled and cannot be persisted.");
  }
  await pool.query(
    `INSERT INTO staff_sessions (
       session_id_hash, csrf_token_hash, staff_id, actor_staff_key, username,
       full_name, actor_role, department, is_pin_session, created_at, expires_at, revoked_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NULL)
     ON CONFLICT (session_id_hash) DO UPDATE SET
       csrf_token_hash = EXCLUDED.csrf_token_hash,
       actor_role = EXCLUDED.actor_role,
       full_name = EXCLUDED.full_name,
       department = EXCLUDED.department,
       expires_at = EXCLUDED.expires_at,
       revoked_at = NULL`,
    [
      session.sessionIdHash,
      session.csrfTokenHash,
      cleanStaffId,
      cleanStaffId,
      session.username,
      session.fullName,
      session.role,
      session.department || null,
      false,
      new Date(session.createdAtMs),
      new Date(session.expiresAtMs)
    ]
  );
}
async function deleteStaffSessionInPg(sessionIdHash) {
  const pool = getPostgresPool();
  if (!pool) return;
  await pool.query(
    `UPDATE staff_sessions SET revoked_at = NOW() WHERE session_id_hash = $1`,
    [sessionIdHash]
  );
}
function mapPgMediaObjectRow(r) {
  return {
    id: r.id,
    storageProvider: r.storage_provider,
    blobPathname: r.blob_pathname,
    originalUrl: r.original_url || void 0,
    isPrivate: Boolean(r.is_private),
    mimeType: r.mime_type,
    sizeBytes: Number(r.size_bytes || 0),
    sha256Hash: r.sha256_hash || void 0,
    kind: r.kind,
    reportId: r.report_id,
    accessTokenHash: r.access_token_hash,
    uploadedBy: r.uploaded_by,
    validationStatus: r.validation_status || void 0,
    validationSummary: r.validation_summary_json || void 0,
    createdAt: new Date(r.created_at).toISOString()
  };
}
function escapeSqlLikePattern(raw) {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
function hydratePgReportRows(reportRows, photoRows, timelineRows, relationRows) {
  const photosByReport = /* @__PURE__ */ new Map();
  for (const row of photoRows) {
    if (row.jenis_foto !== "bukti_pelapor") continue;
    const list = photosByReport.get(row.id_tiket) || [];
    list.push({
      id: row.id,
      url: row.url,
      caption: row.caption || void 0,
      uploadedAt: row.uploaded_at_label || new Date(row.uploaded_at).toISOString()
    });
    photosByReport.set(row.id_tiket, list);
  }
  const timelineByReport = /* @__PURE__ */ new Map();
  for (const row of timelineRows) {
    const list = timelineByReport.get(row.id_tiket) || [];
    list.push({
      id: row.id,
      status: row.status,
      title: row.title,
      description: row.description,
      actor: row.actor,
      photoUrl: row.photo_url || void 0,
      timestamp: row.timestamp_label || new Date(row.created_at).toISOString(),
      createdAtIso: new Date(row.created_at).toISOString()
    });
    timelineByReport.set(row.id_tiket, list);
  }
  const mappedReports = reportRows.map((r) => {
    const photos = photosByReport.get(r.id_tiket) || [];
    const primaryUrl = r.primary_photo_url || photos[0]?.url || "";
    return {
      id: r.id_tiket,
      reporterId: r.id_pelapor ?? null,
      title: r.judul,
      description: r.deskripsi,
      category: r.kategori,
      subtype: r.subkategori || void 0,
      status: r.status,
      urgency: r.prioritas || void 0,
      priorityUpdatedAt: r.priority_updated_at || void 0,
      priorityAssignedBy: r.priority_assigned_by || void 0,
      priorityHistory: Array.isArray(r.priority_history_json) ? r.priority_history_json : void 0,
      kelurahan: r.kelurahan,
      locationName: r.lokasi_alamat,
      coordinates: { lat: Number(r.latitude), lng: Number(r.longitude) },
      reporterName: r.nama_pelapor_tampil,
      reporterPhone: r.kontak_privat || void 0,
      isAnonymous: Boolean(r.is_anonim),
      identityMode: r.identity_mode || "identified",
      contactVerificationStatus: r.reporter_contact_verification_status || "none",
      contactVerifiedAt: r.contact_verified_at ? new Date(r.contact_verified_at).toISOString() : void 0,
      whatsappUpdatesConsent: Boolean(r.whatsapp_updates_consent),
      whatsappUpdatesConsentAt: r.whatsapp_updates_consent_at ? new Date(r.whatsapp_updates_consent_at).toISOString() : void 0,
      submissionSource: r.sumber_pengiriman || "portal_warga_web",
      trackingTokenHash: r.tracking_token_hash || void 0,
      hasTrackingToken: Boolean(r.tracking_token_hash),
      photoUrl: primaryUrl,
      photos,
      resolvedPhotoUrl: r.resolved_photo_url || void 0,
      assignedDepartment: r.dinas_disposisi || void 0,
      assignedStaffId: r.assigned_staff_id || void 0,
      assignedStaffName: r.assigned_staff_name || void 0,
      officerName: r.nama_koordinator || void 0,
      estimatedCompletion: r.estimated_completion_text || void 0,
      estimatedCompletionDate: r.estimasi_selesai ? new Date(r.estimasi_selesai).toISOString().slice(0, 10) : void 0,
      estimatedUpdatedAt: r.estimated_updated_at || void 0,
      isDelayed: Boolean(r.is_terlambat),
      delayReason: r.alasan_terlambat || void 0,
      rejectionReason: r.alasan_penolakan || void 0,
      publicStatusNote: r.catatan_publik || void 0,
      adminNotes: r.catatan_publik || void 0,
      internalNotes: r.catatan_internal || void 0,
      verification: r.verification_json || void 0,
      photoValidationSummary: r.photo_validation_summary_json || void 0,
      duplicateAnalysis: r.duplicate_analysis_json || void 0,
      reportRelation: r.report_relation_json || void 0,
      supportingReportCount: typeof r.supporting_report_count === "number" ? Number(r.supporting_report_count) : void 0,
      primaryReportId: r.primary_report_id || void 0,
      feedback: r.feedback_json || void 0,
      upvotes: Number(r.upvotes_count || 0),
      createdAt: r.created_at_label || new Date(r.created_at).toISOString(),
      createdAtIso: new Date(r.created_at).toISOString(),
      updatedAt: r.updated_at_label || new Date(r.updated_at).toISOString(),
      timeline: timelineByReport.get(r.id_tiket) || []
    };
  });
  if (relationRows !== void 0) {
    return hydrateReportsWithPgRelations(mappedReports, relationRows);
  }
  return mappedReports;
}
async function getMediaAccessContextFromPg(mediaId, overrideTarget) {
  const pool = overrideTarget || activePgTxClientStorage.getStore() || getPostgresPool();
  if (!pool) {
    throw new Error("PostgreSQL tidak dikonfigurasi untuk pemeriksaan akses media.");
  }
  const mediaRes = await pool.query(
    `SELECT * FROM media_objects WHERE id = $1`,
    [mediaId]
  );
  if (mediaRes.rowCount === 0 || mediaRes.rows.length === 0) {
    return { record: null, linkedReports: [] };
  }
  const record = mapPgMediaObjectRow(mediaRes.rows[0]);
  const exactProxyUrl = `/api/media/${mediaId}`;
  const queryProxyPattern = `${escapeSqlLikePattern(exactProxyUrl)}?%`;
  const relRes = await pool.query(
    `SELECT DISTINCT id_tiket
     FROM (
       SELECT report_id AS id_tiket
       FROM media_objects
       WHERE id = $1 AND report_id IS NOT NULL
       UNION
       SELECT id_tiket
       FROM laporan_foto
       WHERE url = $2 OR url LIKE $3 ESCAPE '\\'
       UNION
       SELECT id_tiket
       FROM laporan
       WHERE primary_photo_url = $2
          OR primary_photo_url LIKE $3 ESCAPE '\\'
          OR resolved_photo_url = $2
          OR resolved_photo_url LIKE $3 ESCAPE '\\'
       UNION
       SELECT id_tiket
       FROM laporan_timeline
       WHERE photo_url = $2 OR photo_url LIKE $3 ESCAPE '\\'
     ) rel
     WHERE id_tiket IS NOT NULL AND id_tiket <> ''`,
    [mediaId, exactProxyUrl, queryProxyPattern]
  );
  const reportIds = Array.from(
    new Set(
      relRes.rows.map((r) => typeof r.id_tiket === "string" ? r.id_tiket.trim() : "").filter((id) => id.length > 0)
    )
  );
  if (reportIds.length === 0) {
    return { record, linkedReports: [] };
  }
  const [reportsRes, photosRes, timelineRes] = await Promise.all([
    pool.query("SELECT * FROM laporan WHERE id_tiket = ANY($1::text[])", [reportIds]),
    pool.query(
      "SELECT * FROM laporan_foto WHERE id_tiket = ANY($1::text[]) ORDER BY uploaded_at ASC",
      [reportIds]
    ),
    pool.query(
      "SELECT * FROM laporan_timeline WHERE id_tiket = ANY($1::text[]) ORDER BY created_at ASC",
      [reportIds]
    )
  ]);
  return {
    record,
    linkedReports: hydratePgReportRows(reportsRes.rows, photosRes.rows, timelineRes.rows)
  };
}
async function getLegacyUploadAccessContextFromPg(legacyUrl, rawFileName, overrideTarget) {
  const pool = overrideTarget || activePgTxClientStorage.getStore() || getPostgresPool();
  if (!pool) {
    throw new Error("PostgreSQL tidak dikonfigurasi untuk pemeriksaan berkas unggahan.");
  }
  const fileSuffixPattern = `%/${escapeSqlLikePattern(rawFileName)}`;
  const stem = rawFileName.includes(".") ? rawFileName.slice(0, rawFileName.indexOf(".")) : rawFileName;
  const queryLegacyPattern = `${escapeSqlLikePattern(legacyUrl)}?%`;
  const [mediaRes, relRes] = await Promise.all([
    pool.query(
      `SELECT *
       FROM media_objects
       WHERE blob_pathname = $1
          OR blob_pathname LIKE $2 ESCAPE '\\'
          OR id = $3`,
      [rawFileName, fileSuffixPattern, stem]
    ),
    pool.query(
      `SELECT DISTINCT id_tiket
       FROM (
         SELECT id_tiket
         FROM laporan_foto
         WHERE url = $1 OR url LIKE $2 ESCAPE '\\'
         UNION
         SELECT id_tiket
         FROM laporan
         WHERE primary_photo_url = $1
            OR primary_photo_url LIKE $2 ESCAPE '\\'
            OR resolved_photo_url = $1
            OR resolved_photo_url LIKE $2 ESCAPE '\\'
         UNION
         SELECT id_tiket
         FROM laporan_timeline
         WHERE photo_url = $1 OR photo_url LIKE $2 ESCAPE '\\'
       ) rel
       WHERE id_tiket IS NOT NULL AND id_tiket <> ''`,
      [legacyUrl, queryLegacyPattern]
    )
  ]);
  const matchingMediaObjects = mediaRes.rows.map(mapPgMediaObjectRow);
  const reportIdSet = /* @__PURE__ */ new Set();
  for (const row of relRes.rows) {
    if (typeof row.id_tiket === "string" && row.id_tiket.trim()) {
      reportIdSet.add(row.id_tiket.trim());
    }
  }
  for (const m of matchingMediaObjects) {
    if (m.reportId && m.reportId.trim()) {
      reportIdSet.add(m.reportId.trim());
    }
  }
  const reportIds = Array.from(reportIdSet);
  if (reportIds.length === 0) {
    return { matchingMediaObjects, referencedReports: [] };
  }
  const [reportsRes, photosRes, timelineRes] = await Promise.all([
    pool.query("SELECT * FROM laporan WHERE id_tiket = ANY($1::text[])", [reportIds]),
    pool.query(
      "SELECT * FROM laporan_foto WHERE id_tiket = ANY($1::text[]) ORDER BY uploaded_at ASC",
      [reportIds]
    ),
    pool.query(
      "SELECT * FROM laporan_timeline WHERE id_tiket = ANY($1::text[]) ORDER BY created_at ASC",
      [reportIds]
    )
  ]);
  return {
    matchingMediaObjects,
    referencedReports: hydratePgReportRows(reportsRes.rows, photosRes.rows, timelineRes.rows)
  };
}
async function recomputeLaporanRelationSummaryFromPgTx(client) {
  await client.query(
    `UPDATE laporan l
     SET supporting_report_count = COALESCE(rel_counts.cnt, 0),
         primary_report_id = rel_primary.primary_id,
         updated_at = NOW()
     FROM (
       SELECT id_tiket FROM laporan
     ) all_l
     LEFT JOIN (
       SELECT primary_report_id AS id_tiket, COUNT(*)::int AS cnt
       FROM report_relations
       WHERE relation_status = 'confirmed_supporting'
       GROUP BY primary_report_id
     ) rel_counts ON rel_counts.id_tiket = all_l.id_tiket
     LEFT JOIN (
       SELECT DISTINCT ON (related_report_id)
         related_report_id AS id_tiket,
         primary_report_id AS primary_id
       FROM report_relations
       WHERE relation_status = 'confirmed_supporting'
       ORDER BY related_report_id, updated_at DESC, created_at DESC
     ) rel_primary ON rel_primary.id_tiket = all_l.id_tiket
     WHERE l.id_tiket = all_l.id_tiket
       AND (
         l.supporting_report_count IS DISTINCT FROM COALESCE(rel_counts.cnt, 0)
         OR l.primary_report_id IS DISTINCT FROM rel_primary.primary_id
       )`
  );
}
async function loadSnapshotFromPostgres(overrideTarget) {
  const pool = overrideTarget || activePgTxClientStorage.getStore() || getPostgresPool();
  if (!pool) {
    throw new Error("PostgreSQL tidak dikonfigurasi.");
  }
  const [
    staffRes,
    reportersRes,
    reportsRes,
    photosRes,
    timelineRes,
    relationsRes,
    supportsRes,
    notifsRes,
    auditRes,
    idemRes,
    otpRes,
    seqRes,
    settingsRes,
    mediaRes,
    webhookRes
  ] = await Promise.all([
    pool.query("SELECT * FROM staff_users ORDER BY created_at ASC"),
    pool.query("SELECT * FROM warga_pelapor ORDER BY created_at ASC"),
    pool.query("SELECT * FROM laporan ORDER BY created_at DESC"),
    pool.query("SELECT * FROM laporan_foto ORDER BY uploaded_at ASC"),
    pool.query("SELECT * FROM laporan_timeline ORDER BY created_at ASC"),
    pool.query(
      `SELECT id, primary_report_id, related_report_id, relation_status,
              updated_by, reason, created_at, updated_at
       FROM report_relations
       ORDER BY updated_at ASC, created_at ASC`
    ),
    pool.query("SELECT id_tiket, supporter_hash, created_at FROM report_supports"),
    pool.query("SELECT * FROM notifications ORDER BY created_at DESC LIMIT 500"),
    pool.query("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 2000"),
    pool.query(
      `SELECT idempotency_key, id_tiket, created_at FROM idempotency_records
       WHERE created_at >= NOW() - INTERVAL '15 minutes'`
    ),
    pool.query(
      `SELECT * FROM otp_challenges
       WHERE channel = 'whatsapp'
         AND sent_at >= NOW() - INTERVAL '24 hours'
       ORDER BY sent_at ASC`
    ),
    pool.query("SELECT entity_type, year, last_seq FROM ticket_sequences"),
    pool.query("SELECT * FROM system_settings WHERE id = 1"),
    pool.query("SELECT * FROM media_objects ORDER BY created_at DESC LIMIT 2000"),
    pool.query(
      `SELECT event_key FROM webhook_events
       WHERE received_at >= NOW() - INTERVAL '48 hours'
       ORDER BY received_at DESC LIMIT 2000`
    )
  ]);
  const reports = hydratePgReportRows(
    reportsRes.rows,
    photosRes.rows,
    timelineRes.rows,
    relationsRes.rows
  );
  const lastSequenceByYear = {};
  const lastReporterSeqByYear = {};
  for (const row of seqRes.rows) {
    if (row.entity_type === "report") {
      lastSequenceByYear[String(row.year)] = Number(row.last_seq);
    } else if (row.entity_type === "reporter") {
      lastReporterSeqByYear[String(row.year)] = Number(row.last_seq);
    }
  }
  const sRow = settingsRes.rows[0];
  const systemSettings = sRow ? {
    serviceAreaName: sRow.service_area_name,
    autoQuarantineThreshold: Number(sRow.auto_quarantine_threshold),
    defaultSlaDays: Number(sRow.default_sla_days),
    allowAnonymousContact: Boolean(sRow.allow_anonymous_contact),
    updatedAt: new Date(sRow.updated_at).toISOString(),
    updatedBy: sRow.updated_by
  } : {
    serviceAreaName: "Kecamatan Ciputat, Kota Tangerang Selatan",
    autoQuarantineThreshold: 40,
    defaultSlaDays: 3,
    allowAnonymousContact: true,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    updatedBy: "Sistem CiGap"
  };
  return {
    reports,
    notifications: notifsRes.rows.map((n) => ({
      id: n.id,
      reportId: n.id_tiket,
      reportTitle: n.report_title,
      status: n.status,
      title: n.title,
      message: n.message,
      type: n.type || "status_update",
      isRead: Boolean(n.is_read),
      timestamp: n.timestamp_label || new Date(n.created_at).toISOString(),
      createdAtIso: new Date(n.created_at).toISOString()
    })),
    supports: supportsRes.rows.map((s) => ({
      reportId: s.id_tiket,
      supporterHash: s.supporter_hash,
      createdAt: new Date(s.created_at).toISOString()
    })),
    reporters: reportersRes.rows.map((rep) => ({
      id_pelapor: rep.id_pelapor,
      nama_pelapor: rep.nama_pelapor,
      encrypted_phone: rep.encrypted_phone || void 0,
      normalizedPhoneHash: rep.normalized_phone_hash || void 0,
      phone_verified_at: rep.phone_verified_at ? new Date(rep.phone_verified_at).toISOString() : void 0,
      created_at: new Date(rep.created_at).toISOString(),
      updated_at: new Date(rep.updated_at).toISOString()
    })),
    staffUsers: staffRes.rows.map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.full_name,
      role: u.role,
      department: u.department || void 0,
      passwordHash: u.password_hash,
      isActive: Boolean(u.is_active),
      createdAt: new Date(u.created_at).toISOString(),
      updatedAt: new Date(u.updated_at).toISOString(),
      lastLoginAt: u.last_login_at ? new Date(u.last_login_at).toISOString() : void 0
    })),
    auditLogs: auditRes.rows.map((a) => ({
      id: a.id,
      actorId: a.actor_id,
      actorName: a.actor_name,
      actorRole: a.actor_role,
      action: a.action,
      targetType: a.target_type,
      targetId: a.target_id || void 0,
      details: a.details,
      reason: a.reason || void 0,
      metadata: a.metadata_json || void 0,
      ip: a.ip_address || void 0,
      timestamp: a.timestamp_label || new Date(a.created_at).toISOString(),
      createdAtIso: new Date(a.created_at).toISOString()
    })),
    systemSettings,
    idempotencyRecords: idemRes.rows.map((rec) => ({
      key: rec.idempotency_key,
      reportId: rec.id_tiket,
      createdAtMs: new Date(rec.created_at).getTime()
    })),
    otpChallenges: otpRes.rows.map((ch) => ({
      id: ch.id,
      challengeId: ch.challenge_id,
      phoneHash: ch.phone_hash,
      phoneMasked: "***",
      otpHash: ch.otp_hash,
      purpose: ch.purpose,
      expiresAtMs: new Date(ch.expires_at).getTime(),
      expiresAt: new Date(ch.expires_at).toISOString(),
      attempts: Number(ch.attempts),
      maxAttempts: Number(ch.max_attempts),
      sentAtMs: new Date(ch.sent_at).getTime(),
      sentAt: new Date(ch.sent_at).toISOString(),
      resendAvailableAtMs: new Date(ch.resend_available_at).getTime(),
      resendAvailableAt: new Date(ch.resend_available_at).toISOString(),
      verifiedAt: ch.verified_at ? new Date(ch.verified_at).toISOString() : void 0,
      consumedAt: ch.consumed_at ? new Date(ch.consumed_at).toISOString() : void 0,
      grantTokenHash: ch.grant_token_hash || void 0,
      grantExpiresAtMs: ch.grant_expires_at ? new Date(ch.grant_expires_at).getTime() : void 0,
      provider: ch.provider,
      providerMessageId: ch.provider_message_id || void 0,
      deliveryStatus: ch.delivery_status,
      createdAt: new Date(ch.created_at).toISOString()
    })),
    mediaObjects: mediaRes.rows.map((m) => mapPgMediaObjectRow(m)),
    webhookEventKeys: webhookRes.rows.map((w) => String(w.event_key)),
    lastSequenceByYear,
    lastReporterSeqByYear,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function syncSnapshotToPostgresTx(client, snapshot, options = {}) {
  const onConflictMode = options.idempotentMigrationMode ? "DO NOTHING" : "DO UPDATE";
  for (const u of snapshot.staffUsers || []) {
    await client.query(
      `INSERT INTO staff_users (
         id, username, full_name, role, department, password_hash, is_active,
         created_at, updated_at, last_login_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : `DO UPDATE SET
               full_name = EXCLUDED.full_name,
               role = EXCLUDED.role,
               department = EXCLUDED.department,
               password_hash = EXCLUDED.password_hash,
               is_active = EXCLUDED.is_active,
               updated_at = EXCLUDED.updated_at,
               last_login_at = EXCLUDED.last_login_at`}`,
      [
        u.id,
        u.username,
        u.fullName,
        u.role,
        u.department || null,
        u.passwordHash,
        u.isActive,
        new Date(u.createdAt || Date.now()),
        new Date(u.updatedAt || Date.now()),
        u.lastLoginAt ? new Date(u.lastLoginAt) : null
      ]
    );
  }
  for (const rep of snapshot.reporters || []) {
    await client.query(
      `INSERT INTO warga_pelapor (
         id_pelapor, nama_pelapor, encrypted_phone, normalized_phone_hash,
         phone_verified_at, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id_pelapor) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : `DO UPDATE SET
               nama_pelapor = EXCLUDED.nama_pelapor,
               encrypted_phone = EXCLUDED.encrypted_phone,
               normalized_phone_hash = EXCLUDED.normalized_phone_hash,
               phone_verified_at = EXCLUDED.phone_verified_at,
               updated_at = EXCLUDED.updated_at`}`,
      [
        rep.id_pelapor,
        rep.nama_pelapor,
        rep.encrypted_phone || rep.no_telepon || null,
        rep.phone_verified_at && rep.normalizedPhoneHash ? rep.normalizedPhoneHash : null,
        rep.phone_verified_at ? new Date(rep.phone_verified_at) : null,
        new Date(rep.created_at || Date.now()),
        new Date(rep.updated_at || Date.now())
      ]
    );
  }
  if (options.deletedReportId && !options.idempotentMigrationMode) {
    await client.query("DELETE FROM laporan WHERE id_tiket = $1", [options.deletedReportId]);
  }
  const validStaffIds = new Set((snapshot.staffUsers || []).map((u) => u.id));
  const validReporterIds = new Set((snapshot.reporters || []).map((r) => r.id_pelapor));
  const orderedReportsForUpsert = [...snapshot.reports || []].sort(
    (a, b) => (a.primaryReportId ? 1 : 0) - (b.primaryReportId ? 1 : 0)
  );
  for (const r of orderedReportsForUpsert) {
    const safeReporterId = r.reporterId && validReporterIds.has(r.reporterId) ? r.reporterId : null;
    const safeStaffId = r.assignedStaffId && validStaffIds.has(r.assignedStaffId) ? r.assignedStaffId : null;
    const safePrimaryReportId = r.primaryReportId && r.primaryReportId !== r.id ? r.primaryReportId : null;
    const createdDate = r.createdAtIso ? new Date(r.createdAtIso) : /* @__PURE__ */ new Date();
    const validEstDate = r.estimatedCompletionDate && /^\d{4}-\d{2}-\d{2}$/.test(r.estimatedCompletionDate) ? r.estimatedCompletionDate : null;
    await client.query(
      `INSERT INTO laporan (
         id_tiket, id_pelapor, judul, deskripsi, kategori, subkategori, status,
         prioritas, priority_updated_at, priority_assigned_by, kelurahan, lokasi_alamat,
         latitude, longitude, nama_pelapor_tampil, kontak_privat, is_anonim,
         identity_mode, reporter_contact_verification_status, contact_verified_at,
         whatsapp_updates_consent, whatsapp_updates_consent_at, sumber_pengiriman,
         tracking_token_hash, primary_photo_url, resolved_photo_url, dinas_disposisi,
         assigned_staff_id, assigned_staff_name, nama_koordinator, estimated_completion_text,
         estimasi_selesai, estimated_updated_at, is_terlambat, alasan_terlambat,
         alasan_penolakan, catatan_publik, catatan_internal, trust_index_score,
         verification_json, priority_history_json, feedback_json, upvotes_count,
         created_at_label, updated_at_label, created_at, updated_at,
         photo_validation_summary_json, duplicate_analysis_json, report_relation_json,
         supporting_report_count, primary_report_id
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
         $18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,
         $33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,$47,
         $48,$49,$50,$51,$52
       )
       ON CONFLICT (id_tiket) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : `DO UPDATE SET
               status = EXCLUDED.status,
               prioritas = EXCLUDED.prioritas,
               priority_updated_at = EXCLUDED.priority_updated_at,
               priority_assigned_by = EXCLUDED.priority_assigned_by,
               judul = EXCLUDED.judul,
               deskripsi = EXCLUDED.deskripsi,
               kategori = EXCLUDED.kategori,
               subkategori = EXCLUDED.subkategori,
               lokasi_alamat = EXCLUDED.lokasi_alamat,
               primary_photo_url = EXCLUDED.primary_photo_url,
               resolved_photo_url = EXCLUDED.resolved_photo_url,
               dinas_disposisi = EXCLUDED.dinas_disposisi,
               assigned_staff_id = EXCLUDED.assigned_staff_id,
               assigned_staff_name = EXCLUDED.assigned_staff_name,
               nama_koordinator = EXCLUDED.nama_koordinator,
               estimated_completion_text = EXCLUDED.estimated_completion_text,
               estimasi_selesai = EXCLUDED.estimasi_selesai,
               estimated_updated_at = EXCLUDED.estimated_updated_at,
               is_terlambat = EXCLUDED.is_terlambat,
               alasan_terlambat = EXCLUDED.alasan_terlambat,
               alasan_penolakan = EXCLUDED.alasan_penolakan,
               catatan_publik = EXCLUDED.catatan_publik,
               catatan_internal = EXCLUDED.catatan_internal,
               trust_index_score = EXCLUDED.trust_index_score,
               verification_json = EXCLUDED.verification_json,
               priority_history_json = EXCLUDED.priority_history_json,
               feedback_json = EXCLUDED.feedback_json,
               upvotes_count = EXCLUDED.upvotes_count,
               updated_at_label = EXCLUDED.updated_at_label,
               updated_at = NOW(),
               photo_validation_summary_json = EXCLUDED.photo_validation_summary_json,
               duplicate_analysis_json = EXCLUDED.duplicate_analysis_json,
               report_relation_json = EXCLUDED.report_relation_json,
               supporting_report_count = EXCLUDED.supporting_report_count,
               primary_report_id = EXCLUDED.primary_report_id`}`,
      [
        r.id,
        safeReporterId,
        r.title,
        r.description,
        r.category,
        r.subtype || null,
        r.status,
        r.urgency || null,
        r.priorityUpdatedAt || null,
        r.priorityAssignedBy || null,
        r.kelurahan,
        r.locationName,
        r.coordinates.lat,
        r.coordinates.lng,
        r.reporterName,
        r.reporterPhone || null,
        Boolean(r.isAnonymous),
        r.identityMode || (r.isAnonymous ? r.reporterId ? "anonymous_public" : "fully_anonymous" : "identified"),
        r.contactVerificationStatus || (r.reporterPhone ? "unverified" : "none"),
        r.contactVerifiedAt ? new Date(r.contactVerifiedAt) : null,
        Boolean(r.whatsappUpdatesConsent),
        r.whatsappUpdatesConsentAt ? new Date(r.whatsappUpdatesConsentAt) : null,
        r.submissionSource || "portal_warga_web",
        r.trackingTokenHash || null,
        r.photoUrl || "",
        r.resolvedPhotoUrl || null,
        r.assignedDepartment || null,
        safeStaffId,
        r.assignedStaffName || null,
        r.officerName || null,
        r.estimatedCompletion || null,
        validEstDate,
        r.estimatedUpdatedAt || null,
        Boolean(r.isDelayed),
        r.delayReason || null,
        r.rejectionReason || null,
        r.publicStatusNote || r.adminNotes || null,
        r.internalNotes || null,
        r.verification?.trustScore ?? null,
        r.verification ? JSON.stringify(r.verification) : null,
        JSON.stringify(r.priorityHistory || []),
        r.feedback ? JSON.stringify(r.feedback) : null,
        Number(r.upvotes || 0),
        r.createdAt || null,
        r.updatedAt || null,
        createdDate,
        /* @__PURE__ */ new Date(),
        r.photoValidationSummary ? JSON.stringify(r.photoValidationSummary) : null,
        r.duplicateAnalysis ? JSON.stringify(r.duplicateAnalysis) : null,
        r.reportRelation ? JSON.stringify(r.reportRelation) : null,
        typeof r.supportingReportCount === "number" ? r.supportingReportCount : 0,
        safePrimaryReportId
      ]
    );
    const mediaById = new Map((snapshot.mediaObjects || []).map((m) => [m.id, m]));
    const fallbackMediaDriver = getFallbackMediaDriverFromEnv();
    const photos = Array.isArray(r.photos) ? r.photos : [];
    const activePhotoRowIds = [];
    for (let idx = 0; idx < photos.length; idx += 1) {
      const p = photos[idx];
      if (!p?.url) continue;
      const photoRowId = p.id || `ph-${r.id}-${idx + 1}`;
      activePhotoRowIds.push(photoRowId);
      const photoMeta = resolvePhotoStorageMetadata(p.url, mediaById, fallbackMediaDriver);
      await client.query(
        `INSERT INTO laporan_foto (
           id, id_tiket, jenis_foto, storage_provider, blob_pathname, url,
           is_private, is_primary, mime_type, size_bytes, caption, uploaded_at_label, uploaded_at
         ) VALUES ($1,$2,'bukti_pelapor',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : `DO UPDATE SET
                 storage_provider = EXCLUDED.storage_provider,
                 blob_pathname = EXCLUDED.blob_pathname,
                 url = EXCLUDED.url,
                 is_private = EXCLUDED.is_private,
                 is_primary = EXCLUDED.is_primary,
                 mime_type = COALESCE(EXCLUDED.mime_type, laporan_foto.mime_type),
                 size_bytes = COALESCE(EXCLUDED.size_bytes, laporan_foto.size_bytes),
                 caption = COALESCE(EXCLUDED.caption, laporan_foto.caption),
                 uploaded_at_label = COALESCE(EXCLUDED.uploaded_at_label, laporan_foto.uploaded_at_label)`}`,
        [
          photoRowId,
          r.id,
          photoMeta.storageProvider,
          photoMeta.blobPathname,
          p.url,
          photoMeta.isPrivate,
          idx === 0,
          photoMeta.mimeType,
          photoMeta.sizeBytes,
          p.caption || null,
          p.uploadedAt || r.createdAt || null,
          createdDate
        ]
      );
    }
    if (r.resolvedPhotoUrl) {
      const resolvedRowId = `ph-resolved-${r.id}`;
      activePhotoRowIds.push(resolvedRowId);
      const resolvedMeta = resolvePhotoStorageMetadata(
        r.resolvedPhotoUrl,
        mediaById,
        fallbackMediaDriver
      );
      await client.query(
        `INSERT INTO laporan_foto (
           id, id_tiket, jenis_foto, storage_provider, blob_pathname, url,
           is_private, is_primary, mime_type, size_bytes, caption, uploaded_at_label, uploaded_at
         ) VALUES ($1,$2,'hasil_penanganan',$3,$4,$5,$6,FALSE,$7,$8,$9,$10,$11)
         ON CONFLICT (id) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : `DO UPDATE SET
                 storage_provider = EXCLUDED.storage_provider,
                 blob_pathname = EXCLUDED.blob_pathname,
                 url = EXCLUDED.url,
                 is_private = EXCLUDED.is_private,
                 mime_type = COALESCE(EXCLUDED.mime_type, laporan_foto.mime_type),
                 size_bytes = COALESCE(EXCLUDED.size_bytes, laporan_foto.size_bytes),
                 uploaded_at_label = EXCLUDED.uploaded_at_label`}`,
        [
          resolvedRowId,
          r.id,
          resolvedMeta.storageProvider,
          resolvedMeta.blobPathname,
          r.resolvedPhotoUrl,
          resolvedMeta.isPrivate,
          resolvedMeta.mimeType,
          resolvedMeta.sizeBytes,
          "Foto hasil penanganan petugas",
          r.updatedAt || r.createdAt || null,
          /* @__PURE__ */ new Date()
        ]
      );
    }
    if (!options.idempotentMigrationMode) {
      if (activePhotoRowIds.length > 0) {
        await client.query(
          "DELETE FROM laporan_foto WHERE id_tiket = $1 AND NOT (id = ANY($2::text[]))",
          [r.id, activePhotoRowIds]
        );
      } else {
        await client.query("DELETE FROM laporan_foto WHERE id_tiket = $1", [r.id]);
      }
    }
    const timeline = Array.isArray(r.timeline) ? r.timeline : [];
    for (let tIdx = 0; tIdx < timeline.length; tIdx += 1) {
      const step = timeline[tIdx];
      const stepId = normalizeTimelineStepId(r.id, step.id, tIdx);
      await client.query(
        `INSERT INTO laporan_timeline (
           id, id_tiket, status, title, description, actor, photo_url, timestamp_label, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO NOTHING`,
        [
          stepId,
          r.id,
          step.status,
          step.title,
          step.description,
          step.actor,
          step.photoUrl || null,
          step.timestamp || null,
          step.createdAtIso ? new Date(step.createdAtIso) : new Date(createdDate.getTime() + tIdx * 1e3)
        ]
      );
    }
  }
  for (const s of snapshot.supports || []) {
    await client.query(
      `INSERT INTO report_supports (id_tiket, supporter_hash, created_at)
       VALUES ($1,$2,$3)
       ON CONFLICT (id_tiket, supporter_hash) DO NOTHING`,
      [s.reportId, s.supporterHash, new Date(s.createdAt || Date.now())]
    );
  }
  const validReportIds = new Set((snapshot.reports || []).map((r) => r.id));
  for (const n of snapshot.notifications || []) {
    if (!validReportIds.has(n.reportId)) continue;
    await client.query(
      `INSERT INTO notifications (
         id, id_tiket, report_title, status, title, message, type, is_read, timestamp_label, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : "DO UPDATE SET is_read = EXCLUDED.is_read"}`,
      [
        n.id,
        n.reportId,
        n.reportTitle,
        n.status,
        n.title,
        n.message,
        n.type || "status_update",
        Boolean(n.isRead),
        n.timestamp || null,
        n.createdAtIso ? new Date(n.createdAtIso) : /* @__PURE__ */ new Date()
      ]
    );
  }
  for (const rec of snapshot.idempotencyRecords || []) {
    if (!validReportIds.has(rec.reportId)) continue;
    await client.query(
      `INSERT INTO idempotency_records (idempotency_key, id_tiket, created_at)
       VALUES ($1,$2,$3)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [rec.key, rec.reportId, new Date(rec.createdAtMs || Date.now())]
    );
  }
  for (const ch of snapshot.otpChallenges || []) {
    await client.query(
      `INSERT INTO otp_challenges (
         id, challenge_id, phone_hash, otp_hash, purpose, expires_at, attempts, max_attempts,
         sent_at, resend_available_at, verified_at, consumed_at, grant_token_hash, grant_expires_at,
         provider, provider_message_id, delivery_status, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (challenge_id) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : `DO UPDATE SET
               attempts = EXCLUDED.attempts,
               verified_at = EXCLUDED.verified_at,
               consumed_at = EXCLUDED.consumed_at,
               grant_token_hash = EXCLUDED.grant_token_hash,
               grant_expires_at = EXCLUDED.grant_expires_at,
               delivery_status = EXCLUDED.delivery_status`}`,
      [
        ch.id,
        ch.challengeId,
        ch.phoneHash,
        ch.otpHash,
        ch.purpose,
        new Date(ch.expiresAtMs),
        ch.attempts,
        ch.maxAttempts,
        new Date(ch.sentAtMs),
        new Date(ch.resendAvailableAtMs),
        ch.verifiedAt ? new Date(ch.verifiedAt) : null,
        ch.consumedAt ? new Date(ch.consumedAt) : null,
        ch.grantTokenHash || null,
        ch.grantExpiresAtMs ? new Date(ch.grantExpiresAtMs) : null,
        ch.provider,
        ch.providerMessageId || null,
        ch.deliveryStatus,
        new Date(ch.createdAt || ch.sentAtMs)
      ]
    );
  }
  for (const a of snapshot.auditLogs || []) {
    await client.query(
      `INSERT INTO audit_logs (
         id, actor_id, actor_name, actor_role, action, target_type, target_id,
         details, reason, metadata_json, ip_address, timestamp_label, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (id) DO NOTHING`,
      [
        a.id,
        a.actorId,
        a.actorName,
        a.actorRole,
        a.action,
        a.targetType,
        a.targetId || null,
        a.details,
        a.reason || null,
        a.metadata ? JSON.stringify(a.metadata) : null,
        a.ip || null,
        a.timestamp || null,
        a.createdAtIso ? new Date(a.createdAtIso) : /* @__PURE__ */ new Date()
      ]
    );
  }
  for (const [yrStr, seq] of Object.entries(snapshot.lastSequenceByYear || {})) {
    const yr = Number(yrStr);
    if (!Number.isInteger(yr)) continue;
    await client.query(
      `INSERT INTO ticket_sequences (entity_type, year, last_seq, updated_at)
       VALUES ('report', $1, $2, NOW())
       ON CONFLICT (entity_type, year) DO UPDATE
       SET last_seq = GREATEST(ticket_sequences.last_seq, EXCLUDED.last_seq), updated_at = NOW()`,
      [yr, Number(seq)]
    );
  }
  for (const [yrStr, seq] of Object.entries(snapshot.lastReporterSeqByYear || {})) {
    const yr = Number(yrStr);
    if (!Number.isInteger(yr)) continue;
    await client.query(
      `INSERT INTO ticket_sequences (entity_type, year, last_seq, updated_at)
       VALUES ('reporter', $1, $2, NOW())
       ON CONFLICT (entity_type, year) DO UPDATE
       SET last_seq = GREATEST(ticket_sequences.last_seq, EXCLUDED.last_seq), updated_at = NOW()`,
      [yr, Number(seq)]
    );
  }
  if (Array.isArray(options.deletedMediaIds) && options.deletedMediaIds.length > 0 && !options.idempotentMigrationMode) {
    await client.query("DELETE FROM media_objects WHERE id = ANY($1::text[])", [
      options.deletedMediaIds
    ]);
  }
  for (const m of snapshot.mediaObjects || []) {
    const safeRepId = m.reportId && validReportIds.has(m.reportId) ? m.reportId : null;
    await client.query(
      `INSERT INTO media_objects (
         id, storage_provider, blob_pathname, original_url, is_private,
         mime_type, size_bytes, sha256_hash, kind, report_id, access_token_hash, uploaded_by,
         validation_status, validation_summary_json, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (id) ${onConflictMode === "DO NOTHING" ? `DO UPDATE SET
               report_id = COALESCE(EXCLUDED.report_id, media_objects.report_id)` : `DO UPDATE SET
               report_id = EXCLUDED.report_id,
               access_token_hash = EXCLUDED.access_token_hash,
               validation_status = COALESCE(EXCLUDED.validation_status, media_objects.validation_status),
               validation_summary_json = COALESCE(EXCLUDED.validation_summary_json, media_objects.validation_summary_json)`}`,
      [
        m.id,
        m.storageProvider,
        m.blobPathname,
        m.originalUrl || null,
        m.isPrivate,
        m.mimeType,
        m.sizeBytes,
        m.sha256Hash || null,
        m.kind,
        safeRepId,
        m.accessTokenHash ?? null,
        m.uploadedBy || null,
        m.validationStatus || null,
        m.validationSummary ? JSON.stringify(m.validationSummary) : null,
        new Date(m.createdAt || Date.now())
      ]
    );
  }
  let existingRelationsRows = [];
  if (!options.idempotentMigrationMode) {
    const existingRelationsRes = await client.query(
      `SELECT id, primary_report_id, related_report_id, relation_status,
              updated_by, reason, created_at, updated_at
       FROM report_relations
       ORDER BY updated_at ASC, created_at ASC`
    );
    existingRelationsRows = existingRelationsRes.rows;
  }
  const relationPlan = buildDesiredReportRelationSyncPlan(
    snapshot.reports || [],
    existingRelationsRows,
    { idempotentMigrationMode: Boolean(options.idempotentMigrationMode) }
  );
  for (const relRec of relationPlan) {
    await client.query(
      `INSERT INTO report_relations (
         id, primary_report_id, related_report_id, relation_status,
         updated_by, reason, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())
       ON CONFLICT (primary_report_id, related_report_id) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : `DO UPDATE SET
               relation_status = EXCLUDED.relation_status,
               updated_by = EXCLUDED.updated_by,
               reason = EXCLUDED.reason,
               updated_at = NOW()`}`,
      [
        relRec.id,
        relRec.primaryReportId,
        relRec.relatedReportId,
        relRec.relationStatus,
        relRec.updatedBy || "Posko CiGap",
        relRec.reason || null
      ]
    );
  }
  if (!options.idempotentMigrationMode) {
    await recomputeLaporanRelationSummaryFromPgTx(client);
  }
  if (snapshot.systemSettings) {
    const s = snapshot.systemSettings;
    await client.query(
      `INSERT INTO system_settings (
         id, service_area_name, auto_quarantine_threshold, default_sla_days,
         allow_anonymous_contact, updated_at, updated_by
       ) VALUES (1, $1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) ${onConflictMode === "DO NOTHING" ? "DO NOTHING" : `DO UPDATE SET
               service_area_name = EXCLUDED.service_area_name,
               auto_quarantine_threshold = EXCLUDED.auto_quarantine_threshold,
               default_sla_days = EXCLUDED.default_sla_days,
               allow_anonymous_contact = EXCLUDED.allow_anonymous_contact,
               updated_at = EXCLUDED.updated_at,
               updated_by = EXCLUDED.updated_by`}`,
      [
        s.serviceAreaName,
        s.autoQuarantineThreshold,
        s.defaultSlaDays,
        s.allowAnonymousContact,
        new Date(s.updatedAt || Date.now()),
        s.updatedBy || "Sistem CiGap"
      ]
    );
  }
}
async function checkPostgresHealthAndSchema() {
  const pooledUrl = getPooledDatabaseUrl();
  const unpooledUrl = process.env.DATABASE_URL_UNPOOLED?.trim() || "";
  const driverActive = isPostgresDriverEnabled();
  if (!pooledUrl) {
    return {
      configured: false,
      driverActive: false,
      pooledUrlConfigured: false,
      unpooledUrlConfigured: Boolean(unpooledUrl),
      connected: false,
      latencyMs: null,
      serverVersion: null,
      schemaValid: false,
      missingTables: [...REQUIRED_POSTGRES_TABLES],
      appliedMigrations: [],
      counts: null,
      legacyBaselinePresent: null
    };
  }
  const startedAt = Date.now();
  let pool = null;
  let ownsPool = false;
  try {
    pool = getPostgresPool();
    if (!pool) {
      pool = createServerlessPool(pooledUrl, 2);
      ownsPool = true;
    }
    const versionRes = await pool.query("SELECT version()");
    const latencyMs = Date.now() - startedAt;
    const rawVersion = versionRes.rows[0]?.version || "";
    const serverVersion = rawVersion.split(" ").slice(0, 2).join(" ") || "PostgreSQL";
    const tablesRes = await pool.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
    );
    const existingTables = new Set(tablesRes.rows.map((r) => r.tablename));
    const missingTables = REQUIRED_POSTGRES_TABLES.filter((t) => !existingTables.has(t));
    const schemaValid = missingTables.length === 0;
    let appliedMigrations = [];
    if (existingTables.has("schema_migrations")) {
      const migRes = await pool.query(
        "SELECT version FROM schema_migrations ORDER BY applied_at ASC"
      );
      appliedMigrations = migRes.rows.map((r) => r.version);
    }
    let counts = null;
    let legacyBaselinePresent = null;
    if (schemaValid) {
      const countRow = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM laporan) AS reports,
           (SELECT COUNT(*)::int FROM warga_pelapor) AS reporters,
           (SELECT COUNT(*)::int FROM staff_users) AS staff_users,
           (SELECT COUNT(*)::int FROM laporan_foto) AS photos,
           (SELECT COUNT(*)::int FROM laporan_timeline) AS timeline,
           (SELECT COUNT(*)::int FROM notifications) AS notifications,
           (SELECT COUNT(*)::int FROM report_supports) AS supports,
           (SELECT COUNT(*)::int FROM audit_logs) AS audit_logs,
           (SELECT COUNT(*)::int FROM otp_challenges) AS otp_challenges,
           (SELECT COUNT(*)::int FROM media_objects) AS media_objects`
      );
      const c = countRow.rows[0] || {};
      counts = {
        reports: Number(c.reports || 0),
        reporters: Number(c.reporters || 0),
        staffUsers: Number(c.staff_users || 0),
        photos: Number(c.photos || 0),
        timeline: Number(c.timeline || 0),
        notifications: Number(c.notifications || 0),
        supports: Number(c.supports || 0),
        auditLogs: Number(c.audit_logs || 0),
        otpChallenges: Number(c.otp_challenges || 0),
        mediaObjects: Number(c.media_objects || 0)
      };
      const legacyIds = [
        "CPT-2026-001",
        "CPT-2026-002",
        "CPT-2026-003",
        "CPT-2026-004",
        "CPT-2026-005",
        "CPT-2026-006",
        "CPT-2026-007"
      ];
      const legacyRepRes = await pool.query(
        `SELECT id_tiket FROM laporan WHERE id_tiket = ANY($1::text[]) ORDER BY id_tiket ASC`,
        [legacyIds]
      );
      const foundLegacyReportIds = legacyRepRes.rows.map((r) => r.id_tiket);
      const plpRes = await pool.query(
        `SELECT id_pelapor FROM warga_pelapor WHERE id_pelapor = 'PLP-2026-001'`
      );
      legacyBaselinePresent = {
        hasCpt001To007: foundLegacyReportIds.length === 7,
        foundLegacyReportIds,
        hasPlp001: (plpRes.rowCount || 0) > 0
      };
    }
    return {
      configured: true,
      driverActive,
      pooledUrlConfigured: true,
      unpooledUrlConfigured: Boolean(unpooledUrl),
      connected: true,
      latencyMs,
      serverVersion,
      schemaValid,
      missingTables,
      appliedMigrations,
      counts,
      legacyBaselinePresent
    };
  } catch (err) {
    const safeMsg = err instanceof Error ? err.message.replace(/postgres(ql)?:\/\/[^\s]+/gi, "[REDACTED_URL]") : "Gagal terhubung ke PostgreSQL.";
    return {
      configured: true,
      driverActive,
      pooledUrlConfigured: true,
      unpooledUrlConfigured: Boolean(unpooledUrl),
      connected: false,
      latencyMs: Date.now() - startedAt,
      serverVersion: null,
      schemaValid: false,
      missingTables: [...REQUIRED_POSTGRES_TABLES],
      appliedMigrations: [],
      counts: null,
      legacyBaselinePresent: null,
      errorMessage: safeMsg
    };
  } finally {
    if (ownsPool && pool) {
      await pool.end().catch(() => {
      });
    }
  }
}

// server/emailOtpRepo.ts
var developmentChallenges = /* @__PURE__ */ new Map();
var developmentSuppressionHashes = /* @__PURE__ */ new Set();
function toDateMs(value) {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}
function toIso(value) {
  if (value === null || value === void 0) return void 0;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : void 0;
}
function mapEmailOtpRow(row) {
  const expiresAt = toIso(row.expires_at);
  const sentAt = toIso(row.sent_at);
  const resendAvailableAt = toIso(row.resend_available_at);
  const createdAt = toIso(row.created_at);
  if (!expiresAt || !sentAt || !resendAvailableAt || !createdAt) {
    throw new Error("Data challenge Email OTP PostgreSQL memiliki timestamp yang tidak valid.");
  }
  const verifiedAt = toIso(row.verified_at);
  const consumedAt = toIso(row.consumed_at);
  const grantExpiresAt = toIso(row.grant_expires_at);
  return {
    id: row.id,
    challengeId: row.challenge_id,
    recipientHash: row.recipient_hash,
    recipientMasked: row.recipient_masked || "***",
    otpHash: row.otp_hash,
    purpose: row.purpose,
    expiresAtMs: Date.parse(expiresAt),
    expiresAt,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    sentAtMs: Date.parse(sentAt),
    sentAt,
    resendAvailableAtMs: Date.parse(resendAvailableAt),
    resendAvailableAt,
    verifiedAt,
    consumedAt,
    grantTokenHash: row.grant_token_hash || void 0,
    grantExpiresAtMs: grantExpiresAt ? Date.parse(grantExpiresAt) : void 0,
    provider: row.provider,
    providerMessageId: row.provider_message_id || void 0,
    deliveryStatus: row.delivery_status,
    createdAt
  };
}
function assertDevelopmentFallbackAllowed() {
  if (isHardenedCloudRuntime()) {
    throw new Error(
      "Penyimpanan Email OTP persisten tidak aktif. Mode in-memory ditolak pada runtime Production."
    );
  }
}
async function reserveEmailOtpChallenge(challenge, options) {
  if (!/^[0-9a-f]{64}$/.test(challenge.recipientHash)) {
    throw new Error("Hash penerima Email OTP tidak valid.");
  }
  if (!Number.isFinite(options.windowMs) || options.windowMs <= 0) {
    throw new Error("Jendela rate limit Email OTP tidak valid.");
  }
  if (!Number.isInteger(options.maxSendsPerWindow) || options.maxSendsPerWindow < 1) {
    throw new Error("Batas pengiriman Email OTP tidak valid.");
  }
  const nowMs = options.nowMs ?? Date.now();
  const windowStart = new Date(nowMs - options.windowMs);
  const retrySeconds = (targetMs) => Math.max(1, Math.ceil((targetMs - nowMs) / 1e3));
  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    if (!pool) throw new Error("PostgreSQL pool tidak tersedia untuk penyimpanan Email OTP.");
    return withPgTransaction(async (client) => {
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended('cigap-email-otp:' || $1, 0))`,
        [challenge.recipientHash]
      );
      const recent2 = await client.query(
        `SELECT sent_at, resend_available_at
           FROM otp_challenges
          WHERE channel = 'email'
            AND recipient_hash = $1
            AND sent_at >= $2
          ORDER BY sent_at DESC`,
        [challenge.recipientHash, windowStart]
      );
      const latest2 = recent2.rows[0];
      if (latest2) {
        const resendAt = toDateMs(latest2.resend_available_at);
        if (Number.isFinite(resendAt) && nowMs < resendAt) {
          return { reserved: false, reason: "cooldown", retryAfterSeconds: retrySeconds(resendAt) };
        }
      }
      if (recent2.rows.length >= options.maxSendsPerWindow) {
        const oldest = recent2.rows[recent2.rows.length - 1];
        const oldestSentAt = toDateMs(oldest.sent_at);
        return {
          reserved: false,
          reason: "rate_limit",
          retryAfterSeconds: retrySeconds(oldestSentAt + options.windowMs)
        };
      }
      await client.query(
        `INSERT INTO otp_challenges (
           id, challenge_id, channel, phone_hash, recipient_hash, recipient_masked,
           otp_hash, purpose, expires_at, attempts, max_attempts, sent_at,
           resend_available_at, verified_at, consumed_at, grant_token_hash,
           grant_expires_at, provider, provider_message_id, delivery_status, created_at
         ) VALUES (
           $1, $2, 'email', NULL, $3, $4,
           $5, $6, $7, $8, $9, $10,
           $11, NULL, NULL, NULL,
           NULL, $12, $13, $14, $15
         )`,
        [
          challenge.id,
          challenge.challengeId,
          challenge.recipientHash,
          challenge.recipientMasked,
          challenge.otpHash,
          challenge.purpose,
          new Date(challenge.expiresAtMs),
          challenge.attempts,
          challenge.maxAttempts,
          new Date(challenge.sentAtMs),
          new Date(challenge.resendAvailableAtMs),
          challenge.provider,
          challenge.providerMessageId || null,
          challenge.deliveryStatus,
          new Date(challenge.createdAt)
        ]
      );
      return { reserved: true };
    });
  }
  assertDevelopmentFallbackAllowed();
  const recent = [...developmentChallenges.values()].filter(
    (item) => item.recipientHash === challenge.recipientHash && item.sentAtMs >= nowMs - options.windowMs
  ).sort((a, b) => b.sentAtMs - a.sentAtMs);
  const latest = recent[0];
  if (latest && nowMs < latest.resendAvailableAtMs) {
    return {
      reserved: false,
      reason: "cooldown",
      retryAfterSeconds: retrySeconds(latest.resendAvailableAtMs)
    };
  }
  if (recent.length >= options.maxSendsPerWindow) {
    const oldest = recent[recent.length - 1];
    return {
      reserved: false,
      reason: "rate_limit",
      retryAfterSeconds: retrySeconds(oldest.sentAtMs + options.windowMs)
    };
  }
  developmentChallenges.set(challenge.challengeId, { ...challenge });
  return { reserved: true };
}
async function getEmailOtpChallenge(challengeId, recipientHash) {
  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    const client = getActivePgTxClient() || pool;
    if (!client) throw new Error("PostgreSQL client tidak tersedia untuk membaca Email OTP.");
    const result = await client.query(
      `SELECT id, challenge_id, recipient_hash, recipient_masked, otp_hash, purpose,
              expires_at, attempts, max_attempts, sent_at, resend_available_at,
              verified_at, consumed_at, grant_token_hash, grant_expires_at,
              provider, provider_message_id, delivery_status, created_at
         FROM otp_challenges
        WHERE channel = 'email' AND challenge_id = $1 AND recipient_hash = $2
        LIMIT 1`,
      [challengeId, recipientHash]
    );
    return result.rows[0] ? mapEmailOtpRow(result.rows[0]) : null;
  }
  assertDevelopmentFallbackAllowed();
  const challenge = developmentChallenges.get(challengeId);
  if (!challenge || challenge.recipientHash !== recipientHash) return null;
  return { ...challenge };
}
async function updateEmailOtpChallenge(challenge, expected) {
  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    const client = getActivePgTxClient() || pool;
    if (!client) throw new Error("PostgreSQL client tidak tersedia untuk memperbarui Email OTP.");
    const result = await client.query(
      `UPDATE otp_challenges
          SET attempts = $1,
              verified_at = $2,
              consumed_at = $3,
              grant_token_hash = $4,
              grant_expires_at = $5,
              provider_message_id = $6,
              delivery_status = $7
        WHERE channel = 'email'
          AND challenge_id = $8
          AND recipient_hash = $9
          AND attempts = $10
          AND verified_at IS NOT DISTINCT FROM $11::timestamptz
          AND consumed_at IS NOT DISTINCT FROM $12::timestamptz
          AND grant_token_hash IS NOT DISTINCT FROM $13::text`,
      [
        challenge.attempts,
        challenge.verifiedAt ? new Date(challenge.verifiedAt) : null,
        challenge.consumedAt ? new Date(challenge.consumedAt) : null,
        challenge.grantTokenHash || null,
        challenge.grantExpiresAtMs ? new Date(challenge.grantExpiresAtMs) : null,
        challenge.providerMessageId || null,
        challenge.deliveryStatus,
        challenge.challengeId,
        challenge.recipientHash,
        expected.attempts,
        expected.verifiedAt ? new Date(expected.verifiedAt) : null,
        expected.consumedAt ? new Date(expected.consumedAt) : null,
        expected.grantTokenHash || null
      ]
    );
    return (result.rowCount || 0) === 1;
  }
  assertDevelopmentFallbackAllowed();
  const current = developmentChallenges.get(challenge.challengeId);
  if (!current || current.recipientHash !== challenge.recipientHash || current.attempts !== expected.attempts || (current.verifiedAt || void 0) !== (expected.verifiedAt || void 0) || (current.consumedAt || void 0) !== (expected.consumedAt || void 0) || (current.grantTokenHash || void 0) !== (expected.grantTokenHash || void 0)) {
    return false;
  }
  developmentChallenges.set(challenge.challengeId, {
    ...current,
    attempts: challenge.attempts,
    verifiedAt: challenge.verifiedAt,
    consumedAt: challenge.consumedAt,
    grantTokenHash: challenge.grantTokenHash,
    grantExpiresAtMs: challenge.grantExpiresAtMs,
    providerMessageId: challenge.providerMessageId,
    deliveryStatus: challenge.deliveryStatus
  });
  return true;
}
async function isEmailRecipientSuppressed(recipientHash) {
  if (!/^[0-9a-f]{64}$/.test(recipientHash)) {
    throw new Error("Hash penerima Email OTP tidak valid.");
  }
  if (isPostgresDriverEnabled()) {
    const pool = getPostgresPool();
    if (!pool) throw new Error("PostgreSQL pool tidak tersedia untuk memeriksa suppression Email.");
    const result = await pool.query(
      `SELECT 1
         FROM email_suppression_list
        WHERE normalized_email_hash = $1
        LIMIT 1`,
      [recipientHash]
    );
    return (result.rowCount || 0) > 0;
  }
  assertDevelopmentFallbackAllowed();
  return developmentSuppressionHashes.has(recipientHash);
}

// server/emailOtpRoutes.ts
import crypto5 from "crypto";
var emailOtpIpSendHistory = /* @__PURE__ */ new Map();
async function consumeEmailOtpIpRateLimit(clientIp, options, scope) {
  if (isPostgresDriverEnabled()) {
    const result = await checkAndConsumePgRateLimit({
      rateKey: `email_otp_${scope}_ip:${crypto5.createHash("sha256").update(clientIp).digest("hex")}`,
      maxRequests: options.maxRequests,
      windowMs: options.windowMs
    });
    return {
      allowed: result.allowed,
      retryAfterSeconds: result.retryAfterSeconds
    };
  }
  const nowMs = Date.now();
  const memoryKey = `${scope}:${clientIp}`;
  const recent = (emailOtpIpSendHistory.get(memoryKey) || []).filter(
    (timestamp) => nowMs - timestamp <= options.windowMs
  );
  if (recent.length >= options.maxRequests) {
    const oldest = recent[0] || nowMs;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + options.windowMs - nowMs) / 1e3))
    };
  }
  recent.push(nowMs);
  emailOtpIpSendHistory.set(memoryKey, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}
function sendInvalidOrigin(res) {
  res.status(403).json({ error: "Origin permintaan verifikasi Email tidak diizinkan." });
}
function sendInvalidChallenge(res) {
  res.status(400).json({
    verified: false,
    error: "Kode verifikasi tidak sesuai atau sudah kedaluwarsa."
  });
}
function registerEmailOtpRoutes(app2, dependencies) {
  app2.get("/api/otp/email/status", (_req, res) => {
    const status = getEmailOtpRuntimeStatus();
    res.json({
      mode: status.mode,
      provider: status.provider,
      isProduction: status.isProduction,
      realGmailSmtpReady: status.realGmailSmtpReady,
      persistentDbReady: status.persistentDbReady,
      smtpUserConfigured: status.smtpUserConfigured,
      ttlSeconds: status.ttlSeconds,
      resendCooldownSeconds: status.resendCooldownSeconds,
      maxAttempts: status.maxAttempts,
      maxSendsPerWindow: status.maxSendsPerWindow,
      missingRequirements: status.missingRequirements,
      statusMessage: status.statusMessage
    });
  });
  app2.post("/api/otp/email/send", async (req, res) => {
    if (!dependencies.isAllowedOrigin(req)) {
      sendInvalidOrigin(res);
      return;
    }
    const { status: runtimeStatus, provider } = resolveActiveEmailOtpProvider();
    if (!provider || runtimeStatus.mode !== "real_gmail_smtp") {
      res.status(503).json({
        error: runtimeStatus.statusMessage,
        mode: "unconfigured_blocked",
        delivery_status: "unconfigured_blocked",
        missingRequirements: runtimeStatus.missingRequirements
      });
      return;
    }
    const body = req.body;
    if (body?.consent !== true) {
      res.status(400).json({
        error: "Mohon setujui penerimaan kode verifikasi melalui Email sebelum meminta OTP."
      });
      return;
    }
    const normalizedEmail = normalizeEmailAddress(
      typeof body?.email === "string" ? body.email : void 0
    );
    if (!normalizedEmail) {
      res.status(400).json({ error: "Format alamat Email tidak valid." });
      return;
    }
    const purpose = body?.purpose === "contact_verification" ? "contact_verification" : "report_submission";
    const config = getEmailOtpConfigValues();
    const recipientHash = hashNormalizedEmail(normalizedEmail);
    const recipientMasked = maskEmailAddress(normalizedEmail);
    try {
      if (await isEmailRecipientSuppressed(recipientHash)) {
        res.status(422).json({
          error: "Alamat Email ini tidak dapat menerima pesan verifikasi. Gunakan alamat Email lain."
        });
        return;
      }
      const clientIp = dependencies.getClientIp(req);
      const ipLimit = await consumeEmailOtpIpRateLimit(clientIp, {
        maxRequests: config.ipMaxSendsPerWindow,
        windowMs: config.windowMs
      }, "send");
      if (!ipLimit.allowed) {
        res.setHeader("Retry-After", String(ipLimit.retryAfterSeconds));
        res.status(429).json({
          error: "Terlalu banyak permintaan OTP Email dari jaringan ini. Silakan coba lagi nanti.",
          retryAfterSeconds: ipLimit.retryAfterSeconds
        });
        return;
      }
      const nowMs = Date.now();
      const challengeId = `eml_${crypto5.randomBytes(12).toString("hex")}`;
      const otpCode = generateEmailOtpCode();
      const sentAtMs = nowMs;
      const expiresAtMs = sentAtMs + config.ttlSeconds * 1e3;
      const resendAvailableAtMs = sentAtMs + config.resendCooldownSeconds * 1e3;
      const sentAt = new Date(sentAtMs).toISOString();
      const expiresAt = new Date(expiresAtMs).toISOString();
      const resendAvailableAt = new Date(resendAvailableAtMs).toISOString();
      const challenge = {
        id: `eoch-${sentAtMs}-${crypto5.randomUUID().slice(0, 8)}`,
        challengeId,
        recipientHash,
        recipientMasked,
        otpHash: computeEmailOtpHmac({ challengeId, recipientHash, purpose, otpCode }),
        purpose,
        expiresAtMs,
        expiresAt,
        attempts: 0,
        maxAttempts: config.maxAttempts,
        sentAtMs,
        sentAt,
        resendAvailableAtMs,
        resendAvailableAt,
        provider: provider.name,
        deliveryStatus: "failed",
        createdAt: sentAt
      };
      const reservation = await reserveEmailOtpChallenge(challenge, {
        windowMs: config.windowMs,
        maxSendsPerWindow: config.maxSendsPerWindow,
        nowMs
      });
      if (!reservation.reserved) {
        const retryAfterSeconds = reservation.retryAfterSeconds || config.resendCooldownSeconds;
        res.setHeader("Retry-After", String(retryAfterSeconds));
        res.status(429).json({
          error: reservation.reason === "cooldown" ? `Mohon tunggu ${retryAfterSeconds} detik sebelum meminta kode Email baru.` : "Batas pengiriman OTP Email untuk alamat ini telah tercapai. Silakan coba kembali nanti.",
          retryAfterSeconds
        });
        return;
      }
      const providerResult = await provider.sendAuthenticationOtp({
        email: normalizedEmail,
        otpCode,
        challengeId,
        ttlMinutes: Math.max(1, Math.round(config.ttlSeconds / 60))
      });
      challenge.providerMessageId = providerResult.providerMessageId;
      challenge.deliveryStatus = providerResult.deliveryStatus;
      const persisted = await updateEmailOtpChallenge(challenge, {
        attempts: 0,
        verifiedAt: void 0,
        consumedAt: void 0
      });
      if (!persisted) {
        res.status(503).json({
          error: "Status pengiriman Email belum dapat dipastikan. Silakan minta kode baru beberapa saat lagi."
        });
        return;
      }
      if (!providerResult.ok) {
        res.status(502).json({
          error: providerResult.safeErrorMessage || "Gagal mengirim kode verifikasi Email. Silakan coba beberapa saat lagi.",
          delivery_status: "failed",
          error_code: providerResult.errorCode || "SMTP_DELIVERY_FAILED"
        });
        return;
      }
      res.status(200).json({
        challenge_id: challengeId,
        expires_at: expiresAt,
        resend_available_at: resendAvailableAt,
        delivery_status: providerResult.apiDeliveryStatus,
        mode: "real_gmail_smtp",
        email_masked: recipientMasked,
        max_attempts: config.maxAttempts,
        status_message: `Permintaan pengiriman kode OTP telah diterima server email untuk ${recipientMasked}. Silakan periksa kotak masuk atau folder spam email Anda.`
      });
    } catch (error) {
      console.error("Email OTP send failed:", error instanceof Error ? error.message : "unknown error");
      res.status(503).json({
        error: "Layanan verifikasi Email belum siap. Periksa konfigurasi dan skema database."
      });
    }
  });
  app2.post("/api/otp/email/verify", async (req, res) => {
    if (!dependencies.isAllowedOrigin(req)) {
      sendInvalidOrigin(res);
      return;
    }
    try {
      const config = getEmailOtpConfigValues();
      const ipLimit = await consumeEmailOtpIpRateLimit(
        dependencies.getClientIp(req),
        {
          maxRequests: config.ipMaxVerifyAttemptsPerWindow,
          windowMs: config.windowMs
        },
        "verify"
      );
      if (!ipLimit.allowed) {
        res.setHeader("Retry-After", String(ipLimit.retryAfterSeconds));
        res.status(429).json({
          verified: false,
          error: "Terlalu banyak percobaan verifikasi OTP dari jaringan ini. Silakan coba lagi nanti.",
          retryAfterSeconds: ipLimit.retryAfterSeconds
        });
        return;
      }
    } catch (error) {
      console.error("Email OTP IP rate limit failed:", error instanceof Error ? error.message : "unknown error");
      res.status(503).json({
        verified: false,
        error: "Layanan verifikasi Email belum siap. Silakan coba kembali nanti."
      });
      return;
    }
    const body = req.body;
    const challengeId = typeof body?.challenge_id === "string" ? body.challenge_id.trim() : "";
    const normalizedEmail = normalizeEmailAddress(
      typeof body?.email === "string" ? body.email : void 0
    );
    const otpCode = typeof body?.otp === "string" ? body.otp.replace(/\s+/g, "").trim() : "";
    if (!challengeId || !normalizedEmail || !/^\d{6}$/.test(otpCode)) {
      sendInvalidChallenge(res);
      return;
    }
    try {
      const recipientHash = hashNormalizedEmail(normalizedEmail);
      const challenge = await getEmailOtpChallenge(challengeId, recipientHash);
      if (!challenge) {
        sendInvalidChallenge(res);
        return;
      }
      const nowMs = Date.now();
      if (challenge.deliveryStatus === "failed" || challenge.deliveryStatus === "bounced" || challenge.deliveryStatus === "complained" || challenge.deliveryStatus === "suppressed" || challenge.verifiedAt || challenge.consumedAt || nowMs > challenge.expiresAtMs) {
        sendInvalidChallenge(res);
        return;
      }
      if (challenge.attempts >= challenge.maxAttempts) {
        res.status(429).json({
          verified: false,
          error: "Batas maksimal percobaan verifikasi telah tercapai. Silakan minta kode baru.",
          remainingAttempts: 0
        });
        return;
      }
      const expectedState = {
        attempts: challenge.attempts,
        verifiedAt: challenge.verifiedAt,
        consumedAt: challenge.consumedAt
      };
      const expectedOtpHash = computeEmailOtpHmac({
        challengeId: challenge.challengeId,
        recipientHash: challenge.recipientHash,
        purpose: challenge.purpose,
        otpCode
      });
      if (!timingSafeEmailOtpHashEquals(expectedOtpHash, challenge.otpHash)) {
        challenge.attempts += 1;
        const persisted2 = await updateEmailOtpChallenge(challenge, expectedState);
        if (!persisted2) {
          res.status(409).json({
            verified: false,
            error: "Permintaan verifikasi sedang diproses. Silakan coba kembali."
          });
          return;
        }
        const remainingAttempts = Math.max(0, challenge.maxAttempts - challenge.attempts);
        res.status(remainingAttempts === 0 ? 429 : 400).json({
          verified: false,
          error: remainingAttempts === 0 ? "Batas maksimal percobaan verifikasi telah tercapai. Silakan minta kode baru." : "Kode verifikasi tidak sesuai atau sudah kedaluwarsa.",
          remainingAttempts
        });
        return;
      }
      const verifiedAt = new Date(nowMs).toISOString();
      const grantExpiresAtMs = nowMs + getEmailOtpConfigValues().grantTtlMs;
      const grant = createSignedEmailVerificationGrant({
        challengeId: challenge.challengeId,
        recipientHash: challenge.recipientHash,
        purpose: challenge.purpose,
        verifiedAt,
        expiresAtMs: grantExpiresAtMs
      });
      challenge.verifiedAt = verifiedAt;
      challenge.grantTokenHash = grant.grantTokenHash;
      challenge.grantExpiresAtMs = grantExpiresAtMs;
      const persisted = await updateEmailOtpChallenge(challenge, expectedState);
      if (!persisted) {
        sendInvalidChallenge(res);
        return;
      }
      res.status(200).json({
        verified: true,
        verification_grant: grant.grantToken,
        verified_at: verifiedAt,
        grant_expires_at: new Date(grantExpiresAtMs).toISOString(),
        email_masked: maskEmailAddress(normalizedEmail)
      });
    } catch (error) {
      console.error("Email OTP verification failed:", error instanceof Error ? error.message : "unknown error");
      res.status(503).json({
        verified: false,
        error: "Layanan verifikasi Email belum siap. Silakan coba kembali nanti."
      });
    }
  });
}

// server/duplicateDetector.ts
var DEFAULT_DUPLICATE_RADIUS_METERS = 250;
var EXTENDED_CANDIDATE_SEARCH_METERS = 500;
var INDONESIAN_STOPWORDS = /* @__PURE__ */ new Set([
  "di",
  "ke",
  "dari",
  "yang",
  "dan",
  "atau",
  "pada",
  "untuk",
  "dengan",
  "ini",
  "itu",
  "ada",
  "sudah",
  "belum",
  "sangat",
  "sekali",
  "agak",
  "kurang",
  "warga",
  "ciputat",
  "tangsel",
  "selatan",
  "tangerang",
  "mohon",
  "tolong",
  "segera",
  "lapor",
  "laporan",
  "pengaduan",
  "terkait",
  "masalah",
  "kondisi",
  "lokasi",
  "wilayah",
  "kecamatan",
  "kelurahan",
  "area",
  "sekitar",
  "dekat",
  "depan",
  "belakang",
  "samping",
  "arah",
  "bisa",
  "akan",
  "oleh",
  "karena",
  "agar",
  "supaya",
  "saat",
  "hari",
  "jam",
  "banyak",
  "sering",
  "perlu",
  "tidak",
  "bukan",
  "juga",
  "sudah",
  "masih"
]);
var CIVIC_FACILITY_KEYWORDS = [
  "jalan",
  "aspal",
  "lubang",
  "amblas",
  "paving",
  "trotoar",
  "bahu",
  "lampu",
  "pju",
  "tiang",
  "bohlam",
  "kabel",
  "gelap",
  "sampah",
  "tps",
  "limbah",
  "tumpukan",
  "bau",
  "drainase",
  "got",
  "gorong",
  "saluran",
  "selokan",
  "banjir",
  "genangan",
  "air",
  "jembatan",
  "halte",
  "taman",
  "pagar",
  "rambu",
  "marka",
  "loket",
  "antrean",
  "ktp",
  "kk",
  "puskesmas",
  "sekolah",
  "pasar",
  "masjid",
  "kelurahan",
  "posko",
  "parkir",
  "pk5",
  "pedagang",
  "pohon",
  "tumbang"
];
function normalizeCategoryFamily(category, subtype) {
  const cat = String(category || "").trim().toLowerCase();
  const sub = String(subtype || "").trim().toLowerCase();
  if (cat === "lampu_mati" || sub.includes("pju") || sub.includes("lampu")) {
    return "street_lighting";
  }
  if (cat === "sampah_menumpuk" || sub.includes("sampah") || sub.includes("limbah") || sub.includes("tps")) {
    return "waste_environment";
  }
  if (cat === "drainase_tersumbat" || sub.includes("drainase") || sub.includes("saluran") || sub.includes("banjir") || sub.includes("got")) {
    return "road_drainage_infra";
  }
  if (cat === "jalan_rusak" || cat === "fasilitas_rusak") {
    return "road_drainage_infra";
  }
  if (cat === "infrastruktur_fasilitas") {
    if (sub.includes("lampu") || sub.includes("penerangan")) return "street_lighting";
    return "road_drainage_infra";
  }
  if (cat === "lingkungan") {
    if (sub.includes("drainase") || sub.includes("banjir") || sub.includes("saluran")) {
      return "road_drainage_infra";
    }
    return "waste_environment";
  }
  if (cat === "pelayanan_publik") return "public_service";
  if (cat === "ketertiban_keamanan") return "order_security";
  return "other";
}
function normalizeToken(raw) {
  let token = raw.toLowerCase().replace(/[^a-z0-9]/g, "").trim();
  if (!token) return "";
  if (token.length >= 6) {
    if (token.startsWith("ber")) token = token.slice(3);
    else if (token.startsWith("ter")) token = token.slice(3);
    else if (token.startsWith("men")) token = token.slice(3);
    else if (token.startsWith("mem")) token = token.slice(3);
    else if (token.startsWith("meng")) token = token.slice(4);
    else if (token.startsWith("pem")) token = token.slice(3);
  }
  if (token.length >= 6 && token.endsWith("an")) {
    const stem = token.slice(0, -2);
    if (stem.length >= 4) token = stem;
  }
  return token;
}
function tokenizeIndonesianText(text) {
  if (!text || typeof text !== "string") return [];
  const rawTokens = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).map((t) => t.trim()).filter((t) => t.length >= 2 && !INDONESIAN_STOPWORDS.has(t));
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const raw of rawTokens) {
    const norm = normalizeToken(raw);
    if (norm.length >= 2 && !INDONESIAN_STOPWORDS.has(norm) && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}
function extractFacilityKeywords(text) {
  if (!text || typeof text !== "string") return [];
  const lower = text.toLowerCase();
  const tokens = new Set(tokenizeIndonesianText(lower));
  const matched = [];
  for (const kw of CIVIC_FACILITY_KEYWORDS) {
    const normKw = normalizeToken(kw);
    if (lower.includes(kw) || tokens.has(kw) || normKw && tokens.has(normKw)) {
      matched.push(kw);
    }
  }
  return matched;
}
function computeTokenOverlapSimilarity(tokensA, tokensB) {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) {
      overlap += 1;
      continue;
    }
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
  const unionSize = (/* @__PURE__ */ new Set([...setA, ...setB])).size;
  const jaccard = unionSize > 0 ? overlap / unionSize : 0;
  const dice = 2 * overlap / (setA.size + setB.size);
  return Math.min(1, Math.round((0.45 * jaccard + 0.55 * dice) * 100) / 100);
}
function parseReportTimestampMs(rep) {
  if (rep.createdAtIso) {
    const parsed = Date.parse(rep.createdAtIso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}
function isValidCoordinates(coords) {
  return Boolean(
    coords && typeof coords.lat === "number" && Number.isFinite(coords.lat) && typeof coords.lng === "number" && Number.isFinite(coords.lng)
  );
}
function analyzeReportDuplicates(input) {
  const checkedAt = input.submittedAtIso || (/* @__PURE__ */ new Date()).toISOString();
  const radiusMeters = input.radiusMeters ?? DEFAULT_DUPLICATE_RADIUS_METERS;
  if (!isValidCoordinates(input.coordinates) || !Array.isArray(input.existingReports)) {
    return {
      overallRisk: "low",
      topScore: 0,
      radiusMeters,
      checkedAt,
      candidates: []
    };
  }
  const submittedMs = Date.parse(checkedAt);
  const effectiveNowMs = Number.isFinite(submittedMs) ? submittedMs : Date.now();
  const inputTitleTokens = tokenizeIndonesianText(`${input.title} ${input.locationName || ""}`);
  const inputDescTokens = tokenizeIndonesianText(input.description);
  const inputKeywords = extractFacilityKeywords(
    `${input.title} ${input.description} ${input.subtype || ""} ${input.locationName || ""}`
  );
  const inputFamily = normalizeCategoryFamily(input.category, input.subtype);
  const inputSubtypeLower = (input.subtype || "").trim().toLowerCase();
  const candidates = [];
  for (const existing of input.existingReports) {
    if (!existing) continue;
    if (input.reportId && existing.id === input.reportId) continue;
    if (existing.status === "ditolak" || existing.verification?.isSuspectedFake) continue;
    if (!isValidCoordinates(existing.coordinates)) continue;
    const distanceMeters = Math.round(
      calculateDistanceMeters(
        input.coordinates.lat,
        input.coordinates.lng,
        existing.coordinates.lat,
        existing.coordinates.lng
      )
    );
    if (distanceMeters > EXTENDED_CANDIDATE_SEARCH_METERS) continue;
    const withinRadius250m = distanceMeters <= radiusMeters;
    const categoryMatch = existing.category === input.category;
    const existingFamily = normalizeCategoryFamily(existing.category, existing.subtype);
    const categoryFamilyMatch = categoryMatch || inputFamily !== "other" && inputFamily === existingFamily;
    const existingSubtypeLower = (existing.subtype || "").trim().toLowerCase();
    const subtypeMatch = Boolean(inputSubtypeLower && existingSubtypeLower) && (inputSubtypeLower === existingSubtypeLower || inputSubtypeLower.includes(existingSubtypeLower) || existingSubtypeLower.includes(inputSubtypeLower));
    const existingTitleTokens = tokenizeIndonesianText(
      `${existing.title} ${existing.locationName || ""}`
    );
    const existingDescTokens = tokenizeIndonesianText(existing.description);
    const existingKeywords = extractFacilityKeywords(
      `${existing.title} ${existing.description} ${existing.subtype || ""} ${existing.locationName || ""}`
    );
    const titleSimilarity = computeTokenOverlapSimilarity(inputTitleTokens, existingTitleTokens);
    const descriptionSimilarity = computeTokenOverlapSimilarity(
      inputDescTokens,
      existingDescTokens
    );
    const sharedFacilityKeywords = inputKeywords.filter((kw) => existingKeywords.includes(kw));
    if (!withinRadius250m && (!categoryFamilyMatch || titleSimilarity < 0.4 && descriptionSimilarity < 0.35)) {
      continue;
    }
    const existingMs = parseReportTimestampMs(existing);
    const timeDeltaHours = existingMs !== null ? Math.max(0, Math.round((effectiveNowMs - existingMs) / (1e3 * 60 * 60) * 10) / 10) : null;
    const candidateCompleted = existing.status === "selesai";
    let score = 0;
    let distanceScore = 0;
    const reasons = [];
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
      reasons.push(`Kategori laporan sama (${input.category.replace(/_/g, " ")}).`);
    } else if (categoryFamilyMatch) {
      score += 13;
      reasons.push("Rumpun kategori penanganan serupa.");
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
        `Kata kunci objek/fasilitas sama (${sharedFacilityKeywords.slice(0, 4).join(", ")}).`
      );
    } else if (sharedFacilityKeywords.length === 1) {
      score += 6;
      reasons.push(`Kata kunci objek terkait (${sharedFacilityKeywords[0]}).`);
    }
    if (timeDeltaHours !== null) {
      if (timeDeltaHours <= 72) {
        score += 5;
        reasons.push("Waktu pengiriman berdekatan (<= 72 jam).");
      } else if (timeDeltaHours <= 24 * 14) {
        score += 2;
      } else if (timeDeltaHours > 24 * 30) {
        score -= 12;
        reasons.push("Laporan kandidat dikirim lebih dari 30 hari lalu.");
      }
    }
    if (candidateCompleted) {
      score -= 22;
      reasons.push("Laporan kandidat berstatus selesai sehingga bobot duplikasi diturunkan.");
    }
    const hasMeaningfulContentOverlap = titleSimilarity >= 0.35 || descriptionSimilarity >= 0.22 || sharedFacilityKeywords.length >= 2;
    if (!hasMeaningfulContentOverlap && score > 62) {
      score = 62;
      reasons.push("Konten judul/deskripsi/kata kunci objek berbeda \u2014 ditahan pada tingkat sedang.");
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
    if (!withinRadius250m && boundedScore < 42) {
      continue;
    }
    if (!categoryFamilyMatch && boundedScore < 32) {
      continue;
    }
    let riskLevel = "low";
    if (boundedScore >= 72) {
      riskLevel = "high";
    } else if (boundedScore >= 42) {
      riskLevel = "medium";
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
        candidateCompleted
      },
      checkedAt,
      reviewStatus: "pending"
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
  let overallRisk = "low";
  if (topCandidates.some((c) => c.riskLevel === "high")) {
    overallRisk = "high";
  } else if (topCandidates.some((c) => c.riskLevel === "medium")) {
    overallRisk = "medium";
  }
  return {
    overallRisk,
    topScore,
    radiusMeters,
    checkedAt,
    candidates: topCandidates
  };
}

// server/preflightChecker.ts
import crypto6 from "crypto";
import fs2 from "fs";
import path2 from "path";

// server/generated/staticAssetsManifest.ts
var STATIC_ASSETS_MANIFEST = {
  version: 1,
  generated: true,
  generatedAt: "2026-12-16T17:47:40.066Z",
  sourceDir: "dist/assets/images",
  entries: [
    {
      "fileName": "cigap-mascot-email.png",
      "publicPath": "/assets/images/cigap-mascot-email.png",
      "sizeBytes": 763127,
      "sha256": "97cfaa90de7aa74229c3eda091d2ab15ccf1e07a0c5eeefae379b177f08d8ad4"
    },
    {
      "fileName": "cigap_logo.jpg",
      "publicPath": "/assets/images/cigap_logo.jpg",
      "sizeBytes": 285489,
      "sha256": "11943351ebfe2b26acd40d9f83eab6213ab5aedf8383ea70bf8abba7c70bb32c"
    },
    {
      "fileName": "drainage.jpg",
      "publicPath": "/assets/images/drainage.jpg",
      "sizeBytes": 1088263,
      "sha256": "ac9ecdce5090942e9d22bac26c9ed1c9d0a8d72531c12d4c49ac9f0e5236a1b9"
    },
    {
      "fileName": "drainage_canal_evidence_1789879710573.jpg",
      "publicPath": "/assets/images/drainage_canal_evidence_1789879710573.jpg",
      "sizeBytes": 1088263,
      "sha256": "ac9ecdce5090942e9d22bac26c9ed1c9d0a8d72531c12d4c49ac9f0e5236a1b9"
    },
    {
      "fileName": "min_ci.jpg",
      "publicPath": "/assets/images/min_ci.jpg",
      "sizeBytes": 398474,
      "sha256": "9748b8a0c27b44cfd6bf96af8768959922b0cfa4ebbfad075647c826006aca30"
    },
    {
      "fileName": "min_ci_mascot_1789476967593.jpg",
      "publicPath": "/assets/images/min_ci_mascot_1789476967593.jpg",
      "sizeBytes": 653320,
      "sha256": "8d4145ed055147baa3de18884f3edd58d45d99125d330c95c5e9e21ecb41047b"
    },
    {
      "fileName": "pothole.jpg",
      "publicPath": "/assets/images/pothole.jpg",
      "sizeBytes": 1103979,
      "sha256": "dfd89ab4b0d15608fca52de0ed3eabc50066b61911067d3a8cb625ef14672a88"
    },
    {
      "fileName": "road_pothole_evidence_1789879667430.jpg",
      "publicPath": "/assets/images/road_pothole_evidence_1789879667430.jpg",
      "sizeBytes": 1103979,
      "sha256": "dfd89ab4b0d15608fca52de0ed3eabc50066b61911067d3a8cb625ef14672a88"
    },
    {
      "fileName": "streetlight.jpg",
      "publicPath": "/assets/images/streetlight.jpg",
      "sizeBytes": 923466,
      "sha256": "011345ab79555ab083d19dc1197c468a7759db9b060fda719c914bc162bd3d68"
    },
    {
      "fileName": "streetlight_pju_evidence_1789879679606.jpg",
      "publicPath": "/assets/images/streetlight_pju_evidence_1789879679606.jpg",
      "sizeBytes": 923466,
      "sha256": "011345ab79555ab083d19dc1197c468a7759db9b060fda719c914bc162bd3d68"
    },
    {
      "fileName": "waste.jpg",
      "publicPath": "/assets/images/waste.jpg",
      "sizeBytes": 1042518,
      "sha256": "50961eceb9c1ab6833c9a5e9646b2bda6ac0334d13b9b76c787db5fbd9463a74"
    },
    {
      "fileName": "waste_cleanup_evidence_1789879692850.jpg",
      "publicPath": "/assets/images/waste_cleanup_evidence_1789879692850.jpg",
      "sizeBytes": 1042518,
      "sha256": "50961eceb9c1ab6833c9a5e9646b2bda6ac0334d13b9b76c787db5fbd9463a74"
    }
  ]
};

// server/preflightChecker.ts
var STATIC_IMAGE_PUBLIC_PREFIX = "/assets/images/";
var SAFE_STATIC_IMAGE_BASENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
function isValidStaticImageBasename(fileName) {
  if (!fileName || typeof fileName !== "string") return false;
  if (/[\x00-\x1f\x7f]/.test(fileName)) return false;
  if (fileName.includes("/") || fileName.includes("\\") || fileName.includes("..") || fileName.includes("%") || fileName.includes("?") || fileName.includes("#")) {
    return false;
  }
  if (path2.posix.basename(fileName) !== fileName || path2.win32.basename(fileName) !== fileName) {
    return false;
  }
  return SAFE_STATIC_IMAGE_BASENAME_RE.test(fileName);
}
function extractSafeStaticImageBasename(rawUrl) {
  if (typeof rawUrl !== "string") return null;
  if (!rawUrl.startsWith(STATIC_IMAGE_PUBLIC_PREFIX)) return null;
  const remainder = rawUrl.slice(STATIC_IMAGE_PUBLIC_PREFIX.length);
  if (!isValidStaticImageBasename(remainder)) return null;
  return remainder;
}
function isStaticImageCandidateUrl(rawUrl) {
  if (typeof rawUrl !== "string") return false;
  const value = rawUrl.trim();
  if (!value) return false;
  if (value.startsWith(STATIC_IMAGE_PUBLIC_PREFIX)) return true;
  if (value.includes("assets/images/") && !value.startsWith("http://") && !value.startsWith("https://") && !value.startsWith("data:") && !value.startsWith("/api/media/")) {
    return true;
  }
  return false;
}
function collectStaticImageUrlsFromReports(reports) {
  const uniqueUrls = /* @__PURE__ */ new Set();
  for (const report of reports) {
    if (isStaticImageCandidateUrl(report.photoUrl)) {
      uniqueUrls.add(report.photoUrl);
    }
    if (isStaticImageCandidateUrl(report.resolvedPhotoUrl)) {
      uniqueUrls.add(report.resolvedPhotoUrl);
    }
    for (const photo of report.photos || []) {
      if (isStaticImageCandidateUrl(photo?.url)) {
        uniqueUrls.add(photo.url);
      }
    }
  }
  return Array.from(uniqueUrls);
}
function buildValidManifestFileNameSet(manifest) {
  const fileNames = /* @__PURE__ */ new Set();
  if (!manifest || manifest.generated !== true || !Array.isArray(manifest.entries)) {
    return { generated: false, fileNames };
  }
  for (const entry of manifest.entries) {
    if (!entry || typeof entry.fileName !== "string" || typeof entry.publicPath !== "string") {
      continue;
    }
    if (!isValidStaticImageBasename(entry.fileName)) continue;
    if (entry.publicPath !== `${STATIC_IMAGE_PUBLIC_PREFIX}${entry.fileName}`) continue;
    if (typeof entry.sizeBytes !== "number" || !Number.isFinite(entry.sizeBytes) || entry.sizeBytes <= 0) {
      continue;
    }
    fileNames.add(entry.fileName);
  }
  return { generated: true, fileNames };
}
function existsAsSafeRegularFileInDir(baseDir, safeFileName) {
  const resolvedDir = path2.resolve(baseDir);
  const resolvedFile = path2.resolve(resolvedDir, safeFileName);
  if (!resolvedFile.startsWith(resolvedDir + path2.sep)) {
    return false;
  }
  try {
    return fs2.statSync(resolvedFile).isFile();
  } catch {
    return false;
  }
}
function verifyStaticImageAssets(rawUrls, options) {
  const isVercel = typeof options.isVercel === "boolean" ? options.isVercel : getDeploymentEnvironmentDetails().isVercel;
  const uniqueTargets = /* @__PURE__ */ new Map();
  for (const rawUrl of rawUrls) {
    if (typeof rawUrl !== "string" || rawUrl.length === 0) continue;
    const safeBasename = extractSafeStaticImageBasename(rawUrl);
    const dedupeKey = safeBasename ? `valid:${safeBasename}` : `invalid:${rawUrl}`;
    if (!uniqueTargets.has(dedupeKey)) {
      uniqueTargets.set(dedupeKey, { rawUrl, safeBasename });
    }
  }
  const missingAssets = [];
  const invalidPaths = [];
  if (isVercel) {
    const manifest = options.staticManifest ?? STATIC_ASSETS_MANIFEST;
    const { generated, fileNames } = buildValidManifestFileNameSet(manifest);
    for (const target of uniqueTargets.values()) {
      if (!target.safeBasename) {
        invalidPaths.push(target.rawUrl);
        missingAssets.push(target.rawUrl);
        continue;
      }
      if (!generated || !fileNames.has(target.safeBasename)) {
        missingAssets.push(`${STATIC_IMAGE_PUBLIC_PREFIX}${target.safeBasename}`);
      }
    }
    const expectedUniqueCount2 = uniqueTargets.size;
    return {
      source: "build_manifest",
      manifestGenerated: generated,
      expectedUniqueCount: expectedUniqueCount2,
      verifiedCount: Math.max(0, expectedUniqueCount2 - missingAssets.length),
      missingCount: missingAssets.length,
      missingAssets,
      invalidPaths
    };
  }
  const publicImagesDir = path2.join(options.rootDir, "public", "assets", "images");
  const distImagesDir = path2.join(options.rootDir, "dist", "assets", "images");
  for (const target of uniqueTargets.values()) {
    if (!target.safeBasename) {
      invalidPaths.push(target.rawUrl);
      missingAssets.push(target.rawUrl);
      continue;
    }
    const foundLocally = existsAsSafeRegularFileInDir(publicImagesDir, target.safeBasename) || existsAsSafeRegularFileInDir(distImagesDir, target.safeBasename);
    if (!foundLocally) {
      missingAssets.push(`${STATIC_IMAGE_PUBLIC_PREFIX}${target.safeBasename}`);
    }
  }
  const expectedUniqueCount = uniqueTargets.size;
  return {
    source: "local_filesystem",
    manifestGenerated: false,
    expectedUniqueCount,
    verifiedCount: Math.max(0, expectedUniqueCount - missingAssets.length),
    missingCount: missingAssets.length,
    missingAssets,
    invalidPaths
  };
}
function inspectLegacyJsonIntegrity(dataDir, rootDir, options = {}) {
  const dbPath = path2.join(dataDir, "cigap-db.json");
  const uploadsDir = path2.join(dataDir, "uploads");
  if (!fs2.existsSync(dbPath)) {
    return {
      status: "NEEDS REVIEW",
      summary: "File sumber lama data/cigap-db.json tidak ditemukan di direktori kerja saat ini.",
      actionHint: "Pastikan arsip backup JSON lama tetap tersimpan aman sebelum cutover.",
      meta: { fileExists: false }
    };
  }
  try {
    const rawBuf = fs2.readFileSync(dbPath);
    const sha256Short = crypto6.createHash("sha256").update(rawBuf).digest("hex").slice(0, 16);
    const parsed = JSON.parse(rawBuf.toString("utf-8"));
    const reports = Array.isArray(parsed.reports) ? parsed.reports : [];
    const reporters = Array.isArray(parsed.reporters) ? parsed.reporters : [];
    const expectedIds = [
      "CPT-2026-001",
      "CPT-2026-002",
      "CPT-2026-003",
      "CPT-2026-004",
      "CPT-2026-005",
      "CPT-2026-006",
      "CPT-2026-007"
    ];
    const idSet = new Set(reports.map((r) => r.id));
    const presentLegacyCount = expectedIds.filter((id) => idSet.has(id)).length;
    const hasPlp001 = reporters.some((r) => r.id_pelapor === "PLP-2026-001");
    const uniqueStaticUrls = collectStaticImageUrlsFromReports(reports);
    const staticCheck = verifyStaticImageAssets(uniqueStaticUrls, {
      rootDir,
      isVercel: options.isVercel,
      staticManifest: options.staticManifest
    });
    const missingStaticAssets = staticCheck.missingCount;
    const localUploadCount = fs2.existsSync(uploadsDir) ? fs2.readdirSync(uploadsDir, { withFileTypes: true }).filter((e) => e.isFile()).length : 0;
    if (presentLegacyCount === 7 && hasPlp001 && missingStaticAssets === 0) {
      return {
        status: "READY",
        summary: `Sumber data lama utuh: ${reports.length} laporan (7/7 CPT-2026-001..007), ${reporters.length} pelapor (PLP-2026-001 ada), ${localUploadCount} unggahan lokal, 0 foto statis hilang.`,
        meta: {
          reportsCount: reports.length,
          reportersCount: reporters.length,
          legacySevenComplete: true,
          hasPlp001,
          localUploadCount,
          sha256Prefix: sha256Short,
          missingStaticAssets: 0,
          staticAssetSource: staticCheck.source,
          expectedStaticAssets: staticCheck.expectedUniqueCount,
          invalidStaticAssetPaths: staticCheck.invalidPaths.length
        }
      };
    }
    return {
      status: "NEEDS REVIEW",
      summary: `Integritas data lama perlu diperiksa: ${presentLegacyCount}/7 laporan awal, PLP-2026-001=${hasPlp001 ? "ada" : "tidak ada"}, foto statis hilang=${missingStaticAssets}.`,
      actionHint: staticCheck.source === "build_manifest" && !staticCheck.manifestGenerated && missingStaticAssets > 0 ? 'Build-time static asset manifest belum terbentuk. Jalankan "npm run build" agar dist/assets/images terverifikasi sebelum bundle API.' : "Jalankan backup & verifikasi data/cigap-db.json sebelum migrasi.",
      meta: {
        reportsCount: reports.length,
        reportersCount: reporters.length,
        legacySevenComplete: presentLegacyCount === 7,
        hasPlp001,
        missingStaticAssets,
        staticAssetSource: staticCheck.source,
        expectedStaticAssets: staticCheck.expectedUniqueCount,
        invalidStaticAssetPaths: staticCheck.invalidPaths.length
      }
    };
  } catch {
    return {
      status: "INVALID",
      summary: "File data/cigap-db.json gagal dibaca atau format JSON rusak.",
      actionHint: "Pulihkan data/cigap-db.json dari arsip backup sebelum menjalankan migrasi.",
      meta: { fileExists: true, parseError: true }
    };
  }
}
function inspectLegacyPostgresIntegrity(pgHealth, rootDir, options = {}) {
  if (!pgHealth.connected) {
    return {
      status: "INVALID",
      summary: "Integritas data historis di PostgreSQL tidak dapat diperiksa karena koneksi database gagal.",
      actionHint: "Periksa DATABASE_URL dan status koneksi PostgreSQL sebelum memeriksa data historis.",
      meta: {
        source: "postgresql",
        connected: false,
        legacySevenComplete: false,
        hasPlp001: false
      }
    };
  }
  if (!pgHealth.schemaValid) {
    const presentTablesCount = Math.max(
      0,
      REQUIRED_POSTGRES_TABLES.length - pgHealth.missingTables.length
    );
    return {
      status: "NEEDS REVIEW",
      summary: `Skema PostgreSQL belum lengkap (${presentTablesCount}/${REQUIRED_POSTGRES_TABLES.length} tabel), sehingga baseline CPT-2026-001..007 belum dapat diverifikasi.`,
      actionHint: "Jalankan migrasi skema & data (npm run migrate:staging) menggunakan DATABASE_URL_UNPOOLED.",
      meta: {
        source: "postgresql",
        connected: true,
        schemaValid: false,
        legacySevenComplete: false,
        hasPlp001: false
      }
    };
  }
  const hasCpt001To007 = Boolean(pgHealth.legacyBaselinePresent?.hasCpt001To007);
  const hasPlp001 = Boolean(pgHealth.legacyBaselinePresent?.hasPlp001);
  const expectedSeedStaticUrls = collectStaticImageUrlsFromReports(INITIAL_REPORTS);
  const staticCheck = verifyStaticImageAssets(expectedSeedStaticUrls, {
    rootDir,
    isVercel: options.isVercel,
    staticManifest: options.staticManifest
  });
  const missingStaticAssets = staticCheck.missingCount;
  const reportsCount = pgHealth.counts?.reports ?? 0;
  const reportersCount = pgHealth.counts?.reporters ?? 0;
  if (hasCpt001To007 && hasPlp001 && missingStaticAssets === 0) {
    return {
      status: "READY",
      summary: `Baseline data historis PostgreSQL utuh: ${reportsCount} laporan (7/7 CPT-2026-001..007), ${reportersCount} pelapor (PLP-2026-001 ada), 0 foto statis hilang.`,
      meta: {
        source: "postgresql",
        reportsCount,
        reportersCount,
        legacySevenComplete: true,
        hasPlp001: true,
        missingStaticAssets: 0,
        staticAssetSource: staticCheck.source,
        expectedStaticAssets: staticCheck.expectedUniqueCount,
        invalidStaticAssetPaths: staticCheck.invalidPaths.length
      }
    };
  }
  return {
    status: "NEEDS REVIEW",
    summary: `Baseline data historis PostgreSQL belum lengkap: CPT-2026-001..007=${hasCpt001To007 ? "lengkap (7/7)" : "TIDAK LENGKAP"}, PLP-2026-001=${hasPlp001 ? "ada" : "tidak ada"}, foto statis hilang=${missingStaticAssets}.`,
    actionHint: hasCpt001To007 && hasPlp001 && missingStaticAssets > 0 ? staticCheck.source === "build_manifest" && !staticCheck.manifestGenerated ? 'Build-time static asset manifest belum terbentuk. Jalankan "npm run build" agar dist/assets/images terverifikasi sebelum bundle API.' : "Pastikan seluruh 8 gambar statis laporan awal tersedia di dist/assets/images saat build." : "Jalankan skrip migrasi idempoten (scripts/migrate-json-to-postgres.ts) agar 7 laporan awal CPT-2026-001..007 dan PLP-2026-001 terimpor utuh ke PostgreSQL.",
    meta: {
      source: "postgresql",
      reportsCount,
      reportersCount,
      legacySevenComplete: hasCpt001To007,
      hasPlp001,
      missingStaticAssets,
      staticAssetSource: staticCheck.source,
      expectedStaticAssets: staticCheck.expectedUniqueCount,
      invalidStaticAssetPaths: staticCheck.invalidPaths.length
    }
  };
}
async function runProductionPreflightCheck(options = {}) {
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const envDetails = getDeploymentEnvironmentDetails();
  const isHardenedRuntime = isHardenedCloudRuntime();
  const isVercel = envDetails.isVercel;
  const rootDir = options.rootDir || process.cwd();
  const dataDir = options.dataDir || process.env.CIGAP_DATA_DIR?.trim() || (isVercel ? path2.join("/tmp", "cigap-data") : path2.join(rootDir, "data"));
  const [pgHealth, mediaProbe] = await Promise.all([
    checkPostgresHealthAndSchema(),
    probeMediaStorageConnectivity()
  ]);
  const mediaStatus = getMediaStorageStatus();
  const emailOtpRuntime = getEmailOtpRuntimeStatus();
  const storageDriver = getConfiguredStorageDriver();
  const legacyCheck = isPostgresDriverEnabled() ? inspectLegacyPostgresIntegrity(pgHealth, rootDir, {
    isVercel,
    staticManifest: options.staticManifest
  }) : inspectLegacyJsonIntegrity(dataDir, rootDir, {
    isVercel,
    staticManifest: options.staticManifest
  });
  const pgActive = isPostgresDriverEnabled() && pgHealth.connected && pgHealth.schemaValid;
  const items = [];
  {
    let status = "NOT CONFIGURED";
    let summary = 'DATABASE_URL belum dikonfigurasi dan CIGAP_STORAGE_DRIVER masih "json".';
    let actionHint = "Siapkan PostgreSQL Neon/Supabase, pasang DATABASE_URL (pooled), DATABASE_URL_UNPOOLED (migrasi), dan CIGAP_STORAGE_DRIVER=postgres di Vercel Environment Variables.";
    if (pgHealth.configured) {
      if (!pgHealth.connected) {
        status = "INVALID";
        summary = `Koneksi ke PostgreSQL gagal: ${pgHealth.errorMessage || "periksa DATABASE_URL dan SSL."}`;
      } else if (!pgHealth.driverActive) {
        status = "NEEDS REVIEW";
        summary = `PostgreSQL terhubung (${pgHealth.serverVersion}, ${pgHealth.latencyMs}ms), tetapi CIGAP_STORAGE_DRIVER masih "${storageDriver}" (belum "postgres").`;
        actionHint = "Aktifkan CIGAP_STORAGE_DRIVER=postgres setelah migrasi Staging terverifikasi.";
      } else if (!pgHealth.unpooledUrlConfigured) {
        status = "NEEDS REVIEW";
        summary = `PostgreSQL pooled terhubung (${pgHealth.serverVersion}, ${pgHealth.latencyMs}ms), tetapi DATABASE_URL_UNPOOLED belum diset untuk migrasi DDL.`;
        actionHint = "Tambahkan DATABASE_URL_UNPOOLED (direct connection) untuk menjalankan skrip migrasi.";
      } else {
        status = "READY";
        summary = `PostgreSQL pooled & unpooled aktif (${pgHealth.serverVersion}, latensi ${pgHealth.latencyMs}ms, driver=postgres).`;
        actionHint = void 0;
      }
    }
    items.push({
      id: "postgresql_connection",
      order: 1,
      label: "PostgreSQL Connection",
      category: "database",
      status,
      summary,
      actionHint,
      meta: {
        driver: storageDriver,
        pooledConfigured: pgHealth.pooledUrlConfigured,
        unpooledConfigured: pgHealth.unpooledUrlConfigured,
        connected: pgHealth.connected,
        latencyMs: pgHealth.latencyMs
      }
    });
  }
  {
    let status = "NOT CONFIGURED";
    let summary = "Skema PostgreSQL belum dapat diperiksa karena DATABASE_URL belum aktif.";
    let actionHint = "Jalankan db/migrations/001_cigap_schema.sql melalui scripts/migrate-json-to-postgres.ts --apply --target=staging.";
    if (pgHealth.configured && !pgHealth.connected) {
      status = "INVALID";
      summary = "Gagal memeriksa tabel PostgreSQL karena koneksi database gagal.";
    } else if (pgHealth.connected) {
      if (pgHealth.schemaValid) {
        status = "READY";
        summary = `Seluruh 17 tabel skema CiGap tersedia (${pgHealth.appliedMigrations.join(", ") || "001_cigap_schema"}).`;
        actionHint = void 0;
      } else {
        status = "NEEDS REVIEW";
        summary = `${pgHealth.missingTables.length} tabel wajib belum ditemukan di PostgreSQL: ${pgHealth.missingTables.slice(0, 5).join(", ")}${pgHealth.missingTables.length > 5 ? ", ..." : ""}.`;
      }
    }
    items.push({
      id: "database_schema",
      order: 2,
      label: "Database Schema",
      category: "database",
      status,
      summary,
      actionHint,
      meta: {
        schemaValid: pgHealth.schemaValid,
        missingTablesCount: pgHealth.missingTables.length
      }
    });
  }
  {
    let status = "NOT CONFIGURED";
    let summary = "Data operasional masih berada di penyimpanan JSON lokal; migrasi ke PostgreSQL belum dijalankan.";
    let actionHint = "Jalankan backup (npm run backup:legacy), dry-run (npm run migrate:dry-run), lalu migrasi Staging (npm run migrate:staging).";
    if (pgHealth.connected && pgHealth.schemaValid && pgHealth.counts) {
      if (pgHealth.legacyBaselinePresent?.hasCpt001To007 && pgHealth.legacyBaselinePresent?.hasPlp001) {
        status = pgHealth.driverActive ? "READY" : "NEEDS REVIEW";
        summary = pgHealth.driverActive ? `Migrasi terverifikasi: ${pgHealth.counts.reports} laporan (termasuk CPT-2026-001..007), ${pgHealth.counts.reporters} pelapor (termasuk PLP-2026-001), ${pgHealth.counts.photos} foto, ${pgHealth.counts.auditLogs} audit log.` : `Data historis sudah ada di PostgreSQL (${pgHealth.counts.reports} laporan), namun runtime masih memakai driver "${storageDriver}".`;
        actionHint = pgHealth.driverActive ? void 0 : "Ubah CIGAP_STORAGE_DRIVER=postgres setelah seluruh pemeriksaan Staging lulus.";
      } else if (pgHealth.counts.reports === 0) {
        status = "NOT CONFIGURED";
        summary = "Skema PostgreSQL sudah siap tetapi tabel laporan masih kosong (belum diimpor dari backup JSON).";
      } else {
        status = "NEEDS REVIEW";
        summary = `PostgreSQL berisi ${pgHealth.counts.reports} laporan, namun kelengkapan 7 laporan awal (${pgHealth.legacyBaselinePresent?.foundLegacyReportIds.length || 0}/7) atau PLP-2026-001 perlu diverifikasi.`;
      }
    } else if (pgHealth.configured && !pgHealth.connected) {
      status = "INVALID";
      summary = "Status migrasi tidak dapat diverifikasi karena koneksi PostgreSQL gagal.";
    }
    items.push({
      id: "migration_status",
      order: 3,
      label: "Migration Status",
      category: "database",
      status,
      summary,
      actionHint,
      meta: {
        pgReports: pgHealth.counts?.reports ?? null,
        pgReporters: pgHealth.counts?.reporters ?? null,
        legacyCompleteInPg: pgHealth.legacyBaselinePresent?.hasCpt001To007 ?? false
      }
    });
  }
  items.push({
    id: "legacy_data_integrity",
    order: 4,
    label: "Legacy Data Integrity",
    category: "database",
    status: legacyCheck.status,
    summary: legacyCheck.summary,
    actionHint: legacyCheck.actionHint,
    meta: legacyCheck.meta
  });
  {
    let status = "NOT CONFIGURED";
    let summary = mediaStatus.statusMessage;
    let actionHint = "Konfigurasikan CIGAP_MEDIA_DRIVER=vercel_blob + BLOB_READ_WRITE_TOKEN (private store) atau S3 Private Bucket di Vercel Environment Variables.";
    if (mediaStatus.driver === "vercel_blob" || mediaStatus.driver === "s3") {
      if (!mediaStatus.readyForProduction) {
        status = "NOT CONFIGURED";
      } else if (mediaProbe.ok) {
        status = "READY";
        summary = `${mediaProbe.detail} Akses foto privat dilayani melalui proxy backend /api/media/:id.`;
        actionHint = void 0;
      } else {
        status = "INVALID";
        summary = mediaProbe.detail;
      }
    } else {
      status = "NOT CONFIGURED";
    }
    items.push({
      id: "photo_storage",
      order: 5,
      label: "Photo Storage",
      category: "media",
      status,
      summary,
      actionHint,
      meta: {
        driver: mediaStatus.driver,
        isPrivateByDefault: mediaStatus.isPrivateByDefault,
        isPersistentOnVercel: mediaStatus.isPersistentOnVercel
      }
    });
  }
  {
    const configuredProvider = (process.env.EMAIL_OTP_PROVIDER || "").trim().toLowerCase();
    const smtpHostConfigured = (process.env.GMAIL_SMTP_HOST || "").trim().toLowerCase() === "smtp.gmail.com";
    const smtpPortConfigured = (process.env.GMAIL_SMTP_PORT || "").trim() === "465";
    const smtpSecureConfigured = (process.env.GMAIL_SMTP_SECURE || "").trim().toLowerCase() === "true";
    const smtpUserConfigured = emailOtpRuntime.smtpUserConfigured;
    const smtpAppPasswordConfigured = (process.env.GMAIL_SMTP_APP_PASSWORD || "").replace(/\s+/g, "").length >= 16;
    let status = "NOT CONFIGURED";
    let summary = "";
    let actionHint;
    if (configuredProvider && configuredProvider !== "gmail_smtp") {
      status = "INVALID";
      summary = `EMAIL_OTP_PROVIDER="${configuredProvider}" tidak didukung. Sistem mewajibkan EMAIL_OTP_PROVIDER=gmail_smtp (mode simulasi dan provider lama telah dihapus).`;
      actionHint = "Set EMAIL_OTP_PROVIDER=gmail_smtp beserta GMAIL_SMTP_HOST, GMAIL_SMTP_PORT, GMAIL_SMTP_SECURE, GMAIL_SMTP_USER, dan GMAIL_SMTP_APP_PASSWORD di Environment Variables server.";
    } else if (!configuredProvider) {
      status = "NOT CONFIGURED";
      summary = 'EMAIL_OTP_PROVIDER belum dikonfigurasi (wajib "gmail_smtp"). Pengiriman Email OTP berada pada status fail-closed (unconfigured_blocked).';
      actionHint = "Lengkapi EMAIL_OTP_PROVIDER=gmail_smtp, GMAIL_SMTP_HOST=smtp.gmail.com, GMAIL_SMTP_PORT=465, GMAIL_SMTP_SECURE=true, GMAIL_SMTP_USER, dan GMAIL_SMTP_APP_PASSWORD di server.";
    } else if (!pgActive) {
      status = "NEEDS REVIEW";
      summary = `Provider Email OTP diset ke gmail_smtp (mode runtime: ${emailOtpRuntime.mode}), namun pengiriman OTP Email tetap diblokir sampai PostgreSQL persisten aktif.`;
      actionHint = "Aktifkan PostgreSQL persisten (DATABASE_URL + CIGAP_STORAGE_DRIVER=postgres) sebelum mengaktifkan Email OTP Gmail SMTP.";
    } else if (emailOtpRuntime.mode === "real_gmail_smtp") {
      status = "READY";
      summary = "Konfigurasi Email OTP Gmail SMTP dan PostgreSQL persisten tersedia di server (status ini menandakan kesiapan konfigurasi, bukan bukti penerimaan inbox).";
    } else {
      status = "NOT CONFIGURED";
      summary = emailOtpRuntime.missingRequirements.length > 0 ? `Konfigurasi Gmail SMTP belum lengkap: ${emailOtpRuntime.missingRequirements.join(" ")}` : "Konfigurasi Gmail SMTP Email OTP belum lengkap. Pelaporan warga tanpa OTP tetap berjalan normal.";
      actionHint = "Lengkapi EMAIL_OTP_PROVIDER=gmail_smtp, GMAIL_SMTP_HOST=smtp.gmail.com, GMAIL_SMTP_PORT=465, GMAIL_SMTP_SECURE=true, GMAIL_SMTP_USER, GMAIL_SMTP_APP_PASSWORD, OTP_HASH_SECRET, dan CIGAP_EMAIL_ENCRYPTION_KEY di environment server.";
    }
    items.push({
      id: "email_otp_provider",
      order: 6,
      label: "Email OTP Provider (Gmail SMTP)",
      category: "email_otp",
      status,
      summary,
      actionHint,
      meta: {
        configuredProvider: configuredProvider || "(unset)",
        runtimeMode: emailOtpRuntime.mode,
        smtpHostConfigured,
        smtpPortConfigured,
        smtpSecureConfigured,
        smtpUserConfigured,
        smtpAppPasswordConfigured,
        realGmailSmtpReady: emailOtpRuntime.realGmailSmtpReady
      }
    });
  }
  {
    const encKey = process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim() || "";
    const otpSecret = process.env.OTP_HASH_SECRET?.trim() || "";
    const phoneKey = process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() || "";
    let status = "NOT CONFIGURED";
    let summary = "CIGAP_EMAIL_ENCRYPTION_KEY belum dikonfigurasi (enkripsi AES-256-GCM alamat email pelapor masih memakai fallback sementara).";
    let actionHint = "Generate kunci acak terpisah minimal 32 karakter (openssl rand -hex 32) untuk CIGAP_EMAIL_ENCRYPTION_KEY di environment server.";
    if (encKey.length > 0 && encKey.length < 32) {
      status = encKey.length >= 16 ? "NEEDS REVIEW" : "INVALID";
      summary = `CIGAP_EMAIL_ENCRYPTION_KEY terlalu pendek (${encKey.length} karakter). Minimal 32 karakter acak untuk Production.`;
    } else if (encKey.length >= 32 && (otpSecret && encKey === otpSecret || phoneKey && encKey === phoneKey)) {
      status = "NEEDS REVIEW";
      summary = "CIGAP_EMAIL_ENCRYPTION_KEY sama dengan kunci rahasia lain. Pisahkan kunci untuk isolasi kriptografi.";
    } else if (encKey.length >= 32) {
      status = "READY";
      summary = "CIGAP_EMAIL_ENCRYPTION_KEY terkonfigurasi kuat & terpisah untuk enkripsi AES-256-GCM alamat email pelapor.";
      actionHint = void 0;
    }
    items.push({
      id: "email_encryption_key",
      order: 7,
      label: "Email Encryption Key",
      category: "security",
      status,
      summary,
      actionHint,
      meta: { configured: encKey.length > 0, meetsProductionLength: encKey.length >= 32 }
    });
  }
  {
    const secret = process.env.OTP_HASH_SECRET?.trim() || "";
    let status = "NOT CONFIGURED";
    let summary = "OTP_HASH_SECRET belum dikonfigurasi (saat ini menggunakan kunci sementara per-proses).";
    let actionHint = "Generate secret acak minimal 32 karakter (openssl rand -hex 32) dan pasang di Vercel Environment Variables sebagai OTP_HASH_SECRET.";
    if (secret.length > 0 && secret.length < 32) {
      status = secret.length >= 16 ? "NEEDS REVIEW" : "INVALID";
      summary = `OTP_HASH_SECRET terlalu pendek (${secret.length} karakter). Disarankan minimal 32 karakter acak untuk Production.`;
    } else if (secret.length >= 32) {
      status = "READY";
      summary = "OTP_HASH_SECRET terkonfigurasi kuat (\u2265 32 karakter) untuk HMAC Email OTP dan verifikasi grant.";
      actionHint = void 0;
    }
    items.push({
      id: "otp_hash_secret",
      order: 8,
      label: "OTP Hash Secret",
      category: "security",
      status,
      summary,
      actionHint,
      meta: { configured: secret.length > 0, meetsProductionLength: secret.length >= 32 }
    });
  }
  {
    const encKey = process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim() || "";
    const otpSecret = process.env.OTP_HASH_SECRET?.trim() || "";
    let status = "NOT CONFIGURED";
    let summary = "CIGAP_PHONE_ENCRYPTION_KEY belum dikonfigurasi (enkripsi AES-256-GCM masih menggunakan fallback sementara).";
    let actionHint = "Generate kunci acak terpisah minimal 32 karakter (openssl rand -hex 32) untuk CIGAP_PHONE_ENCRYPTION_KEY agar kontak warga terenkripsi persisten lintas redeploy.";
    if (encKey.length > 0 && encKey.length < 32) {
      status = encKey.length >= 16 ? "NEEDS REVIEW" : "INVALID";
      summary = `CIGAP_PHONE_ENCRYPTION_KEY terlalu pendek (${encKey.length} karakter). Minimal 32 karakter untuk Production.`;
    } else if (encKey.length >= 32 && otpSecret && encKey === otpSecret) {
      status = "NEEDS REVIEW";
      summary = "CIGAP_PHONE_ENCRYPTION_KEY sama dengan OTP_HASH_SECRET. Pisahkan kedua kunci untuk isolasi kriptografi.";
    } else if (encKey.length >= 32) {
      status = "READY";
      summary = "CIGAP_PHONE_ENCRYPTION_KEY terkonfigurasi kuat & terpisah untuk enkripsi AES-256-GCM kontak warga.";
      actionHint = void 0;
    }
    items.push({
      id: "phone_encryption_key",
      order: 9,
      label: "Phone Encryption Key",
      category: "security",
      status,
      summary,
      actionHint,
      meta: { configured: encKey.length > 0, meetsProductionLength: encKey.length >= 32 }
    });
  }
  {
    let status = "NOT CONFIGURED";
    let summary = "Rate limiter Email OTP masih menggunakan memori proses lokal (tidak konsisten lintas instance Vercel Serverless).";
    let actionHint = "Aktifkan PostgreSQL (CIGAP_STORAGE_DRIVER=postgres) agar tabel otp_rate_limits & otp_challenges menyimpan rate limit lintas instance.";
    if (pgActive) {
      status = "READY";
      summary = "Rate limiting Email OTP (per-email, per-IP, cooldown 60 detik, batas 3/15 menit) tersimpan persisten di PostgreSQL (otp_rate_limits & otp_challenges).";
      actionHint = void 0;
    } else if (pgHealth.connected && pgHealth.schemaValid) {
      status = "NEEDS REVIEW";
      summary = "Tabel otp_rate_limits sudah ada di PostgreSQL, tetapi runtime belum memakai CIGAP_STORAGE_DRIVER=postgres.";
    }
    items.push({
      id: "rate_limit_storage",
      order: 10,
      label: "Rate Limit Storage",
      category: "security",
      status,
      summary,
      actionHint,
      meta: { persistent: pgActive }
    });
  }
  const countsByStatus = {
    READY: 0,
    "NOT CONFIGURED": 0,
    INVALID: 0,
    "NEEDS REVIEW": 0
  };
  for (const it of items) {
    countsByStatus[it.status] += 1;
  }
  const byId = new Map(items.map((it) => [it.id, it.status]));
  const databaseReady = byId.get("postgresql_connection") === "READY" && byId.get("database_schema") === "READY" && byId.get("migration_status") === "READY";
  const mediaReady = byId.get("photo_storage") === "READY";
  const emailOtpProductionReady = databaseReady && byId.get("email_otp_provider") === "READY" && byId.get("email_encryption_key") === "READY" && byId.get("otp_hash_secret") === "READY" && byId.get("rate_limit_storage") === "READY";
  const canCutoverProduction = databaseReady && mediaReady && emailOtpProductionReady && byId.get("phone_encryption_key") === "READY" && countsByStatus.READY === items.length;
  const requiredEnvChecklist = [
    {
      name: "DATABASE_URL",
      group: "database",
      configured: Boolean(process.env.DATABASE_URL?.trim()),
      requiredForProduction: true,
      purpose: "Pooled PostgreSQL URL (Neon/Supabase) untuk runtime serverless Vercel"
    },
    {
      name: "DATABASE_URL_UNPOOLED",
      group: "database",
      configured: Boolean(process.env.DATABASE_URL_UNPOOLED?.trim()),
      requiredForProduction: true,
      purpose: "Direct/unpooled PostgreSQL URL khusus menjalankan DDL & skrip migrasi"
    },
    {
      name: "CIGAP_STORAGE_DRIVER",
      group: "database",
      configured: process.env.CIGAP_STORAGE_DRIVER?.trim().toLowerCase() === "postgres",
      requiredForProduction: true,
      purpose: 'Switch penyimpanan: "json" (dev) atau "postgres" (Staging/Production)'
    },
    {
      name: "CIGAP_MEDIA_DRIVER",
      group: "media",
      configured: ["vercel_blob", "s3"].includes(
        (process.env.CIGAP_MEDIA_DRIVER || "").trim().toLowerCase()
      ),
      requiredForProduction: true,
      purpose: 'Driver media privat: "vercel_blob" atau "s3"'
    },
    {
      name: "BLOB_READ_WRITE_TOKEN",
      group: "media",
      configured: mediaStatus.driver === "s3" ? mediaStatus.s3Configured : Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim()),
      requiredForProduction: mediaStatus.driver !== "s3",
      purpose: mediaStatus.driver === "s3" ? "Opsional (aktif memakai S3_ENDPOINT/S3_BUCKET/S3_REGION/S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY)" : "Token private store Vercel Blob (atau gunakan set variabel S3_* dengan CIGAP_MEDIA_DRIVER=s3)"
    },
    {
      name: "EMAIL_OTP_PROVIDER",
      group: "email_otp",
      configured: (process.env.EMAIL_OTP_PROVIDER || "").trim().toLowerCase() === "gmail_smtp",
      requiredForProduction: true,
      purpose: 'Wajib "gmail_smtp" untuk pengiriman Email OTP nyata melalui Gmail SMTP'
    },
    {
      name: "GMAIL_SMTP_HOST",
      group: "email_otp",
      configured: (process.env.GMAIL_SMTP_HOST || "").trim().toLowerCase() === "smtp.gmail.com",
      requiredForProduction: true,
      purpose: "Host SMTP Gmail (wajib smtp.gmail.com)"
    },
    {
      name: "GMAIL_SMTP_PORT",
      group: "email_otp",
      configured: (process.env.GMAIL_SMTP_PORT || "").trim() === "465",
      requiredForProduction: true,
      purpose: "Port SMTPS Gmail (wajib 465)"
    },
    {
      name: "GMAIL_SMTP_SECURE",
      group: "email_otp",
      configured: (process.env.GMAIL_SMTP_SECURE || "").trim().toLowerCase() === "true",
      requiredForProduction: true,
      purpose: 'Wajib "true" untuk koneksi TLS langsung pada port 465'
    },
    {
      name: "GMAIL_SMTP_USER",
      group: "email_otp",
      configured: emailOtpRuntime.smtpUserConfigured,
      requiredForProduction: true,
      purpose: "Alamat akun Gmail khusus aplikasi CiGap (juga digunakan sebagai pengirim CiGap <email>)"
    },
    {
      name: "GMAIL_SMTP_APP_PASSWORD",
      group: "email_otp",
      configured: (process.env.GMAIL_SMTP_APP_PASSWORD || "").replace(/\s+/g, "").length >= 16,
      requiredForProduction: true,
      purpose: "Google App Password 16 karakter (server-side only, tidak pernah ditampilkan atau dicatat ke log)"
    },
    {
      name: "CIGAP_EMAIL_ENCRYPTION_KEY",
      group: "security",
      configured: (process.env.CIGAP_EMAIL_ENCRYPTION_KEY?.trim().length || 0) >= 32,
      requiredForProduction: true,
      purpose: "Kunci rahasia \u2265 32 karakter terpisah untuk enkripsi AES-256-GCM alamat email pelapor"
    },
    {
      name: "OTP_HASH_SECRET",
      group: "security",
      configured: (process.env.OTP_HASH_SECRET?.trim().length || 0) >= 32,
      requiredForProduction: true,
      purpose: "Kunci rahasia \u2265 32 karakter untuk HMAC Email OTP, grant verifikasi, & phone hash"
    },
    {
      name: "CIGAP_PHONE_ENCRYPTION_KEY",
      group: "security",
      configured: (process.env.CIGAP_PHONE_ENCRYPTION_KEY?.trim().length || 0) >= 32,
      requiredForProduction: true,
      purpose: "Kunci rahasia \u2265 32 karakter terpisah untuk enkripsi AES-256-GCM kontak telepon warga"
    }
  ];
  return {
    checkedAt,
    environment: envDetails.environment,
    isVercel,
    runtimeHardening: {
      isHardenedCloudRuntime: isHardenedRuntime,
      label: isHardenedRuntime ? "hardened_cloud" : "local_development"
    },
    deploymentInfo: {
      vercelEnv: envDetails.vercelEnv,
      nodeEnv: envDetails.nodeEnv,
      gitBranch: envDetails.gitBranch
    },
    overall: {
      databaseReady,
      mediaReady,
      emailOtpProductionReady,
      canCutoverProduction,
      readyCount: countsByStatus.READY,
      totalCount: items.length,
      countsByStatus
    },
    items,
    requiredEnvChecklist
  };
}

// server/reportSerializers.ts
var GENERIC_REPORTER_NAMES = /* @__PURE__ */ new Set([
  "warga anonim",
  "warga ciputat",
  "warga ciputat (anonim)",
  "anonim",
  "tanpa nama",
  "anonymous",
  "warga"
]);
var INTERNAL_NOTE_MARKERS = [
  "peringatan sistem:",
  "skor keaslian",
  "skor validitas",
  "verdict:",
  "audit posko",
  "ditolak oleh sistem & petugas",
  "ditugaskan secara internal",
  "catatan internal",
  "trust score",
  "trustscore",
  "anti-fraud",
  "anti-hoaks",
  "gibberish",
  "duplicate cluster",
  "koordinat gps di luar"
];
var PHONE_LEAK_RE = /(?:\+62|62|0)8[\d\s-]{7,14}/g;
var EMAIL_LEAK_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
function isReportQuarantinedOrRejected(r) {
  if (!r) return true;
  const normalizedStatus = typeof r.status === "string" ? r.status.trim().toLowerCase() : "";
  if (!normalizedStatus || normalizedStatus === "ditolak") return true;
  if (r.verification?.isSuspectedFake === true) return true;
  const normalizedFraudAction = typeof r.verification?.fraudAction === "string" ? r.verification.fraudAction.trim().toLowerCase() : "";
  if (normalizedFraudAction === "ditolak_hoaks") return true;
  return false;
}
function isRealReporterName(raw) {
  if (!raw || typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (trimmed.length < 2) return false;
  return !GENERIC_REPORTER_NAMES.has(trimmed.toLowerCase());
}
function maskPublicReporterName(name, isAnonymous) {
  if (isAnonymous) return "Warga Anonim";
  const cleaned = (name || "").trim();
  if (!cleaned) return "Warga Ciputat";
  const lower = cleaned.toLowerCase();
  if (lower.startsWith("warga ") || lower === "warga") {
    return cleaned;
  }
  const withoutParens = cleaned.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  const tokens = withoutParens.split(/\s+/).filter((t) => t.length > 0 && !/^(h\.|hj\.|drs\.|dr\.|ir\.|bpk\.|ibu)$/i.test(t));
  if (tokens.length === 0) return "Warga Ciputat";
  if (tokens.length === 1) {
    const word = tokens[0];
    return word.length <= 2 ? `${word[0]}*` : `${word[0]}${"*".repeat(Math.min(word.length - 1, 4))}`;
  }
  const firstName = tokens[0];
  const lastInitial = tokens[1][0]?.toUpperCase() || "";
  return lastInitial ? `${firstName} ${lastInitial}.` : firstName;
}
function resolveEffectiveIdentityMode(r) {
  if (r.identityMode === "identified" || r.identityMode === "anonymous_public" || r.identityMode === "fully_anonymous") {
    return r.identityMode;
  }
  if (r.isAnonymous) {
    return r.reporterPhone || r.reporterId ? "anonymous_public" : "fully_anonymous";
  }
  return "identified";
}
function resolvePublicReporterDisplayName(r) {
  const effectiveMode = resolveEffectiveIdentityMode(r);
  const hideFromPublic = effectiveMode === "anonymous_public" || effectiveMode === "fully_anonymous" || Boolean(r.isAnonymous);
  if (hideFromPublic) {
    return "Warga Anonim";
  }
  const rawName = (r.reporterDisplayName || r.reporterName || "").trim();
  if (!isRealReporterName(rawName)) {
    return "Warga Ciputat";
  }
  const scrubbed = rawName.replace(PHONE_LEAK_RE, "").replace(EMAIL_LEAK_RE, "").trim();
  return maskPublicReporterName(scrubbed, false);
}
function roundPublicCoordinates(coords) {
  const lat = typeof coords?.lat === "number" && Number.isFinite(coords.lat) ? coords.lat : -6.3115;
  const lng = typeof coords?.lng === "number" && Number.isFinite(coords.lng) ? coords.lng : 106.7452;
  return {
    lat: Math.round(lat * 1e4) / 1e4,
    lng: Math.round(lng * 1e4) / 1e4
  };
}
function escapeRegExp(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function stripStaffNamesAndContacts(text, staffNamesToRedact) {
  let clean = text.replace(PHONE_LEAK_RE, "[kontak disamarkan]").replace(EMAIL_LEAK_RE, "[kontak disamarkan]").replace(/\(\s*Petugas\s*:[^)]*\)/gi, "").replace(/\bditugaskan secara internal kepada\b/gi, "diteruskan kepada");
  for (const staffName of staffNamesToRedact) {
    const trimmed = staffName?.trim();
    if (!trimmed || trimmed.length < 3) continue;
    const bareName = trimmed.replace(/\s*\([^)]*\)\s*/g, "").trim();
    const candidates = new Set([trimmed, bareName].filter((c) => c.length >= 3));
    for (const candidate of candidates) {
      const lower = candidate.toLowerCase();
      if (lower.includes("dinas") || lower.includes("posko") || lower.includes("satgas") || lower.includes("sistem") || lower.includes("cigap") || lower.includes("portal") || lower.includes("kelurahan") || lower.includes("kecamatan")) {
        continue;
      }
      clean = clean.replace(new RegExp(escapeRegExp(candidate), "gi"), "Petugas Posko CiGap");
    }
  }
  return clean.replace(/\s{2,}/g, " ").trim();
}
function containsInternalAuditMarker(text) {
  const lower = text.toLowerCase();
  return INTERNAL_NOTE_MARKERS.some((marker) => lower.includes(marker));
}
function sanitizePublicStatusNote(note, status, staffNamesToRedact = []) {
  if (!note || typeof note !== "string") return void 0;
  const trimmed = note.trim();
  if (!trimmed) return void 0;
  if (containsInternalAuditMarker(trimmed)) {
    return status === "ditolak" ? "Laporan tidak memenuhi ketentuan verifikasi dan tidak dapat diproses lebih lanjut." : "Laporan telah diterima dan sedang diproses oleh petugas Posko CiGap.";
  }
  const scrubbed = stripStaffNamesAndContacts(trimmed, staffNamesToRedact);
  return scrubbed || void 0;
}
function buildSafePublicRejectionSummary(r) {
  if (r.status !== "ditolak") return void 0;
  const fallback = "Laporan tidak dapat diproses lebih lanjut karena belum memenuhi ketentuan verifikasi Posko CiGap.";
  const explicitPublicNote = sanitizePublicStatusNote(
    r.publicStatusNote,
    r.status,
    [r.assignedStaffName, r.officerName]
  );
  return explicitPublicNote || fallback;
}
function sanitizePublicTimelineActor(actor, assignedDepartment, status) {
  const cleaned = (actor || "").trim();
  const lower = cleaned.toLowerCase();
  if (!cleaned) {
    return "Posko Terpadu CiGap";
  }
  if (lower.includes("sistem") || lower.includes("gerbang api") || lower.includes("portal")) {
    return "Sistem Portal CiGap";
  }
  if (lower.includes("posko")) {
    return "Posko Terpadu CiGap";
  }
  const parenMatch = cleaned.match(/\(([^)]+)\)/);
  if (parenMatch) {
    const inside = parenMatch[1].trim();
    const insideLower = inside.toLowerCase();
    if (insideLower.includes("dinas") || insideLower.includes("dishub") || insideLower.includes("dlh") || insideLower.includes("dsdabmbk") || insideLower.includes("disdukcapil") || insideLower.includes("satgas") || insideLower.includes("posko") || insideLower.includes("sda")) {
      return inside;
    }
  }
  if ((lower.startsWith("dinas ") || lower.startsWith("dlh ") || lower.startsWith("dishub ") || lower.startsWith("disdukcapil ") || lower.startsWith("tim ") || lower.startsWith("satgas ") || lower.startsWith("satuan ") || lower.startsWith("pesapon")) && !lower.includes("@")) {
    return cleaned;
  }
  if (assignedDepartment && (status === "diteruskan_ke_dinas" || status === "tindak_lanjut" || status === "menunggu_tindak_lanjut" || status === "selesai")) {
    return assignedDepartment;
  }
  return "Posko Terpadu CiGap";
}
function sanitizeRelativeInternalPhotoPath(rawPath) {
  if (!rawPath || typeof rawPath !== "string") return void 0;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes("\\") || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return void 0;
  }
  if (trimmed.startsWith("/assets/images/")) {
    const pathOnly = trimmed.split("?")[0].split("#")[0];
    const rest = pathOnly.slice("/assets/images/".length);
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(rest) && !rest.includes("..")) {
      return `/assets/images/${rest}`;
    }
    return void 0;
  }
  if (trimmed.startsWith("/api/media/")) {
    const pathOnly = trimmed.split("?")[0].split("#")[0];
    const match = pathOnly.match(/^\/api\/media\/(med-[a-zA-Z0-9_-]{4,64})$/);
    if (match) {
      return `/api/media/${match[1]}`;
    }
    return void 0;
  }
  if (trimmed.startsWith("/uploads/")) {
    const pathOnly = trimmed.split("?")[0].split("#")[0];
    const rest = pathOnly.slice("/uploads/".length);
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(rest) && !rest.includes("..")) {
      return `/uploads/${rest}`;
    }
    return void 0;
  }
  return void 0;
}
function sanitizePublicPhotoUrl(rawUrl, options) {
  if (!rawUrl || typeof rawUrl !== "string") return void 0;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes("\\") || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return void 0;
  }
  if (trimmed.startsWith("//")) {
    return void 0;
  }
  const relativeResult = sanitizeRelativeInternalPhotoPath(trimmed);
  if (relativeResult) {
    return relativeResult;
  }
  if (options?.allowedOrigins && (trimmed.startsWith("https://") || trimmed.startsWith("http://"))) {
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      return void 0;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:" || parsed.username || parsed.password) {
      return void 0;
    }
    const normalizedAllowed = /* @__PURE__ */ new Set();
    for (const candidate of options.allowedOrigins) {
      if (typeof candidate !== "string" || !candidate.trim()) continue;
      try {
        normalizedAllowed.add(new URL(candidate.trim()).origin);
      } catch {
      }
    }
    if (normalizedAllowed.size === 0 || !normalizedAllowed.has(parsed.origin)) {
      return void 0;
    }
    return sanitizeRelativeInternalPhotoPath(parsed.pathname);
  }
  return void 0;
}
function extractMediaIdFromSafeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const pathOnly = rawUrl.trim().split("?")[0].split("#")[0];
  const match = pathOnly.match(/^\/api\/media\/(med-[a-zA-Z0-9_-]{4,64})$/);
  return match ? match[1] : null;
}
function isMediaIdReferencedOnReport(report, mediaId) {
  if (extractMediaIdFromSafeUrl(report.photoUrl) === mediaId) return true;
  if (extractMediaIdFromSafeUrl(report.resolvedPhotoUrl) === mediaId) return true;
  if (Array.isArray(report.photos)) {
    for (const photo of report.photos) {
      if (extractMediaIdFromSafeUrl(photo?.url) === mediaId) return true;
    }
  }
  if (Array.isArray(report.timeline)) {
    for (const step of report.timeline) {
      if (extractMediaIdFromSafeUrl(step?.photoUrl) === mediaId) return true;
    }
  }
  return false;
}
function classifyMediaVisibility(record, linkedReports) {
  const reportsList = Array.isArray(linkedReports) ? linkedReports.filter(
    (rep) => Boolean(rep)
  ) : linkedReports ? [linkedReports] : [];
  const normalizedRecordReportId = typeof record.reportId === "string" && record.reportId.trim() ? record.reportId.trim() : null;
  if (reportsList.length === 0) {
    if (!normalizedRecordReportId) {
      return {
        classification: "private_unlinked",
        isPubliclyAccessible: false,
        reason: "Media belum terhubung ke laporan publik yang diterbitkan."
      };
    }
    return {
      classification: "private_quarantined",
      isPubliclyAccessible: false,
      reason: "Laporan pemilik media tidak ditemukan atau tidak dapat diverifikasi."
    };
  }
  if (normalizedRecordReportId && !reportsList.some((rep) => rep.id === normalizedRecordReportId)) {
    return {
      classification: "private_quarantined",
      isPubliclyAccessible: false,
      reason: "Status laporan pemilik media tidak dapat diverifikasi secara lengkap."
    };
  }
  if (reportsList.some((rep) => isReportQuarantinedOrRejected(rep))) {
    return {
      classification: "private_quarantined",
      isPubliclyAccessible: false,
      reason: "Media terhubung dengan laporan yang ditolak atau sedang dalam karantina."
    };
  }
  const hasActiveReference = reportsList.some(
    (rep) => isMediaIdReferencedOnReport(rep, record.id)
  );
  if (!hasActiveReference) {
    return {
      classification: "private_unreferenced",
      isPubliclyAccessible: false,
      reason: "Media tidak tercantum sebagai lampiran publik aktif pada laporan."
    };
  }
  return {
    classification: "public_report_evidence",
    isPubliclyAccessible: true,
    reason: "Foto bukti/penanganan terhubung pada laporan aktif yang dipublikasikan."
  };
}
function sanitizePublicPhotos(r, hideMedia, photoOptions) {
  if (hideMedia) {
    return { photoUrl: "", photos: [], resolvedPhotoUrl: void 0 };
  }
  const photos = [];
  if (Array.isArray(r.photos)) {
    for (const p of r.photos) {
      const safeUrl = sanitizePublicPhotoUrl(p?.url, photoOptions);
      if (!safeUrl) continue;
      const item = {
        id: typeof p.id === "string" && p.id.trim() ? p.id.trim() : `ph-${photos.length + 1}`,
        url: safeUrl,
        uploadedAt: typeof p.uploadedAt === "string" ? p.uploadedAt : r.createdAt
      };
      if (typeof p.caption === "string" && p.caption.trim()) {
        item.caption = stripStaffNamesAndContacts(p.caption.trim(), [
          r.assignedStaffName,
          r.officerName
        ]);
      }
      photos.push(item);
    }
  }
  const primaryUrl = sanitizePublicPhotoUrl(r.photoUrl, photoOptions) || photos[0]?.url || "";
  const resolvedPhotoUrl = sanitizePublicPhotoUrl(r.resolvedPhotoUrl, photoOptions);
  return { photoUrl: primaryUrl, photos, resolvedPhotoUrl };
}
function sanitizePublicTimeline(r, hideMedia, photoOptions) {
  if (!Array.isArray(r.timeline)) return [];
  const staffNamesToRedact = [r.assignedStaffName, r.officerName];
  const steps = [];
  for (const step of r.timeline) {
    if (!step) continue;
    const rawDesc = typeof step.description === "string" ? step.description.trim() : "";
    const safeDesc = containsInternalAuditMarker(rawDesc) ? step.status === "ditolak" ? "Laporan tidak dapat diproses lebih lanjut berdasarkan hasil verifikasi." : "Status laporan diperbarui oleh Posko Terpadu CiGap." : stripStaffNamesAndContacts(rawDesc, staffNamesToRedact);
    const out = {
      id: typeof step.id === "string" ? step.id : `step-${steps.length + 1}`,
      status: step.status,
      title: typeof step.title === "string" ? step.title : step.status,
      description: safeDesc,
      timestamp: typeof step.timestamp === "string" ? step.timestamp : "",
      actor: sanitizePublicTimelineActor(step.actor, r.assignedDepartment, step.status)
    };
    if (typeof step.createdAtIso === "string" && step.createdAtIso) {
      out.createdAtIso = step.createdAtIso;
    }
    if (!hideMedia) {
      const safeStepPhoto = sanitizePublicPhotoUrl(step.photoUrl, photoOptions);
      if (safeStepPhoto) {
        out.photoUrl = safeStepPhoto;
      }
    }
    steps.push(out);
  }
  return steps;
}
function sanitizePublicFeedback(r) {
  const fb = r.feedback;
  if (!fb || typeof fb !== "object") return void 0;
  const rating = Number(fb.rating);
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return void 0;
  const out = {
    rating,
    comment: typeof fb.comment === "string" ? stripStaffNamesAndContacts(fb.comment.trim(), [r.assignedStaffName, r.officerName]) : "",
    createdAt: typeof fb.createdAt === "string" ? fb.createdAt : "",
    upvotes: Number.isFinite(Number(fb.upvotes)) ? Number(fb.upvotes) : 0,
    civicName: r.isAnonymous ? "Warga Anonim" : typeof fb.civicName === "string" && fb.civicName.trim() ? maskPublicReporterName(fb.civicName.trim(), false) : "Warga Ciputat"
  };
  return out;
}
function buildPublicReportCore(r, options = {}) {
  const effectiveMode = resolveEffectiveIdentityMode(r);
  const isAnonymousPublic = effectiveMode === "anonymous_public" || effectiveMode === "fully_anonymous" || Boolean(r.isAnonymous);
  const staffNamesToRedact = [r.assignedStaffName, r.officerName];
  const hideMedia = Boolean(options.hideMedia ?? isReportQuarantinedOrRejected(r));
  const photoOptions = options.allowedOrigins ? { allowedOrigins: options.allowedOrigins } : void 0;
  const { photoUrl, photos, resolvedPhotoUrl } = sanitizePublicPhotos(r, hideMedia, photoOptions);
  const publicStatusNote = sanitizePublicStatusNote(
    r.publicStatusNote,
    r.status,
    staffNamesToRedact
  );
  const feedback = sanitizePublicFeedback(r);
  const dto = {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    status: r.status,
    kelurahan: r.kelurahan,
    locationName: r.locationName,
    coordinates: roundPublicCoordinates(r.coordinates),
    isAnonymous: isAnonymousPublic,
    reporterDisplayName: resolvePublicReporterDisplayName(r),
    photoUrl,
    photos,
    createdAt: r.createdAt,
    timeline: sanitizePublicTimeline(r, hideMedia, photoOptions),
    upvotes: Number.isFinite(Number(r.upvotes)) ? Number(r.upvotes) : 0
  };
  if (r.subtype) dto.subtype = r.subtype;
  if (r.urgency) dto.urgency = r.urgency;
  if (r.assignedDepartment) dto.assignedDepartment = r.assignedDepartment;
  if (publicStatusNote) dto.publicStatusNote = publicStatusNote;
  if (resolvedPhotoUrl) dto.resolvedPhotoUrl = resolvedPhotoUrl;
  if (r.estimatedCompletion) dto.estimatedCompletion = r.estimatedCompletion;
  if (r.estimatedCompletionDate) dto.estimatedCompletionDate = r.estimatedCompletionDate;
  if (r.estimatedUpdatedAt) dto.estimatedUpdatedAt = r.estimatedUpdatedAt;
  if (typeof r.isDelayed === "boolean") dto.isDelayed = r.isDelayed;
  if (r.delayReason) dto.delayReason = stripStaffNamesAndContacts(r.delayReason, staffNamesToRedact);
  if (r.createdAtIso) dto.createdAtIso = r.createdAtIso;
  if (r.updatedAt) dto.updatedAt = r.updatedAt;
  if (feedback) dto.feedback = feedback;
  if (typeof options.hasSupported === "boolean") dto.hasSupported = options.hasSupported;
  if (typeof r.supportingReportCount === "number" && r.supportingReportCount > 0) {
    dto.supportingReportCount = r.supportingReportCount;
  }
  const confirmedPrimaryId = r.reportRelation?.relationStatus === "confirmed_supporting" && typeof r.primaryReportId === "string" && r.primaryReportId.trim() ? r.primaryReportId.trim() : void 0;
  if (confirmedPrimaryId) {
    const primaryExistsAndPublic = options.allReports ? (() => {
      const primaryRep = options.allReports.find((item) => item.id === confirmedPrimaryId);
      return Boolean(primaryRep && !isReportQuarantinedOrRejected(primaryRep));
    })() : true;
    if (primaryExistsAndPublic) {
      dto.primaryReportId = confirmedPrimaryId;
    }
  }
  return dto;
}
function serializePublicReport(r, options = {}) {
  return buildPublicReportCore(r, {
    hasSupported: options.hasSupported,
    hideMedia: isReportQuarantinedOrRejected(r),
    allowedOrigins: options.allowedOrigins,
    allReports: options.allReports
  });
}
function serializeTrackingReport(r, options = {}) {
  const base = buildPublicReportCore(r, {
    hideMedia: isReportQuarantinedOrRejected(r),
    allowedOrigins: options.allowedOrigins,
    allReports: options.allReports
  });
  const trackingDto = { ...base };
  const safeRejection = buildSafePublicRejectionSummary(r);
  if (safeRejection) {
    trackingDto.publicRejectionSummary = safeRejection;
  }
  return trackingDto;
}
function sanitizeStaffPhotos(r) {
  if (!Array.isArray(r.photos)) return [];
  const out = [];
  for (const p of r.photos) {
    if (!p || typeof p.url !== "string" || !p.url.trim()) continue;
    const item = {
      id: typeof p.id === "string" && p.id.trim() ? p.id.trim() : `ph-${out.length + 1}`,
      url: p.url.trim(),
      uploadedAt: typeof p.uploadedAt === "string" ? p.uploadedAt : r.createdAt
    };
    if (typeof p.caption === "string" && p.caption.trim()) {
      item.caption = p.caption.trim();
    }
    if (p.validationStatus) {
      item.validationStatus = p.validationStatus;
    }
    if (p.validationSummary) {
      item.validationSummary = p.validationSummary;
    }
    out.push(item);
  }
  return out;
}
function sanitizeStaffTimeline(r) {
  if (!Array.isArray(r.timeline)) return [];
  const out = [];
  for (const step of r.timeline) {
    if (!step) continue;
    const item = {
      id: typeof step.id === "string" ? step.id : `step-${out.length + 1}`,
      status: step.status,
      title: typeof step.title === "string" ? step.title : step.status,
      description: typeof step.description === "string" ? step.description : "",
      timestamp: typeof step.timestamp === "string" ? step.timestamp : "",
      actor: typeof step.actor === "string" ? step.actor : "Posko Terpadu CiGap"
    };
    if (step.createdAtIso) item.createdAtIso = step.createdAtIso;
    if (step.photoUrl) item.photoUrl = step.photoUrl;
    out.push(item);
  }
  return out;
}
function serializeStaffReport(r, options = {}) {
  const effectiveMode = resolveEffectiveIdentityMode(r);
  const hasReporterPhone = options.hasReporterPhone ?? Boolean(r.reporterPhone);
  const contactStatus = r.contactVerificationStatus || (hasReporterPhone ? "unverified" : "none");
  const includeInternalNotes = options.includeInternalNotes !== false;
  const publicNote = r.publicStatusNote ?? r.adminNotes;
  const dto = {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    status: r.status,
    kelurahan: r.kelurahan,
    locationName: r.locationName,
    coordinates: {
      lat: Number(r.coordinates?.lat ?? -6.3115),
      lng: Number(r.coordinates?.lng ?? 106.7452)
    },
    reporterName: r.reporterName,
    reporterDisplayName: resolvePublicReporterDisplayName(r),
    isAnonymous: Boolean(r.isAnonymous),
    identityMode: effectiveMode,
    contactVerificationStatus: contactStatus,
    hasReporterPhone: Boolean(hasReporterPhone),
    hasTrackingToken: Boolean(r.trackingTokenHash || r.hasTrackingToken),
    photoUrl: typeof r.photoUrl === "string" ? r.photoUrl : "",
    photos: sanitizeStaffPhotos(r),
    createdAt: r.createdAt,
    timeline: sanitizeStaffTimeline(r),
    upvotes: Number.isFinite(Number(r.upvotes)) ? Number(r.upvotes) : 0
  };
  if (r.subtype) dto.subtype = r.subtype;
  if (r.urgency) dto.urgency = r.urgency;
  if (r.priorityUpdatedAt) dto.priorityUpdatedAt = r.priorityUpdatedAt;
  if (r.priorityAssignedBy) dto.priorityAssignedBy = r.priorityAssignedBy;
  if (Array.isArray(r.priorityHistory)) {
    dto.priorityHistory = r.priorityHistory;
  }
  if (r.reporterId !== void 0) dto.reporterId = r.reporterId;
  if (options.maskedPhone) dto.reporterPhoneMasked = options.maskedPhone;
  if (r.contactVerifiedAt) dto.contactVerifiedAt = r.contactVerifiedAt;
  if (typeof r.whatsappUpdatesConsent === "boolean") {
    dto.whatsappUpdatesConsent = r.whatsappUpdatesConsent;
  }
  if (r.whatsappUpdatesConsentAt) dto.whatsappUpdatesConsentAt = r.whatsappUpdatesConsentAt;
  if (r.submissionSource) dto.submissionSource = r.submissionSource;
  if (r.resolvedPhotoUrl) dto.resolvedPhotoUrl = r.resolvedPhotoUrl;
  if (r.createdAtIso) dto.createdAtIso = r.createdAtIso;
  if (r.updatedAt) dto.updatedAt = r.updatedAt;
  if (r.estimatedCompletion) dto.estimatedCompletion = r.estimatedCompletion;
  if (r.estimatedCompletionDate) dto.estimatedCompletionDate = r.estimatedCompletionDate;
  if (r.estimatedUpdatedAt) dto.estimatedUpdatedAt = r.estimatedUpdatedAt;
  if (typeof r.isDelayed === "boolean") dto.isDelayed = r.isDelayed;
  if (r.delayReason) dto.delayReason = r.delayReason;
  if (r.rejectionReason) dto.rejectionReason = r.rejectionReason;
  if (r.assignedDepartment) dto.assignedDepartment = r.assignedDepartment;
  if (r.assignedStaffId) dto.assignedStaffId = r.assignedStaffId;
  if (r.assignedStaffName) dto.assignedStaffName = r.assignedStaffName;
  if (r.officerName) dto.officerName = r.officerName;
  if (publicNote) {
    dto.publicStatusNote = publicNote;
    dto.adminNotes = publicNote;
  }
  if (includeInternalNotes && r.internalNotes) {
    dto.internalNotes = r.internalNotes;
  }
  if (r.feedback) {
    dto.feedback = r.feedback;
  }
  if (r.verification) {
    dto.verification = r.verification;
  }
  if (r.photoValidationSummary) {
    dto.photoValidationSummary = r.photoValidationSummary;
  }
  if (r.duplicateAnalysis) {
    dto.duplicateAnalysis = r.duplicateAnalysis;
  }
  if (r.reportRelation) {
    dto.reportRelation = r.reportRelation;
  }
  if (typeof r.supportingReportCount === "number") {
    dto.supportingReportCount = r.supportingReportCount;
  }
  if (r.primaryReportId !== void 0) {
    dto.primaryReportId = r.primaryReportId;
  }
  return dto;
}

// server/auditLog.ts
import crypto7 from "node:crypto";
var MAX_AUDIT_LOGS = 2e3;
var BULAN_SHORT_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des"
];
function formatAuditWibNow(date = /* @__PURE__ */ new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(date);
    const get = (t) => parts.find((p) => p.type === t)?.value || "";
    const day = get("day");
    const monthIdx = Math.max(0, Number(get("month")) - 1);
    const year = get("year");
    const hour = get("hour");
    const minute = get("minute");
    return `${day} ${BULAN_SHORT_ID[monthIdx]} ${year}, ${hour}:${minute} WIB`;
  } catch {
    return date.toISOString();
  }
}
var AUDIT_SENSITIVE_KEY_RE = /(otp|code|token|grant|secret|password|hash|base64|data[-_]?url|phone|telepon|email|exif|gps|latitude|longitude|device|model|imei)/i;
var AUDIT_SENSITIVE_SHORT_GEO_TOKEN_RE = /(?:^|[^a-z])(lat|lng)(?:[^a-z]|$)/i;
function isSensitiveAuditMetadataKey(key) {
  if (key === "hasTrackingToken") {
    return false;
  }
  if (AUDIT_SENSITIVE_KEY_RE.test(key)) {
    return true;
  }
  const camelSplit = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return AUDIT_SENSITIVE_SHORT_GEO_TOKEN_RE.test(camelSplit);
}
function redactAuditText(raw) {
  return raw.replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "[data-image-redacted]").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email-redacted]").replace(/(?:\+62|62|0)8[\d\s-]{7,14}/g, "[phone-redacted]").replace(/\b(?:tok|CIGAP)-[A-Za-z0-9-]{4,}\b/g, "[token-redacted]");
}
function sanitizeAuditMetadataValue(value, depth = 0) {
  if (depth > 4 || value === void 0) return void 0;
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return typeof value === "number" && !Number.isFinite(value) ? null : value;
  }
  if (typeof value === "string") {
    return redactAuditText(value.trim()).slice(0, 300);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeAuditMetadataValue(item, depth + 1)).filter((item) => item !== void 0);
  }
  if (typeof value === "object") {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (isSensitiveAuditMetadataKey(key)) {
        continue;
      }
      const cleaned = sanitizeAuditMetadataValue(val, depth + 1);
      if (cleaned !== void 0) {
        out[key] = cleaned;
      }
    }
    return out;
  }
  return void 0;
}
function appendAuditLog(database, entry) {
  const actorId = typeof entry.actorId === "string" ? entry.actorId.trim() : "";
  const actorName = typeof entry.actorName === "string" ? entry.actorName.trim() : "";
  const action = typeof entry.action === "string" ? entry.action.trim() : "";
  const details = typeof entry.details === "string" ? redactAuditText(entry.details.trim()) : "";
  if (!actorId || !actorName || !entry.actorRole || !action || !entry.targetType || !details) {
    throw new Error("Entri audit log wajib memiliki actor, role, action, targetType, dan details.");
  }
  const now = /* @__PURE__ */ new Date();
  const safeReason = typeof entry.reason === "string" && entry.reason.trim() ? redactAuditText(entry.reason.trim()).slice(0, 400) : void 0;
  const safeMetadataRaw = entry.metadata && typeof entry.metadata === "object" ? sanitizeAuditMetadataValue(entry.metadata) : void 0;
  const safeMetadata = safeMetadataRaw && typeof safeMetadataRaw === "object" && !Array.isArray(safeMetadataRaw) ? safeMetadataRaw : void 0;
  const record = {
    id: `aud-${Date.now()}-${crypto7.randomUUID().slice(0, 6)}`,
    timestamp: formatAuditWibNow(now),
    createdAtIso: now.toISOString(),
    actorId,
    actorName,
    actorRole: entry.actorRole,
    action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    details: details.slice(0, 1e3),
    reason: safeReason,
    metadata: safeMetadata && Object.keys(safeMetadata).length > 0 ? safeMetadata : void 0,
    ip: entry.ip
  };
  const existing = Array.isArray(database.auditLogs) ? database.auditLogs : [];
  database.auditLogs = [record, ...existing].slice(0, MAX_AUDIT_LOGS);
  return record;
}

// server.ts
var IS_VERCEL = Boolean(process.env.VERCEL);
var PORT = Number(process.env.PORT) || 3e3;
var ROOT_DIR = process.cwd();
function getDataDir() {
  const configured = process.env.CIGAP_DATA_DIR?.trim();
  if (configured) return configured;
  return IS_VERCEL ? path3.join("/tmp", "cigap-data") : path3.join(ROOT_DIR, "data");
}
function getUploadsDir() {
  return path3.join(getDataDir(), "uploads");
}
function getDbFile() {
  return path3.join(getDataDir(), "cigap-db.json");
}
function getSessionsFile() {
  return path3.join(getDataDir(), "cigap-sessions.json");
}
function getStorageStatusInfo() {
  const customDir = Boolean(process.env.CIGAP_DATA_DIR?.trim());
  const pgEnabled = isPostgresDriverEnabled();
  const mediaStatus = getMediaStorageStatus();
  const databaseEngine = pgEnabled ? "postgres" : IS_VERCEL ? "vercel_ephemeral_tmp" : "local_json";
  const photoStorage = mediaStatus.driver === "vercel_blob" ? "vercel_blob_private" : mediaStatus.driver === "s3" ? "s3_private" : IS_VERCEL ? "vercel_ephemeral_tmp" : "local_disk";
  const isPersistentOnVercel = pgEnabled && mediaStatus.isPersistentOnVercel;
  if (pgEnabled) {
    return {
      databaseEngine,
      photoStorage,
      isPersistentOnVercel,
      dataDirLabel: mediaStatus.isPersistentOnVercel ? `PostgreSQL (Pooled) + ${mediaStatus.driver === "vercel_blob" ? "Vercel Blob Private" : "S3 Private"}` : "PostgreSQL (Pooled) \u2014 Media Storage belum permanen",
      note: isPersistentOnVercel ? "Basis data PostgreSQL persisten dan penyimpanan foto privat telah aktif lintas instance serverless Vercel." : "PostgreSQL aktif, namun penyimpanan foto masih belum menggunakan Private Blob/S3 permanen. Lengkapi konfigurasi media sebelum Production cutover."
    };
  }
  if (IS_VERCEL) {
    return {
      databaseEngine,
      photoStorage,
      isPersistentOnVercel: false,
      dataDirLabel: "/tmp/cigap-data (Sementara)",
      note: "Lingkungan Vercel serverless masih menggunakan penyimpanan sementara (/tmp). Konfigurasikan DATABASE_URL + CIGAP_STORAGE_DRIVER=postgres dan Vercel Blob Private / S3 (lihat Pemeriksaan Kesiapan Production di bawah)."
    };
  }
  return {
    databaseEngine,
    photoStorage,
    isPersistentOnVercel: false,
    dataDirLabel: customDir ? "Direktori Terisolasi (CIGAP_DATA_DIR)" : "data/cigap-db.json (Disk Lokal)",
    note: "Data saat ini tersimpan pada file JSON lokal dan direktori /uploads pada server ini. Untuk deployment produksi Vercel yang permanen, gunakan PostgreSQL dan Private Object Storage (lihat docs/MIGRATION_POSTGRES_VERCEL.md)."
  };
}
var ADMIN_SESSION_COOKIE = "cigap_admin_session";
var SUPPORTER_COOKIE = "cigap_supporter_id";
var SUPPORTER_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
var SESSION_TTL_MS = 4 * 60 * 60 * 1e3;
var LOGIN_MAX_FAILURES = 5;
var LOGIN_WINDOW_MS = 5 * 60 * 1e3;
var LOGIN_LOCKOUT_MS = 5 * 60 * 1e3;
var UPVOTE_RATE_LIMIT_MAX = 30;
var UPVOTE_RATE_LIMIT_WINDOW_MS = 60 * 1e3;
var TRACKING_RATE_LIMIT_MAX = 30;
var TRACKING_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1e3;
var UPLOAD_RATE_LIMIT_MAX = 15;
var UPLOAD_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1e3;
var IDEMPOTENCY_TTL_MS = 10 * 60 * 1e3;
var MEDIA_PREVIEW_TOKEN_TTL_MS = 30 * 60 * 1e3;
function isUsingEphemeralVercelTmpStorage() {
  return Boolean(process.env.VERCEL) && !isPostgresDriverEnabled() && !process.env.CIGAP_DATA_DIR?.trim();
}
function applyNoStoreMediaHeaders(res) {
  res.setHeader("Cache-Control", "private, no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("CDN-Cache-Control", "no-store");
  res.setHeader("Vercel-CDN-Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Cookie");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.removeHeader("ETag");
}
function sendNoStoreMediaJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", String(Buffer.byteLength(body, "utf8")));
  applyNoStoreMediaHeaders(res);
  res.status(statusCode).end(body);
}
function isPreviewTokenWithinTtl(createdAt, nowMs = Date.now()) {
  if (!createdAt || typeof createdAt !== "string") return false;
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return false;
  const ageMs = nowMs - createdMs;
  return ageMs >= -6e4 && ageMs <= MEDIA_PREVIEW_TOKEN_TTL_MS;
}
function isLegacyUrlReferencedOnReport(report, legacyUrl) {
  const stripQuery = (u) => typeof u === "string" ? u.trim().split("?")[0].split("#")[0] : "";
  if (stripQuery(report.photoUrl) === legacyUrl) return true;
  if (stripQuery(report.resolvedPhotoUrl) === legacyUrl) return true;
  if (Array.isArray(report.photos) && report.photos.some((p) => stripQuery(p?.url) === legacyUrl)) {
    return true;
  }
  if (Array.isArray(report.timeline) && report.timeline.some((t) => stripQuery(t?.photoUrl) === legacyUrl)) {
    return true;
  }
  return false;
}
var DEFAULT_SYSTEM_SETTINGS = {
  serviceAreaName: "Kecamatan Ciputat, Kota Tangerang Selatan",
  autoQuarantineThreshold: 40,
  defaultSlaDays: 3,
  allowAnonymousContact: true,
  updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
  updatedBy: "Sistem CiGap"
};
var BULAN_SHORT_ID2 = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
function formatWibNow(date = /* @__PURE__ */ new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(date);
    const get = (t) => parts.find((p) => p.type === t)?.value || "";
    const day = get("day");
    const monthIdx = Math.max(0, Number(get("month")) - 1);
    const year = get("year");
    const hour = get("hour");
    const minute = get("minute");
    return `${day} ${BULAN_SHORT_ID2[monthIdx]} ${year}, ${hour}:${minute} WIB`;
  } catch {
    return `${date.getDate()} ${BULAN_SHORT_ID2[date.getMonth()]} ${date.getFullYear()} WIB`;
  }
}
function ensureDirectories() {
  const dataDir = getDataDir();
  const uploadsDir = getUploadsDir();
  if (!fs3.existsSync(dataDir)) {
    fs3.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs3.existsSync(uploadsDir)) {
    fs3.mkdirSync(uploadsDir, { recursive: true });
  }
}
function normalizeReport(r) {
  const photos = Array.isArray(r.photos) && r.photos.length > 0 ? r.photos : r.photoUrl && r.photoUrl.trim() !== "" ? [{ id: `ph-${r.id}`, url: r.photoUrl, uploadedAt: r.createdAt }] : [];
  const { hasSupported: _transientHasSupported, ...rest } = r;
  return {
    ...rest,
    photos,
    photoUrl: photos[0]?.url || r.photoUrl || "",
    updatedAt: r.updatedAt || r.createdAt
  };
}
function getWibYear(date = /* @__PURE__ */ new Date()) {
  try {
    const yearStr = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta",
      year: "numeric"
    }).format(date);
    const parsed = Number(yearStr);
    if (Number.isInteger(parsed) && parsed >= 2020) {
      return String(parsed);
    }
  } catch {
  }
  return String(date.getFullYear());
}
function computeMaxSequenceByYear(reports, existingMap) {
  const result = { ...existingMap || {} };
  for (const r of reports) {
    if (!r?.id) continue;
    const match = r.id.match(/^CPT-(\d{4})-(\d+)$/);
    if (match) {
      const yr = match[1];
      const seq = Number(match[2]);
      if (Number.isFinite(seq) && seq > (result[yr] || 0)) {
        result[yr] = seq;
      }
    }
  }
  return result;
}
function generateUniqueReportId(database, now = /* @__PURE__ */ new Date()) {
  const year = getWibYear(now);
  const seqMap = computeMaxSequenceByYear(database.reports, database.lastSequenceByYear);
  let nextSeq = (seqMap[year] || 0) + 1;
  const existingIds = new Set(database.reports.map((r) => r.id));
  let candidate = `CPT-${year}-${String(nextSeq).padStart(3, "0")}`;
  while (existingIds.has(candidate)) {
    nextSeq += 1;
    candidate = `CPT-${year}-${String(nextSeq).padStart(3, "0")}`;
  }
  database.lastSequenceByYear = {
    ...seqMap,
    [year]: nextSeq
  };
  return candidate;
}
async function generateUniqueReportIdUnified(database, now = /* @__PURE__ */ new Date()) {
  if (!isPostgresDriverEnabled()) {
    return generateUniqueReportId(database, now);
  }
  const year = getWibYear(now);
  const yearNum = Number(year);
  const seqMap = computeMaxSequenceByYear(database.reports, database.lastSequenceByYear);
  const existingIds = new Set(database.reports.map((r) => r.id));
  const activeClient = getActivePgTxClient();
  const allocated = activeClient ? await allocateUniqueTicketIdTx(activeClient, yearNum, existingIds, seqMap[year] || 0) : await withPgTransaction(
    (client) => allocateUniqueTicketIdTx(client, yearNum, existingIds, seqMap[year] || 0)
  );
  database.lastSequenceByYear = {
    ...seqMap,
    [year]: Math.max(seqMap[year] || 0, allocated.seq)
  };
  return allocated.id;
}
var dbWriteQueue = Promise.resolve();
function withDatabaseWriteLock(task) {
  const run = dbWriteQueue.then(
    () => isPostgresDriverEnabled() ? withPgLockedMutationTransaction(async () => task()) : task()
  );
  dbWriteQueue = run.then(
    () => void 0,
    () => void 0
  );
  return run;
}
function hashSecretToken(raw) {
  return crypto8.createHash("sha256").update(raw, "utf8").digest("hex");
}
function hashStaffPassword(password) {
  const salt = crypto8.randomBytes(16).toString("hex");
  const derived = crypto8.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}
function verifyStaffPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derivedBuf = crypto8.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto8.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}
function generateSecretTrackingToken() {
  const hex = crypto8.randomBytes(9).toString("hex").toUpperCase();
  return `CGP-${hex.slice(0, 6)}-${hex.slice(6, 12)}-${hex.slice(12, 18)}`;
}
function isRealReporterName2(raw) {
  if (!raw || typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (trimmed.length < 2) return false;
  const lower = trimmed.toLowerCase();
  const genericNames = [
    "warga anonim",
    "warga ciputat",
    "anonim",
    "tanpa nama",
    "anonymous",
    "warga"
  ];
  return !genericNames.includes(lower);
}
function computeMaxReporterSeqByYear(reporters, existingMap) {
  const result = { ...existingMap || {} };
  for (const rep of reporters) {
    const match = rep?.id_pelapor?.match(/^PLP-(\d{4})-(\d+)$/);
    if (match) {
      const yr = match[1];
      const seq = Number(match[2]);
      if (Number.isFinite(seq) && seq > (result[yr] || 0)) {
        result[yr] = seq;
      }
    }
  }
  return result;
}
function generateUniqueReporterId(database, now = /* @__PURE__ */ new Date()) {
  const year = getWibYear(now);
  const reporters = Array.isArray(database.reporters) ? database.reporters : [];
  const seqMap = computeMaxReporterSeqByYear(reporters, database.lastReporterSeqByYear);
  let nextSeq = (seqMap[year] || 0) + 1;
  const existingIds = new Set(reporters.map((r) => r.id_pelapor));
  let candidate = `PLP-${year}-${String(nextSeq).padStart(3, "0")}`;
  while (existingIds.has(candidate)) {
    nextSeq += 1;
    candidate = `PLP-${year}-${String(nextSeq).padStart(3, "0")}`;
  }
  database.lastReporterSeqByYear = {
    ...seqMap,
    [year]: nextSeq
  };
  return candidate;
}
function resolveOrCreateCitizenReporter(database, options) {
  const effectiveMode = options.identityMode || (options.isAnonymous ? normalizePhoneToE164(options.rawPhone) ? "anonymous_public" : "fully_anonymous" : "identified");
  if (effectiveMode === "fully_anonymous") {
    return null;
  }
  const normalizedE164 = normalizePhoneToE164(options.rawPhone);
  const hasRealName = isRealReporterName2(options.rawName);
  const trimmedName = hasRealName ? options.rawName.trim() : "";
  if (!normalizedE164 && !hasRealName) {
    return null;
  }
  if (!Array.isArray(database.reporters)) {
    database.reporters = [];
  }
  const isPhoneOtpVerified = Boolean(normalizedE164) && options.contactVerificationStatus === "whatsapp_otp_verified";
  const verifiedPhoneHash = isPhoneOtpVerified && normalizedE164 ? hashNormalizedPhone(normalizedE164) : void 0;
  if (verifiedPhoneHash) {
    const byVerifiedPhone = database.reporters.find(
      (r) => Boolean(r.phone_verified_at) && r.normalizedPhoneHash === verifiedPhoneHash
    );
    if (byVerifiedPhone) {
      if (hasRealName && (!isRealReporterName2(byVerifiedPhone.nama_pelapor) || byVerifiedPhone.nama_pelapor === "Warga Anonim")) {
        byVerifiedPhone.nama_pelapor = trimmedName;
      }
      if (!byVerifiedPhone.encrypted_phone && normalizedE164) {
        byVerifiedPhone.encrypted_phone = encryptContactPhone(normalizedE164);
        byVerifiedPhone.no_telepon = void 0;
      }
      byVerifiedPhone.phone_verified_at = options.phoneVerifiedAt || byVerifiedPhone.phone_verified_at || options.nowIso;
      byVerifiedPhone.updated_at = options.nowIso;
      return byVerifiedPhone.id_pelapor;
    }
  }
  const newId = generateUniqueReporterId(database, options.nowDate || /* @__PURE__ */ new Date());
  const newReporter = {
    id_pelapor: newId,
    nama_pelapor: hasRealName ? trimmedName : "Warga Anonim",
    encrypted_phone: normalizedE164 ? encryptContactPhone(normalizedE164) : void 0,
    normalizedPhoneHash: verifiedPhoneHash,
    phone_verified_at: isPhoneOtpVerified ? options.phoneVerifiedAt || options.nowIso : void 0,
    created_at: options.nowIso,
    updated_at: options.nowIso
  };
  database.reporters.push(newReporter);
  return newId;
}
async function generateUniqueReporterIdUnified(database, now = /* @__PURE__ */ new Date()) {
  if (!isPostgresDriverEnabled()) {
    return generateUniqueReporterId(database, now);
  }
  const year = getWibYear(now);
  const yearNum = Number(year);
  const reporters = Array.isArray(database.reporters) ? database.reporters : [];
  const seqMap = computeMaxReporterSeqByYear(reporters, database.lastReporterSeqByYear);
  const existingIds = new Set(reporters.map((r) => r.id_pelapor));
  const activeClient = getActivePgTxClient();
  const allocated = activeClient ? await allocateUniqueReporterIdTx(activeClient, yearNum, existingIds, seqMap[year] || 0) : await withPgTransaction(
    (client) => allocateUniqueReporterIdTx(client, yearNum, existingIds, seqMap[year] || 0)
  );
  database.lastReporterSeqByYear = {
    ...seqMap,
    [year]: Math.max(seqMap[year] || 0, allocated.seq)
  };
  return allocated.id;
}
async function resolveOrCreateCitizenReporterUnified(database, options) {
  if (!isPostgresDriverEnabled()) {
    return resolveOrCreateCitizenReporter(database, options);
  }
  const effectiveMode = options.identityMode || (options.isAnonymous ? normalizePhoneToE164(options.rawPhone) ? "anonymous_public" : "fully_anonymous" : "identified");
  if (effectiveMode === "fully_anonymous") {
    return null;
  }
  const normalizedE164 = normalizePhoneToE164(options.rawPhone);
  const hasRealName = isRealReporterName2(options.rawName);
  const trimmedName = hasRealName ? options.rawName.trim() : "";
  if (!normalizedE164 && !hasRealName) {
    return null;
  }
  if (!Array.isArray(database.reporters)) {
    database.reporters = [];
  }
  const isPhoneOtpVerified = Boolean(normalizedE164) && options.contactVerificationStatus === "whatsapp_otp_verified";
  const verifiedPhoneHash = isPhoneOtpVerified && normalizedE164 ? hashNormalizedPhone(normalizedE164) : void 0;
  if (verifiedPhoneHash) {
    const byVerifiedPhone = database.reporters.find(
      (r) => Boolean(r.phone_verified_at) && r.normalizedPhoneHash === verifiedPhoneHash
    );
    if (byVerifiedPhone) {
      if (hasRealName && (!isRealReporterName2(byVerifiedPhone.nama_pelapor) || byVerifiedPhone.nama_pelapor === "Warga Anonim")) {
        byVerifiedPhone.nama_pelapor = trimmedName;
      }
      if (!byVerifiedPhone.encrypted_phone && normalizedE164) {
        byVerifiedPhone.encrypted_phone = encryptContactPhone(normalizedE164);
        byVerifiedPhone.no_telepon = void 0;
      }
      byVerifiedPhone.phone_verified_at = options.phoneVerifiedAt || byVerifiedPhone.phone_verified_at || options.nowIso;
      byVerifiedPhone.updated_at = options.nowIso;
      return byVerifiedPhone.id_pelapor;
    }
  }
  const newId = await generateUniqueReporterIdUnified(database, options.nowDate || /* @__PURE__ */ new Date());
  const newReporter = {
    id_pelapor: newId,
    nama_pelapor: hasRealName ? trimmedName : "Warga Anonim",
    encrypted_phone: normalizedE164 ? encryptContactPhone(normalizedE164) : void 0,
    normalizedPhoneHash: verifiedPhoneHash,
    phone_verified_at: isPhoneOtpVerified ? options.phoneVerifiedAt || options.nowIso : void 0,
    created_at: options.nowIso,
    updated_at: options.nowIso
  };
  database.reporters.push(newReporter);
  return newId;
}
function toPublicStaffUser(u) {
  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role: u.role,
    department: u.department,
    isActive: u.isActive,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    lastLoginAt: u.lastLoginAt
  };
}
function sessionToStaffUser(s) {
  return {
    id: s.staffId,
    username: s.username,
    fullName: s.fullName,
    role: s.role,
    department: s.department,
    isActive: true,
    createdAt: new Date(s.createdAtMs).toISOString(),
    updatedAt: new Date(s.createdAtMs).toISOString()
  };
}
function timingSafeMatchString(candidate, expected) {
  const candidateDigest = crypto8.createHash("sha256").update(candidate, "utf8").digest();
  const expectedDigest = crypto8.createHash("sha256").update(expected, "utf8").digest();
  return crypto8.timingSafeEqual(candidateDigest, expectedDigest);
}
function isLegacyPinSessionRecord(s) {
  if (!s) return true;
  if (s.isPinSession === true) return true;
  const staffId = typeof s.staffId === "string" ? s.staffId.trim() : "";
  const username = typeof s.username === "string" ? s.username.trim().toLowerCase() : "";
  if (!staffId || staffId === "pin-super-admin" || username === "posko-pin") {
    return true;
  }
  return false;
}
function loadSessionsFromDisk() {
  ensureDirectories();
  const now = Date.now();
  const map = /* @__PURE__ */ new Map();
  const sessionsFile = getSessionsFile();
  if (!fs3.existsSync(sessionsFile)) {
    return map;
  }
  try {
    const raw = fs3.readFileSync(sessionsFile, "utf-8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.sessions)) {
      for (const s of parsed.sessions) {
        if (s && typeof s.sessionIdHash === "string" && typeof s.csrfTokenHash === "string" && typeof s.expiresAtMs === "number" && s.expiresAtMs > now && !isLegacyPinSessionRecord(s) && typeof s.staffId === "string" && s.staffId.trim().length > 0 && typeof s.username === "string" && s.username.trim().length > 0 && STAFF_ROLE_LIST.includes(s.role)) {
          map.set(s.sessionIdHash, {
            sessionIdHash: s.sessionIdHash,
            csrfTokenHash: s.csrfTokenHash,
            staffId: s.staffId.trim(),
            username: s.username.trim(),
            fullName: typeof s.fullName === "string" && s.fullName.trim() ? s.fullName.trim() : s.username.trim(),
            role: s.role,
            department: typeof s.department === "string" ? s.department : void 0,
            isPinSession: false,
            createdAtMs: typeof s.createdAtMs === "number" ? s.createdAtMs : now,
            expiresAtMs: s.expiresAtMs
          });
        }
      }
    }
  } catch {
  }
  return map;
}
function saveSessionsAtomic(sessionsMap) {
  ensureDirectories();
  const now = Date.now();
  const activeSessions = [];
  for (const [key, session] of sessionsMap.entries()) {
    if (session.expiresAtMs > now) {
      activeSessions.push(session);
    } else {
      sessionsMap.delete(key);
    }
  }
  const serialized = JSON.stringify({ sessions: activeSessions }, null, 2);
  const tmpFile = path3.join(
    getDataDir(),
    `cigap-sessions.json.tmp-${process.pid}-${Date.now()}-${crypto8.randomUUID().slice(0, 8)}`
  );
  let fd = null;
  try {
    fd = fs3.openSync(tmpFile, "w");
    fs3.writeFileSync(fd, serialized, "utf-8");
    fs3.fsyncSync(fd);
    fs3.closeSync(fd);
    fd = null;
    fs3.renameSync(tmpFile, getSessionsFile());
  } catch (err) {
    if (fd !== null) {
      try {
        fs3.closeSync(fd);
      } catch {
      }
    }
    try {
      if (fs3.existsSync(tmpFile)) fs3.unlinkSync(tmpFile);
    } catch {
    }
    throw err;
  }
}
function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header || typeof header !== "string") return {};
  const cookies = {};
  for (const part of header.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}
function isHttpsRequest(req) {
  if (req.secure) return true;
  const xfProto = req.header("x-forwarded-proto");
  if (typeof xfProto === "string") {
    const firstProto = xfProto.split(",")[0].trim().toLowerCase();
    if (firstProto === "https") return true;
  }
  return false;
}
function buildAdminSessionCookieHeader(rawSessionId, isHttps, clear = false) {
  const maxAge = clear ? 0 : Math.floor(SESSION_TTL_MS / 1e3);
  const attrs = ["HttpOnly", "Path=/", `Max-Age=${maxAge}`];
  if (isHttps) {
    if (IS_VERCEL) {
      attrs.push("Secure", "SameSite=Lax");
    } else {
      attrs.push("Secure", "SameSite=None", "Partitioned");
    }
  } else {
    attrs.push("SameSite=Lax");
  }
  const encodedVal = clear ? "" : encodeURIComponent(rawSessionId);
  return `${ADMIN_SESSION_COOKIE}=${encodedVal}; ${attrs.join("; ")}`;
}
function buildSupporterCookieHeader(rawSupporterToken, isHttps) {
  const attrs = ["HttpOnly", "Path=/", `Max-Age=${SUPPORTER_COOKIE_MAX_AGE_SECONDS}`];
  if (isHttps) {
    if (IS_VERCEL) {
      attrs.push("Secure", "SameSite=Lax");
    } else {
      attrs.push("Secure", "SameSite=None", "Partitioned");
    }
  } else {
    attrs.push("SameSite=Lax");
  }
  return `${SUPPORTER_COOKIE}=${encodeURIComponent(rawSupporterToken)}; ${attrs.join("; ")}`;
}
function getOrCreateSupporterHash(req, res) {
  const cookies = parseCookies(req);
  const existingToken = cookies[SUPPORTER_COOKIE];
  if (typeof existingToken === "string" && /^[a-f0-9]{64}$/i.test(existingToken)) {
    return hashSecretToken(existingToken);
  }
  const freshToken = crypto8.randomBytes(32).toString("hex");
  res.append("Set-Cookie", buildSupporterCookieHeader(freshToken, isHttpsRequest(req)));
  return hashSecretToken(freshToken);
}
function getSupportedReportIdSet(supports, supporterHash) {
  const set = /* @__PURE__ */ new Set();
  if (!Array.isArray(supports)) return set;
  for (const entry of supports) {
    if (entry && entry.supporterHash === supporterHash && typeof entry.reportId === "string") {
      set.add(entry.reportId);
    }
  }
  return set;
}
function getAllowedOrigins(req) {
  const allowed = /* @__PURE__ */ new Set();
  const proto = isHttpsRequest(req) ? "https" : "http";
  const host = req.get("host");
  if (host) {
    allowed.add(`${proto}://${host.trim()}`);
  }
  const xfHost = req.header("x-forwarded-host");
  if (typeof xfHost === "string" && xfHost.trim() !== "") {
    const firstHost = xfHost.split(",")[0].trim();
    if (firstHost) {
      allowed.add(`${proto}://${firstHost}`);
    }
  }
  for (const vercelHost of [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
  ]) {
    const trimmed = typeof vercelHost === "string" ? vercelHost.trim() : "";
    if (!trimmed) continue;
    const candidate = trimmed.startsWith("http://") || trimmed.startsWith("https://") ? trimmed : `https://${trimmed}`;
    try {
      allowed.add(new URL(candidate).origin);
    } catch {
    }
  }
  const extra = [process.env.APP_URL, ...(process.env.CIGAP_ALLOWED_ORIGINS || "").split(",")];
  for (const item of extra) {
    const trimmed = typeof item === "string" ? item.trim() : "";
    if (!trimmed) continue;
    try {
      allowed.add(new URL(trimmed).origin);
    } catch {
    }
  }
  return allowed;
}
function isAllowedOrigin(req) {
  const secFetchSite = (req.header("sec-fetch-site") || "").trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }
  const allowedOrigins = getAllowedOrigins(req);
  const originHeader = req.header("origin");
  if (typeof originHeader === "string" && originHeader.trim() !== "") {
    return allowedOrigins.has(originHeader.trim());
  }
  const refererHeader = req.header("referer");
  if (typeof refererHeader === "string" && refererHeader.trim() !== "") {
    try {
      const refOrigin = new URL(refererHeader).origin;
      return allowedOrigins.has(refOrigin);
    } catch {
      return false;
    }
  }
  return true;
}
function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || "unknown";
}
function sanitizePublicReport(r, options = {}) {
  return serializePublicReport(r, options);
}
function sanitizeStaffReport(r, options = {}) {
  const decryptedPhone = decryptContactPhone(r.reporterPhone);
  const maskedPhone = decryptedPhone ? maskE164Phone(decryptedPhone) || maskPhoneNumber(decryptedPhone) : null;
  return serializeStaffReport(r, {
    maskedPhone,
    hasReporterPhone: Boolean(decryptedPhone && decryptedPhone.trim().length > 0),
    includeInternalNotes: options.includeInternalNotes !== false
  });
}
function sanitizeTrackingReport(r, options = {}) {
  return serializeTrackingReport(r, options);
}
function filterPublicNotifications(notifications, reports) {
  const quarantinedIds = new Set(
    reports.filter((r) => isReportQuarantinedOrRejected(r)).map((r) => r.id)
  );
  return notifications.filter((n) => !quarantinedIds.has(n.reportId));
}
function migrateRelationalReporters(database) {
  let changed = false;
  if (!Array.isArray(database.reporters)) {
    database.reporters = [];
    changed = true;
  }
  for (let i = 0; i < database.reports.length; i += 1) {
    const rep = database.reports[i];
    if (rep.reporterId !== void 0) continue;
    const nowIso = rep.createdAtIso || (/* @__PURE__ */ new Date()).toISOString();
    const linkedId = resolveOrCreateCitizenReporter(database, {
      rawName: rep.reporterName,
      rawPhone: rep.reporterPhone,
      isAnonymous: Boolean(rep.isAnonymous),
      nowIso
    });
    database.reports[i] = {
      ...rep,
      reporterId: linkedId,
      submissionSource: rep.submissionSource || "portal_warga_web"
    };
    changed = true;
  }
  return changed;
}
function loadDatabase() {
  ensureDirectories();
  const dbFile = getDbFile();
  if (!fs3.existsSync(dbFile)) {
    const initialReports = INITIAL_REPORTS.map((r) => normalizeReport(r));
    const initial = {
      reports: initialReports,
      notifications: INITIAL_NOTIFICATIONS,
      supports: [],
      reporters: [],
      staffUsers: [],
      auditLogs: [],
      systemSettings: { ...DEFAULT_SYSTEM_SETTINGS },
      idempotencyRecords: [],
      lastSequenceByYear: computeMaxSequenceByYear(initialReports),
      lastReporterSeqByYear: {},
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    migrateRelationalReporters(initial);
    saveDatabase(initial);
    return initial;
  }
  try {
    const raw = fs3.readFileSync(dbFile, "utf-8");
    const parsed = JSON.parse(raw);
    const reports = Array.isArray(parsed.reports) ? parsed.reports.map((r) => normalizeReport(r)) : INITIAL_REPORTS.map((r) => normalizeReport(r));
    const notifications = Array.isArray(parsed.notifications) ? parsed.notifications : INITIAL_NOTIFICATIONS;
    const supports = Array.isArray(parsed.supports) ? parsed.supports.filter(
      (s) => Boolean(s) && typeof s.reportId === "string" && typeof s.supporterHash === "string" && typeof s.createdAt === "string"
    ) : [];
    const reporters = Array.isArray(parsed.reporters) ? parsed.reporters : void 0;
    const staffUsers = Array.isArray(parsed.staffUsers) ? parsed.staffUsers : [];
    const auditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [];
    const systemSettings = {
      ...DEFAULT_SYSTEM_SETTINGS,
      ...parsed.systemSettings || {}
    };
    const nowMs = Date.now();
    const idempotencyRecords = Array.isArray(parsed.idempotencyRecords) ? parsed.idempotencyRecords.filter(
      (rec) => rec && typeof rec.key === "string" && typeof rec.reportId === "string" && typeof rec.createdAtMs === "number" && nowMs - rec.createdAtMs <= IDEMPOTENCY_TTL_MS
    ) : [];
    const otpChallenges = Array.isArray(parsed.otpChallenges) ? parsed.otpChallenges.filter(
      (ch) => ch && typeof ch.challengeId === "string" && typeof ch.phoneHash === "string" && nowMs - ch.sentAtMs <= 24 * 60 * 60 * 1e3
    ) : [];
    const mediaObjects = Array.isArray(parsed.mediaObjects) ? parsed.mediaObjects : [];
    const pendingMediaCleanups = Array.isArray(parsed.pendingMediaCleanups) ? parsed.pendingMediaCleanups.slice(-500) : [];
    const webhookEventKeys = Array.isArray(parsed.webhookEventKeys) ? parsed.webhookEventKeys.filter((k) => typeof k === "string").slice(-2e3) : [];
    const lastSequenceByYear = computeMaxSequenceByYear(reports, parsed.lastSequenceByYear);
    const loaded = {
      reports,
      notifications,
      supports,
      reporters,
      staffUsers,
      auditLogs,
      systemSettings,
      idempotencyRecords,
      otpChallenges,
      mediaObjects,
      pendingMediaCleanups,
      webhookEventKeys,
      lastSequenceByYear,
      lastReporterSeqByYear: parsed.lastReporterSeqByYear || {},
      updatedAt: parsed.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
    };
    const migrated = migrateRelationalReporters(loaded);
    if (migrated) {
      loaded.lastReporterSeqByYear = computeMaxReporterSeqByYear(
        loaded.reporters || [],
        loaded.lastReporterSeqByYear
      );
      try {
        saveDatabase(loaded);
      } catch {
      }
    }
    return loaded;
  } catch (err) {
    console.error("Failed to parse cigap-db.json, preserving recovery fallback:", err);
    const fallbackReports = INITIAL_REPORTS.map((r) => normalizeReport(r));
    const fallback = {
      reports: fallbackReports,
      notifications: INITIAL_NOTIFICATIONS,
      supports: [],
      reporters: [],
      staffUsers: [],
      auditLogs: [],
      systemSettings: { ...DEFAULT_SYSTEM_SETTINGS },
      idempotencyRecords: [],
      lastSequenceByYear: computeMaxSequenceByYear(fallbackReports),
      lastReporterSeqByYear: {},
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    migrateRelationalReporters(fallback);
    saveDatabase(fallback);
    return fallback;
  }
}
function saveDatabase(database) {
  ensureDirectories();
  database.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  database.reports = database.reports.map((r) => normalizeReport(r));
  database.supports = Array.isArray(database.supports) ? database.supports : [];
  database.reporters = Array.isArray(database.reporters) ? database.reporters : [];
  database.staffUsers = Array.isArray(database.staffUsers) ? database.staffUsers : [];
  database.auditLogs = Array.isArray(database.auditLogs) ? database.auditLogs.slice(0, MAX_AUDIT_LOGS) : [];
  database.systemSettings = {
    ...DEFAULT_SYSTEM_SETTINGS,
    ...database.systemSettings || {}
  };
  const nowMs = Date.now();
  database.idempotencyRecords = Array.isArray(database.idempotencyRecords) ? database.idempotencyRecords.filter((rec) => nowMs - rec.createdAtMs <= IDEMPOTENCY_TTL_MS) : [];
  database.otpChallenges = Array.isArray(database.otpChallenges) ? database.otpChallenges.filter((ch) => nowMs - ch.sentAtMs <= 24 * 60 * 60 * 1e3).slice(-500) : [];
  database.mediaObjects = Array.isArray(database.mediaObjects) ? database.mediaObjects.slice(-2e3) : [];
  database.pendingMediaCleanups = Array.isArray(database.pendingMediaCleanups) ? database.pendingMediaCleanups.slice(-500) : [];
  database.webhookEventKeys = Array.isArray(database.webhookEventKeys) ? database.webhookEventKeys.slice(-2e3) : [];
  database.lastSequenceByYear = computeMaxSequenceByYear(
    database.reports,
    database.lastSequenceByYear
  );
  database.lastReporterSeqByYear = computeMaxReporterSeqByYear(
    database.reporters,
    database.lastReporterSeqByYear
  );
  const serialized = JSON.stringify(database, null, 2);
  const tmpFile = path3.join(
    getDataDir(),
    `cigap-db.json.tmp-${process.pid}-${Date.now()}-${crypto8.randomUUID().slice(0, 8)}`
  );
  let fd = null;
  try {
    fd = fs3.openSync(tmpFile, "w");
    fs3.writeFileSync(fd, serialized, "utf-8");
    fs3.fsyncSync(fd);
    fs3.closeSync(fd);
    fd = null;
    fs3.renameSync(tmpFile, getDbFile());
  } catch (err) {
    if (fd !== null) {
      try {
        fs3.closeSync(fd);
      } catch {
      }
    }
    try {
      if (fs3.existsSync(tmpFile)) {
        fs3.unlinkSync(tmpFile);
      }
    } catch {
    }
    throw err;
  }
}
async function loadDatabaseUnified() {
  if (isPostgresDriverEnabled()) {
    return loadSnapshotFromPostgres();
  }
  return loadDatabase();
}
async function saveDatabaseUnified(database, options) {
  if (isPostgresDriverEnabled()) {
    const pgSnapshot = {
      reports: database.reports,
      notifications: database.notifications,
      supports: database.supports || [],
      reporters: database.reporters || [],
      staffUsers: database.staffUsers || [],
      auditLogs: (database.auditLogs || []).slice(0, MAX_AUDIT_LOGS),
      systemSettings: database.systemSettings || { ...DEFAULT_SYSTEM_SETTINGS },
      idempotencyRecords: database.idempotencyRecords || [],
      otpChallenges: database.otpChallenges || [],
      mediaObjects: database.mediaObjects || [],
      webhookEventKeys: database.webhookEventKeys || [],
      lastSequenceByYear: computeMaxSequenceByYear(database.reports, database.lastSequenceByYear),
      lastReporterSeqByYear: computeMaxReporterSeqByYear(
        database.reporters || [],
        database.lastReporterSeqByYear
      ),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    const activeClient = getActivePgTxClient();
    if (activeClient) {
      await syncSnapshotToPostgresTx(activeClient, pgSnapshot, options);
    } else {
      await withPgLockedMutationTransaction(async (client) => {
        await syncSnapshotToPostgresTx(client, pgSnapshot, options);
      });
    }
    return;
  }
  saveDatabase(database);
}
var InlineMediaStorageError = class extends Error {
  statusCode;
  constructor(message, statusCode) {
    super(message);
    this.name = "InlineMediaStorageError";
    this.statusCode = statusCode;
  }
};
function aggregateReportPhotoValidationSummary(summaries) {
  const validList = summaries.filter((s) => Boolean(s));
  if (validList.length === 0) return void 0;
  let status = "valid";
  if (validList.some((s) => s.status === "invalid")) {
    status = "invalid";
  } else if (validList.some((s) => s.status === "needs_review")) {
    status = "needs_review";
  }
  const reasons = Array.from(
    new Set(validList.flatMap((s) => Array.isArray(s.reasons) ? s.reasons : []))
  );
  const primary = validList.find((s) => s.status === status) || validList[0];
  return {
    status,
    detectedMime: primary.detectedMime,
    width: primary.width,
    height: primary.height,
    sizeBytes: primary.sizeBytes,
    exifStatus: primary.exifStatus,
    reasons,
    userMessage: primary.userMessage,
    checkedAt: primary.checkedAt || (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function persistInlineDataUrlUnified(dataUrl, options) {
  const mediaStatus = getMediaStorageStatus();
  const isRuntimeVercel = Boolean(process.env.VERCEL);
  if (isRuntimeVercel && mediaStatus.driver === "local_disk") {
    throw new InlineMediaStorageError(
      "Penyimpanan foto privat (Vercel Blob / S3) belum dikonfigurasi pada environment serverless. Unggah foto langsung ditolak agar tidak menulis file sementara ke /tmp.",
      503
    );
  }
  let validated;
  try {
    validated = decodeAndValidateDataUrl(dataUrl, {
      originalFilename: options.originalFilename,
      declaredMimeType: options.declaredMimeType
    });
  } catch (valErr) {
    if (valErr instanceof MediaValidationError) {
      throw new InlineMediaStorageError(valErr.message, valErr.statusCode);
    }
    throw new InlineMediaStorageError(
      valErr instanceof Error ? valErr.message : "Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.",
      400
    );
  }
  try {
    const stored = await storePrivateMediaBuffer({
      buffer: validated.buffer,
      mimeType: validated.mimeType,
      ext: validated.ext,
      sha256: validated.sha256,
      kind: options.kind,
      prefix: options.prefix,
      reportId: options.reportId || null,
      uploadsDir: getUploadsDir(),
      uploadedBy: options.uploadedBy,
      validation: validated.validation
    });
    return {
      url: `/api/media/${stored.record.id}`,
      mediaRecord: stored.record,
      validation: validated.validation,
      validationSummary: toReportPhotoValidationSummary(validated.validation)
    };
  } catch (err) {
    if (err instanceof MediaValidationError) {
      throw new InlineMediaStorageError(err.message, err.statusCode);
    }
    if (err instanceof MediaStorageUnavailableError) {
      throw new InlineMediaStorageError(err.message, 503);
    }
    const message = err instanceof Error ? err.message : "Gagal menyimpan foto bukti ke penyimpanan privat.";
    throw new InlineMediaStorageError(message, 503);
  }
}
async function persistInlineReportPhotosUnified(input, options) {
  const createdMediaRecords = [];
  const dedupCache = /* @__PURE__ */ new Map();
  const storeOnce = async (rawDataUrl, prefix, kind) => {
    const cached = dedupCache.get(rawDataUrl);
    if (cached) return cached;
    const stored = await persistInlineDataUrlUnified(rawDataUrl, {
      prefix,
      kind,
      uploadedBy: options.uploadedBy,
      reportId: options.reportId || null
    });
    const entry = {
      url: stored.url,
      validationSummary: stored.validationSummary
    };
    dedupCache.set(rawDataUrl, entry);
    createdMediaRecords.push(stored.mediaRecord);
    return entry;
  };
  try {
    let primaryPhotoUrl = input.photoUrl || "";
    let primaryValidation;
    if (primaryPhotoUrl.startsWith("data:image/")) {
      const persisted = await storeOnce(
        primaryPhotoUrl,
        `rep-${options.prefixSeed}`,
        "bukti_pelapor"
      );
      primaryPhotoUrl = persisted.url;
      primaryValidation = persisted.validationSummary;
    }
    const incomingPhotos = Array.isArray(input.photos) ? input.photos : [];
    const photos = [];
    for (let idx = 0; idx < incomingPhotos.length; idx += 1) {
      const p = incomingPhotos[idx];
      if (p?.url && p.url.startsWith("data:image/")) {
        const persisted = await storeOnce(
          p.url,
          `rep-${options.prefixSeed}-${idx + 1}`,
          "bukti_pelapor"
        );
        photos.push({
          ...p,
          url: persisted.url,
          validationStatus: persisted.validationSummary.status,
          validationSummary: persisted.validationSummary
        });
      } else if (p) {
        photos.push(p);
      }
    }
    if (photos.length === 0 && primaryPhotoUrl) {
      photos.push({
        id: `ph-${options.prefixSeed}-1`,
        url: primaryPhotoUrl,
        uploadedAt: options.defaultUploadedAt || formatWibNow(),
        validationStatus: primaryValidation?.status,
        validationSummary: primaryValidation
      });
    } else if (photos.length > 0 && !primaryPhotoUrl) {
      primaryPhotoUrl = photos[0].url;
    }
    let resolvedPhotoUrl = input.resolvedPhotoUrl;
    if (resolvedPhotoUrl && resolvedPhotoUrl.startsWith("data:image/")) {
      const persistedResolved = await storeOnce(
        resolvedPhotoUrl,
        `resolved-${options.prefixSeed}`,
        "hasil_penanganan"
      );
      resolvedPhotoUrl = persistedResolved.url;
    }
    const photoValidationSummary = aggregateReportPhotoValidationSummary([
      primaryValidation,
      ...photos.map((p) => p.validationSummary)
    ]);
    return {
      photoUrl: primaryPhotoUrl,
      photos,
      resolvedPhotoUrl,
      createdMediaRecords,
      photoValidationSummary
    };
  } catch (err) {
    for (const rec of createdMediaRecords) {
      await deletePrivateMediaObject(rec, getUploadsDir(), {
        maxRetries: 1,
        retryDelayMs: 50
      }).catch(() => {
      });
    }
    throw err;
  }
}
function buildStatusNotificationMessage(status, assignedDept, rejectionReason, isDelayed) {
  if (isDelayed && status !== "selesai" && status !== "ditolak") {
    return {
      title: "Pembaruan Estimasi Penanganan",
      message: "Penanganan membutuhkan waktu tambahan. Estimasi penyelesaian telah diperbarui.",
      type: "delay"
    };
  }
  switch (status) {
    case "diterima":
      return {
        title: "Pengaduan Diterima",
        message: "Pengaduan Anda berhasil diterima oleh sistem CiGap.",
        type: "created"
      };
    case "diverifikasi":
      return {
        title: "Sedang Diverifikasi",
        message: "Laporan Anda sedang dalam proses verifikasi oleh petugas.",
        type: "status_update"
      };
    case "dalam_peninjauan":
      return {
        title: "Dalam Peninjauan Dinas",
        message: "Laporan Anda sedang ditinjau oleh Dinas terkait.",
        type: "status_update"
      };
    case "diteruskan_ke_dinas":
      return {
        title: "Disposisi Internal ke Dinas",
        message: `Laporan ditugaskan secara internal kepada ${assignedDept || "unit pelaksana terkait"}.`,
        type: "status_update"
      };
    case "tindak_lanjut":
      return {
        title: "Petugas di Lokasi",
        message: "Petugas sedang melakukan penanganan di lokasi.",
        type: "status_update"
      };
    case "menunggu_tindak_lanjut":
      return {
        title: "Menunggu Tindak Lanjut",
        message: "Pengaduan membutuhkan koordinasi atau material lanjutan dari dinas.",
        type: "status_update"
      };
    case "selesai":
      return {
        title: "Penanganan Selesai",
        message: "Penanganan laporan telah selesai. Silakan periksa hasil tindak lanjut.",
        type: "resolved"
      };
    case "ditolak":
      return {
        title: "Laporan Ditolak",
        message: rejectionReason ? `Laporan tidak dapat diproses: ${rejectionReason}` : "Laporan tidak dapat diproses oleh petugas verifikasi.",
        type: "status_update"
      };
    default:
      return {
        title: "Pembaruan Status Laporan",
        message: STATUS_LABELS[status]?.defaultNotifMessage || "Status laporan Anda telah diperbarui.",
        type: "status_update"
      };
  }
}
function createCigapServerApp() {
  if (!isPostgresDriverEnabled()) {
    ensureDirectories();
  }
  let db = isPostgresDriverEnabled() ? {
    reports: [],
    notifications: [],
    supports: [],
    reporters: [],
    staffUsers: [],
    auditLogs: [],
    systemSettings: { ...DEFAULT_SYSTEM_SETTINGS },
    idempotencyRecords: [],
    otpChallenges: [],
    mediaObjects: [],
    webhookEventKeys: [],
    lastSequenceByYear: {},
    lastReporterSeqByYear: {},
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  } : loadDatabase();
  const adminSessions = isPostgresDriverEnabled() ? /* @__PURE__ */ new Map() : loadSessionsFromDisk();
  const loginAttempts = /* @__PURE__ */ new Map();
  const upvoteRateLimits = /* @__PURE__ */ new Map();
  const trackingRateLimits = /* @__PURE__ */ new Map();
  const uploadRateLimits = /* @__PURE__ */ new Map();
  if (!IS_VERCEL) {
    setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [hash, sess] of adminSessions.entries()) {
        if (sess.expiresAtMs <= now) {
          adminSessions.delete(hash);
          changed = true;
        }
      }
      if (changed) {
        try {
          saveSessionsAtomic(adminSessions);
        } catch {
        }
      }
      for (const [ip, rec] of loginAttempts.entries()) {
        if (rec.lockedUntilMs <= now && now - rec.windowStartMs > LOGIN_WINDOW_MS) {
          loginAttempts.delete(ip);
        }
      }
      for (const [key, rec] of upvoteRateLimits.entries()) {
        if (now - rec.windowStartMs > UPVOTE_RATE_LIMIT_WINDOW_MS) {
          upvoteRateLimits.delete(key);
        }
      }
      for (const [key, rec] of trackingRateLimits.entries()) {
        if (now - rec.windowStartMs > TRACKING_RATE_LIMIT_WINDOW_MS) {
          trackingRateLimits.delete(key);
        }
      }
      for (const [key, rec] of uploadRateLimits.entries()) {
        if (now - rec.windowStartMs > UPLOAD_RATE_LIMIT_WINDOW_MS) {
          uploadRateLimits.delete(key);
        }
      }
    }, 10 * 60 * 1e3).unref();
  }
  const app2 = express();
  app2.set("trust proxy", 1);
  app2.use(
    express.json({
      limit: "30mb",
      verify: (req, _res, buf) => {
        req.rawBody = Buffer.from(buf);
      }
    })
  );
  registerEmailOtpRoutes(app2, {
    isAllowedOrigin,
    getClientIp
  });
  const getValidAdminSession = async (req) => {
    const cookies = parseCookies(req);
    const rawSessionId = cookies[ADMIN_SESSION_COOKIE];
    if (!rawSessionId) return null;
    const sessionHash = hashSecretToken(rawSessionId);
    let existing = adminSessions.get(sessionHash);
    if (isPostgresDriverEnabled()) {
      const fromPg = await getStaffSessionFromPg(sessionHash);
      if (!fromPg) {
        adminSessions.delete(sessionHash);
        return null;
      }
      existing = fromPg;
      adminSessions.set(sessionHash, fromPg);
    } else if (!existing) {
      const diskSessions = loadSessionsFromDisk();
      const fromDisk = diskSessions.get(sessionHash);
      if (fromDisk) {
        adminSessions.set(sessionHash, fromDisk);
        existing = fromDisk;
      }
    }
    if (!existing) return null;
    if (existing.expiresAtMs <= Date.now()) {
      adminSessions.delete(sessionHash);
      if (isPostgresDriverEnabled()) {
        await deleteStaffSessionInPg(sessionHash).catch(() => {
        });
      } else {
        try {
          saveSessionsAtomic(adminSessions);
        } catch {
        }
      }
      return null;
    }
    if (isLegacyPinSessionRecord(existing)) {
      adminSessions.delete(sessionHash);
      if (isPostgresDriverEnabled()) {
        await deleteStaffSessionInPg(sessionHash).catch(() => {
        });
      } else {
        try {
          saveSessionsAtomic(adminSessions);
        } catch {
        }
      }
      return null;
    }
    const currentDb = await loadDatabaseUnified();
    const staff = (currentDb.staffUsers || []).find((u) => u.id === existing.staffId);
    if (!staff || !staff.isActive) {
      adminSessions.delete(sessionHash);
      if (isPostgresDriverEnabled()) {
        await deleteStaffSessionInPg(sessionHash).catch(() => {
        });
      } else {
        try {
          saveSessionsAtomic(adminSessions);
        } catch {
        }
      }
      return null;
    }
    existing.username = staff.username;
    existing.role = staff.role;
    existing.fullName = staff.fullName;
    existing.department = staff.department;
    existing.isPinSession = false;
    return existing;
  };
  const requireStaffAuth = (requiredPermission) => {
    return async (req, res, next) => {
      try {
        const session = await getValidAdminSession(req);
        if (!session) {
          const cookies = parseCookies(req);
          if (cookies[ADMIN_SESSION_COOKIE]) {
            res.setHeader(
              "Set-Cookie",
              buildAdminSessionCookieHeader("", isHttpsRequest(req), true)
            );
          }
          res.status(401).json({
            error: "Sesi petugas tidak valid atau telah kedaluwarsa. Silakan masuk kembali."
          });
          return;
        }
        const isMutating = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase());
        if (isMutating) {
          if (!isAllowedOrigin(req)) {
            res.status(403).json({ error: "Origin permintaan tidak diizinkan." });
            return;
          }
          const csrfHeader = req.header("x-csrf-token");
          if (typeof csrfHeader !== "string" || !csrfHeader.trim() || !timingSafeMatchString(hashSecretToken(csrfHeader.trim()), session.csrfTokenHash)) {
            res.status(403).json({
              error: "Token keamanan CSRF tidak valid. Muat ulang halaman dan coba lagi."
            });
            return;
          }
        }
        if (requiredPermission && !hasStaffPermission(session.role, requiredPermission)) {
          res.status(403).json({
            error: `Akses ditolak. Peran Anda (${session.role}) tidak memiliki izin untuk aksi ini.`
          });
          return;
        }
        req.staffSession = session;
        next();
      } catch (err) {
        console.error("Auth verification error:", err);
        res.status(500).json({ error: "Gagal memverifikasi sesi petugas." });
      }
    };
  };
  const requireAdminAuth = requireStaffAuth();
  app2.get("/uploads/:fileName", async (req, res) => {
    applyNoStoreMediaHeaders(res);
    const rawFileName = typeof req.params.fileName === "string" ? req.params.fileName.trim() : "";
    if (!rawFileName || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(rawFileName) || rawFileName.includes("..") || rawFileName.includes("/") || rawFileName.includes("\\")) {
      sendNoStoreMediaJson(res, 400, { error: "Nama berkas unggahan tidak valid." });
      return;
    }
    const uploadsBaseDir = path3.resolve(getUploadsDir());
    const resolvedFilePath = path3.resolve(uploadsBaseDir, rawFileName);
    if (!resolvedFilePath.startsWith(uploadsBaseDir + path3.sep)) {
      sendNoStoreMediaJson(res, 400, { error: "Path berkas tidak valid." });
      return;
    }
    try {
      const legacyUrl = `/uploads/${rawFileName}`;
      let matchingMediaObjects = [];
      let referencedReports = [];
      if (isPostgresDriverEnabled()) {
        try {
          const ctx = await getLegacyUploadAccessContextFromPg(legacyUrl, rawFileName);
          matchingMediaObjects = ctx.matchingMediaObjects;
          referencedReports = ctx.referencedReports;
        } catch (pgErr) {
          console.error("Legacy upload PG authorization query failed (fail-closed):", pgErr);
          sendNoStoreMediaJson(res, 503, {
            error: "Gagal memverifikasi otorisasi berkas pada basis data."
          });
          return;
        }
      } else {
        const snapshot = await loadDatabaseUnified();
        matchingMediaObjects = (snapshot.mediaObjects || []).filter(
          (m) => m.blobPathname === rawFileName || path3.basename(m.blobPathname || "") === rawFileName || rawFileName.startsWith(`${m.id}.`)
        );
        const mediaReportIds = new Set(
          matchingMediaObjects.map((m) => m.reportId).filter((id) => typeof id === "string" && id.trim().length > 0)
        );
        referencedReports = snapshot.reports.filter(
          (r) => mediaReportIds.has(r.id) || isLegacyUrlReferencedOnReport(r, legacyUrl)
        );
      }
      if (matchingMediaObjects.length > 0 || rawFileName.startsWith("med-")) {
        const staffSession = await getValidAdminSession(req);
        const staffAllowed = Boolean(
          staffSession && (!hasStaffPermission(staffSession.role, "onlyAssignedReports") || matchingMediaObjects.some((m) => m.uploadedBy && m.uploadedBy === staffSession.staffId) || referencedReports.some((r) => isReportAssignedToStaff(r, staffSession)))
        );
        if (!staffAllowed) {
          sendNoStoreMediaJson(res, 403, {
            error: "Akses langsung ke berkas media privat ditolak. Gunakan endpoint terotorisasi."
          });
          return;
        }
      } else {
        const hasAnyRejectedOrQuarantined = referencedReports.some(
          (r) => isReportQuarantinedOrRejected(r)
        );
        const isPublicLegacyPhoto = Boolean(
          !isUsingEphemeralVercelTmpStorage() && referencedReports.length > 0 && !hasAnyRejectedOrQuarantined
        );
        if (!isPublicLegacyPhoto) {
          const staffSession = await getValidAdminSession(req);
          const staffAllowed = Boolean(
            staffSession && (!hasStaffPermission(staffSession.role, "onlyAssignedReports") || referencedReports.some((r) => isReportAssignedToStaff(r, staffSession)))
          );
          if (!staffAllowed) {
            sendNoStoreMediaJson(res, 403, {
              error: "Akses berkas ditolak. Berkas bersifat privat atau tidak terhubung ke laporan publik."
            });
            return;
          }
        }
      }
      if (!fs3.existsSync(resolvedFilePath) || !fs3.statSync(resolvedFilePath).isFile()) {
        sendNoStoreMediaJson(res, 404, { error: "Berkas unggahan tidak ditemukan." });
        return;
      }
      const ext = path3.extname(rawFileName).toLowerCase();
      const mimeByExt = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
        ".gif": "image/gif"
      };
      const contentType = mimeByExt[ext] || "application/octet-stream";
      const fileBuf = fs3.readFileSync(resolvedFilePath);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Length", String(fileBuf.length));
      applyNoStoreMediaHeaders(res);
      res.status(200).end(fileBuf);
    } catch (err) {
      console.error("Legacy upload access error:", err);
      sendNoStoreMediaJson(res, 500, { error: "Gagal memuat berkas unggahan." });
    }
  });
  app2.use("/uploads", (_req, res) => {
    sendNoStoreMediaJson(res, 403, { error: "Akses direktori unggahan ditolak." });
  });
  const sseClients = /* @__PURE__ */ new Set();
  const broadcastEvent = (eventName, payload) => {
    const data = `event: ${eventName}
data: ${JSON.stringify(payload)}

`;
    for (const client of sseClients) {
      try {
        client.write(data);
      } catch {
        sseClients.delete(client);
      }
    }
  };
  app2.get("/api/events", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    res.write(`event: connected
data: ${JSON.stringify({ ok: true, timestamp: (/* @__PURE__ */ new Date()).toISOString() })}

`);
    sseClients.add(res);
    const heartbeat = setInterval(() => {
      try {
        res.write(`: heartbeat

`);
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25e3);
    req.on("close", () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });
  const issueStaffSession = async (req, res, staffInfo) => {
    const cleanStaffId = typeof staffInfo.staffId === "string" ? staffInfo.staffId.trim() : "";
    const cleanUsername = typeof staffInfo.username === "string" ? staffInfo.username.trim() : "";
    if (!cleanStaffId || cleanStaffId === "pin-super-admin" || !cleanUsername || cleanUsername.toLowerCase() === "posko-pin") {
      res.status(400).json({ error: "Identitas akun petugas tidak valid untuk pembuatan sesi." });
      return null;
    }
    const now = Date.now();
    const rawSessionId = crypto8.randomBytes(32).toString("hex");
    const rawCsrfToken = crypto8.randomBytes(32).toString("hex");
    const expiresAtMs = now + SESSION_TTL_MS;
    const sessionRecord = {
      sessionIdHash: hashSecretToken(rawSessionId),
      csrfTokenHash: hashSecretToken(rawCsrfToken),
      staffId: cleanStaffId,
      username: cleanUsername,
      fullName: staffInfo.fullName,
      role: staffInfo.role,
      department: staffInfo.department,
      isPinSession: false,
      createdAtMs: now,
      expiresAtMs
    };
    adminSessions.set(sessionRecord.sessionIdHash, sessionRecord);
    try {
      if (isPostgresDriverEnabled()) {
        await upsertStaffSessionInPg({
          sessionIdHash: sessionRecord.sessionIdHash,
          csrfTokenHash: sessionRecord.csrfTokenHash,
          staffId: sessionRecord.staffId,
          username: sessionRecord.username,
          fullName: sessionRecord.fullName,
          role: sessionRecord.role,
          department: sessionRecord.department,
          isPinSession: false,
          createdAtMs: sessionRecord.createdAtMs,
          expiresAtMs: sessionRecord.expiresAtMs
        });
      } else {
        saveSessionsAtomic(adminSessions);
      }
    } catch (err) {
      console.error("Failed to persist admin session:", err);
      res.status(500).json({ error: "Gagal membuat sesi petugas." });
      return null;
    }
    res.setHeader(
      "Set-Cookie",
      buildAdminSessionCookieHeader(rawSessionId, isHttpsRequest(req), false)
    );
    return {
      expiresAtMs,
      rawCsrfToken,
      user: sessionToStaffUser(sessionRecord)
    };
  };
  app2.get("/api/admin/setup-status", async (_req, res) => {
    try {
      const currentDb = await loadDatabaseUnified();
      const staffCount = (currentDb.staffUsers || []).length;
      res.json({
        staffCount,
        needsBootstrap: staffCount === 0
      });
    } catch (err) {
      console.error("Setup status error:", err);
      res.status(500).json({ error: "Gagal memeriksa status konfigurasi awal server." });
    }
  });
  app2.post("/api/admin/bootstrap-super-admin", async (req, res) => {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: "Origin permintaan tidak diizinkan." });
      return;
    }
    const { username, fullName, password, department } = req.body;
    const cleanUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
    const cleanFullName = typeof fullName === "string" ? fullName.trim() : "";
    const cleanPassword = typeof password === "string" ? password : "";
    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      res.status(400).json({ error: "Username harus 3-32 karakter (huruf kecil, angka, titik, garis bawah, atau strip)." });
      return;
    }
    if (cleanFullName.length < 2) {
      res.status(400).json({ error: "Nama lengkap petugas minimal 2 karakter." });
      return;
    }
    if (cleanPassword.length < 8) {
      res.status(400).json({ error: "Kata sandi minimal 8 karakter." });
      return;
    }
    const outcome = await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      if ((currentDb.staffUsers || []).length > 0) {
        return { locked: true };
      }
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const newAdmin = {
        id: `stf-${Date.now()}-${crypto8.randomUUID().slice(0, 6)}`,
        username: cleanUsername,
        fullName: cleanFullName,
        role: "SUPER_ADMIN",
        department: typeof department === "string" && department.trim() ? department.trim() : "Posko Kecamatan Ciputat",
        passwordHash: hashStaffPassword(cleanPassword),
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastLoginAt: nowIso
      };
      currentDb.staffUsers = [newAdmin];
      appendAuditLog(currentDb, {
        actorId: newAdmin.id,
        actorName: newAdmin.fullName,
        actorRole: newAdmin.role,
        action: "BOOTSTRAP_SUPER_ADMIN",
        targetType: "staff",
        targetId: newAdmin.id,
        details: `Akun Super Admin pertama (${newAdmin.username}) dibuat melalui inisialisasi awal.`,
        ip: getClientIp(req)
      });
      await saveDatabaseUnified(currentDb);
      db = currentDb;
      return { locked: false, admin: newAdmin };
    });
    if (outcome.locked) {
      res.status(409).json({
        error: "Inisialisasi awal Super Admin sudah terkunci karena akun petugas telah terdaftar."
      });
      return;
    }
    const issued = await issueStaffSession(req, res, {
      staffId: outcome.admin.id,
      username: outcome.admin.username,
      fullName: outcome.admin.fullName,
      role: outcome.admin.role,
      department: outcome.admin.department
    });
    if (!issued) return;
    res.status(201).json({
      authenticated: true,
      user: issued.user,
      expiresAt: new Date(issued.expiresAtMs).toISOString(),
      csrfToken: issued.rawCsrfToken,
      storageInfo: getStorageStatusInfo()
    });
  });
  app2.post("/api/admin/login", async (req, res) => {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: "Origin permintaan login tidak diizinkan." });
      return;
    }
    const clientIp = getClientIp(req);
    const now = Date.now();
    const existingAttempt = loginAttempts.get(clientIp);
    if (existingAttempt && existingAttempt.lockedUntilMs > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existingAttempt.lockedUntilMs - now) / 1e3)
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: `Terlalu banyak percobaan login gagal. Tunggu ${retryAfterSeconds} detik sebelum mencoba lagi.`,
        retryAfterSeconds
      });
      return;
    }
    const recordLoginFailure = (messagePrefix) => {
      let failures = 1;
      let windowStartMs = now;
      if (existingAttempt && now - existingAttempt.windowStartMs <= LOGIN_WINDOW_MS) {
        failures = existingAttempt.failures + 1;
        windowStartMs = existingAttempt.windowStartMs;
      }
      if (failures >= LOGIN_MAX_FAILURES) {
        const lockedUntilMs = now + LOGIN_LOCKOUT_MS;
        loginAttempts.set(clientIp, { failures, windowStartMs, lockedUntilMs });
        const retryAfterSeconds = Math.ceil(LOGIN_LOCKOUT_MS / 1e3);
        res.setHeader("Retry-After", String(retryAfterSeconds));
        res.status(429).json({
          error: `Terlalu banyak percobaan login gagal. Sistem dikunci selama ${retryAfterSeconds} detik.`,
          retryAfterSeconds
        });
        return;
      }
      loginAttempts.set(clientIp, { failures, windowStartMs, lockedUntilMs: 0 });
      const remainingAttempts = LOGIN_MAX_FAILURES - failures;
      res.status(401).json({
        error: `${messagePrefix} (${remainingAttempts} kesempatan tersisa).`,
        remainingAttempts
      });
    };
    const body = req.body;
    const usernameInput = typeof body?.username === "string" ? body.username.trim().toLowerCase() : "";
    const passwordInput = typeof body?.password === "string" ? body.password : "";
    const hasPasscodeOnly = typeof body?.passcode === "string" && body.passcode.trim().length > 0 && !usernameInput && !passwordInput;
    if (hasPasscodeOnly) {
      res.status(400).json({
        error: "Login menggunakan PIN Posko telah dinonaktifkan. Masuk menggunakan username dan kata sandi akun petugas."
      });
      return;
    }
    if (!usernameInput || !passwordInput) {
      res.status(400).json({ error: "Username dan kata sandi petugas wajib diisi." });
      return;
    }
    const currentDb = await loadDatabaseUnified();
    const matchedUser = (currentDb.staffUsers || []).find(
      (u) => u.username.toLowerCase() === usernameInput
    );
    if (!matchedUser || !verifyStaffPassword(passwordInput, matchedUser.passwordHash)) {
      recordLoginFailure("Username atau kata sandi petugas tidak valid");
      return;
    }
    if (!matchedUser.isActive) {
      res.status(403).json({
        error: "Akun petugas ini sedang dinonaktifkan. Hubungi Super Admin Posko CiGap."
      });
      return;
    }
    loginAttempts.delete(clientIp);
    await withDatabaseWriteLock(async () => {
      const latestDb = await loadDatabaseUnified();
      const uIdx = (latestDb.staffUsers || []).findIndex((u) => u.id === matchedUser.id);
      if (uIdx !== -1 && latestDb.staffUsers) {
        latestDb.staffUsers[uIdx].lastLoginAt = (/* @__PURE__ */ new Date()).toISOString();
      }
      appendAuditLog(latestDb, {
        actorId: matchedUser.id,
        actorName: matchedUser.fullName,
        actorRole: matchedUser.role,
        action: "STAFF_LOGIN",
        targetType: "session",
        targetId: matchedUser.id,
        details: `Login akun petugas ${matchedUser.username} (${matchedUser.role}).`,
        ip: clientIp
      });
      await saveDatabaseUnified(latestDb);
      db = latestDb;
    });
    const issued = await issueStaffSession(req, res, {
      staffId: matchedUser.id,
      username: matchedUser.username,
      fullName: matchedUser.fullName,
      role: matchedUser.role,
      department: matchedUser.department
    });
    if (!issued) return;
    res.json({
      authenticated: true,
      user: issued.user,
      expiresAt: new Date(issued.expiresAtMs).toISOString(),
      csrfToken: issued.rawCsrfToken,
      storageInfo: getStorageStatusInfo()
    });
  });
  app2.get("/api/admin/session", async (req, res) => {
    const session = await getValidAdminSession(req);
    if (!session) {
      const cookies = parseCookies(req);
      if (cookies[ADMIN_SESSION_COOKIE]) {
        res.setHeader(
          "Set-Cookie",
          buildAdminSessionCookieHeader("", isHttpsRequest(req), true)
        );
      }
      res.json({ authenticated: false });
      return;
    }
    const freshCsrfToken = crypto8.randomBytes(32).toString("hex");
    session.csrfTokenHash = hashSecretToken(freshCsrfToken);
    adminSessions.set(session.sessionIdHash, session);
    try {
      if (isPostgresDriverEnabled()) {
        await upsertStaffSessionInPg({
          sessionIdHash: session.sessionIdHash,
          csrfTokenHash: session.csrfTokenHash,
          staffId: session.staffId,
          username: session.username,
          fullName: session.fullName,
          role: session.role,
          department: session.department,
          isPinSession: false,
          createdAtMs: session.createdAtMs,
          expiresAtMs: session.expiresAtMs
        });
      } else {
        saveSessionsAtomic(adminSessions);
      }
    } catch {
    }
    res.json({
      authenticated: true,
      user: sessionToStaffUser(session),
      expiresAt: new Date(session.expiresAtMs).toISOString(),
      csrfToken: freshCsrfToken,
      storageInfo: getStorageStatusInfo()
    });
  });
  app2.post("/api/admin/logout", async (req, res) => {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: "Origin permintaan logout tidak diizinkan." });
      return;
    }
    const cookies = parseCookies(req);
    const rawSessionId = cookies[ADMIN_SESSION_COOKIE];
    const activeSession = await getValidAdminSession(req);
    if (activeSession) {
      const csrfHeader = req.header("x-csrf-token");
      if (typeof csrfHeader !== "string" || !csrfHeader.trim() || !timingSafeMatchString(hashSecretToken(csrfHeader.trim()), activeSession.csrfTokenHash)) {
        res.status(403).json({ error: "Token keamanan CSRF logout tidak valid." });
        return;
      }
      await withDatabaseWriteLock(async () => {
        const latestDb = await loadDatabaseUnified();
        appendAuditLog(latestDb, {
          actorId: activeSession.staffId,
          actorName: activeSession.fullName,
          actorRole: activeSession.role,
          action: "STAFF_LOGOUT",
          targetType: "session",
          targetId: activeSession.staffId,
          details: `Petugas ${activeSession.fullName} keluar dari sesi CiGap Posko.`,
          ip: getClientIp(req)
        });
        await saveDatabaseUnified(latestDb);
        db = latestDb;
      });
    }
    if (rawSessionId) {
      const sessionHash = hashSecretToken(rawSessionId);
      adminSessions.delete(sessionHash);
      try {
        if (isPostgresDriverEnabled()) {
          await deleteStaffSessionInPg(sessionHash);
        } else {
          saveSessionsAtomic(adminSessions);
        }
      } catch {
      }
    }
    res.setHeader(
      "Set-Cookie",
      buildAdminSessionCookieHeader("", isHttpsRequest(req), true)
    );
    res.json({ ok: true });
  });
  const persistUploadedMediaAndAudit = async (record, auditEntry) => {
    if (isPostgresDriverEnabled()) {
      await withPgLockedMutationTransaction(async (client) => {
        const snap = await loadSnapshotFromPostgres();
        const existingList = Array.isArray(snap.mediaObjects) ? [...snap.mediaObjects] : [];
        const idx = existingList.findIndex((m) => m.id === record.id);
        if (idx >= 0) {
          existingList[idx] = record;
        } else {
          existingList.push(record);
        }
        snap.mediaObjects = existingList;
        appendAuditLog(snap, auditEntry);
        await syncSnapshotToPostgresTx(client, snap);
        db = snap;
      });
      return;
    }
    await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const existingList = Array.isArray(currentDb.mediaObjects) ? [...currentDb.mediaObjects] : [];
      const idx = existingList.findIndex((m) => m.id === record.id);
      if (idx >= 0) {
        existingList[idx] = record;
      } else {
        existingList.push(record);
      }
      currentDb.mediaObjects = existingList;
      appendAuditLog(currentDb, auditEntry);
      await saveDatabaseUnified(currentDb);
      db = currentDb;
    });
  };
  const recordRejectedUploadAuditSafely = async (auditEntry) => {
    try {
      if (isPostgresDriverEnabled()) {
        await withPgLockedMutationTransaction(async (client) => {
          const snap = await loadSnapshotFromPostgres();
          appendAuditLog(snap, auditEntry);
          await syncSnapshotToPostgresTx(client, snap);
          db = snap;
        });
        return;
      }
      await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        appendAuditLog(currentDb, auditEntry);
        await saveDatabaseUnified(currentDb);
        db = currentDb;
      });
    } catch {
    }
  };
  const checkGuestUploadRateLimit = async (clientIp) => {
    const rawOverride = Number(process.env.CIGAP_UPLOAD_RATE_LIMIT_MAX || "");
    const maxAllowed = Number.isInteger(rawOverride) && rawOverride >= 1 && rawOverride <= 200 ? rawOverride : UPLOAD_RATE_LIMIT_MAX;
    if (isPostgresDriverEnabled()) {
      const pgResult = await checkAndConsumePgRateLimit({
        rateKey: `upload_ip:${clientIp}`,
        windowMs: UPLOAD_RATE_LIMIT_WINDOW_MS,
        maxRequests: maxAllowed
      });
      return {
        allowed: pgResult.allowed,
        retryAfterSeconds: Math.max(1, pgResult.retryAfterSeconds || 60)
      };
    }
    const nowMs = Date.now();
    const existing = uploadRateLimits.get(clientIp);
    if (!existing || nowMs - existing.windowStartMs >= UPLOAD_RATE_LIMIT_WINDOW_MS) {
      uploadRateLimits.set(clientIp, { count: 1, windowStartMs: nowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (existing.count >= maxAllowed) {
      const remainingMs = Math.max(1e3, UPLOAD_RATE_LIMIT_WINDOW_MS - (nowMs - existing.windowStartMs));
      return { allowed: false, retryAfterSeconds: Math.ceil(remainingMs / 1e3) };
    }
    existing.count += 1;
    uploadRateLimits.set(clientIp, existing);
    return { allowed: true, retryAfterSeconds: 0 };
  };
  app2.post("/api/uploads", async (req, res) => {
    try {
      if (!isAllowedOrigin(req)) {
        res.status(403).json({ error: "Origin permintaan unggahan foto tidak diizinkan." });
        return;
      }
      const rateStatus = await checkGuestUploadRateLimit(getClientIp(req));
      if (!rateStatus.allowed) {
        res.setHeader("Retry-After", String(rateStatus.retryAfterSeconds));
        res.status(429).json({
          error: "Terlalu banyak permintaan unggahan foto dalam waktu singkat. Silakan tunggu beberapa menit sebelum mencoba lagi."
        });
        return;
      }
      if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        res.status(400).json({ error: "Payload unggahan foto tidak valid." });
        return;
      }
      const {
        dataUrl,
        caption,
        originalFilename,
        fileName,
        declaredMimeType,
        mimeType
      } = req.body;
      if (!dataUrl || typeof dataUrl !== "string") {
        res.status(400).json({ error: "Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP." });
        return;
      }
      if (caption !== void 0 && typeof caption !== "string") {
        res.status(400).json({ error: "Keterangan foto (caption) harus berupa teks." });
        return;
      }
      const rawFilename = originalFilename !== void 0 ? originalFilename : fileName;
      if (rawFilename !== void 0 && rawFilename !== null && typeof rawFilename !== "string") {
        res.status(400).json({ error: "Nama berkas foto harus berupa teks." });
        return;
      }
      const rawDeclaredMime = declaredMimeType !== void 0 ? declaredMimeType : mimeType;
      if (rawDeclaredMime !== void 0 && rawDeclaredMime !== null && typeof rawDeclaredMime !== "string") {
        res.status(400).json({ error: "Tipe MIME berkas foto harus berupa teks." });
        return;
      }
      const safeCaption = typeof caption === "string" ? caption.trim().slice(0, 300) || void 0 : void 0;
      const safeFilename = typeof rawFilename === "string" ? rawFilename.trim().slice(0, 180) || null : null;
      const safeDeclaredMime = typeof rawDeclaredMime === "string" ? rawDeclaredMime.trim().slice(0, 80) || null : null;
      let validated;
      try {
        validated = decodeAndValidateDataUrl(dataUrl, {
          originalFilename: safeFilename,
          declaredMimeType: safeDeclaredMime
        });
      } catch (valErr) {
        const statusCode = valErr instanceof MediaValidationError ? valErr.statusCode : 400;
        const valMeta = valErr instanceof MediaValidationError ? valErr.validation : void 0;
        const rejectMsg = valErr instanceof Error ? valErr.message : "Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.";
        await recordRejectedUploadAuditSafely({
          actorId: "citizen-guest",
          actorName: "Warga (Unggahan Bukti)",
          actorRole: "SYSTEM",
          action: "PHOTO_VALIDATION_REJECTED",
          targetType: "media",
          details: `Unggahan foto bukti ditolak oleh validasi teknis backend.`,
          reason: rejectMsg,
          metadata: {
            kind: "bukti_pelapor",
            validationStatus: "invalid",
            detectedMime: valMeta?.detectedMime ?? null,
            declaredMime: valMeta?.declaredMime ?? null,
            extension: valMeta?.declaredExtension ?? valMeta?.ext ?? null,
            sizeBytes: valMeta?.sizeBytes ?? null,
            exifStatus: valMeta?.exifStatus ?? "absent"
          },
          ip: getClientIp(req)
        });
        res.status(statusCode).json({
          error: rejectMsg,
          code: "PHOTO_VALIDATION_REJECTED",
          validationStatus: "invalid",
          validation: valMeta
        });
        return;
      }
      const stored = await storePrivateMediaBuffer({
        buffer: validated.buffer,
        mimeType: validated.mimeType,
        ext: validated.ext,
        sha256: validated.sha256,
        kind: "bukti_pelapor",
        prefix: "citizen-evidence",
        uploadsDir: getUploadsDir(),
        uploadedBy: "citizen-guest",
        validation: validated.validation
      });
      const auditAction = validated.status === "needs_review" ? "PHOTO_VALIDATION_NEEDS_REVIEW" : "PHOTO_VALIDATION_PASSED";
      try {
        await persistUploadedMediaAndAudit(stored.record, {
          actorId: "citizen-guest",
          actorName: "Warga (Unggahan Bukti)",
          actorRole: "SYSTEM",
          action: auditAction,
          targetType: "media",
          targetId: stored.record.id,
          details: validated.status === "needs_review" ? `Foto ${stored.record.id} lolos validasi teknis dasar dan ditandai perlu pemeriksaan petugas.` : `Foto ${stored.record.id} lolos validasi teknis (${validated.mimeType}, ${validated.validation.width ?? "?"}x${validated.validation.height ?? "?"}).`,
          reason: validated.validation.userMessage,
          metadata: {
            mediaId: stored.record.id,
            kind: "bukti_pelapor",
            validationStatus: validated.status,
            detectedMime: validated.mimeType,
            width: validated.validation.width,
            height: validated.validation.height,
            sizeBytes: validated.validation.sizeBytes,
            exifStatus: validated.validation.exifStatus,
            exifStripped: validated.validation.exifStripped
          },
          ip: getClientIp(req)
        });
      } catch (metaErr) {
        await deletePrivateMediaObject(stored.record, getUploadsDir(), {
          maxRetries: 1,
          retryDelayMs: 50
        }).catch(() => {
        });
        console.error("Upload metadata persistence error:", metaErr);
        res.status(503).json({
          error: "Gagal menyimpan metadata foto ke server. Unggahan dibatalkan, silakan coba kembali."
        });
        return;
      }
      res.status(201).json({
        id: stored.record.id,
        url: stored.proxyUrl,
        caption: safeCaption,
        uploadedAt: formatWibNow(),
        storageProvider: stored.record.storageProvider,
        isPrivate: true,
        validationStatus: validated.status,
        validation: validated.validation
      });
    } catch (err) {
      if (err instanceof MediaValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (err instanceof MediaStorageUnavailableError) {
        res.status(503).json({ error: err.message });
        return;
      }
      console.error("Upload error:", err);
      res.status(503).json({
        error: "Layanan penyimpanan foto bukti sedang tidak tersedia. Silakan coba kembali."
      });
    }
  });
  app2.post(
    "/api/admin/uploads",
    requireStaffAuth("canUploadFieldPhoto"),
    async (req, res) => {
      try {
        const session = req.staffSession;
        if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
          res.status(400).json({ error: "Payload unggahan foto petugas tidak valid." });
          return;
        }
        const {
          dataUrl,
          caption,
          reportId,
          originalFilename,
          fileName,
          declaredMimeType,
          mimeType
        } = req.body;
        if (!dataUrl || typeof dataUrl !== "string") {
          res.status(400).json({ error: "Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP." });
          return;
        }
        if (caption !== void 0 && typeof caption !== "string") {
          res.status(400).json({ error: "Keterangan foto harus berupa teks." });
          return;
        }
        if (reportId !== void 0 && reportId !== null && typeof reportId !== "string") {
          res.status(400).json({ error: "ID laporan tidak valid." });
          return;
        }
        const rawFilename = originalFilename !== void 0 ? originalFilename : fileName;
        if (rawFilename !== void 0 && rawFilename !== null && typeof rawFilename !== "string") {
          res.status(400).json({ error: "Nama berkas foto harus berupa teks." });
          return;
        }
        const rawDeclaredMime = declaredMimeType !== void 0 ? declaredMimeType : mimeType;
        if (rawDeclaredMime !== void 0 && rawDeclaredMime !== null && typeof rawDeclaredMime !== "string") {
          res.status(400).json({ error: "Tipe MIME berkas foto harus berupa teks." });
          return;
        }
        const safeCaption = typeof caption === "string" ? caption.trim().slice(0, 300) || void 0 : void 0;
        const normalizedReportId = typeof reportId === "string" && reportId.trim() ? reportId.trim() : null;
        const safeFilename = typeof rawFilename === "string" ? rawFilename.trim().slice(0, 180) || null : null;
        const safeDeclaredMime = typeof rawDeclaredMime === "string" ? rawDeclaredMime.trim().slice(0, 80) || null : null;
        if (hasStaffPermission(session.role, "onlyAssignedReports") && !normalizedReportId) {
          res.status(400).json({
            error: "Nomor tiket laporan wajib disertakan saat petugas lapangan mengunggah foto hasil."
          });
          return;
        }
        if (normalizedReportId) {
          const currentDb = await loadDatabaseUnified();
          const targetReport = currentDb.reports.find((r) => r.id === normalizedReportId);
          if (!targetReport) {
            res.status(404).json({ error: `Laporan #${normalizedReportId} tidak ditemukan.` });
            return;
          }
          if (hasStaffPermission(session.role, "onlyAssignedReports") && !isReportAssignedToStaff(targetReport, session)) {
            res.status(403).json({
              error: "Akses ditolak. Petugas lapangan hanya dapat mengunggah foto pada laporan yang ditugaskan kepada Anda."
            });
            return;
          }
        }
        let validated;
        try {
          validated = decodeAndValidateDataUrl(dataUrl, {
            originalFilename: safeFilename,
            declaredMimeType: safeDeclaredMime
          });
        } catch (valErr) {
          const statusCode = valErr instanceof MediaValidationError ? valErr.statusCode : 400;
          const valMeta = valErr instanceof MediaValidationError ? valErr.validation : void 0;
          const rejectMsg = valErr instanceof Error ? valErr.message : "Format gambar tidak valid. Gunakan file JPG, PNG, atau WebP.";
          await recordRejectedUploadAuditSafely({
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: "PHOTO_VALIDATION_REJECTED",
            targetType: "media",
            targetId: normalizedReportId || void 0,
            details: `Unggahan foto petugas ditolak oleh validasi teknis backend.`,
            reason: rejectMsg,
            metadata: {
              kind: "hasil_penanganan",
              reportId: normalizedReportId,
              validationStatus: "invalid",
              detectedMime: valMeta?.detectedMime ?? null,
              declaredMime: valMeta?.declaredMime ?? null,
              extension: valMeta?.declaredExtension ?? valMeta?.ext ?? null,
              sizeBytes: valMeta?.sizeBytes ?? null,
              exifStatus: valMeta?.exifStatus ?? "absent"
            },
            ip: getClientIp(req)
          });
          res.status(statusCode).json({
            error: rejectMsg,
            code: "PHOTO_VALIDATION_REJECTED",
            validationStatus: "invalid",
            validation: valMeta
          });
          return;
        }
        const stored = await storePrivateMediaBuffer({
          buffer: validated.buffer,
          mimeType: validated.mimeType,
          ext: validated.ext,
          sha256: validated.sha256,
          kind: "hasil_penanganan",
          prefix: "officer-resolved",
          uploadsDir: getUploadsDir(),
          reportId: normalizedReportId,
          uploadedBy: session.staffId || "staff",
          validation: validated.validation
        });
        if (normalizedReportId) {
          stored.record.accessTokenHash = null;
        }
        const auditAction = validated.status === "needs_review" ? "PHOTO_VALIDATION_NEEDS_REVIEW" : "PHOTO_VALIDATION_PASSED";
        try {
          await persistUploadedMediaAndAudit(stored.record, {
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: auditAction,
            targetType: "media",
            targetId: stored.record.id,
            details: `Foto penanganan petugas ${stored.record.id} lolos validasi teknis (${validated.status}).`,
            reason: validated.validation.userMessage,
            metadata: {
              mediaId: stored.record.id,
              reportId: normalizedReportId,
              kind: "hasil_penanganan",
              validationStatus: validated.status,
              detectedMime: validated.mimeType,
              width: validated.validation.width,
              height: validated.validation.height,
              sizeBytes: validated.validation.sizeBytes,
              exifStatus: validated.validation.exifStatus,
              exifStripped: validated.validation.exifStripped
            },
            ip: getClientIp(req)
          });
        } catch (metaErr) {
          await deletePrivateMediaObject(stored.record, getUploadsDir(), {
            maxRetries: 1,
            retryDelayMs: 50
          }).catch(() => {
          });
          console.error("Admin upload metadata persistence error:", metaErr);
          res.status(503).json({
            error: "Gagal menyimpan metadata foto petugas. Unggahan dibatalkan."
          });
          return;
        }
        res.status(201).json({
          id: stored.record.id,
          url: normalizedReportId ? `/api/media/${stored.record.id}` : stored.proxyUrl,
          caption: safeCaption,
          uploadedAt: formatWibNow(),
          storageProvider: stored.record.storageProvider,
          isPrivate: true,
          validationStatus: validated.status,
          validation: validated.validation
        });
      } catch (err) {
        if (err instanceof MediaValidationError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        if (err instanceof MediaStorageUnavailableError) {
          res.status(503).json({ error: err.message });
          return;
        }
        console.error("Admin upload error:", err);
        res.status(503).json({ error: "Layanan penyimpanan foto hasil petugas sedang tidak tersedia." });
      }
    }
  );
  app2.get("/api/media/:mediaId", async (req, res) => {
    applyNoStoreMediaHeaders(res);
    const mediaId = typeof req.params.mediaId === "string" ? req.params.mediaId.trim() : "";
    if (!/^med-[a-zA-Z0-9_-]{4,64}$/.test(mediaId)) {
      sendNoStoreMediaJson(res, 400, { error: "ID media tidak valid." });
      return;
    }
    try {
      let record = null;
      let linkedReports = [];
      if (isPostgresDriverEnabled()) {
        try {
          const ctx = await getMediaAccessContextFromPg(mediaId);
          record = ctx.record;
          linkedReports = ctx.linkedReports;
        } catch (pgErr) {
          console.error("Media proxy PG authorization query failed (fail-closed):", pgErr);
          sendNoStoreMediaJson(res, 503, {
            error: "Gagal memverifikasi otorisasi media pada basis data."
          });
          return;
        }
      } else {
        const snapshot = await loadDatabaseUnified();
        record = (snapshot.mediaObjects || []).find((m) => m.id === mediaId) || null;
        if (record) {
          const ownerReportId = record.reportId?.trim() || null;
          linkedReports = snapshot.reports.filter(
            (r) => ownerReportId !== null && r.id === ownerReportId || isMediaIdReferencedOnReport(r, mediaId)
          );
        }
      }
      if (!record) {
        sendNoStoreMediaJson(res, 404, { error: "Media tidak ditemukan." });
        return;
      }
      let authorized = false;
      const staffSession = await getValidAdminSession(req);
      if (staffSession) {
        if (!hasStaffPermission(staffSession.role, "onlyAssignedReports")) {
          authorized = true;
        } else if (record.uploadedBy && record.uploadedBy === staffSession.staffId) {
          authorized = true;
        } else if (linkedReports.some((rep) => isReportAssignedToStaff(rep, staffSession))) {
          authorized = true;
        }
      }
      const visibility = classifyMediaVisibility(record, linkedReports);
      const isLinkedToAnyReport = Boolean(
        record.reportId && record.reportId.trim() || linkedReports.length > 0
      );
      if (!authorized) {
        if (!isLinkedToAnyReport && visibility.classification === "private_unlinked") {
          const previewToken = typeof req.query.t === "string" ? req.query.t.trim() : "";
          const hasValidUnlinkedPreviewToken = Boolean(
            previewToken && record.accessTokenHash && isPreviewTokenWithinTtl(record.createdAt) && timingSafeHexEquals(
              crypto8.createHash("sha256").update(previewToken, "utf8").digest("hex"),
              record.accessTokenHash
            )
          );
          if (hasValidUnlinkedPreviewToken) {
            authorized = true;
          }
        } else if (visibility.isPubliclyAccessible && !isUsingEphemeralVercelTmpStorage()) {
          authorized = true;
        }
      }
      if (!authorized) {
        sendNoStoreMediaJson(res, 403, {
          error: "Akses media ditolak. Media ini bersifat privat atau berada pada laporan terkarantina."
        });
        return;
      }
      const loaded = await readPrivateMediaObject(record, getUploadsDir());
      if (!loaded) {
        sendNoStoreMediaJson(res, 404, { error: "Berkas media tidak ditemukan pada penyimpanan privat." });
        return;
      }
      res.setHeader("Content-Type", loaded.mimeType);
      res.setHeader("Content-Length", String(loaded.buffer.length));
      applyNoStoreMediaHeaders(res);
      res.status(200).end(loaded.buffer);
    } catch (err) {
      if (err instanceof MediaStorageUnavailableError) {
        sendNoStoreMediaJson(res, 503, { error: err.message });
        return;
      }
      console.error("Media proxy error:", err);
      sendNoStoreMediaJson(res, 500, { error: "Gagal memuat media dari penyimpanan privat." });
    }
  });
  const reverseGeocodeCache = /* @__PURE__ */ new Map();
  const reverseGeocodeRateMap = /* @__PURE__ */ new Map();
  app2.get("/api/geo/reverse", async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: "Koordinat lat/lng tidak valid." });
      return;
    }
    const boundaryCheck = validateCiputatCoordinate(lat, lng);
    if (!isWithinBufferedMapBounds(lat, lng)) {
      res.json({
        roadName: null,
        areaName: null,
        formattedAddress: null,
        source: "fallback",
        boundaryCheck
      });
      return;
    }
    const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const now = Date.now();
    const cached = reverseGeocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res.json({
        roadName: cached.roadName,
        areaName: cached.areaName,
        formattedAddress: cached.formattedAddress,
        source: "nominatim",
        boundaryCheck
      });
      return;
    }
    const clientIp = getClientIp(req);
    const rate = reverseGeocodeRateMap.get(clientIp);
    if (rate && now - rate.windowStartMs <= 6e4) {
      if (rate.count >= 45) {
        res.json({
          roadName: null,
          areaName: boundaryCheck.kelurahan ? `Kel. ${boundaryCheck.kelurahan}` : null,
          formattedAddress: null,
          source: "fallback",
          boundaryCheck
        });
        return;
      }
      rate.count += 1;
    } else {
      reverseGeocodeRateMap.set(clientIp, { count: 1, windowStartMs: now });
    }
    try {
      const upstreamUrl = new URL("https://nominatim.openstreetmap.org/reverse");
      upstreamUrl.searchParams.set("format", "jsonv2");
      upstreamUrl.searchParams.set("lat", lat.toFixed(6));
      upstreamUrl.searchParams.set("lon", lng.toFixed(6));
      upstreamUrl.searchParams.set("zoom", "18");
      upstreamUrl.searchParams.set("addressdetails", "1");
      upstreamUrl.searchParams.set("accept-language", "id");
      const upstreamRes = await fetch(upstreamUrl.toString(), {
        headers: {
          "User-Agent": "CiGap-Ciputat-Sigap/1.0 (Pemerintah Kecamatan Ciputat)",
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(4500)
      });
      if (!upstreamRes.ok) {
        throw new Error(`Upstream HTTP ${upstreamRes.status}`);
      }
      const payload = await upstreamRes.json();
      const addr = payload.address || {};
      const roadName = addr.road || addr.pedestrian || addr.residential || addr.footway || addr.path || addr.amenity || addr.building || null;
      const areaName = addr.suburb || addr.village || addr.neighbourhood || addr.quarter || addr.city_district || null;
      const formattedParts = [roadName, areaName].filter(Boolean);
      const formattedAddress = formattedParts.length > 0 ? formattedParts.join(", ") : typeof payload.display_name === "string" ? payload.display_name.split(",").slice(0, 2).join(", ").trim() : null;
      if (reverseGeocodeCache.size > 500) {
        reverseGeocodeCache.clear();
      }
      reverseGeocodeCache.set(cacheKey, {
        roadName,
        areaName,
        formattedAddress,
        expiresAt: now + 10 * 60 * 1e3
      });
      res.json({
        roadName,
        areaName,
        formattedAddress,
        source: "nominatim",
        boundaryCheck
      });
    } catch {
      res.json({
        roadName: null,
        areaName: boundaryCheck.kelurahan ? `Kel. ${boundaryCheck.kelurahan}` : null,
        formattedAddress: null,
        source: "fallback",
        boundaryCheck
      });
    }
  });
  app2.get("/api/reports", async (req, res) => {
    try {
      db = await loadDatabaseUnified();
      const supporterHash = getOrCreateSupporterHash(req, res);
      const supportedIds = getSupportedReportIdSet(db.supports, supporterHash);
      const allowedOrigins = getAllowedOrigins(req);
      const publicReports = db.reports.filter((r) => !isReportQuarantinedOrRejected(r)).map(
        (r) => sanitizePublicReport(r, {
          hasSupported: supportedIds.has(r.id),
          allowedOrigins,
          allReports: db.reports
        })
      );
      res.json({
        reports: publicReports,
        notifications: filterPublicNotifications(db.notifications, db.reports),
        updatedAt: db.updatedAt
      });
    } catch (err) {
      console.error("List reports error:", err);
      res.status(500).json({ error: "Gagal memuat daftar laporan dari basis data." });
    }
  });
  app2.get("/api/reports/:id", async (req, res) => {
    try {
      db = await loadDatabaseUnified();
      const report = db.reports.find((r) => r.id === req.params.id);
      if (!report || isReportQuarantinedOrRejected(report)) {
        res.status(404).json({ error: `Laporan #${req.params.id} tidak ditemukan.` });
        return;
      }
      const supporterHash = getOrCreateSupporterHash(req, res);
      const supportedIds = getSupportedReportIdSet(db.supports, supporterHash);
      const reportNotifications = db.notifications.filter((n) => n.reportId === report.id);
      res.json({
        report: sanitizePublicReport(report, {
          hasSupported: supportedIds.has(report.id),
          allowedOrigins: getAllowedOrigins(req),
          allReports: db.reports
        }),
        notifications: reportNotifications
      });
    } catch (err) {
      console.error("Get report error:", err);
      res.status(500).json({ error: "Gagal memuat rincian laporan." });
    }
  });
  app2.get("/api/tracking/lookup", async (req, res) => {
    const clientIp = getClientIp(req);
    const now = Date.now();
    const rate = trackingRateLimits.get(clientIp);
    if (rate && now - rate.windowStartMs <= TRACKING_RATE_LIMIT_WINDOW_MS) {
      if (rate.count >= TRACKING_RATE_LIMIT_MAX) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((TRACKING_RATE_LIMIT_WINDOW_MS - (now - rate.windowStartMs)) / 1e3)
        );
        res.setHeader("Retry-After", String(retryAfterSeconds));
        res.status(429).json({
          error: "Terlalu banyak percobaan pelacakan. Silakan coba beberapa saat lagi.",
          retryAfterSeconds
        });
        return;
      }
      rate.count += 1;
      trackingRateLimits.set(clientIp, rate);
    } else {
      trackingRateLimits.set(clientIp, { count: 1, windowStartMs: now });
    }
    const ticket = typeof req.query.ticket === "string" ? req.query.ticket.trim().toUpperCase() : "";
    const token = typeof req.query.token === "string" ? req.query.token.trim().toUpperCase() : "";
    if (!ticket || !token) {
      res.status(400).json({ error: "Nomor tiket dan token pelacakan rahasia wajib diisi." });
      return;
    }
    const currentDb = await loadDatabaseUnified();
    const report = currentDb.reports.find((r) => r.id.toUpperCase() === ticket);
    if (!report || !report.trackingTokenHash) {
      res.status(404).json({ error: "Kombinasi nomor tiket dan token pelacakan tidak ditemukan." });
      return;
    }
    const candidateHash = hashSecretToken(token);
    if (!timingSafeMatchString(candidateHash, report.trackingTokenHash)) {
      res.status(403).json({ error: "Token pelacakan rahasia tidak cocok dengan nomor tiket tersebut." });
      return;
    }
    const safeNotifications = currentDb.notifications.filter((n) => n.reportId === report.id).map(
      (n) => n.status === "ditolak" ? {
        ...n,
        message: buildSafePublicRejectionSummary(report) || "Laporan tidak dapat diproses lebih lanjut setelah pemeriksaan petugas."
      } : n
    );
    res.json({
      verifiedByToken: true,
      report: sanitizeTrackingReport(report, {
        allowedOrigins: getAllowedOrigins(req),
        allReports: currentDb.reports
      }),
      notifications: safeNotifications
    });
  });
  const isReportOverdue = (r) => {
    if (r.status === "selesai" || r.status === "ditolak") return false;
    if (r.isDelayed) return true;
    if (r.estimatedCompletionDate) {
      const estMs = Date.parse(`${r.estimatedCompletionDate}T23:59:59+07:00`);
      if (Number.isFinite(estMs) && estMs < Date.now()) return true;
    }
    return false;
  };
  const isReportAssignedToStaff = (r, session) => {
    if (r.assignedStaffId && r.assignedStaffId === session.staffId) return true;
    if (!r.assignedStaffId && r.officerName && session.fullName && r.officerName.trim().toLowerCase() === session.fullName.trim().toLowerCase()) {
      return true;
    }
    return false;
  };
  const getScopedReportsForSession = (database, session) => {
    if (hasStaffPermission(session.role, "onlyAssignedReports")) {
      return database.reports.filter((r) => isReportAssignedToStaff(r, session));
    }
    return database.reports;
  };
  app2.get("/api/admin/dashboard/summary", requireStaffAuth("canViewDashboard"), async (req, res) => {
    const session = req.staffSession;
    const currentDb = await loadDatabaseUnified();
    const scopedReports = getScopedReportsForSession(currentDb, session);
    const counts = {
      total: scopedReports.length,
      baru: scopedReports.filter((r) => r.status === "diterima").length,
      menungguVerifikasi: scopedReports.filter(
        (r) => r.status === "diterima" || r.status === "diverifikasi" || r.status === "dalam_peninjauan"
      ).length,
      disposisiDinas: scopedReports.filter((r) => r.status === "diteruskan_ke_dinas").length,
      dalamPenanganan: scopedReports.filter((r) => r.status === "tindak_lanjut").length,
      menungguTindakLanjut: scopedReports.filter((r) => r.status === "menunggu_tindak_lanjut").length,
      terlambat: scopedReports.filter(isReportOverdue).length,
      selesai: scopedReports.filter((r) => r.status === "selesai").length,
      karantina: scopedReports.filter((r) => r.status === "ditolak" || r.verification?.isSuspectedFake).length,
      unreadNotifications: currentDb.notifications.filter((n) => !n.isRead).length,
      totalPelaporTerdaftar: hasStaffPermission(session.role, "canViewReporters") ? (currentDb.reporters || []).length : 0,
      totalLaporanAnonimTanpaIdentitas: hasStaffPermission(session.role, "canViewReporters") ? currentDb.reports.filter((r) => !r.reporterId).length : 0
    };
    const monthBuckets = /* @__PURE__ */ new Map();
    for (const r of scopedReports) {
      const parsedDate = r.createdAtIso ? new Date(r.createdAtIso) : /* @__PURE__ */ new Date();
      const yr = Number.isNaN(parsedDate.getTime()) ? (/* @__PURE__ */ new Date()).getFullYear() : parsedDate.getFullYear();
      const mo = Number.isNaN(parsedDate.getTime()) ? (/* @__PURE__ */ new Date()).getMonth() : parsedDate.getMonth();
      const key = `${yr}-${String(mo + 1).padStart(2, "0")}`;
      const label = `${BULAN_SHORT_ID2[mo]} ${yr}`;
      const existingBucket = monthBuckets.get(key) || { month: key, label, count: 0, resolved: 0 };
      existingBucket.count += 1;
      if (r.status === "selesai") existingBucket.resolved += 1;
      monthBuckets.set(key, existingBucket);
    }
    const monthlyStats = Array.from(monthBuckets.values()).sort((a, b) => a.month.localeCompare(b.month));
    const catMap = /* @__PURE__ */ new Map();
    for (const r of scopedReports) {
      catMap.set(r.category, (catMap.get(r.category) || 0) + 1);
    }
    const categoryStats = Array.from(catMap.entries()).map(([category, count]) => ({
      category,
      label: CATEGORY_LABELS[category]?.label || category.replace(/_/g, " "),
      count
    })).sort((a, b) => b.count - a.count);
    const allKelurahan = [
      "Ciputat",
      "Cipayung",
      "Serua",
      "Serua Indah",
      "Sawah Baru",
      "Sawah",
      "Jombang"
    ];
    const kelurahanStats = allKelurahan.map((kel) => {
      const list = scopedReports.filter((r) => r.kelurahan === kel);
      return {
        kelurahan: kel,
        count: list.length,
        resolved: list.filter((r) => r.status === "selesai").length
      };
    });
    const resolutionHoursList = [];
    for (const r of scopedReports) {
      if (r.status !== "selesai" || !r.createdAtIso) continue;
      const startMs = Date.parse(r.createdAtIso);
      const doneStep = [...r.timeline || []].reverse().find((t) => t.status === "selesai" && t.createdAtIso);
      const endMs = doneStep?.createdAtIso ? Date.parse(doneStep.createdAtIso) : NaN;
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
        resolutionHoursList.push((endMs - startMs) / (1e3 * 60 * 60));
      }
    }
    const averageResolutionHours = resolutionHoursList.length > 0 ? Math.round(resolutionHoursList.reduce((acc, v) => acc + v, 0) / resolutionHoursList.length * 10) / 10 : null;
    const sortedRecent = [...scopedReports].sort((a, b) => (b.createdAtIso || "").localeCompare(a.createdAtIso || "")).slice(0, 6).map((r) => sanitizeStaffReport(r));
    const verificationQueue = scopedReports.filter((r) => r.status === "diterima" || r.status === "diverifikasi").slice(0, 6).map((r) => sanitizeStaffReport(r));
    const overdueReports = scopedReports.filter(isReportOverdue).slice(0, 6).map((r) => sanitizeStaffReport(r));
    const recentActivities = hasStaffPermission(session.role, "canViewAudit") ? (currentDb.auditLogs || []).slice(0, 10) : (currentDb.auditLogs || []).filter((a) => a.actorId === session.staffId).slice(0, 8);
    const summary = {
      counts,
      monthlyStats,
      categoryStats,
      kelurahanStats,
      averageResolutionHours,
      recentReports: sortedRecent,
      verificationQueue,
      overdueReports,
      recentActivities,
      storageStatus: getStorageStatusInfo(),
      generatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    res.json(summary);
  });
  app2.get("/api/admin/reports", requireStaffAuth("canViewDashboard"), async (req, res) => {
    const session = req.staffSession;
    const currentDb = await loadDatabaseUnified();
    const scoped = getScopedReportsForSession(currentDb, session);
    res.json({
      reports: scoped.map((r) => sanitizeStaffReport(r)),
      notifications: currentDb.notifications,
      updatedAt: currentDb.updatedAt
    });
  });
  app2.get("/api/admin/reports/:id", requireStaffAuth("canViewDashboard"), async (req, res) => {
    const session = req.staffSession;
    const currentDb = await loadDatabaseUnified();
    const report = currentDb.reports.find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: `Laporan #${req.params.id} tidak ditemukan.` });
      return;
    }
    if (hasStaffPermission(session.role, "onlyAssignedReports") && !isReportAssignedToStaff(report, session)) {
      res.status(403).json({
        error: "Akses ditolak. Petugas lapangan hanya dapat membuka laporan yang ditugaskan kepadanya."
      });
      return;
    }
    res.json({
      report: sanitizeStaffReport(report),
      notifications: currentDb.notifications.filter((n) => n.reportId === report.id)
    });
  });
  app2.post(
    "/api/admin/reports/:id/reveal-contact",
    requireStaffAuth("canRevealPhone"),
    async (req, res) => {
      const session = req.staffSession;
      const reportId = req.params.id;
      const reason = typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim().slice(0, 200) : "Klarifikasi penanganan pengaduan";
      const outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const report = currentDb.reports.find((r) => r.id === reportId);
        if (!report) return { notFound: true };
        const linkedReporter = report.reporterId ? (currentDb.reporters || []).find((rep) => rep.id_pelapor === report.reporterId) : void 0;
        const rawPhone = decryptContactPhone(report.reporterPhone) || decryptContactPhone(linkedReporter?.encrypted_phone) || decryptContactPhone(linkedReporter?.no_telepon) || null;
        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "REVEAL_CITIZEN_CONTACT",
          targetType: "report",
          targetId: report.id,
          details: `Membuka kontak pelapor pada laporan #${report.id} (Alasan: ${reason}).`,
          ip: getClientIp(req)
        });
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return {
          notFound: false,
          reportId: report.id,
          reporterId: report.reporterId ?? null,
          reporterName: linkedReporter?.nama_pelapor || report.reporterName,
          reporterPhone: rawPhone,
          maskedPhone: rawPhone ? maskE164Phone(rawPhone) : null
        };
      });
      if (outcome.notFound) {
        res.status(404).json({ error: `Laporan #${reportId} tidak ditemukan.` });
        return;
      }
      res.json(outcome);
    }
  );
  const buildReporterSummaries = (currentDb) => {
    const reporters = Array.isArray(currentDb.reporters) ? currentDb.reporters : [];
    const summaries = reporters.map((rep) => {
      const linkedReports = currentDb.reports.filter((r) => r.reporterId === rep.id_pelapor).sort((a, b) => (b.createdAtIso || "").localeCompare(a.createdAtIso || ""));
      const latest = linkedReports[0];
      const kelSet = /* @__PURE__ */ new Set();
      const catSet = /* @__PURE__ */ new Set();
      for (const r of linkedReports) {
        kelSet.add(r.kelurahan);
        catSet.add(r.category);
      }
      const plainPhone = decryptContactPhone(rep.encrypted_phone) || decryptContactPhone(rep.no_telepon);
      const hasPhone = Boolean(plainPhone && plainPhone.trim().length > 0);
      const contactStatus = rep.phone_verified_at ? "whatsapp_otp_verified" : hasPhone ? "unverified" : "none";
      return {
        id_pelapor: rep.id_pelapor,
        nama_pelapor: rep.nama_pelapor,
        is_anonymous_profile: rep.nama_pelapor === "Warga Anonim" || linkedReports.length > 0 && linkedReports.every((r) => r.isAnonymous),
        no_telepon_masked: plainPhone ? maskE164Phone(plainPhone) : null,
        has_phone: hasPhone,
        phone_verified_at: rep.phone_verified_at || null,
        contact_verification_status: contactStatus,
        jumlah_laporan: linkedReports.length,
        laporan_terakhir_id: latest?.id || null,
        laporan_terakhir_judul: latest?.title || null,
        laporan_terakhir_at: latest?.createdAt || null,
        laporan_terakhir_iso: latest?.createdAtIso || null,
        kelurahan_list: Array.from(kelSet),
        kategori_list: Array.from(catSet),
        created_at: rep.created_at,
        updated_at: rep.updated_at
      };
    });
    const anonymousWithoutProfileReports = currentDb.reports.filter((r) => !r.reporterId).sort((a, b) => (b.createdAtIso || "").localeCompare(a.createdAtIso || ""));
    return { summaries, anonymousWithoutProfileReports };
  };
  app2.get("/api/admin/reporters", requireStaffAuth("canViewReporters"), async (req, res) => {
    const currentDb = await loadDatabaseUnified();
    const { summaries, anonymousWithoutProfileReports } = buildReporterSummaries(currentDb);
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const kelurahanFilter = typeof req.query.kelurahan === "string" ? req.query.kelurahan.trim() : "";
    const categoryFilter = typeof req.query.category === "string" ? req.query.category.trim() : "";
    const anonymousFilter = typeof req.query.anonymous === "string" ? req.query.anonymous.trim() : "all";
    const dateFrom = typeof req.query.dateFrom === "string" ? req.query.dateFrom.trim() : "";
    const dateTo = typeof req.query.dateTo === "string" ? req.query.dateTo.trim() : "";
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 15));
    const combinedList = [...summaries];
    if (anonymousWithoutProfileReports.length > 0) {
      const latestAnon = anonymousWithoutProfileReports[0];
      const anonKel = Array.from(new Set(anonymousWithoutProfileReports.map((r) => r.kelurahan)));
      const anonCat = Array.from(new Set(anonymousWithoutProfileReports.map((r) => r.category)));
      const oldestAnon = anonymousWithoutProfileReports[anonymousWithoutProfileReports.length - 1];
      combinedList.push({
        id_pelapor: "ANON-TANPA-IDENTITAS",
        nama_pelapor: "Warga Anonim (Tanpa Identitas)",
        is_anonymous_profile: true,
        no_telepon_masked: null,
        has_phone: false,
        phone_verified_at: null,
        contact_verification_status: "none",
        jumlah_laporan: anonymousWithoutProfileReports.length,
        laporan_terakhir_id: latestAnon.id,
        laporan_terakhir_judul: latestAnon.title,
        laporan_terakhir_at: latestAnon.createdAt,
        laporan_terakhir_iso: latestAnon.createdAtIso || null,
        kelurahan_list: anonKel,
        kategori_list: anonCat,
        created_at: oldestAnon.createdAtIso || currentDb.updatedAt,
        updated_at: latestAnon.createdAtIso || currentDb.updatedAt
      });
    }
    const filtered = combinedList.filter((item) => {
      if (anonymousFilter === "yes" && !item.is_anonymous_profile) return false;
      if (anonymousFilter === "no" && item.is_anonymous_profile) return false;
      if (kelurahanFilter && kelurahanFilter !== "all" && !item.kelurahan_list.includes(kelurahanFilter)) {
        return false;
      }
      if (categoryFilter && categoryFilter !== "all" && !item.kategori_list.includes(categoryFilter)) {
        return false;
      }
      if (dateFrom) {
        const refDate = (item.laporan_terakhir_iso || item.created_at || "").slice(0, 10);
        if (refDate && refDate < dateFrom) return false;
      }
      if (dateTo) {
        const refDate = (item.laporan_terakhir_iso || item.created_at || "").slice(0, 10);
        if (refDate && refDate > dateTo) return false;
      }
      if (search) {
        const linkedIds = item.id_pelapor === "ANON-TANPA-IDENTITAS" ? anonymousWithoutProfileReports.map((r) => r.id.toLowerCase()) : currentDb.reports.filter((r) => r.reporterId === item.id_pelapor).map((r) => r.id.toLowerCase());
        const matchesMeta = item.id_pelapor.toLowerCase().includes(search) || item.nama_pelapor.toLowerCase().includes(search) || (item.laporan_terakhir_judul || "").toLowerCase().includes(search) || linkedIds.some((id) => id.includes(search));
        if (!matchesMeta) return false;
      }
      return true;
    });
    filtered.sort((a, b) => (b.laporan_terakhir_iso || b.updated_at).localeCompare(a.laporan_terakhir_iso || a.updated_at));
    const totalMatches = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalMatches / limit));
    const safePage = Math.min(page, totalPages);
    const items = filtered.slice((safePage - 1) * limit, safePage * limit);
    res.json({
      items,
      pagination: {
        page: safePage,
        limit,
        totalMatches,
        totalPages
      },
      totals: {
        registeredReporters: summaries.length,
        anonymousWithoutProfileReports: anonymousWithoutProfileReports.length,
        totalReports: currentDb.reports.length
      }
    });
  });
  app2.get("/api/admin/reporters/:id", requireStaffAuth("canViewReporters"), async (req, res) => {
    const currentDb = await loadDatabaseUnified();
    const targetId = req.params.id;
    const { summaries, anonymousWithoutProfileReports } = buildReporterSummaries(currentDb);
    if (targetId === "ANON-TANPA-IDENTITAS") {
      const latestAnon = anonymousWithoutProfileReports[0];
      const oldestAnon = anonymousWithoutProfileReports[anonymousWithoutProfileReports.length - 1];
      const detail2 = {
        id_pelapor: "ANON-TANPA-IDENTITAS",
        nama_pelapor: "Warga Anonim (Tanpa Identitas)",
        is_anonymous_profile: true,
        no_telepon_masked: null,
        has_phone: false,
        phone_verified_at: null,
        contact_verification_status: "none",
        jumlah_laporan: anonymousWithoutProfileReports.length,
        laporan_terakhir_id: latestAnon?.id || null,
        laporan_terakhir_judul: latestAnon?.title || null,
        laporan_terakhir_at: latestAnon?.createdAt || null,
        laporan_terakhir_iso: latestAnon?.createdAtIso || null,
        kelurahan_list: Array.from(new Set(anonymousWithoutProfileReports.map((r) => r.kelurahan))),
        kategori_list: Array.from(new Set(anonymousWithoutProfileReports.map((r) => r.category))),
        created_at: oldestAnon?.createdAtIso || currentDb.updatedAt,
        updated_at: latestAnon?.createdAtIso || currentDb.updatedAt,
        reports: anonymousWithoutProfileReports.map((r) => sanitizeStaffReport(r))
      };
      res.json({ reporter: detail2 });
      return;
    }
    const summary = summaries.find((s) => s.id_pelapor === targetId);
    if (!summary) {
      res.status(404).json({ error: `Data pelapor ${targetId} tidak ditemukan.` });
      return;
    }
    const linkedReports = currentDb.reports.filter((r) => r.reporterId === targetId).sort((a, b) => (b.createdAtIso || "").localeCompare(a.createdAtIso || "")).map((r) => sanitizeStaffReport(r));
    const detail = {
      ...summary,
      reports: linkedReports
    };
    res.json({ reporter: detail });
  });
  app2.post(
    "/api/admin/reporters/:id/reveal-contact",
    requireStaffAuth("canRevealPhone"),
    async (req, res) => {
      const session = req.staffSession;
      const reporterId = req.params.id;
      const reason = typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim().slice(0, 200) : "Verifikasi kontak pelapor di Data Pelapor";
      const outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const reporter = (currentDb.reporters || []).find((r) => r.id_pelapor === reporterId);
        if (!reporter) return { notFound: true };
        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "REVEAL_CITIZEN_CONTACT",
          targetType: "reporter",
          targetId: reporter.id_pelapor,
          details: `Membuka nomor kontak lengkap pelapor ${reporter.id_pelapor} (Alasan: ${reason}).`,
          ip: getClientIp(req)
        });
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        const plainPhone = decryptContactPhone(reporter.encrypted_phone) || decryptContactPhone(reporter.no_telepon) || null;
        return {
          notFound: false,
          id_pelapor: reporter.id_pelapor,
          nama_pelapor: reporter.nama_pelapor,
          no_telepon: plainPhone,
          no_telepon_masked: plainPhone ? maskE164Phone(plainPhone) : null
        };
      });
      if (outcome.notFound) {
        res.status(404).json({ error: `Pelapor ${reporterId} tidak ditemukan atau tidak memiliki data kontak.` });
        return;
      }
      res.json(outcome);
    }
  );
  app2.get("/api/admin/staff/assignable", requireStaffAuth("canAssignDept"), async (_req, res) => {
    const currentDb = await loadDatabaseUnified();
    const assignable = (currentDb.staffUsers || []).filter((u) => u.isActive && (u.role === "PETUGAS_LAPANGAN" || u.role === "ADMIN_POSKO")).map(toPublicStaffUser);
    res.json({ staff: assignable });
  });
  app2.get("/api/admin/staff", requireStaffAuth("canManageStaff"), async (_req, res) => {
    const currentDb = await loadDatabaseUnified();
    res.json({
      staff: (currentDb.staffUsers || []).map(toPublicStaffUser)
    });
  });
  app2.post("/api/admin/staff", requireStaffAuth("canManageStaff"), async (req, res) => {
    const session = req.staffSession;
    const { username, fullName, role, department, password } = req.body;
    const cleanUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
    const cleanFullName = typeof fullName === "string" ? fullName.trim() : "";
    const cleanPassword = typeof password === "string" ? password : "";
    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      res.status(400).json({ error: "Username harus 3-32 karakter (huruf kecil, angka, titik, garis bawah, atau strip)." });
      return;
    }
    if (cleanFullName.length < 2) {
      res.status(400).json({ error: "Nama lengkap petugas minimal 2 karakter." });
      return;
    }
    if (!role || !STAFF_ROLE_LIST.includes(role)) {
      res.status(400).json({ error: "Role petugas tidak valid." });
      return;
    }
    if (cleanPassword.length < 8) {
      res.status(400).json({ error: "Kata sandi petugas minimal 8 karakter." });
      return;
    }
    const outcome = await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const staffUsers = Array.isArray(currentDb.staffUsers) ? currentDb.staffUsers : [];
      if (staffUsers.some((u) => u.username.toLowerCase() === cleanUsername)) {
        return { duplicate: true };
      }
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const created = {
        id: `stf-${Date.now()}-${crypto8.randomUUID().slice(0, 6)}`,
        username: cleanUsername,
        fullName: cleanFullName,
        role,
        department: typeof department === "string" && department.trim() ? department.trim() : void 0,
        passwordHash: hashStaffPassword(cleanPassword),
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      currentDb.staffUsers = [...staffUsers, created];
      appendAuditLog(currentDb, {
        actorId: session.staffId,
        actorName: session.fullName,
        actorRole: session.role,
        action: "STAFF_CREATED",
        targetType: "staff",
        targetId: created.id,
        details: `Menambahkan akun petugas ${created.fullName} (@${created.username}) dengan role ${created.role}.`,
        ip: getClientIp(req)
      });
      await saveDatabaseUnified(currentDb);
      db = currentDb;
      return { duplicate: false, created };
    });
    if (outcome.duplicate) {
      res.status(409).json({ error: `Username "@${cleanUsername}" sudah digunakan.` });
      return;
    }
    res.status(201).json({ staff: toPublicStaffUser(outcome.created) });
  });
  app2.patch("/api/admin/staff/:id", requireStaffAuth("canManageStaff"), async (req, res) => {
    const session = req.staffSession;
    const staffId = req.params.id;
    const { fullName, role, department, isActive, newPassword } = req.body;
    if (role !== void 0 && !STAFF_ROLE_LIST.includes(role)) {
      res.status(400).json({ error: "Role petugas tidak valid." });
      return;
    }
    if (newPassword !== void 0 && newPassword !== "" && newPassword.length < 8) {
      res.status(400).json({ error: "Kata sandi baru minimal 8 karakter." });
      return;
    }
    const outcome = await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const staffUsers = Array.isArray(currentDb.staffUsers) ? currentDb.staffUsers : [];
      const idx = staffUsers.findIndex((u) => u.id === staffId);
      if (idx === -1) return { status: "not_found" };
      const target = staffUsers[idx];
      const nextRole = role ?? target.role;
      const nextActive = isActive !== void 0 ? Boolean(isActive) : target.isActive;
      if (target.role === "SUPER_ADMIN" && (nextRole !== "SUPER_ADMIN" || !nextActive)) {
        const otherActiveSuperAdmins = staffUsers.filter(
          (u) => u.id !== target.id && u.role === "SUPER_ADMIN" && u.isActive
        ).length;
        if (otherActiveSuperAdmins === 0) {
          return { status: "last_super_admin" };
        }
      }
      const updated = {
        ...target,
        fullName: typeof fullName === "string" && fullName.trim().length >= 2 ? fullName.trim() : target.fullName,
        role: nextRole,
        department: department !== void 0 ? department.trim() || void 0 : target.department,
        isActive: nextActive,
        passwordHash: typeof newPassword === "string" && newPassword.length >= 8 ? hashStaffPassword(newPassword) : target.passwordHash,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      staffUsers[idx] = updated;
      currentDb.staffUsers = staffUsers;
      appendAuditLog(currentDb, {
        actorId: session.staffId,
        actorName: session.fullName,
        actorRole: session.role,
        action: "STAFF_UPDATED",
        targetType: "staff",
        targetId: updated.id,
        details: `Memperbarui petugas @${updated.username}: role=${updated.role}, aktif=${updated.isActive}${newPassword ? ", password direset" : ""}.`,
        ip: getClientIp(req)
      });
      await saveDatabaseUnified(currentDb);
      db = currentDb;
      return { status: "ok", updated };
    });
    if (outcome.status === "not_found") {
      res.status(404).json({ error: "Akun petugas tidak ditemukan." });
      return;
    }
    if (outcome.status === "last_super_admin") {
      res.status(400).json({ error: "Tidak dapat menonaktifkan atau menurunkan role Super Admin terakhir." });
      return;
    }
    res.json({ staff: toPublicStaffUser(outcome.updated) });
  });
  app2.get("/api/admin/audit-logs", requireStaffAuth("canViewAudit"), async (req, res) => {
    const currentDb = await loadDatabaseUnified();
    const actionFilter = typeof req.query.action === "string" ? req.query.action.trim().toUpperCase() : "";
    const ticketIdFilter = typeof req.query.ticketId === "string" ? req.query.ticketId.trim().toLowerCase() : "";
    const actorFilter = typeof req.query.actor === "string" ? req.query.actor.trim().toLowerCase() : "";
    const targetStatusFilter = typeof req.query.targetStatus === "string" ? req.query.targetStatus.trim().toLowerCase() : "";
    const dateFromRaw = typeof req.query.dateFrom === "string" ? req.query.dateFrom.trim() : "";
    const dateToRaw = typeof req.query.dateTo === "string" ? req.query.dateTo.trim() : "";
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
    const dateFromMs = dateFromRaw ? Date.parse(`${dateFromRaw}T00:00:00+07:00`) : NaN;
    const dateToMs = dateToRaw ? Date.parse(`${dateToRaw}T23:59:59.999+07:00`) : NaN;
    let logs = Array.isArray(currentDb.auditLogs) ? currentDb.auditLogs : [];
    if (actionFilter && actionFilter !== "ALL") {
      logs = logs.filter((l) => l.action.toUpperCase() === actionFilter);
    }
    if (ticketIdFilter) {
      logs = logs.filter((l) => {
        const metaReportId = typeof l.metadata?.reportId === "string" ? l.metadata.reportId.toLowerCase() : "";
        const metaRelatedId = typeof l.metadata?.relatedReportId === "string" ? l.metadata.relatedReportId.toLowerCase() : "";
        return (l.targetId || "").toLowerCase().includes(ticketIdFilter) || metaReportId.includes(ticketIdFilter) || metaRelatedId.includes(ticketIdFilter) || l.details.toLowerCase().includes(ticketIdFilter);
      });
    }
    if (actorFilter) {
      logs = logs.filter(
        (l) => l.actorName.toLowerCase().includes(actorFilter) || l.actorId.toLowerCase().includes(actorFilter) || l.actorRole.toLowerCase().includes(actorFilter)
      );
    }
    if (targetStatusFilter && targetStatusFilter !== "all") {
      logs = logs.filter((l) => {
        const statusVal = typeof l.metadata?.toStatus === "string" ? l.metadata.toStatus : typeof l.metadata?.status === "string" ? l.metadata.status : typeof l.metadata?.validationStatus === "string" ? l.metadata.validationStatus : typeof l.metadata?.overallRisk === "string" ? l.metadata.overallRisk : "";
        return statusVal.toLowerCase() === targetStatusFilter || l.details.toLowerCase().includes(targetStatusFilter);
      });
    }
    if (Number.isFinite(dateFromMs)) {
      logs = logs.filter((l) => {
        const ms = Date.parse(l.createdAtIso);
        return Number.isFinite(ms) && ms >= dateFromMs;
      });
    }
    if (Number.isFinite(dateToMs)) {
      logs = logs.filter((l) => {
        const ms = Date.parse(l.createdAtIso);
        return Number.isFinite(ms) && ms <= dateToMs;
      });
    }
    if (search) {
      logs = logs.filter(
        (l) => l.actorName.toLowerCase().includes(search) || l.action.toLowerCase().includes(search) || l.details.toLowerCase().includes(search) || (l.reason || "").toLowerCase().includes(search) || (l.targetId || "").toLowerCase().includes(search)
      );
    }
    res.json({
      logs: logs.slice(0, limit),
      total: logs.length
    });
  });
  app2.get("/api/admin/settings", requireStaffAuth("canManageSettings"), async (_req, res) => {
    const currentDb = await loadDatabaseUnified();
    res.json({
      settings: currentDb.systemSettings || DEFAULT_SYSTEM_SETTINGS,
      storageStatus: getStorageStatusInfo()
    });
  });
  app2.get("/api/admin/preflight", requireStaffAuth("canManageSettings"), async (_req, res) => {
    try {
      const report = await runProductionPreflightCheck({
        dataDir: getDataDir(),
        rootDir: ROOT_DIR
      });
      res.json(report);
    } catch (err) {
      console.error("Preflight check error:", err);
      res.status(500).json({ error: "Gagal menjalankan pemeriksaan kesiapan Production." });
    }
  });
  app2.patch("/api/admin/settings", requireStaffAuth("canManageSettings"), async (req, res) => {
    const session = req.staffSession;
    const body = req.body;
    const updatedSettings = await withDatabaseWriteLock(async () => {
      const currentDb = await loadDatabaseUnified();
      const prev = currentDb.systemSettings || DEFAULT_SYSTEM_SETTINGS;
      const next = {
        serviceAreaName: typeof body.serviceAreaName === "string" && body.serviceAreaName.trim() ? body.serviceAreaName.trim().slice(0, 120) : prev.serviceAreaName,
        autoQuarantineThreshold: typeof body.autoQuarantineThreshold === "number" && body.autoQuarantineThreshold >= 10 && body.autoQuarantineThreshold <= 80 ? Math.round(body.autoQuarantineThreshold) : prev.autoQuarantineThreshold,
        defaultSlaDays: typeof body.defaultSlaDays === "number" && body.defaultSlaDays >= 1 && body.defaultSlaDays <= 30 ? Math.round(body.defaultSlaDays) : prev.defaultSlaDays,
        allowAnonymousContact: typeof body.allowAnonymousContact === "boolean" ? body.allowAnonymousContact : prev.allowAnonymousContact,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        updatedBy: session.fullName
      };
      currentDb.systemSettings = next;
      appendAuditLog(currentDb, {
        actorId: session.staffId,
        actorName: session.fullName,
        actorRole: session.role,
        action: "SETTINGS_UPDATED",
        targetType: "system",
        details: `Memperbarui pengaturan sistem (SLA=${next.defaultSlaDays} hari, ambang karantina=${next.autoQuarantineThreshold}%).`,
        ip: getClientIp(req)
      });
      await saveDatabaseUnified(currentDb);
      db = currentDb;
      return next;
    });
    res.json({
      settings: updatedSettings,
      storageStatus: getStorageStatusInfo()
    });
  });
  app2.post("/api/reports", async (req, res) => {
    try {
      const incoming = req.body;
      if (!incoming || typeof incoming.title !== "string" || !incoming.title.trim() || typeof incoming.locationName !== "string" || !incoming.locationName.trim()) {
        res.status(400).json({ error: "Judul laporan dan lokasi kejadian wajib diisi." });
        return;
      }
      if (incoming.honestyDeclared === false) {
        res.status(400).json({
          error: "Mohon centang pernyataan komitmen kebenaran laporan sebelum mengirim."
        });
        return;
      }
      const rawIdemKey = req.header("idempotency-key") || (typeof incoming.clientSubmissionKey === "string" ? incoming.clientSubmissionKey : "");
      const idempotencyKey = rawIdemKey.trim().slice(0, 128);
      const validCategories = [
        "infrastruktur_fasilitas",
        "lingkungan",
        "pelayanan_publik",
        "ketertiban_keamanan",
        "jalan_rusak",
        "lampu_mati",
        "sampah_menumpuk",
        "drainase_tersumbat",
        "fasilitas_rusak"
      ];
      const validKelurahan = [
        "Ciputat",
        "Cipayung",
        "Serua",
        "Serua Indah",
        "Sawah Baru",
        "Sawah",
        "Jombang"
      ];
      const normalizedCategory = validCategories.includes(
        incoming.category
      ) ? incoming.category : "infrastruktur_fasilitas";
      const normalizedKelurahan = validKelurahan.includes(
        incoming.kelurahan
      ) ? incoming.kelurahan : "Ciputat";
      const normalizedTitle = incoming.title.trim();
      const normalizedLocation = incoming.locationName.trim();
      const normalizedSubtype = typeof incoming.subtype === "string" && incoming.subtype.trim() ? incoming.subtype.trim() : void 0;
      const normalizedDescription = typeof incoming.description === "string" && incoming.description.trim() ? incoming.description.trim() : `Laporan keluhan warga terkait masalah ${normalizedCategory.replace(/_/g, " ")} (${normalizedSubtype || "Umum"}) di wilayah ${normalizedLocation}, Ciputat.`;
      const rawNameInput = typeof incoming.reporterName === "string" ? incoming.reporterName.trim() : "";
      const rawPhoneInput = typeof incoming.reporterPhone === "string" ? incoming.reporterPhone.trim() : "";
      const rawEmailInput = typeof incoming.reporterEmail === "string" ? incoming.reporterEmail.trim() : "";
      const rawEmailGrantInput = typeof incoming.emailVerificationGrant === "string" ? incoming.emailVerificationGrant.trim() : "";
      if (incoming.reporterEmail !== void 0 && typeof incoming.reporterEmail !== "string" || incoming.emailVerificationGrant !== void 0 && typeof incoming.emailVerificationGrant !== "string") {
        res.status(400).json({ error: "Data Email atau bukti verifikasi Email tidak valid." });
        return;
      }
      const explicitMode = incoming.identityMode;
      const normalizedIdentityMode = explicitMode === "identified" || explicitMode === "anonymous_public" || explicitMode === "fully_anonymous" ? explicitMode : incoming.isAnonymous ? rawPhoneInput || isRealReporterName2(rawNameInput) ? "anonymous_public" : "fully_anonymous" : "identified";
      const normalizedIsAnonymous = normalizedIdentityMode === "anonymous_public" || normalizedIdentityMode === "fully_anonymous";
      const effectiveRawName = normalizedIdentityMode === "fully_anonymous" ? "" : rawNameInput;
      const normalizedE164Phone = normalizedIdentityMode === "fully_anonymous" ? null : normalizePhoneToE164(rawPhoneInput);
      const normalizedReporterEmail = normalizedIdentityMode === "fully_anonymous" ? null : normalizeEmailAddress(rawEmailInput);
      if (normalizedIdentityMode !== "fully_anonymous" && rawEmailInput && !normalizedReporterEmail) {
        res.status(400).json({ error: "Format alamat Email pelapor tidak valid." });
        return;
      }
      const emailGrantCheck = rawEmailGrantInput ? verifySignedEmailVerificationGrant(rawEmailGrantInput) : null;
      if (rawEmailGrantInput) {
        const expectedEmailHash = normalizedReporterEmail ? hashNormalizedEmail(normalizedReporterEmail) : null;
        if (!normalizedReporterEmail || !emailGrantCheck?.valid || !emailGrantCheck.challengeId || !emailGrantCheck.recipientHash || !emailGrantCheck.grantTokenHash || typeof emailGrantCheck.expiresAtMs !== "number" || emailGrantCheck.purpose !== "report_submission" || !expectedEmailHash || !timingSafeEmailOtpHashEquals(emailGrantCheck.recipientHash, expectedEmailHash)) {
          res.status(400).json({
            error: "Bukti verifikasi Email tidak valid, tidak sesuai dengan alamat Email, atau sudah kedaluwarsa. Silakan verifikasi ulang."
          });
          return;
        }
      }
      if (normalizedIdentityMode !== "fully_anonymous" && rawPhoneInput && !normalizedE164Phone) {
        res.status(400).json({
          error: "Format nomor telepon tidak valid. Gunakan format Indonesia aktif (misal 0812xxxxxxxx atau +62812xxxxxxxx), atau kosongkan jika tidak ingin mencantumkan kontak."
        });
        return;
      }
      const normalizedReporterName = normalizedIsAnonymous ? "Warga Anonim" : isRealReporterName2(effectiveRawName) ? effectiveRawName : "Warga Ciputat";
      const normalizedReporterPhone = normalizedE164Phone || void 0;
      const whatsappUpdatesConsent = normalizedIdentityMode !== "fully_anonymous" && Boolean(normalizedE164Phone) && incoming.whatsappUpdatesConsent === true;
      const rawLat = Number(incoming.coordinates?.lat);
      const rawLng = Number(incoming.coordinates?.lng);
      if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng) || rawLat < -90 || rawLat > 90 || rawLng < -180 || rawLng > 180) {
        res.status(400).json({ error: "Koordinat lokasi kejadian tidak valid." });
        return;
      }
      const boundaryCheck = validateCiputatCoordinate(rawLat, rawLng);
      if (boundaryCheck.status === "outside") {
        res.status(400).json({
          error: SERVICE_AREA_OUTSIDE_MESSAGE,
          code: "OUTSIDE_SERVICE_AREA",
          boundaryCheck
        });
        return;
      }
      const resolvedKelurahan = boundaryCheck.kelurahan && validKelurahan.includes(boundaryCheck.kelurahan) ? boundaryCheck.kelurahan : normalizedKelurahan;
      const normalizedCoords = { lat: rawLat, lng: rawLng };
      const sanitizePhotoUrl = (rawUrl) => {
        if (typeof rawUrl !== "string") return "";
        const trimmed = rawUrl.trim();
        if (!trimmed) return "";
        if (trimmed.startsWith("/api/media/")) {
          const cleanMediaId = extractMediaIdFromUrl(trimmed);
          return cleanMediaId ? `/api/media/${cleanMediaId}` : "";
        }
        if (trimmed.startsWith("/uploads/") || trimmed.startsWith("/assets/") || /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed) || /^https?:\/\//i.test(trimmed)) {
          return trimmed;
        }
        return "";
      };
      const incomingPhotos = Array.isArray(incoming.photos) ? incoming.photos.slice(0, 5).map((p, idx) => ({
        id: typeof p?.id === "string" && p.id.trim() ? p.id.trim() : `ph-${Date.now()}-${idx + 1}`,
        url: sanitizePhotoUrl(p?.url),
        caption: typeof p?.caption === "string" && p.caption.trim() ? p.caption.trim() : void 0,
        uploadedAt: typeof p?.uploadedAt === "string" && p.uploadedAt.trim() ? p.uploadedAt.trim() : void 0
      })).filter((p) => p.url !== "") : [];
      const incomingPrimaryPhotoUrl = sanitizePhotoUrl(incoming.photoUrl) || incomingPhotos[0]?.url || "";
      const prePersistedInline = await persistInlineReportPhotosUnified(
        {
          photoUrl: incomingPrimaryPhotoUrl,
          photos: incomingPhotos
        },
        {
          prefixSeed: `citizen-${Date.now()}`,
          uploadedBy: "citizen-guest",
          reportId: null
        }
      );
      const cleanupPrePersistedInline = async () => {
        for (const rec of prePersistedInline.createdMediaRecords) {
          await deletePrivateMediaObject(rec, getUploadsDir(), {
            maxRetries: 1,
            retryDelayMs: 50
          }).catch(() => {
          });
        }
      };
      let result;
      try {
        result = await withDatabaseWriteLock(async () => {
          const currentDb = await loadDatabaseUnified();
          const now = /* @__PURE__ */ new Date();
          const nowMs = now.getTime();
          const nowWib = formatWibNow(now);
          const nowIso = now.toISOString();
          if (idempotencyKey) {
            const existingIdem = (currentDb.idempotencyRecords || []).find(
              (rec) => rec.key === idempotencyKey && nowMs - rec.createdAtMs <= IDEMPOTENCY_TTL_MS
            );
            if (existingIdem) {
              const existingReport = currentDb.reports.find((r) => r.id === existingIdem.reportId);
              if (existingReport) {
                const existingNotif = currentDb.notifications.find(
                  (n) => n.reportId === existingReport.id
                );
                return {
                  mode: "idempotent",
                  prepared: existingReport,
                  newNotification: existingNotif || null
                };
              }
            }
          }
          const officialId = await generateUniqueReportIdUnified(currentDb, now);
          if (currentDb.reports.some((r) => r.id === officialId)) {
            return { mode: "conflict", officialId };
          }
          const inlineCreatedById = new Map(
            prePersistedInline.createdMediaRecords.map((rec) => [rec.id, rec])
          );
          const resolvedMediaById = /* @__PURE__ */ new Map();
          const candidateMediaIds = /* @__PURE__ */ new Set();
          const prePrimaryMid = extractMediaIdFromUrl(prePersistedInline.photoUrl);
          if (prePrimaryMid) candidateMediaIds.add(prePrimaryMid);
          for (const p of prePersistedInline.photos) {
            const mid = extractMediaIdFromUrl(p.url);
            if (mid) candidateMediaIds.add(mid);
          }
          for (const mid of candidateMediaIds) {
            let mediaRec = inlineCreatedById.get(mid) || null;
            if (!mediaRec) {
              mediaRec = (currentDb.mediaObjects || []).find((m) => m.id === mid) || null;
              if (!mediaRec && isPostgresDriverEnabled()) {
                const pgCtx = await getMediaAccessContextFromPg(mid);
                mediaRec = pgCtx.record;
              }
            }
            if (!mediaRec) {
              return {
                mode: "invalid_media",
                error: "Foto bukti yang direferensikan tidak ditemukan pada penyimpanan internal server."
              };
            }
            if (mediaRec.kind !== "bukti_pelapor") {
              return {
                mode: "invalid_media",
                error: "Media foto yang dilampirkan tidak sesuai untuk bukti laporan warga."
              };
            }
            if (mediaRec.validationStatus === "invalid") {
              return {
                mode: "invalid_media",
                error: "Foto bukti tidak lolos pemeriksaan teknis dan tidak dapat digunakan."
              };
            }
            if (mediaRec.reportId && mediaRec.reportId !== officialId) {
              return {
                mode: "invalid_media",
                error: "Foto bukti ini sudah terhubung ke laporan lain dan tidak dapat digunakan ulang."
              };
            }
            resolvedMediaById.set(mid, mediaRec);
          }
          const contactVerificationStatus = normalizedReporterPhone ? "unverified" : "none";
          const contactVerifiedAt = void 0;
          let reporterEmailVerifiedAt;
          if (emailGrantCheck) {
            const emailChallenge = await getEmailOtpChallenge(
              emailGrantCheck.challengeId,
              emailGrantCheck.recipientHash
            );
            if (!emailChallenge || emailChallenge.purpose !== "report_submission" || !emailChallenge.verifiedAt || emailChallenge.consumedAt || !emailChallenge.grantTokenHash || typeof emailChallenge.grantExpiresAtMs !== "number" || emailChallenge.grantExpiresAtMs <= nowMs || emailChallenge.grantExpiresAtMs !== emailGrantCheck.expiresAtMs || emailChallenge.verifiedAt !== emailGrantCheck.verifiedAt || !timingSafeEmailOtpHashEquals(
              emailChallenge.grantTokenHash,
              emailGrantCheck.grantTokenHash
            )) {
              return {
                mode: "invalid_grant",
                error: "Bukti verifikasi Email sudah digunakan, tidak ditemukan, atau kedaluwarsa. Silakan minta kode verifikasi baru."
              };
            }
            const expectedEmailState = {
              attempts: emailChallenge.attempts,
              verifiedAt: emailChallenge.verifiedAt,
              consumedAt: emailChallenge.consumedAt,
              grantTokenHash: emailChallenge.grantTokenHash
            };
            const consumedEmailChallenge = {
              ...emailChallenge,
              consumedAt: nowIso
            };
            const emailGrantConsumed = await updateEmailOtpChallenge(
              consumedEmailChallenge,
              expectedEmailState
            );
            if (!emailGrantConsumed) {
              return {
                mode: "invalid_grant",
                error: "Bukti verifikasi Email sedang digunakan atau sudah tidak berlaku. Silakan verifikasi ulang."
              };
            }
            reporterEmailVerifiedAt = emailChallenge.verifiedAt;
          }
          const linkedReporterId = await resolveOrCreateCitizenReporterUnified(currentDb, {
            rawName: effectiveRawName,
            rawPhone: normalizedReporterPhone,
            isAnonymous: normalizedIsAnonymous,
            identityMode: normalizedIdentityMode,
            contactVerificationStatus,
            phoneVerifiedAt: contactVerifiedAt,
            nowIso,
            nowDate: now
          });
          const rawTrackingToken = generateSecretTrackingToken();
          const trackingTokenHash = hashSecretToken(rawTrackingToken);
          const createdAtValue = nowWib;
          const encryptedReportPhone = normalizedReporterPhone ? encryptContactPhone(normalizedReporterPhone) : void 0;
          const encryptedReporterEmail = normalizedReporterEmail ? encryptContactEmail(normalizedReporterEmail) : void 0;
          const enrichPhotoValidation = (photo) => {
            const mid = extractMediaIdFromUrl(photo.url);
            const mediaRec = mid ? resolvedMediaById.get(mid) : void 0;
            const validationSummary = photo.validationSummary ?? mediaRec?.validationSummary;
            const validationStatus = photo.validationStatus ?? validationSummary?.status ?? mediaRec?.validationStatus;
            return {
              ...photo,
              validationStatus,
              validationSummary
            };
          };
          const finalPhotos = prePersistedInline.photos.length > 0 ? prePersistedInline.photos.map(
            (p, idx) => enrichPhotoValidation({
              ...p,
              id: p.id || `ph-${officialId}-${idx + 1}`,
              uploadedAt: p.uploadedAt || createdAtValue
            })
          ) : prePersistedInline.photoUrl ? [
            enrichPhotoValidation({
              id: `ph-${officialId}-1`,
              url: prePersistedInline.photoUrl,
              uploadedAt: createdAtValue
            })
          ] : [];
          const photoValidationSummary = aggregateReportPhotoValidationSummary([
            prePersistedInline.photoValidationSummary,
            ...finalPhotos.map((p) => p.validationSummary)
          ]);
          const withPersistedPhotos = {
            id: officialId,
            title: normalizedTitle,
            description: normalizedDescription,
            category: normalizedCategory,
            subtype: normalizedSubtype,
            status: "diterima",
            kelurahan: resolvedKelurahan,
            locationName: normalizedLocation,
            coordinates: normalizedCoords,
            reporterName: normalizedReporterName,
            reporterPhone: encryptedReportPhone,
            reporterId: linkedReporterId,
            isAnonymous: normalizedIsAnonymous,
            identityMode: normalizedIdentityMode,
            contactVerificationStatus,
            contactVerifiedAt,
            whatsappUpdatesConsent,
            whatsappUpdatesConsentAt: whatsappUpdatesConsent ? nowIso : void 0,
            submissionSource: "portal_warga_web",
            hasTrackingToken: true,
            photoUrl: prePersistedInline.photoUrl || finalPhotos[0]?.url || "",
            photos: finalPhotos,
            photoValidationSummary,
            createdAt: createdAtValue,
            createdAtIso: nowIso,
            updatedAt: nowWib,
            upvotes: 1,
            timeline: []
          };
          const duplicateAnalysis = analyzeReportDuplicates({
            reportId: officialId,
            title: normalizedTitle,
            description: normalizedDescription,
            category: normalizedCategory,
            subtype: normalizedSubtype,
            locationName: normalizedLocation,
            coordinates: normalizedCoords,
            submittedAtIso: nowIso,
            existingReports: currentDb.reports
          });
          const serverVerification = verifyReportAuthenticity({
            title: normalizedTitle,
            description: normalizedDescription,
            category: normalizedCategory,
            kelurahan: resolvedKelurahan,
            coordinates: normalizedCoords,
            photoUrl: withPersistedPhotos.photoUrl,
            photoValidationStatus: photoValidationSummary?.status,
            reporterPhone: normalizedReporterPhone,
            reporterEmailVerified: Boolean(reporterEmailVerifiedAt),
            isAnonymous: normalizedIsAnonymous,
            existingReports: currentDb.reports,
            duplicateAnalysis
          });
          const isFlagged = serverVerification.isSuspectedFake;
          const initialStatus = isFlagged ? "ditolak" : "diterima";
          const baseTimeline = [
            {
              id: `t-init-${Date.now()}`,
              status: initialStatus,
              title: isFlagged ? "Laporan Ditolak (Karantina Audit)" : "Laporan Diterima",
              description: isFlagged ? "Laporan dikarantina untuk pemeriksaan petugas karena indikasi ketidaksesuaian data." : `Laporan Anda telah berhasil masuk ke basis data CIGAP dengan tiket resmi #${officialId}.`,
              timestamp: createdAtValue,
              createdAtIso: nowIso,
              actor: "Sistem Portal CIGAP"
            }
          ];
          const internalAuditNote = isFlagged ? `PERINGATAN SISTEM: Terdeteksi skor validitas rendah (${serverVerification.trustScore}%). Laporan dikarantina untuk audit posko. Alasan: ${serverVerification.reasons.join("; ")}` : `Laporan baru diterima dari kanal warga. Pemeriksaan awal sistem (Skor Indikator: ${serverVerification.trustScore}%, Verdict: ${serverVerification.verdict}).`;
          const cleanPublicAdminNote = isFlagged ? "Laporan tidak memenuhi ketentuan verifikasi dan sedang dalam pemeriksaan petugas." : "Laporan baru telah diterima dari kanal warga dan sedang menunggu verifikasi petugas.";
          const prepared = {
            ...withPersistedPhotos,
            trackingTokenHash,
            reporterEmail: encryptedReporterEmail,
            reporterEmailVerifiedAt,
            status: initialStatus,
            urgency: void 0,
            priorityUpdatedAt: void 0,
            priorityAssignedBy: void 0,
            priorityHistory: void 0,
            assignedDepartment: isFlagged ? "Tim Audit Anti-Fraud Posko CIGAP" : "Posko Pelayanan Cepat Tanggap Ciputat",
            officerName: void 0,
            resolvedPhotoUrl: void 0,
            estimatedCompletion: isFlagged ? "Dibatalkan (Karantina Audit)" : void 0,
            rejectionReason: isFlagged ? serverVerification.reasons.join("; ") : void 0,
            publicStatusNote: cleanPublicAdminNote,
            adminNotes: cleanPublicAdminNote,
            internalNotes: internalAuditNote,
            verification: serverVerification,
            duplicateAnalysis,
            reportRelation: {
              relationRole: null,
              primaryReportId: null,
              supportingReportIds: [],
              relationStatus: "none"
            },
            supportingReportCount: 0,
            primaryReportId: null,
            timeline: baseTimeline
          };
          if (currentDb.reports.some((r) => r.id === prepared.id)) {
            return { mode: "conflict", officialId: prepared.id };
          }
          const notifMeta = buildStatusNotificationMessage(
            prepared.status,
            prepared.assignedDepartment,
            isFlagged ? buildSafePublicRejectionSummary(prepared) : void 0,
            false
          );
          const newNotification = {
            id: `notif-${Date.now()}-${crypto8.randomUUID().slice(0, 5)}`,
            reportId: prepared.id,
            reportTitle: prepared.title,
            status: prepared.status,
            title: notifMeta.title,
            message: notifMeta.message,
            timestamp: nowWib,
            createdAtIso: nowIso,
            isRead: false,
            type: notifMeta.type
          };
          currentDb.reports = [prepared, ...currentDb.reports];
          currentDb.notifications = [newNotification, ...currentDb.notifications];
          if (prePersistedInline.createdMediaRecords.length > 0) {
            const existingMedia = Array.isArray(currentDb.mediaObjects) ? [...currentDb.mediaObjects] : [];
            const existingIds = new Set(existingMedia.map((m) => m.id));
            for (const rec of prePersistedInline.createdMediaRecords) {
              const linkedRec = {
                ...rec,
                reportId: prepared.id,
                accessTokenHash: null
              };
              if (!existingIds.has(linkedRec.id)) {
                existingMedia.push(linkedRec);
                existingIds.add(linkedRec.id);
              }
            }
            currentDb.mediaObjects = existingMedia;
          }
          const linkedMediaIds = /* @__PURE__ */ new Set();
          const primaryMid = extractMediaIdFromUrl(prepared.photoUrl);
          if (primaryMid) linkedMediaIds.add(primaryMid);
          for (const p of prepared.photos || []) {
            const mid = extractMediaIdFromUrl(p.url);
            if (mid) linkedMediaIds.add(mid);
          }
          if (linkedMediaIds.size > 0) {
            currentDb.mediaObjects = (currentDb.mediaObjects || []).map(
              (m) => linkedMediaIds.has(m.id) ? { ...m, reportId: prepared.id, accessTokenHash: null } : m
            );
          }
          appendAuditLog(currentDb, {
            actorId: "citizen-portal",
            actorName: normalizedIsAnonymous ? "Warga Anonim" : "Portal Warga CiGap",
            actorRole: "SYSTEM",
            action: "REPORT_CREATED",
            targetType: "report",
            targetId: prepared.id,
            details: `Laporan #${prepared.id} berhasil dibuat (${prepared.category}, Kel. ${prepared.kelurahan}, status awal: ${prepared.status}).`,
            reason: isFlagged ? "Laporan masuk karantina audit awal" : "Pengaduan warga diterima sistem",
            metadata: {
              reportId: prepared.id,
              category: prepared.category,
              kelurahan: prepared.kelurahan,
              status: prepared.status,
              identityMode: normalizedIdentityMode,
              photoCount: finalPhotos.length
            },
            ip: getClientIp(req)
          });
          appendAuditLog(currentDb, {
            actorId: "system-ticketing",
            actorName: "Sistem Tiket CiGap",
            actorRole: "SYSTEM",
            action: "TICKET_ISSUED",
            targetType: "report",
            targetId: prepared.id,
            details: `Nomor tiket resmi ${prepared.id} dan token pelacakan privat diterbitkan.`,
            metadata: {
              reportId: prepared.id,
              hasTrackingToken: true,
              status: prepared.status
            },
            ip: getClientIp(req)
          });
          const loggedMediaAuditIds = /* @__PURE__ */ new Set();
          for (const photo of finalPhotos) {
            const mid = extractMediaIdFromUrl(photo.url);
            if (mid && loggedMediaAuditIds.has(mid)) continue;
            if (mid) loggedMediaAuditIds.add(mid);
            if (!photo.validationSummary) continue;
            const photoAuditAction = photo.validationSummary.status === "needs_review" ? "PHOTO_VALIDATION_NEEDS_REVIEW" : "PHOTO_VALIDATION_PASSED";
            appendAuditLog(currentDb, {
              actorId: "system-media-validator",
              actorName: "Validator Teknis Foto CiGap",
              actorRole: "SYSTEM",
              action: photoAuditAction,
              targetType: "media",
              targetId: mid || prepared.id,
              details: `Pemeriksaan foto bukti untuk laporan #${prepared.id}: ${photo.validationSummary.status}.`,
              reason: photo.validationSummary.userMessage,
              metadata: {
                reportId: prepared.id,
                mediaId: mid,
                validationStatus: photo.validationSummary.status,
                detectedMime: photo.validationSummary.detectedMime ?? null,
                width: photo.validationSummary.width ?? null,
                height: photo.validationSummary.height ?? null,
                sizeBytes: photo.validationSummary.sizeBytes ?? null,
                exifStatus: photo.validationSummary.exifStatus ?? "absent"
              },
              ip: getClientIp(req)
            });
          }
          if (duplicateAnalysis.candidates.length > 0) {
            appendAuditLog(currentDb, {
              actorId: "system-duplicate-detector",
              actorName: "Detektor Laporan Serupa CiGap",
              actorRole: "SYSTEM",
              action: "DUPLICATE_CANDIDATES_DETECTED",
              targetType: "relation",
              targetId: prepared.id,
              details: `Ditemukan ${duplicateAnalysis.candidates.length} kandidat laporan serupa untuk #${prepared.id} (risiko: ${duplicateAnalysis.overallRisk}, skor tertinggi: ${duplicateAnalysis.topScore}/100).`,
              reason: "Pemeriksaan kemiripan spasial 250m & konten untuk tinjauan petugas",
              metadata: {
                reportId: prepared.id,
                overallRisk: duplicateAnalysis.overallRisk,
                topScore: duplicateAnalysis.topScore,
                candidateCount: duplicateAnalysis.candidates.length,
                candidateIds: duplicateAnalysis.candidates.map((c) => c.candidateReportId)
              },
              ip: getClientIp(req)
            });
          }
          if (idempotencyKey) {
            currentDb.idempotencyRecords = [
              ...currentDb.idempotencyRecords || [],
              { key: idempotencyKey, reportId: prepared.id, createdAtMs: nowMs }
            ];
          }
          await saveDatabaseUnified(currentDb);
          db = currentDb;
          return {
            mode: "created",
            prepared,
            newNotification,
            rawTrackingToken
          };
        });
      } catch (txErr) {
        await cleanupPrePersistedInline();
        throw txErr;
      }
      if (result.mode === "invalid_grant") {
        await cleanupPrePersistedInline();
        res.status(400).json({ error: result.error });
        return;
      }
      if (result.mode === "invalid_media") {
        await cleanupPrePersistedInline();
        res.status(400).json({ error: result.error });
        return;
      }
      if (result.mode === "conflict") {
        await cleanupPrePersistedInline();
        res.status(409).json({
          error: `Konflik ID laporan #${result.officialId} terdeteksi. Silakan kirim ulang laporan Anda.`
        });
        return;
      }
      if (result.mode === "idempotent") {
        await cleanupPrePersistedInline();
        res.status(200).json({
          report: sanitizeTrackingReport(result.prepared),
          notification: result.newNotification,
          idempotentReplay: true
        });
        return;
      }
      if (!isReportQuarantinedOrRejected(result.prepared)) {
        const publicReport = sanitizePublicReport(result.prepared);
        broadcastEvent("report_created", {
          report: publicReport,
          notification: result.newNotification
        });
      }
      res.status(201).json({
        report: sanitizeTrackingReport(result.prepared),
        notification: result.newNotification,
        trackingToken: result.rawTrackingToken
      });
    } catch (err) {
      if (err instanceof InlineMediaStorageError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error("Create report error:", err);
      res.status(500).json({ error: "Gagal menyimpan laporan baru ke basis data." });
    }
  });
  app2.patch("/api/reports/:id/status", requireStaffAuth("canViewDashboard"), async (req, res) => {
    try {
      const session = req.staffSession;
      const reportId = req.params.id;
      const {
        status,
        publicStatusNote,
        adminNote,
        internalNote,
        assignedDepartment,
        assignedStaffId,
        officerName,
        resolvedPhotoUrl,
        estimatedCompletionDate,
        isDelayed,
        delayReason,
        rejectionReason,
        urgency,
        priorityReason
      } = req.body;
      const validStatuses = [
        "diterima",
        "diverifikasi",
        "dalam_peninjauan",
        "diteruskan_ke_dinas",
        "tindak_lanjut",
        "menunggu_tindak_lanjut",
        "selesai",
        "ditolak"
      ];
      if (!status || !validStatuses.includes(status)) {
        res.status(400).json({ error: "Status laporan tidak valid." });
        return;
      }
      if (session.role === "VERIFIKATOR") {
        const allowedForVerifikator = ["diverifikasi", "dalam_peninjauan", "ditolak"];
        if (!allowedForVerifikator.includes(status)) {
          res.status(403).json({
            error: "Verifikator hanya diizinkan melakukan verifikasi, peninjauan, atau karantina/penolakan laporan."
          });
          return;
        }
        if (assignedStaffId !== void 0 || urgency !== void 0) {
          res.status(403).json({
            error: "Verifikator tidak memiliki izin untuk mengubah penugasan petugas lapangan atau prioritas."
          });
          return;
        }
      } else if (session.role === "PETUGAS_LAPANGAN") {
        const allowedForField = [
          "tindak_lanjut",
          "menunggu_tindak_lanjut",
          "selesai"
        ];
        if (!allowedForField.includes(status)) {
          res.status(403).json({
            error: "Petugas lapangan hanya dapat memperbarui progres penanganan (Dalam Penanganan, Menunggu Tindak Lanjut, atau Selesai)."
          });
          return;
        }
        if (assignedDepartment !== void 0 || assignedStaffId !== void 0 || urgency !== void 0) {
          res.status(403).json({
            error: "Petugas lapangan tidak memiliki izin untuk mengubah disposisi dinas, penugasan, atau prioritas."
          });
          return;
        }
      }
      if (resolvedPhotoUrl !== void 0 && !hasStaffPermission(session.role, "canUploadFieldPhoto")) {
        res.status(403).json({
          error: "Peran Anda tidak memiliki izin untuk mengunggah atau mengubah foto hasil penanganan."
        });
        return;
      }
      const trimmedIncomingResolvedPhoto = typeof resolvedPhotoUrl === "string" ? resolvedPhotoUrl.trim() : void 0;
      const requestAllowedOrigins = getAllowedOrigins(req);
      let validatedIncomingResolvedPhoto;
      if (trimmedIncomingResolvedPhoto && !trimmedIncomingResolvedPhoto.startsWith("data:image/")) {
        const sanitized = sanitizePublicPhotoUrl(trimmedIncomingResolvedPhoto, {
          allowedOrigins: requestAllowedOrigins
        });
        if (!sanitized) {
          res.status(400).json({
            error: "URL foto hasil penyelesaian tidak valid. Unggah foto melalui form resmi atau gunakan aset internal CiGap."
          });
          return;
        }
        validatedIncomingResolvedPhoto = sanitized;
      }
      let prePersistedResolvedPhoto = null;
      if (trimmedIncomingResolvedPhoto && trimmedIncomingResolvedPhoto.startsWith("data:image/")) {
        prePersistedResolvedPhoto = await persistInlineDataUrlUnified(trimmedIncomingResolvedPhoto, {
          prefix: `resolved-${reportId}`,
          kind: "hasil_penanganan",
          uploadedBy: session.staffId || "staff",
          reportId
        });
      }
      const cleanupResolvedMedia = async () => {
        if (prePersistedResolvedPhoto?.mediaRecord) {
          await deletePrivateMediaObject(prePersistedResolvedPhoto.mediaRecord, getUploadsDir(), {
            maxRetries: 1,
            retryDelayMs: 50
          }).catch(() => {
          });
        }
      };
      let outcome;
      try {
        outcome = await withDatabaseWriteLock(async () => {
          const currentDb = await loadDatabaseUnified();
          const idx = currentDb.reports.findIndex((r) => r.id === reportId);
          if (idx === -1) {
            return { status: "not_found" };
          }
          const existing = currentDb.reports[idx];
          if (hasStaffPermission(session.role, "onlyAssignedReports") && !isReportAssignedToStaff(existing, session)) {
            return { status: "forbidden_unassigned" };
          }
          const now = /* @__PURE__ */ new Date();
          const nowWib = formatWibNow(now);
          const nowIso = now.toISOString();
          let finalResolvedPhoto;
          if (prePersistedResolvedPhoto) {
            finalResolvedPhoto = `/api/media/${prePersistedResolvedPhoto.mediaRecord.id}`;
          } else if (validatedIncomingResolvedPhoto) {
            finalResolvedPhoto = validatedIncomingResolvedPhoto;
          } else if (trimmedIncomingResolvedPhoto === "") {
            finalResolvedPhoto = void 0;
          } else {
            finalResolvedPhoto = existing.resolvedPhotoUrl;
          }
          if (prePersistedResolvedPhoto) {
            const existingMedia = Array.isArray(currentDb.mediaObjects) ? [...currentDb.mediaObjects] : [];
            if (!existingMedia.some((m) => m.id === prePersistedResolvedPhoto.mediaRecord.id)) {
              existingMedia.push({
                ...prePersistedResolvedPhoto.mediaRecord,
                reportId,
                accessTokenHash: null
              });
            } else {
              for (let mi = 0; mi < existingMedia.length; mi += 1) {
                if (existingMedia[mi].id === prePersistedResolvedPhoto.mediaRecord.id) {
                  existingMedia[mi] = { ...existingMedia[mi], reportId, accessTokenHash: null };
                }
              }
            }
            currentDb.mediaObjects = existingMedia;
          } else if (validatedIncomingResolvedPhoto && validatedIncomingResolvedPhoto.startsWith("/api/media/")) {
            const cleanMediaId = extractMediaIdFromUrl(validatedIncomingResolvedPhoto);
            if (!cleanMediaId) {
              return { status: "invalid_media" };
            }
            let mediaRecord = (currentDb.mediaObjects || []).find((m) => m.id === cleanMediaId) || null;
            if (!mediaRecord && isPostgresDriverEnabled()) {
              const pgCtx = await getMediaAccessContextFromPg(cleanMediaId);
              mediaRecord = pgCtx.record;
            }
            if (!mediaRecord) {
              return { status: "invalid_media" };
            }
            if (mediaRecord.reportId && mediaRecord.reportId !== reportId) {
              return { status: "forbidden_media_cross_report" };
            }
            if (hasStaffPermission(session.role, "onlyAssignedReports") && !mediaRecord.reportId && mediaRecord.uploadedBy && mediaRecord.uploadedBy !== session.staffId) {
              return { status: "forbidden_media_cross_report" };
            }
            finalResolvedPhoto = `/api/media/${cleanMediaId}`;
            const nextMediaList = Array.isArray(currentDb.mediaObjects) ? [...currentDb.mediaObjects] : [];
            const existingIdx = nextMediaList.findIndex((m) => m.id === cleanMediaId);
            const linkedRecord = {
              ...mediaRecord,
              reportId,
              accessTokenHash: null
            };
            if (existingIdx >= 0) {
              nextMediaList[existingIdx] = linkedRecord;
            } else {
              nextMediaList.push(linkedRecord);
            }
            currentDb.mediaObjects = nextMediaList;
          }
          let nextAssignedStaffId = existing.assignedStaffId;
          let nextAssignedStaffName = existing.assignedStaffName;
          let nextOfficerName = officerName !== void 0 ? officerName.trim() || void 0 : existing.officerName;
          if (assignedStaffId !== void 0 && hasStaffPermission(session.role, "canAssignDept")) {
            if (!assignedStaffId) {
              nextAssignedStaffId = void 0;
              nextAssignedStaffName = void 0;
            } else {
              const staffTarget = (currentDb.staffUsers || []).find(
                (u) => u.id === assignedStaffId && u.isActive
              );
              if (!staffTarget) {
                return { status: "invalid_assignee" };
              }
              nextAssignedStaffId = staffTarget.id;
              nextAssignedStaffName = staffTarget.fullName;
              if (!nextOfficerName) {
                nextOfficerName = staffTarget.fullName;
              }
            }
          }
          const nextAssignedDept = hasStaffPermission(session.role, "canAssignDept") && assignedDepartment ? assignedDepartment : existing.assignedDepartment;
          const statusInfo = STATUS_LABELS[status];
          const defaultDescription = status === "diteruskan_ke_dinas" ? `Laporan telah diteruskan kepada ${nextAssignedDept || "dinas terkait"} untuk ditindaklanjuti.` : status === "ditolak" ? "Laporan tidak dapat diproses lebih lanjut setelah pemeriksaan petugas." : statusInfo?.description || `Status diperbarui menjadi ${statusInfo?.label || status}.`;
          const requestedPublicNote = typeof publicStatusNote === "string" && publicStatusNote.trim() ? publicStatusNote.trim() : typeof adminNote === "string" && adminNote.trim() ? adminNote.trim() : "";
          const noteText = requestedPublicNote || defaultDescription;
          const actorLabel = `${session.fullName} (${session.department || nextAssignedDept || "Posko CiGap"})`;
          const newStep = {
            id: `t-${Date.now()}-${crypto8.randomUUID().slice(0, 5)}`,
            status,
            title: statusInfo?.label || status,
            description: noteText,
            timestamp: nowWib,
            createdAtIso: nowIso,
            actor: actorLabel,
            photoUrl: finalResolvedPhoto && status === "selesai" ? finalResolvedPhoto : void 0
          };
          const validUrgencies = ["rendah", "sedang", "tinggi", "darurat"];
          const hasPriorityPayload = urgency !== void 0 && hasStaffPermission(session.role, "canSetPriority");
          const normalizedNextUrgency = urgency === null || urgency === "" ? void 0 : validUrgencies.includes(urgency) ? urgency : existing.urgency;
          const priorityChanged = hasPriorityPayload && normalizedNextUrgency !== existing.urgency;
          const nextPriorityHistory = Array.isArray(existing.priorityHistory) ? [...existing.priorityHistory] : [];
          if (priorityChanged) {
            nextPriorityHistory.push({
              id: `prio-${Date.now()}-${crypto8.randomUUID().slice(0, 5)}`,
              previousPriority: existing.urgency,
              newPriority: normalizedNextUrgency,
              reason: priorityReason?.trim() || void 0,
              actor: actorLabel,
              timestamp: nowWib,
              createdAtIso: nowIso
            });
          }
          const estimateChanged = Boolean(estimatedCompletionDate) && estimatedCompletionDate !== existing.estimatedCompletionDate;
          const delayTriggered = Boolean(isDelayed) || estimateChanged && Boolean(existing.estimatedCompletionDate);
          const nextInternalNotes = typeof internalNote === "string" && internalNote.trim() ? `${existing.internalNotes ? `${existing.internalNotes}
` : ""}[${nowWib} - ${session.fullName}]: ${internalNote.trim()}` : existing.internalNotes;
          let updated = {
            ...existing,
            status,
            urgency: hasPriorityPayload ? normalizedNextUrgency : existing.urgency,
            priorityUpdatedAt: priorityChanged ? nowWib : existing.priorityUpdatedAt,
            priorityAssignedBy: priorityChanged ? actorLabel : existing.priorityAssignedBy,
            priorityHistory: nextPriorityHistory.length > 0 ? nextPriorityHistory : existing.priorityHistory,
            publicStatusNote: noteText,
            adminNotes: noteText,
            internalNotes: nextInternalNotes,
            assignedDepartment: nextAssignedDept,
            assignedStaffId: nextAssignedStaffId,
            assignedStaffName: nextAssignedStaffName,
            officerName: nextOfficerName,
            resolvedPhotoUrl: finalResolvedPhoto,
            estimatedCompletionDate: estimatedCompletionDate !== void 0 ? estimatedCompletionDate || void 0 : existing.estimatedCompletionDate,
            estimatedUpdatedAt: estimatedCompletionDate !== void 0 || delayTriggered ? nowWib : existing.estimatedUpdatedAt,
            isDelayed: isDelayed !== void 0 ? isDelayed : existing.isDelayed,
            delayReason: delayReason !== void 0 ? delayReason.trim() || void 0 : existing.delayReason,
            rejectionReason: status === "ditolak" ? rejectionReason?.trim() || noteText : existing.rejectionReason,
            verification: existing.verification ? {
              ...existing.verification,
              reviewedByAdmin: status === "diverifikasi" || status === "dalam_peninjauan" || status === "ditolak" ? true : existing.verification.reviewedByAdmin,
              fraudAction: status === "ditolak" ? "ditolak_hoaks" : status === "diverifikasi" || status === "dalam_peninjauan" ? "lolos" : existing.verification.fraudAction
            } : existing.verification,
            updatedAt: nowWib,
            timeline: [...existing.timeline, newStep]
          };
          currentDb.reports[idx] = updated;
          if (status === "ditolak" || isReportQuarantinedOrRejected(updated)) {
            currentDb.mediaObjects = (currentDb.mediaObjects || []).map(
              (m) => m.reportId === updated.id || isMediaIdReferencedOnReport(updated, m.id) ? { ...m, accessTokenHash: null } : m
            );
            const hadActiveRelation = Boolean(updated.primaryReportId) || (updated.reportRelation?.supportingReportIds?.length ?? 0) > 0 || updated.reportRelation?.relationStatus === "confirmed_supporting" || updated.reportRelation?.relationStatus === "related_pending";
            if (hadActiveRelation) {
              currentDb.reports = currentDb.reports.map((rep) => {
                if (rep.id === updated.id) {
                  return {
                    ...rep,
                    primaryReportId: null,
                    supportingReportCount: 0,
                    reportRelation: {
                      relationRole: null,
                      primaryReportId: null,
                      supportingReportIds: [],
                      relationStatus: "none",
                      relationUpdatedAt: nowIso,
                      relationUpdatedBy: session.fullName,
                      relationReason: "Relasi dinonaktifkan karena laporan berstatus ditolak"
                    },
                    duplicateAnalysis: rep.duplicateAnalysis ? {
                      ...rep.duplicateAnalysis,
                      candidates: rep.duplicateAnalysis.candidates.map(
                        (c) => c.reviewStatus === "confirmed_related" ? {
                          ...c,
                          reviewStatus: "unlinked",
                          reviewedBy: session.fullName,
                          reviewedAt: nowIso
                        } : c
                      )
                    } : rep.duplicateAnalysis
                  };
                }
                const rel = rep.reportRelation;
                const pointsToRejected = rep.primaryReportId === updated.id || rel?.primaryReportId === updated.id;
                const listsRejectedChild = Boolean(rel?.supportingReportIds?.includes(updated.id));
                const hasPendingCand = Boolean(
                  rep.duplicateAnalysis?.candidates?.some(
                    (c) => c.candidateReportId === updated.id && c.reviewStatus === "confirmed_related"
                  )
                );
                if (!pointsToRejected && !listsRejectedChild && !hasPendingCand) {
                  return rep;
                }
                const nextSupporting = (rel?.supportingReportIds || []).filter(
                  (id) => id !== updated.id
                );
                const nextPrimary = pointsToRejected ? null : rep.primaryReportId ?? rel?.primaryReportId ?? null;
                let nextRel = rel || {
                  relationRole: null,
                  primaryReportId: null,
                  supportingReportIds: [],
                  relationStatus: "none"
                };
                if (nextSupporting.length > 0) {
                  nextRel = {
                    relationRole: "primary",
                    primaryReportId: null,
                    supportingReportIds: nextSupporting,
                    relationStatus: "confirmed_supporting",
                    relationUpdatedAt: nowIso,
                    relationUpdatedBy: session.fullName,
                    relationReason: rel?.relationReason
                  };
                } else if (nextPrimary) {
                  nextRel = {
                    relationRole: "supporting",
                    primaryReportId: nextPrimary,
                    supportingReportIds: [],
                    relationStatus: "confirmed_supporting",
                    relationUpdatedAt: nowIso,
                    relationUpdatedBy: session.fullName,
                    relationReason: rel?.relationReason
                  };
                } else {
                  nextRel = {
                    relationRole: null,
                    primaryReportId: null,
                    supportingReportIds: [],
                    relationStatus: "none",
                    relationUpdatedAt: nowIso,
                    relationUpdatedBy: session.fullName,
                    relationReason: "Relasi dinonaktifkan karena laporan terkait ditolak"
                  };
                }
                return {
                  ...rep,
                  primaryReportId: nextPrimary,
                  supportingReportCount: nextSupporting.length,
                  reportRelation: nextRel,
                  duplicateAnalysis: rep.duplicateAnalysis ? {
                    ...rep.duplicateAnalysis,
                    candidates: rep.duplicateAnalysis.candidates.map(
                      (c) => c.candidateReportId === updated.id && c.reviewStatus === "confirmed_related" ? {
                        ...c,
                        reviewStatus: "unlinked",
                        reviewedBy: session.fullName,
                        reviewedAt: nowIso
                      } : c
                    )
                  } : rep.duplicateAnalysis
                };
              });
              updated = currentDb.reports[idx];
            }
          }
          const notifMeta = buildStatusNotificationMessage(
            status,
            updated.assignedDepartment,
            status === "ditolak" ? buildSafePublicRejectionSummary(updated) : void 0,
            delayTriggered && status === existing.status
          );
          const createdNotifications = [];
          const mainNotif = {
            id: `notif-${Date.now()}-${crypto8.randomUUID().slice(0, 5)}`,
            reportId: updated.id,
            reportTitle: updated.title,
            status: updated.status,
            title: notifMeta.title,
            message: notifMeta.message,
            timestamp: nowWib,
            createdAtIso: nowIso,
            isRead: false,
            type: notifMeta.type
          };
          createdNotifications.push(mainNotif);
          if (delayTriggered && status !== existing.status) {
            createdNotifications.push({
              id: `notif-delay-${Date.now()}-${crypto8.randomUUID().slice(0, 5)}`,
              reportId: updated.id,
              reportTitle: updated.title,
              status: updated.status,
              title: "Pembaruan Estimasi Penanganan",
              message: "Penanganan membutuhkan waktu tambahan. Estimasi penyelesaian telah diperbarui.",
              timestamp: nowWib,
              createdAtIso: nowIso,
              isRead: false,
              type: "delay"
            });
          }
          currentDb.notifications = [...createdNotifications, ...currentDb.notifications];
          const isVerificationDecision = status === "diverifikasi" || status === "dalam_peninjauan" || status === "ditolak" || existing.status === "diterima" && status !== existing.status;
          if (isVerificationDecision) {
            appendAuditLog(currentDb, {
              actorId: session.staffId,
              actorName: session.fullName,
              actorRole: session.role,
              action: "OFFICER_VERIFICATION_DECISION",
              targetType: "report",
              targetId: updated.id,
              details: `Keputusan verifikasi petugas pada #${updated.id}: status=${updated.status}${updated.verification?.fraudAction ? ` (${updated.verification.fraudAction})` : ""}.`,
              reason: rejectionReason?.trim() || noteText,
              metadata: {
                reportId: updated.id,
                fromStatus: existing.status,
                toStatus: updated.status,
                fraudAction: updated.verification?.fraudAction ?? null
              },
              ip: getClientIp(req)
            });
          }
          appendAuditLog(currentDb, {
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: "REPORT_STATUS_UPDATED",
            targetType: "report",
            targetId: updated.id,
            details: `Memperbarui laporan #${updated.id}: ${existing.status} -> ${updated.status}${updated.assignedStaffName ? ` (Petugas: ${updated.assignedStaffName})` : ""}.`,
            reason: delayReason?.trim() || rejectionReason?.trim() || noteText,
            metadata: {
              reportId: updated.id,
              fromStatus: existing.status,
              toStatus: updated.status,
              assignedDepartment: updated.assignedDepartment ?? null,
              assignedStaffId: updated.assignedStaffId ?? null
            },
            ip: getClientIp(req)
          });
          await saveDatabaseUnified(currentDb);
          db = currentDb;
          return { status: "ok", updated, createdNotifications };
        });
      } catch (txErr) {
        await cleanupResolvedMedia();
        throw txErr;
      }
      if (outcome.status === "not_found") {
        await cleanupResolvedMedia();
        res.status(404).json({ error: `Laporan #${reportId} tidak ditemukan.` });
        return;
      }
      if (outcome.status === "forbidden_unassigned") {
        await cleanupResolvedMedia();
        res.status(403).json({
          error: "Akses ditolak. Anda hanya dapat memperbarui laporan yang ditugaskan kepada Anda."
        });
        return;
      }
      if (outcome.status === "invalid_assignee") {
        await cleanupResolvedMedia();
        res.status(400).json({ error: "Petugas yang ditugaskan tidak ditemukan atau tidak aktif." });
        return;
      }
      if (outcome.status === "invalid_media") {
        await cleanupResolvedMedia();
        res.status(400).json({
          error: "Media foto hasil tidak ditemukan pada penyimpanan internal."
        });
        return;
      }
      if (outcome.status === "forbidden_media_cross_report") {
        await cleanupResolvedMedia();
        res.status(403).json({
          error: "Media foto ini sudah terhubung dengan laporan lain dan tidak dapat digunakan ulang."
        });
        return;
      }
      if (isReportQuarantinedOrRejected(outcome.updated)) {
        broadcastEvent("report_deleted", { reportId: outcome.updated.id });
      } else {
        const publicReport = sanitizePublicReport(outcome.updated, {
          allowedOrigins: requestAllowedOrigins
        });
        broadcastEvent("report_updated", {
          report: publicReport,
          notifications: outcome.createdNotifications
        });
      }
      res.json({
        report: sanitizeStaffReport(outcome.updated),
        notifications: outcome.createdNotifications
      });
    } catch (err) {
      if (err instanceof InlineMediaStorageError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error("Update status error:", err);
      res.status(500).json({ error: "Gagal memperbarui status laporan." });
    }
  });
  app2.post(
    "/api/admin/reports/:id/relations",
    requireStaffAuth("canVerify"),
    async (req, res) => {
      try {
        const session = req.staffSession;
        const reportId = req.params.id;
        const body = req.body;
        const action = typeof body?.action === "string" ? body.action.trim() : "";
        const relatedReportId = typeof body?.relatedReportId === "string" ? body.relatedReportId.trim() : "";
        const requestedPrimaryId = typeof body?.primaryReportId === "string" && body.primaryReportId.trim() ? body.primaryReportId.trim() : void 0;
        const safeReason = typeof body?.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 300) : void 0;
        const validActions = /* @__PURE__ */ new Set([
          "mark_related",
          "confirm_supporting",
          "mark_not_duplicate",
          "unlink_relation"
        ]);
        if (!validActions.has(action)) {
          res.status(400).json({ error: "Aksi relasi laporan tidak valid." });
          return;
        }
        if (!relatedReportId) {
          res.status(400).json({ error: "ID laporan terkait (relatedReportId) wajib diisi." });
          return;
        }
        if (relatedReportId === reportId) {
          res.status(400).json({ error: "Laporan tidak dapat dihubungkan dengan dirinya sendiri." });
          return;
        }
        if (action === "confirm_supporting" && requestedPrimaryId && requestedPrimaryId !== reportId && requestedPrimaryId !== relatedReportId) {
          res.status(400).json({
            error: "Laporan utama harus merupakan salah satu dari kedua laporan yang ditinjau."
          });
          return;
        }
        const outcome = await withDatabaseWriteLock(async () => {
          const currentDb = await loadDatabaseUnified();
          const idxA = currentDb.reports.findIndex((r) => r.id === reportId);
          const idxB = currentDb.reports.findIndex((r) => r.id === relatedReportId);
          if (idxA === -1 || idxB === -1) {
            return { status: "not_found" };
          }
          const reportA = currentDb.reports[idxA];
          const reportB = currentDb.reports[idxB];
          const nowIso = (/* @__PURE__ */ new Date()).toISOString();
          const upsertCandidateReview = (owner, other, reviewStatus) => {
            const existingAnalysis = owner.duplicateAnalysis;
            const manualEntry = buildManualCandidateEntry(owner, other, reviewStatus, {
              reviewedBy: session.fullName,
              reviewedAt: nowIso,
              reviewNote: safeReason
            });
            if (!existingAnalysis) {
              return {
                overallRisk: reviewStatus === "confirmed_related" ? "medium" : "low",
                topScore: reviewStatus === "confirmed_related" ? 60 : 0,
                radiusMeters: 250,
                checkedAt: nowIso,
                candidates: [manualEntry]
              };
            }
            let found = false;
            const nextCandidates = existingAnalysis.candidates.map((cand) => {
              if (cand.candidateReportId !== other.id) return cand;
              found = true;
              return {
                ...cand,
                reviewStatus,
                reviewedBy: session.fullName,
                reviewedAt: nowIso,
                reviewNote: safeReason
              };
            });
            if (!found) {
              nextCandidates.push(manualEntry);
            }
            return {
              ...existingAnalysis,
              candidates: nextCandidates
            };
          };
          const baseRelation = (rep) => ({
            relationRole: rep.reportRelation?.relationRole ?? null,
            primaryReportId: rep.primaryReportId ?? rep.reportRelation?.primaryReportId ?? null,
            supportingReportIds: Array.isArray(rep.reportRelation?.supportingReportIds) ? [...rep.reportRelation.supportingReportIds] : [],
            relationStatus: rep.reportRelation?.relationStatus ?? "none",
            relationUpdatedAt: rep.reportRelation?.relationUpdatedAt,
            relationUpdatedBy: rep.reportRelation?.relationUpdatedBy,
            relationReason: rep.reportRelation?.relationReason
          });
          let nextA = { ...reportA };
          let nextB = { ...reportB };
          let auditAction = "REPORT_RELATION_CREATED";
          let primaryReportIdForMeta = null;
          let supportingCountForMeta = 0;
          if (action === "mark_related") {
            const validation = validateMarkRelatedGraph(
              currentDb.reports,
              reportA.id,
              reportB.id
            );
            if (!validation.ok && "error" in validation) {
              return {
                status: validation.statusCode === 409 ? "conflict_chain" : "invalid_state",
                error: validation.error
              };
            }
            const relA = baseRelation(reportA);
            const relB = baseRelation(reportB);
            nextA.duplicateAnalysis = upsertCandidateReview(reportA, reportB, "confirmed_related");
            nextB.duplicateAnalysis = upsertCandidateReview(reportB, reportA, "confirmed_related");
            nextA.reportRelation = {
              ...relA,
              relationStatus: relA.relationStatus === "confirmed_supporting" ? "confirmed_supporting" : "related_pending",
              relationUpdatedAt: nowIso,
              relationUpdatedBy: session.fullName,
              relationReason: safeReason || "Ditandai laporan terkait oleh petugas"
            };
            nextB.reportRelation = {
              ...relB,
              relationStatus: relB.relationStatus === "confirmed_supporting" ? "confirmed_supporting" : "related_pending",
              relationUpdatedAt: nowIso,
              relationUpdatedBy: session.fullName,
              relationReason: safeReason || "Ditandai laporan terkait oleh petugas"
            };
            auditAction = "REPORT_RELATION_CREATED";
          } else if (action === "confirm_supporting") {
            const primaryId = requestedPrimaryId || relatedReportId;
            const primaryOrig = primaryId === reportA.id ? reportA : reportB;
            const supportingOrig = primaryId === reportA.id ? reportB : reportA;
            const graphCheck = validateConfirmSupportingGraph(
              currentDb.reports,
              primaryOrig.id,
              supportingOrig.id
            );
            if (!graphCheck.ok && "error" in graphCheck) {
              return {
                status: graphCheck.statusCode === 409 ? "conflict_chain" : "invalid_state",
                error: graphCheck.error
              };
            }
            const relPrimary = baseRelation(primaryOrig);
            const nextSupportingIds = Array.from(
              /* @__PURE__ */ new Set([
                ...relPrimary.supportingReportIds.filter((id) => id !== primaryOrig.id),
                supportingOrig.id
              ])
            );
            const updatedPrimary = {
              ...primaryOrig,
              primaryReportId: null,
              supportingReportCount: nextSupportingIds.length,
              duplicateAnalysis: upsertCandidateReview(primaryOrig, supportingOrig, "confirmed_related"),
              reportRelation: {
                relationRole: "primary",
                primaryReportId: null,
                supportingReportIds: nextSupportingIds,
                relationStatus: "confirmed_supporting",
                relationUpdatedAt: nowIso,
                relationUpdatedBy: session.fullName,
                relationReason: safeReason || "Dikonfirmasi sebagai laporan utama"
              }
            };
            const updatedSupporting = {
              ...supportingOrig,
              primaryReportId: primaryOrig.id,
              supportingReportCount: 0,
              duplicateAnalysis: upsertCandidateReview(supportingOrig, primaryOrig, "confirmed_related"),
              reportRelation: {
                relationRole: "supporting",
                primaryReportId: primaryOrig.id,
                supportingReportIds: [],
                relationStatus: "confirmed_supporting",
                relationUpdatedAt: nowIso,
                relationUpdatedBy: session.fullName,
                relationReason: safeReason || `Dikonfirmasi sebagai laporan pendukung #${primaryOrig.id}`
              }
            };
            nextA = updatedPrimary.id === reportA.id ? updatedPrimary : updatedSupporting;
            nextB = updatedPrimary.id === reportB.id ? updatedPrimary : updatedSupporting;
            auditAction = "REPORT_RELATION_CONFIRMED";
            primaryReportIdForMeta = updatedPrimary.id;
            supportingCountForMeta = nextSupportingIds.length;
          } else {
            const candidateStatus = action === "mark_not_duplicate" ? "not_duplicate" : "unlinked";
            const relA = baseRelation(reportA);
            const relB = baseRelation(reportB);
            const nextSupportingA = relA.supportingReportIds.filter((id) => id !== reportB.id);
            const nextSupportingB = relB.supportingReportIds.filter((id) => id !== reportA.id);
            const currentPrimaryA = reportA.primaryReportId ?? relA.primaryReportId ?? null;
            const currentPrimaryB = reportB.primaryReportId ?? relB.primaryReportId ?? null;
            const nextPrimaryA = currentPrimaryA === reportB.id ? null : currentPrimaryA;
            const nextPrimaryB = currentPrimaryB === reportA.id ? null : currentPrimaryB;
            const buildDetachedState = (prev, remainingSupporting, remainingPrimary) => {
              if (remainingSupporting.length > 0) {
                return {
                  relationRole: "primary",
                  primaryReportId: null,
                  supportingReportIds: remainingSupporting,
                  relationStatus: "confirmed_supporting",
                  relationUpdatedAt: nowIso,
                  relationUpdatedBy: session.fullName,
                  relationReason: safeReason || prev.relationReason
                };
              }
              if (remainingPrimary) {
                return {
                  relationRole: "supporting",
                  primaryReportId: remainingPrimary,
                  supportingReportIds: [],
                  relationStatus: "confirmed_supporting",
                  relationUpdatedAt: nowIso,
                  relationUpdatedBy: session.fullName,
                  relationReason: safeReason || prev.relationReason
                };
              }
              return {
                relationRole: null,
                primaryReportId: null,
                supportingReportIds: [],
                relationStatus: action === "mark_not_duplicate" ? "not_duplicate" : "none",
                relationUpdatedAt: nowIso,
                relationUpdatedBy: session.fullName,
                relationReason: safeReason || (action === "mark_not_duplicate" ? "Ditandai bukan duplikat oleh petugas" : "Relasi laporan dibatalkan oleh petugas")
              };
            };
            nextA = {
              ...reportA,
              primaryReportId: nextPrimaryA ?? null,
              supportingReportCount: nextSupportingA.length,
              duplicateAnalysis: upsertCandidateReview(reportA, reportB, candidateStatus),
              reportRelation: buildDetachedState(relA, nextSupportingA, nextPrimaryA)
            };
            nextB = {
              ...reportB,
              primaryReportId: nextPrimaryB ?? null,
              supportingReportCount: nextSupportingB.length,
              duplicateAnalysis: upsertCandidateReview(reportB, reportA, candidateStatus),
              reportRelation: buildDetachedState(relB, nextSupportingB, nextPrimaryB)
            };
            auditAction = action === "mark_not_duplicate" ? "REPORT_RELATION_NOT_DUPLICATE" : "REPORT_RELATION_CANCELLED";
            supportingCountForMeta = Math.max(nextSupportingA.length, nextSupportingB.length);
          }
          currentDb.reports[idxA] = nextA;
          currentDb.reports[idxB] = nextB;
          appendAuditLog(currentDb, {
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: auditAction,
            targetType: "relation",
            targetId: reportA.id,
            details: `Aksi relasi laporan (${action}) antara #${reportA.id} dan #${reportB.id}${primaryReportIdForMeta ? ` (Utama: #${primaryReportIdForMeta})` : ""}.`,
            reason: safeReason || `Tindakan petugas posko: ${action}`,
            metadata: {
              reportId: reportA.id,
              relatedReportId: reportB.id,
              relationAction: action,
              primaryReportId: primaryReportIdForMeta,
              supportingReportCount: supportingCountForMeta
            },
            ip: getClientIp(req)
          });
          await saveDatabaseUnified(currentDb);
          db = currentDb;
          return {
            status: "ok",
            report: nextA,
            relatedReport: nextB,
            allReports: currentDb.reports
          };
        });
        if (outcome.status === "not_found") {
          res.status(404).json({ error: "Salah satu atau kedua laporan tidak ditemukan." });
          return;
        }
        if (outcome.status === "invalid_state") {
          res.status(400).json({ error: outcome.error });
          return;
        }
        if (outcome.status === "conflict_chain") {
          res.status(409).json({ error: outcome.error });
          return;
        }
        const reqOrigins = getAllowedOrigins(req);
        if (!isReportQuarantinedOrRejected(outcome.report)) {
          broadcastEvent("report_updated", {
            report: sanitizePublicReport(outcome.report, {
              allowedOrigins: reqOrigins,
              allReports: outcome.allReports
            }),
            notifications: []
          });
        }
        if (!isReportQuarantinedOrRejected(outcome.relatedReport)) {
          broadcastEvent("report_updated", {
            report: sanitizePublicReport(outcome.relatedReport, {
              allowedOrigins: reqOrigins,
              allReports: outcome.allReports
            }),
            notifications: []
          });
        }
        res.json({
          report: sanitizeStaffReport(outcome.report),
          relatedReport: sanitizeStaffReport(outcome.relatedReport)
        });
      } catch (err) {
        console.error("Review report relation error:", err);
        res.status(500).json({ error: "Gagal memperbarui relasi laporan." });
      }
    }
  );
  app2.put("/api/reports/:id", requireStaffAuth("canEditReport"), async (req, res) => {
    try {
      const session = req.staffSession;
      const reportId = req.params.id;
      const rawBody = req.body;
      if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        res.status(400).json({ error: "Payload pembaruan laporan harus berupa objek JSON yang valid." });
        return;
      }
      const ALLOWED_PUT_REPORT_KEYS = /* @__PURE__ */ new Set([
        "title",
        "description",
        "category",
        "subtype",
        "kelurahan",
        "locationName",
        "coordinates",
        "urgency",
        "isAnonymous",
        "reporterName",
        "photoUrl",
        "photos",
        "resolvedPhotoUrl",
        "publicStatusNote",
        "internalNotes",
        "assignedDepartment",
        "officerName",
        "estimatedCompletionDate",
        "isDelayed",
        "delayReason"
      ]);
      const incomingKeys = Object.keys(rawBody);
      const disallowedKeys = incomingKeys.filter((k) => !ALLOWED_PUT_REPORT_KEYS.has(k));
      if (disallowedKeys.length > 0) {
        res.status(400).json({
          error: `Properti tidak diizinkan pada pembaruan laporan: ${disallowedKeys.slice(0, 8).join(", ")}.`,
          disallowedFields: disallowedKeys
        });
        return;
      }
      const body = rawBody;
      if (body.urgency !== void 0 && !hasStaffPermission(session.role, "canSetPriority")) {
        res.status(403).json({ error: "Peran Anda tidak memiliki izin untuk mengubah prioritas laporan." });
        return;
      }
      if (body.assignedDepartment !== void 0 && !hasStaffPermission(session.role, "canAssignDept")) {
        res.status(403).json({ error: "Peran Anda tidak memiliki izin untuk mengubah disposisi dinas." });
        return;
      }
      if (body.resolvedPhotoUrl !== void 0 && !hasStaffPermission(session.role, "canUploadFieldPhoto")) {
        res.status(403).json({ error: "Peran Anda tidak memiliki izin untuk mengubah foto hasil penanganan." });
        return;
      }
      const validKelurahans = [
        "Ciputat",
        "Cipayung",
        "Serua",
        "Serua Indah",
        "Sawah Baru",
        "Sawah",
        "Jombang"
      ];
      const validUrgencies = ["rendah", "sedang", "tinggi", "darurat"];
      if (body.kelurahan !== void 0 && !validKelurahans.includes(body.kelurahan)) {
        res.status(400).json({ error: "Kelurahan yang dipilih tidak valid untuk wilayah Ciputat." });
        return;
      }
      if (body.urgency !== void 0 && body.urgency !== null && body.urgency !== "" && !validUrgencies.includes(body.urgency)) {
        res.status(400).json({ error: "Tingkat prioritas tidak valid." });
        return;
      }
      if (body.coordinates !== void 0) {
        const c = body.coordinates;
        if (!c || typeof c !== "object" || typeof c.lat !== "number" || !Number.isFinite(c.lat) || typeof c.lng !== "number" || !Number.isFinite(c.lng)) {
          res.status(400).json({ error: "Koordinat lokasi tidak valid." });
          return;
        }
      }
      const normalizedIncomingPhotos = Array.isArray(body.photos) ? body.photos.filter(
        (p) => Boolean(p && typeof p === "object" && typeof p.url === "string")
      ).slice(0, 10).map((p, idx) => ({
        id: typeof p.id === "string" && p.id.trim() ? p.id.trim() : `ph-edit-${Date.now()}-${idx}`,
        url: p.url.trim(),
        caption: typeof p.caption === "string" && p.caption.trim() ? p.caption.trim() : void 0,
        uploadedAt: typeof p.uploadedAt === "string" && p.uploadedAt.trim() ? p.uploadedAt.trim() : formatWibNow()
      })) : void 0;
      const putAllowedOrigins = getAllowedOrigins(req);
      let validatedPutResolvedPhoto;
      if (typeof body.resolvedPhotoUrl === "string" && body.resolvedPhotoUrl.trim() !== "" && !body.resolvedPhotoUrl.trim().startsWith("data:image/")) {
        const sanitizedPutResolved = sanitizePublicPhotoUrl(body.resolvedPhotoUrl.trim(), {
          allowedOrigins: putAllowedOrigins
        });
        if (!sanitizedPutResolved) {
          res.status(400).json({
            error: "URL foto hasil penyelesaian tidak valid. Unggah foto melalui form resmi atau gunakan aset internal CiGap."
          });
          return;
        }
        validatedPutResolvedPhoto = sanitizedPutResolved;
      }
      const hasInlinePhoto = typeof body.photoUrl === "string" && body.photoUrl.startsWith("data:image/") || typeof body.resolvedPhotoUrl === "string" && body.resolvedPhotoUrl.startsWith("data:image/") || Boolean(normalizedIncomingPhotos?.some((p) => p.url.startsWith("data:image/")));
      const prePersistedEditPhotos = hasInlinePhoto ? await persistInlineReportPhotosUnified(
        {
          photoUrl: typeof body.photoUrl === "string" ? body.photoUrl : void 0,
          photos: normalizedIncomingPhotos,
          resolvedPhotoUrl: typeof body.resolvedPhotoUrl === "string" ? body.resolvedPhotoUrl : void 0
        },
        {
          prefixSeed: reportId,
          uploadedBy: session.staffId || "staff",
          reportId
        }
      ) : null;
      const cleanupEditMedia = async () => {
        if (prePersistedEditPhotos?.createdMediaRecords?.length) {
          for (const rec of prePersistedEditPhotos.createdMediaRecords) {
            await deletePrivateMediaObject(rec, getUploadsDir(), {
              maxRetries: 1,
              retryDelayMs: 50
            }).catch(() => {
            });
          }
        }
      };
      let outcome;
      try {
        outcome = await withDatabaseWriteLock(async () => {
          const currentDb = await loadDatabaseUnified();
          const idx = currentDb.reports.findIndex((r) => r.id === reportId);
          if (idx === -1) {
            return { status: "not_found" };
          }
          const existing = currentDb.reports[idx];
          const now = /* @__PURE__ */ new Date();
          const nowWib = formatWibNow(now);
          const nowIso = now.toISOString();
          const nextUrgency = body.urgency === void 0 ? existing.urgency : body.urgency === null || body.urgency === "" ? void 0 : body.urgency;
          const priorityChanged = body.urgency !== void 0 && nextUrgency !== existing.urgency;
          const actorLabel = `${session.fullName} (${session.department || "Posko CiGap"})`;
          const nextPriorityHistory = Array.isArray(existing.priorityHistory) ? [...existing.priorityHistory] : [];
          if (priorityChanged) {
            nextPriorityHistory.push({
              id: `prio-${Date.now()}-${crypto8.randomUUID().slice(0, 5)}`,
              previousPriority: existing.urgency,
              newPriority: nextUrgency,
              reason: "Penyesuaian melalui menu Edit Laporan petugas",
              actor: actorLabel,
              timestamp: nowWib,
              createdAtIso: nowIso
            });
          }
          const nextPublicNote = typeof body.publicStatusNote === "string" ? body.publicStatusNote.trim() || existing.publicStatusNote || existing.adminNotes : existing.publicStatusNote || existing.adminNotes;
          const nextInternalNotes = typeof body.internalNotes === "string" ? body.internalNotes.trim() || void 0 : existing.internalNotes;
          const nextIsAnonymous = typeof body.isAnonymous === "boolean" ? body.isAnonymous : existing.isAnonymous;
          const nextIdentityMode = nextIsAnonymous ? existing.identityMode === "fully_anonymous" ? "fully_anonymous" : "anonymous_public" : "identified";
          const nextPhotoUrl = prePersistedEditPhotos ? prePersistedEditPhotos.photoUrl || existing.photoUrl : typeof body.photoUrl === "string" ? body.photoUrl.trim() : existing.photoUrl;
          const nextPhotos = prePersistedEditPhotos ? prePersistedEditPhotos.photos : normalizedIncomingPhotos ?? existing.photos;
          const rawNextResolved = prePersistedEditPhotos ? prePersistedEditPhotos.resolvedPhotoUrl ?? existing.resolvedPhotoUrl : validatedPutResolvedPhoto !== void 0 ? validatedPutResolvedPhoto : typeof body.resolvedPhotoUrl === "string" ? body.resolvedPhotoUrl.trim() || void 0 : existing.resolvedPhotoUrl;
          const nextResolvedPhotoUrl = rawNextResolved && rawNextResolved.startsWith("/api/media/") ? sanitizePublicPhotoUrl(rawNextResolved, { allowedOrigins: putAllowedOrigins }) : rawNextResolved;
          const editStep = {
            id: `t-edit-${Date.now()}-${crypto8.randomUUID().slice(0, 5)}`,
            status: existing.status,
            title: "Informasi Laporan Diperbarui",
            description: "Perubahan data laporan disimpan oleh Posko Terpadu CiGap.",
            timestamp: nowWib,
            createdAtIso: nowIso,
            actor: actorLabel
          };
          const prepared = {
            id: existing.id,
            title: typeof body.title === "string" && body.title.trim().length >= 3 ? body.title.trim() : existing.title,
            description: typeof body.description === "string" && body.description.trim().length >= 5 ? body.description.trim() : existing.description,
            category: typeof body.category === "string" && body.category.trim() ? body.category.trim() : existing.category,
            subtype: typeof body.subtype === "string" ? body.subtype.trim() || void 0 : existing.subtype,
            status: existing.status,
            urgency: nextUrgency,
            priorityUpdatedAt: priorityChanged ? nowWib : existing.priorityUpdatedAt,
            priorityAssignedBy: priorityChanged ? actorLabel : existing.priorityAssignedBy,
            priorityHistory: nextPriorityHistory.length > 0 ? nextPriorityHistory : existing.priorityHistory,
            kelurahan: body.kelurahan !== void 0 ? body.kelurahan : existing.kelurahan,
            locationName: typeof body.locationName === "string" && body.locationName.trim() ? body.locationName.trim() : existing.locationName,
            coordinates: body.coordinates !== void 0 ? {
              lat: Number(body.coordinates.lat),
              lng: Number(body.coordinates.lng)
            } : existing.coordinates,
            reporterName: typeof body.reporterName === "string" && body.reporterName.trim() ? body.reporterName.trim() : existing.reporterName,
            reporterPhone: existing.reporterPhone,
            reporterId: existing.reporterId,
            isAnonymous: nextIsAnonymous,
            identityMode: nextIdentityMode,
            contactVerificationStatus: existing.contactVerificationStatus,
            contactVerifiedAt: existing.contactVerifiedAt,
            whatsappUpdatesConsent: existing.whatsappUpdatesConsent,
            whatsappUpdatesConsentAt: existing.whatsappUpdatesConsentAt,
            submissionSource: existing.submissionSource,
            hasTrackingToken: existing.hasTrackingToken,
            trackingTokenHash: existing.trackingTokenHash,
            photoUrl: nextPhotoUrl,
            photos: nextPhotos,
            resolvedPhotoUrl: nextResolvedPhotoUrl,
            createdAt: existing.createdAt,
            createdAtIso: existing.createdAtIso,
            updatedAt: nowWib,
            estimatedCompletion: existing.estimatedCompletion,
            estimatedCompletionDate: typeof body.estimatedCompletionDate === "string" ? body.estimatedCompletionDate.trim() || void 0 : existing.estimatedCompletionDate,
            estimatedUpdatedAt: body.estimatedCompletionDate !== void 0 ? nowWib : existing.estimatedUpdatedAt,
            isDelayed: typeof body.isDelayed === "boolean" ? body.isDelayed : existing.isDelayed,
            delayReason: typeof body.delayReason === "string" ? body.delayReason.trim() || void 0 : existing.delayReason,
            rejectionReason: existing.rejectionReason,
            assignedDepartment: typeof body.assignedDepartment === "string" ? body.assignedDepartment.trim() || void 0 : existing.assignedDepartment,
            assignedStaffId: existing.assignedStaffId,
            assignedStaffName: existing.assignedStaffName,
            officerName: typeof body.officerName === "string" ? body.officerName.trim() || void 0 : existing.officerName,
            publicStatusNote: nextPublicNote,
            adminNotes: nextPublicNote,
            internalNotes: nextInternalNotes,
            timeline: [...existing.timeline || [], editStep],
            feedback: existing.feedback,
            upvotes: existing.upvotes,
            verification: existing.verification,
            photoValidationSummary: prePersistedEditPhotos?.photoValidationSummary ?? existing.photoValidationSummary,
            duplicateAnalysis: existing.duplicateAnalysis,
            reportRelation: existing.reportRelation,
            supportingReportCount: existing.supportingReportCount,
            primaryReportId: existing.primaryReportId
          };
          if (prePersistedEditPhotos && prePersistedEditPhotos.createdMediaRecords.length > 0) {
            const existingMedia = Array.isArray(currentDb.mediaObjects) ? [...currentDb.mediaObjects] : [];
            const existingIds = new Set(existingMedia.map((m) => m.id));
            for (const rec of prePersistedEditPhotos.createdMediaRecords) {
              if (!existingIds.has(rec.id)) {
                existingMedia.push({ ...rec, reportId, accessTokenHash: null });
                existingIds.add(rec.id);
              }
            }
            currentDb.mediaObjects = existingMedia;
          }
          const editMediaIds = /* @__PURE__ */ new Set();
          const editPrimaryMid = extractMediaIdFromUrl(prepared.photoUrl);
          if (editPrimaryMid) editMediaIds.add(editPrimaryMid);
          const editResolvedMid = extractMediaIdFromUrl(prepared.resolvedPhotoUrl);
          if (editResolvedMid) editMediaIds.add(editResolvedMid);
          for (const p of prepared.photos || []) {
            const mid = extractMediaIdFromUrl(p.url);
            if (mid) editMediaIds.add(mid);
          }
          if (editMediaIds.size > 0) {
            const nextMediaList = Array.isArray(currentDb.mediaObjects) ? [...currentDb.mediaObjects] : [];
            for (const mid of editMediaIds) {
              let mediaRecord = nextMediaList.find((m) => m.id === mid) || null;
              if (!mediaRecord && isPostgresDriverEnabled()) {
                const pgCtx = await getMediaAccessContextFromPg(mid);
                mediaRecord = pgCtx.record;
              }
              if (mid === editResolvedMid && validatedPutResolvedPhoto && !mediaRecord) {
                return { status: "invalid_media" };
              }
              if (mediaRecord && mediaRecord.reportId && mediaRecord.reportId !== reportId) {
                return { status: "forbidden_media_cross_report" };
              }
              if (mediaRecord) {
                const linkedRecord = {
                  ...mediaRecord,
                  reportId,
                  accessTokenHash: null
                };
                const existingIdx = nextMediaList.findIndex((m) => m.id === mid);
                if (existingIdx >= 0) {
                  nextMediaList[existingIdx] = linkedRecord;
                } else {
                  nextMediaList.push(linkedRecord);
                }
              }
            }
            currentDb.mediaObjects = nextMediaList;
          }
          currentDb.reports[idx] = prepared;
          appendAuditLog(currentDb, {
            actorId: session.staffId,
            actorName: session.fullName,
            actorRole: session.role,
            action: "REPORT_EDITED",
            targetType: "report",
            targetId: reportId,
            details: `Menyunting data laporan #${reportId}.`,
            ip: getClientIp(req)
          });
          await saveDatabaseUnified(currentDb);
          db = currentDb;
          return { status: "ok", prepared };
        });
      } catch (txErr) {
        await cleanupEditMedia();
        throw txErr;
      }
      if (outcome.status === "not_found") {
        await cleanupEditMedia();
        res.status(404).json({ error: `Laporan #${reportId} tidak ditemukan.` });
        return;
      }
      if (outcome.status === "invalid_media") {
        await cleanupEditMedia();
        res.status(400).json({
          error: "Media foto hasil tidak ditemukan pada penyimpanan internal."
        });
        return;
      }
      if (outcome.status === "forbidden_media_cross_report") {
        await cleanupEditMedia();
        res.status(403).json({
          error: "Media foto ini sudah terhubung dengan laporan lain dan tidak dapat digunakan ulang."
        });
        return;
      }
      if (isReportQuarantinedOrRejected(outcome.prepared)) {
        broadcastEvent("report_deleted", { reportId: outcome.prepared.id });
      } else {
        const publicReport = sanitizePublicReport(outcome.prepared, {
          allowedOrigins: putAllowedOrigins
        });
        broadcastEvent("report_updated", { report: publicReport, notifications: [] });
      }
      res.json({ report: sanitizeStaffReport(outcome.prepared) });
    } catch (err) {
      if (err instanceof InlineMediaStorageError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error("Update report error:", err);
      res.status(500).json({ error: "Gagal memperbarui data laporan." });
    }
  });
  app2.delete("/api/reports/:id", requireStaffAuth("canDeleteReport"), async (req, res) => {
    try {
      const session = req.staffSession;
      const reportId = req.params.id;
      const collectReportMediaIds = (r) => {
        const ids = [];
        const pMid = extractMediaIdFromUrl(r.photoUrl);
        if (pMid) ids.push(pMid);
        const rMid = extractMediaIdFromUrl(r.resolvedPhotoUrl);
        if (rMid) ids.push(rMid);
        for (const p of r.photos || []) {
          const mid = extractMediaIdFromUrl(p?.url);
          if (mid) ids.push(mid);
        }
        for (const step of r.timeline || []) {
          const mid = extractMediaIdFromUrl(step?.photoUrl);
          if (mid) ids.push(mid);
        }
        return ids;
      };
      const outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const targetReport = currentDb.reports.find((r) => r.id === reportId);
        if (!targetReport) {
          return { found: false, unreferencedMedia: [] };
        }
        const remainingReports = currentDb.reports.filter((r) => r.id !== reportId);
        const targetMediaIds = new Set(collectReportMediaIds(targetReport));
        for (const m of currentDb.mediaObjects || []) {
          if (m.reportId === reportId) {
            targetMediaIds.add(m.id);
          }
        }
        const referencedByOtherReports = /* @__PURE__ */ new Set();
        for (const other of remainingReports) {
          for (const mid of collectReportMediaIds(other)) {
            referencedByOtherReports.add(mid);
          }
        }
        const unreferencedMedia = (currentDb.mediaObjects || []).filter(
          (m) => targetMediaIds.has(m.id) && !referencedByOtherReports.has(m.id) && m.storageProvider !== "static_asset"
        );
        const deletedMediaIdSet = new Set(unreferencedMedia.map((m) => m.id));
        const deletedMediaIds = Array.from(deletedMediaIdSet);
        const deleteNowIso = (/* @__PURE__ */ new Date()).toISOString();
        currentDb.reports = remainingReports.map((rem) => {
          const rel = rem.reportRelation;
          const hadDeletedPrimary = rem.primaryReportId === reportId || rel?.primaryReportId === reportId;
          const hadDeletedSupporting = Boolean(rel?.supportingReportIds?.includes(reportId));
          const hadDeletedCandidate = Boolean(
            rem.duplicateAnalysis?.candidates?.some((c) => c.candidateReportId === reportId)
          );
          if (!hadDeletedPrimary && !hadDeletedSupporting && !hadDeletedCandidate) {
            return rem;
          }
          const nextSupporting = (rel?.supportingReportIds || []).filter((id) => id !== reportId);
          const nextPrimary = hadDeletedPrimary ? null : rem.primaryReportId ?? rel?.primaryReportId ?? null;
          let nextRel = rel;
          if (hadDeletedPrimary || hadDeletedSupporting) {
            nextRel = nextSupporting.length > 0 ? {
              relationRole: "primary",
              primaryReportId: null,
              supportingReportIds: nextSupporting,
              relationStatus: "confirmed_supporting",
              relationUpdatedAt: deleteNowIso,
              relationUpdatedBy: session.fullName,
              relationReason: rel?.relationReason
            } : nextPrimary ? {
              relationRole: "supporting",
              primaryReportId: nextPrimary,
              supportingReportIds: [],
              relationStatus: "confirmed_supporting",
              relationUpdatedAt: deleteNowIso,
              relationUpdatedBy: session.fullName,
              relationReason: rel?.relationReason
            } : {
              relationRole: null,
              primaryReportId: null,
              supportingReportIds: [],
              relationStatus: "none",
              relationUpdatedAt: deleteNowIso,
              relationUpdatedBy: session.fullName,
              relationReason: "Relasi dibersihkan setelah laporan terkait dihapus"
            };
          }
          return {
            ...rem,
            primaryReportId: nextPrimary,
            supportingReportCount: nextSupporting.length,
            reportRelation: nextRel,
            duplicateAnalysis: rem.duplicateAnalysis ? {
              ...rem.duplicateAnalysis,
              candidates: rem.duplicateAnalysis.candidates.filter(
                (c) => c.candidateReportId !== reportId
              )
            } : rem.duplicateAnalysis
          };
        });
        currentDb.notifications = currentDb.notifications.filter((n) => n.reportId !== reportId);
        currentDb.supports = (currentDb.supports || []).filter((s) => s.reportId !== reportId);
        currentDb.mediaObjects = (currentDb.mediaObjects || []).filter((m) => !deletedMediaIdSet.has(m.id)).map((m) => {
          if (m.reportId !== reportId) return m;
          const nextOwner = remainingReports.find(
            (other) => isMediaIdReferencedOnReport(other, m.id)
          );
          return {
            ...m,
            reportId: nextOwner ? nextOwner.id : null,
            accessTokenHash: null
          };
        });
        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "REPORT_DELETED",
          targetType: "report",
          targetId: reportId,
          details: `Menghapus laporan #${reportId}${deletedMediaIds.length > 0 ? ` (${deletedMediaIds.length} objek media terkait dijadwalkan bersih)` : ""}.`,
          ip: getClientIp(req)
        });
        await saveDatabaseUnified(currentDb, {
          deletedReportId: reportId,
          deletedMediaIds
        });
        db = currentDb;
        return { found: true, unreferencedMedia };
      });
      if (!outcome.found) {
        res.status(404).json({ error: `Laporan #${reportId} tidak ditemukan.` });
        return;
      }
      let deletedCount = 0;
      const retryQueueAdditions = [];
      const uploadsDir = getUploadsDir();
      for (const mediaRec of outcome.unreferencedMedia) {
        const cleanupRes = await deletePrivateMediaObject(mediaRec, uploadsDir, {
          maxRetries: 2,
          retryDelayMs: 100
        });
        if (cleanupRes.deleted) {
          deletedCount += 1;
        } else if (cleanupRes.retryable && mediaRec.storageProvider !== "static_asset") {
          const target = mediaRec.storageProvider === "vercel_blob" ? mediaRec.originalUrl || mediaRec.blobPathname : mediaRec.blobPathname;
          retryQueueAdditions.push({
            id: mediaRec.id,
            storageProvider: mediaRec.storageProvider,
            target,
            reportId,
            attempts: cleanupRes.attempts,
            maxAttempts: 5,
            lastError: cleanupRes.error || "Gagal menghapus objek eksternal.",
            queuedAt: (/* @__PURE__ */ new Date()).toISOString(),
            nextRetryAt: new Date(Date.now() + 5 * 60 * 1e3).toISOString()
          });
        }
      }
      if (retryQueueAdditions.length > 0) {
        console.warn(
          `[MediaCleanup] ${retryQueueAdditions.length} objek media dari laporan #${reportId} dijadwalkan untuk percobaan ulang penghapusan.`
        );
        if (!isPostgresDriverEnabled()) {
          await withDatabaseWriteLock(async () => {
            const latestDb = await loadDatabaseUnified();
            const existingQueue = Array.isArray(latestDb.pendingMediaCleanups) ? [...latestDb.pendingMediaCleanups] : [];
            const existingIds = new Set(existingQueue.map((q) => q.id));
            for (const entry of retryQueueAdditions) {
              if (!existingIds.has(entry.id)) {
                existingQueue.push(entry);
                existingIds.add(entry.id);
              }
            }
            latestDb.pendingMediaCleanups = existingQueue;
            await saveDatabaseUnified(latestDb);
            db = latestDb;
          }).catch(() => {
          });
        }
      } else if (!isPostgresDriverEnabled()) {
        void withDatabaseWriteLock(async () => {
          const latestDb = await loadDatabaseUnified();
          if (!latestDb.pendingMediaCleanups || latestDb.pendingMediaCleanups.length === 0) {
            return;
          }
          const processed = await processPendingMediaCleanups(
            latestDb.pendingMediaCleanups,
            uploadsDir,
            { maxBatch: 5, retryDelayMs: 50 }
          );
          if (processed.succeededIds.length > 0 || processed.failedIds.length > 0) {
            latestDb.pendingMediaCleanups = processed.remaining;
            await saveDatabaseUnified(latestDb);
            db = latestDb;
          }
        }).catch(() => {
        });
      }
      broadcastEvent("report_deleted", { reportId });
      res.json({
        ok: true,
        reportId,
        mediaCleanup: {
          attempted: outcome.unreferencedMedia.length,
          deleted: deletedCount,
          queuedForRetry: retryQueueAdditions.length
        }
      });
    } catch (err) {
      console.error("Delete report error:", err);
      res.status(500).json({ error: "Gagal menghapus laporan." });
    }
  });
  app2.post("/api/reports/:id/upvote", async (req, res) => {
    try {
      if (!isAllowedOrigin(req)) {
        res.status(403).json({ error: "Origin permintaan dukungan tidak diizinkan." });
        return;
      }
      const reportId = typeof req.params.id === "string" ? req.params.id.trim() : "";
      if (!reportId || reportId.length > 64) {
        res.status(400).json({ error: "ID laporan tidak valid." });
        return;
      }
      const supporterHash = getOrCreateSupporterHash(req, res);
      const rateKey = `${getClientIp(req)}:${supporterHash.slice(0, 16)}`;
      const now = Date.now();
      const existingRate = upvoteRateLimits.get(rateKey);
      if (existingRate && now - existingRate.windowStartMs <= UPVOTE_RATE_LIMIT_WINDOW_MS) {
        if (existingRate.count >= UPVOTE_RATE_LIMIT_MAX) {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((UPVOTE_RATE_LIMIT_WINDOW_MS - (now - existingRate.windowStartMs)) / 1e3)
          );
          res.setHeader("Retry-After", String(retryAfterSeconds));
          res.status(429).json({
            error: "Terlalu banyak permintaan dukungan dalam waktu singkat. Coba lagi sebentar lagi.",
            retryAfterSeconds
          });
          return;
        }
        existingRate.count += 1;
        upvoteRateLimits.set(rateKey, existingRate);
      } else {
        upvoteRateLimits.set(rateKey, { count: 1, windowStartMs: now });
      }
      const outcome = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const idx = currentDb.reports.findIndex((r) => r.id === reportId);
        if (idx === -1 || isReportQuarantinedOrRejected(currentDb.reports[idx])) {
          return { notFound: true };
        }
        const supports = Array.isArray(currentDb.supports) ? currentDb.supports : [];
        const alreadySupported = supports.some(
          (s) => s.reportId === reportId && s.supporterHash === supporterHash
        );
        if (alreadySupported) {
          return {
            notFound: false,
            alreadySupported: true,
            report: currentDb.reports[idx]
          };
        }
        const updatedReport = {
          ...currentDb.reports[idx],
          upvotes: (currentDb.reports[idx].upvotes || 0) + 1
        };
        currentDb.reports[idx] = updatedReport;
        currentDb.supports = [
          ...supports,
          {
            reportId,
            supporterHash,
            createdAt: (/* @__PURE__ */ new Date()).toISOString()
          }
        ];
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return {
          notFound: false,
          alreadySupported: false,
          report: updatedReport
        };
      });
      if (outcome.notFound) {
        res.status(404).json({ error: "Laporan tidak ditemukan." });
        return;
      }
      const baseReport = sanitizePublicReport(outcome.report);
      const responseReport = {
        ...baseReport,
        hasSupported: true
      };
      if (outcome.alreadySupported) {
        res.status(200).json({
          report: responseReport,
          upvotes: outcome.report.upvotes,
          alreadySupported: true,
          message: "Anda sudah memberikan dukungan pada laporan ini."
        });
        return;
      }
      const publicReport = sanitizePublicReport(outcome.report);
      broadcastEvent("report_updated", { report: publicReport });
      res.status(201).json({
        report: responseReport,
        upvotes: outcome.report.upvotes,
        alreadySupported: false,
        message: `Laporan ${reportId} berhasil mendapatkan dukungan dari Anda.`
      });
    } catch (err) {
      console.error("Upvote report error:", err);
      res.status(500).json({ error: "Dukungan belum berhasil diberikan. Silakan coba kembali." });
    }
  });
  app2.post("/api/reports/:id/feedback", async (req, res) => {
    try {
      const reportId = req.params.id;
      const feedback = req.body;
      const updated = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const idx = currentDb.reports.findIndex((r) => r.id === reportId);
        if (idx === -1 || isReportQuarantinedOrRejected(currentDb.reports[idx])) return null;
        currentDb.reports[idx] = {
          ...currentDb.reports[idx],
          feedback
        };
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return currentDb.reports[idx];
      });
      if (!updated) {
        res.status(404).json({ error: "Laporan tidak ditemukan." });
        return;
      }
      const publicReport = sanitizePublicReport(updated);
      broadcastEvent("report_updated", { report: publicReport });
      res.json({ report: publicReport });
    } catch (err) {
      console.error("Feedback error:", err);
      res.status(500).json({ error: "Gagal mengirim ulasan." });
    }
  });
  app2.post("/api/reports/reset", requireStaffAuth("canResetData"), async (req, res) => {
    const session = req.staffSession;
    const isHardenedEnv = isHardenedCloudRuntime();
    const allowResetFlag = process.env.CIGAP_ALLOW_SAMPLE_RESET === "true";
    if (isHardenedEnv || !allowResetFlag) {
      await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        appendAuditLog(currentDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "SYSTEM_DATA_RESET_BLOCKED",
          targetType: "system",
          details: "Permintaan reset data sampel ditolak karena dinonaktifkan untuk melindungi data pengaduan operasional.",
          ip: getClientIp(req)
        });
        await saveDatabaseUnified(currentDb);
        db = currentDb;
      });
      res.status(403).json({
        error: "Reset sampel dinonaktifkan pada server untuk melindungi data pengaduan masyarakat. Operasi ini tidak diizinkan pada lingkungan operasional/Production."
      });
      return;
    }
    try {
      const nextDb = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        const seededReports = INITIAL_REPORTS.map((r) => normalizeReport(r));
        const preservedSeq = computeMaxSequenceByYear(
          seededReports,
          currentDb.lastSequenceByYear
        );
        const resetDb = {
          reports: seededReports,
          notifications: INITIAL_NOTIFICATIONS,
          supports: [],
          reporters: [],
          staffUsers: currentDb.staffUsers || [],
          auditLogs: currentDb.auditLogs || [],
          systemSettings: currentDb.systemSettings || { ...DEFAULT_SYSTEM_SETTINGS },
          idempotencyRecords: [],
          mediaObjects: currentDb.mediaObjects || [],
          webhookEventKeys: currentDb.webhookEventKeys || [],
          lastSequenceByYear: preservedSeq,
          lastReporterSeqByYear: currentDb.lastReporterSeqByYear || {},
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        migrateRelationalReporters(resetDb);
        appendAuditLog(resetDb, {
          actorId: session.staffId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "SYSTEM_DATA_RESET",
          targetType: "system",
          details: "Mereset daftar pengaduan ke 7 laporan awal (CPT-2026-001 s.d. CPT-2026-007).",
          ip: getClientIp(req)
        });
        await saveDatabaseUnified(resetDb);
        db = resetDb;
        return resetDb;
      });
      const publicReports = nextDb.reports.filter((r) => !isReportQuarantinedOrRejected(r)).map((r) => sanitizePublicReport(r));
      broadcastEvent("reports_reset", {
        reports: publicReports,
        notifications: filterPublicNotifications(nextDb.notifications, nextDb.reports)
      });
      res.json({
        reports: nextDb.reports.map((r) => sanitizeStaffReport(r)),
        notifications: nextDb.notifications
      });
    } catch (err) {
      console.error("Reset error:", err);
      res.status(500).json({ error: "Gagal mereset data." });
    }
  });
  app2.get("/api/notifications", async (_req, res) => {
    db = await loadDatabaseUnified();
    res.json({ notifications: filterPublicNotifications(db.notifications, db.reports) });
  });
  app2.patch("/api/notifications/:id/read", requireAdminAuth, async (req, res) => {
    try {
      const notifId = req.params.id;
      const notifications = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        currentDb.notifications = currentDb.notifications.map(
          (n) => n.id === notifId ? { ...n, isRead: true } : n
        );
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return currentDb.notifications;
      });
      res.json({ notifications });
    } catch (err) {
      console.error("Mark notification read error:", err);
      res.status(500).json({ error: "Gagal menandai notifikasi." });
    }
  });
  app2.patch("/api/notifications/read-all", requireAdminAuth, async (_req, res) => {
    try {
      const notifications = await withDatabaseWriteLock(async () => {
        const currentDb = await loadDatabaseUnified();
        currentDb.notifications = currentDb.notifications.map((n) => ({ ...n, isRead: true }));
        await saveDatabaseUnified(currentDb);
        db = currentDb;
        return currentDb.notifications;
      });
      res.json({ notifications });
    } catch (err) {
      console.error("Mark all notifications read error:", err);
      res.status(500).json({ error: "Gagal menandai semua notifikasi." });
    }
  });
  app2.all("/api/*", (req, res) => {
    res.status(404).json({
      error: `Endpoint API ${req.method} ${req.path} tidak ditemukan.`
    });
  });
  app2.use((err, req, res, next) => {
    if (!req.path.startsWith("/api")) {
      next(err);
      return;
    }
    const status = typeof err?.status === "number" ? err.status : 500;
    if (err instanceof SyntaxError && status === 400) {
      res.status(400).json({ error: "Format JSON permintaan tidak valid." });
      return;
    }
    if (err?.type === "entity.too.large") {
      res.status(413).json({
        error: `Ukuran file atau payload melebihi batas server (maksimal ${MAX_IMAGE_MB} MB per foto). Silakan kompres atau pilih foto yang lebih kecil.`
      });
      return;
    }
    console.error("Unhandled API error:", err);
    res.status(status >= 400 ? status : 500).json({
      error: "Terjadi kesalahan internal pada server API."
    });
  });
  return app2;
}
async function startServer() {
  const app2 = createCigapServerApp();
  if (!IS_VERCEL && process.env.NODE_ENV !== "production") {
    const viteModuleName = "vite";
    const { createServer: createViteServer } = await import(viteModuleName);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app2.use(vite.middlewares);
  } else {
    const distPath = path3.join(ROOT_DIR, "dist");
    app2.use(express.static(distPath));
    app2.get("*", (_req, res) => {
      res.sendFile(path3.join(distPath, "index.html"));
    });
  }
  app2.listen(PORT, "0.0.0.0", () => {
    console.log(`CIGAP Server running at http://0.0.0.0:${PORT}`);
  });
}
var isMainModule = (() => {
  try {
    return path3.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();
if (!IS_VERCEL && isMainModule) {
  startServer().catch((err) => {
    console.error("Failed to start CIGAP server:", err);
    process.exit(1);
  });
}

// api/_entry.ts
var app = createCigapServerApp();
var entry_default = app;
export {
  entry_default as default
};
