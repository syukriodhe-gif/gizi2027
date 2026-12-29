/**
 * ============================================================================
 * SISPERMBG — Google Apps Script Web App & Auto-Setup Database Google Sheets
 * Versi: 1.0.0
 *
 * CARA PAKAI SINGKAT:
 * 1. Buka https://script.google.com -> Proyek Baru.
 * 2. Ganti isi Code.gs dengan seluruh kode file ini.
 * 3. Buat file HTML baru bernama "Index" (Index.html), tempel isi Index.html.
 * 4. Klik "Deploy" -> "New deployment" -> pilih "Web app".
 *    - Execute as: Me
 *    - Who has access: Anyone (atau Only myself / sesuai kebutuhan tim)
 * 5. Buka URL Web App -> klik tombol "Setup Database Otomatis".
 *    (Atau jalankan fungsi setupDatabaseOtomatis() langsung dari editor GAS.)
 * ============================================================================
 */

const PROP_SHEET_ID = 'SISPERMBG_SPREADSHEET_ID';
const DEFAULT_DB_NAME = 'SISPERMBG Database Otomatis';

/**
 * Definisi skema resmi 9 modul Sispermbg (+ Log_Sinkronisasi).
 * Seluruh header disinkronkan 1:1 dengan skema & CSV Sispermbg.
 */
const MODULE_SCHEMAS = {
  Profil_SPPG: {
    label: 'Profil SPPG',
    keyField: 'id',
    color: '#0f766e',
    headers: [
      'id', 'user_id', 'id_sppg', 'nama_lembaga', 'alamat', 'kab_kota',
      'provinsi', 'no_hp_sppi', 'nama_kepala', 'nama_ahli_gizi',
      'nama_yayasan', 'ketua_yayasan', 'nama_akuntan', 'nama_chef',
      'nama_asisten_lapangan', 'tahun_anggaran', 'awal_periode_berikutnya',
      'kop_line1', 'kop_line2', 'paper_size', 'onboarding_completed',
      'is_locked', 'updated_at'
    ]
  },
  Rujukan_Juknis_2025: {
    label: 'Rujukan Juknis 2025',
    keyField: 'no',
    color: '#0369a1',
    headers: [
      'no', 'kode_sasaran', 'kelompok', 'distribusi', 'rujukan_akg',
      'energi_min', 'energi_max', 'protein_min', 'protein_max',
      'lemak_min', 'lemak_max', 'kh_min', 'kh_max',
      'serat_min', 'serat_max', 'sumber_regulasi', 'updated_at'
    ]
  },
  Penerima_Manfaat: {
    label: 'Penerima Manfaat',
    keyField: 'id',
    color: '#1d4ed8',
    headers: [
      'id', 'user_id', 'id_sppg', 'hari_ke', 'tanggal', 'nama_unit',
      'alamat_desa', 'tipe_unit', 'kategori', 'balita_target_id',
      'porsi_besar', 'porsi_kecil', 'bumil', 'busui', 'balita', 'mp_asi',
      'alergi_besar', 'alergi_kecil', 'sampel_besar', 'sampel_kecil', 'updated_at'
    ]
  },
  Master_Menu: {
    label: 'Master Menu',
    keyField: 'id',
    color: '#047857',
    headers: [
      'id', 'user_id', 'plan_id', 'plan_title', 'diet_type', 'sasaran_ids',
      'hari_ke', 'tanggal', 'nama_menu', 'karbohidrat', 'lauk_hewani',
      'lauk_nabati', 'sayur', 'buah', 'susu', 'durasi_tipe',
      'hari_kerja_per_minggu', 'last_sent_at', 'updated_at'
    ]
  },
  Sandbox_Gizi: {
    label: 'Sandbox Gizi',
    keyField: 'id',
    color: '#6d28d9',
    headers: [
      'id', 'user_id', 'tipe_entri', 'kategori_resep', 'nama_menu_resep',
      'jenis_menu', 'rujukan_akg_type', 'sasaran_ids', 'tkpi_id', 'nama_bahan',
      'berat_bb', 'satuan_po', 'harga_satuan', 'bdd', 'energi_kkal',
      'protein_g', 'lemak_g', 'kh_g', 'serat_g', 'est_harga_porsi',
      'catatan', 'updated_at'
    ]
  },
  Nilai_Gizi_Food_Cost: {
    label: 'Nilai Gizi & Food Cost',
    keyField: 'id',
    color: '#b45309',
    headers: [
      'id', 'user_id', 'hari_ke', 'tanggal', 'jenis_menu', 'kategori_label',
      'porsi_tipe', 'nama_menu', 'tkpi_id', 'nama_bahan', 'berat_bb',
      'satuan_po', 'harga_satuan', 'formula', 'bdd', 'bk_gram',
      'jumlah_manfaat', 'buffer_pct', 'bumbu_pct', 'energi_kkal',
      'protein_g', 'lemak_g', 'kh_g', 'serat_g', 'total_kebutuhan_kg',
      'total_harga', 'updated_at'
    ]
  },
  PO_Bahan: {
    label: 'PO Bahan',
    keyField: 'id',
    color: '#be123c',
    headers: [
      'id', 'user_id', 'nomor_po', 'tanggal_po', 'nama_sheet', 'nama_pemasok',
      'kontak_pemasok', 'kategori_bahan', 'nama_bahan', 'jumlah', 'satuan',
      'harga_satuan', 'total_harga', 'status_po', 'keterangan', 'updated_at'
    ]
  },
  Menu_IKSS: {
    label: 'Menu IKSS',
    keyField: 'id',
    color: '#0e7490',
    headers: [
      'id', 'user_id', 'group_key', 'judul_lembar', 'hari_ke', 'tanggal',
      'periode_label', 'nama_menu', 'jumlah_manfaat', 'energi_kkal',
      'protein_g', 'lemak_g', 'kh_g', 'serat_g', 'posted', 'posted_at',
      'caption', 'photo_url', 'updated_at'
    ]
  },
  Form_SOP: {
    label: 'Form SOP',
    keyField: 'id',
    color: '#334155',
    headers: [
      'id', 'user_id', 'sub_tab', 'tanggal', 'hari_ke', 'kelompok_sasaran',
      'nama_hidangan_menu', 'parameter_utama', 'nilai_pengukuran',
      'status_hasil', 'waktu_uji', 'zona_waktu', 'nama_pemeriksa',
      'jabatan_pemeriksa', 'keterangan', 'detail_json', 'updated_at'
    ]
  },
  Log_Sinkronisasi: {
    label: 'Log Sinkronisasi',
    keyField: 'id',
    color: '#475569',
    headers: ['id', 'waktu', 'modul', 'aksi', 'keterangan', 'pelaku']
  }
};

/**
 * 12 baris resmi Standar Baku Juknis BGN No. 401.1/2025
 */
const RUJUKAN_JUKNIS_SEED = [
  [1, 'tk_paud_lb', 'Siswa TK/PAUD/LB', 'Pagi', '20-25%', 280, 350, 5, 6.3, 10, 12.5, 44, 55, '', '', 'Juknis BGN No. 401.1/2025'],
  [2, 'sd_kecil', 'Siswa SD/MI/SLB Kelas 1-3', 'Pagi', '20-25%', 330, 413, 8, 10, 11, 13.8, 50, 62.5, '', '', 'Juknis BGN No. 401.1/2025'],
  [3, 'sd_besar', 'Siswa SD/MI/SLB Kelas 4-6', 'Siang', '30-35%', 585, 683, 15.8, 18.4, 19.5, 22.8, 87, 101.5, '', '', 'Juknis BGN No. 401.1/2025'],
  [4, 'smp', 'Siswa SMP/MTS/SMPLB', 'Siang', '30-35%', 668, 779, 20.3, 23.6, 22.5, 26.3, 97.7, 113.8, '', '', 'Juknis BGN No. 401.1/2025'],
  [5, 'sma', 'Siswa SMA/SMK/MK/MASMALB', 'Siang', '30-35%', 713, 831, 21, 24.5, 22.5, 26.3, 105, 122.5, '', '', 'Juknis BGN No. 401.1/2025'],
  [6, 'pendidik', 'Pendidik', 'Siang', '30-35%', 713, 831, 21, 24.5, 22.5, 26.3, 105, 122.5, '', '', 'Juknis BGN No. 401.1/2025'],
  [7, 'tenaga_kependidikan', 'Tenaga Pendidikan', 'Siang', '30-35%', 713, 831, 21, 24.5, 22.5, 26.3, 105, 122.5, '', '', 'Juknis BGN No. 401.1/2025'],
  [8, 'anak_balita', 'Anak Balita', 'Siang', '30-35%', 405, 473, 6, 7, 13.5, 15.8, 64.5, 75.3, '', '', 'Juknis BGN No. 401.1/2025'],
  [9, 'anak_balita_13_59', 'Anak Balita Usia 13-59 Bulan', 'Siang', '20-25%', 270, 338, 4, 5, 9, 11.3, 43, 53.8, '', '', 'Juknis BGN No. 401.1/2025'],
  [10, 'balita_6_11', 'Balita 6-11 Bulan', 'Siang', '30-35%', 240, 280, 4.5, 5.2, 10.5, 12.2, 31.5, 36.7, '', '', 'Juknis BGN No. 401.1/2025'],
  [11, 'ibu_hamil', 'Ibu Hamil', 'Siang', '30-35%', 753, 879, 22.1, 25.8, 20.2, 23.6, 118.5, 138.3, '', '', 'Juknis BGN No. 401.1/2025'],
  [12, 'ibu_menyusui', 'Ibu Menyusui', 'Siang', '30-35%', 782, 912, 26.3, 30.6, 20.2, 23.5, 123, 143.5, '', '', 'Juknis BGN No. 401.1/2025']
];

/**
 * Entry point Web App
 */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('SISPERMBG — Web App Google Sheets')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Menu otomatis jika script terikat (bound) ke Google Sheets
 */
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('SISPERMBG Database')
      .addItem('Setup Database Otomatis', 'setupDatabaseOtomatis')
      .addItem('Isi Data Sampel 9 Modul', 'apiSeedSampleData')
      .addToUi();
  } catch (e) {
    // Abaikan jika dijalankan sebagai script standalone
  }
}

/**
 * Mendapatkan atau membuat Spreadsheet database utama secara otomatis
 */
function getOrCreateSpreadsheet_() {
  // 1. Jika script terikat langsung pada Google Sheets
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) {
      PropertiesService.getScriptProperties().setProperty(PROP_SHEET_ID, active.getId());
      return active;
    }
  } catch (e) {}

  // 2. Gunakan Spreadsheet ID yang sudah tersimpan di Script Properties
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(PROP_SHEET_ID);
  if (savedId) {
    try {
      return SpreadsheetApp.openById(savedId);
    } catch (err) {
      // Jika file dihapus/akses hilang, buat baru di langkah berikutnya
    }
  }

  // 3. Buat Spreadsheet baru otomatis
  const created = SpreadsheetApp.create(DEFAULT_DB_NAME);
  props.setProperty(PROP_SHEET_ID, created.getId());
  return created;
}

/**
 * Helper aman mendapatkan Spreadsheet (hanya membaca)
 */
function getExistingSpreadsheet_() {
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (e) {}
  const savedId = PropertiesService.getScriptProperties().getProperty(PROP_SHEET_ID);
  if (!savedId) return null;
  try {
    return SpreadsheetApp.openById(savedId);
  } catch (e) {
    return null;
  }
}

function nowIso_() {
  return new Date().toISOString();
}

function getCurrentUserEmail_() {
  try {
    return Session.getActiveUser().getEmail() || 'pengguna-webapp';
  } catch (e) {
    return 'pengguna-webapp';
  }
}

function appendLog_(ss, modul, aksi, keterangan) {
  try {
    const logSheet = ss.getSheetByName('Log_Sinkronisasi');
    if (!logSheet) return;
    const id = 'log-' + Date.now();
    logSheet.appendRow([id, nowIso_(), modul, aksi, keterangan, getCurrentUserEmail_()]);
  } catch (e) {}
}

/**
 * Merapikan header sheet, freeze baris 1, dan warna identitas modul
 */
function ensureSheetSchema_(ss, sheetName, schema) {
  let sheet = ss.getSheetByName(sheetName);
  let created = false;
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    created = true;
  }

  const headers = schema.headers;
  const headerRange = sheet.getRange(1, 1, 1, headers.length);
  const existingFirstRow = headerRange.getValues()[0];
  const needsHeader = existingFirstRow.every(function (v) { return String(v).trim() === ''; });

  if (needsHeader) {
    headerRange.setValues([headers]);
  } else {
    // Tambahkan kolom baru jika ada perubahan skema di kemudian hari tanpa menghapus data
    const existingSet = {};
    const currentLastCol = Math.max(sheet.getLastColumn(), 1);
    const currentHeaders = sheet.getRange(1, 1, 1, currentLastCol).getValues()[0].map(String);
    currentHeaders.forEach(function (h) { if (h) existingSet[h.trim()] = true; });
    const missing = headers.filter(function (h) { return !existingSet[h]; });
    if (missing.length > 0) {
      sheet.getRange(1, currentLastCol + 1, 1, missing.length).setValues([missing]);
    }
  }

  const totalCols = Math.max(sheet.getLastColumn(), headers.length);
  const styledHeader = sheet.getRange(1, 1, 1, totalCols);
  styledHeader
    .setBackground(schema.color || '#0f766e')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setFontFamily('Arial')
    .setFontSize(10)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 30);
  sheet.setFrozenRows(1);

  if (created) {
    try {
      sheet.autoResizeColumns(1, Math.min(totalCols, 12));
    } catch (e) {}
  }

  return { sheet: sheet, created: created };
}

/**
 * SETUP DATABASE OTOMATIS (Idempoten — aman dijalankan berulang kali)
 */
function setupDatabaseOtomatis() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = getOrCreateSpreadsheet_();
    const createdSheets = [];

    Object.keys(MODULE_SCHEMAS).forEach(function (sheetName) {
      const res = ensureSheetSchema_(ss, sheetName, MODULE_SCHEMAS[sheetName]);
      if (res.created) createdSheets.push(sheetName);
    });

    // Hapus sheet default kosong "Sheet1" / "Lembar1" jika semua modul sudah dibuat
    ['Sheet1', 'Lembar1'].forEach(function (defaultName) {
      const defSheet = ss.getSheetByName(defaultName);
      if (defSheet && ss.getSheets().length > 1 && defSheet.getLastRow() === 0) {
        try { ss.deleteSheet(defSheet); } catch (e) {}
      }
    });

    // Isi otomatis 12 standar baku Rujukan Juknis 2025 bila sheet masih kosong
    const rujukanSheet = ss.getSheetByName('Rujukan_Juknis_2025');
    if (rujukanSheet && rujukanSheet.getLastRow() <= 1) {
      const ts = nowIso_();
      const rows = RUJUKAN_JUKNIS_SEED.map(function (r) { return r.concat([ts]); });
      rujukanSheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    }

    // Pastikan minimal 1 baris awal pada Profil_SPPG jika kosong
    const profilSheet = ss.getSheetByName('Profil_SPPG');
    if (profilSheet && profilSheet.getLastRow() <= 1) {
      profilSheet.appendRow([
        'sppg-001',
        getCurrentUserEmail_(),
        'SPPG-001',
        'SPPG Contoh — Silakan Perbarui',
        'Jl. Merdeka No. 1',
        'Kota Contoh',
        'Jawa Barat',
        '081234567890',
        'Kepala SPPG',
        'Ahli Gizi / SPPI',
        'Yayasan Pengelola',
        'Ketua Yayasan',
        'Akuntan SPPG',
        'Juru Masak / Chef',
        'Asisten Lapangan',
        String(new Date().getFullYear()),
        '',
        'BADAN GIZI NASIONAL',
        'SATUAN PELAYANAN PEMENUHAN GIZI',
        'A4',
        true,
        false,
        nowIso_()
      ]);
    }

    appendLog_(
      ss,
      'SISTEM',
      'SETUP_OTOMATIS',
      'Setup database selesai. Sheet baru: ' + (createdSheets.length ? createdSheets.join(', ') : 'tidak ada (sudah lengkap)')
    );

    return {
      ok: true,
      spreadsheetId: ss.getId(),
      spreadsheetName: ss.getName(),
      spreadsheetUrl: ss.getUrl(),
      createdSheets: createdSheets,
      counts: getSheetCounts_(ss),
      message: 'Database Google Sheets siap digunakan.'
    };
  } finally {
    lock.releaseLock();
  }
}

function getSheetCounts_(ss) {
  const counts = {};
  Object.keys(MODULE_SCHEMAS).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    counts[name] = sh ? Math.max(sh.getLastRow() - 1, 0) : 0;
  });
  return counts;
}

function assertValidModule_(sheetName) {
  if (!sheetName || !MODULE_SCHEMAS[sheetName]) {
    throw new Error('Nama modul/sheet tidak dikenali: ' + sheetName);
  }
  return MODULE_SCHEMAS[sheetName];
}

function formatCellValue_(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    const tz = Session.getScriptTimeZone() || 'Asia/Jakarta';
    if (val.getHours() === 0 && val.getMinutes() === 0 && val.getSeconds() === 0) {
      return Utilities.formatDate(val, tz, 'yyyy-MM-dd');
    }
    return val.toISOString();
  }
  return val;
}

/**
 * API: Bootstrap awal saat Web App dibuka
 */
function apiGetBootstrap() {
  const ss = getExistingSpreadsheet_();
  const schemas = Object.keys(MODULE_SCHEMAS).map(function (key) {
    return {
      id: key,
      label: MODULE_SCHEMAS[key].label,
      keyField: MODULE_SCHEMAS[key].keyField,
      headers: MODULE_SCHEMAS[key].headers,
      color: MODULE_SCHEMAS[key].color
    };
  });

  if (!ss) {
    return {
      ok: true,
      initialized: false,
      spreadsheetId: '',
      spreadsheetName: DEFAULT_DB_NAME,
      spreadsheetUrl: '',
      userEmail: getCurrentUserEmail_(),
      schemas: schemas,
      counts: {},
      serverTime: nowIso_()
    };
  }

  return {
    ok: true,
    initialized: true,
    spreadsheetId: ss.getId(),
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    userEmail: getCurrentUserEmail_(),
    schemas: schemas,
    counts: getSheetCounts_(ss),
    serverTime: nowIso_()
  };
}

/**
 * API: Jalankan Setup Database Otomatis dari tombol Web App
 */
function apiSetupDatabase() {
  return setupDatabaseOtomatis();
}

/**
 * API: Ambil seluruh baris dari 1 modul/sheet
 */
function apiGetSheetRows(sheetName) {
  const schema = assertValidModule_(sheetName);
  const ss = getOrCreateSpreadsheet_();
  let sh = ss.getSheetByName(sheetName);
  if (!sh) {
    sh = ensureSheetSchema_(ss, sheetName, schema).sheet;
  }

  const lastRow = sh.getLastRow();
  const lastCol = Math.max(sh.getLastColumn(), schema.headers.length);
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });

  if (lastRow <= 1) {
    return { ok: true, sheetName: sheetName, headers: headers, rows: [] };
  }

  const rawValues = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
  const rows = rawValues
    .map(function (rowArr) {
      const obj = {};
      let hasAny = false;
      headers.forEach(function (h, idx) {
        if (!h) return;
        const v = formatCellValue_(rowArr[idx]);
        if (String(v).trim() !== '') hasAny = true;
        obj[h] = v;
      });
      return hasAny ? obj : null;
    })
    .filter(Boolean);

  return { ok: true, sheetName: sheetName, headers: headers, rows: rows };
}

/**
 * API: Tambah atau perbarui 1 baris data secara atomis (dengan LockService)
 */
function apiSaveRow(sheetName, rowObj) {
  const schema = assertValidModule_(sheetName);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getOrCreateSpreadsheet_();
    let sh = ss.getSheetByName(sheetName);
    if (!sh) {
      sh = ensureSheetSchema_(ss, sheetName, schema).sheet;
    }

    const lastCol = Math.max(sh.getLastColumn(), schema.headers.length);
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h || '').trim();
    });

    const keyField = schema.keyField || 'id';
    const payload = Object.assign({}, rowObj || {});
    let keyVal = String(payload[keyField] || '').trim();

    if (!keyVal) {
      if (keyField === 'no') {
        const nextNo = Math.max(sh.getLastRow(), 1);
        keyVal = String(nextNo);
      } else {
        const prefix = sheetName.toLowerCase().slice(0, 4).replace(/[^a-z]/g, 'x');
        keyVal = prefix + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1000);
      }
      payload[keyField] = keyVal;
    }

    if (headers.indexOf('updated_at') !== -1) {
      payload.updated_at = nowIso_();
    }
    if (headers.indexOf('user_id') !== -1 && !String(payload.user_id || '').trim()) {
      payload.user_id = getCurrentUserEmail_();
    }

    const rowArray = headers.map(function (h) {
      const val = payload[h];
      return val === undefined || val === null ? '' : val;
    });

    const keyColIdx = headers.indexOf(keyField);
    const lastRow = sh.getLastRow();
    let targetRowNum = -1;

    if (keyColIdx !== -1 && lastRow > 1) {
      const keyValues = sh.getRange(2, keyColIdx + 1, lastRow - 1, 1).getValues();
      for (var i = 0; i < keyValues.length; i++) {
        if (String(keyValues[i][0]).trim() === keyVal) {
          targetRowNum = i + 2;
          break;
        }
      }
    }

    var action = 'TAMBAH';
    if (targetRowNum > 1) {
      sh.getRange(targetRowNum, 1, 1, headers.length).setValues([rowArray]);
      action = 'PERBARUI';
    } else {
      sh.appendRow(rowArray);
      targetRowNum = sh.getLastRow();
    }

    if (sheetName !== 'Log_Sinkronisasi') {
      appendLog_(ss, sheetName, action, keyField + '=' + keyVal);
    }

    return {
      ok: true,
      action: action,
      keyValue: keyVal,
      rowNumber: targetRowNum,
      record: payload,
      counts: getSheetCounts_(ss)
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * API: Hapus 1 baris data berdasarkan keyField (id / no)
 */
function apiDeleteRow(sheetName, keyValue) {
  const schema = assertValidModule_(sheetName);
  const targetKey = String(keyValue || '').trim();
  if (!targetKey) throw new Error('ID baris tidak boleh kosong.');

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getOrCreateSpreadsheet_();
    const sh = ss.getSheetByName(sheetName);
    if (!sh || sh.getLastRow() <= 1) {
      return { ok: false, error: 'Baris data tidak ditemukan.' };
    }

    const lastCol = Math.max(sh.getLastColumn(), 1);
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    const keyColIdx = headers.indexOf(schema.keyField || 'id');
    if (keyColIdx === -1) throw new Error('Kolom kunci tidak ditemukan.');

    const keyValues = sh.getRange(2, keyColIdx + 1, sh.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < keyValues.length; i++) {
      if (String(keyValues[i][0]).trim() === targetKey) {
        sh.deleteRow(i + 2);
        if (sheetName !== 'Log_Sinkronisasi') {
          appendLog_(ss, sheetName, 'HAPUS', schema.keyField + '=' + targetKey);
        }
        return { ok: true, counts: getSheetCounts_(ss) };
      }
    }
    return { ok: false, error: 'Baris dengan ID "' + targetKey + '" tidak ditemukan.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * API: Ekspor CSV UTF-8 dari satu modul/sheet
 */
function apiExportSheetCsv(sheetName) {
  const data = apiGetSheetRows(sheetName);
  const escapeCsv = function (v) {
    const s = v === null || v === undefined ? '' : String(v);
    if (/[",\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  };
  const lines = [data.headers.map(escapeCsv).join(',')];
  data.rows.forEach(function (row) {
    lines.push(data.headers.map(function (h) { return escapeCsv(row[h]); }).join(','));
  });
  return {
    ok: true,
    filename: sheetName.toLowerCase() + '.csv',
    csv: lines.join('\r\n')
  };
}

/**
 * API: Isi data sampel lengkap untuk semua modul yang masih kosong
 */
function apiSeedSampleData() {
  setupDatabaseOtomatis();
  const ss = getOrCreateSpreadsheet_();
  const ts = nowIso_();
  const uid = getCurrentUserEmail_();
  const seeded = [];

  const samples = {
    Penerima_Manfaat: [
      ['pm-001', uid, 'SPPG-001', 1, '2027-01-04', 'TK Negeri Pembina Sukamaju', 'Kel. Sukamaju', 'sekolah', 'tk_paud_lb', '', 0, 85, 0, 0, 0, 0, 0, 2, 0, 1, ts],
      ['pm-002', uid, 'SPPG-001', 1, '2027-01-04', 'SDN Sukamaju 01', 'Kel. Sukamaju', 'sekolah', 'sd_mi_slb', '', 160, 145, 0, 0, 0, 0, 4, 3, 1, 1, ts],
      ['pm-003', uid, 'SPPG-001', 1, '2027-01-04', 'Posyandu Melati RW 04', 'Kel. Sukamaju', 'tiga_b', 'posyandu_3b', 'anak_balita', 28, 42, 16, 12, 42, 6, 1, 1, 1, 1, ts]
    ],
    Master_Menu: [
      ['mm-001', uid, 'plan-standar-1', 'Menu Standar Usia Sekolah', 'Standar', 'sd_besar,smp,sma,pendidik', 1, '2027-01-04', 'Nasi Putih, Ayam Bakar Kecap, Tempe Goreng, Tumis Buncis Wortel, Pisang Ambon', 'Nasi Putih', 'Ayam Bakar Kecap', 'Tempe Goreng', 'Tumis Buncis Wortel', 'Pisang Ambon', '-', '1_minggu', 5, ts, ts],
      ['mm-002', uid, 'plan-kecil-1', 'Menu Porsi Kecil TK & SD 1-3', 'Standar', 'tk_paud_lb,sd_kecil', 1, '2027-01-04', 'Nasi Putih, Telur Ceplok, Tahu Goreng, Capcay Kering, Semangka', 'Nasi Putih', 'Telur Ceplok', 'Tahu Goreng', 'Capcay Kering', 'Semangka', 'Susu UHT 125ml', '1_minggu', 5, ts, ts]
    ],
    Sandbox_Gizi: [
      ['sb-001', uid, 'koleksi_menu', 'menu_lengkap', 'Nasi Putih, Ayam Bakar Kecap, Tempe Goreng, Tumis Buncis Wortel, Pisang Ambon', 'Basah', 'sd_besar', 'sd_besar,smp', 'A001', 'Beras giling, mentah', 80, 'KG', 16000, 100, 285.6, 6.7, 1.4, 61.7, 0.4, 1280, 'Porsi karbohidrat utama', ts],
      ['sb-002', uid, 'standar_resep', 'protein_hewani', 'Telur Ceplok Kecap', 'Basah', 'tk_paud_lb', 'tk_paud_lb,sd_kecil', 'C015', 'Telur ayam ras, segar', 50, 'RAK', 54000, 89, 77, 6.2, 5.4, 0.4, 0, 1800, 'Standar resep TK/SD kecil', ts]
    ],
    Nilai_Gizi_Food_Cost: [
      ['fc-001', uid, 1, '2027-01-04', 'Basah', 'SD 4-6 & SMP (Porsi Besar)', 'besar', 'Nasi Putih, Ayam Bakar Kecap, Tempe Goreng, Tumis Buncis Wortel, Pisang Ambon', 'A001', 'Beras giling, mentah', 80, 'KG', 16000, 'kg', 100, 80, 422, 2.5, 10, 285.6, 6.7, 1.4, 61.7, 0.4, 34.604, 553664, ts],
      ['fc-002', uid, 1, '2027-01-04', 'Basah', 'TK/PAUD & SD 1-3 (Porsi Kecil)', 'kecil', 'Nasi Putih, Telur Ceplok, Tahu Goreng, Capcay Kering, Semangka', 'C015', 'Telur ayam ras, segar', 50, 'RAK', 54000, 'butir', 89, 56.18, 230, 2.5, 10, 77, 6.2, 5.4, 0.4, 0, 13.244, 715176, ts]
    ],
    PO_Bahan: [
      ['po-001', uid, 'PO/SPPG/2027/01/001', '2027-01-04', 'Nota Pesanan Harian', 'UD Berkah Pangan', '081223344556', 'Bahan Pokok', 'Beras giling, mentah', 46.5, 'KG', 16000, 744000, 'dikirim', 'Kirim jam 05.30 WIB', ts],
      ['po-002', uid, 'PO/SPPG/2027/01/001', '2027-01-04', 'Nota Pesanan Harian', 'CV Sumber Protein', '081334455667', 'Lauk Hewani', 'Telur ayam ras, segar', 8, 'RAK', 54000, 432000, 'diterima', 'Kemasan utuh tidak retak', ts]
    ],
    Menu_IKSS: [
      ['ikss-001', uid, 'sd_besar', 'IKSS Porsi Besar (SD 4-6 & SMP)', 1, '2027-01-04', '04 Jan - 08 Jan 2027', 'Nasi Putih, Ayam Bakar Kecap, Tempe Goreng, Tumis Buncis Wortel, Pisang Ambon', 422, 638.6, 26.6, 19.9, 91, 2.3, true, ts, 'Menu Senin Hari Ke-1 siap didistribusikan.', '-', ts]
    ],
    Form_SOP: [
      ['sop-001', uid, 'organoleptik', '2027-01-04', 1, 'SD 4-6 & SMP', 'Ayam Bakar Kecap', 'Rasa, Warna, Aroma, Tekstur', 'Layak / Normal', 'aman', '07:30', 'WIB', 'Siti Rahmawati, S.Gz', 'Ahli Gizi / SPPI', 'Aroma segar dan kematangan merata', '{"rasa":"Baik","warna":"Coklat keemasan"}', ts],
      ['sop-002', uid, 'suhu_masak', '2027-01-04', 1, 'SD 4-6 & SMP', 'Ayam Bakar Kecap', 'Suhu Inti Pemasakan', '78 C', 'ok', '07:10', 'WIB', 'Budi Santoso', 'Juru Masak / Chef', 'Di atas batas aman 74 C', '{"suhuC":78}', ts]
    ]
  };

  Object.keys(samples).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (sh && sh.getLastRow() <= 1) {
      const rows = samples[name];
      sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
      seeded.push(name);
    }
  });

  appendLog_(ss, 'SISTEM', 'SEED_SAMPEL', 'Modul diisi sampel: ' + (seeded.length ? seeded.join(', ') : 'semua sudah terisi'));

  return {
    ok: true,
    seeded: seeded,
    counts: getSheetCounts_(ss),
    message: seeded.length
      ? 'Data sampel berhasil diisi untuk ' + seeded.length + ' modul.'
      : 'Seluruh modul sudah memiliki data.'
  };
}
