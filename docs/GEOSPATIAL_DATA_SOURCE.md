# Sumber Data Spasial Batas Administratif CiGap (Kecamatan Ciputat)

## 1. Pemeriksaan Portal Prioritas Pemerintah Kota Tangerang Selatan
- **Portal yang diperiksa**: Portal Satu Data Geospasial Pemerintah Kota Tangerang Selatan (`https://peta.tangerangselatankota.go.id/`)
- **Endpoint katalog layer yang diverifikasi**:
  - `POST https://peta.tangerangselatankota.go.id/getLayer/11` → `Batas Kecamatan` (`file_kmz: layer/batas_kecamatan_02112733.kmz`, `updated_at: 2021-03-02T04:27:33Z`)
  - `POST https://peta.tangerangselatankota.go.id/getLayer/25` → `Batas Kelurahan` (`file_kmz: layer/batas_kelurahan_02112754.kmz`, `updated_at: 2021-03-02T04:27:54Z`)
- **Status akses file**: Ketika diunduh langsung dari server portal (`https://peta.tangerangselatankota.go.id/storage/layer/*.kmz`), server mengembalikan **HTTP 404** (file KMZ tidak tersedia pada storage publik portal saat pemeriksaan).

## 2. Dataset Poligon yang Digunakan — OpenStreetMap (ODbL)
Karena berkas KMZ dari portal Pemkot Tangerang Selatan belum dapat diakses (HTTP 404), CiGap menggunakan data batas administratif berbasis komunitas **OpenStreetMap (`boundary=administrative`, lisensi ODbL)** yang diekstrak melalui Nominatim Lookup API (`polygon_geojson=1`, sistem koordinat **EPSG:4326 / WGS84** dengan urutan GeoJSON `[longitude, latitude]`).

> **Catatan Transparansi:** Poligon OpenStreetMap (ODbL) digunakan sebagai **rujukan spasial operasional cakupan layanan aplikasi** dan **bukan penetapan batas hukum resmi pemerintah**. Untuk mengakomodasi potensi selisih garis tepi terhadap batas resmi pemerintah maupun deviasi GPS warga di perbatasan, validasi menerapkan toleransi jarak **35 meter** (`boundary_needs_confirmation`).

- **File GeoJSON lokal**: `public/geo/ciputat-administrative-boundaries.geojson`
- **Modul TypeScript sinkron (client & server)**: `src/data/ciputatBoundariesData.ts`
- **Atribusi**: `© OpenStreetMap contributors (ODbL)`

### Daftar Relasi Poligon (1 Kecamatan + 7 Kelurahan)
| Level | Nama di CiGap | Nama pada OSM | OSM Relation ID | Wikidata | Jumlah Titik |
|---|---|---|---|---|---|
| Kecamatan (`admin_level=6`) | Kecamatan Ciputat | Ciputat | `10989408` | `Q3058349` | 1.814 |
| Kelurahan (`admin_level=7`) | Ciputat | Ciputat | `10989446` | `Q12479283` | 293 |
| Kelurahan (`admin_level=7`) | Cipayung | Cipayung | `10989411` | `Q13547140` | 242 |
| Kelurahan (`admin_level=7`) | Jombang | Jombang | `10989427` | `Q14124477` | 403 |
| Kelurahan (`admin_level=7`) | Sawah | Sawah Lama | `10989432` | `Q12512430` | 384 |
| Kelurahan (`admin_level=7`) | Sawah Baru | Sawah Baru | `10989426` | `Q12512426` | 197 |
| Kelurahan (`admin_level=7`) | Serua | Serua | `10989434` | `Q12513870` | 617 |
| Kelurahan (`admin_level=7`) | Serua Indah | Serua Indah | `10989448` | `Q12513871` | 308 |

## 3. Parameter Geografis Turunan (Dihitung Otomatis dari Poligon OSM)
- **Bounding Box Kecamatan Ciputat**:
  - `minLat: -6.3420544`, `maxLat: -6.2798677` (bentang lintang `0.0621867°` ≈ `6,91 km`)
  - `minLng: 106.6904546`, `maxLng: 106.7590811` (bentang bujur `0.0686265°` ≈ `7,59 km`)
- **Titik Pusat (Area-Weighted Centroid Poligon Kecamatan Ciputat)**: `lat: -6.308385, lng: 106.725264`
- **Buffer Visual `maxBounds`**: Dihitung sebesar **12%** dari bentang lintang dan bujur poligon OSM (±830 m – ±910 m di luar garis batas kecamatan) agar jalan yang berbatasan tetap terlihat sebagai konteks geografis namun wilayah jauh seperti Tigaraksa, Parung Panjang, dan Gunung Sindur tidak dapat diakses.
- **Toleransi Batas Validasi (`boundary_needs_confirmation`)**: `35 meter` (dihitung dalam satuan meter lokal equirectangular, bukan selisih derajat) di luar tepi poligon Kecamatan Ciputat untuk mengakomodasi deviasi GPS atau jalan yang berada tepat di garis perbatasan tanpa langsung menganggap laporan palsu.

## 4. Audit Lokasi Populer (`CIPUTAT_LANDMARKS`)
Hasil validasi point-in-polygon terhadap preset lama menemukan:
- **Dihapus (di luar Kecamatan Ciputat)**:
  - *Danau Situ Gintung* (`-6.3056, 106.7584`) — berada di wilayah Kecamatan Ciputat Timur.
  - *Kampus UIN Syarif Hidayatullah Jakarta* (`-6.3087, 106.7533`) — berada di wilayah Kecamatan Ciputat Timur.
- **Dikoreksi ke koordinat terverifikasi OSM di dalam Kecamatan Ciputat**:
  - *Flyover Ciputat* → `-6.31138, 106.74781` (Kel. Ciputat)
  - *Pasar Ciputat* → `-6.31352, 106.74624` (Kel. Ciputat)
  - *Bukit Nusa Indah* → `-6.30920, 106.71435` (Kel. Serua)
- **Ditambahkan/Diverifikasi untuk melengkapi ketujuh kelurahan**:
  - *Kantor Kecamatan Ciputat (Jl. Boulevard UPJ)* → `-6.29032, 106.72918` (Kel. Sawah)
  - *Jl. Cendrawasih Raya* → `-6.29203, 106.73233` (Kel. Sawah)
  - *Kantor Kelurahan Cipayung (Jl. Citarum 2)* → `-6.31695, 106.74819` (Kel. Cipayung)
  - *Stasiun Sudimara (Jl. Jombang Raya)* → `-6.29684, 106.71265` (Kel. Jombang)
  - *Jl. Merpati Raya (Kel. Sawah Baru)* → `-6.30307, 106.72078` (Kel. Sawah Baru)
  - *SDN Serua Indah 01 (Jl. Merpati Raya)* → `-6.31980, 106.72910` (Kel. Serua Indah)

## 5. Catatan Pemutakhiran
Apabila file KMZ/Shapefile resmi dari Portal Satu Data Geospasial Pemkot Tangerang Selatan (`peta.tangerangselatankota.go.id`) atau Ina-Geoportal BIG telah tersedia kembali secara publik, cukup perbarui `public/geo/ciputat-administrative-boundaries.geojson` dan regenerate `src/data/ciputatBoundariesData.ts` tanpa perlu mengubah logika peta maupun validasi backend.
