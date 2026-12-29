# STRUKTUR ARSITEKTUR & KOMPONEN LENGKAP — SISPERMBG

Dokumen ini merupakan cetak biru teknis lengkap aplikasi **SISPERMBG** yang dipetakan langsung dari kode sumber proyek agar mudah disalin, dipelajari, dipelihara, atau dimigrasikan oleh developer.

---

## 1. Ringkasan Tech Stack & Skrip Build

- **Frontend:** React 19 (`react`, `react-dom`), TypeScript 5.8, Vite 6.2, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, `motion`
- **Backend / API Server:** Node.js + Express 4 (`server.ts` dijalankan via `tsx server.ts` di dev, `node server.ts` di prod)
- **Database & Auth:**
  - Primer: **Firebase Auth & Cloud Firestore** (`firebase` v13)
  - Failover 1: **Supabase PostgreSQL / Auth / Realtime** (`@supabase/supabase-js`)
  - Failover 2 / Vault: **Server Backup + GitHub Repository Vault**
  - Lapisan Cepat Lokal: **IndexedDB (`indexedVault.ts`) + localStorage**
  - Alternatif Migrasi: **Google Apps Script + Google Sheets (`gas-webapp/`)**
- **Ekspor & Dokumen:** `docx`, `docx-preview`, `jspdf`, `html2canvas`, `pdfjs-dist`, `xlsx`
- **Email / OTP:** `nodemailer` + Resend API (server-side)
- **Skrip NPM (`package.json`):**
  - `npm run dev` — menjalankan Express + Vite dev middleware di port 3000
  - `npm run build` — build produksi SPA (`vite build`)
  - `npm run start` — menjalankan server produksi (`node server.ts`)
  - `npm run lint` — pengecekan tipe TypeScript (`tsc --noEmit`)
  - `npm run clean` — membersihkan `dist/`

---

## 2. Pohon Direktori Lengkap Proyek

```text
/
├── index.html                           # Entry HTML & metadata aplikasi
├── package.json                         # Dependensi & skrip build/lint
├── tsconfig.json                        # Konfigurasi TypeScript
├── vite.config.ts                       # Konfigurasi Vite
├── server.ts                            # Server Express, API proxy, backup, realtime SSE & OTP (6.848 baris)
├── server/
│   └── oauthHelpers.ts                  # Helper OAuth server-side & manajemen state (165 baris)
├── firebase-applet-config.json          # Konfigurasi Firebase client project
├── firebase-blueprint.json              # Skema/blueprint Firestore
├── firestore.rules                      # Aturan keamanan Firestore
├── security_spec.md                     # Spesifikasi keamanan aplikasi
├── .env.example                         # Template nama variabel lingkungan
├── metadata.json                        # Metadata nama/deskripsi applet
│
├── src/
│   ├── main.tsx                         # Bootstrap React DOM root (16 baris)
│   ├── index.css                        # Global CSS (Tailwind v4 `@import "tailwindcss";`)
│   ├── App.tsx                          # Shell utama, state global, navigasi 13+ panel, sync & autosave (11.743 baris)
│   ├── types.ts                         # Definisi tipe TypeScript seluruh modul (828 baris)
│   ├── initialData.ts                   # Data awal default aplikasi (367 baris)
│   ├── tkpiData.ts                      # Wrapper & helper pencocokan TKPI 2020 (319 baris)
│   ├── data/
│   │   └── tkpi2020.json                # Dataset referensi Tabel Komposisi Pangan Indonesia 2020
│   ├── context/
│   │   └── AuthContext.tsx              # Auth Google/Firebase, profil akses, transaksi atomis & status commit (5.930 baris)
│   ├── components/                      # 38 komponen UI modular (rincian lengkap di Bagian 3)
│   ├── lib/                             # 19 pustaka integrasi, sinkronisasi & ekspor (rincian di Bagian 4)
│   └── utils/                           # 10 utilitas kalkulasi & validasi domain (rincian di Bagian 4)
│
├── supabase/
│   ├── schema.sql                       # Skema utama failover (users, user_states, configs, global_settings, devices, RPC & RLS)
│   ├── sispermbg_modules_schema.sql     # Skema relasional 9 modul operasional + RLS
│   └── samples/                         # 9 CSV sampel siap impor + README_IMPORT_SUPABASE.md
│       ├── 01_profil_sppg.csv
│       ├── 02_rujukan_juknis_2025.csv
│       ├── 03_penerima_manfaat.csv
│       ├── 04_master_menu.csv
│       ├── 05_sandbox_gizi.csv
│       ├── 06_nilai_gizi_food_cost.csv
│       ├── 07_po_bahan.csv
│       ├── 08_menu_ikss.csv
│       ├── 09_form_sop.csv
│       └── README_IMPORT_SUPABASE.md
│
├── gas-webapp/                          # Paket migrasi mandiri Google Apps Script + Google Sheets
│   ├── Code.gs                          # Backend GAS + setupDatabaseOtomatis() + CRUD LockService
│   ├── Index.html                       # Frontend Web App 9 modul siap tempel
│   └── PANDUAN_MIGRASI_APPS_SCRIPT.md   # Panduan deploy langkah demi langkah
│
└── public/
    ├── assets/images/                   # Aset gambar statis (logo, dsb.)
    ├── supabase-samples/                # Salinan siap unduh SQL & 9 CSV sampel
    ├── gas-webapp/                      # Salinan siap unduh Code.gs, Index.html & panduan
    └── STRUKTUR_APLIKASI_LENGKAP.md     # Salinan siap unduh dokumen ini
```

---

## 3. Daftar Lengkap Komponen Frontend (`src/components/`)

### A. Panel Utama (Fitur Inti SISPERMBG)
| File Komponen | Baris | Tanggung Jawab Utama |
|---|---:|---|
| `DashboardOutputs.tsx` | 2.881 | Ringkasan eksekutif, progres harian per tanggal, kartu kelengkapan 7 panel, dan pintasan navigasi kerja. |
| `SPPGProfileTab.tsx` | 2.234 | Input identitas lembaga SPPG, pejabat penanda tangan, konfigurasi TTD digital, KOP surat, ukuran kertas (A4/F4), dan simpan profil. |
| `RujukanJuknisTab.tsx` | 934 | Tabel acuan baku **Juknis BGN No. 401.1/2025** (12 kelompok sasaran: energi, protein, lemak, KH, persentase AKG). |
| `PenerimaManfaatTab.tsx` | 4.516 | Pengelolaan sasaran Sekolah, 3B (Bumil/Busui/Balita/MP-ASI), Pendidik/Tendik, Alergi, Sampel, per hari/tanggal. |
| `MasterMenuTab.tsx` | 2.594 | Perencanaan siklus menu (harian/mingguan/bulanan), multi-paket diet (Standar/Alergi/Kering/MP-ASI), uraian bahan otomatis, kirim ke Food Cost. |
| `CekGiziTab.tsx` | 3.334 | **Sandbox Gizi**: kalkulator nilai gizi berbasis TKPI 2020, koleksi menu, standar resep, dan terapkan otomatis ke Food Cost. |
| `FoodCostTab.tsx` | 10.604 | **Nilai Gizi & Food Cost**: tabel komposisi gizi per bahan, BB desimal utuh (`0.5`), BDD/BK, buffer %, bumbu %, mode Porsi/Kategori, harga satuan & kalkulasi biaya. |
| `FoodCostAkg2025Panel.tsx` | 487 | Panel pembanding otomatis capaian gizi terhadap target Juknis BGN No. 401.1/2025 (rentang 90–110%). |
| `NotaPesananLogistikTab.tsx` | 3.403 | **PO Bahan / Nota Pesanan Logistik**: daftar bahan & satuan PO dinamis, pemasok, cetak/ekspor gambar nota. |
| `IkssMenuTab.tsx` | 7.655 | **Menu IKSS**: rekap nilai gizi harian & dokumentasi foto menu, posting harian, override identitas/AKG per lembar. |
| `FormSopTab.tsx` | 8.153 | **Form SOP**: 7 sub-formulir (`organoleptik`, `pemorsian`, `sampel`, `penyimpanan`, `suhu_masak`, `pendinginan`, `suhu_ompreng`) dengan dialog konfirmasi simpan. |
| `ArsipTab.tsx` | 4.498 | Manajemen arsip otomatis & manual (IKSS, SOP, Rujukan AKG), buka kembali snapshot, ekspor Word/PDF. |
| `HandbookTab.tsx` | 2.194 | Buku panduan operasional SPPG, desain sampul handbook, dan ekspor poster/cover. |
| `AdminPanel.tsx` | 6.476 | Panel Admin: manajemen pengguna & masa aktif, persetujuan (ACC), pelacakan perangkat, logo global aplikasi, sinkronisasi Google Sheets, log audit & SOP user. |
| `GmailWorkspaceTab.tsx` | 916 | Workspace integrasi email Gmail opsional untuk pengiriman dokumen/notifikasi. |

### B. Panel Kontrol Database, Sinkronisasi & Status
| File Komponen | Baris | Tanggung Jawab Utama |
|---|---:|---|
| `DatabaseCommandPanel.tsx` | 2.336 | Pusat kendali **Setup Database**: status Firestore vs Supabase, login Supabase (Tautan/Kode OTP + Cek Sesi + cek pre-flight Google OAuth), failover GitHub, matriks perubahan per tanggal. |
| `BackupDatabaseSetupModal.tsx` | 953 | Modal konfigurasi cadangan database eksternal (GitHub / Server Vault). |
| `GithubAutoSetupCard.tsx` | 404 | Otomatisasi setup repositori GitHub untuk Failover Tahap 2. |
| `SpreadsheetUserSyncCard.tsx` | 1.343 | Konfigurasi sinkronisasi daftar pengguna dengan Google Sheets (webhook & lookup). |
| `SaveLockStatusBar.tsx` | 529 | Bilah status penyimpanan atomis (`Tersimpan`, `Menyimpan...`, `Offline`, `Gagal`), indikator kunci panel, dan tombol simpan manual. |
| `PanelLockBanner.tsx` | 150 | Banner penanda mode terkunci / baca-saja pada tanggal atau panel yang sudah difiksasi. |
| `ActiveAccountBadge.tsx` | 559 | Lencana akun aktif, peran (User/Admin), dan menu keluar/status sesi. |
| `CompletenessChecklistCard.tsx` | 100 | Kartu daftar periksa kelengkapan pengisian panel harian. |
| `AppErrorBoundary.tsx` | 141 | Error boundary React untuk menangkap error render tak terduga dengan aman. |

### C. Bilah Tanggal, Konfigurasi Cetak & Ekspor
| File Komponen | Baris | Tanggung Jawab Utama |
|---|---:|---|
| `GlobalScheduleControlBar.tsx` | 790 | Pengaturan jadwal/tanggal kerja terpusat lintas seluruh modul. |
| `UniformWorkingDayPanel.tsx` | 394 | Selector hari kerja seragam (Senin–Jumat / 6 / 7 hari) & daftar tanggal aktif. |
| `KopSuratConfigSection.tsx` | 624 | Konfigurasi KOP surat terpadu (teks baris 1–4, logo kiri/kanan, ukuran & link antar dokumen). |
| `AutoSignatureBlock.tsx` | 395 | Blok tanda tangan otomatis multi-peran (Kepala SPPG, Ahli Gizi, Akuntan, Yayasan, Chef, Asisten Lapangan). |
| `SignaturePadModal.tsx` | 313 | Kanvas gambar/unggah tanda tangan digital. |
| `ImageCropModal.tsx` | 338 | Modal potong/zoom logo header & logo KOP surat. |
| `PrintPreviewModal.tsx` | 854 | Pratinjau cetak browser (A4/F4, Potret/Lanskap). |
| `PdfPreviewModal.tsx` | 619 | Pratinjau & unduh dokumen PDF. |
| `WordPreviewModal.tsx` | 508 | Pratinjau dokumen `.docx` langsung di browser (`docx-preview`). |
| `WordDownloadControl.tsx` | 187 | Kontrol orientasi, ukuran kertas & tombol unduh Word. |
| `ArsipExportPreviewModal.tsx` | 2.388 | Pratinjau & ekspor paket arsip lengkap (Word/PDF/Google Docs). |
| `WeeklyFoodGalleryModal.tsx` | 225 | Galeri foto dokumentasi menu mingguan. |
| `SearchableTkpiDropdown.tsx` | 328 | Dropdown pencarian cepat bahan makanan dari TKPI 2020. |
| `PriceCalculatorPopover.tsx` | 310 | Popover bantu hitung harga satuan bahan (per Kg / Rak / Sisir / Pcs / Liter). |

---

## 4. Context, Pustaka (`src/lib/`), & Utilitas (`src/utils/`)

### Context & State Global
- **`src/context/AuthContext.tsx`** — Autentikasi Google/Firebase, profil hak akses, `commitWorkspaceTransaction`, `commitPartitionsTransaction`, retry `401` otomatis dengan force-refresh token, dan helper `clearCloudCommitAuthExpired`.

### Pustaka Inti (`src/lib/`)
| File | Baris | Fungsi |
|---|---:|---|
| `firebase.ts` | 1.662 | Inisialisasi Firebase App/Auth/Firestore/AppCheck, persistensi lokal eksplisit (`indexedDBLocalPersistence` → `browserLocalPersistence`), keep-alive token proaktif (`refreshFirebaseSessionIfNeeded`), helper REST API v1 atomis & deduplikasi retry `401`. |
| `supabase.ts` | 679 | Client Supabase, manajemen token sesi & monitor kesehatan koneksi. |
| `supabaseSync.ts` | 1.511 | Sinkronisasi partisi ke Supabase, Realtime channel, `ensureFreshSupabaseSession()`, retry RPC pada error auth, OTP/Magic Link email multi-tipe (`email`/`magiclink`/`signup` + tempel URL), dan pre-flight cek provider Google OAuth. |
| `indexedVault.ts` | 800 | Penyimpanan tahan banting IndexedDB, dirty journal lokal, dan pemulihan draf offline. |
| `storagePartitions.ts` | 1.404 | Pemecahan state workspace besar menjadi partisi per panel & per tanggal (<700KB aman batas dokumen). |
| `workspaceBackup.ts` | 1.903 | Snapshot workspace, merge non-destruktif lokal vs cloud, kompaksi arsip/periode, impor/ekspor JSON. |
| `dateSyncUtils.ts` | 371 | Ringkasan matriks sinkronisasi per tanggal & kalkulasi kapasitas penyimpanan. |
| `notifications.ts` | 23 | Konstanta pesan notifikasi standar lintas seluruh panel (`NOTIF_MESSAGES`). |
| `deviceTracker.ts` | 457 | Identifikasi tipe perangkat, resolusi, OS/browser & pelacakan sesi aktif. |
| `oauthOrigin.ts` | 13 | Helper penentuan origin URL untuk OAuth. |
| `googleDrive.ts` | 674 | Integrasi penyimpanan/unggah dokumen ke Google Drive. |
| `googleDocs.ts` | 5.455 | Generator dokumen laporan terformat untuk Google Docs. |
| `googleSheetsSync.ts` | 1.146 | Integrasi sinkronisasi dua arah dengan Google Sheets. |
| `gmail.ts` | 449 | Client helper API Gmail. |
| `wordExport.ts` | 7.887 | Generator file Word (`.docx`) lengkap untuk seluruh modul & arsip. |
| `archivePdf.ts` | 3.168 | Generator laporan PDF multi-halaman (`jspdf`). |
| `printUtils.ts` | 1.813 | Utilitas format cetak HTML/tabel dinamis. |
| `handbookCoverExport.ts` | 997 | Ekspor halaman sampul Handbook SPPG. |
| `handbookPosterCanvas.ts` | 833 | Render kanvas poster/sampul resolusi tinggi. |

### Utilitas Domain (`src/utils/`)
| File | Baris | Fungsi |
|---|---:|---|
| `calc.ts` | 770 | Rumus perhitungan gizi, BDD, BK, kebutuhan kg, buffer %, bumbu %, dan biaya porsi. |
| `menuSchedule.ts` | 1.439 | Generator tanggal kerja (5/6/7 hari), libur nasional, siklus mingguan/bulanan. |
| `datePools.ts` | 549 | Pengelolaan pool data `harianPmByDate` dan `foodCostByDate` lintas tanggal. |
| `tkpiAutoMatch.ts` | 427 | Pencocokan otomatis nama bahan makanan menu ke entri TKPI 2020. |
| `standarResep.ts` | 179 | Manajemen & pengelompokan standar resep bahan baku. |
| `pmValidation.ts` | 283 | Validasi kelengkapan data Penerima Manfaat. |
| `sopAutoHelpers.ts` | 755 | Generator baris otomatis formulir SOP (suhu, pemorsian, organoleptik, sampel). |
| `ikssPhotoStore.ts` | 925 | Penyimpanan terpisah foto Menu IKSS di IndexedDB + batch upload. |
| `mediaCompress.ts` | 183 | Kompresi otomatis gambar sebelum disimpan/diunggah. |
| `signaturePresets.ts` | 482 | Preset tata letak tanda tangan untuk setiap jenis dokumen. |

---

## 5. Peta Endpoint Backend Express (`server.ts`)

| Kategori | Method & Path | Fungsi |
|---|---|---|
| **GitHub OAuth Failover** | `GET /api/github/auth/url`, `GET /auth/callback`, `GET /api/github/auth/status`, `POST /api/github/auth/logout` | Autentikasi OAuth GitHub untuk cadangan repositori otomatis. |
| **Perangkat & Realtime SSE** | `GET /api/device/info`, `GET /api/realtime/stream`, `GET /api/realtime/snapshot`, `GET /api/realtime/user`, `POST /api/realtime/sync-user`, `POST /api/realtime/delete-user`, `POST /api/realtime/revoke-all-users`, `POST /api/realtime/sync-device`, `POST /api/realtime/delete-device` | Sinkronisasi status pengguna, pencabutan akses & perangkat real-time. |
| **Google Sheets Sync** | `GET /api/realtime/sheet-config`, `POST /api/realtime/sheet-config`, `POST /api/sheets/webhook-push`, `POST /api/realtime/sheet-users-cache`, `GET /api/sheets/read-public`, `GET /api/sheets/lookup-email` | Jembatan sinkronisasi & webhook daftar pengguna Google Sheets. |
| **OTP Verifikasi Email** | `POST /api/auth/send-verification-code`, `POST /api/auth/verify-code` | Pengiriman & validasi kode OTP melalui Resend/SMTP. |
| **Backup & Vault** | `POST /api/backup/user`, `GET /api/backup/user`, `GET /api/backup/media`, `POST /api/backup/media`, `GET /api/backup/all` | Backup workspace & media lintas pengguna/server vault. |
| **Konfigurasi Failover DB** | `GET /api/backup-db/public-status`, `GET /api/backup-db/github-repos`, `POST /api/backup-db/github-auto-setup`, `GET /api/backup-db/config`, `POST /api/backup-db/config`, `POST /api/backup-db/test`, `POST /api/backup-db/sync-all` | Pengujian, setup & sinkronisasi failover ke Supabase/GitHub. |
| **Audit Admin** | `GET /api/admin/audit-logs`, `POST /api/admin/audit-logs/record` | Pencatatan dan pembacaan log audit aktivitas admin. |

---

## 6. Alur Data & Sinkronisasi Lintas Modul

```text
Profil SPPG (Identitas, KOP, TTD, Jadwal)
        │
        ▼
Rujukan Juknis 2025 (12 Kelompok AKG) ──┐
        │                               │
        ▼                               ▼
Penerima Manfaat (Jumlah PM/Tanggal)  Database TKPI 2020
        │                               │
        └──────────► Master Menu ◄──────┘
                         │
              (Uraian bahan otomatis)
                         ▼
                    Sandbox Gizi (Koleksi Menu & Standar Resep)
                         │
                         ▼
               Nilai Gizi & Food Cost (BB, BDD, BK, Buffer, Biaya)
                    │         │          │
                    ▼         ▼          ▼
               PO Bahan   Menu IKSS   Form SOP (7 Sub-Form)
                    │         │          │
                    └─────────┴──────────┴──► Arsip Dokumen (Word / PDF / Drive)
```

### Lapisan Penyimpanan & Ketahanan Sesi
1. **Lapisan 1 — Lokal Cepat:** `localStorage` + `IndexedDB` (`indexedVault.ts`) menyimpan draf seketika & tahap terakhir per akun (`sisper_stage_<uid>`: panel aktif, hari perencanaan, tanggal kalender).
2. **Lapisan 2 — Primer (Firestore):** transaksi partisi atomis + persistensi Auth eksplisit + refresh token proaktif tiap 40 menit + retry otomatis saat tab aktif/online.
3. **Lapisan 3 — Failover 1 (Supabase):** `user_states` & RPC `commit_workspace_transaction` + `ensureFreshSupabaseSession()`.
4. **Lapisan 4 — Failover 2 (Server Vault / GitHub):** otomatis aktif jika kuota Firestore harian penuh.

---

## 7. Daftar Variabel Lingkungan (Nama Variabel Saja)

Tambahkan di panel Secrets / `.env` server Anda (jangan pernah menyimpan secret/service role dengan awalan `VITE_`):

- **Umum & AI:** `GEMINI_API_KEY`, `APP_URL`
- **Email / OTP:** `RESEND_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `OTP_SECRET`
- **Firebase Client Override (Opsional):** `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_FIRESTORE_DATABASE_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
- **Supabase Client (Publik):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` *(hanya publishable/anon key!)*
- **Supabase Failover (Rahasia Server-Side):** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- **GitHub Vault Failover (Rahasia Server-Side):** `BACKUP_GITHUB_TOKEN`, `BACKUP_GITHUB_REPO`, `BACKUP_GITHUB_BRANCH`, `BACKUP_GITHUB_PATH`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
