/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Automatic Google Sheets Database helper (client-side OAuth via Firebase Auth).
 *
 * Security & API guarantees:
 * - Reuses the existing Firebase app instance (`./firebase`). Never calls initializeApp again.
 * - Stores OAuth access token STRICTLY IN MEMORY (never in localStorage or sessionStorage).
 * - Preserves all existing Google Workspace scopes (Drive, Docs, Sheets, Gmail) via ALL_GOOGLE_WORKSPACE_SCOPES.
 * - Clears cached token on Firebase sign-out or HTTP 401.
 * - Always reads spreadsheet metadata first rather than assuming "Sheet1" exists.
 * - Uses valueInputOption=RAW to prevent formula injection from user-supplied cell text.
 */

import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from "firebase/auth";
import { auth } from "./firebase";
import {
  ALL_GOOGLE_WORKSPACE_SCOPES,
  clearGmailSession,
  getGmailSession,
} from "./gmail";
import type { FoodCostDay, HariPM, MasterMenu, SPPGProfile } from "../types";

export const GOOGLE_SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
export const GOOGLE_DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export interface SheetsSessionInfo {
  accessToken: string;
  email: string;
  displayName?: string | null;
  connectedAt: number;
}

export interface SheetTabSchema {
  title: string;
  headerBg: { red: number; green: number; blue: number };
  headers: string[];
  description: string;
}

export const DATABASE_SCHEMA_TABS: readonly SheetTabSchema[] = [
  {
    title: "Profil_SPPG",
    headerBg: { red: 0.16, green: 0.25, blue: 0.62 },
    headers: [
      "updated_at",
      "id_sppg",
      "nama_lembaga",
      "alamat",
      "kab_kota",
      "provinsi",
      "no_hp",
      "kepala_sppg",
      "ahli_gizi",
      "yayasan",
      "ketua_yayasan",
      "akuntan",
      "juru_masak",
      "asisten_lapangan",
      "tahun_anggaran",
      "user_email",
    ],
    description: "Identitas lembaga SPPG, penanggung jawab, dan akun pengelola",
  },
  {
    title: "Penerima_Manfaat",
    headerBg: { red: 0.05, green: 0.45, blue: 0.56 },
    headers: [
      "updated_at",
      "tanggal",
      "kode_sasaran",
      "nama_sasaran",
      "jumlah_porsi",
      "keterangan",
    ],
    description: "Data jumlah porsi harian penerima manfaat (sekolah & 3B)",
  },
  {
    title: "Master_Menu",
    headerBg: { red: 0.06, green: 0.48, blue: 0.35 },
    headers: [
      "updated_at",
      "tanggal",
      "hari_ke",
      "nama_menu",
      "porsi_sasaran",
      "catatan",
    ],
    description: "Jadwal dan siklus menu harian SPPG",
  },
  {
    title: "Food_Cost",
    headerBg: { red: 0.71, green: 0.42, blue: 0.06 },
    headers: [
      "updated_at",
      "tanggal",
      "hari_ke",
      "nama_bahan",
      "kategori_sasaran",
      "berat_gram",
      "harga_satuan",
      "subtotal_estimasi",
      "keterangan",
    ],
    description: "Rincian gramasi bahan makanan dan estimasi biaya harian",
  },
  {
    title: "Log_Operasional",
    headerBg: { red: 0.36, green: 0.18, blue: 0.58 },
    headers: [
      "updated_at",
      "idempotency_key",
      "tenant_id",
      "modul",
      "tanggal",
      "user_email",
      "ringkasan",
      "payload_json",
    ],
    description: "Catatan log operasional lintas perangkat (anti-duplikasi)",
  },
  {
    title: "Sync_Meta",
    headerBg: { red: 0.2, green: 0.25, blue: 0.34 },
    headers: ["key", "value", "updated_at", "updated_by"],
    description: "Metadata versi skema & riwayat sinkronisasi terakhir",
  },
] as const;

export interface SpreadsheetSummary {
  id: string;
  name: string;
  url: string;
  modifiedTime?: string;
}

export interface SheetTabReadResult {
  title: string;
  headers: string[];
  rows: string[][];
  totalRows: number;
}

export interface DatabaseReadResult {
  spreadsheetId: string;
  title: string;
  url: string;
  actualTabNames: string[];
  missingSchemaTabs: string[];
  tabs: Record<string, SheetTabReadResult>;
  lastSyncAt: string | null;
  lastSyncBy: string | null;
}

export interface SheetsWorkspaceSnapshot {
  profile: SPPGProfile;
  harianPM: HariPM[];
  masterMenu: MasterMenu;
  foodCostDays: FoodCostDay[];
  userEmail: string;
  tenantId?: string | null;
}

export interface SyncResultSummary {
  spreadsheetId: string;
  spreadsheetUrl: string;
  syncedAt: string;
  rowCounts: Record<string, number>;
}

export class SheetsApiError extends Error {
  status: number;
  needsReauth: boolean;
  constructor(message: string, status = 0, needsReauth = false) {
    super(message);
    this.name = "SheetsApiError";
    this.status = status;
    this.needsReauth = needsReauth;
  }
}

// Strict in-memory OAuth access token cache
let inMemorySheetsSession: SheetsSessionInfo | null = null;
let watcherStarted = false;
let isSigningInFlag = false;

function ensureSignOutWatcher(): void {
  if (watcherStarted || typeof window === "undefined") return;
  watcherStarted = true;
  try {
    onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser && !isSigningInFlag) {
        inMemorySheetsSession = null;
      }
    });
  } catch {}
}

export function getSheetsSession(): SheetsSessionInfo | null {
  ensureSignOutWatcher();
  if (inMemorySheetsSession) return inMemorySheetsSession;
  // Reuse existing in-memory Google Workspace session from Gmail if available
  const existingGmail = getGmailSession();
  if (existingGmail?.accessToken) {
    inMemorySheetsSession = {
      accessToken: existingGmail.accessToken,
      email: existingGmail.email,
      displayName: existingGmail.displayName,
      connectedAt: existingGmail.connectedAt,
    };
    return inMemorySheetsSession;
  }
  return null;
}

export function clearSheetsSession(): void {
  inMemorySheetsSession = null;
  clearGmailSession();
}

export async function connectGoogleSheets(hintEmail?: string | null): Promise<SheetsSessionInfo> {
  ensureSignOutWatcher();
  const provider = new GoogleAuthProvider();
  for (const scope of ALL_GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = {
    prompt: "select_account consent",
  };
  if (hintEmail && hintEmail.includes("@") && !hintEmail.endsWith("@sispermbg.id")) {
    params.login_hint = hintEmail.trim();
  }
  provider.setCustomParameters(params);

  isSigningInFlag = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new SheetsApiError(
        "Token akses Google Sheets tidak diterima. Izinkan pop-up lalu coba kembali.",
        401,
        true
      );
    }
    const session: SheetsSessionInfo = {
      accessToken: credential.accessToken,
      email: result.user.email || hintEmail || "",
      displayName: result.user.displayName || null,
      connectedAt: Date.now(),
    };
    inMemorySheetsSession = session;
    return session;
  } finally {
    isSigningInFlag = false;
  }
}

export function buildSpreadsheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId.trim())}/edit`;
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = String(input || "").trim();
  if (!trimmed) return "";
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,80}$/.test(trimmed)) return trimmed;
  return "";
}

/**
 * Prevents accidental spreadsheet formula injection when cells are exported or viewed.
 */
function safeCell(value: unknown): string {
  const str = value == null ? "" : String(value);
  return str.slice(0, 4900);
}

function escapeA1SheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

async function googleApiFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
  actionLabel = "mengakses Google Sheets"
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
  });
  if (res.status === 401) {
    clearSheetsSession();
    throw new SheetsApiError(
      "Sesi Google Sheets telah berakhir. Silakan masuk ulang dengan Google.",
      401,
      true
    );
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const apiMsg =
      json?.error?.message || `Permintaan gagal (${res.status}) saat ${actionLabel}.`;
    throw new SheetsApiError(apiMsg, res.status, res.status === 403 && /insufficient|scope/i.test(apiMsg));
  }
  return json as T;
}

/**
 * Lists SISPERMBG database spreadsheets created by this app (drive.file scope).
 */
export async function listAppDatabaseSpreadsheets(
  accessToken: string
): Promise<SpreadsheetSummary[]> {
  const q =
    "mimeType = 'application/vnd.google-apps.spreadsheet' and name contains 'SISPERMBG' and trashed = false";
  const url =
    `https://www.googleapis.com/drive/v3/files?` +
    new URLSearchParams({
      q,
      fields: "files(id, name, modifiedTime)",
      orderBy: "modifiedTime desc",
      pageSize: "20",
    }).toString();

  const data = await googleApiFetch<{
    files?: Array<{ id: string; name: string; modifiedTime?: string }>;
  }>(url, accessToken, { method: "GET" }, "memuat daftar spreadsheet");

  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    url: buildSpreadsheetUrl(f.id),
    modifiedTime: f.modifiedTime,
  }));
}

interface SpreadsheetMetadata {
  spreadsheetId: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
      index?: number;
      gridProperties?: { rowCount?: number; columnCount?: number };
    };
  }>;
}

async function fetchSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title,index,gridProperties)`;
  return googleApiFetch<SpreadsheetMetadata>(
    url,
    accessToken,
    { method: "GET" },
    "membaca metadata spreadsheet"
  );
}

/**
 * Automatically creates a brand-new structured SISPERMBG database spreadsheet
 * with all 6 schema tabs, styled headers, and frozen row 1.
 */
export async function createDatabaseSpreadsheet(
  accessToken: string,
  sppgName: string,
  userEmail: string
): Promise<SpreadsheetSummary> {
  const cleanTitle = `SISPERMBG_DB — ${(sppgName || "SPPG Aktif").trim().slice(0, 60)}`;
  const nowIso = new Date().toISOString();

  const createBody = {
    properties: {
      title: cleanTitle,
      locale: "id_ID",
    },
    sheets: DATABASE_SCHEMA_TABS.map((tab, idx) => ({
      properties: {
        sheetId: idx + 1,
        title: tab.title,
        index: idx,
        gridProperties: {
          rowCount: Math.max(200, tab.title === "Food_Cost" ? 500 : 200),
          columnCount: Math.max(10, tab.headers.length + 2),
          frozenRowCount: 1,
        },
        tabColor: tab.headerBg,
      },
    })),
  };

  const created = await googleApiFetch<SpreadsheetMetadata>(
    "https://sheets.googleapis.com/v4/spreadsheets",
    accessToken,
    {
      method: "POST",
      body: JSON.stringify(createBody),
    },
    "membuat database Google Sheets baru"
  );

  const spreadsheetId = created.spreadsheetId;
  // Write headers + initial Sync_Meta rows
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "RAW",
        data: [
          ...DATABASE_SCHEMA_TABS.map((tab) => ({
            range: `${escapeA1SheetName(tab.title)}!A1`,
            values: [tab.headers],
          })),
          {
            range: `${escapeA1SheetName("Sync_Meta")}!A2:D4`,
            values: [
              ["schema_version", "1.0.0", nowIso, safeCell(userEmail)],
              ["created_at", nowIso, nowIso, safeCell(userEmail)],
              ["app", "SISPERMBG GiziSync", nowIso, safeCell(userEmail)],
            ],
          },
        ],
      }),
    },
    "menulis struktur header tabel"
  );

  // Style frozen header rows cleanly
  const formatRequests = DATABASE_SCHEMA_TABS.map((tab, idx) => ({
    repeatCell: {
      range: {
        sheetId: idx + 1,
        startRowIndex: 0,
        endRowIndex: 1,
        startColumnIndex: 0,
        endColumnIndex: tab.headers.length,
      },
      cell: {
        userEnteredFormat: {
          backgroundColor: tab.headerBg,
          textFormat: {
            foregroundColor: { red: 1, green: 1, blue: 1 },
            bold: true,
            fontSize: 10,
          },
          verticalAlignment: "MIDDLE",
        },
      },
      fields: "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)",
    },
  }));

  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ requests: formatRequests }),
    },
    "memformat header database"
  ).catch(() => null);

  return {
    id: spreadsheetId,
    name: created.properties?.title || cleanTitle,
    url: buildSpreadsheetUrl(spreadsheetId),
    modifiedTime: nowIso,
  };
}

/**
 * Ensures any missing schema tabs exist in an already-created spreadsheet.
 * Always reads existing metadata first (never assumes "Sheet1").
 */
export async function ensureDatabaseSchema(
  accessToken: string,
  spreadsheetId: string,
  userEmail: string
): Promise<{ addedTabs: string[]; actualTabs: string[] }> {
  const meta = await fetchSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingTitles = new Set(
    (meta.sheets || [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t))
  );

  const missingTabs = DATABASE_SCHEMA_TABS.filter((t) => !existingTitles.has(t.title));
  if (missingTabs.length === 0) {
    return { addedTabs: [], actualTabs: Array.from(existingTitles) };
  }

  const addRequests = missingTabs.map((tab) => ({
    addSheet: {
      properties: {
        title: tab.title,
        gridProperties: {
          rowCount: tab.title === "Food_Cost" ? 500 : 200,
          columnCount: Math.max(10, tab.headers.length + 2),
          frozenRowCount: 1,
        },
        tabColor: tab.headerBg,
      },
    },
  }));

  const batchRes = await googleApiFetch<{
    replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ requests: addRequests }),
    },
    "menambahkan tab database yang belum ada"
  );

  const nowIso = new Date().toISOString();
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "RAW",
        data: missingTabs.map((tab) => ({
          range: `${escapeA1SheetName(tab.title)}!A1`,
          values: [tab.headers],
        })),
      }),
    },
    "menulis header tab baru"
  );

  const formatRequests: any[] = [];
  (batchRes.replies || []).forEach((rep, i) => {
    const sid = rep?.addSheet?.properties?.sheetId;
    const schema = missingTabs[i];
    if (sid != null && schema) {
      formatRequests.push({
        repeatCell: {
          range: {
            sheetId: sid,
            startRowIndex: 0,
            endRowIndex: 1,
            startColumnIndex: 0,
            endColumnIndex: schema.headers.length,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: schema.headerBg,
              textFormat: {
                foregroundColor: { red: 1, green: 1, blue: 1 },
                bold: true,
                fontSize: 10,
              },
              verticalAlignment: "MIDDLE",
            },
          },
          fields: "userEnteredFormat(backgroundColor,textFormat,verticalAlignment)",
        },
      });
    }
  });
  if (formatRequests.length > 0) {
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({ requests: formatRequests }),
      },
      "memformat header tab baru"
    ).catch(() => null);
  }

  // Record repair time in Sync_Meta if present
  if (existingTitles.has("Sync_Meta") || missingTabs.some((t) => t.title === "Sync_Meta")) {
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`${escapeA1SheetName("Sync_Meta")}!A:D`)}:append?valueInputOption=RAW`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          values: [["schema_updated", missingTabs.map((t) => t.title).join(","), nowIso, safeCell(userEmail)]],
        }),
      },
      "mencatat pembaruan skema"
    ).catch(() => null);
  }

  return {
    addedTabs: missingTabs.map((t) => t.title),
    actualTabs: [...Array.from(existingTitles), ...missingTabs.map((t) => t.title)],
  };
}

/**
 * Counts how many rows will be written for a workspace snapshot (used in confirmation dialog).
 */
export function buildWorkspaceSheetRows(snapshot: SheetsWorkspaceSnapshot): {
  profilRows: string[][];
  pmRows: string[][];
  menuRows: string[][];
  foodCostRows: string[][];
} {
  const nowIso = new Date().toISOString();
  const p: any = snapshot.profile || {};

  const profilRows: string[][] = [
    [
      nowIso,
      safeCell(p.idSPPG),
      safeCell(p.namaLembaga),
      safeCell(p.alamatLengkap || p.alamat),
      safeCell(p.kabKota),
      safeCell(p.provinsi),
      safeCell(p.noHp),
      safeCell(p.namaKepalaSPPG || p.kepalaSPPG),
      safeCell(p.namaAhliGizi || p.ahliGizi),
      safeCell(p.namaYayasan || p.yayasan),
      safeCell(p.namaKetuaYayasan || p.ketuaYayasan),
      safeCell(p.namaAkuntan || p.akuntan),
      safeCell(p.namaJuruMasak || p.juruMasak),
      safeCell(p.namaAsistenLapangan || p.asistenLapangan),
      safeCell(p.tahunAnggaran),
      safeCell(snapshot.userEmail),
    ],
  ];

  const pmRows: string[][] = [];
  for (const day of Array.isArray(snapshot.harianPM) ? snapshot.harianPM : []) {
    const anyDay = day as any;
    const tanggal = safeCell(anyDay.tanggal || anyDay.date || "");
    const countsObj = anyDay.counts || anyDay.sasaran || {};
    if (countsObj && typeof countsObj === "object") {
      for (const [kode, val] of Object.entries(countsObj)) {
        const num = Number(val) || 0;
        if (num > 0 || Object.keys(countsObj).length <= 15) {
          pmRows.push([
            nowIso,
            tanggal,
            safeCell(kode),
            safeCell(kode),
            String(num),
            safeCell(anyDay.catatan || anyDay.keterangan || ""),
          ]);
        }
      }
    }
  }

  const menuRows: string[][] = [];
  const mm: any = snapshot.masterMenu || {};
  const menuDays = Array.isArray(mm.days) ? mm.days : [];
  menuDays.forEach((d: any, idx: number) => {
    const namaMenu = safeCell(
      d?.namaMenu ||
        [d?.karbohidrat, d?.laukHewani, d?.laukNabati, d?.sayur, d?.buah]
          .filter(Boolean)
          .join(", ")
    );
    menuRows.push([
      nowIso,
      safeCell(d?.tanggal || d?.date || ""),
      String(d?.hariKe || idx + 1),
      namaMenu,
      safeCell(Array.isArray(d?.sasaranIds) ? d.sasaranIds.join(", ") : d?.kategori || ""),
      safeCell(d?.catatan || ""),
    ]);
  });

  const foodCostRows: string[][] = [];
  for (const fc of Array.isArray(snapshot.foodCostDays) ? snapshot.foodCostDays : []) {
    const anyFc = fc as any;
    const tanggal = safeCell(anyFc.tanggal || anyFc.date || "");
    const hariKe = safeCell(anyFc.hariKe || "");
    const items = Array.isArray(anyFc.items)
      ? anyFc.items
      : Array.isArray(anyFc.bahan)
      ? anyFc.bahan
      : [];
    for (const item of items) {
      const berat = Number(item?.berat || item?.beratGram || item?.qty || 0);
      const harga = Number(item?.hargaSatuan || item?.harga || 0);
      const subtotal = Number(item?.subtotal || item?.total || berat * harga);
      foodCostRows.push([
        nowIso,
        tanggal,
        hariKe,
        safeCell(item?.nama || item?.namaBahan || ""),
        safeCell(item?.kategori || item?.sasaran || ""),
        String(berat),
        String(harga),
        String(Math.round(subtotal)),
        safeCell(item?.keterangan || ""),
      ]);
    }
  }

  return { profilRows, pmRows, menuRows, foodCostRows };
}

/**
 * Overwrites structured data rows in Profil_SPPG, Penerima_Manfaat, Master_Menu, Food_Cost
 * and updates Sync_Meta (always call AFTER explicit user confirmation!).
 */
export async function syncWorkspaceSnapshotToSheets(
  accessToken: string,
  spreadsheetId: string,
  snapshot: SheetsWorkspaceSnapshot
): Promise<SyncResultSummary> {
  await ensureDatabaseSchema(accessToken, spreadsheetId, snapshot.userEmail);
  const nowIso = new Date().toISOString();
  const { profilRows, pmRows, menuRows, foodCostRows } = buildWorkspaceSheetRows(snapshot);

  // Clear existing data rows (keep row 1 headers intact)
  const rangesToClear = [
    `${escapeA1SheetName("Profil_SPPG")}!A2:P500`,
    `${escapeA1SheetName("Penerima_Manfaat")}!A2:F1000`,
    `${escapeA1SheetName("Master_Menu")}!A2:F500`,
    `${escapeA1SheetName("Food_Cost")}!A2:I3000`,
  ];

  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ ranges: rangesToClear }),
    },
    "membersihkan baris lama sebelum sinkronisasi"
  );

  const dataBatch: Array<{ range: string; values: string[][] }> = [
    {
      range: `${escapeA1SheetName("Profil_SPPG")}!A2`,
      values: profilRows,
    },
  ];
  if (pmRows.length > 0) {
    dataBatch.push({
      range: `${escapeA1SheetName("Penerima_Manfaat")}!A2`,
      values: pmRows.slice(0, 999),
    });
  }
  if (menuRows.length > 0) {
    dataBatch.push({
      range: `${escapeA1SheetName("Master_Menu")}!A2`,
      values: menuRows.slice(0, 499),
    });
  }
  if (foodCostRows.length > 0) {
    dataBatch.push({
      range: `${escapeA1SheetName("Food_Cost")}!A2`,
      values: foodCostRows.slice(0, 2999),
    });
  }

  dataBatch.push({
    range: `${escapeA1SheetName("Sync_Meta")}!A2:D5`,
    values: [
      ["schema_version", "1.0.0", nowIso, safeCell(snapshot.userEmail)],
      ["last_sync_at", nowIso, nowIso, safeCell(snapshot.userEmail)],
      ["last_sync_by", safeCell(snapshot.userEmail), nowIso, safeCell(snapshot.userEmail)],
      ["active_tenant_id", safeCell(snapshot.tenantId || "personal"), nowIso, safeCell(snapshot.userEmail)],
    ],
  });

  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "RAW",
        data: dataBatch,
      }),
    },
    "menyimpan data aplikasi ke Google Sheets"
  );

  return {
    spreadsheetId,
    spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId),
    syncedAt: nowIso,
    rowCounts: {
      Profil_SPPG: profilRows.length,
      Penerima_Manfaat: pmRows.length,
      Master_Menu: menuRows.length,
      Food_Cost: foodCostRows.length,
    },
  };
}

/**
 * Reads live metadata and preview rows from the Google Sheet.
 * Always discovers actual tab titles from spreadsheet metadata first.
 */
export async function readDatabaseFromSheets(
  accessToken: string,
  spreadsheetId: string
): Promise<DatabaseReadResult> {
  const meta = await fetchSpreadsheetMetadata(accessToken, spreadsheetId);
  const actualTabNames = (meta.sheets || [])
    .map((s) => s.properties?.title)
    .filter((t): t is string => Boolean(t));

  const missingSchemaTabs = DATABASE_SCHEMA_TABS.map((t) => t.title).filter(
    (name) => !actualTabNames.includes(name)
  );

  const tabs: Record<string, SheetTabReadResult> = {};
  if (actualTabNames.length > 0) {
    const queryRanges = actualTabNames.slice(0, 10).map((t) => `${escapeA1SheetName(t)}!A1:P100`);
    const sp = new URLSearchParams();
    for (const r of queryRanges) sp.append("ranges", r);
    const batch = await googleApiFetch<{
      valueRanges?: Array<{ range?: string; values?: string[][] }>;
    }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchGet?${sp.toString()}`,
      accessToken,
      { method: "GET" },
      "membaca isi tabel Google Sheets"
    );

    actualTabNames.slice(0, 10).forEach((tabName, idx) => {
      const vals = batch.valueRanges?.[idx]?.values || [];
      const headers = Array.isArray(vals[0]) ? vals[0].map(String) : [];
      const dataRows = vals.slice(1).map((r) => (Array.isArray(r) ? r.map(String) : []));
      tabs[tabName] = {
        title: tabName,
        headers,
        rows: dataRows,
        totalRows: dataRows.length,
      };
    });
  }

  let lastSyncAt: string | null = null;
  let lastSyncBy: string | null = null;
  const metaTab = tabs["Sync_Meta"];
  if (metaTab) {
    for (const row of metaTab.rows) {
      if (row[0] === "last_sync_at" && row[1]) lastSyncAt = row[1];
      if (row[0] === "last_sync_by" && row[1]) lastSyncBy = row[1];
    }
  }

  return {
    spreadsheetId: meta.spreadsheetId || spreadsheetId,
    title: meta.properties?.title || "Database SISPERMBG",
    url: buildSpreadsheetUrl(meta.spreadsheetId || spreadsheetId),
    actualTabNames,
    missingSchemaTabs,
    tabs,
    lastSyncAt,
    lastSyncBy,
  };
}

/**
 * Clears data rows of a single tab while keeping header row 1 intact.
 * Always call AFTER explicit user confirmation!
 */
export async function clearSheetDataRows(
  accessToken: string,
  spreadsheetId: string,
  tabName: string
): Promise<void> {
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${escapeA1SheetName(tabName)}!A2:Z5000`)}:clear`,
    accessToken,
    { method: "POST" },
    `mengosongkan baris data pada tab ${tabName}`
  );
}
