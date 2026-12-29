# Panduan Migrasi SISPERMBG ke Google Apps Script Web App (Database Google Sheets Otomatis)

Paket ini berisi aplikasi web mandiri yang berjalan 100% di **Google Apps Script** dengan database otomatis di **Google Sheets** (gratis, tanpa batas kuota Firebase/Supabase, dan mudah dibagikan lewat satu tautan Web App).

## Isi Berkas
- `gas-webapp/Code.gs` — Backend Google Apps Script (setup database otomatis 9 modul, 12 standar baku Rujukan Juknis 2025, CRUD aman dengan `LockService`, log sinkronisasi, dan ekspor CSV).
- `gas-webapp/Index.html` — Antarmuka Web App siap pakai (responsif, formulir otomatis tambah/edit/hapus, pencarian, unduh CSV, serta konfirmasi & notifikasi standar).

---

## Langkah 1 — Buat Proyek Google Apps Script
1. Buka **[https://script.google.com](https://script.google.com)** dengan akun Google Anda.
2. Klik **New project** (Proyek baru) lalu beri nama, misalnya **SISPERMBG Web App**.

*(Opsional: jika ingin terikat langsung ke Google Sheet yang sudah ada, buka Google Sheet tersebut → menu **Extensions → Apps Script**. Script akan otomatis menggunakan spreadsheet tersebut.)*

---

## Langkah 2 — Masukkan `Code.gs` dan `Index.html`
1. Pada file default **`Code.gs`**, hapus seluruh isinya lalu tempel seluruh kode dari `gas-webapp/Code.gs`.
2. Klik tanda **`+`** di samping *Files* → pilih **HTML**.
3. Beri nama tepat **`Index`** (huruf besar `I`, tanpa `.html` — Apps Script akan otomatis menyimpannya sebagai `Index.html`).
4. Hapus seluruh isi default lalu tempel seluruh kode dari `gas-webapp/Index.html`.
5. Tekan **Ctrl+S** (atau ikon simpan).

---

## Langkah 3 — Jalankan Setup Database Otomatis
Anda bisa memilih salah satu cara berikut:

- **Cara A (Dari Editor):**
  1. Pada toolbar atas editor Apps Script, pilih fungsi **`setupDatabaseOtomatis`**.
  2. Klik **Run** (Jalankan).
  3. Saat diminta izin (*Authorization required*), klik **Review permissions** → pilih akun Google Anda → **Advanced** → **Go to SISPERMBG Web App (unsafe)** → **Allow**.
  4. Selesai! Spreadsheet **SISPERMBG Database Otomatis** langsung terbentuk lengkap dengan 10 sheet (`Profil_SPPG`, `Rujukan_Juknis_2025` berisi 12 baris resmi, `Penerima_Manfaat`, `Master_Menu`, `Sandbox_Gizi`, `Nilai_Gizi_Food_Cost`, `PO_Bahan`, `Menu_IKSS`, `Form_SOP`, dan `Log_Sinkronisasi`).

- **Cara B (Dari Web App):**
  Lakukan **Langkah 4** terlebih dahulu, buka URL Web App, lalu klik tombol **Setup Database Otomatis**.

---

## Langkah 4 — Deploy sebagai Web App
1. Di kanan atas editor Apps Script, klik **Deploy → New deployment**.
2. Klik ikon roda gigi di samping *Select type* → pilih **Web app**.
3. Atur:
   - **Description:** `SISPERMBG Web App v1`
   - **Execute as:** `Me` (email Anda)
   - **Who has access:** pilih **`Anyone`** (siapa saja dengan tautan) atau **`Only myself`** (khusus Anda).
4. Klik **Deploy** → salin **Web app URL**.
5. Buka tautan tersebut di browser HP atau laptop Anda.

---

## Langkah 5 — Memindahkan Data CSV dari Aplikasi Lama ke Google Sheets
Jika Anda sudah mengunduh CSV sampel/ekspor dari Sispermbg (`supabase/samples/*.csv`):
1. Klik tombol **Buka Google Sheet ↗** di header Web App.
2. Pilih tab sheet tujuan (contoh: `Master_Menu`).
3. Klik menu **File → Import → Upload** → pilih file CSV yang sesuai (mis. `04_master_menu.csv`).
4. Pada *Import location*, pilih **Append to current sheet** (lalu hapus baris header ganda jika ikut masuk).
5. Kembali ke Web App lalu klik **Muat Ulang** — seluruh data langsung tampil!

---

## Tips Pembaruan & Pemecahan Masalah
- **Setelah mengedit `Code.gs` atau `Index.html`**, selalu klik **Deploy → Manage deployments → Edit (ikon pensil) → Version: New version → Deploy** agar URL Web App menampilkan versi terbaru.
- **Ingin mengisi data contoh cepat?** Klik tombol **Isi Data Sampel** di header Web App (hanya mengisi modul yang masih kosong; aman tidak menimpa data Anda).
- **Database hilang atau ingin ganti Spreadsheet?** Hapus properti `SISPERMBG_SPREADSHEET_ID` di **Project Settings → Script Properties**, lalu jalankan ulang **Setup Database Otomatis**.
