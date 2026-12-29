# KERANGKA LENGKAP APLIKASI PER PANEL & BLUEPRINT BUILD GOOGLE AI STUDIO — SISPERMBG

Dokumen ini memetakan **struktur fungsional, skema data, rumus hitung, validasi, notifikasi, dan ekspor** untuk **masing-masing panel** aplikasi **SISPERMBG**, diikuti **Kerangka Prompt Siap Salin** untuk membangun ulang aplikasi serupa di **Google AI Studio (Gemini AI Studio)**.

---

## A. Arsitektur Global & Alur Data Lintas Panel

```text
[1] Profil SPPG (Identitas, KOP Terpadu, TTD Digital 6 Peran, Kunci Panel)
        │
        ▼
[2] Rujukan Juknis 2025 (12 Kelompok AKG Baku) ─────────┐
        │                                               │
        ▼                                               ▼
[3] Update Data PM (Sekolah, 3B, Tenaga, Sampel)   Database TKPI 2020
        │ (Jumlah PM per tanggal / hariKe)              │
        ▼                                               │
[4] Master Menu (Siklus, Diet, Multi-Paket, Jadwal) ◄───┘
        │ (Nama menu, komponen & bahan otomatis)
        ▼
[5] Sandbox Gizi (Uji resep, Koleksi Menu, Standar Resep)
        │ (Terapkan ke Food Cost)
        ▼
[6] Nilai Gizi & Food Cost (BB, BDD/BK, Buffer, Bumbu, Harga, AKG 2025)
        │               │                   │
        ▼               ▼                   ▼
[7] PO Bahan Baku  [8] Menu IKSS (IKK)  [9] Semua Form SOP (7 Sub-Form)
 (Nota Logistik)   (Nilai Gizi + Foto)  (Konfirmasi Wajib Sebelum Simpan)
        │               │                   │
        └───────────────┴───────────────────┴──► [10] Arsip Dokumen (Word/PDF/Cetak)
```

### Notifikasi Standar Lintas Panel (`NOTIF_MESSAGES`)
- **Profil & Master Menu:**
  - Sedang menyimpan: `Proses menyimpan perubahan.`
  - Berhasil: `Data profil berhasil diperbarui.`
  - Gagal: `Gagal menyimpan perubahan.`
- **Data Operasional (Update PM, Sandbox Gizi, PO Bahan Baku, Menu IKSS/IKK):**
  - Berhasil: `Data telah tersimpan.`
- **Panel Admin & Form SOP:**
  - Konfirmasi wajib sebelum simpan: `Simpan perubahan SOP?`
  - Berhasil: `SOP telah diperbarui.`
- **Error Umum (Koneksi / Server):**
  - `Gagal menyimpan data. Periksa koneksi Anda.`

### Kontrol Global Wajib di Header / Workspace
- **Bilah Jadwal Terpusat (`GlobalScheduleControlBar`):** memilih tanggal aktif, hari perencanaan (`activePlanningDay`), hari kerja seragam (`5 | 6 | 7` hari/minggu), dan tanggal libur.
- **Status Simpan & Kunci Panel (`SaveLockStatusBar` + `PanelLockBanner`):** menampilkan `Tersimpan`, `Menyimpan...`, `Offline`, `Gagal`, tombol simpan manual, serta kunci baca-saja per panel/tanggal (`panelLocks`, `lockedDatesByPanel`).
- **Pemulihan Tahap Terakhir (`sisper_stage_<uid>`):** menyimpan `activeTab`, `activePlanningDay`, dan `activeCalendarDate` agar aplikasi langsung kembali ke posisi kerja terakhir saat dibuka ulang.

---

## B. Struktur Lengkap Per Panel

### PANEL 1 — PROFIL SPPG (`SPPGProfileTab.tsx`)
**Fungsi Utama:** Pusat identitas lembaga, konfigurasi KOP surat lintas dokumen, tanda tangan digital 6 peran, dan penguncian data awal.

- **Struktur Data (`SPPGProfile`):**
  - Identitas Lembaga: `idSPPG`, `namaLembaga`, `alamat`, `kabKota`, `provinsi`, `noHpSPPI`, `tahunAnggaran`.
  - Pejabat & Tim: `namaKepala`, `namaAhliGizi`, `namaYayasan`, `ketuaYayasan`, `namaAkuntan`, `namaChef`, `namaAsistenLapangan`.
  - Periode & Onboarding: `periodeDates[]` (tersinkron dari Master Menu), `awalPeriodeBerikutnya`, `onboardingStep` (`"sppg" | "penerima" | "done"`), `onboardingCompleted`, `sppgSavedAt`, `pmSavedAt`.
  - Penguncian: `isLocked`, `lockedAt`, `panelLocks`, `panelLockedAt`, `scheduleLockedDay`, `lockedDatesByPanel`.
- **Sub-Konfigurasi KOP Surat (`UnifiedKopConfig`):**
  - `leftLogoWidth` (32–120 px), `rightLogoWidth` (32–120 px), `linkLeftLogo`, `linkRightLogo`.
  - `linkedDocs`: toggle KOP aktif untuk `profil`, `dashboard`, `penerima`, `menu`, `foodcost`, `nota`, `ikss`, `sop`, `cekgizi`, `arsip`.
  - `autoPrintFormat`: Arial otomatis + font adaptif + auto Potret/Lanskap.
- **Sub-Konfigurasi TTD Digital (`SPPGSignatureConfig`):**
  - `kotaTTD`, `showIdSppgFooter`.
  - 6 Penanda Tangan: `kepala`, `ahliGizi`, `akuntan`, `yayasan`, `chef`, `asistenLapangan` (masing-masing punya `show*`, `jabatan*`, `ttdImage*`, dan dimensi `ttdSizes: { height, maxWidth, scale, offsetY }`).
  - `enabledDocs`: toggle tampilan blok TTD per dokumen.
- **Fitur UI:** Crop/zoom logo (`ImageCropModal`), kanvas gambar/upload TTD (`SignaturePadModal`), pratinjau cetak A4/F4.
- **Notifikasi:** `Proses menyimpan perubahan.` → `Data profil berhasil diperbarui.` / `Gagal menyimpan perubahan.`

---

### PANEL 2 — RUJUKAN JUKNIS BGN NO. 401.1/2025 (`RujukanJuknisTab.tsx`)
**Fungsi Utama:** Tabel acuan resmi batas gizi per porsi (12 kelompok sasaran) yang otomatis dirujuk oleh **Food Cost**, **Sandbox Gizi**, dan **Menu IKSS**.

| No | `kode_sasaran` | Kelompok Sasaran | Distribusi | % AKG | Energi (kkal) | Protein (g) | Lemak (g) | KH (g) |
|---:|---|---|---|---|---|---|---|---|
| 1 | `tk_paud_lb` | Siswa TK/PAUD/LB | Pagi | 20–25% | 280–350 | 5–6.3 | 10–12.5 | 44–55 |
| 2 | `sd_kecil` | Siswa SD/MI/SLB Kelas 1–3 | Pagi | 20–25% | 330–413 | 8–10 | 11–13.8 | 50–62.5 |
| 3 | `sd_besar` | Siswa SD/MI/SLB Kelas 4–6 | Siang | 30–35% | 585–683 | 15.8–18.4 | 19.5–22.8 | 87–101.5 |
| 4 | `smp` | Siswa SMP/MTS/SMPLB | Siang | 30–35% | 668–779 | 20.3–23.6 | 22.5–26.3 | 97.7–113.8 |
| 5 | `sma` | Siswa SMA/SMK/MK/MASMALB | Siang | 30–35% | 713–831 | 21–24.5 | 22.5–26.3 | 105–122.5 |
| 6 | `pendidik` | Pendidik | Siang | 30–35% | 713–831 | 21–24.5 | 22.5–26.3 | 105–122.5 |
| 7 | `tenaga_kependidikan` | Tenaga Pendidikan | Siang | 30–35% | 713–831 | 21–24.5 | 22.5–26.3 | 105–122.5 |
| 8 | `anak_balita` | Anak Balita | Siang | 30–35% | 405–473 | 6–7 | 13.5–15.8 | 64.5–75.3 |
| 9 | `anak_balita_13_59` | Anak Balita Usia 13–59 Bulan | Siang | 20–25% | 270–338 | 4–5 | 9–11.3 | 43–53.8 |
| 10 | `balita_6_11` | Balita 6–11 Bulan | Siang | 30–35% | 240–280 | 4.5–5.2 | 10.5–12.2 | 31.5–36.7 |
| 11 | `ibu_hamil` | Ibu Hamil | Siang | 30–35% | 753–879 | 22.1–25.8 | 20.2–23.6 | 118.5–138.3 |
| 12 | `ibu_menyusui` | Ibu Menyusui | Siang | 30–35% | 782–912 | 26.3–30.6 | 20.2–23.5 | 123–143.5 |

- **Aturan Evaluasi:** capaian gizi dinilai terhadap rentang `90%–110%` dari target Juknis (Kurang / Memenuhi / Lebih).

---

### PANEL 3 — UPDATE DATA PM / PENERIMA MANFAAT (`PenerimaManfaatTab.tsx`)
**Fungsi Utama:** Mencatat jumlah penerima manfaat harian per tanggal & per unit (Sekolah, Posyandu 3B, Tenaga Pendidikan, Sampel) sebagai pengali otomatis kebutuhan bahan baku & biaya di **Food Cost** dan **PO Bahan Baku**.

- **4 Tab Mode Input (`InputModeTab`):** `"sekolah" | "tiga_b" | "tenaga" | "sampel"`.
- **13 Kelompok Sasaran Default (`DEFAULT_SASARAN_LIST`):**
  - `balita_6_11`, `anak_balita_13_59`, `anak_balita`, `tk_paud_lb`, `sd_kelas_1_3`, `sd_kelas_4_6`, `smp_mts_smplb`, `sma_smk_ma`, `pendidik`, `tenaga_kependidikan`, `ibu_hamil`, `ibu_menyusui`, `sampel`.
- **Struktur Data Harian (`HariPM`):**
  - `hariKe`, `tanggal` (`YYYY-MM-DD`).
  - `sasaran[]` (`KelompokSasaranPM`): `id`, `label`, `porsiKecil`, `porsiBesar`, `alergiKecil`, `alergiBesar`.
  - `uraian[]` (`UraianSasaranPM`): `id`, `nama` (sekolah/desa/posyandu/unit), `tipeUnit` (`sekolah | tiga_b | tenaga | sampel`), `kategori` (`tk_paud_lb | sd_mi_slb | smp_mts_smplb | sma_smk_ma | pendidik | tenaga_kependidikan | posyandu_3b | sampel`), `balitaTargetId`, `bumil`, `busui`, `porsiBesar`, `porsiKecil`, `alergiBesar`, `alergiKecil`, `sampelBesar`, `sampelKecil`.
- **Logika Penting:**
  - Mode pilihan sampel (`SampelChoiceMode`): `"none" | "besar" | "kecil" | "both"`.
  - Salin data PM antar tanggal / terapkan ke seluruh hari kerja dalam periode.
  - Pool data per tanggal (`harianPmByDate`) agar tidak hilang saat durasi jadwal berubah.
  - Validasi kelengkapan sebelum lanjut ke Master Menu (`pmValidation.ts`).
- **Notifikasi:** `Data telah tersimpan.`

---

### PANEL 4 — MASTER MENU (`MasterMenuTab.tsx`)
**Fungsi Utama:** Perencanaan jadwal & siklus menu multi-paket yang menghasilkan daftar tanggal aktif global (`periodeDates`) dan uraian bahan awal menuju **Sandbox Gizi**, **Food Cost**, **IKSS**, dan **SOP**.

- **Konfigurasi Jadwal (`MasterMenuScheduleConfig`):**
  - `durationType`: `"1_hari" | "1_minggu" | "2_minggu" | "3_minggu" | "4_minggu" | "1_bulan"`.
  - `startDate` (`YYYY-MM-DD`), `calendarMonth` (`YYYY-MM`), `workDaysPerWeek` (`5 | 6 | 7`), `periodeDates[]`, `holidayDates[]`.
- **Paket Menu (`MasterMenuPlan`):**
  - `id`, `title`, `dietType` (`"Standar" | "Alergi" | "Kering" | "MP-ASI"`).
  - `sasaranIds[]` & `sasaranIdsByDate`.
  - `days[]` & `daysByDate` berisi objek `MenuItem`:
    - `namaMenu`, `karbohidrat`, `laukHewani`, `laukNabati`, `sayur`, `buah`, `susu`, `buahSusu`, `bahanList[]` (opsional rincian bahan otomatis).
- **Fitur Utama:**
  - Buat/duplikasi/hapus banyak paket menu (mis. Usia Sekolah Standar, Porsi Kecil, Alergi, Kering, MP-ASI).
  - Pemetaan otomatis tanggal kerja tanpa hari libur (`menuSchedule.ts`).
  - Tombol **Kirim ke Food Cost** (menyimpan `lastSentAt`) yang mempopulasikan `namaMenu` & bahan awal (dengan pencocokan otomatis TKPI via `tkpiAutoMatch.ts`).
- **Notifikasi:** `Proses menyimpan perubahan.` → `Data profil berhasil diperbarui.` / `Gagal menyimpan perubahan.`

---

### PANEL 5 — SANDBOX GIZI / CEK GIZI (`CekGiziTab.tsx`)
**Fungsi Utama:** Laboratorium uji coba komposisi menu sebelum diterapkan ke Food Cost, dilengkapi pustaka **Koleksi Menu** dan **Standar Resep**.

- **Struktur Data:**
  - Baris input (`CekGiziInput`): `id`, `namaMenu`, `tkpiId`, `berat` (gram BB), `urt`, `hargaSatuan`, `bdd`.
  - **Koleksi Menu (`SandboxMenuCollection`):** `id`, `namaMenu`, `sourceLabel`, `masterMenuPlanId`, `jenisMenu`, `sasaranIds[]`, `rujukanAkgType`, `items[]`, `nutritionSummary` (`energi`, `protein`, `lemak`, `kh`, `serat`, `estHargaPorsi`), `catatan`, `savedAtIso`, `updatedAtIso`.
  - **Standar Resep (`StandarResep`):** 6 kategori (`karbohidrat`, `protein_hewani`, `protein_nabati`, `sayur`, `buah`, `susu`), `targetPorsi` (`besar | kecil | umum`), `items[]`, `nutritionSummary`.
- **Fitur Utama:** Pencarian cepat TKPI 2020 (`SearchableTkpiDropdown`), popover hitung harga satuan (`PriceCalculatorPopover`), evaluasi instan terhadap Juknis 2025, dan tombol **Terapkan ke Food Cost**.
- **Notifikasi:** `Data telah tersimpan.`

---

### PANEL 6 — NILAI GIZI & FOOD COST (`FoodCostTab.tsx` + `FoodCostAkg2025Panel.tsx`)
**Fungsi Utama:** Perhitungan inti nilai gizi per porsi, berat kotor (BK), kebutuhan belanja total, buffer %, bumbu %, biaya per porsi, dan kelayakan terhadap Juknis 2025.

- **Struktur Data Harian (`FoodCostDay`):**
  - `jenisMenu`: `"Basah" | "Alergi" | "Kering" | "MP-ASI" | "3B-Basah" | "3B-Alergi" | "3B-Kering"`.
  - `hariKe`, `tanggal`, `namaMenu`, `isCustomNamaMenu`, `sasaranIds[]`, `masterMenuPlanId`.
  - Mode Kerja (`activeMode`):
    - **`"porsi"`:** dua tabel (`porsiBesarBahan[]`, `porsiKecilBahan[]`) dengan override `customPmBesarCount` / `customPmKecilCount`.
    - **`"kategori"`:** banyak entri fleksibel (`categoryEntries[]` — `FoodCostCategoryEntry`) per kelompok sasaran dengan override `akgType`, `akgMode`, `nutrientModes`, `customAkgValues`, `kriteriaPm`, `bufferPct`, `customPmCount`.
  - Pengaturan Persentase: `bufferPct` (mis. `2.5%`, `3%`, `5%`, atau custom), `bumbuPct` (default `10%` atau custom).
- **Struktur Bahan Baku (`BahanMakananInput`):**
  - `id`, `tkpiId`, `nama`, `beratBB` (desimal utuh mis. `0.5` gram), `urt`, `hargaSatuan`, `bdd` (override %), `customSerat`.
  - Satuan alternatif & formula harga: `potong`, `ekor`, `buah`, `butir`, `formula` (`"kg" | "potong" | "ekor" | "buah" | "butir"`).
  - Pengaturan Buffer per bahan: `bufferBase` (`kg | potong | ekor | custom`), `bufferCustomVal`, `jumlahBufferChoice`, `jumlahBufferCustomVal`.
- **Rumus Inti (`src/utils/calc.ts`):**
  - `Berat Kotor (BK) = beratBB / (bdd / 100)`
  - `Kebutuhan Total (kg) = (BK × jumlahPM) / 1000`
  - `Gizi per Bahan = (nilai_TKPI_per_100g × beratBB) / 100` (18 zat gizi: energi, protein, lemak, KH, serat, abu, Ca, P, Fe, Na, K, Cu, Zn, retinol, β-karoten, thiamin, riboflavin, niasin, vit C)
  - `Harga Total = sesuai formula (kg / potong / ekor / buah / butir)`
  - `Subtotal = Total Bahan + Buffer Cost + Bumbu Cost` → `Cost per Porsi = Subtotal / jumlahPM`
- **Panel Pembanding (`FoodCostAkg2025Panel.tsx`):** indikator warna otomatis rentang `90%–110%` Juknis BGN No. 401.1/2025.
- **Output:** Cetak/PDF/Word/Excel, dan menjadi sumber langsung untuk **PO Bahan Baku**, **Menu IKSS**, dan **Form SOP**.

---

### PANEL 7 — PO BAHAN BAKU / NOTA PESANAN LOGISTIK (`NotaPesananLogistikTab.tsx`)
**Fungsi Utama:** Menghasilkan lembar Purchase Order (PO) / Nota Pesanan bahan makanan & bumbu yang otomatis menarik total kebutuhan dari **Food Cost** dan **Update Data PM**.

- **3 Sheet Bawaan (`DEFAULT_BUILTIN_SHEETS`) + Sheet Custom:**
  1. `sheet_otomatis` (`kind: "otomatis"`) — *Nota Otomatis (Semua Bahan)* → kepada: *Penyedia Logistik Bahan Makanan*.
  2. `sheet_bahan_baku` (`kind: "bahan_baku"`) — *Nota Bahan Baku Utama* → kepada: *Penyedia Bahan Baku Utama*.
  3. `sheet_bumbu` (`kind: "bumbu"`) — *Nota Bahan Baku Bumbu* → kepada: *Penyedia Bahan Baku Bumbu & Rempah*.
  4. `custom` — pengguna dapat menambah/edit nota pesanan khusus (pemasok berbeda).
- **Struktur Baris PO (`NotaItem`):**
  - `id`, `nama`, `jumlah`, `satuan`, `hargaSatuan`.
  - Akumulasi lintas satuan dari Food Cost: `sumKg`, `sumPotong`, `sumEkor`, `sumButir`.
  - Pemilih satuan PO dinamis: `selectedUnitType` (`"foodcost" | "kg" | "potong" | "ekor" | "custom"`), `customUnit`, `defaultUnit`.
- **Struktur Metadata Nota (`NotaSheetMeta`):** `id`, `title`, `kind`, `kepada`, `subtitle`.
- **Fitur Utama:** Filter rentang tanggal/hari, edit harga satuan & kuantitas PO, total rupiah otomatis, KOP + blok TTD otomatis, cetak/ekspor gambar & PDF/Word.
- **Notifikasi:** `Data telah tersimpan.`

---

### PANEL 8 — MENU IKSS / IKK (`IkssMenuTab.tsx`)
**Fungsi Utama:** Rekap **Indeks Ketersediaan / Kualitas Sajian & Nilai Gizi Harian** serta dokumentasi foto menu siap cetak/posting/arsip.

- **2 Sub-Tampilan (`activeSubView`):**
  1. `"nilai_gizi"` — Tabel rekap nilai gizi harian (Tanggal, Nama Menu, Energi, Protein, Lemak, KH, Serat, Jumlah PM, % vs AKG) per kelompok sasaran.
  2. `"foto_menu"` — Galeri & posting foto dokumentasi menu harian (`dailyPosts` + tombol *autoPostOnUpload*).
- **Struktur Data (`IkssDataState`):**
  - `selectedFoodCostTypes[]`, `selectedSasaranIds[]`, `customCategoryTitle`, `customPeriodeLabel`, `showKopOnIkss`, `customDayCount`.
  - **Multi-Worksheet (`worksheetConfigs[]`):** cetak/arsip banyak lembar kelompok sasaran sekaligus (`id`, `title`, `sasaranIds[]`, `foodCostTypes[]`, `customDayCount`, `akgOverride`).
  - **Override Identitas (`identityOverride`):** `namaLembaga`, `idSPPG`, `alamat`, `kabKota`, `provinsi`, `namaAhliGizi`, `noHpSPPI`.
  - **Override AKG (`akgOverride`):** `label`, `energi`, `protein`, `lemak`, `kh`, `serat`.
  - **Override Harian (`dayOverrides`):** keyed `${groupKey}__day_${hariKe}` untuk edit manual `tanggal`, `namaMenu`, gizi, `jumlahManfaat`.
  - **Metadata Posting (`dailyPosts`):** `posted`, `postedAt`, `dateStr`, `caption`, `customMenuName`.
  - **Penyimpanan Foto Terpisah (`ikssPhotoStore.ts`):** foto dikompres (`mediaCompress.ts`) lalu disimpan di IndexedDB + batch cloud agar state utama tidak meluap.
- **Notifikasi:** `Data telah tersimpan.`

---

### PANEL 9 — SEMUA FORM SOP (7 SUB-FORM LENGKAP) (`FormSopTab.tsx`)
**Fungsi Utama:** Mengelola 7 formulir pengendalian mutu & keamanan pangan SPPG dengan pengisian otomatis dari **Master Menu**, **Food Cost**, **PM**, dan **Profil SPPG**.

- **Kontrol Umum (`SopDataState`):**
  - `activeSubTab`, `activeMonth` (`YYYY-MM`), `dateMode` (`"bulan_aktif" | "siklus"`), `workDaysPerWeek` (`5 | 6 | 7`).
  - Mode pemilihan sasaran (`sasaranSelectionMode`): `"kategori_pm" | "paket_menu"` (`selectedPlanIds[]` / `selectedCategoryIds[]`).
  - `selectedSubTabs[]` untuk cetak/arsip massal, `showKop`, `showDigitalTtd`.
- **Rincian 7 Sub-Form SOP (`SopSubTabId`):**
  1. **`organoleptik` (Form Uji Organoleptik)**
     - Meta: `lampiranLabel`, `kelompokSasaranLabel`, `namaPemeriksa`, `tempatPemeriksaan`, `namaTempatPemeriksa`, `tanggalLabel`, `waktuJam`, `zonaWaktu` (`WIB | WITA | WIT`), `jabatanPemeriksa`, `signLocationDateLabel`, `kesimpulan` (`aman | tidak_aman | belum`), `blanko`.
     - Baris (`SopOrganoleptikDishRow`): `namaHidangan`, `rasa`, `warna`, `aroma`, `tekstur`, `waktuUji`, `ket`.
     - Mode TTD: `"petugas" | "ttd_profil"`.
  2. **`pemorsian` (Form Pemorsian & Gramasi)**
     - Meta: `lampiranLabel`, `kelompokSasaranLabel`, `namaSppg`, `idSppg`, `tanggalLabel`, `siklusMenu`, `pemeriksaPrefix`, `jabatanPemeriksa`, `namaPemeriksa`, `blanko`.
     - Baris (`SopPemorsianRow`): `komponenMenu`, `standarGramasi`, `sampel1`, `sampel2`, `sampel3`, `rataRata` (hitung otomatis), `keterangan`.
     - Mode TTD: `"pengawas_gizi" | "ttd_profil"`.
  3. **`sampel` (Form Pengambilan / Label Sampel Makanan)**
     - Konfigurasi: `sampelNomorPrefix`, `sampelTeams[]` (`id`, `label`, `members[]`), `sampelMetaByPlan` (`lampiranLabel`, `nomorFull`, `periodeBulan`, `tahun`).
     - Baris (`SopSampelRowRecord`): `tanggalLabel`, `pengantaran`, `namaPetugas`, `namaMakanan`, `parafChecked`, serta dukungan multi-kloter (`extraKloter[]`).
  4. **`penyimpanan` (Form Penyimpanan & Pemusnahan Sampel)**
     - Konfigurasi: `penyimpananDefaultJumlah`, `penyimpananDefaultJamMasuk`, `penyimpananDefaultJamKeluar`, `penyimpananRetentionDays`, `penyimpananVerifikatorRole`.
     - Baris (`SopPenyimpananRowRecord`): `kodeIdentitas`, `jumlahSampel`, `kondisi` (`"OK" | "NOK" | ""`), `namaPenanggungJawab`, `masukTanggal`, `masukJam`, `keluarTanggal`, `keluarJam`.
     - Mode TTD: `"verifikasi_gambar1" | "kotak_tabel" | "ttd_profil" | "kotak_verifikasi"`.
  5. **`suhu_masak` (Form Monitoring Suhu Masak)**
     - Meta: `suhuMetaByKey` (`bulanLabel`, `kelompokSasaranLabel`, `verifikatorJabatan`, `verifikatorNama`), `suhuRandomSeedNonce` (bantu generator suhu acak realistis di rentang aman).
     - Baris (`SopSuhuDishRow`): `namaMakanan`, `suhu`, plus `parafChecked` per tanggal.
  6. **`pendinginan` (Form Monitoring Pendinginan Makanan)**
     - Meta: `kelompokSasaranLabel`, `namaSppg`, `tanggalLabel`, `petugas`, `verifikator`, `juruMasakNama`, `ahliGiziNama`, `kepalaSppgNama`, `blanko`.
     - Baris (`SopPendinginanRow`): `tahap`, `jenisMenu`, `namaMenuOlahan`, `jumlahProduksi`, `mulaiPukul`, `mulaiSuhu`, `selesaiPukul`, `selesaiSuhu`, `durasiMenit`, `suhuRuang`, `keterangan`, `parafChecked`.
     - Mode TTD: `"tabel_3_kolom" | "ttd_profil"`.
  7. **`suhu_ompreng` (Form Monitoring Suhu Ompreng / Pemorsian Akhir)**
     - Struktur baris sama dengan `suhu_masak` (`SopSuhuDateRecord` + `SopSuhuDishRow`: `namaMakanan`, `suhu`, `parafChecked`), disimpan terpisah di `suhuOmprengByDate`.
- **Aturan Simpan Sangat Krusial:** Setiap aksi simpan perubahan SOP memunculkan dialog konfirmasi **`Simpan perubahan SOP?`** (tanpa `window.confirm` browser, gunakan modal in-app), lalu notifikasi **`SOP telah diperbarui.`**.

---

### PANEL 10 — PANEL PENDUKUNG & EKSPOR
- **Dashboard & Output (`DashboardOutputs.tsx`):** ringkasan eksekutif progres harian, kartu kelengkapan 7 panel (`CompletenessChecklistCard`), dan pintasan cepat.
- **Arsip Dokumen (`ArsipTab.tsx` + `ArsipExportPreviewModal.tsx`):** menyimpan snapshot otomatis & manual (`SavedDocArchive` untuk `ikss` dan `sop`), fitur buka kembali (`restoreConfig`), ekspor Word `.docx` (`wordExport.ts`), PDF (`archivePdf.ts`), dan Google Docs (`googleDocs.ts`).
- **Database TKPI 2020 (`tkpiData.ts` + `tkpi2020.json`):** katalog pencarian bahan pangan + dukungan bahan custom (`isCustom`).
- **Handbook SPPG (`HandbookTab.tsx`):** panduan operasional + desain/ekspor cover poster.
- **Panel Admin (`AdminPanel.tsx`):** manajemen pengguna, persetujuan (ACC), masa aktif, pelacakan perangkat, logo global, log audit, dan sinkronisasi Google Sheets.
- **Setup Database (`DatabaseCommandPanel.tsx`):** pemantauan status Firestore vs Supabase, login Supabase (Tautan/Kode OTP + Cek Sesi + Google OAuth), failover GitHub/Server Vault, dan matriks ukuran partisi per tanggal.

---

## C. Kerangka Master Prompt Siap Salin untuk Google AI Studio

Salin dan jalankan **satu per satu (disarankan agar rapi)** atau gunakan **Prompt Ringkas All-in-One** di bagian paling bawah.

### Prompt Tahap 1 — Fondasi, Layout, Profil SPPG & Juknis 2025
```text
Buatkan aplikasi web React + TypeScript + Tailwind CSS v4 bernama SISPERMBG (Sistem Perencanaan & Pelaporan SPPG/MBG) dengan bahasa Indonesia.

Gunakan layout dashboard profesional, bersih, responsif, tanpa popup alert/confirm bawaan browser (gunakan toast & modal in-app).
Sertakan navigasi tab utama:
1. Dashboard & Output
2. Profil SPPG
3. Rujukan Juknis 2025
4. Update Data PM
5. Master Menu
6. Sandbox Gizi
7. Nilai Gizi & Food Cost
8. PO Bahan Baku
9. Menu IKSS (IKK)
10. Form SOP
11. Arsip Dokumen

Implementasikan dulu:
- Bilah kontrol global di bagian atas: pemilih tanggal aktif, hari perencanaan, hari kerja (5/6/7 hari), indikator status simpan (Tersimpan/Menyimpan/Offline/Gagal), tombol kunci panel, dan penyimpanan tahap terakhir di localStorage.
- Sistem notifikasi standar: "Proses menyimpan perubahan.", "Data profil berhasil diperbarui.", "Gagal menyimpan perubahan.", "Data telah tersimpan.", konfirmasi modal "Simpan perubahan SOP?", sukses "SOP telah diperbarui.", error umum "Gagal menyimpan data. Periksa koneksi Anda.".
- Panel **Profil SPPG** lengkap: identitas lembaga (idSPPG, namaLembaga, alamat, kabKota, provinsi, noHpSPPI, tahunAnggaran), 7 field pejabat/tim (namaKepala, namaAhliGizi, namaYayasan, ketuaYayasan, namaAkuntan, namaChef, namaAsistenLapangan), konfigurasi KOP surat terpadu (logo kiri/kanan + lebar px + toggle dokumen tertaut), konfigurasi TTD digital 6 peran (gambar/kanvas TTD + ukuran + toggle dokumen), dan tombol cetak/pratinjau A4/F4.
- Panel **Rujukan Juknis 2025** berisi 12 kelompok sasaran resmi Juknis BGN No. 401.1/2025 (TK/PAUD/LB, SD 1-3, SD 4-6, SMP, SMA, Pendidik, Tenaga Pendidikan, Anak Balita, Anak Balita 13-59 bln, Balita 6-11 bln, Ibu Hamil, Ibu Menyusui) lengkap dengan energi/protein/lemak/KH min-max dan % AKG.
```

### Prompt Tahap 2 — Update Data PM, Master Menu & Sandbox Gizi
```text
Lanjutkan aplikasi SISPERMBG dengan menambahkan 3 panel berikut yang saling terhubung secara real-time:

1. **Update Data PM (Penerima Manfaat):**
   - 4 mode tab input: Sekolah, 3B (Bumil/Busui/Balita), Tenaga Pendidikan, Sampel.
   - 13 kelompok sasaran standar (porsi kecil, porsi besar, alergi kecil, alergi besar).
   - Data tersimpan per tanggal (`harianPmByDate`) dengan rincian per unit (nama sekolah/desa/posyandu, porsiBesar, porsiKecil, alergiBesar, alergiKecil, sampelBesar, sampelKecil, bumil, busui).
   - Fitur salin data ke seluruh tanggal aktif dan validasi kelengkapan.

2. **Master Menu:**
   - Pengaturan jadwal: durasi (1_hari, 1_minggu, 2_minggu, 3_minggu, 4_minggu, 1_bulan), tanggal mulai, hari kerja per minggu (5/6/7), daftar tanggal libur.
   - Multi-paket menu (tipe diet: Standar, Alergi, Kering, MP-ASI) dengan mapping sasaranIds.
   - Input per hari/tanggal: namaMenu, karbohidrat, laukHewani, laukNabati, sayur, buah, susu, buahSusu.
   - Tombol "Kirim ke Food Cost" untuk menyinkronkan menu & komponen ke modul Nilai Gizi & Food Cost.

3. **Sandbox Gizi (Cek Gizi):**
   - Dropdown pencarian cepat bahan pangan (dataset TKPI sampel + dukungan bahan custom).
   - Input berat BB (gram, dukung desimal), URT, BDD %, harga satuan.
   - Kalkulasi gizi & estimasi biaya otomatis + perbandingan terhadap Rujukan Juknis 2025.
   - Fitur Koleksi Menu dan Standar Resep (6 kategori: karbohidrat, protein_hewani, protein_nabati, sayur, buah, susu) serta tombol "Terapkan ke Food Cost".
```

### Prompt Tahap 3 — Nilai Gizi & Food Cost + PO Bahan Baku
```text
Lanjutkan aplikasi SISPERMBG dengan menambahkan:

1. **Nilai Gizi & Food Cost:**
   - Terhubung ke Master Menu, Update Data PM, dan Rujukan Juknis 2025.
   - Dua mode: mode "Porsi" (Porsi Besar & Porsi Kecil) dan mode "Kategori" (multi-entri kelompok sasaran bebas).
   - Jenis menu: Basah, Alergi, Kering, MP-ASI, 3B-Basah, 3B-Alergi, 3B-Kering.
   - Input bahan baku per baris: pencarian TKPI, berat BB desimal (mis. 0.5), BDD % (bisa override), URT, potong/ekor/buah/butir, formula harga (kg/potong/ekor/buah/butir), harga satuan, buffer % (2.5/3/5/custom), bumbu % (default 10%).
   - Rumus otomatis: BK = BB / (BDD/100), Total Kebutuhan Kg = (BK × Jumlah PM)/1000, gizi per 100g, subtotal bahan + buffer + bumbu, dan biaya per porsi.
   - Panel pembanding AKG Juknis 2025 dengan status warna otomatis rentang 90%–110%.

2. **PO Bahan Baku (Nota Pesanan Logistik):**
   - Otomatis menarik daftar & akumulasi kuantitas bahan dari Food Cost sesuai rentang tanggal/hari yang dipilih.
   - 3 sheet bawaan: Nota Otomatis (Semua Bahan), Nota Bahan Baku Utama, Nota Bahan Baku Bumbu, ditambah kemampuan membuat Sheet Custom per pemasok.
   - Pilihan satuan PO dinamis per bahan (foodcost, kg, potong, ekor, custom), edit harga/kuantitas, total harga rupiah otomatis, blok KOP + TTD dari Profil SPPG, dan tampilan siap cetak.
```

### Prompt Tahap 4 — Menu IKSS (IKK) & Semua 7 Form SOP
```text
Lanjutkan aplikasi SISPERMBG dengan menambahkan:

1. **Menu IKSS (IKK):**
   - 2 sub-tampilan: "Nilai Gizi" (tabel rekap gizi harian vs AKG per kelompok sasaran) dan "Foto Menu" (unggah/kompres foto dokumentasi menu harian + status posting).
   - Dukungan multi-worksheet (beberapa kelompok sasaran sekaligus), override identitas SPPG/AKG/baris harian per lembar, dan KOP + TTD otomatis.
   - Simpan foto terpisah di IndexedDB agar penyimpanan utama tetap ringan.

2. **Form SOP (7 Sub-Form Lengkap):**
   - Kontrol global: bulan aktif, mode tanggal (bulan_aktif / siklus), hari kerja (5/6/7), pilihan sasaran (kategori_pm / paket_menu), toggle KOP & TTD digital, serta pilih banyak sub-form untuk cetak/arsip massal.
   - Buat 7 sub-form lengkap:
     1) **Organoleptik**: namaHidangan, rasa, warna, aroma, tekstur, waktuUji, ket, kesimpulan (aman/tidak_aman/belum).
     2) **Pemorsian**: komponenMenu, standarGramasi, sampel1, sampel2, sampel3, rataRata otomatis, keterangan.
     3) **Sampel Makanan**: nomorFull, tim petugas, pengantaran, namaPetugas, namaMakanan, parafChecked, dukungan extraKloter.
     4) **Penyimpanan Sampel**: kodeIdentitas, jumlahSampel, kondisi (OK/NOK), penanggung jawab, masukTanggal/Jam, keluarTanggal/Jam, retensi hari.
     5) **Suhu Masak**: namaMakanan, suhu, parafChecked per tanggal.
     6) **Pendinginan**: tahap, jenisMenu, namaMenuOlahan, jumlahProduksi, mulaiPukul/Suhu, selesaiPukul/Suhu, durasiMenit, suhuRuang, keterangan, parafChecked.
     7) **Suhu Ompreng**: namaMakanan, suhu, parafChecked per tanggal.
   - Wajib tampilkan modal konfirmasi in-app "Simpan perubahan SOP?" sebelum menyimpan perubahan SOP, lalu tampilkan notifikasi "SOP telah diperbarui.".
```

### Prompt Tahap 5 — Arsip, Ekspor Dokumen & Persistensi Database
```text
Lengkapi aplikasi SISPERMBG dengan:
- **Arsip Dokumen**: simpan snapshot otomatis/manual dari Menu IKSS dan 7 Form SOP, fitur buka kembali (restore), serta ekspor ke cetak A4/F4, PDF, dan Word (.docx) dengan KOP surat dan TTD digital otomatis dari Profil SPPG.
- **Dashboard & Output**: kartu ringkasan progres harian dan daftar periksa kelengkapan seluruh panel (Profil, PM, Master Menu, Food Cost, PO, IKSS, SOP).
- **Persistensi Data**: autosave terstruktur ke database cloud (Firestore/Supabase sesuai setup), simpan draf offline lokal di IndexedDB/localStorage, dan jaga sesi login tetap aktif + pulihkan panel & tanggal terakhir saat aplikasi dibuka kembali.
```

### Prompt Ringkas All-in-One (Jika Ingin Build Sekaligus)
```text
Bangun aplikasi web SISPERMBG (React + TypeScript + Tailwind CSS v4, Bahasa Indonesia) untuk manajemen operasional & gizi SPPG/MBG dengan alur data terintegrasi end-to-end:
1) Profil SPPG (identitas lembaga, 7 pejabat, KOP surat terpadu, TTD digital 6 peran, kunci panel).
2) Rujukan Juknis BGN No. 401.1/2025 (12 kelompok sasaran resmi dengan rentang energi/protein/lemak/KH & % AKG).
3) Update Data PM (4 mode: Sekolah, 3B, Tenaga, Sampel; 13 kelompok sasaran; data harian per tanggal).
4) Master Menu (durasi 1 hari–1 bulan, hari kerja 5/6/7, multi-paket Standar/Alergi/Kering/MP-ASI, kirim otomatis ke Food Cost).
5) Sandbox Gizi (TKPI, Koleksi Menu, Standar Resep 6 kategori, terapkan ke Food Cost).
6) Nilai Gizi & Food Cost (mode Porsi & Kategori, BB desimal, BDD/BK, buffer %, bumbu %, 5 formula harga satuan, komparasi AKG 90–110%).
7) PO Bahan Baku / Nota Pesanan Logistik (3 sheet bawaan: Otomatis, Bahan Baku Utama, Bumbu + sheet custom, pilihan satuan dinamis, total rupiah).
8) Menu IKSS / IKK (2 sub-tampilan: Rekap Nilai Gizi & Galeri Foto Menu harian, multi-worksheet, override harian, foto di IndexedDB).
9) Form SOP lengkap 7 sub-form: Organoleptik, Pemorsian, Sampel Makanan, Penyimpanan Sampel, Suhu Masak, Pendinginan, dan Suhu Ompreng (wajib modal konfirmasi "Simpan perubahan SOP?" sebelum simpan).
10) Arsip Dokumen & Dashboard Output (snapshot otomatis/manual, restore, cetak A4/F4, ekspor PDF/Word, cek kelengkapan 7 panel).

Gunakan kontrol tanggal kerja global, autosave + pemulihan tahap kerja terakhir, tanpa alert/confirm browser bawaan, serta pesan notifikasi standar: "Proses menyimpan perubahan.", "Data profil berhasil diperbarui.", "Gagal menyimpan perubahan.", "Data telah tersimpan.", "Simpan perubahan SOP?", "SOP telah diperbarui.", dan "Gagal menyimpan data. Periksa koneksi Anda.".
```
