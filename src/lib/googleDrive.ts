/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getInMemoryProviderToken, SUPABASE_DASHBOARD_PROVIDERS_URL } from "./supabase.ts";

export const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const GOOGLE_DOCS_SCOPE = "https://www.googleapis.com/auth/documents";
export const DRIVE_OAUTH_AUDIENCE_URL = SUPABASE_DASHBOARD_PROVIDERS_URL;

export interface DriveSessionInfo {
  accessToken: string;
  email: string;
  displayName?: string;
  connectedAt: number;
}

export interface DriveUploadResult {
  fileId: string;
  name: string;
  webViewLink?: string;
  folderId: string;
  folderWebViewLink?: string;
}

export interface OrganizationalDriveConfig {
  sppgName: string;
  userEmail: string;
  userRole: string;
  periodLabel: string;
  folderCategory?: string;
  shareWithEmail?: string;
  shareRole?: "reader" | "writer";
}

export interface DrivePermissionEntry {
  id: string;
  type: string;
  role: string;
  emailAddress?: string;
  displayName?: string;
}

export interface OrganizationalDriveHierarchyResult {
  rootFolder: { id: string; name: string; webViewLink?: string };
  orgFolder: { id: string; name: string; webViewLink?: string };
  userFolder: { id: string; name: string; webViewLink?: string };
  periodFolder: { id: string; name: string; webViewLink?: string };
  targetFolder: { id: string; name: string; webViewLink?: string };
  hierarchyPath: string;
  permissionResult?: {
    applied: boolean;
    targetEmail?: string;
    role?: "reader" | "writer";
    warning?: string;
  };
}

export type DriveAuthErrorCode =
  | "testing_access_denied"
  | "unauthorized_domain"
  | "popup_blocked"
  | "popup_closed"
  | "popup_timeout"
  | "cancelled"
  | "network_blocked"
  | "missing_token"
  | "unknown";

export class DriveConnectionError extends Error {
  code: DriveAuthErrorCode;
  attemptedEmail?: string;

  constructor(code: DriveAuthErrorCode, message: string, attemptedEmail?: string) {
    super(message);
    this.name = "DriveConnectionError";
    this.code = code;
    this.attemptedEmail = attemptedEmail;
  }
}

export interface ConnectDriveOptions {
  skipLoginHint?: boolean;
  /** When true and hintEmail exists, binds login_hint cleanly without forcing select_account screen unless requested */
  bindToUserEmail?: boolean;
}

// Strict in-memory OAuth token storage (never persisted to localStorage or sessionStorage)
let inMemoryDriveSession: DriveSessionInfo | null = null;
let isDriveConnectingFlag = false;
let activeCancelReject: ((err: DriveConnectionError) => void) | null = null;

export function getDriveSession(): DriveSessionInfo | null {
  return inMemoryDriveSession;
}

export function setInMemoryDriveSession(session: DriveSessionInfo | null): void {
  inMemoryDriveSession = session;
}

export function clearDriveSession(): void {
  inMemoryDriveSession = null;
}

export function getIsDriveConnecting(): boolean {
  return isDriveConnectingFlag;
}

export function cancelGoogleDriveConnect(): void {
  if (activeCancelReject) {
    const rejectFn = activeCancelReject;
    activeCancelReject = null;
    isDriveConnectingFlag = false;
    rejectFn(
      new DriveConnectionError(
        "cancelled",
        "Proses menghubungkan Google Drive dibatalkan. Anda dapat mencoba lagi kapan saja."
      )
    );
  } else {
    isDriveConnectingFlag = false;
  }
}

export function sanitizeDriveName(name: string, fallback = "Arsip"): string {
  const cleaned = (name || "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, 90);
}

function getConfiguredGoogleOAuthClientId(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  const fromEnv = String(env.VITE_GOOGLE_OAUTH_CLIENT_ID || "").trim();
  if (fromEnv) return fromEnv;
  try {
    return String(localStorage.getItem("sisper_google_oauth_client_id") || "").trim();
  } catch {
    return "";
  }
}

let gisLoadPromise: Promise<void> | null = null;
function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser environment required"));
  }
  const win = window as any;
  if (win.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector('script[data-sisper-gis="1"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Gagal memuat Google Identity Services.")), {
        once: true,
      });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.dataset.sisperGis = "1";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Gagal memuat skrip otorisasi Google."));
    document.head.appendChild(script);
  }).finally(() => {
    gisLoadPromise = null;
  });

  return gisLoadPromise;
}

export async function requestGoogleWorkspaceAccessToken(params: {
  scopes: string[];
  hintEmail?: string;
  prompt?: string;
}): Promise<{ accessToken: string; email?: string }> {
  const clientId = getConfiguredGoogleOAuthClientId();
  if (!clientId) {
    const fallbackProviderToken = getInMemoryProviderToken();
    if (fallbackProviderToken) {
      return { accessToken: fallbackProviderToken, email: params.hintEmail };
    }
    throw new DriveConnectionError(
      "missing_token",
      "Client ID OAuth Google (VITE_GOOGLE_OAUTH_CLIENT_ID) belum dikonfigurasi untuk akses langsung Google Drive/Sheets. Tambahkan VITE_GOOGLE_OAUTH_CLIENT_ID pada environment aplikasi Anda.",
      params.hintEmail
    );
  }

  await loadGoogleIdentityScript();
  const oauth2 = (window as any).google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new DriveConnectionError("network_blocked", "Layanan Google OAuth gagal dimuat di browser ini.");
  }

  return new Promise<{ accessToken: string; email?: string }>((resolve, reject) => {
    let settled = false;
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: params.scopes.join(" "),
      hint: params.hintEmail,
      prompt: params.prompt ?? "consent",
      callback: (resp: any) => {
        if (settled) return;
        settled = true;
        if (resp?.error || !resp?.access_token) {
          reject(
            classifyDriveAuthError(
              { code: resp?.error, message: resp?.error_description || resp?.error || "Otorisasi ditolak" },
              params.hintEmail
            )
          );
          return;
        }
        resolve({ accessToken: resp.access_token, email: params.hintEmail });
      },
      error_callback: (err: any) => {
        if (settled) return;
        settled = true;
        reject(classifyDriveAuthError(err, params.hintEmail));
      },
    });
    client.requestAccessToken();
  });
}

function classifyDriveAuthError(err: any, attemptedEmail?: string): DriveConnectionError {
  if (err instanceof DriveConnectionError) return err;

  const code = String(err?.code || err?.type || "").toLowerCase();
  const rawMsg = String(err?.message || err || "");
  const lowerMsg = rawMsg.toLowerCase();

  if (
    lowerMsg.includes("access_denied") ||
    lowerMsg.includes("403") ||
    lowerMsg.includes("verification process") ||
    lowerMsg.includes("being tested") ||
    lowerMsg.includes("developer-approved") ||
    lowerMsg.includes("org_internal") ||
    lowerMsg.includes("admin_policy_enforced")
  ) {
    const emailLabel = attemptedEmail ? ` (${attemptedEmail})` : "";
    return new DriveConnectionError(
      "testing_access_denied",
      `Akses Google Drive diblokir (Error 403: access_denied) untuk akun${emailLabel} karena aplikasi OAuth Google masih berstatus Testing. Tambahkan email tersebut di Google Auth Platform → Audience → Test users (atau klik Publish App), lalu coba lagi.`,
      attemptedEmail
    );
  }

  if (code === "popup_blocked" || lowerMsg.includes("popup_failed_to_open")) {
    return new DriveConnectionError(
      "popup_blocked",
      "Pop-up Google Drive diblokir browser. Izinkan pop-up untuk situs ini atau buka aplikasi di Tab Baru lalu coba kembali.",
      attemptedEmail
    );
  }

  if (code === "popup_closed" || lowerMsg.includes("popup_closed")) {
    return new DriveConnectionError(
      "popup_closed",
      "Jendela login Google Drive ditutup sebelum otorisasi selesai.",
      attemptedEmail
    );
  }

  if (lowerMsg.includes("network")) {
    return new DriveConnectionError(
      "network_blocked",
      "Koneksi ke Google Auth terhalang iframe atau jaringan. Silakan buka aplikasi di Tab Baru lalu hubungkan Google Drive.",
      attemptedEmail
    );
  }

  return new DriveConnectionError(
    "unknown",
    rawMsg || "Gagal menghubungkan Google Drive. Silakan coba lagi.",
    attemptedEmail
  );
}

/**
 * Connects user's Google account for Google Drive & Docs access using Google Identity Services (strictly in-memory).
 */
export async function connectGoogleDrive(
  hintEmail?: string,
  options?: ConnectDriveOptions
): Promise<DriveSessionInfo> {
  if (activeCancelReject) {
    try {
      activeCancelReject(
        new DriveConnectionError("cancelled", "Permintaan login sebelumnya digantikan permintaan baru.")
      );
    } catch {}
    activeCancelReject = null;
  }

  const cleanHint =
    !options?.skipLoginHint &&
    hintEmail &&
    hintEmail.includes("@") &&
    !hintEmail.endsWith("@sispermbg.id")
      ? hintEmail.trim()
      : undefined;

  isDriveConnectingFlag = true;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  try {
    const tokenPromise = requestGoogleWorkspaceAccessToken({
      scopes: [GOOGLE_DRIVE_SCOPE, GOOGLE_DOCS_SCOPE],
      hintEmail: cleanHint,
      prompt: options?.bindToUserEmail && cleanHint ? "consent" : "select_account consent",
    });

    const guardPromise = new Promise<never>((_, reject) => {
      activeCancelReject = reject;
      timeoutId = setTimeout(() => {
        activeCancelReject = null;
        reject(
          new DriveConnectionError(
            "popup_timeout",
            "Waktu tunggu otorisasi Google Drive habis (popup tertutup atau tertahan). Silakan klik Hubungkan ulang atau pilih akun Google lain.",
            cleanHint
          )
        );
      }, 120_000);
    });

    const result = await Promise.race([tokenPromise, guardPromise]);
    const session: DriveSessionInfo = {
      accessToken: result.accessToken,
      email: result.email || cleanHint || "Akun Google Terhubung",
      connectedAt: Date.now(),
    };
    inMemoryDriveSession = session;
    return session;
  } catch (err: any) {
    throw classifyDriveAuthError(err, cleanHint);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    activeCancelReject = null;
    isDriveConnectingFlag = false;
  }
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function handleDriveApiResponse<T>(res: Response, actionLabel: string): Promise<T> {
  if (res.status === 401 || res.status === 403) {
    if (res.status === 401) {
      clearDriveSession();
    }
    let detail = "";
    try {
      const errBody = await res.json();
      detail = errBody?.error?.message || "";
    } catch {
      // ignore parse failure
    }
    throw new Error(
      `Otorisasi Google Drive gagal (${res.status}) saat ${actionLabel}. ${detail || "Silakan hubungkan ulang Google Drive Anda."}`
    );
  }
  if (!res.ok) {
    let detail = "";
    try {
      const errBody = await res.json();
      detail = errBody?.error?.message || JSON.stringify(errBody);
    } catch {
      detail = await res.text();
    }
    throw new Error(`Gagal ${actionLabel} (${res.status}): ${detail}`);
  }
  return res.json() as Promise<T>;
}

/**
 * Finds an existing Google Drive folder by name (and optional parentId) or creates a new one.
 */
export async function findOrCreateDriveFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const safeName = sanitizeDriveName(folderName, "Folder_Arsip");
  const queryParts = [
    `mimeType = 'application/vnd.google-apps.folder'`,
    `name = '${escapeDriveQueryValue(safeName)}'`,
    `trashed = false`,
  ];
  if (parentId) {
    queryParts.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
  }

  const searchUrl =
    `https://www.googleapis.com/drive/v3/files?` +
    new URLSearchParams({
      q: queryParts.join(" and "),
      fields: "files(id, name, webViewLink)",
      spaces: "drive",
      pageSize: "5",
    }).toString();

  const searchRes = await fetch(searchUrl, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const searchData = await handleDriveApiResponse<{
    files?: Array<{ id: string; name: string; webViewLink?: string }>;
  }>(searchRes, `mencari folder "${safeName}"`);

  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0];
  }

  const metadata: Record<string, any> = {
    name: safeName,
    mimeType: "application/vnd.google-apps.folder",
  };
  if (parentId) {
    metadata.parents = [parentId];
  }

  const createRes = await fetch(
    "https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(metadata),
    }
  );

  return handleDriveApiResponse<{ id: string; name: string; webViewLink?: string }>(
    createRes,
    `membuat folder "${safeName}"`
  );
}

/**
 * Uploads a PDF Blob into a specific Google Drive folder using multipart/related upload.
 */
export async function uploadPdfToDriveFolder(
  accessToken: string,
  folderId: string,
  fileName: string,
  pdfBlob: Blob
): Promise<DriveUploadResult> {
  const safeFileName = sanitizeDriveName(fileName.replace(/\.pdf$/i, ""), "Arsip") + ".pdf";
  const metadata = {
    name: safeFileName,
    mimeType: "application/pdf",
    parents: [folderId],
  };

  const boundary = `sispermbg_drive_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const metadataPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n`;
  const mediaHeader =
    `--${boundary}\r\n` +
    `Content-Type: application/pdf\r\n\r\n`;
  const closingBoundary = `\r\n--${boundary}--`;

  const bodyBlob = new Blob([metadataPart, mediaHeader, pdfBlob, closingBoundary], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const uploadRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: bodyBlob,
    }
  );

  const created = await handleDriveApiResponse<{
    id: string;
    name: string;
    webViewLink?: string;
  }>(uploadRes, `mengunggah file PDF "${safeFileName}"`);

  return {
    fileId: created.id,
    name: created.name,
    webViewLink: created.webViewLink,
    folderId,
  };
}

export function isValidDriveShareEmail(email: string): boolean {
  const clean = (email || "").trim().toLowerCase();
  if (!clean || clean.endsWith("@sispermbg.id")) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

/**
 * Lists current Drive permissions for a folder created by the app.
 */
export async function listDriveFolderPermissions(
  accessToken: string,
  folderId: string
): Promise<DrivePermissionEntry[]> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    folderId
  )}/permissions?fields=permissions(id,type,role,emailAddress,displayName)`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = await handleDriveApiResponse<{ permissions?: DrivePermissionEntry[] }>(
    res,
    "membaca daftar hak akses folder Drive"
  );
  return Array.isArray(data.permissions) ? data.permissions : [];
}

/**
 * Grants explicit user-scoped Drive permission (reader or writer) on a specific folder
 * created by this app. Never creates public ("anyone") permissions.
 */
export async function applyDriveFolderPermission(
  accessToken: string,
  folderId: string,
  targetEmail: string,
  role: "reader" | "writer" = "reader"
): Promise<{ applied: boolean; targetEmail: string; role: "reader" | "writer"; warning?: string }> {
  const cleanEmail = (targetEmail || "").trim().toLowerCase();
  if (!isValidDriveShareEmail(cleanEmail)) {
    return {
      applied: false,
      targetEmail: cleanEmail,
      role,
      warning: "Email penerima hak akses tidak valid.",
    };
  }

  try {
    const existing = await listDriveFolderPermissions(accessToken, folderId).catch(() => []);
    const alreadyMatched = existing.find(
      (p) =>
        (p.emailAddress || "").toLowerCase() === cleanEmail &&
        (p.role === role || p.role === "owner" || (role === "reader" && p.role === "writer"))
    );
    if (alreadyMatched) {
      return { applied: true, targetEmail: cleanEmail, role };
    }

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        folderId
      )}/permissions?sendNotificationEmail=false&fields=id,role,emailAddress,type`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "user",
          role,
          emailAddress: cleanEmail,
        }),
      }
    );

    if (!res.ok) {
      let errMsg = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        errMsg = body?.error?.message || errMsg;
      } catch {
        // ignore parse error
      }
      return {
        applied: false,
        targetEmail: cleanEmail,
        role,
        warning: `Dokumen tersimpan, namun izin folder ke ${cleanEmail} dilewati (${errMsg}).`,
      };
    }

    return { applied: true, targetEmail: cleanEmail, role };
  } catch (err: any) {
    return {
      applied: false,
      targetEmail: cleanEmail,
      role,
      warning: err?.message || "Gagal menerapkan hak akses folder.",
    };
  }
}

/**
 * Ensures full organizational Google Drive folder hierarchy:
 * Arsip SISPERMBG -> [Nama SPPG / Organisasi] -> [Peran - Email Pengguna] -> [Periode / Bulan] -> [Folder Kategori]
 * Optionally applies explicit organizational sharing permissions on the user/SPPG folder when confirmed by user.
 */
export async function ensureOrganizationalDriveHierarchy(
  accessToken: string,
  config: OrganizationalDriveConfig
): Promise<OrganizationalDriveHierarchyResult> {
  const safeSppg = sanitizeDriveName(config.sppgName || "SPPG Aktif", "SPPG Aktif");
  const cleanRole = sanitizeDriveName(config.userRole || "USER", "USER");
  const cleanUser = sanitizeDriveName(config.userEmail || "Akun_Pengguna", "Akun_Pengguna");
  const userFolderLabel = sanitizeDriveName(`${cleanRole} - ${cleanUser}`, cleanUser);
  const safePeriod = sanitizeDriveName(config.periodLabel || "Periode Aktif", "Periode Aktif");

  const rootFolder = await findOrCreateDriveFolder(accessToken, "Arsip SISPERMBG");
  const orgFolder = await findOrCreateDriveFolder(accessToken, safeSppg, rootFolder.id);
  const userFolder = await findOrCreateDriveFolder(accessToken, userFolderLabel, orgFolder.id);
  const periodFolder = await findOrCreateDriveFolder(accessToken, safePeriod, userFolder.id);

  let targetFolder = periodFolder;
  const pathSegments = ["Arsip SISPERMBG", orgFolder.name, userFolder.name, periodFolder.name];

  if (config.folderCategory && config.folderCategory.trim()) {
    targetFolder = await findOrCreateDriveFolder(
      accessToken,
      sanitizeDriveName(config.folderCategory, "Laporan Terpadu"),
      periodFolder.id
    );
    pathSegments.push(targetFolder.name);
  }

  let permissionResult: OrganizationalDriveHierarchyResult["permissionResult"] = undefined;
  const shareEmail = (config.shareWithEmail || "").trim().toLowerCase();
  if (
    shareEmail &&
    isValidDriveShareEmail(shareEmail) &&
    shareEmail !== (config.userEmail || "").trim().toLowerCase()
  ) {
    permissionResult = await applyDriveFolderPermission(
      accessToken,
      userFolder.id,
      shareEmail,
      config.shareRole || "reader"
    );
  }

  return {
    rootFolder,
    orgFolder,
    userFolder,
    periodFolder,
    targetFolder,
    hierarchyPath: pathSegments.join(" / "),
    permissionResult,
  };
}

