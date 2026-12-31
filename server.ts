import "dotenv/config";
import express from "express";
import cookieParser from "cookie-parser";
import nodemailer from "nodemailer";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  extractWorkspacePartitions,
  reassembleWorkspaceFromPartitions,
  type StoragePanelId,
  type StoragePartitionKind,
  type StoragePartitionRecord,
} from "./src/lib/storagePartitions.ts";
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteGithubSession,
  getGithubSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveGithubSession,
} from "./server/oauthHelpers.ts";
import {
  deleteNeonComment,
  getNeonMirrorTelemetry,
  getNeonStatus,
  insertNeonComment,
  isNeonConfigured,
  listNeonComments,
  loadWorkspaceFromNeon,
  resetNeonUserData,
  setupNeonSchema,
  syncPartitionsToNeon,
} from "./server/neonDb.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const readCliFlag = (flag: string): string | undefined => {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag && i + 1 < args.length) return args[i + 1];
    if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
  }
  return undefined;
};

const resolveServerPort = (): number => {
  const cliPort = Number(readCliFlag("--port"));
  if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT || 3000);
  if (
    process.env.NODE_ENV !== "production" &&
    Number.isFinite(envPort) &&
    Number.isFinite(nginxPort) &&
    envPort === nginxPort
  ) {
    return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
  }
  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
};

const PORT = resolveServerPort();
const HOST = readCliFlag("--host") || "0.0.0.0";
const OTP_TTL_MS = 10 * 60 * 1000; // 10 menit
const OTP_RESEND_COOLDOWN_MS = 15 * 1000; // 15 detik
const OTP_MAX_ATTEMPTS = 5;

const OTP_HMAC_SECRET =
  process.env.OTP_SECRET ||
  process.env.SMTP_PASS ||
  process.env.RESEND_API_KEY ||
  "sispermbg_gizisync_otp_signing_secret_v1";

interface OtpChallengeRecord {
  email: string;
  uid: string;
  nonce: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  used: boolean;
  lastSentAt: number;
}

const otpChallenges = new Map<string, OtpChallengeRecord>();
const usedNonces = new Set<string>();

const normalizeEmail = (email: unknown): string => {
  if (typeof email !== "string") return "";
  return email.trim().toLowerCase();
};

const isValidEmail = (email: string): boolean => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 256;
};

const hashOtpCode = (email: string, code: string, nonce: string): string => {
  return crypto
    .createHmac("sha256", OTP_HMAC_SECRET)
    .update(`${email}|${code}|${nonce}`)
    .digest("hex");
};

const signVerificationToken = (payload: {
  email: string;
  uid: string;
  nonce: string;
  codeHash: string;
  expiresAt: number;
}): string => {
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", OTP_HMAC_SECRET)
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
};

const verifyAndDecodeToken = (
  token: string
): {
  email: string;
  uid: string;
  nonce: string;
  codeHash: string;
  expiresAt: number;
} | null => {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;

  const expectedSig = crypto
    .createHmac("sha256", OTP_HMAC_SECRET)
    .update(encodedPayload)
    .digest("base64url");

  const sigBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (
      typeof parsed?.email === "string" &&
      typeof parsed?.nonce === "string" &&
      typeof parsed?.codeHash === "string" &&
      typeof parsed?.expiresAt === "number"
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
};

const extractClientIp = (req: express.Request): string => {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    const first = forwarded.split(",")[0].trim();
    return first.replace(/^::ffff:/i, "");
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].trim().replace(/^::ffff:/i, "");
  }
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim().replace(/^::ffff:/i, "");
  }
  const remote = req.socket?.remoteAddress || req.ip || "";
  const clean = remote.replace(/^::ffff:/i, "");
  if (clean === "::1" || clean === "127.0.0.1") return "127.0.0.1 (Lokal)";
  return clean || "Terdeteksi Otomatis";
};

const buildVerificationEmailHtml = (params: {
  namaLengkap: string;
  namaSPPG: string;
  email: string;
  code: string;
}) => {
  const safeName = (params.namaLengkap || "Pengguna SISPERMBG").replace(/[<>]/g, "");
  const safeSppg = (params.namaSPPG || "Satuan Pelayanan Pemenuhan Gizi").replace(/[<>]/g, "");
  return `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #112461, #1e3a8a); padding: 24px 28px; color: #ffffff; text-align: center;">
        <div style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #34d399; text-transform: uppercase;">GIZISYNC · SISPERMBG</div>
        <h2 style="margin: 8px 0 0; font-size: 20px; font-weight: 800;">Kode Verifikasi Pendaftaran Akun</h2>
      </div>
      <div style="padding: 28px; color: #1e293b; font-size: 14px; line-height: 1.6;">
        <p style="margin: 0 0 12px;">Halo <strong>${safeName}</strong>,</p>
        <p style="margin: 0 0 18px;">
          Terima kasih telah mendaftar pada sistem <strong>SISPERMBG (${safeSppg})</strong>.
          Masukkan kode verifikasi 6 digit berikut pada halaman pendaftaran untuk mengaktifkan akun Anda secara langsung:
        </p>
        <div style="background: #f1f5f9; border: 2px dashed #4f46e5; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
          <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #64748b; font-weight: 700; margin-bottom: 6px;">Kode Verifikasi Anda</div>
          <div style="font-size: 34px; font-weight: 900; letter-spacing: 10px; color: #112461; font-family: 'Courier New', monospace;">${params.code}</div>
        </div>
        <p style="margin: 0 0 10px; font-size: 13px; color: #475569;">
          Kode ini berlaku selama <strong>10 menit</strong>. Setelah berhasil divalidasi, akun Anda otomatis aktif dan terhubung di Panel Admin.
        </p>
        <p style="margin: 0; font-size: 12px; color: #94a3b8;">
          Jika Anda tidak merasa melakukan pendaftaran menggunakan email ${params.email}, abaikan pesan ini.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 14px 28px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        © 2026 GiziSync · Sistem Perencanaan & Pemantauan Gizi Nasional (SISPERMBG)
      </div>
    </div>
  `;
};

const sendVerificationEmail = async (params: {
  email: string;
  namaLengkap: string;
  namaSPPG: string;
  code: string;
}): Promise<{
  delivered: boolean;
  provider: "resend" | "smtp" | "preview";
  errorDetail?: string;
}> => {
  const subject = `[SISPERMBG] Kode Verifikasi Pendaftaran Anda: ${params.code}`;
  const html = buildVerificationEmailHtml(params);
  const text = `Halo ${params.namaLengkap || "Pengguna"},\n\nKode verifikasi pendaftaran SISPERMBG (${params.namaSPPG || "SPPG"}) Anda adalah: ${params.code}\n\nKode berlaku selama 10 menit. Masukkan kode tersebut di aplikasi untuk mengaktifkan akun Anda secara otomatis.`;

  // 1. Try Resend HTTPS API if configured
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  if (resendApiKey && resendApiKey !== "MY_RESEND_API_KEY") {
    try {
      const fromAddress = process.env.SMTP_FROM?.trim() || "SISPERMBG GiziSync <onboarding@resend.dev>";
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [params.email],
          subject,
          html,
          text,
        }),
      });
      if (resp.ok) {
        return { delivered: true, provider: "resend" };
      }
      const errText = await resp.text();
      console.warn("[OTP Email] Resend API error:", errText);
    } catch (err) {
      console.warn("[OTP Email] Resend fetch error:", err);
    }
  }

  // 2. Try Nodemailer SMTP if SMTP credentials are configured
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpUser && smtpPass && smtpUser !== "MY_SMTP_USER" && smtpPass !== "MY_SMTP_PASS") {
    try {
      const smtpHost = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
      const smtpPort = Number(process.env.SMTP_PORT || 465);
      const secure = process.env.SMTP_SECURE
        ? process.env.SMTP_SECURE === "true"
        : smtpPort === 465;

      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      const fromAddress = process.env.SMTP_FROM?.trim() || `SISPERMBG GiziSync <${smtpUser}>`;
      await transporter.sendMail({
        from: fromAddress,
        to: params.email,
        subject,
        text,
        html,
      });

      return { delivered: true, provider: "smtp" };
    } catch (err: any) {
      console.warn("[OTP Email] SMTP error:", err?.message || err);
      return {
        delivered: false,
        provider: "preview",
        errorDetail: err?.message || "Gagal terhubung ke server SMTP.",
      };
    }
  }

  // 3. Fallback preview relay when no SMTP/Resend secrets are set in runtime environment
  return { delivered: false, provider: "preview" };
};

interface ServerSheetSyncConfig {
  sheetUrl: string;
  spreadsheetId: string;
  gid: string;
  sheetTitle: string;
  spreadsheetTitle: string;
  webhookUrl?: string;
  autoWebhookEnabled?: boolean;
  lastWebhookPushAt?: string;
  lastWebhookStatus?: string;
  updatedAt: string;
  updatedBy?: string;
}

interface ServerSheetUserRow {
  rowNumber: number;
  email: string;
  namaLengkap: string;
  profesi: string;
  namaSPPG: string;
  noHp: string;
  peran: "USER" | "ADMIN";
  statusPersetujuan: "aktif" | "menunggu" | "diblokir";
  mulaiPada: string;
  berakhirPada: string;
  keterangan: string;
  loginPertama: string;
  loginTerakhir: string;
  loginCount: number;
  sumber: string;
}

const REALTIME_CACHE_FILE = path.join("/tmp", "sispermbg_realtime_hub_v1.json");
const USER_BACKUP_CACHE_FILE = path.join("/tmp", "sispermbg_user_backups_v1.json");
const PARTITIONED_BACKUP_ROOT = path.join("/tmp", "sispermbg_vault_v2");
const AUDIT_LOG_CACHE_FILE = path.join("/tmp", "sispermbg_audit_logs_v1.json");
const BACKUP_DB_CONFIG_FILE = path.join("/tmp", "sispermbg_backup_db_config_v1.json");
const GLOBAL_ACCESS_RESET_FLOOR_ISO = "2026-11-24T11:38:00.000Z";
const GLOBAL_ACCESS_RESET_FLOOR_MS = Date.parse(GLOBAL_ACCESS_RESET_FLOOR_ISO);
const REVOKED_ACCESS_WAITING_NOTE =
  "Akses diputus oleh Admin — silakan ajukan / minta akses kembali terlebih dahulu";
const MAIN_ADMIN_EMAILS = new Set([
  "syukriyusuf82@gmail.com",
  "sukriyusuf82@gmail.com",
  "syukriyusuf00@gmail.com",
]);

export type AuditCategory =
  | "acc"
  | "penangguhan"
  | "pemblokiran"
  | "perpanjangan"
  | "kuota_kontrol"
  | "pendaftaran"
  | "aksi_massal"
  | "reset_data"
  | "penghapusan";

const VALID_AUDIT_CATEGORIES = new Set<AuditCategory>([
  "acc",
  "penangguhan",
  "pemblokiran",
  "perpanjangan",
  "kuota_kontrol",
  "pendaftaran",
  "aksi_massal",
  "reset_data",
  "penghapusan",
]);

interface AuditChangeDetail {
  field: string;
  before: string;
  after: string;
}

interface ServerAuditLogEntry {
  id: string;
  timestamp: string;
  category: AuditCategory;
  actionLabel: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: "MAIN_ADMIN" | "ADMIN" | "SYSTEM";
  targetUid: string;
  targetEmail: string;
  targetName: string;
  targetSppg: string;
  summary: string;
  changes: AuditChangeDetail[];
}

interface ServerStoredUserBackup {
  uid: string;
  email: string;
  namaLengkap?: string;
  namaSPPG?: string;
  updatedAtMs: number;
  updatedAtIso: string;
  workspace: Record<string, any>;
}

interface PartitionedVaultManifest {
  format: "sispermbg_partitioned_v1";
  uid: string;
  email: string;
  namaLengkap: string;
  namaSPPG: string;
  schemaVersion: number;
  updatedAtMs: number;
  updatedAtIso: string;
  partitionHashes: Record<string, string>;
  partitionPaths: Record<string, string>;
}

const VALID_STORAGE_PANELS = new Set<StoragePanelId>([
  "sppg",
  "penerima",
  "menu",
  "foodcost",
  "ikss",
  "sop",
  "nota",
  "gizi",
  "arsip",
]);

const realtimeUsers = new Map<string, Record<string, any>>();
const realtimeDevices = new Map<string, Record<string, any>>();
const cachedSheetUsers = new Map<string, ServerSheetUserRow>();
const userWorkspaceBackups = new Map<string, ServerStoredUserBackup>();
const userPartitionMaps = new Map<string, Map<string, StoragePartitionRecord>>();
const userPartitionHashes = new Map<string, Record<string, string>>();
const deletedAccountTombstones = new Map<string, number>();
const verifiedTokenCache = new Map<
  string,
  { uid: string; email: string; emailVerified: boolean; expiresAt: number }
>();
const auditLogs: ServerAuditLogEntry[] = [];
const MAX_AUDIT_LOGS = 2500;
let sheetSyncConfig: ServerSheetSyncConfig | null = null;
let lastPublicSheetFetchAt = 0;
let activeAccessResetFloorIso = GLOBAL_ACCESS_RESET_FLOOR_ISO;
let activeAccessResetFloorMs = GLOBAL_ACCESS_RESET_FLOOR_MS;
let resetFloorAppliedIso = "";
interface SseClientEntry {
  res: express.Response;
  uid: string;
  email: string;
  isAdmin: boolean;
}

interface AdminAccessRequestNotification {
  id: string;
  uid: string;
  email: string;
  namaLengkap: string;
  profesi: string;
  namaSPPG: string;
  noHp: string;
  kind: "new_registration" | "access_requested" | "identity_update";
  timestamp: string;
}

const sseClients = new Set<SseClientEntry>();
const recentAccessRequests: AdminAccessRequestNotification[] = [];
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let backupPersistTimer: ReturnType<typeof setTimeout> | null = null;
let auditPersistTimer: ReturnType<typeof setTimeout> | null = null;
let autoWebhookTimer: ReturnType<typeof setTimeout> | null = null;

const loadAuditLogsFromDisk = () => {
  try {
    if (!fs.existsSync(AUDIT_LOG_CACHE_FILE)) return;
    const raw = fs.readFileSync(AUDIT_LOG_CACHE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.logs)) {
      auditLogs.length = 0;
      for (const item of parsed.logs) {
        if (
          item &&
          typeof item.id === "string" &&
          typeof item.timestamp === "string" &&
          VALID_AUDIT_CATEGORIES.has(item.category)
        ) {
          auditLogs.push(item as ServerAuditLogEntry);
          if (auditLogs.length >= MAX_AUDIT_LOGS) break;
        }
      }
    }
  } catch (err) {
    console.warn("[AuditLog] Notice loading audit logs:", err);
  }
};

const schedulePersistAuditLogs = () => {
  if (auditPersistTimer) return;
  auditPersistTimer = setTimeout(() => {
    auditPersistTimer = null;
    try {
      const payload = {
        updatedAt: new Date().toISOString(),
        logs: auditLogs.slice(0, MAX_AUDIT_LOGS),
      };
      fs.writeFileSync(AUDIT_LOG_CACHE_FILE, JSON.stringify(payload), "utf8");
    } catch (err) {
      console.warn("[AuditLog] Notice writing audit logs:", err);
    }
  }, 350);
};

const resolveVerifiedActorInfo = (verified: {
  uid: string;
  email: string;
  isAdmin: boolean;
  isMainAdmin: boolean;
}): {
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: "MAIN_ADMIN" | "ADMIN" | "SYSTEM";
} => {
  const email = normalizeEmail(verified.email);
  let matchedUser: Record<string, any> | null = verified.uid
    ? realtimeUsers.get(verified.uid) || null
    : null;
  if (!matchedUser && email) {
    for (const u of realtimeUsers.values()) {
      if (normalizeEmail(u?.email) === email) {
        matchedUser = u;
        break;
      }
    }
  }
  const fallbackName = email ? email.split("@")[0] : "Administrator";
  return {
    actorUid: clampField(verified.uid, 128) || "system",
    actorName: clampField(matchedUser?.namaLengkap || "", 160) || fallbackName,
    actorEmail: email || "sistem@sispermbg.local",
    actorRole: verified.isMainAdmin ? "MAIN_ADMIN" : verified.isAdmin ? "ADMIN" : "SYSTEM",
  };
};

const recordServerAuditLog = (input: {
  category: AuditCategory;
  actionLabel: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: "MAIN_ADMIN" | "ADMIN" | "SYSTEM";
  targetUid?: string;
  targetEmail?: string;
  targetName?: string;
  targetSppg?: string;
  summary: string;
  changes?: AuditChangeDetail[];
}): ServerAuditLogEntry => {
  const nowIso = new Date().toISOString();
  const safeChanges = Array.isArray(input.changes)
    ? input.changes
        .filter((c) => c && typeof c.field === "string")
        .slice(0, 12)
        .map((c) => ({
          field: clampField(c.field, 80),
          before: clampField(String(c.before ?? "—"), 240) || "—",
          after: clampField(String(c.after ?? "—"), 240) || "—",
        }))
    : [];

  const entry: ServerAuditLogEntry = {
    id: `audit_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
    timestamp: nowIso,
    category: VALID_AUDIT_CATEGORIES.has(input.category) ? input.category : "kuota_kontrol",
    actionLabel: clampField(input.actionLabel, 140) || "Perubahan Akses",
    actorUid: clampField(input.actorUid, 128) || "system",
    actorName: clampField(input.actorName, 160) || "Admin SISPERMBG",
    actorEmail: normalizeEmail(input.actorEmail) || "sistem@sispermbg.local",
    actorRole:
      input.actorRole === "MAIN_ADMIN" || input.actorRole === "ADMIN" ? input.actorRole : "SYSTEM",
    targetUid: clampField(input.targetUid || "", 128),
    targetEmail: normalizeEmail(input.targetEmail || "") || "-",
    targetName: clampField(input.targetName || "", 160) || "-",
    targetSppg: clampField(input.targetSppg || "", 160) || "-",
    summary: clampField(input.summary, 420) || "Perubahan status akses pengguna",
    changes: safeChanges,
  };

  auditLogs.unshift(entry);
  if (auditLogs.length > MAX_AUDIT_LOGS) {
    auditLogs.length = MAX_AUDIT_LOGS;
  }
  schedulePersistAuditLogs();
  broadcastRealtimeEvent("audit_log_added", entry);
  return entry;
};

const upsertAccessRequestNotification = (
  userRecord: Record<string, any>,
  kind: AdminAccessRequestNotification["kind"]
) => {
  const email = normalizeEmail(userRecord?.email);
  const uid = clampField(userRecord?.uid || userRecord?.id, 128);
  if (!email || isProtectedMainAdminEmail(email)) return;

  const nowIso = new Date().toISOString();
  const notif: AdminAccessRequestNotification = {
    id: `${email}_${Date.now()}`,
    uid: uid || email,
    email,
    namaLengkap: clampField(userRecord?.namaLengkap || "", 160) || email.split("@")[0] || "Pengguna Baru",
    profesi: clampField(userRecord?.profesi || "", 120) || "Ahli Gizi",
    namaSPPG: clampField(userRecord?.namaSPPG || "", 160) || "-",
    noHp: clampField(userRecord?.noHp || "", 40) || "-",
    kind,
    timestamp: nowIso,
  };

  for (let i = recentAccessRequests.length - 1; i >= 0; i--) {
    const existing = recentAccessRequests[i];
    if (normalizeEmail(existing.email) === email || (uid && existing.uid === uid)) {
      recentAccessRequests.splice(i, 1);
    }
  }
  recentAccessRequests.unshift(notif);
  if (recentAccessRequests.length > 40) {
    recentAccessRequests.length = 40;
  }

  broadcastRealtimeEvent("admin_access_request", notif);
};

const resolveAccessRequestNotification = (uid?: string, email?: string) => {
  const cleanEmail = normalizeEmail(email);
  const cleanUid = clampField(uid, 128);
  if (!cleanEmail && !cleanUid) return;

  let removed = false;
  for (let i = recentAccessRequests.length - 1; i >= 0; i--) {
    const item = recentAccessRequests[i];
    if (
      (cleanEmail && normalizeEmail(item.email) === cleanEmail) ||
      (cleanUid && item.uid === cleanUid)
    ) {
      recentAccessRequests.splice(i, 1);
      removed = true;
    }
  }
  if (removed) {
    broadcastRealtimeEvent("admin_access_request_resolved", {
      uid: cleanUid,
      email: cleanEmail,
    });
  }
};

const readFirebaseAppletConfigFile = (): Record<string, any> | null => {
  const candidates = [
    path.resolve(__dirname, "firebase-applet-config.json"),
    path.resolve(process.cwd(), "firebase-applet-config.json"),
  ];
  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {}
  }
  return null;
};

const getFirebaseWebApiKey = (): string => {
  const envKey = String(
    process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || ""
  ).trim();
  if (envKey) return envKey;
  const parsed = readFirebaseAppletConfigFile();
  if (typeof parsed?.apiKey === "string") return parsed.apiKey.trim();
  return "";
};

const hashPartitionPayload = (data: unknown): string => {
  try {
    const serialized = JSON.stringify(data ?? null);
    return crypto.createHash("sha256").update(serialized).digest("hex");
  } catch {
    return crypto.createHash("sha256").update("null").digest("hex");
  }
};

const sanitizePartitionRelativePath = (
  rawPath: unknown,
  fallbackId: string,
  panel: StoragePanelId,
  kind: StoragePartitionKind,
  dateKey?: string
): string => {
  const defaultRel =
    kind === "panel_date" && dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
      ? `dates/${dateKey}/${panel}.json`
      : fallbackId.startsWith("arsip_p_")
      ? `arsip/periods/${fallbackId}.json`
      : fallbackId.startsWith("arsip_d_")
      ? `arsip/docs/${fallbackId}.json`
      : `panels/${fallbackId.replace(/^panel_/, "")}.json`;

  if (typeof rawPath !== "string" || !rawPath.trim()) return defaultRel;
  const segments = rawPath
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s !== "." && s !== ".." && /^[a-zA-Z0-9._-]+$/.test(s));
  if (segments.length < 2 || !segments[segments.length - 1].endsWith(".json")) {
    return defaultRel;
  }
  return segments.join("/");
};

const normalizeIncomingPartitions = (rawList: unknown[]): StoragePartitionRecord[] => {
  const out: StoragePartitionRecord[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rawId = clampField((item as any).partitionId || "", 120);
    if (!rawId || !/^[a-zA-Z0-9_-]+$/.test(rawId)) continue;
    const panel = String((item as any).panel || "").trim() as StoragePanelId;
    if (!VALID_STORAGE_PANELS.has(panel)) continue;
    const rawKind = String((item as any).kind || "").trim();
    const kind: StoragePartitionKind =
      rawKind === "panel_date" || rawKind === "panel_item" ? rawKind : "panel_base";
    const rawDateKey =
      typeof (item as any).dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test((item as any).dateKey.trim())
        ? (item as any).dateKey.trim()
        : undefined;
    const subKey =
      typeof (item as any).subKey === "string" && (item as any).subKey.trim()
        ? clampField((item as any).subKey.trim(), 120)
        : undefined;
    const relativePath = sanitizePartitionRelativePath(
      (item as any).relativePath,
      rawId,
      panel,
      kind,
      rawDateKey
    );
    out.push({
      partitionId: rawId,
      panel,
      kind,
      ...(rawDateKey ? { dateKey: rawDateKey } : {}),
      ...(subKey ? { subKey } : {}),
      relativePath,
      data: (item as any).data,
    });
  }
  return out;
};

const buildPartitionManifest = (
  record: ServerStoredUserBackup,
  partMap: Map<string, StoragePartitionRecord>,
  hashes: Record<string, string>
): PartitionedVaultManifest => {
  const partitionHashes: Record<string, string> = {};
  const partitionPaths: Record<string, string> = {};
  const sortedIds = Array.from(partMap.keys()).sort();
  for (const pid of sortedIds) {
    const part = partMap.get(pid)!;
    partitionHashes[pid] = hashes[pid] || hashPartitionPayload(part.data);
    partitionPaths[pid] = part.relativePath;
  }
  return {
    format: "sispermbg_partitioned_v1",
    uid: record.uid,
    email: record.email || "",
    namaLengkap: record.namaLengkap || "",
    namaSPPG: record.namaSPPG || "",
    schemaVersion: Number(record.workspace?.schemaVersion || 3),
    updatedAtMs: Number(record.updatedAtMs) || Date.now(),
    updatedAtIso: record.updatedAtIso || new Date().toISOString(),
    partitionHashes,
    partitionPaths,
  };
};

const syncUserPartitionIndex = (
  uid: string,
  incomingPartitions: StoragePartitionRecord[],
  options?: {
    deletedPartitionIds?: string[];
    expectedPartitionIds?: string[] | null;
    replaceAll?: boolean;
  }
): {
  partMap: Map<string, StoragePartitionRecord>;
  hashes: Record<string, string>;
  changedPartitions: StoragePartitionRecord[];
  deletedPartitions: Array<{ partitionId: string; relativePath: string }>;
} => {
  let partMap = userPartitionMaps.get(uid);
  let hashes = userPartitionHashes.get(uid);
  if (!partMap) {
    partMap = new Map<string, StoragePartitionRecord>();
    userPartitionMaps.set(uid, partMap);
  }
  if (!hashes) {
    hashes = {};
    userPartitionHashes.set(uid, hashes);
  }

  const changedPartitions: StoragePartitionRecord[] = [];
  const deletedPartitions: Array<{ partitionId: string; relativePath: string }> = [];

  if (options?.replaceAll) {
    const incomingIds = new Set(incomingPartitions.map((p) => p.partitionId));
    for (const [oldId, oldPart] of partMap.entries()) {
      if (!incomingIds.has(oldId)) {
        deletedPartitions.push({ partitionId: oldId, relativePath: oldPart.relativePath });
        partMap.delete(oldId);
        delete hashes[oldId];
      }
    }
  } else {
    const explicitDeleted = new Set(options?.deletedPartitionIds || []);
    if (Array.isArray(options?.expectedPartitionIds) && options.expectedPartitionIds.length > 0) {
      const expectedSet = new Set(options.expectedPartitionIds);
      for (const existingId of partMap.keys()) {
        if (!expectedSet.has(existingId)) {
          explicitDeleted.add(existingId);
        }
      }
    }
    for (const delId of explicitDeleted) {
      const prevPart = partMap.get(delId);
      if (prevPart) {
        deletedPartitions.push({ partitionId: delId, relativePath: prevPart.relativePath });
        partMap.delete(delId);
      }
      delete hashes[delId];
    }
  }

  for (const part of incomingPartitions) {
    const nextHash = hashPartitionPayload(part.data);
    const prevHash = hashes[part.partitionId];
    const prevPart = partMap.get(part.partitionId);
    if (prevHash !== nextHash || prevPart?.relativePath !== part.relativePath) {
      changedPartitions.push(part);
    }
    if (prevPart && prevPart.relativePath !== part.relativePath) {
      deletedPartitions.push({
        partitionId: part.partitionId,
        relativePath: prevPart.relativePath,
      });
    }
    partMap.set(part.partitionId, part);
    hashes[part.partitionId] = nextHash;
  }

  return { partMap, hashes, changedPartitions, deletedPartitions };
};

const resolveSafePartitionDiskPath = (uidDir: string, relativePath: string): string | null => {
  const resolvedBase = path.resolve(uidDir);
  const resolvedTarget = path.resolve(uidDir, relativePath);
  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) return null;
  return resolvedTarget;
};

const persistUserPartitionsToDisk = (
  record: ServerStoredUserBackup,
  partMap: Map<string, StoragePartitionRecord>,
  hashes: Record<string, string>,
  changedPartitions: StoragePartitionRecord[],
  deletedPartitions: Array<{ partitionId: string; relativePath: string }>
) => {
  try {
    const safeUid = sanitizeGithubSafeUid(record.uid);
    const uidDir = path.join(PARTITIONED_BACKUP_ROOT, safeUid);
    fs.mkdirSync(uidDir, { recursive: true });

    for (const del of deletedPartitions) {
      const target = resolveSafePartitionDiskPath(uidDir, del.relativePath);
      if (target && fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {}
      }
    }

    for (const part of changedPartitions) {
      const target = resolveSafePartitionDiskPath(uidDir, part.relativePath);
      if (!target) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(
        target,
        JSON.stringify({
          partitionId: part.partitionId,
          panel: part.panel,
          kind: part.kind,
          ...(part.dateKey ? { dateKey: part.dateKey } : {}),
          ...(part.subKey ? { subKey: part.subKey } : {}),
          relativePath: part.relativePath,
          updatedAtMs: record.updatedAtMs,
          hash: hashes[part.partitionId] || hashPartitionPayload(part.data),
          data: part.data,
        }),
        "utf8"
      );
    }

    const manifest = buildPartitionManifest(record, partMap, hashes);
    fs.writeFileSync(path.join(uidDir, "manifest.json"), JSON.stringify(manifest), "utf8");
  } catch (err) {
    console.warn("[BackupVaultV2] Notice writing partitioned backup:", err);
  }
};

const loadUserBackupsFromDisk = () => {
  try {
    if (fs.existsSync(USER_BACKUP_CACHE_FILE)) {
      const raw = fs.readFileSync(USER_BACKUP_CACHE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.backups)) {
        parsed.backups.forEach((b: any) => {
          if (b && typeof b.uid === "string" && b.uid && b.workspace && typeof b.workspace === "object") {
            userWorkspaceBackups.set(b.uid, b);
            const extracted = extractWorkspacePartitions(b.workspace);
            syncUserPartitionIndex(b.uid, extracted, { replaceAll: true });
          }
        });
      }
    }
  } catch (err) {
    console.warn("[BackupRelay] Notice loading legacy backups:", err);
  }

  try {
    if (!fs.existsSync(PARTITIONED_BACKUP_ROOT)) return;
    const uidDirs = fs.readdirSync(PARTITIONED_BACKUP_ROOT, { withFileTypes: true });
    for (const dirEnt of uidDirs) {
      if (!dirEnt.isDirectory()) continue;
      const uidDir = path.join(PARTITIONED_BACKUP_ROOT, dirEnt.name);
      const manifestFile = path.join(uidDir, "manifest.json");
      if (!fs.existsSync(manifestFile)) continue;
      try {
        const manifestRaw = fs.readFileSync(manifestFile, "utf8");
        const manifest = JSON.parse(manifestRaw) as PartitionedVaultManifest;
        if (!manifest || typeof manifest.uid !== "string" || !manifest.partitionPaths) continue;

        const loadedParts: StoragePartitionRecord[] = [];
        const loadedHashes: Record<string, string> = {};
        for (const [pid, relPath] of Object.entries(manifest.partitionPaths)) {
          const filePath = resolveSafePartitionDiskPath(uidDir, relPath);
          if (!filePath || !fs.existsSync(filePath)) continue;
          try {
            const partJson = JSON.parse(fs.readFileSync(filePath, "utf8"));
            if (!partJson || !VALID_STORAGE_PANELS.has(partJson.panel)) continue;
            loadedParts.push({
              partitionId: String(partJson.partitionId || pid),
              panel: partJson.panel,
              kind: partJson.kind || "panel_base",
              ...(partJson.dateKey ? { dateKey: partJson.dateKey } : {}),
              ...(partJson.subKey ? { subKey: partJson.subKey } : {}),
              relativePath: relPath,
              data: partJson.data,
            });
            loadedHashes[pid] =
              typeof partJson.hash === "string"
                ? partJson.hash
                : manifest.partitionHashes?.[pid] || hashPartitionPayload(partJson.data);
          } catch {}
        }

        if (loadedParts.length === 0) continue;
        const existingBackup = userWorkspaceBackups.get(manifest.uid);
        if (existingBackup && Number(existingBackup.updatedAtMs || 0) > Number(manifest.updatedAtMs || 0)) {
          continue;
        }
        const reassembled = reassembleWorkspaceFromPartitions(loadedParts);
        const workspace: Record<string, any> = {
          ...reassembled,
          uid: manifest.uid,
          email: manifest.email || "",
          schemaVersion: Number(manifest.schemaVersion || 3),
          updatedAtMs: Number(manifest.updatedAtMs || Date.now()),
        };
        const partMap = new Map<string, StoragePartitionRecord>();
        loadedParts.forEach((p) => partMap.set(p.partitionId, p));
        userPartitionMaps.set(manifest.uid, partMap);
        userPartitionHashes.set(manifest.uid, loadedHashes);
        userWorkspaceBackups.set(manifest.uid, {
          uid: manifest.uid,
          email: manifest.email || "",
          namaLengkap: manifest.namaLengkap || "",
          namaSPPG: manifest.namaSPPG || "",
          updatedAtMs: Number(manifest.updatedAtMs || Date.now()),
          updatedAtIso: manifest.updatedAtIso || new Date().toISOString(),
          workspace,
        });
      } catch {}
    }
  } catch (err) {
    console.warn("[BackupVaultV2] Notice scanning partitioned backups:", err);
  }
};

const schedulePersistUserBackups = () => {
  if (backupPersistTimer) return;
  backupPersistTimer = setTimeout(() => {
    backupPersistTimer = null;
    try {
      const payload = {
        updatedAt: new Date().toISOString(),
        backups: Array.from(userWorkspaceBackups.values()),
      };
      fs.writeFileSync(USER_BACKUP_CACHE_FILE, JSON.stringify(payload), "utf8");
    } catch (err) {
      console.warn("[BackupRelay] Notice writing backups:", err);
    }
  }, 1500);
};

type BackupDbProvider = "server_vault" | "github";

interface ServerBackupDbConfig {
  provider: BackupDbProvider;
  autoFailoverOnQuota: boolean;
  autoBackfillPrimary: boolean;
  alwaysMirrorOnWrite: boolean;
  payloadWarnKb: number;
  githubRepo: string;
  githubBranch: string;
  githubPath: string;
  updatedAt: string;
  updatedBy: string;
}

const clampPayloadWarnKb = (rawVal: unknown): number => {
  const num = Number(rawVal);
  if (!Number.isFinite(num)) return 700;
  return Math.min(950, Math.max(200, Math.round(num)));
};

const DEFAULT_BACKUP_GITHUB_BRANCH = "main";
const DEFAULT_BACKUP_GITHUB_PATH = "backups/sispermbg";

const pickNonEmptyString = (...candidates: unknown[]): string => {
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return "";
};

const normalizeGithubRepo = (rawRepo: string): string => {
  let cleaned = String(rawRepo || "").trim();
  if (!cleaned) return "";
  cleaned = cleaned
    .replace(/\s*\/\s*/g, "/")
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/^(www\.)?github\.com\//i, "")
    .replace(/^git@github\.com:/i, "")
    .replace(/[?#].*$/, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  const parts = cleaned.split("/").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return cleaned;
};

const isValidGithubRepo = (rawRepo: string): boolean => {
  const normalized = normalizeGithubRepo(rawRepo);
  return /^[a-zA-Z0-9._-]{1,100}\/[a-zA-Z0-9._-]{1,100}$/.test(normalized);
};

const isValidGithubRepoSlug = (rawSlug: string): boolean => {
  const cleaned = String(rawSlug || "").trim();
  return /^[a-zA-Z0-9._-]{1,100}$/.test(cleaned) && !cleaned.includes("/");
};

const normalizeGithubBranch = (rawBranch: string): string => {
  const cleaned = String(rawBranch || "").trim().replace(/^\/+|\/+$/g, "");
  if (!cleaned || cleaned.includes("..") || /[\s~^:?*\[\]\\]/.test(cleaned)) {
    return DEFAULT_BACKUP_GITHUB_BRANCH;
  }
  return cleaned.slice(0, 120);
};

const normalizeGithubBasePath = (rawPath: string): string => {
  const segments = String(rawPath || "")
    .trim()
    .split("/")
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s !== "." && s !== ".." && /^[a-zA-Z0-9._-]+$/.test(s));
  return segments.length > 0 ? segments.join("/") : DEFAULT_BACKUP_GITHUB_PATH;
};

const sanitizeGithubSafeUid = (uid: string): string => {
  const safe = String(uid || "")
    .trim()
    .replace(/[^a-zA-Z0-9._@-]/g, "_");
  return safe || "unknown_user";
};

const encodeGithubPathSegments = (filePath: string): string =>
  filePath
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");

const resolveGithubTokenFromEnv = (): string =>
  String(
    process.env.BACKUP_GITHUB_TOKEN ||
      process.env.GITHUB_BACKUP_TOKEN ||
      process.env.GH_BACKUP_TOKEN ||
      process.env.GITHUB_TOKEN ||
      process.env.GH_TOKEN ||
      ""
  ).trim();

const isGithubOAuthConfigured = (): boolean =>
  Boolean(
    String(process.env["GITHUB_CLIENT_ID"] || "").trim() &&
      String(process.env["GITHUB_CLIENT_SECRET"] || "").trim()
  );

const resolveGithubTokenForRequest = (
  req: express.Request
): { token: string; source: "env" | "oauth" | "none"; login?: string } => {
  const envTok = resolveGithubTokenFromEnv();
  if (envTok) return { token: envTok, source: "env" };
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getGithubSession(sid);
  if (session?.accessToken) {
    return { token: session.accessToken, source: "oauth", login: session.login };
  }
  return { token: "", source: "none" };
};

const envGithubToken = resolveGithubTokenFromEnv();
const envGithubRepo = normalizeGithubRepo(process.env.BACKUP_GITHUB_REPO || "");
const hasInitialGithubEnv = Boolean(envGithubToken && isValidGithubRepo(envGithubRepo));

let backupDbConfig: ServerBackupDbConfig = {
  provider: hasInitialGithubEnv ? "github" : "server_vault",
  autoFailoverOnQuota: true,
  autoBackfillPrimary: true,
  alwaysMirrorOnWrite: hasInitialGithubEnv,
  payloadWarnKb: 700,
  githubRepo: envGithubRepo,
  githubBranch: normalizeGithubBranch(process.env.BACKUP_GITHUB_BRANCH || DEFAULT_BACKUP_GITHUB_BRANCH),
  githubPath: normalizeGithubBasePath(process.env.BACKUP_GITHUB_PATH || DEFAULT_BACKUP_GITHUB_PATH),
  updatedAt: "",
  updatedBy: "",
};

let lastBackupFailoverAtIso = "";
let lastExternalMirrorAtIso = "";
let lastExternalMirrorOk: boolean | null = null;
let lastExternalMirrorError = "";
let lastSupabaseMirrorAtIso = "";
let lastSupabaseMirrorOk: boolean | null = null;
let lastSupabaseMirrorError = "";
let firestoreBackupConfigHydrated = false;
let firestoreBackupConfigHydrateInFlight: Promise<void> | null = null;

// ============================================================================
// Server-Side Automatic Supabase Quota Failover (service_role NEVER exposed to client)
// ============================================================================
const SERVER_SB_SAFE_CHARS = 640_000;
const SERVER_SB_SAFE_BYTES = 680_000;
const SERVER_SB_MAX_CHUNKS = 48;
const SERVER_SB_PARTITION_PREFIX = "part__";
const SERVER_SB_CHUNK_SUFFIX = "__chunk_";
const serverSupabaseKnownChunks = new Map<string, number>();
// Per-user catch-up flags: if either DB fails or hasn't received a full snapshot yet,
// the next automatic write sends ALL partitions to that DB until both are aligned.
const serverUserNeonFullSynced = new Map<string, boolean>();
const serverUserSupabaseFullSynced = new Map<string, boolean>();

const resolveSupabaseServerConfig = (): { url: string; serviceRoleKey: string } | null => {
  const serviceRoleKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ""
  )
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!serviceRoleKey) return null;
  const rawUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://zxrstgpiwkqsajkxdgun.supabase.co"
  )
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .trim()
    .replace(/\/rest\/v1\/?$/i, "")
    .replace(/\/auth\/v1\/?$/i, "")
    .replace(/\/+$/, "");
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    if (
      !parsed.hostname.endsWith(".supabase.co") &&
      !parsed.hostname.endsWith(".supabase.in")
    ) {
      return null;
    }
    return { url: parsed.origin, serviceRoleKey };
  } catch {
    return null;
  }
};

const buildSupabaseServerHeaders = (
  cfg: { serviceRoleKey: string },
  extra?: Record<string, string>
): Record<string, string> => {
  const isNewSecretKey = /^sb_secret_/i.test(cfg.serviceRoleKey);
  return {
    apikey: cfg.serviceRoleKey,
    ...(isNewSecretKey ? {} : { Authorization: `Bearer ${cfg.serviceRoleKey}` }),
    ...extra,
  };
};

const formatSupabaseHttpError = (status: number, errText: string): string => {
  const raw = String(errText || "").slice(0, 220);
  if (status === 401 || status === 403) {
    return `HTTP ${status}: Kunci Supabase ditolak. Pastikan SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY sesuai proyek aktif.`;
  }
  if (
    status === 404 ||
    /PGRST205|Could not find the table|relation .*user_states.* does not exist/i.test(raw)
  ) {
    return `HTTP ${status}: Tabel public.user_states belum ada di Supabase. Jalankan supabase/schema.sql di SQL Editor Supabase.`;
  }
  return `HTTP ${status}: ${raw}`;
};

const isSupabaseServerConfigured = (): boolean => Boolean(resolveSupabaseServerConfig());

const splitUtf8SafeForSupabase = (str: string, maxBytes = SERVER_SB_SAFE_BYTES): string[] => {
  if (!str) return [""];
  const chunks: string[] = [];
  let start = 0;
  while (start < str.length) {
    let end = Math.min(str.length, start + SERVER_SB_SAFE_CHARS);
    if (end < str.length) {
      const code = str.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    }
    let slice = str.slice(start, end);
    while (slice.length > 1 && Buffer.byteLength(slice, "utf8") > maxBytes) {
      end = Math.max(start + 1, start + Math.floor((end - start) * 0.8));
      const code = str.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
      slice = str.slice(start, end);
    }
    chunks.push(slice);
    start = end;
  }
  return chunks;
};

async function pushPartitionsToSupabaseServer(
  targetUserId: string,
  partitions: Array<{
    partitionId: string;
    panel: string;
    kind: string;
    dateKey?: string;
    relativePath?: string;
    data: any;
  }>,
  deletedPartitionIds: string[],
  options?: { reason?: string; timeoutMs?: number }
): Promise<{ ok: boolean; syncedCount: number; error?: string }> {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg) {
    return { ok: false, syncedCount: 0, error: "SUPABASE_SERVICE_ROLE_KEY belum diatur di server." };
  }
  if (!targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId)) {
    return { ok: false, syncedCount: 0, error: "UID target tidak valid." };
  }

  const timeoutMs = options?.timeoutMs ?? 9000;
  const nowIso = new Date().toISOString();
  const txId = `srv_sb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const rowsToUpsert: Array<{
    user_id: string;
    state_key: string;
    data: string;
    tx_id: string;
    writer_id: string;
    updated_at: string;
  }> = [];
  const keysToDelete: string[] = [];
  let syncedCount = 0;

  for (const part of partitions) {
    if (!part || typeof part.partitionId !== "string" || !part.partitionId.trim()) continue;
    const pid = part.partitionId.trim();
    const stateKey = `${SERVER_SB_PARTITION_PREFIX}${pid}`;
    let envelopeStr = "";
    try {
      envelopeStr = JSON.stringify({
        partitionId: pid,
        panel: part.panel,
        kind: part.kind,
        dateKey: part.dateKey || null,
        relativePath: part.relativePath || "",
        data: part.data ?? null,
      });
    } catch {
      continue;
    }

    const cacheKey = `${targetUserId}:${pid}`;
    const prevChunks = serverSupabaseKnownChunks.get(cacheKey) || 0;
    const byteLen = Buffer.byteLength(envelopeStr, "utf8");

    if (envelopeStr.length <= SERVER_SB_SAFE_CHARS && byteLen <= SERVER_SB_SAFE_BYTES) {
      rowsToUpsert.push({
        user_id: targetUserId,
        state_key: stateKey,
        data: envelopeStr,
        tx_id: txId,
        writer_id: "server_failover",
        updated_at: nowIso,
      });
      for (let c = 0; c < prevChunks; c++) {
        keysToDelete.push(`${stateKey}${SERVER_SB_CHUNK_SUFFIX}${c}`);
      }
      serverSupabaseKnownChunks.set(cacheKey, 0);
      syncedCount += 1;
    } else {
      const chunks = splitUtf8SafeForSupabase(envelopeStr, SERVER_SB_SAFE_BYTES);
      if (chunks.length > SERVER_SB_MAX_CHUNKS) continue;
      chunks.forEach((chunkStr, idx) => {
        rowsToUpsert.push({
          user_id: targetUserId,
          state_key: `${stateKey}${SERVER_SB_CHUNK_SUFFIX}${idx}`,
          data: chunkStr,
          tx_id: txId,
          writer_id: "server_failover",
          updated_at: nowIso,
        });
      });
      rowsToUpsert.push({
        user_id: targetUserId,
        state_key: stateKey,
        data: JSON.stringify({
          __chunked: true,
          version: 1,
          chunks: chunks.length,
          totalLength: envelopeStr.length,
          updatedAtMs: Date.now(),
          txId,
          sourceReason: clampField(options?.reason || "quota_failover", 48),
        }),
        tx_id: txId,
        writer_id: "server_failover",
        updated_at: nowIso,
      });
      for (let c = chunks.length; c < prevChunks; c++) {
        keysToDelete.push(`${stateKey}${SERVER_SB_CHUNK_SUFFIX}${c}`);
      }
      serverSupabaseKnownChunks.set(cacheKey, chunks.length);
      syncedCount += 1;
    }
  }

  for (const delId of deletedPartitionIds || []) {
    const clean = String(delId || "").trim();
    if (!clean || clean.includes(SERVER_SB_CHUNK_SUFFIX)) continue;
    const stateKey = `${SERVER_SB_PARTITION_PREFIX}${clean}`;
    keysToDelete.push(stateKey);
    const prevChunks = serverSupabaseKnownChunks.get(`${targetUserId}:${clean}`) || 0;
    for (let c = 0; c < prevChunks; c++) {
      keysToDelete.push(`${stateKey}${SERVER_SB_CHUNK_SUFFIX}${c}`);
    }
    serverSupabaseKnownChunks.delete(`${targetUserId}:${clean}`);
  }

  if (rowsToUpsert.length > 0) {
    rowsToUpsert.push({
      user_id: targetUserId,
      state_key: "__sync_meta",
      data: JSON.stringify({
        updatedAtMs: Date.now(),
        writerId: "server_failover",
        txId,
        reason: clampField(options?.reason || "quota_failover", 48),
      }),
      tx_id: txId,
      writer_id: "server_failover",
      updated_at: nowIso,
    });
  }

  const headers: Record<string, string> = buildSupabaseServerHeaders(cfg, {
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal",
  });

  try {
    // Group upserts into bounded HTTP batches and flush with limited concurrency for fast initial catch-up
    const batches: Array<typeof rowsToUpsert> = [];
    let currentBatch: typeof rowsToUpsert = [];
    let currentBytes = 0;

    for (const r of rowsToUpsert) {
      const sz = Buffer.byteLength(r.data, "utf8") + 256;
      if (currentBatch.length > 0 && (currentBytes + sz > 3_200_000 || currentBatch.length >= 40)) {
        batches.push(currentBatch);
        currentBatch = [];
        currentBytes = 0;
      }
      currentBatch.push(r);
      currentBytes += sz;
    }
    if (currentBatch.length > 0) batches.push(currentBatch);

    const flushSingleBatch = async (batchRows: typeof rowsToUpsert) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resp = await fetch(`${cfg.url}/rest/v1/user_states?on_conflict=user_id,state_key`, {
          method: "POST",
          headers,
          body: JSON.stringify(batchRows),
          signal: controller.signal,
        });
        if (!resp.ok) {
          const errText = await resp.text().catch(() => "");
          throw new Error(formatSupabaseHttpError(resp.status, errText));
        }
      } finally {
        clearTimeout(timer);
      }
    };

    const MAX_CONCURRENT_BATCHES = 3;
    for (let i = 0; i < batches.length; i += MAX_CONCURRENT_BATCHES) {
      const slice = batches.slice(i, i + MAX_CONCURRENT_BATCHES);
      await Promise.all(slice.map((b) => flushSingleBatch(b)));
    }

    if (keysToDelete.length > 0) {
      const safeDeleteKeys = keysToDelete.filter((k) =>
        /^part__[a-zA-Z0-9_.:-]{1,180}$/.test(k)
      );
      if (safeDeleteKeys.length > 0) {
        const inList = safeDeleteKeys.map((k) => `"${k}"`).join(",");
        const delUrl = new URL(`${cfg.url}/rest/v1/user_states`);
        delUrl.searchParams.set("user_id", `eq.${targetUserId}`);
        delUrl.searchParams.set("state_key", `in.(${inList})`);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          await fetch(delUrl.toString(), {
            method: "DELETE",
            headers: buildSupabaseServerHeaders(cfg),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      }
    }

    lastSupabaseMirrorAtIso = new Date().toISOString();
    lastSupabaseMirrorOk = true;
    lastSupabaseMirrorError = "";
    return { ok: true, syncedCount };
  } catch (err: any) {
    const msg = err?.message || "Gagal mengirim failover ke Supabase.";
    lastSupabaseMirrorAtIso = new Date().toISOString();
    lastSupabaseMirrorOk = false;
    lastSupabaseMirrorError = clampField(msg, 220);
    return { ok: false, syncedCount: 0, error: lastSupabaseMirrorError };
  }
}

async function pullPartitionsFromSupabaseServer(
  targetUserId: string,
  options?: { timeoutMs?: number }
): Promise<{
  ok: boolean;
  partitions: StoragePartitionRecord[];
  partitionTimestamps: Record<string, number>;
  updatedAtMs: number;
  error?: string;
}> {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg) {
    return {
      ok: false,
      partitions: [],
      partitionTimestamps: {},
      updatedAtMs: 0,
      error: "SUPABASE_SERVICE_ROLE_KEY belum diatur.",
    };
  }
  if (!targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId)) {
    return { ok: false, partitions: [], partitionTimestamps: {}, updatedAtMs: 0, error: "UID target tidak valid." };
  }
  const timeoutMs = options?.timeoutMs ?? 6000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = new URL(`${cfg.url}/rest/v1/user_states`);
    url.searchParams.set("select", "state_key,data,updated_at");
    url.searchParams.set("user_id", `eq.${targetUserId}`);
    url.searchParams.set("limit", "400");
    const resp = await fetch(url.toString(), {
      method: "GET",
      headers: buildSupabaseServerHeaders(cfg),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return {
        ok: false,
        partitions: [],
        partitionTimestamps: {},
        updatedAtMs: 0,
        error: formatSupabaseHttpError(resp.status, errText),
      };
    }
    const rows = (await resp.json().catch(() => [])) as Array<{
      state_key?: string;
      data?: string;
      updated_at?: string;
    }>;
    const rawMap = new Map<string, string>();
    const rawTimeMap = new Map<string, number>();
    let maxUpdatedAtMs = 0;
    for (const r of rows) {
      if (!r || typeof r.state_key !== "string" || typeof r.data !== "string") continue;
      rawMap.set(r.state_key, r.data);
      const ts = r.updated_at ? Date.parse(r.updated_at) : 0;
      if (Number.isFinite(ts) && ts > 0) {
        rawTimeMap.set(r.state_key, ts);
        if (ts > maxUpdatedAtMs) maxUpdatedAtMs = ts;
      }
    }

    const partitions: StoragePartitionRecord[] = [];
    const partitionTimestamps: Record<string, number> = {};
    for (const [stateKey, dataStr] of rawMap.entries()) {
      if (!stateKey.startsWith(SERVER_SB_PARTITION_PREFIX)) continue;
      if (stateKey.includes(SERVER_SB_CHUNK_SUFFIX)) continue;
      try {
        let parsed = JSON.parse(dataStr);
        if (parsed && parsed.__chunked === true && Number(parsed.chunks) > 0) {
          const count = Math.min(SERVER_SB_MAX_CHUNKS, Math.floor(Number(parsed.chunks)));
          let joined = "";
          let complete = true;
          for (let i = 0; i < count; i++) {
            const chunk = rawMap.get(`${stateKey}${SERVER_SB_CHUNK_SUFFIX}${i}`);
            if (typeof chunk !== "string") {
              complete = false;
              break;
            }
            joined += chunk;
          }
          if (!complete) continue;
          parsed = JSON.parse(joined);
        }
        const pid = String(parsed?.partitionId || stateKey.slice(SERVER_SB_PARTITION_PREFIX.length)).trim();
        const panel = String(parsed?.panel || "").trim() as StoragePanelId;
        if (!pid || !VALID_STORAGE_PANELS.has(panel)) continue;
        const kind: StoragePartitionKind =
          parsed?.kind === "panel_date" || parsed?.kind === "panel_item"
            ? parsed.kind
            : "panel_base";
        const partTs = rawTimeMap.get(stateKey) || maxUpdatedAtMs || 0;
        partitions.push({
          partitionId: pid,
          panel,
          kind,
          ...(parsed?.dateKey ? { dateKey: String(parsed.dateKey) } : {}),
          relativePath: sanitizePartitionRelativePath(
            parsed?.relativePath,
            pid,
            panel,
            kind,
            parsed?.dateKey ? String(parsed.dateKey) : undefined
          ),
          data: parsed?.data ?? {},
        });
        partitionTimestamps[pid] = partTs;
      } catch {
        // Skip malformed partition gracefully
      }
    }
    return { ok: true, partitions, partitionTimestamps, updatedAtMs: maxUpdatedAtMs };
  } catch (err: any) {
    return { ok: false, partitions: [], partitionTimestamps: {}, updatedAtMs: 0, error: err?.message || "Gagal membaca Supabase." };
  } finally {
    clearTimeout(timer);
  }
}

async function deleteUserStatesFromSupabaseServer(
  targetUserId: string,
  resetAllUsers = false
): Promise<{ ok: boolean; error?: string }> {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY belum diatur." };
  if (!resetAllUsers && (!targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId))) {
    return { ok: false, error: "UID target tidak valid." };
  }
  const delUrl = new URL(`${cfg.url}/rest/v1/user_states`);
  if (resetAllUsers) {
    delUrl.searchParams.set("state_key", "neq.__never_match__");
  } else {
    delUrl.searchParams.set("user_id", `eq.${targetUserId}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const resp = await fetch(delUrl.toString(), {
      method: "DELETE",
      headers: buildSupabaseServerHeaders(cfg),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return { ok: false, error: formatSupabaseHttpError(resp.status, errText) };
    }
    if (resetAllUsers) {
      serverSupabaseKnownChunks.clear();
      serverUserSupabaseFullSynced.clear();
    } else {
      serverUserSupabaseFullSynced.delete(targetUserId);
      for (const k of Array.from(serverSupabaseKnownChunks.keys())) {
        if (k.startsWith(`${targetUserId}:`)) serverSupabaseKnownChunks.delete(k);
      }
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Gagal menghapus data Supabase." };
  } finally {
    clearTimeout(timer);
  }
}

const SERVER_SB_COMMENTS_KEY = "panel_comments";

async function pullCommentsFromSupabaseServer(targetUserId: string): Promise<{
  ok: boolean;
  comments: Array<{
    id: string;
    userId: string;
    comment: string;
    authorName: string;
    authorEmail: string;
    createdAt: string;
    createdAtMs: number;
  }>;
}> {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg || !targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId)) {
    return { ok: false, comments: [] };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const url = new URL(`${cfg.url}/rest/v1/user_states`);
    url.searchParams.set("select", "data");
    url.searchParams.set("user_id", `eq.${targetUserId}`);
    url.searchParams.set("state_key", `eq.${SERVER_SB_COMMENTS_KEY}`);
    url.searchParams.set("limit", "1");
    const resp = await fetch(url.toString(), {
      method: "GET",
      headers: buildSupabaseServerHeaders(cfg),
      signal: controller.signal,
    });
    if (!resp.ok) return { ok: false, comments: [] };
    const rows = (await resp.json().catch(() => [])) as Array<{ data?: string }>;
    const raw = rows[0]?.data;
    if (!raw) return { ok: true, comments: [] };
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.comments) ? parsed.comments : [];
    return { ok: true, comments: list.slice(0, 50) };
  } catch {
    return { ok: false, comments: [] };
  } finally {
    clearTimeout(timer);
  }
}

async function saveCommentsToSupabaseServer(
  targetUserId: string,
  comments: Array<{
    id: string;
    userId: string;
    comment: string;
    authorName: string;
    authorEmail: string;
    createdAt: string;
    createdAtMs: number;
  }>
): Promise<boolean> {
  const cfg = resolveSupabaseServerConfig();
  if (!cfg || !targetUserId || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(targetUserId)) {
    return false;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const nowIso = new Date().toISOString();
    const resp = await fetch(`${cfg.url}/rest/v1/user_states?on_conflict=user_id,state_key`, {
      method: "POST",
      headers: buildSupabaseServerHeaders(cfg, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      }),
      body: JSON.stringify([
        {
          user_id: targetUserId,
          state_key: SERVER_SB_COMMENTS_KEY,
          data: JSON.stringify({ comments: comments.slice(0, 50), updatedAt: nowIso }),
          tx_id: `cmt_${Date.now()}`,
          writer_id: "server_auto_sync",
          updated_at: nowIso,
        },
      ]),
      signal: controller.signal,
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
const githubFileShaCache = new Map<string, string>();
const githubRemoteManifestCache = new Map<
  string,
  { hashes: Record<string, string>; paths: Record<string, string> }
>();
const githubWriteQueueMap = new Map<string, Promise<unknown>>();

interface GithubAccessibleRepo {
  fullName: string;
  defaultBranch: string;
  private: boolean;
  canPush: boolean;
}

const githubReposCache = new Map<
  string,
  { expiresAt: number; repos: GithubAccessibleRepo[] }
>();

const fetchAccessibleGithubRepos = async (
  token: string,
  forceRefresh = false
): Promise<GithubAccessibleRepo[]> => {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) return [];
  const tokenKey = crypto.createHash("sha256").update(cleanToken).digest("hex").slice(0, 16);
  const now = Date.now();
  const cached = githubReposCache.get(tokenKey);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    return cached.repos;
  }

  const ghHeaders = {
    Authorization: `Bearer ${cleanToken}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "SISPERMBG-GiziSync-Backup",
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(
      "https://api.github.com/user/repos?sort=pushed&per_page=30&affiliation=owner,collaborator,organization_member",
      {
        method: "GET",
        headers: ghHeaders,
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return cached?.repos || [];
    const list: any = await res.json().catch(() => null);
    if (!Array.isArray(list)) return cached?.repos || [];
    const repos: GithubAccessibleRepo[] = list
      .filter((item) => item && typeof item.full_name === "string" && isValidGithubRepo(item.full_name))
      .map((item) => ({
        fullName: normalizeGithubRepo(item.full_name),
        defaultBranch: normalizeGithubBranch(item.default_branch || DEFAULT_BACKUP_GITHUB_BRANCH),
        private: Boolean(item.private),
        canPush: item?.permissions ? item.permissions.push !== false : true,
      }));
    githubReposCache.set(tokenKey, {
      expiresAt: now + 60_000,
      repos,
    });
    return repos;
  } catch {
    clearTimeout(timer);
    return cached?.repos || [];
  }
};

const resolveGithubRepoWithToken = async (
  rawCandidate: string,
  token: string
): Promise<{
  repo: string;
  defaultBranch?: string;
  autoResolved: boolean;
  accessibleRepos: GithubAccessibleRepo[];
}> => {
  const normalized = normalizeGithubRepo(rawCandidate);
  if (isValidGithubRepo(normalized)) {
    return { repo: normalized, autoResolved: false, accessibleRepos: [] };
  }
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    return { repo: normalized, autoResolved: false, accessibleRepos: [] };
  }

  const accessibleRepos = await fetchAccessibleGithubRepos(cleanToken);
  const pushableRepos = accessibleRepos.filter((r) => r.canPush);
  const pool = pushableRepos.length > 0 ? pushableRepos : accessibleRepos;

  if (normalized && isValidGithubRepoSlug(normalized)) {
    const slugLower = normalized.toLowerCase();
    const matched = pool.find((r) => {
      const repoPart = r.fullName.split("/")[1] || "";
      return repoPart.toLowerCase() === slugLower;
    });
    if (matched) {
      return {
        repo: matched.fullName,
        defaultBranch: matched.defaultBranch,
        autoResolved: true,
        accessibleRepos,
      };
    }

    // Fallback: query authenticated GitHub user login and test owner/slug directly
    const ghHeaders = {
      Authorization: `Bearer ${cleanToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "SISPERMBG-GiziSync-Backup",
    };
    const userCtrl = new AbortController();
    const userTimer = setTimeout(() => userCtrl.abort(), 4500);
    try {
      const userRes = await fetch("https://api.github.com/user", {
        method: "GET",
        headers: ghHeaders,
        signal: userCtrl.signal,
      });
      clearTimeout(userTimer);
      if (userRes.ok) {
        const userJson: any = await userRes.json().catch(() => null);
        const login = typeof userJson?.login === "string" ? userJson.login.trim() : "";
        if (login) {
          const candidateFull = normalizeGithubRepo(`${login}/${normalized}`);
          if (isValidGithubRepo(candidateFull)) {
            const probeCtrl = new AbortController();
            const probeTimer = setTimeout(() => probeCtrl.abort(), 4500);
            try {
              const probeRes = await fetch(`https://api.github.com/repos/${candidateFull}`, {
                method: "GET",
                headers: ghHeaders,
                signal: probeCtrl.signal,
              });
              clearTimeout(probeTimer);
              if (probeRes.ok) {
                const probeJson: any = await probeRes.json().catch(() => null);
                return {
                  repo: candidateFull,
                  defaultBranch: normalizeGithubBranch(
                    probeJson?.default_branch || DEFAULT_BACKUP_GITHUB_BRANCH
                  ),
                  autoResolved: true,
                  accessibleRepos,
                };
              }
            } catch {
              clearTimeout(probeTimer);
            }
          }
        }
      }
    } catch {
      clearTimeout(userTimer);
    }
  }

  if (!normalized && pool.length === 1) {
    return {
      repo: pool[0].fullName,
      defaultBranch: pool[0].defaultBranch,
      autoResolved: true,
      accessibleRepos,
    };
  }

  return {
    repo: normalized,
    autoResolved: false,
    accessibleRepos,
  };
};

const enqueueGithubFileWrite = <T>(queueKey: string, task: () => Promise<T>): Promise<T> => {
  const prev = githubWriteQueueMap.get(queueKey) || Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const cleanup = next.finally(() => {
    if (githubWriteQueueMap.get(queueKey) === cleanup) {
      githubWriteQueueMap.delete(queueKey);
    }
  });
  githubWriteQueueMap.set(queueKey, cleanup);
  return next;
};

const loadBackupDbConfigFromDisk = () => {
  try {
    if (!fs.existsSync(BACKUP_DB_CONFIG_FILE)) return;
    const raw = fs.readFileSync(BACKUP_DB_CONFIG_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return;

    const candidateProvider: BackupDbProvider =
      parsed.provider === "github"
        ? "github"
        : hasInitialGithubEnv && (parsed.provider === "supabase" || parsed.provider === "apps_script")
        ? "github"
        : "server_vault";

    const diskGithubRepo = normalizeGithubRepo(String(parsed.githubRepo || ""));
    const diskGithubBranch = normalizeGithubBranch(
      String(parsed.githubBranch || process.env.BACKUP_GITHUB_BRANCH || DEFAULT_BACKUP_GITHUB_BRANCH)
    );
    const diskGithubPath = normalizeGithubBasePath(
      String(parsed.githubPath || process.env.BACKUP_GITHUB_PATH || DEFAULT_BACKUP_GITHUB_PATH)
    );

    backupDbConfig = {
      provider: candidateProvider,
      autoFailoverOnQuota:
        typeof parsed.autoFailoverOnQuota === "boolean" ? parsed.autoFailoverOnQuota : true,
      autoBackfillPrimary:
        typeof parsed.autoBackfillPrimary === "boolean" ? parsed.autoBackfillPrimary : true,
      alwaysMirrorOnWrite:
        typeof parsed.alwaysMirrorOnWrite === "boolean"
          ? parsed.alwaysMirrorOnWrite
          : candidateProvider === "github",
      payloadWarnKb: clampPayloadWarnKb(parsed.payloadWarnKb),
      githubRepo:
        (diskGithubRepo && isValidGithubRepo(diskGithubRepo) ? diskGithubRepo : "") ||
        normalizeGithubRepo(process.env.BACKUP_GITHUB_REPO || ""),
      githubBranch: diskGithubBranch,
      githubPath: diskGithubPath,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy : "",
    };
  } catch (err) {
    console.warn("[BackupDB] Notice loading config:", err);
  }
};

const persistBackupDbConfigToDisk = () => {
  try {
    const safeDiskPayload = {
      provider: backupDbConfig.provider,
      autoFailoverOnQuota: backupDbConfig.autoFailoverOnQuota,
      autoBackfillPrimary: backupDbConfig.autoBackfillPrimary,
      alwaysMirrorOnWrite: backupDbConfig.alwaysMirrorOnWrite,
      payloadWarnKb: clampPayloadWarnKb(backupDbConfig.payloadWarnKb),
      githubRepo: backupDbConfig.githubRepo,
      githubBranch: backupDbConfig.githubBranch,
      githubPath: backupDbConfig.githubPath,
      updatedAt: backupDbConfig.updatedAt,
      updatedBy: backupDbConfig.updatedBy,
    };
    fs.writeFileSync(BACKUP_DB_CONFIG_FILE, JSON.stringify(safeDiskPayload), "utf8");
  } catch (err) {
    console.warn("[BackupDB] Notice saving config:", err);
  }
};

const hydrateBackupDbConfigFromFirestore = async (idToken: string): Promise<void> => {
  if (firestoreBackupConfigHydrated || !idToken) return;
  if (firestoreBackupConfigHydrateInFlight) {
    await firestoreBackupConfigHydrateInFlight;
    return;
  }

  firestoreBackupConfigHydrateInFlight = (async () => {
    const { projectId, databaseId } = getFirebaseProjectConfig();
    if (!projectId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/configs/backup_db_config`;
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 404) {
        firestoreBackupConfigHydrated = true;
        return;
      }
      if (!res.ok) return;
      const json: any = await res.json().catch(() => null);
      const fields = json?.fields;
      firestoreBackupConfigHydrated = true;
      if (!fields || typeof fields !== "object") return;

      const getStr = (k: string): string =>
        typeof fields[k]?.stringValue === "string" ? fields[k].stringValue : "";
      const getBool = (k: string, fallback: boolean): boolean =>
        typeof fields[k]?.booleanValue === "boolean" ? fields[k].booleanValue : fallback;
      const getNum = (k: string, fallback: number): number => {
        const v = fields[k];
        if (!v) return fallback;
        if (v.integerValue !== undefined) return Number(v.integerValue);
        if (v.doubleValue !== undefined) return Number(v.doubleValue);
        return fallback;
      };

      const remoteUpdatedAt = getStr("updatedAt");
      const remoteUpdatedMs = Date.parse(remoteUpdatedAt) || 0;
      const localUpdatedMs = Date.parse(backupDbConfig.updatedAt) || 0;
      const remoteRepo = normalizeGithubRepo(getStr("githubRepo"));

      if (
        remoteUpdatedMs >= localUpdatedMs ||
        (!isValidGithubRepo(backupDbConfig.githubRepo) && isValidGithubRepo(remoteRepo))
      ) {
        const remoteProvider: BackupDbProvider =
          getStr("provider") === "github" ? "github" : "server_vault";
        backupDbConfig = {
          provider: remoteProvider,
          autoFailoverOnQuota: getBool("autoFailoverOnQuota", backupDbConfig.autoFailoverOnQuota),
          autoBackfillPrimary: getBool("autoBackfillPrimary", backupDbConfig.autoBackfillPrimary),
          alwaysMirrorOnWrite: getBool(
            "alwaysMirrorOnWrite",
            remoteProvider === "github" ? true : backupDbConfig.alwaysMirrorOnWrite
          ),
          payloadWarnKb: clampPayloadWarnKb(getNum("payloadWarnKb", backupDbConfig.payloadWarnKb)),
          githubRepo:
            (isValidGithubRepo(remoteRepo) ? remoteRepo : "") ||
            backupDbConfig.githubRepo ||
            envGithubRepo,
          githubBranch: normalizeGithubBranch(
            getStr("githubBranch") || backupDbConfig.githubBranch || DEFAULT_BACKUP_GITHUB_BRANCH
          ),
          githubPath: normalizeGithubBasePath(
            getStr("githubPath") || backupDbConfig.githubPath || DEFAULT_BACKUP_GITHUB_PATH
          ),
          updatedAt: remoteUpdatedAt || backupDbConfig.updatedAt,
          updatedBy: getStr("updatedBy") || backupDbConfig.updatedBy,
        };
        persistBackupDbConfigToDisk();
      }
    } catch {
      clearTimeout(timer);
    } finally {
      firestoreBackupConfigHydrateInFlight = null;
    }
  })();

  await firestoreBackupConfigHydrateInFlight;
};

const persistBackupDbConfigToFirestore = async (
  idToken: string,
  cfg: ServerBackupDbConfig
): Promise<boolean> => {
  if (!idToken) return false;
  const { projectId, databaseId } = getFirebaseProjectConfig();
  if (!projectId) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/configs/backup_db_config`;
    const res = await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        fields: {
          provider: { stringValue: cfg.provider },
          autoFailoverOnQuota: { booleanValue: Boolean(cfg.autoFailoverOnQuota) },
          autoBackfillPrimary: { booleanValue: Boolean(cfg.autoBackfillPrimary) },
          alwaysMirrorOnWrite: { booleanValue: Boolean(cfg.alwaysMirrorOnWrite) },
          payloadWarnKb: { integerValue: String(clampPayloadWarnKb(cfg.payloadWarnKb)) },
          githubRepo: { stringValue: String(cfg.githubRepo || "") },
          githubBranch: { stringValue: String(cfg.githubBranch || DEFAULT_BACKUP_GITHUB_BRANCH) },
          githubPath: { stringValue: String(cfg.githubPath || DEFAULT_BACKUP_GITHUB_PATH) },
          updatedAt: { stringValue: String(cfg.updatedAt || new Date().toISOString()) },
          updatedBy: { stringValue: String(cfg.updatedBy || "") },
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      firestoreBackupConfigHydrated = true;
      return true;
    }
    return false;
  } catch {
    clearTimeout(timer);
    return false;
  }
};

const resolveEffectiveGithubAuth = (
  cfg: ServerBackupDbConfig = backupDbConfig
): { token: string; repo: string; branch: string; basePath: string } => {
  const token = resolveGithubTokenFromEnv();
  const repo = normalizeGithubRepo(cfg.githubRepo || process.env.BACKUP_GITHUB_REPO || "");
  const branch = normalizeGithubBranch(
    cfg.githubBranch || process.env.BACKUP_GITHUB_BRANCH || DEFAULT_BACKUP_GITHUB_BRANCH
  );
  const basePath = normalizeGithubBasePath(
    cfg.githubPath || process.env.BACKUP_GITHUB_PATH || DEFAULT_BACKUP_GITHUB_PATH
  );
  return { token, repo, branch, basePath };
};

const isGithubEnvBackupReady = (cfg: ServerBackupDbConfig = backupDbConfig): boolean => {
  const { token, repo } = resolveEffectiveGithubAuth(cfg);
  return Boolean(token && isValidGithubRepo(repo));
};

const isExternalBackupConfigured = (cfg: ServerBackupDbConfig = backupDbConfig): boolean => {
  if (cfg.provider === "github") {
    return isGithubEnvBackupReady(cfg);
  }
  return false;
};

const sanitizeBackupConfigForAdmin = (cfg: ServerBackupDbConfig) => {
  const effectiveGithub = resolveEffectiveGithubAuth(cfg);
  return {
    provider: cfg.provider,
    autoFailoverOnQuota: cfg.autoFailoverOnQuota,
    autoBackfillPrimary: cfg.autoBackfillPrimary,
    alwaysMirrorOnWrite: Boolean(cfg.alwaysMirrorOnWrite),
    payloadWarnKb: clampPayloadWarnKb(cfg.payloadWarnKb),
    githubRepo: effectiveGithub.repo,
    githubBranch: effectiveGithub.branch,
    githubPath: effectiveGithub.basePath,
    hasGithubToken: Boolean(effectiveGithub.token),
    githubOAuthConfigured: isGithubOAuthConfigured(),
    externalConfigured: isExternalBackupConfigured(cfg),
    updatedAt: cfg.updatedAt,
    updatedBy: cfg.updatedBy,
    lastBackupFailoverAtIso,
    lastExternalMirrorAtIso,
    lastExternalMirrorOk,
    lastExternalMirrorError,
    serverBackupCount: userWorkspaceBackups.size,
  };
};

const fetchGithubJsonFile = async <T = any>(
  repo: string,
  branch: string,
  filePath: string,
  headers: Record<string, string>,
  timeoutMs = 5500
): Promise<T | null> => {
  const encodedPath = encodeGithubPathSegments(filePath);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(
        branch
      )}`,
      {
        method: "GET",
        headers: {
          ...headers,
          Accept: "application/vnd.github.raw+json",
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!resp.ok) return null;
    const rawText = await resp.text().catch(() => "");
    if (!rawText) return null;
    const parsed: any = JSON.parse(rawText);
    if (parsed && typeof parsed.content === "string" && parsed.encoding === "base64") {
      return JSON.parse(Buffer.from(parsed.content, "base64").toString("utf8")) as T;
    }
    return parsed as T;
  } catch {
    clearTimeout(timer);
    return null;
  }
};

const runWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runWorker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, limit), items.length || 1) }, () => runWorker())
  );
  return results;
};

const formatGithubApiError = (
  status: number,
  rawMessage: unknown,
  repo: string,
  branch: string
): string => {
  const msg = String(rawMessage || "").trim().slice(0, 220);
  if (status === 401) {
    return `Token GitHub (BACKUP_GITHUB_TOKEN) tidak valid atau kedaluwarsa (HTTP 401${msg ? `: ${msg}` : ""}).`;
  }
  if (status === 403) {
    return `Izin tulis ke repositori "${repo}" ditolak GitHub (HTTP 403${msg ? `: ${msg}` : ""}). Pastikan token memiliki izin "Contents: Read and write".`;
  }
  if (status === 404) {
    return `Repositori "${repo}" atau branch "${branch}" tidak ditemukan / belum diberi akses pada token (HTTP 404).`;
  }
  if (status === 409 && /empty/i.test(msg)) {
    return `Repositori "${repo}" masih kosong dan belum memiliki branch "${branch}" (HTTP 409).`;
  }
  if (status === 422) {
    return `GitHub menolak commit pada "${repo}@${branch}" (HTTP 422${msg ? `: ${msg}` : ""}).`;
  }
  return msg ? `GitHub HTTP ${status}: ${msg}` : `GitHub HTTP ${status}`;
};

const pushBackupToExternalDb = async (
  record: ServerStoredUserBackup,
  options?: { reason?: string; timeoutMs?: number; forceFullSync?: boolean; forceGithub?: boolean }
): Promise<{ ok: boolean; provider: BackupDbProvider; error?: string }> => {
  const provider: BackupDbProvider =
    options?.forceGithub && isGithubEnvBackupReady(backupDbConfig)
      ? "github"
      : backupDbConfig.provider;
  if (provider === "server_vault") {
    return { ok: true, provider: "server_vault" };
  }

  const nowIso = new Date().toISOString();
  if (provider === "github") {
    const { token, repo, branch, basePath } = resolveEffectiveGithubAuth(backupDbConfig);
    if (!token || !isValidGithubRepo(repo)) {
      return {
        ok: false,
        provider: "github",
        error: "Konfigurasi GitHub Backup (BACKUP_GITHUB_TOKEN / owner/repo) belum lengkap.",
      };
    }

    const safeUid = sanitizeGithubSafeUid(record.uid);
    const userFolder = `${basePath}/users/${safeUid}`;
    const manifestPath = `${userFolder}/manifest.json`;
    const userQueueKey = `${repo}@${branch}:${userFolder}`;
    const timeoutMs = options?.timeoutMs ?? 12000;

    return enqueueGithubFileWrite(userQueueKey, async () => {
      const ghHeaders = {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "SISPERMBG-GiziSync-Backup",
      };

      // Ensure server partition index exists for this user
      let partMap = userPartitionMaps.get(record.uid);
      let hashes = userPartitionHashes.get(record.uid);
      if (!partMap || partMap.size === 0 || !hashes) {
        const extracted = extractWorkspacePartitions(record.workspace);
        const synced = syncUserPartitionIndex(record.uid, extracted, { replaceAll: true });
        partMap = synced.partMap;
        hashes = synced.hashes;
      }

      const manifest = buildPartitionManifest(record, partMap, hashes);

      // Load remote manifest baseline once per cold process to skip unchanged partitions
      let remoteBaseline = githubRemoteManifestCache.get(userQueueKey);
      if (!remoteBaseline && !options?.forceFullSync) {
        const remoteManifest = await fetchGithubJsonFile<PartitionedVaultManifest>(
          repo,
          branch,
          manifestPath,
          ghHeaders,
          Math.min(timeoutMs, 4500)
        );
        if (
          remoteManifest &&
          remoteManifest.format === "sispermbg_partitioned_v1" &&
          remoteManifest.partitionHashes &&
          remoteManifest.partitionPaths
        ) {
          remoteBaseline = {
            hashes: { ...remoteManifest.partitionHashes },
            paths: { ...remoteManifest.partitionPaths },
          };
          githubRemoteManifestCache.set(userQueueKey, remoteBaseline);
        } else {
          remoteBaseline = { hashes: {}, paths: {} };
        }
      } else if (!remoteBaseline) {
        remoteBaseline = { hashes: {}, paths: {} };
      }

      const reasonLabel = clampField(options?.reason || "auto_failover", 48);
      const changedFiles: Array<{ repoPath: string; contentStr: string }> = [];
      const currentRelPathSet = new Set<string>();

      for (const [pid, part] of partMap.entries()) {
        const repoPath = `${userFolder}/${part.relativePath}`;
        currentRelPathSet.add(repoPath);
        const curHash = hashes[pid] || hashPartitionPayload(part.data);
        const remoteHash = remoteBaseline.hashes[pid];
        const remoteRelPath = remoteBaseline.paths[pid];
        if (options?.forceFullSync || remoteHash !== curHash || remoteRelPath !== part.relativePath) {
          changedFiles.push({
            repoPath,
            contentStr: JSON.stringify({
              partitionId: part.partitionId,
              panel: part.panel,
              kind: part.kind,
              ...(part.dateKey ? { dateKey: part.dateKey } : {}),
              ...(part.subKey ? { subKey: part.subKey } : {}),
              relativePath: part.relativePath,
              updatedAtMs: record.updatedAtMs,
              updatedAtIso: record.updatedAtIso || nowIso,
              sourceReason: reasonLabel,
              hash: curHash,
              data: part.data,
            }),
          });
        }
      }

      const deletedRepoPaths: string[] = [];
      for (const [oldPid, oldRelPath] of Object.entries(remoteBaseline.paths || {})) {
        const oldRepoPath = `${userFolder}/${oldRelPath}`;
        if (!partMap.has(oldPid) || !currentRelPathSet.has(oldRepoPath)) {
          if (!currentRelPathSet.has(oldRepoPath)) {
            deletedRepoPaths.push(oldRepoPath);
          }
        }
      }

      if (changedFiles.length === 0 && deletedRepoPaths.length === 0) {
        lastExternalMirrorAtIso = nowIso;
        lastExternalMirrorOk = true;
        lastExternalMirrorError = "";
        return { ok: true, provider: "github" as BackupDbProvider };
      }

      const manifestStr = JSON.stringify(manifest);
      const actorLabel = record.email || record.uid;
      const commitMessage = `backup(${reasonLabel}): ${actorLabel} (${changedFiles.length} partisi) @ ${nowIso}`;

      const fetchFileSha = async (repoPath: string): Promise<string | undefined> => {
        const cacheKey = `${repo}@${branch}:${repoPath}`;
        const cached = githubFileShaCache.get(cacheKey);
        if (cached) return cached;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 4500));
        try {
          const res = await fetch(
            `https://api.github.com/repos/${repo}/contents/${encodeGithubPathSegments(
              repoPath
            )}?ref=${encodeURIComponent(branch)}`,
            { method: "GET", headers: ghHeaders, signal: controller.signal }
          );
          clearTimeout(timer);
          if (!res.ok) return undefined;
          const json: any = await res.json().catch(() => null);
          const sha = typeof json?.sha === "string" ? json.sha : undefined;
          if (sha) githubFileShaCache.set(cacheKey, sha);
          return sha;
        } catch {
          clearTimeout(timer);
          return undefined;
        }
      };

      const putSingleContentsFile = async (
        repoPath: string,
        contentStr: string,
        msg: string
      ): Promise<{ ok: boolean; error?: string }> => {
        const cacheKey = `${repo}@${branch}:${repoPath}`;
        const encoded = encodeGithubPathSegments(repoPath);
        const contentBase64 = Buffer.from(contentStr, "utf8").toString("base64");

        const attemptPut = async (shaToUse?: string): Promise<Response> => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const resp = await fetch(`https://api.github.com/repos/${repo}/contents/${encoded}`, {
              method: "PUT",
              headers: { ...ghHeaders, "Content-Type": "application/json" },
              body: JSON.stringify({
                message: msg,
                content: contentBase64,
                branch,
                ...(shaToUse ? { sha: shaToUse } : {}),
              }),
              signal: controller.signal,
            });
            clearTimeout(timer);
            return resp;
          } catch (err) {
            clearTimeout(timer);
            throw err;
          }
        };

        let sha = await fetchFileSha(repoPath);
        let resp = await attemptPut(sha);
        if (resp.status === 409 || resp.status === 422) {
          githubFileShaCache.delete(cacheKey);
          sha = await fetchFileSha(repoPath);
          resp = await attemptPut(sha);
        }
        if (resp.ok) {
          const putJson: any = await resp.json().catch(() => null);
          if (typeof putJson?.content?.sha === "string") {
            githubFileShaCache.set(cacheKey, putJson.content.sha);
          }
          return { ok: true };
        }
        const errJson: any = await resp.json().catch(() => null);
        return {
          ok: false,
          error: formatGithubApiError(resp.status, errJson?.message, repo, branch),
        };
      };

      const commitViaGitTreesApi = async (
        filesToUpsert: Array<{ repoPath: string; contentStr: string }>,
        pathsToDelete: string[]
      ): Promise<{ ok: boolean; branchMissing?: boolean; error?: string }> => {
        const ghFetch = async (urlPath: string, init?: RequestInit) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 18000));
          try {
            const resp = await fetch(`https://api.github.com/repos/${repo}${urlPath}`, {
              ...init,
              headers: {
                ...ghHeaders,
                ...(init?.headers || {}),
              },
              signal: controller.signal,
            });
            clearTimeout(timer);
            return resp;
          } catch (err) {
            clearTimeout(timer);
            throw err;
          }
        };

        // 1. Resolve current branch HEAD commit + base tree (auto-create missing branch from default if needed)
        let headCommitSha = "";
        const refRes = await ghFetch(`/git/ref/heads/${encodeURIComponent(branch)}`, {
          method: "GET",
        });
        if (refRes.status === 404 || refRes.status === 409) {
          const repoProbeRes = await ghFetch("", { method: "GET" });
          if (!repoProbeRes.ok) {
            const ej: any = await repoProbeRes.json().catch(() => null);
            return {
              ok: false,
              error: formatGithubApiError(repoProbeRes.status, ej?.message, repo, branch),
            };
          }
          const repoProbeJson: any = await repoProbeRes.json().catch(() => null);
          if (repoProbeJson?.permissions && repoProbeJson.permissions.push === false) {
            return {
              ok: false,
              error: `Token terbaca pada "${repo}", tetapi tidak memiliki izin tulis (Contents: Read and write).`,
            };
          }
          const defaultBranch = normalizeGithubBranch(
            repoProbeJson?.default_branch || DEFAULT_BACKUP_GITHUB_BRANCH
          );
          let hasInitializedDefault = false;
          if (defaultBranch && defaultBranch !== branch) {
            const defRefRes = await ghFetch(`/git/ref/heads/${encodeURIComponent(defaultBranch)}`, {
              method: "GET",
            });
            if (defRefRes.ok) {
              const defRefJson: any = await defRefRes.json().catch(() => null);
              const defSha = String(defRefJson?.object?.sha || "");
              if (defSha) {
                hasInitializedDefault = true;
                const createRefRes = await ghFetch("/git/refs", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    ref: `refs/heads/${branch}`,
                    sha: defSha,
                  }),
                });
                if (!createRefRes.ok) {
                  const ej: any = await createRefRes.json().catch(() => null);
                  return {
                    ok: false,
                    error: formatGithubApiError(createRefRes.status, ej?.message, repo, branch),
                  };
                }
                headCommitSha = defSha;
              }
            }
          }
          if (!hasInitializedDefault) {
            return { ok: false, branchMissing: true, error: "Branch belum diinisialisasi" };
          }
        } else if (!refRes.ok) {
          const ej: any = await refRes.json().catch(() => null);
          return {
            ok: false,
            error: formatGithubApiError(refRes.status, ej?.message, repo, branch),
          };
        } else {
          const refJson: any = await refRes.json().catch(() => null);
          headCommitSha = String(refJson?.object?.sha || "");
          if (!headCommitSha) {
            return { ok: false, branchMissing: true, error: "HEAD commit SHA kosong" };
          }
        }

        const commitInfoRes = await ghFetch(`/git/commits/${headCommitSha}`, { method: "GET" });
        if (!commitInfoRes.ok) {
          const ej: any = await commitInfoRes.json().catch(() => null);
          return {
            ok: false,
            error: formatGithubApiError(commitInfoRes.status, ej?.message, repo, branch),
          };
        }
        const commitInfoJson: any = await commitInfoRes.json().catch(() => null);
        const baseTreeSha = String(commitInfoJson?.tree?.sha || "");
        if (!baseTreeSha) {
          return { ok: false, error: "Base tree SHA tidak ditemukan" };
        }

        // 2. Build tree entries (use separate blobs for larger payloads or many files)
        const totalBytes = filesToUpsert.reduce((acc, f) => acc + f.contentStr.length, 0);
        const useSeparateBlobs = totalBytes > 400_000 || filesToUpsert.length > 60;
        const treeEntries: Array<Record<string, any>> = [];

        if (useSeparateBlobs) {
          const blobResults = await runWithConcurrency(filesToUpsert, 4, async (f) => {
            const bRes = await ghFetch("/git/blobs", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                content: Buffer.from(f.contentStr, "utf8").toString("base64"),
                encoding: "base64",
              }),
            });
            if (!bRes.ok) {
              const ej: any = await bRes.json().catch(() => null);
              throw new Error(ej?.message || `GitHub blob HTTP ${bRes.status}`);
            }
            const bJson: any = await bRes.json();
            return {
              path: f.repoPath,
              mode: "100644",
              type: "blob",
              sha: String(bJson.sha),
            };
          });
          treeEntries.push(...blobResults);
        } else {
          for (const f of filesToUpsert) {
            treeEntries.push({
              path: f.repoPath,
              mode: "100644",
              type: "blob",
              content: f.contentStr,
            });
          }
        }

        for (const delPath of pathsToDelete) {
          treeEntries.push({
            path: delPath,
            mode: "100644",
            type: "blob",
            sha: null,
          });
        }

        // 3. Create new Git tree
        const treeRes = await ghFetch("/git/trees", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            base_tree: baseTreeSha,
            tree: treeEntries,
          }),
        });
        if (!treeRes.ok) {
          const ej: any = await treeRes.json().catch(() => null);
          return { ok: false, error: ej?.message || `GitHub tree HTTP ${treeRes.status}` };
        }
        const treeJson: any = await treeRes.json();
        const newTreeSha = String(treeJson?.sha || "");
        if (!newTreeSha) {
          return { ok: false, error: "Gagal membuat Git tree baru" };
        }

        // 4. Create single atomic commit
        const newCommitRes = await ghFetch("/git/commits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: commitMessage,
            tree: newTreeSha,
            parents: [headCommitSha],
          }),
        });
        if (!newCommitRes.ok) {
          const ej: any = await newCommitRes.json().catch(() => null);
          return { ok: false, error: ej?.message || `GitHub create commit HTTP ${newCommitRes.status}` };
        }
        const newCommitJson: any = await newCommitRes.json();
        const newCommitSha = String(newCommitJson?.sha || "");

        // 5. Update branch reference
        const patchRefRes = await ghFetch(`/git/refs/heads/${encodeURIComponent(branch)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sha: newCommitSha, force: false }),
        });
        if (!patchRefRes.ok) {
          const ej: any = await patchRefRes.json().catch(() => null);
          return { ok: false, error: ej?.message || `GitHub update ref HTTP ${patchRefRes.status}` };
        }
        return { ok: true };
      };

      try {
        const allFilesToWrite = [
          ...changedFiles,
          { repoPath: manifestPath, contentStr: manifestStr },
        ];
        let commitOk = false;
        let commitErr = "";

        if (allFilesToWrite.length <= 2 && deletedRepoPaths.length === 0) {
          // Small edit (1 partition + manifest): Contents API works even on empty repos
          let allOk = true;
          for (const item of allFilesToWrite) {
            const putRes = await putSingleContentsFile(item.repoPath, item.contentStr, commitMessage);
            if (!putRes.ok) {
              allOk = false;
              commitErr = putRes.error || "Gagal menulis file cadangan ke GitHub";
              break;
            }
          }
          commitOk = allOk;
        } else {
          // Multi-file or deletion: single atomic commit via Git Trees API
          let treeRes = await commitViaGitTreesApi(allFilesToWrite, deletedRepoPaths);
          if (!treeRes.ok && treeRes.error && /fast forward|409|422/i.test(treeRes.error)) {
            treeRes = await commitViaGitTreesApi(allFilesToWrite, deletedRepoPaths);
          }
          if (treeRes.ok) {
            commitOk = true;
            // Invalidate stale per-file SHA cache entries since Git Trees advanced the commit
            for (const item of allFilesToWrite) {
              githubFileShaCache.delete(`${repo}@${branch}:${item.repoPath}`);
            }
          } else if (treeRes.branchMissing) {
            // Empty repository: bootstrap branch with ONE file (manifest.json), then commit all remaining partitions atomically via Git Trees API
            const bootstrapRes = await putSingleContentsFile(
              manifestPath,
              manifestStr,
              `backup(${reasonLabel}): init branch ${branch} (${actorLabel})`
            );
            if (!bootstrapRes.ok) {
              commitErr =
                bootstrapRes.error ||
                "Gagal menginisialisasi commit awal di repositori GitHub.";
            } else if (changedFiles.length === 0) {
              commitOk = true;
            } else if (changedFiles.length === 1) {
              const singleRes = await putSingleContentsFile(
                changedFiles[0].repoPath,
                changedFiles[0].contentStr,
                commitMessage
              );
              if (singleRes.ok) {
                commitOk = true;
              } else {
                commitErr = singleRes.error || "Gagal menulis partisi awal ke GitHub.";
              }
            } else {
              const atomicRes = await commitViaGitTreesApi(changedFiles, []);
              if (atomicRes.ok) {
                commitOk = true;
                for (const item of allFilesToWrite) {
                  githubFileShaCache.delete(`${repo}@${branch}:${item.repoPath}`);
                }
              } else {
                commitErr =
                  atomicRes.error ||
                  "Gagal mengirim seluruh partisi setelah inisialisasi branch GitHub.";
              }
            }
          } else {
            commitErr = treeRes.error || "Gagal membuat commit partisi di GitHub";
          }
        }

        if (commitOk) {
          githubRemoteManifestCache.set(userQueueKey, {
            hashes: { ...manifest.partitionHashes },
            paths: { ...manifest.partitionPaths },
          });
          lastExternalMirrorAtIso = nowIso;
          lastExternalMirrorOk = true;
          lastExternalMirrorError = "";
          return { ok: true, provider: "github" as BackupDbProvider };
        }

        lastExternalMirrorAtIso = nowIso;
        lastExternalMirrorOk = false;
        lastExternalMirrorError = commitErr;
        return { ok: false, provider: "github" as BackupDbProvider, error: commitErr };
      } catch (err: any) {
        const rawErrMsg =
          err?.name === "AbortError"
            ? `Koneksi ke GitHub "${repo}" timeout saat mengirim file partisi. Coba ulangi migrasi.`
            : err?.message || "Gagal mengirim commit partisi cadangan ke GitHub";
        lastExternalMirrorAtIso = nowIso;
        lastExternalMirrorOk = false;
        lastExternalMirrorError = rawErrMsg;
        return { ok: false, provider: "github" as BackupDbProvider, error: rawErrMsg };
      }
    });
  }

  return { ok: true, provider: "server_vault" };
};

const fetchBackupFromExternalDb = async (
  uid: string,
  email?: string,
  options?: { allowGithubAutoRead?: boolean }
): Promise<ServerStoredUserBackup | null> => {
  const provider: BackupDbProvider =
    options?.allowGithubAutoRead && isGithubEnvBackupReady(backupDbConfig)
      ? "github"
      : backupDbConfig.provider;
  if (provider === "server_vault" || (provider === "github" && !isGithubEnvBackupReady(backupDbConfig))) {
    return null;
  }

  if (provider === "github") {
    const { token, repo, branch, basePath } = resolveEffectiveGithubAuth(backupDbConfig);
    if (!token || !isValidGithubRepo(repo) || !uid) return null;
    const ghHeaders = {
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "SISPERMBG-GiziSync-Backup",
    };

    const safeUid = sanitizeGithubSafeUid(uid);
    const userFolder = `${basePath}/users/${safeUid}`;
    const manifest = await fetchGithubJsonFile<PartitionedVaultManifest>(
      repo,
      branch,
      `${userFolder}/manifest.json`,
      ghHeaders,
      5500
    );

    if (
      manifest &&
      manifest.format === "sispermbg_partitioned_v1" &&
      manifest.partitionPaths &&
      typeof manifest.partitionPaths === "object"
    ) {
      const entries = Object.entries(manifest.partitionPaths);
      const fetched = await runWithConcurrency(entries, 6, async ([pid, relPath]) => {
        const fileObj = await fetchGithubJsonFile<any>(
          repo,
          branch,
          `${userFolder}/${relPath}`,
          ghHeaders,
          5500
        );
        if (!fileObj || !VALID_STORAGE_PANELS.has(fileObj.panel)) return null;
        const part: StoragePartitionRecord = {
          partitionId: String(fileObj.partitionId || pid),
          panel: fileObj.panel,
          kind: fileObj.kind || "panel_base",
          ...(fileObj.dateKey ? { dateKey: fileObj.dateKey } : {}),
          ...(fileObj.subKey ? { subKey: fileObj.subKey } : {}),
          relativePath: relPath,
          data: fileObj.data,
        };
        return part;
      });
      const validParts = fetched.filter((p): p is StoragePartitionRecord => Boolean(p));
      if (validParts.length > 0) {
        const reassembled = reassembleWorkspaceFromPartitions(validParts);
        const updatedAtMs = Number(manifest.updatedAtMs || Date.now());
        syncUserPartitionIndex(uid, validParts, { replaceAll: true });
        githubRemoteManifestCache.set(`${repo}@${branch}:${userFolder}`, {
          hashes: { ...(manifest.partitionHashes || {}) },
          paths: { ...(manifest.partitionPaths || {}) },
        });
        return {
          uid: String(manifest.uid || uid),
          email: normalizeEmail(manifest.email || email || ""),
          namaLengkap: String(manifest.namaLengkap || ""),
          namaSPPG: String(manifest.namaSPPG || ""),
          updatedAtMs,
          updatedAtIso: String(manifest.updatedAtIso || new Date(updatedAtMs).toISOString()),
          workspace: {
            ...reassembled,
            uid: String(manifest.uid || uid),
            email: normalizeEmail(manifest.email || email || ""),
            schemaVersion: Number(manifest.schemaVersion || 3),
            updatedAtMs,
          },
        };
      }
    }

    // Legacy monolithic fallback: users/<uid>.json
    const legacyPath = `${basePath}/users/${safeUid}.json`;
    const b = await fetchGithubJsonFile<any>(repo, branch, legacyPath, ghHeaders, 7000);
    if (b && b.workspace && typeof b.workspace === "object") {
      const updatedAtMs = Number(b.updatedAtMs || b.workspace.updatedAtMs) || 0;
      const extracted = extractWorkspacePartitions(b.workspace);
      syncUserPartitionIndex(uid, extracted, { replaceAll: true });
      return {
        uid: String(b.uid || uid),
        email: normalizeEmail(b.email || email || ""),
        namaLengkap: String(b.namaLengkap || ""),
        namaSPPG: String(b.namaSPPG || ""),
        updatedAtMs,
        updatedAtIso: String(
          b.updatedAtIso || new Date(updatedAtMs || Date.now()).toISOString()
        ),
        workspace: b.workspace,
      };
    }
  }

  return null;
};

const verifiedAdminRoleCache = new Map<string, { isAdmin: boolean; expiresAt: number }>();

const getFirebaseProjectConfig = (): { projectId: string; databaseId: string } => {
  let fileProjectId = "";
  let fileDatabaseId = "(default)";
  const parsed = readFirebaseAppletConfigFile();
  if (parsed) {
    fileProjectId = String(parsed?.projectId || "").trim();
    fileDatabaseId = String(parsed?.firestoreDatabaseId || "(default)").trim() || "(default)";
  }
  const envProjectId = String(
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || ""
  ).trim();
  const envDatabaseId = String(
    process.env.FIRESTORE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || ""
  ).trim();
  const projectId = envProjectId || fileProjectId;
  const isOverridden = Boolean(envProjectId && fileProjectId && envProjectId !== fileProjectId);
  const databaseId = envDatabaseId || (isOverridden ? "(default)" : fileDatabaseId);
  return { projectId, databaseId };
};

const isProtectedMainAdminEmail = (email: string): boolean => {
  const cleanEmail = normalizeEmail(email);
  return Boolean(cleanEmail && MAIN_ADMIN_EMAILS.has(cleanEmail));
};

const fetchAuthoritativeUserDocFromFirestore = async (
  uid: string,
  idToken: string
): Promise<Record<string, any> | null> => {
  if (!uid || !idToken) return null;
  const { projectId, databaseId } = getFirebaseProjectConfig();
  if (!projectId) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    const fields = json?.fields;
    if (!fields || typeof fields !== "object") return null;
    const getStr = (k: string): string | undefined => {
      const v = fields[k];
      if (!v) return undefined;
      if (typeof v.stringValue === "string") return v.stringValue;
      return undefined;
    };
    return {
      uid,
      email: normalizeEmail(getStr("email") || ""),
      peran: getStr("peran"),
      statusPersetujuan: getStr("statusPersetujuan"),
      mulaiPada: getStr("mulaiPada"),
      berakhirPada: getStr("berakhirPada"),
      keterangan: getStr("keterangan"),
      approvedAt: getStr("approvedAt"),
      revokedAllAt: getStr("revokedAllAt"),
    };
  } catch {
    return null;
  }
};

const parseEpochMs = (val: unknown): number => {
  if (typeof val !== "string" || !val.trim()) return 0;
  const ms = Date.parse(val.trim());
  return Number.isNaN(ms) ? 0 : ms;
};

const checkServerVerifiedAdmin = async (
  uid: string,
  email: string,
  idToken: string
): Promise<boolean> => {
  if (isProtectedMainAdminEmail(email)) return true;
  if (!uid || !idToken) return false;

  const now = Date.now();
  const cached = verifiedAdminRoleCache.get(uid);
  if (cached && cached.expiresAt > now) {
    return cached.isAdmin;
  }

  const fsDoc = await fetchAuthoritativeUserDocFromFirestore(uid, idToken);
  const approvedMs = parseEpochMs(fsDoc?.approvedAt);
  const isPromotedAdmin = Boolean(
    fsDoc &&
      fsDoc.peran === "ADMIN" &&
      (!fsDoc.statusPersetujuan || fsDoc.statusPersetujuan === "aktif") &&
      approvedMs >= activeAccessResetFloorMs
  );
  if (verifiedAdminRoleCache.size > 500) {
    verifiedAdminRoleCache.clear();
  }
  verifiedAdminRoleCache.set(uid, {
    isAdmin: isPromotedAdmin,
    expiresAt: now + 30_000,
  });
  return isPromotedAdmin;
};

const invalidateAdminVerificationCacheForUid = (uid?: string) => {
  if (uid) {
    verifiedAdminRoleCache.delete(uid);
  } else {
    verifiedAdminRoleCache.clear();
  }
};

const verifyFirebaseIdTokenString = async (
  rawToken: string
): Promise<{ uid: string; email: string; isAdmin: boolean; isMainAdmin: boolean; idToken: string } | null> => {
  const idToken = String(rawToken || "").trim();
  if (!idToken || idToken.length < 40 || idToken.length > 8192) return null;

  const tokenHash = crypto.createHash("sha256").update(idToken).digest("hex");
  const now = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    const isMainAdmin = Boolean(cached.emailVerified && isProtectedMainAdminEmail(cached.email));
    const isAdmin =
      isMainAdmin ||
      (cached.emailVerified && (await checkServerVerifiedAdmin(cached.uid, cached.email, idToken)));
    return {
      uid: cached.uid,
      email: cached.email,
      isAdmin,
      isMainAdmin,
      idToken,
    };
  }

  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    const fbUser = Array.isArray(json?.users) ? json.users[0] : null;
    const uid = typeof fbUser?.localId === "string" ? fbUser.localId.trim() : "";
    const email = normalizeEmail(fbUser?.email || "");
    const hasGoogleProvider = Array.isArray(fbUser?.providerUserInfo)
      ? fbUser.providerUserInfo.some((p: any) => p?.providerId === "google.com")
      : false;
    const emailVerified = Boolean(fbUser?.emailVerified || hasGoogleProvider);
    if (!uid) return null;

    if (verifiedTokenCache.size > 500) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(tokenHash, {
      uid,
      email,
      emailVerified,
      expiresAt: now + 60_000,
    });
    const isMainAdmin = Boolean(emailVerified && isProtectedMainAdminEmail(email));
    const isAdmin =
      isMainAdmin || (emailVerified && (await checkServerVerifiedAdmin(uid, email, idToken)));
    return {
      uid,
      email,
      isAdmin,
      isMainAdmin,
      idToken,
    };
  } catch {
    return null;
  }
};

const verifyFirebaseBearerToken = async (
  req: express.Request
): Promise<{ uid: string; email: string; isAdmin: boolean; isMainAdmin: boolean; idToken: string } | null> => {
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) return null;
  return verifyFirebaseIdTokenString(authHeader.slice(7));
};

const applyResetFloorToRealtimeHub = (resetIso: string, forceAll: boolean): Record<string, any>[] => {
  const parsedMs = parseEpochMs(resetIso);
  const nextFloorMs = Math.max(GLOBAL_ACCESS_RESET_FLOOR_MS, activeAccessResetFloorMs, parsedMs || Date.now());
  const nextFloorIso = new Date(nextFloorMs).toISOString();
  activeAccessResetFloorMs = nextFloorMs;
  activeAccessResetFloorIso = nextFloorIso;
  resetFloorAppliedIso = nextFloorIso;

  cachedSheetUsers.clear();
  verifiedAdminRoleCache.clear();

  const updatedUsers: Record<string, any>[] = [];
  const nowIso = new Date().toISOString();

  for (const [k, u] of realtimeUsers.entries()) {
    const email = normalizeEmail(u?.email);
    if (!email || isProtectedMainAdminEmail(email)) continue;
    const status = String(u?.statusPersetujuan || "menunggu").toLowerCase();
    if (status === "diblokir") continue;

    const approvedMs = parseEpochMs(u?.approvedAt);
    const shouldReset = forceAll || status !== "menunggu" || u?.peran === "ADMIN" || approvedMs < nextFloorMs;
    if (!shouldReset) continue;

    const nextUser: Record<string, any> = {
      ...u,
      statusPersetujuan: "menunggu",
      peran: "USER",
      mulaiPada: "",
      berakhirPada: "",
      approvedAt: "",
      revokedAllAt: resetIso || nowIso,
      keterangan: REVOKED_ACCESS_WAITING_NOTE,
      updatedAt: nowIso,
    };
    realtimeUsers.set(k, nextUser);
    updatedUsers.push(nextUser);
  }

  for (const [devId, dev] of realtimeDevices.entries()) {
    const devEmail = normalizeEmail(dev?.userEmail);
    if (!devEmail || isProtectedMainAdminEmail(devEmail)) continue;
    if (String(dev?.statusPersetujuan || "").toLowerCase() === "diblokir") continue;
    realtimeDevices.set(devId, {
      ...dev,
      peran: "USER",
      statusPersetujuan: "menunggu",
      sessionState: "registering",
    });
  }

  return updatedUsers;
};

const loadRealtimeCacheFromDisk = () => {
  try {
    if (fs.existsSync(REALTIME_CACHE_FILE)) {
      const raw = fs.readFileSync(REALTIME_CACHE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (typeof parsed?.activeAccessResetFloorIso === "string") {
        const ms = parseEpochMs(parsed.activeAccessResetFloorIso);
        if (ms > activeAccessResetFloorMs) {
          activeAccessResetFloorMs = ms;
          activeAccessResetFloorIso = parsed.activeAccessResetFloorIso;
        }
      }
      if (typeof parsed?.resetFloorAppliedIso === "string") {
        resetFloorAppliedIso = parsed.resetFloorAppliedIso;
      }
      if (Array.isArray(parsed?.users)) {
        parsed.users.forEach((u: any) => {
          if (u && typeof u.uid === "string" && u.uid) {
            const cleanUser = { ...u };
            delete cleanUser.sandi;
            realtimeUsers.set(u.uid, cleanUser);
          }
        });
      }
      if (Array.isArray(parsed?.devices)) {
        parsed.devices.forEach((d: any) => {
          if (d && typeof d.deviceId === "string" && d.deviceId) {
            realtimeDevices.set(d.deviceId, d);
          }
        });
      }
      if (
        parsed?.sheetSyncConfig &&
        (typeof parsed.sheetSyncConfig.spreadsheetId === "string" ||
          typeof parsed.sheetSyncConfig.webhookUrl === "string")
      ) {
        sheetSyncConfig = parsed.sheetSyncConfig;
      }
      if (Array.isArray(parsed?.cachedSheetUsers)) {
        parsed.cachedSheetUsers.forEach((su: any) => {
          const em = normalizeEmail(su?.email);
          if (em && isValidEmail(em)) {
            cachedSheetUsers.set(em, { ...su, email: em });
          }
        });
      }
      if (Array.isArray(parsed?.deletedAccountTombstones)) {
        parsed.deletedAccountTombstones.forEach((entry: any) => {
          if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "number") {
            const em = normalizeEmail(entry[0]);
            if (em && Number.isFinite(entry[1])) {
              deletedAccountTombstones.set(em, entry[1]);
            }
          }
        });
      }
    }
  } catch (err) {
    console.warn("[RealtimeHub] Notice loading cache:", err);
  }

  // Enforce current reset floor on disk-cached Hub state once per epoch upgrade
  if (!resetFloorAppliedIso || parseEpochMs(resetFloorAppliedIso) < activeAccessResetFloorMs) {
    const swept = applyResetFloorToRealtimeHub(activeAccessResetFloorIso, false);
    if (swept.length > 0 || !resetFloorAppliedIso) {
      resetFloorAppliedIso = activeAccessResetFloorIso;
      schedulePersistRealtimeCache();
    }
  }
};

const schedulePersistRealtimeCache = () => {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const payload = {
        updatedAt: new Date().toISOString(),
        activeAccessResetFloorIso,
        resetFloorAppliedIso,
        users: Array.from(realtimeUsers.values()).slice(0, 10000),
        devices: Array.from(realtimeDevices.values()).slice(0, 2000),
        sheetSyncConfig,
        cachedSheetUsers: Array.from(cachedSheetUsers.values()).slice(0, 10000),
        deletedAccountTombstones: Array.from(deletedAccountTombstones.entries()).slice(-2000),
      };
      fs.writeFileSync(REALTIME_CACHE_FILE, JSON.stringify(payload), "utf8");
    } catch (err) {
      console.warn("[RealtimeHub] Notice writing cache:", err);
    }
  }, 300);
};

const parseCsvRows = (csvText: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (csvText[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
};

const normalizeServerSheetStatus = (raw: unknown): "aktif" | "menunggu" | "diblokir" => {
  const val = String(raw ?? "").trim().toLowerCase();
  if (
    val === "diblokir" ||
    val === "blokir" ||
    val === "blocked" ||
    val === "nonaktif" ||
    val === "non-aktif" ||
    val === "ditolak" ||
    val === "suspend" ||
    val === "suspended"
  ) {
    return "diblokir";
  }
  if (
    val === "menunggu" ||
    val === "pending" ||
    val === "wait" ||
    val === "waiting" ||
    val === "belum acc" ||
    val === "belum disetujui"
  ) {
    return "menunggu";
  }
  return "aktif";
};

const normalizeDateCell = (raw: string): string => {
  const val = String(raw ?? "").trim();
  if (!val) return "";
  const lower = val.toLowerCase();
  if (
    lower === "tanpa batas" ||
    lower === "unlimited" ||
    lower === "selamanya" ||
    lower === "-" ||
    lower === "none" ||
    lower === "tidak ada"
  ) {
    return "";
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const slashMatch = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const [, a, b, y] = slashMatch;
    const first = Number(a);
    const second = Number(b);
    const month = first > 12 ? second : first;
    const day = first > 12 ? first : second;
    return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return val.slice(0, 32);
};

const isValidAppsScriptWebhookUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "script.google.com" ||
      host === "script.googleusercontent.com"
    );
  } catch {
    return false;
  }
};

const getTodayIsoLocal = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
};

const computeUserEffectiveCategory = (
  u: Record<string, any>
): "aktif" | "menunggu" | "kedaluwarsa" | "diblokir" => {
  const status = String(u?.statusPersetujuan || "menunggu").toLowerCase();
  if (status === "diblokir") return "diblokir";
  if (status === "menunggu" || status === "pending") return "menunggu";
  const berakhir = typeof u?.berakhirPada === "string" ? u.berakhirPada.trim() : "";
  if (berakhir && u?.peran !== "ADMIN" && getTodayIsoLocal() > berakhir) {
    return "kedaluwarsa";
  }
  return "aktif";
};

const buildAppsScriptWebhookPayload = (usersList: Record<string, any>[]) => {
  const dedupByEmail = new Map<string, Record<string, any>>();
  for (const u of usersList) {
    const email = normalizeEmail(u?.email);
    if (!email) continue;
    dedupByEmail.set(email, u);
  }
  const uniqueUsers = Array.from(dedupByEmail.values());
  let menunggu = 0;
  let aktif = 0;
  let kedaluwarsa = 0;
  let diblokir = 0;

  const rows = uniqueUsers.map((u) => {
    const cat = computeUserEffectiveCategory(u);
    if (cat === "menunggu") menunggu++;
    else if (cat === "aktif") aktif++;
    else if (cat === "kedaluwarsa") kedaluwarsa++;
    else if (cat === "diblokir") diblokir++;

    const statusLabel =
      cat === "menunggu"
        ? "Daftar Tunggu (Menunggu ACC)"
        : cat === "aktif"
        ? "Aktif (ACC)"
        : cat === "kedaluwarsa"
        ? "Kedaluwarsa"
        : "Diblokir";

    return {
      email: normalizeEmail(u.email),
      namaLengkap: String(u.namaLengkap || "").trim(),
      profesi: String(u.profesi || "").trim(),
      namaSPPG: String(u.namaSPPG || "").trim(),
      noHp: String(u.noHp || "").trim(),
      peran: u.peran === "ADMIN" ? "ADMIN" : "USER",
      statusPersetujuan: String(u.statusPersetujuan || "menunggu"),
      statusEfektif: cat,
      statusLabel,
      mulaiPada: typeof u.mulaiPada === "string" ? u.mulaiPada.trim() : "",
      berakhirPada:
        typeof u.berakhirPada === "string" && u.berakhirPada.trim()
          ? u.berakhirPada.trim()
          : "Tanpa Batas",
      keterangan: typeof u.keterangan === "string" ? u.keterangan.trim() : "",
      loginPertama: String(u.loginPertama || u.createdAt || ""),
      loginTerakhir: String(u.loginTerakhir || ""),
      loginCount: Number(u.loginCount) || 1,
      sumber: String(u.sumber || (u.registeredViaSpreadsheet ? "Spreadsheet" : "Login Google")),
    };
  });

  return {
    action: "sync_users",
    app: "SISPERMBG",
    syncedAt: new Date().toISOString(),
    summary: {
      total: rows.length,
      menunggu,
      aktif,
      kedaluwarsa,
      diblokir,
    },
    users: rows,
  };
};

const dispatchAppsScriptWebhook = async (
  webhookUrl: string,
  usersList: Record<string, any>[]
): Promise<{
  ok: boolean;
  statusCode?: number;
  pushedCount: number;
  syncedAt: string;
  message: string;
}> => {
  const trimmedUrl = (webhookUrl || "").trim();
  const nowIso = new Date().toISOString();
  if (!isValidAppsScriptWebhookUrl(trimmedUrl)) {
    return {
      ok: false,
      pushedCount: 0,
      syncedAt: nowIso,
      message:
        "URL Webhook harus berupa tautan HTTPS Google Apps Script Web App (https://script.google.com/macros/s/.../exec).",
    };
  }

  const payload = buildAppsScriptWebhookPayload(usersList);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const resp = await fetch(trimmedUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      redirect: "follow",
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const text = await resp.text().catch(() => "");
    if (!resp.ok) {
      return {
        ok: false,
        statusCode: resp.status,
        pushedCount: 0,
        syncedAt: nowIso,
        message: `Apps Script Webhook mengembalikan status ${resp.status}. Pastikan Web App dideploy dengan akses "Anyone" (Siapa saja).`,
      };
    }

    let parsedResp: any = null;
    try {
      parsedResp = JSON.parse(text);
    } catch {}

    if (parsedResp && parsedResp.ok === false) {
      return {
        ok: false,
        statusCode: resp.status,
        pushedCount: 0,
        syncedAt: nowIso,
        message: parsedResp.error || "Apps Script Webhook melaporkan kegagalan pemrosesan.",
      };
    }

    if (sheetSyncConfig && sheetSyncConfig.webhookUrl === trimmedUrl) {
      sheetSyncConfig = {
        ...sheetSyncConfig,
        lastWebhookPushAt: nowIso,
        lastWebhookStatus: `Berhasil (${payload.users.length} pengguna)`,
      };
      schedulePersistRealtimeCache();
    }

    return {
      ok: true,
      statusCode: resp.status,
      pushedCount: payload.users.length,
      syncedAt: nowIso,
      message: `Data ${payload.users.length} pengguna & ringkasan status berhasil dikirim ke Google Spreadsheet melalui Apps Script Webhook.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      pushedCount: 0,
      syncedAt: nowIso,
      message:
        err?.name === "AbortError"
          ? "Waktu koneksi ke Google Apps Script Webhook habis (timeout 12 detik)."
          : err?.message || "Gagal mengirim data ke Google Apps Script Webhook.",
    };
  }
};

const scheduleAutoWebhookPush = () => {
  if (!sheetSyncConfig?.autoWebhookEnabled || !sheetSyncConfig?.webhookUrl) return;
  if (!isValidAppsScriptWebhookUrl(sheetSyncConfig.webhookUrl)) return;
  if (autoWebhookTimer) clearTimeout(autoWebhookTimer);
  const targetUrl = sheetSyncConfig.webhookUrl;
  autoWebhookTimer = setTimeout(() => {
    autoWebhookTimer = null;
    dispatchAppsScriptWebhook(targetUrl, Array.from(realtimeUsers.values())).catch((err) => {
      console.warn("[AppsScriptWebhook] Auto-push notice:", err);
    });
  }, 1800);
};

const parseSheetRowsOnServer = (rows: string[][]): ServerSheetUserRow[] => {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const firstRow = rows[0].map((c) => String(c ?? "").trim().toLowerCase());
  const firstRowHasEmail = firstRow.some((c) => isValidEmail(c));

  const findHeader = (patterns: RegExp[]): number => {
    for (let i = 0; i < firstRow.length; i++) {
      if (firstRow[i] && patterns.some((rx) => rx.test(firstRow[i]))) return i;
    }
    return -1;
  };

  let hasHeader = false;
  let emailIdx = 0;
  let namaIdx = 1;
  let profesiIdx = 2;
  let sppgIdx = 3;
  let hpIdx = 4;
  let peranIdx = 5;
  let statusIdx = 6;
  let mulaiIdx = -1;
  let berakhirIdx = 7;
  let keteranganIdx = -1;
  let loginPertamaIdx = -1;
  let loginIdx = 8;
  let loginCountIdx = -1;
  let sumberIdx = 9;

  if (!firstRowHasEmail) {
    const hEmail = findHeader([/\bemail\b/, /e-mail/, /gmail/, /alamat\s*email/, /\bakun\b/]);
    const hNama = findHeader([/nama\s*lengkap/, /^nama$/, /nama\s*pengguna/, /full\s*name/, /^name$/]);
    const hStatus = findHeader([/status/, /\bacc\b/, /persetujuan/, /approval/]);
    if (hEmail >= 0 || hNama >= 0 || hStatus >= 0) {
      hasHeader = true;
      emailIdx = hEmail >= 0 ? hEmail : 0;
      namaIdx = hNama >= 0 ? hNama : emailIdx === 0 ? 1 : 0;
      profesiIdx = findHeader([/profesi/, /jabatan/, /pekerjaan/]);
      sppgIdx = findHeader([/sppg/, /lembaga/, /instansi/, /dapur/, /unit/]);
      hpIdx = findHeader([/no\.?\s*hp/, /^hp$/, /whatsapp/, /\bwa\b/, /telepon/, /phone/, /kontak/]);
      peranIdx = findHeader([/^peran$/, /^role$/, /hak\s*akses/, /level/]);
      statusIdx = hStatus;
      mulaiIdx = findHeader([/mulai/, /start\s*date/, /tanggal\s*mulai/]);
      berakhirIdx = findHeader([/berakhir/, /masa\s*aktif/, /expir/, /kadaluarsa/, /kedaluwarsa/, /berlaku/]);
      keteranganIdx = findHeader([/keterangan/, /catatan/, /note/, /alasan/]);
      loginPertamaIdx = findHeader([/login\s*pertama/, /first\s*login/]);
      loginIdx = findHeader([/login\s*terakhir/, /last\s*login/, /terakhir\s*masuk/]);
      loginCountIdx = findHeader([/jumlah\s*login/, /login\s*count/, /total\s*login/]);
      sumberIdx = findHeader([/sumber/, /source/]);
    }
  }

  if (!hasHeader) {
    for (let r = 0; r < Math.min(rows.length, 15); r++) {
      const idx = (rows[r] || []).findIndex((c) => isValidEmail(normalizeEmail(c)));
      if (idx >= 0) {
        emailIdx = idx;
        namaIdx = idx === 0 ? 1 : 0;
        break;
      }
    }
  }

  const startIdx = hasHeader ? 1 : 0;
  const byEmail = new Map<string, ServerSheetUserRow>();

  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i] || [];
    let email = normalizeEmail(row[emailIdx]);
    if (!isValidEmail(email)) {
      const fallbackCell = row.find((c) => isValidEmail(normalizeEmail(c)));
      email = normalizeEmail(fallbackCell);
    }
    if (!isValidEmail(email)) continue;

    const getVal = (colIdx: number) => (colIdx >= 0 && colIdx < row.length ? String(row[colIdx] ?? "").trim() : "");
    const rawName = getVal(namaIdx);
    const safeName =
      rawName && normalizeEmail(rawName) !== email ? rawName : email.split("@")[0] || "Pengguna SISPERMBG";
    const rawRole = getVal(peranIdx).toUpperCase();
    const rawCount = Number(getVal(loginCountIdx));

    byEmail.set(email, {
      rowNumber: i + 1,
      email,
      namaLengkap: safeName.slice(0, 160),
      profesi: (getVal(profesiIdx) || "Ahli Gizi / Pengelola SPPG").slice(0, 120),
      namaSPPG: getVal(sppgIdx).slice(0, 160),
      noHp: getVal(hpIdx).slice(0, 40),
      peran: rawRole === "ADMIN" || rawRole === "ADMINISTRATOR" ? "ADMIN" : "USER",
      statusPersetujuan: normalizeServerSheetStatus(getVal(statusIdx)),
      mulaiPada: normalizeDateCell(getVal(mulaiIdx)),
      berakhirPada: normalizeDateCell(getVal(berakhirIdx)),
      keterangan: getVal(keteranganIdx).slice(0, 300),
      loginPertama: getVal(loginPertamaIdx).slice(0, 64),
      loginTerakhir: getVal(loginIdx).slice(0, 64),
      loginCount: Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 1,
      sumber: (getVal(sumberIdx) || "Spreadsheet").slice(0, 64),
    });
  }

  return Array.from(byEmail.values());
};

const mergeSheetUsersIntoRealtimeHub = (
  sheetUsers: ServerSheetUserRow[]
): { createdCount: number; updatedCount: number; impactedEmails: string[] } => {
  const nowIso = new Date(Math.max(Date.now(), activeAccessResetFloorMs + 1000)).toISOString();
  let createdCount = 0;
  let updatedCount = 0;
  const impactedEmails: string[] = [];

  for (const su of sheetUsers) {
    const email = normalizeEmail(su.email);
    if (!isValidEmail(email)) continue;
    const isActiveSheetRow = su.statusPersetujuan === "aktif";
    cachedSheetUsers.set(email, {
      ...su,
      approvedAt: isActiveSheetRow ? nowIso : "",
    } as any);

    let existingKey = "";
    let existingVal: Record<string, any> | null = null;
    for (const [k, u] of realtimeUsers.entries()) {
      if (normalizeEmail(u.email) === email) {
        existingKey = k;
        existingVal = u;
        break;
      }
    }

    if (existingVal && existingKey) {
      const promotedFromWaiting = existingVal.statusPersetujuan === "menunggu" && isActiveSheetRow;
      const nextStatus = promotedFromWaiting
        ? "aktif"
        : existingVal.statusPersetujuan || su.statusPersetujuan;
      const nextPeran = existingVal.peran === "ADMIN" ? "ADMIN" : su.peran;
      const nextMulai = existingVal.mulaiPada ?? su.mulaiPada ?? "";
      const nextBerakhir =
        existingVal.berakhirPada !== undefined ? existingVal.berakhirPada : su.berakhirPada ?? "";
      const hasChange =
        existingVal.statusPersetujuan !== nextStatus ||
        existingVal.peran !== nextPeran ||
        (existingVal.mulaiPada ?? "") !== nextMulai ||
        (existingVal.berakhirPada ?? "") !== nextBerakhir ||
        !existingVal.registeredViaSpreadsheet;

      const mergedUser: Record<string, any> = {
        ...existingVal,
        namaLengkap: existingVal.namaLengkap || su.namaLengkap,
        profesi: existingVal.profesi || su.profesi,
        namaSPPG: existingVal.namaSPPG || su.namaSPPG,
        noHp: existingVal.noHp || su.noHp,
        mulaiPada: nextMulai,
        berakhirPada: nextBerakhir,
        keterangan: existingVal.keterangan || su.keterangan || "",
        peran: nextPeran,
        statusPersetujuan: nextStatus,
        approvedAt: promotedFromWaiting
          ? nowIso
          : existingVal.statusPersetujuan === "aktif"
          ? existingVal.approvedAt || ""
          : "",
        revokedAllAt: promotedFromWaiting ? "" : existingVal.revokedAllAt || "",
        registeredViaSpreadsheet: true,
        sumber: existingVal.sumber || su.sumber || "Spreadsheet",
        updatedAt: nowIso,
      };
      realtimeUsers.set(existingKey, mergedUser);
      broadcastRealtimeEvent("user_upsert", mergedUser);
      if (hasChange) {
        updatedCount++;
        impactedEmails.push(email);
      }
    } else {
      const sheetUid = `sheet_user_${email.replace(/[^a-z0-9]/g, "_")}`;
      const createdUser: Record<string, any> = {
        uid: sheetUid,
        id: sheetUid,
        email,
        namaLengkap: su.namaLengkap,
        profesi: su.profesi,
        namaSPPG: su.namaSPPG,
        noHp: su.noHp,
        peran: su.peran,
        statusPersetujuan: su.statusPersetujuan,
        mulaiPada: su.mulaiPada || "",
        berakhirPada: su.berakhirPada || "",
        keterangan: su.keterangan || "",
        approvedAt: isActiveSheetRow ? nowIso : "",
        revokedAllAt: "",
        authProvider: "google",
        emailVerified: true,
        registeredViaSpreadsheet: true,
        sumber: su.sumber || "Spreadsheet",
        loginPertama: su.loginPertama || nowIso,
        loginCount: su.loginCount || 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        loginTerakhir: su.loginTerakhir || null,
      };
      realtimeUsers.set(sheetUid, createdUser);
      broadcastRealtimeEvent("user_upsert", createdUser);
      createdCount++;
      impactedEmails.push(email);
    }
  }
  schedulePersistRealtimeCache();
  return { createdCount, updatedCount, impactedEmails };
};

const fetchPublicGoogleSheetUsers = async (params: {
  spreadsheetId: string;
  gid?: string;
  sheetTitle?: string;
}): Promise<{
  ok: boolean;
  users: ServerSheetUserRow[];
  mergeStats?: { createdCount: number; updatedCount: number; impactedEmails: string[] };
  requiresOAuth?: boolean;
  error?: string;
}> => {
  const spreadsheetId = clampField(params.spreadsheetId, 128);
  if (!spreadsheetId || !/^[a-zA-Z0-9_-]+$/.test(spreadsheetId)) {
    return { ok: false, users: [], error: "ID Spreadsheet tidak valid." };
  }

  const query = new URLSearchParams({ tqx: "out:csv" });
  if (params.sheetTitle) {
    query.set("sheet", params.sheetTitle);
  } else if (params.gid) {
    query.set("gid", params.gid);
  }

  const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/gviz/tq?${query.toString()}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(csvUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
    });
    clearTimeout(timer);

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const text = await res.text();

    // Private sheets redirect to Google login HTML page instead of returning CSV
    if (
      !res.ok ||
      contentType.includes("text/html") ||
      text.trim().startsWith("<!DOCTYPE") ||
      text.trim().startsWith("<html")
    ) {
      return {
        ok: false,
        users: [],
        requiresOAuth: true,
        error:
          "Spreadsheet bersifat privat. Hubungkan Google Sheets di Panel Admin atau ubah izin berbagi spreadsheet menjadi 'Siapa saja yang memiliki link dapat melihat'.",
      };
    }

    const parsedRows = parseCsvRows(text);
    const users = parseSheetRowsOnServer(parsedRows);
    lastPublicSheetFetchAt = Date.now();
    const mergeStats =
      users.length > 0
        ? mergeSheetUsersIntoRealtimeHub(users)
        : { createdCount: 0, updatedCount: 0, impactedEmails: [] };
    return { ok: true, users, mergeStats };
  } catch (err: any) {
    return {
      ok: false,
      users: [],
      error: err?.message || "Gagal mengambil data spreadsheet.",
    };
  }
};

const stripRealtimeUserSecrets = (u: Record<string, any> | null | undefined): Record<string, any> | null => {
  if (!u || typeof u !== "object") return null;
  if (!("sandi" in u)) return u;
  const copy = { ...u };
  delete copy.sandi;
  return copy;
};

const isEmailTombstonedForActivity = (email: string, activityMs = 0): boolean => {
  const deletedMs = deletedAccountTombstones.get(email);
  if (!deletedMs) return false;
  return activityMs <= deletedMs + 1500;
};

const collectAllKnownHubUsers = (): Record<string, any>[] => {
  const byEmail = new Map<string, Record<string, any>>();
  const nowIso = new Date().toISOString();

  // 1. Primary live Real-Time Hub users
  for (const u of realtimeUsers.values()) {
    const clean = stripRealtimeUserSecrets(u);
    if (!clean) continue;
    const em = normalizeEmail(clean.email);
    if (!isValidEmail(em) || em === "demo@sispermbg.id") continue;
    byEmail.set(em, { ...clean, email: em });
  }

  // 2. Cached Google Spreadsheet users
  for (const su of cachedSheetUsers.values()) {
    const em = normalizeEmail(su?.email);
    if (!isValidEmail(em) || em === "demo@sispermbg.id" || byEmail.has(em)) continue;
    const sheetActivityMs = Math.max(
      parseEpochMs(su.loginTerakhir),
      parseEpochMs((su as any).approvedAt),
      parseEpochMs(su.loginPertama)
    );
    if (isEmailTombstonedForActivity(em, sheetActivityMs)) continue;
    const sheetUid = `sheet_user_${em.replace(/[^a-z0-9]/g, "_")}`;
    byEmail.set(em, {
      uid: sheetUid,
      id: sheetUid,
      email: em,
      namaLengkap: su.namaLengkap || em.split("@")[0] || "Pengguna SISPERMBG",
      profesi: su.profesi || "Ahli Gizi / Pengelola SPPG",
      namaSPPG: su.namaSPPG || "",
      noHp: su.noHp || "",
      peran: isProtectedMainAdminEmail(em) ? "ADMIN" : su.peran === "ADMIN" ? "ADMIN" : "USER",
      statusPersetujuan: isProtectedMainAdminEmail(em) ? "aktif" : su.statusPersetujuan || "aktif",
      mulaiPada: su.mulaiPada || "",
      berakhirPada: su.berakhirPada || "",
      keterangan: su.keterangan || "",
      approvedAt: su.statusPersetujuan === "aktif" ? (su as any).approvedAt || nowIso : "",
      revokedAllAt: "",
      registeredViaSpreadsheet: true,
      sumber: su.sumber || "Spreadsheet",
      loginPertama: su.loginPertama || nowIso,
      loginTerakhir: su.loginTerakhir || null,
      loginCount: su.loginCount || 1,
      createdAt: su.loginPertama || nowIso,
      updatedAt: (su as any).approvedAt || su.loginTerakhir || nowIso,
    });
  }

  // 3. Recovered users from saved server Workspace Backups
  for (const b of userWorkspaceBackups.values()) {
    const wsProfile =
      b?.workspace && typeof b.workspace === "object" ? (b.workspace as any).profile : null;
    const em = normalizeEmail(b?.email || (b?.workspace as any)?.email || wsProfile?.email);
    if (!isValidEmail(em) || em === "demo@sispermbg.id") continue;
    const backupIso = b?.updatedAtIso || nowIso;
    const backupMs = Number(b?.updatedAtMs) || parseEpochMs(backupIso);
    if (isEmailTombstonedForActivity(em, backupMs)) continue;

    const recoveredName =
      clampField(b?.namaLengkap || wsProfile?.namaKepala || wsProfile?.namaAhliGizi || "", 160) ||
      em.split("@")[0] ||
      "Pengguna SISPERMBG";
    const recoveredSppg = clampField(b?.namaSPPG || wsProfile?.namaLembaga || "", 160);
    const existing = byEmail.get(em);
    if (existing) {
      if (!existing.namaLengkap && recoveredName) existing.namaLengkap = recoveredName;
      if (!existing.namaSPPG && recoveredSppg) existing.namaSPPG = recoveredSppg;
      continue;
    }

    const backupUid =
      clampField(b?.uid, 128) || `backup_user_${em.replace(/[^a-z0-9]/g, "_")}`;
    const isMain = isProtectedMainAdminEmail(em);
    byEmail.set(em, {
      uid: backupUid,
      id: backupUid,
      email: em,
      namaLengkap: recoveredName,
      profesi: "Ahli Gizi / Pengelola SPPG",
      namaSPPG: recoveredSppg,
      noHp: clampField(wsProfile?.noHpSPPI || "", 40),
      peran: isMain ? "ADMIN" : "USER",
      statusPersetujuan: "aktif",
      mulaiPada: "",
      berakhirPada: "",
      approvedAt: backupIso,
      revokedAllAt: "",
      keterangan: isMain ? "Administrator Utama" : "Terdeteksi dari Backup Workspace",
      authProvider: "google",
      emailVerified: true,
      sumber: "Backup Workspace",
      loginPertama: backupIso,
      loginTerakhir: backupIso,
      loginCount: 1,
      createdAt: backupIso,
      updatedAt: backupIso,
    });
  }

  // 4. Signed-in emails reported via Device Heartbeats
  for (const dev of realtimeDevices.values()) {
    const em = normalizeEmail(dev?.userEmail);
    if (!isValidEmail(em) || em === "demo@sispermbg.id" || byEmail.has(em)) continue;
    const seenIso = clampField(dev?.lastSeenAt, 64) || nowIso;
    const seenMs = parseEpochMs(seenIso);
    if (isEmailTombstonedForActivity(em, seenMs)) continue;

    const isMain = isProtectedMainAdminEmail(em);
    const devUid =
      clampField(dev?.userUid, 128) && dev?.userUid !== "demo_user_5min"
        ? clampField(dev?.userUid, 128)
        : `device_user_${em.replace(/[^a-z0-9]/g, "_")}`;
    const devStatus =
      isMain
        ? "aktif"
        : dev?.statusPersetujuan === "diblokir"
        ? "diblokir"
        : dev?.statusPersetujuan === "menunggu"
        ? "menunggu"
        : "aktif";

    byEmail.set(em, {
      uid: devUid,
      id: devUid,
      email: em,
      namaLengkap: clampField(dev?.userName, 160) || em.split("@")[0] || "Pengguna Baru",
      profesi: "Ahli Gizi / Pengelola SPPG",
      namaSPPG: clampField(dev?.namaSPPG, 160),
      noHp: "",
      peran: isMain ? "ADMIN" : dev?.peran === "ADMIN" && devStatus === "aktif" ? "ADMIN" : "USER",
      statusPersetujuan: devStatus,
      mulaiPada: "",
      berakhirPada: "",
      approvedAt: devStatus === "aktif" ? seenIso : "",
      revokedAllAt: "",
      keterangan: isMain ? "Administrator Utama" : "",
      authProvider: "google",
      emailVerified: true,
      sumber: "Login Google",
      lastDeviceId: clampField(dev?.deviceId, 64) || undefined,
      loginPertama: clampField(dev?.firstSeenAt, 64) || seenIso,
      loginTerakhir: seenIso,
      loginCount: 1,
      createdAt: clampField(dev?.firstSeenAt, 64) || seenIso,
      updatedAt: seenIso,
      _fromDeviceFallback: true,
    });
  }

  return Array.from(byEmail.values());
};

const broadcastRealtimeEvent = (eventType: string, payload: unknown) => {
  if (sseClients.size === 0) return;
  const safePayload =
    eventType === "user_upsert" && payload && typeof payload === "object"
      ? stripRealtimeUserSecrets(payload as Record<string, any>)
      : payload;
  const serialized = `event: ${eventType}\ndata: ${JSON.stringify(safePayload)}\n\n`;
  const payloadObj = safePayload && typeof safePayload === "object" ? (safePayload as Record<string, any>) : null;
  const targetUid = payloadObj ? clampField(payloadObj.uid, 128) : "";
  const targetEmail = payloadObj ? normalizeEmail(payloadObj.email) : "";
  const removedList: string[] = Array.isArray(payloadObj?.removedUids) ? payloadObj.removedUids : [];

  for (const client of sseClients) {
    try {
      if (!client.isAdmin) {
        if (eventType === "audit_log_added") {
          continue;
        }
        if (eventType !== "user_upsert" && eventType !== "user_delete" && eventType !== "access_reset") {
          continue;
        }
        if (eventType !== "access_reset") {
          const matchesTenant =
            (targetUid && targetUid === client.uid) ||
            (client.email && targetEmail && targetEmail === client.email) ||
            removedList.includes(client.uid);
          if (!matchesTenant) {
            continue;
          }
        }
      }
      client.res.write(serialized);
    } catch {
      sseClients.delete(client);
    }
  }
};

const parseJsonBodySafe = (body: unknown): Record<string, any> => {
  if (body && typeof body === "object") return body as Record<string, any>;
  if (typeof body === "string" && body.trim()) {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === "object") return parsed as Record<string, any>;
    } catch {}
  }
  return {};
};

const clampField = (val: unknown, maxLen: number): string => {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
};

const sanitizeRealtimeUser = (
  raw: Record<string, any>,
  callerIsAdmin = false,
  callerIsMainAdmin = false,
  authoritativeFsDoc?: Record<string, any> | null
): Record<string, any> | null => {
  const email = normalizeEmail(raw.email);
  const uid = clampField(raw.uid || raw.id || (email ? `custom_user_${email.replace(/[^a-z0-9_-]/g, "_")}` : ""), 128);
  if (!uid || !email) return null;
  const nowIso = new Date().toISOString();
  let prev = realtimeUsers.get(uid) || {};
  if (!realtimeUsers.has(uid)) {
    for (const existingUser of realtimeUsers.values()) {
      if (normalizeEmail(existingUser.email) === email) {
        prev = existingUser;
        break;
      }
    }
  }
  if (authoritativeFsDoc) {
    prev = {
      ...prev,
      peran: authoritativeFsDoc.peran ?? prev.peran,
      statusPersetujuan: authoritativeFsDoc.statusPersetujuan ?? prev.statusPersetujuan,
      mulaiPada: authoritativeFsDoc.mulaiPada !== undefined ? authoritativeFsDoc.mulaiPada : prev.mulaiPada,
      berakhirPada: authoritativeFsDoc.berakhirPada !== undefined ? authoritativeFsDoc.berakhirPada : prev.berakhirPada,
      keterangan: authoritativeFsDoc.keterangan !== undefined ? authoritativeFsDoc.keterangan : prev.keterangan,
      approvedAt: authoritativeFsDoc.approvedAt !== undefined ? authoritativeFsDoc.approvedAt : prev.approvedAt,
      revokedAllAt: authoritativeFsDoc.revokedAllAt !== undefined ? authoritativeFsDoc.revokedAllAt : prev.revokedAllAt,
    };
  }
  const targetIsMainAdmin = isProtectedMainAdminEmail(email);
  const safeApprovedStamp = new Date(Math.max(Date.now(), activeAccessResetFloorMs + 1000)).toISOString();

  const normalizeStatusVal = (val: unknown): "aktif" | "menunggu" | "diblokir" | "" => {
    const s = String(val ?? "").toLowerCase().trim();
    if (s === "aktif" || s === "menunggu" || s === "diblokir") return s;
    return "";
  };

  const resolvedPeran = targetIsMainAdmin
    ? "ADMIN"
    : callerIsMainAdmin
    ? (clampField(raw.peran ?? prev.peran ?? "USER", 32) === "ADMIN" ? "ADMIN" : "USER")
    : (prev.peran === "ADMIN" ? "ADMIN" : "USER");

  const prevStatus = normalizeStatusVal(prev.statusPersetujuan);
  const rawStatus = normalizeStatusVal(raw.statusPersetujuan);

  // Admin callers can explicitly set status, schedule window, suspension mode, and quotas.
  // Non-admin new logins auto-activate ("aktif"), while existing Admin-restricted accounts stay locked/scoped.
  const hasExistingRestriction =
    prevStatus === "diblokir" ||
    prevStatus === "menunggu" ||
    Boolean(typeof prev.berakhirPada === "string" && prev.berakhirPada.trim()) ||
    Boolean(typeof prev.mulaiPada === "string" && prev.mulaiPada.trim());

  let resolvedStatus: "aktif" | "menunggu" | "diblokir" = "aktif";
  let resolvedMulaiPada = "";
  let resolvedBerakhirPada = "";
  let resolvedApprovedAt = clampField(raw.approvedAt ?? prev.approvedAt ?? "", 64) || safeApprovedStamp;
  let resolvedRevokedAllAt = "";
  let resolvedKeterangan = targetIsMainAdmin ? "Administrator Utama" : "Akses Aktif Otomatis";
  let resolvedSuspensionMode = "";

  if (targetIsMainAdmin) {
    resolvedStatus = "aktif";
    resolvedMulaiPada = "";
    resolvedBerakhirPada = "";
    resolvedRevokedAllAt = "";
    resolvedKeterangan = "Administrator Utama";
    resolvedSuspensionMode = "";
  } else if (callerIsAdmin) {
    resolvedStatus = rawStatus || prevStatus || "aktif";
    resolvedMulaiPada = clampField(raw.mulaiPada !== undefined ? raw.mulaiPada : prev.mulaiPada ?? "", 32);
    resolvedBerakhirPada = clampField(
      raw.berakhirPada !== undefined ? raw.berakhirPada : prev.berakhirPada ?? "",
      32
    );
    resolvedApprovedAt =
      resolvedStatus === "aktif"
        ? clampField(raw.approvedAt ?? prev.approvedAt ?? "", 64) || safeApprovedStamp
        : "";
    resolvedRevokedAllAt =
      resolvedStatus === "menunggu"
        ? clampField(raw.revokedAllAt !== undefined ? raw.revokedAllAt : prev.revokedAllAt ?? "", 64)
        : "";
    resolvedKeterangan = clampField(
      raw.keterangan !== undefined ? raw.keterangan : prev.keterangan ?? "",
      300
    );
    resolvedSuspensionMode =
      resolvedStatus === "diblokir" || resolvedStatus === "menunggu"
        ? clampField(raw.suspensionMode !== undefined ? raw.suspensionMode : prev.suspensionMode ?? "", 32)
        : "";
  } else if (hasExistingRestriction) {
    resolvedStatus = prevStatus || "aktif";
    resolvedMulaiPada = clampField(prev.mulaiPada ?? "", 32);
    resolvedBerakhirPada = clampField(prev.berakhirPada ?? "", 32);
    resolvedApprovedAt =
      resolvedStatus === "aktif" ? clampField(prev.approvedAt ?? "", 64) || safeApprovedStamp : "";
    resolvedRevokedAllAt = clampField(prev.revokedAllAt ?? "", 64);
    resolvedKeterangan = clampField(prev.keterangan ?? "", 300) || "Akses Aktif Otomatis";
    resolvedSuspensionMode = clampField(prev.suspensionMode ?? "", 32);
  }

  const rawKuota = Number(callerIsAdmin ? raw.kuotaPerangkat ?? prev.kuotaPerangkat : prev.kuotaPerangkat);
  const resolvedKuotaPerangkat =
    Number.isFinite(rawKuota) && rawKuota > 0 ? Math.min(100, Math.floor(rawKuota)) : 0;

  const validKontrolModes = new Set(["standar", "terbatas", "baca_saja", "penuh"]);
  const candidateKontrol = clampField(
    callerIsAdmin ? raw.kontrolAkses ?? prev.kontrolAkses ?? "standar" : prev.kontrolAkses ?? "standar",
    32
  );
  const resolvedKontrolAkses = validKontrolModes.has(candidateKontrol) ? candidateKontrol : "standar";

  const incomingLoginCount = Number(raw.loginCount);
  const prevLoginCount = Number(prev.loginCount);
  const resolvedLoginCount =
    Number.isFinite(incomingLoginCount) && incomingLoginCount > 0
      ? Math.floor(incomingLoginCount)
      : Number.isFinite(prevLoginCount) && prevLoginCount > 0
      ? Math.floor(prevLoginCount)
      : 1;

  const merged: Record<string, any> = {
    ...prev,
    uid,
    id: uid,
    email,
    namaLengkap: clampField(raw.namaLengkap ?? prev.namaLengkap ?? "", 160),
    profesi: clampField(raw.profesi ?? prev.profesi ?? "", 120),
    namaSPPG: clampField(raw.namaSPPG ?? prev.namaSPPG ?? "", 160),
    noHp: clampField(raw.noHp ?? prev.noHp ?? "", 40),
    peran: resolvedPeran,
    statusPersetujuan: resolvedStatus,
    mulaiPada: resolvedMulaiPada,
    berakhirPada: resolvedBerakhirPada,
    keterangan: resolvedKeterangan,
    suspensionMode: resolvedSuspensionMode,
    kuotaPerangkat: resolvedKuotaPerangkat,
    kontrolAkses: resolvedKontrolAkses,
    approvedAt: resolvedApprovedAt,
    revokedAllAt: resolvedRevokedAllAt,
    authProvider: clampField(raw.authProvider ?? prev.authProvider ?? "", 32) || undefined,
    sumber: clampField(raw.sumber ?? prev.sumber ?? "", 64) || undefined,
    registeredViaSpreadsheet: callerIsAdmin
      ? typeof raw.registeredViaSpreadsheet === "boolean"
        ? raw.registeredViaSpreadsheet
        : Boolean(prev.registeredViaSpreadsheet)
      : Boolean(prev.registeredViaSpreadsheet),
    emailVerified: typeof raw.emailVerified === "boolean" ? raw.emailVerified : Boolean(prev.emailVerified),
    verificationStatus: clampField(raw.verificationStatus ?? prev.verificationStatus ?? "", 32) || undefined,
    emailVerifiedAt: clampField(raw.emailVerifiedAt ?? prev.emailVerifiedAt ?? "", 64) || undefined,
    activatedBy: callerIsAdmin
      ? clampField(raw.activatedBy ?? prev.activatedBy ?? "", 40) || undefined
      : clampField(prev.activatedBy ?? "", 40) || undefined,
    lastDeviceId: clampField(raw.lastDeviceId ?? prev.lastDeviceId ?? "", 64) || undefined,
    lastDeviceLabel: clampField(raw.lastDeviceLabel ?? prev.lastDeviceLabel ?? "", 160) || undefined,
    lastDeviceSeenAt: clampField(raw.lastDeviceSeenAt ?? prev.lastDeviceSeenAt ?? "", 64) || undefined,
    lastDevice: raw.lastDevice && typeof raw.lastDevice === "object" ? raw.lastDevice : prev.lastDevice,
    loginPertama:
      typeof prev.loginPertama === "string" && prev.loginPertama
        ? prev.loginPertama
        : typeof raw.loginPertama === "string" && raw.loginPertama
        ? raw.loginPertama
        : typeof prev.createdAt === "string" && prev.createdAt
        ? prev.createdAt
        : typeof raw.createdAt === "string" && raw.createdAt
        ? raw.createdAt
        : nowIso,
    loginCount: resolvedLoginCount,
    createdAt: typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : prev.createdAt || nowIso,
    updatedAt: nowIso,
    loginTerakhir:
      raw.loginTerakhir === null
        ? prev.loginTerakhir ?? null
        : typeof raw.loginTerakhir === "string" && raw.loginTerakhir
        ? raw.loginTerakhir
        : prev.loginTerakhir ?? null,
  };
  delete merged.sandi;
  return merged;
};

const sanitizeRealtimeDevice = (raw: Record<string, any>, observedIp: string): Record<string, any> | null => {
  const deviceId = clampField(raw.deviceId, 64);
  if (!deviceId || !/^[a-zA-Z0-9_-]+$/.test(deviceId)) return null;
  const prev = realtimeDevices.get(deviceId) || {};
  const nowIso = new Date().toISOString();
  const validTypes = new Set(["Mobile", "Tablet", "Desktop / Laptop"]);
  const validStates = new Set(["guest", "registering", "active", "demo"]);
  const deviceType = validTypes.has(raw.deviceType) ? raw.deviceType : (prev.deviceType || "Desktop / Laptop");
  const sessionState = validStates.has(raw.sessionState) ? raw.sessionState : (prev.sessionState || "guest");

  const resolvedIp =
    observedIp && observedIp !== "Terdeteksi Otomatis"
      ? observedIp
      : clampField(raw.ipAddress ?? prev.ipAddress ?? "Terdeteksi", 64);

  return {
    ...prev,
    deviceId,
    deviceType,
    deviceModel: clampField(raw.deviceModel ?? prev.deviceModel ?? deviceType, 100),
    osName: clampField(raw.osName ?? prev.osName ?? "Tidak Diketahui", 80),
    browserName: clampField(raw.browserName ?? prev.browserName ?? "Browser Web", 80),
    screenResolution: clampField(raw.screenResolution ?? prev.screenResolution ?? "-", 40),
    viewportSize: clampField(raw.viewportSize ?? prev.viewportSize ?? "-", 40),
    language: clampField(raw.language ?? prev.language ?? "id-ID", 32),
    timezone: clampField(raw.timezone ?? prev.timezone ?? "Asia/Jakarta", 80),
    ipAddress: resolvedIp,
    userAgent: clampField(raw.userAgent ?? prev.userAgent ?? "", 320),
    sessionState,
    userUid: raw.userUid === null ? null : clampField(raw.userUid ?? prev.userUid ?? "", 128) || null,
    userEmail:
      raw.userEmail === null
        ? null
        : normalizeEmail(raw.userEmail ?? prev.userEmail ?? "") || null,
    userName: raw.userName === null ? null : clampField(raw.userName ?? prev.userName ?? "", 160) || null,
    namaSPPG: raw.namaSPPG === null ? null : clampField(raw.namaSPPG ?? prev.namaSPPG ?? "", 160) || null,
    peran: raw.peran === null ? null : clampField(raw.peran ?? prev.peran ?? "", 32) || null,
    statusPersetujuan:
      raw.statusPersetujuan === null
        ? null
        : clampField(raw.statusPersetujuan ?? prev.statusPersetujuan ?? "", 32) || null,
    isOnline: typeof raw.isOnline === "boolean" ? raw.isOnline : true,
    firstSeenAt: clampField(raw.firstSeenAt ?? prev.firstSeenAt ?? nowIso, 64) || nowIso,
    lastSeenAt: nowIso,
  };
};

export async function createApp(options?: {
  serverless?: boolean;
}): Promise<express.Express> {
  loadRealtimeCacheFromDisk();
  loadUserBackupsFromDisk();
  loadAuditLogsFromDisk();
  loadBackupDbConfigFromDisk();
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "6mb" }));
  app.use(express.text({ type: "text/plain", limit: "2mb" }));
  app.use(cookieParser());

  // 0. GitHub OAuth 2.0 Popup Routes (Strictly Server-Side Token Exchange)
  const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
  const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
  const GITHUB_OAUTH_SCOPE = "repo";

  const BASE_OAUTH_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: "none" as const,
    path: "/",
  };
  const STATE_OAUTH_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: "none" as const,
    path: "/auth/callback",
  };

  app.get("/api/github/auth/url", (_req, res) => {
    const clientId = String(process.env["GITHUB_CLIENT_ID"] || "").trim();
    const clientSecret = String(process.env["GITHUB_CLIENT_SECRET"] || "").trim();
    if (!clientId || !clientSecret) {
      res.status(400).json({
        ok: false,
        error:
          "GITHUB_CLIENT_ID dan GITHUB_CLIENT_SECRET belum disetel di Settings → Secrets.",
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_OAUTH_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri("/auth/callback"),
      response_type: "code",
      scope: GITHUB_OAUTH_SCOPE,
      state,
    });
    res.json({ ok: true, url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}` });
  });

  app.get(["/auth/callback", "/auth/callback/"], async (req, res) => {
    const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
    const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
    const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_OAUTH_COOKIE_OPTIONS);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type("html")
        .send(
          renderOAuthCallbackHtml(
            false,
            error || "Validasi keamanan state OAuth tidak cocok atau kedaluwarsa."
          )
        );
      return;
    }

    try {
      const tokenResp = await fetch(GITHUB_TOKEN_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: String(process.env["GITHUB_CLIENT_ID"] || "").trim(),
          client_secret: String(process.env["GITHUB_CLIENT_SECRET"] || "").trim(),
          code,
          redirect_uri: getRedirectUri("/auth/callback"),
        }),
      });

      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(
          tokenData.error_description || tokenData.error || "Token exchange GitHub gagal."
        );
      }

      let login = "";
      try {
        const userResp = await fetch("https://api.github.com/user", {
          headers: {
            Authorization: `Bearer ${tokenData.access_token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "SISPERMBG-GiziSync-Backup",
          },
        });
        if (userResp.ok) {
          const userJson: any = await userResp.json().catch(() => null);
          if (typeof userJson?.login === "string") login = userJson.login.trim();
        }
      } catch {}

      const sessionId = crypto.randomBytes(32).toString("hex");
      saveGithubSession(sessionId, tokenData.access_token, login);
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_OAUTH_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type("html").send(renderOAuthCallbackHtml(true));
    } catch {
      res
        .status(500)
        .type("html")
        .send(renderOAuthCallbackHtml(false, "Gagal menukar kode OAuth dengan GitHub."));
    }
  });

  app.get("/api/github/auth/status", (req, res) => {
    const resolved = resolveGithubTokenForRequest(req);
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const oauthSession = getGithubSession(sid);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      oauthConfigured: isGithubOAuthConfigured(),
      envTokenConfigured: Boolean(resolveGithubTokenFromEnv()),
      connected: Boolean(resolved.token),
      source: resolved.source,
      login: oauthSession?.login || null,
    });
  });

  app.post("/api/github/auth/logout", (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ ok: false, error: "Origin permintaan tidak diizinkan." });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteGithubSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_OAUTH_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  // Periodic cleanup of expired OTP challenges
  setInterval(() => {
    const now = Date.now();
    for (const [key, rec] of otpChallenges.entries()) {
      if (now > rec.expiresAt + 60_000) {
        otpChallenges.delete(key);
      }
    }
    if (usedNonces.size > 5000) {
      usedNonces.clear();
    }
  }, 5 * 60 * 1000).unref();

  // 1. Device Telemetry Enrichment Endpoint (returns client IP & server timestamp)
  app.get("/api/device/info", (req, res) => {
    res.json({
      ipAddress: extractClientIp(req),
      userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"].slice(0, 280) : "",
      serverTime: new Date().toISOString(),
    });
  });

  // 1b. Authenticated Cross-Device Real-Time Sync Hub (SSE + Snapshot + Upsert/Delete)
  app.get("/api/realtime/stream", async (req, res) => {
    const queryToken = typeof req.query.token === "string" ? req.query.token : "";
    const verified =
      (await verifyFirebaseBearerToken(req)) ||
      (queryToken ? await verifyFirebaseIdTokenString(queryToken) : null);

    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase diperlukan untuk stream real-time." });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    const clientEntry: SseClientEntry = {
      res,
      uid: verified.uid,
      email: verified.email,
      isAdmin: verified.isAdmin,
    };
    sseClients.add(clientEntry);

    const visibleUsers = verified.isAdmin
      ? collectAllKnownHubUsers()
      : Array.from(realtimeUsers.values())
          .filter(
            (u) =>
              u?.uid === verified.uid ||
              (verified.email && normalizeEmail(u?.email) === verified.email)
          )
          .map((u) => stripRealtimeUserSecrets(u));

    const initialSnapshot = {
      users: visibleUsers,
      devices: verified.isAdmin ? Array.from(realtimeDevices.values()) : [],
      accessRequests: verified.isAdmin ? recentAccessRequests : [],
      auditLogs: verified.isAdmin ? auditLogs.slice(0, 300) : [],
      accessResetAt: activeAccessResetFloorIso,
      serverTime: new Date().toISOString(),
    };
    res.write(`event: snapshot\ndata: ${JSON.stringify(initialSnapshot)}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(clientEntry);
      }
    }, 20_000);

    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(clientEntry);
    });
  });

  app.get("/api/realtime/snapshot", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat mengakses daftar seluruh pengguna." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      users: collectAllKnownHubUsers(),
      devices: Array.from(realtimeDevices.values()),
      accessRequests: recentAccessRequests,
      auditLogs: auditLogs.slice(0, 300),
      accessResetAt: activeAccessResetFloorIso,
      connectedListeners: sseClients.size,
      serverTime: new Date().toISOString(),
    });
  });

  app.get("/api/realtime/user", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const reqEmail = normalizeEmail(req.query.email);
    const reqUid = clampField(req.query.uid, 128);
    if (
      !verified.isAdmin &&
      ((reqUid && reqUid !== verified.uid) || (reqEmail && verified.email && reqEmail !== verified.email))
    ) {
      res.status(403).json({ ok: false, error: "Akses profil pengguna lain ditolak." });
      return;
    }

    const email = verified.isAdmin ? reqEmail || verified.email : verified.email;
    const uid = verified.isAdmin ? reqUid || verified.uid : verified.uid;

    let found: Record<string, any> | null = null;
    if (uid && realtimeUsers.has(uid)) {
      found = realtimeUsers.get(uid) || null;
    }
    if (!found && email) {
      for (const u of realtimeUsers.values()) {
        if (normalizeEmail(u.email) === email) {
          found = u;
          break;
        }
      }
    }
    res.json({
      ok: true,
      user: stripRealtimeUserSecrets(found),
      accessResetAt: activeAccessResetFloorIso,
    });
  });

  app.post("/api/realtime/sync-user", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }

    const body = parseJsonBodySafe(req.body);
    const requestedUid = clampField(body.uid || body.id, 128);
    const requestedEmail = normalizeEmail(body.email);

    if (!verified.isAdmin) {
      if (
        (requestedUid && requestedUid !== verified.uid) ||
        (requestedEmail && verified.email && requestedEmail !== verified.email)
      ) {
        res.status(403).json({ ok: false, error: "Tidak diizinkan menyinkronkan profil pengguna lain." });
        return;
      }
    }

    const effectiveBody = verified.isAdmin
      ? body
      : {
          ...body,
          uid: verified.uid,
          id: verified.uid,
          email: verified.email || requestedEmail,
        };

    // Snapshot existing user before mutation to detect new registrations or access requests
    const lookupEmail = normalizeEmail(effectiveBody.email || requestedEmail);
    const lookupUid = clampField(effectiveBody.uid || effectiveBody.id || "", 128);
    let prevBeforeSync: Record<string, any> | null = lookupUid ? realtimeUsers.get(lookupUid) || null : null;
    if (!prevBeforeSync && lookupEmail) {
      for (const existingVal of realtimeUsers.values()) {
        if (normalizeEmail(existingVal.email) === lookupEmail) {
          prevBeforeSync = existingVal;
          break;
        }
      }
    }

    // Reconcile cold/restarted hub state with authoritative Cloud Firestore doc for non-admin self-sync
    let authoritativeFsDoc: Record<string, any> | null = null;
    if (!verified.isAdmin) {
      const existingHub = realtimeUsers.get(verified.uid);
      if (
        !existingHub ||
        (effectiveBody.statusPersetujuan && effectiveBody.statusPersetujuan !== existingHub.statusPersetujuan) ||
        effectiveBody.peran === "ADMIN"
      ) {
        authoritativeFsDoc = await fetchAuthoritativeUserDocFromFirestore(verified.uid, verified.idToken);
      }
    }

    const sanitized = sanitizeRealtimeUser(
      effectiveBody,
      verified.isAdmin,
      verified.isMainAdmin,
      authoritativeFsDoc
    );
    if (!sanitized) {
      res.status(400).json({ ok: false, error: "Data pengguna tidak valid." });
      return;
    }
    invalidateAdminVerificationCacheForUid(sanitized.uid);
    // Remove duplicate keys with same email so a Google Firebase UID replaces legacy custom_user_* or sheet_user_* cleanly
    const targetEmail = normalizeEmail(sanitized.email);
    const isRealFirebaseUid =
      !sanitized.uid.startsWith("custom_user_") && !sanitized.uid.startsWith("sheet_user_");
    for (const [existingKey, existingVal] of realtimeUsers.entries()) {
      if (existingKey !== sanitized.uid && normalizeEmail(existingVal.email) === targetEmail) {
        if (
          isRealFirebaseUid ||
          existingKey.startsWith("custom_user_") ||
          existingKey.startsWith("sheet_user_")
        ) {
          realtimeUsers.delete(existingKey);
        }
      }
    }
    realtimeUsers.set(sanitized.uid, sanitized);
    if (targetEmail) {
      deletedAccountTombstones.delete(targetEmail);
    }
    const updatedLinkedDevices: Record<string, any>[] = [];
    for (const [devId, dev] of realtimeDevices.entries()) {
      const devEm = normalizeEmail(dev?.userEmail);
      if ((targetEmail && devEm === targetEmail) || (sanitized.uid && dev?.userUid === sanitized.uid)) {
        const nextDev = {
          ...dev,
          userEmail: targetEmail || dev.userEmail,
          userUid: sanitized.uid || dev.userUid,
          peran: sanitized.peran,
          statusPersetujuan: sanitized.statusPersetujuan,
        };
        realtimeDevices.set(devId, nextDev);
        updatedLinkedDevices.push(nextDev);
      }
    }
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("user_upsert", sanitized);
    updatedLinkedDevices.forEach((dev) => {
      broadcastRealtimeEvent("device_upsert", dev);
    });
    resolveAccessRequestNotification(sanitized.uid, sanitized.email);

    // Server-isolated audit capture for tenant registration & admin access/control changes
    const actor = resolveVerifiedActorInfo(verified);
    if (!prevBeforeSync) {
      recordServerAuditLog({
        category: "pendaftaran",
        actionLabel: "Pendaftaran Tenant Baru",
        actorUid: verified.isAdmin ? actor.actorUid : sanitized.uid,
        actorName: verified.isAdmin ? actor.actorName : sanitized.namaLengkap || sanitized.email,
        actorEmail: verified.isAdmin ? actor.actorEmail : sanitized.email,
        actorRole: verified.isAdmin ? actor.actorRole : "SYSTEM",
        targetUid: sanitized.uid,
        targetEmail: sanitized.email,
        targetName: sanitized.namaLengkap || sanitized.email,
        targetSppg: sanitized.namaSPPG || "-",
        summary: `Tenant baru terdaftar (${sanitized.sumber || "Login Google"}) dengan status awal "${sanitized.statusPersetujuan}".`,
        changes: [
          { field: "Status Akses", before: "Belum Terdaftar", after: String(sanitized.statusPersetujuan || "aktif") },
          { field: "Peran", before: "—", after: String(sanitized.peran || "USER") },
        ],
      });
    } else if (verified.isAdmin) {
      const prevSt = String(prevBeforeSync.statusPersetujuan || "menunggu").toLowerCase();
      const nextSt = String(sanitized.statusPersetujuan || "menunggu").toLowerCase();
      const prevPeran = String(prevBeforeSync.peran || "USER");
      const nextPeran = String(sanitized.peran || "USER");
      const prevMulai = String(prevBeforeSync.mulaiPada || "");
      const nextMulai = String(sanitized.mulaiPada || "");
      const prevBerakhir = String(prevBeforeSync.berakhirPada || "");
      const nextBerakhir = String(sanitized.berakhirPada || "");
      const prevKuota = Number(prevBeforeSync.kuotaPerangkat || 0);
      const nextKuota = Number(sanitized.kuotaPerangkat || 0);
      const prevKontrol = String(prevBeforeSync.kontrolAkses || "standar");
      const nextKontrol = String(sanitized.kontrolAkses || "standar");
      const prevKet = String(prevBeforeSync.keterangan || "");
      const nextKet = String(sanitized.keterangan || "");

      const diffs: AuditChangeDetail[] = [];
      if (prevSt !== nextSt) {
        diffs.push({ field: "Status Akses", before: prevSt, after: nextSt });
      }
      if (prevPeran !== nextPeran) {
        diffs.push({ field: "Peran", before: prevPeran, after: nextPeran });
      }
      if (prevMulai !== nextMulai) {
        diffs.push({ field: "Tanggal Mulai", before: prevMulai || "Segera", after: nextMulai || "Segera" });
      }
      if (prevBerakhir !== nextBerakhir) {
        diffs.push({
          field: "Masa Aktif Berakhir",
          before: prevBerakhir || "Tanpa Batas",
          after: nextBerakhir || "Tanpa Batas",
        });
      }
      if (prevKuota !== nextKuota) {
        diffs.push({
          field: "Kuota Perangkat",
          before: prevKuota > 0 ? `${prevKuota} perangkat` : "Tanpa Batas",
          after: nextKuota > 0 ? `${nextKuota} perangkat` : "Tanpa Batas",
        });
      }
      if (prevKontrol !== nextKontrol) {
        diffs.push({ field: "Kontrol Akses", before: prevKontrol, after: nextKontrol });
      }
      if (prevKet !== nextKet) {
        diffs.push({ field: "Keterangan", before: prevKet || "—", after: nextKet || "—" });
      }

      if (diffs.length > 0) {
        const todayIso = getTodayIsoLocal();
        const suspMode = String(sanitized.suspensionMode || "").toLowerCase();
        const lowerKet = nextKet.toLowerCase();
        let category: AuditCategory = "kuota_kontrol";
        let actionLabel = "Perubahan Kuota & Kontrol";
        let summary = `Admin memperbarui kontrol/pengaturan akses untuk ${sanitized.email}.`;

        if (prevSt !== "diblokir" && nextSt === "diblokir") {
          const isTempSuspension =
            suspMode === "penangguhan" ||
            lowerKet.includes("sementara") ||
            lowerKet.includes("tangguh");
          if (isTempSuspension) {
            category = "penangguhan";
            actionLabel = "Penangguhan Akses Sementara";
            summary = `Akses dashboard ${sanitized.email} ditangguhkan sementara oleh Admin.`;
          } else {
            category = "pemblokiran";
            actionLabel = "Pemblokiran Akun Pengguna";
            summary = `Akun ${sanitized.email} diblokir oleh Admin (${nextKet || "Pelanggaran / Nonaktif"}).`;
          }
        } else if (prevSt !== "menunggu" && nextSt === "menunggu") {
          category = "penangguhan";
          actionLabel = "Penangguhan ke Daftar Tunggu";
          summary = `Akses ${sanitized.email} ditangguhkan dan dikembalikan ke Daftar Tunggu ACC.`;
        } else if (prevSt !== "aktif" && nextSt === "aktif") {
          category = "acc";
          actionLabel =
            prevSt === "diblokir" ? "Pengaktifan Kembali / ACC Akses" : "ACC Persetujuan Akses";
          summary =
            prevSt === "diblokir"
              ? `Akses ${sanitized.email} diaktifkan kembali (ACC) oleh Admin.`
              : `Pengajuan akses ${sanitized.email} disetujui (ACC) oleh Admin.`;
        } else if (prevPeran !== nextPeran || prevKuota !== nextKuota || prevKontrol !== nextKontrol) {
          category = "kuota_kontrol";
          actionLabel =
            prevPeran !== nextPeran
              ? nextPeran === "ADMIN"
                ? "Promosi Hak Admin & Kontrol"
                : "Pencabutan Hak Admin"
              : "Perubahan Kuota & Kontrol Akses";
          summary =
            prevPeran !== nextPeran
              ? `Peran ${sanitized.email} diubah dari ${prevPeran} menjadi ${nextPeran}.`
              : `Kuota/kontrol akses ${sanitized.email} diperbarui oleh Admin.`;
        } else if (prevBerakhir !== nextBerakhir || prevMulai !== nextMulai) {
          if (
            prevSt === "aktif" &&
            prevBerakhir &&
            todayIso > prevBerakhir &&
            (!nextBerakhir || nextBerakhir >= todayIso)
          ) {
            category = "acc";
            actionLabel = "ACC Perpanjangan Akses Kedaluwarsa";
            summary = `Akses kedaluwarsa ${sanitized.email} diaktifkan kembali hingga ${nextBerakhir || "Tanpa Batas"}.`;
          } else {
            category = "perpanjangan";
            actionLabel = "Perubahan / Perpanjangan Masa Aktif";
            summary = `Masa aktif ${sanitized.email} diperbarui menjadi ${nextBerakhir || "Tanpa Batas"}.`;
          }
        } else {
          category = "kuota_kontrol";
          actionLabel = "Pembaruan Catatan Kontrol";
          summary = `Catatan kontrol akses ${sanitized.email} diperbarui.`;
        }

        recordServerAuditLog({
          category,
          actionLabel,
          ...actor,
          targetUid: sanitized.uid,
          targetEmail: sanitized.email,
          targetName: sanitized.namaLengkap || sanitized.email,
          targetSppg: sanitized.namaSPPG || "-",
          summary,
          changes: diffs,
        });
      }
    }

    scheduleAutoWebhookPush();
    res.json({ ok: true, user: stripRealtimeUserSecrets(sanitized), serverTime: new Date().toISOString() });
  });

  app.post("/api/realtime/delete-user", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat menghapus pengguna." });
      return;
    }

    const body = parseJsonBodySafe(req.body);
    const uid = clampField(body.uid, 128);
    const email = normalizeEmail(body.email);
    if (email && isProtectedMainAdminEmail(email)) {
      res.status(403).json({ ok: false, error: "Akun Administrator Utama tidak dapat dihapus." });
      return;
    }

    let snapshotTarget: Record<string, any> | null = uid ? realtimeUsers.get(uid) || null : null;
    const removedUids: string[] = [];
    for (const [k, u] of realtimeUsers.entries()) {
      if (isProtectedMainAdminEmail(u?.email)) continue;
      if ((uid && (k === uid || u.uid === uid)) || (email && normalizeEmail(u.email) === email)) {
        if (!snapshotTarget) snapshotTarget = u;
        realtimeUsers.delete(k);
        removedUids.push(k);
        invalidateAdminVerificationCacheForUid(u.uid || k);
      }
    }
    if (uid) invalidateAdminVerificationCacheForUid(uid);
    const tombstoneEmail = email || normalizeEmail(snapshotTarget?.email);
    if (tombstoneEmail) {
      cachedSheetUsers.delete(tombstoneEmail);
      deletedAccountTombstones.set(tombstoneEmail, Date.now());
    }

    const removedDeviceIds: string[] = [];
    for (const [devId, dev] of realtimeDevices.entries()) {
      const devEm = normalizeEmail(dev?.userEmail);
      if ((tombstoneEmail && devEm === tombstoneEmail) || (uid && dev?.userUid === uid)) {
        realtimeDevices.delete(devId);
        removedDeviceIds.push(devId);
      }
    }

    const actor = resolveVerifiedActorInfo(verified);
    recordServerAuditLog({
      category: "penghapusan",
      actionLabel: "Penghapusan Akun Pengguna",
      ...actor,
      targetUid: uid || snapshotTarget?.uid || "",
      targetEmail: email || snapshotTarget?.email || "-",
      targetName: snapshotTarget?.namaLengkap || email || uid || "-",
      targetSppg: snapshotTarget?.namaSPPG || "-",
      summary: `Catatan akun ${email || snapshotTarget?.email || uid} dihapus permanen oleh Admin.`,
      changes: [
        {
          field: "Status Akun",
          before: String(snapshotTarget?.statusPersetujuan || "terdaftar"),
          after: "Dihapus Permanen",
        },
      ],
    });

    resolveAccessRequestNotification(uid, email);
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("user_delete", { uid, email, removedUids });
    removedDeviceIds.forEach((deviceId) => {
      broadcastRealtimeEvent("device_delete", { deviceId, email: tombstoneEmail });
    });
    scheduleAutoWebhookPush();
    res.json({ ok: true, removedUids, removedDeviceIds });
  });

  app.post("/api/realtime/revoke-all-users", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isMainAdmin) {
      res.status(403).json({
        ok: false,
        error: "Hanya Administrator Utama yang dapat memutus akses semua pengguna secara massal.",
      });
      return;
    }

    const body = parseJsonBodySafe(req.body);
    const requestedResetAt = clampField(body.accessResetAt, 64);
    const nowMs = Math.max(Date.now(), GLOBAL_ACCESS_RESET_FLOOR_MS + 1000);
    const effectiveResetIso =
      requestedResetAt && parseEpochMs(requestedResetAt) >= GLOBAL_ACCESS_RESET_FLOOR_MS
        ? requestedResetAt
        : new Date(nowMs).toISOString();

    const updatedUsers = applyResetFloorToRealtimeHub(effectiveResetIso, !body.autoMigration);
    recentAccessRequests.length = 0;

    if (updatedUsers.length > 0 || !body.autoMigration) {
      const actor = resolveVerifiedActorInfo(verified);
      const sampleEmails = updatedUsers
        .slice(0, 5)
        .map((u) => normalizeEmail(u.email))
        .filter(Boolean)
        .join(", ");
      recordServerAuditLog({
        category: "aksi_massal",
        actionLabel: body.autoMigration
          ? "Penyesuaian Akses Massal Sistem"
          : "Putuskan Semua Akses Pengguna (Massal)",
        ...actor,
        targetUid: "mass_action",
        targetEmail: `${updatedUsers.length} akun pengguna`,
        targetName: "Aksi Massal Seluruh Tenant",
        targetSppg: sampleEmails || "Semua SPPG Non-Admin Utama",
        summary: `${updatedUsers.length} akun diputus aksesnya secara massal dan dikembalikan ke Daftar Tunggu.`,
        changes: [
          {
            field: "Cakupan Akun",
            before: `${updatedUsers.length} akun aktif/admin`,
            after: "Menunggu ACC Ulang",
          },
          {
            field: "Epoch Reset",
            before: "Sebelumnya",
            after: effectiveResetIso,
          },
        ],
      });
    }

    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("access_reset", { accessResetAt: activeAccessResetFloorIso });
    updatedUsers.forEach((u) => {
      broadcastRealtimeEvent("user_upsert", u);
    });
    for (const dev of realtimeDevices.values()) {
      broadcastRealtimeEvent("device_upsert", dev);
    }
    scheduleAutoWebhookPush();

    res.json({
      ok: true,
      revokedCount: updatedUsers.length,
      accessResetAt: activeAccessResetFloorIso,
      serverTime: new Date().toISOString(),
    });
  });

  app.post("/api/realtime/sync-device", (req, res) => {
    const body = parseJsonBodySafe(req.body);
    const observedIp = extractClientIp(req);
    const sanitized = sanitizeRealtimeDevice(body, observedIp);
    if (!sanitized) {
      res.status(400).json({ ok: false, error: "Data perangkat tidak valid." });
      return;
    }

    const devEmail = normalizeEmail(sanitized.userEmail);
    const devUid = clampField(sanitized.userUid, 128);
    let authUser: Record<string, any> | null = devUid ? realtimeUsers.get(devUid) || null : null;
    if (!authUser && devEmail) {
      for (const candidate of realtimeUsers.values()) {
        if (normalizeEmail(candidate?.email) === devEmail) {
          authUser = candidate;
          break;
        }
      }
    }

    if (devEmail && !authUser) {
      const tombstoneMs = deletedAccountTombstones.get(devEmail);
      if (tombstoneMs && Date.now() - tombstoneMs < 24 * 60 * 60 * 1000) {
        realtimeDevices.delete(sanitized.deviceId);
        schedulePersistRealtimeCache();
        broadcastRealtimeEvent("device_delete", { deviceId: sanitized.deviceId, email: devEmail });
        res.json({
          ok: true,
          deletedByAdmin: true,
          device: null,
          authoritativeUser: null,
          serverTime: new Date().toISOString(),
        });
        return;
      }
    }

    if (authUser) {
      sanitized.statusPersetujuan = isProtectedMainAdminEmail(devEmail)
        ? "aktif"
        : authUser.statusPersetujuan || sanitized.statusPersetujuan || "aktif";
      sanitized.peran = isProtectedMainAdminEmail(devEmail)
        ? "ADMIN"
        : authUser.peran || sanitized.peran || "USER";
      if (!sanitized.namaSPPG && authUser.namaSPPG) {
        sanitized.namaSPPG = clampField(authUser.namaSPPG, 160);
      }
    }

    realtimeDevices.set(sanitized.deviceId, sanitized);
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("device_upsert", sanitized);
    res.json({
      ok: true,
      device: sanitized,
      authoritativeUser: stripRealtimeUserSecrets(authUser),
      serverTime: new Date().toISOString(),
    });
  });

  app.post("/api/realtime/delete-device", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat menghapus perangkat." });
      return;
    }
    const body = parseJsonBodySafe(req.body);
    const deviceId = clampField(body.deviceId, 64);
    if (deviceId) {
      realtimeDevices.delete(deviceId);
      schedulePersistRealtimeCache();
      broadcastRealtimeEvent("device_delete", { deviceId });
    }
    res.json({ ok: true, deviceId });
  });

  // 1c. Google Sheets Bidirectional User Sync Config, Apps Script Webhook & Live Lookup Routes
  app.get("/api/realtime/sheet-config", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const safeCfg = verified.isAdmin
      ? sheetSyncConfig
      : sheetSyncConfig
      ? {
          spreadsheetId: sheetSyncConfig.spreadsheetId,
          gid: sheetSyncConfig.gid,
          sheetTitle: sheetSyncConfig.sheetTitle,
          spreadsheetTitle: sheetSyncConfig.spreadsheetTitle,
          updatedAt: sheetSyncConfig.updatedAt,
        }
      : null;
    res.json({
      ok: true,
      config: safeCfg,
      cachedSheetUsersCount: verified.isAdmin ? cachedSheetUsers.size : 0,
      serverTime: new Date().toISOString(),
    });
  });

  app.post("/api/realtime/sheet-config", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat mengubah konfigurasi Spreadsheet." });
      return;
    }

    const body = parseJsonBodySafe(req.body);
    const spreadsheetId = clampField(body.spreadsheetId ?? sheetSyncConfig?.spreadsheetId ?? "", 128);
    const webhookUrl = clampField(body.webhookUrl ?? sheetSyncConfig?.webhookUrl ?? "", 512);

    if (spreadsheetId && !/^[a-zA-Z0-9_-]+$/.test(spreadsheetId)) {
      res.status(400).json({ ok: false, error: "ID Google Spreadsheet tidak valid." });
      return;
    }
    if (webhookUrl && !isValidAppsScriptWebhookUrl(webhookUrl)) {
      res.status(400).json({
        ok: false,
        error: "URL Apps Script Webhook harus diawali https://script.google.com/macros/s/...",
      });
      return;
    }
    if (!spreadsheetId && !webhookUrl) {
      res.status(400).json({
        ok: false,
        error: "Masukkan tautan Google Spreadsheet atau URL Apps Script Webhook terlebih dahulu.",
      });
      return;
    }

    sheetSyncConfig = {
      sheetUrl:
        clampField(body.sheetUrl ?? sheetSyncConfig?.sheetUrl ?? "", 512) ||
        (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : ""),
      spreadsheetId,
      gid: clampField(body.gid ?? sheetSyncConfig?.gid ?? "", 40),
      sheetTitle: clampField(body.sheetTitle ?? sheetSyncConfig?.sheetTitle ?? "", 120),
      spreadsheetTitle: clampField(body.spreadsheetTitle ?? sheetSyncConfig?.spreadsheetTitle ?? "", 200),
      webhookUrl,
      autoWebhookEnabled:
        typeof body.autoWebhookEnabled === "boolean"
          ? body.autoWebhookEnabled
          : Boolean(sheetSyncConfig?.autoWebhookEnabled),
      lastWebhookPushAt:
        clampField(body.lastWebhookPushAt ?? sheetSyncConfig?.lastWebhookPushAt ?? "", 64) || undefined,
      lastWebhookStatus:
        clampField(body.lastWebhookStatus ?? sheetSyncConfig?.lastWebhookStatus ?? "", 160) || undefined,
      updatedAt: new Date().toISOString(),
      updatedBy: verified.email || clampField(body.updatedBy ?? sheetSyncConfig?.updatedBy ?? "", 160) || undefined,
    };
    lastPublicSheetFetchAt = 0; // Force fresh lookup on next login
    schedulePersistRealtimeCache();
    broadcastRealtimeEvent("sheet_config_update", sheetSyncConfig);
    res.json({ ok: true, config: sheetSyncConfig });
  });

  app.post("/api/sheets/webhook-push", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat mengirim data ke Webhook." });
      return;
    }

    const body = parseJsonBodySafe(req.body);
    const targetUrl = clampField(body.webhookUrl || sheetSyncConfig?.webhookUrl || "", 512);
    if (!targetUrl) {
      res.status(400).json({
        ok: false,
        error: "URL Apps Script Webhook belum diatur. Tempel URL Web App Google Apps Script terlebih dahulu.",
      });
      return;
    }

    const incomingUsers = Array.isArray(body.users) ? body.users : [];
    const combinedByEmail = new Map<string, Record<string, any>>();
    for (const u of realtimeUsers.values()) {
      const em = normalizeEmail(u.email);
      if (em) combinedByEmail.set(em, u);
    }
    for (const u of incomingUsers) {
      const em = normalizeEmail(u?.email);
      if (em) {
        combinedByEmail.set(em, { ...(combinedByEmail.get(em) || {}), ...u, email: em });
      }
    }

    const result = await dispatchAppsScriptWebhook(targetUrl, Array.from(combinedByEmail.values()));
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/realtime/sheet-users-cache", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat memperbarui cache pengguna Spreadsheet." });
      return;
    }

    const body = parseJsonBodySafe(req.body);
    const incomingUsers = Array.isArray(body.users) ? body.users : [];
    const normalized: ServerSheetUserRow[] = [];
    for (const item of incomingUsers) {
      const email = normalizeEmail(item?.email);
      if (!isValidEmail(email)) continue;
      normalized.push({
        rowNumber: Number(item?.rowNumber) || 0,
        email,
        namaLengkap: clampField(item?.namaLengkap, 160) || email.split("@")[0] || "Pengguna SISPERMBG",
        profesi: clampField(item?.profesi, 120) || "Ahli Gizi / Pengelola SPPG",
        namaSPPG: clampField(item?.namaSPPG, 160),
        noHp: clampField(item?.noHp, 40),
        peran: String(item?.peran || "").toUpperCase() === "ADMIN" ? "ADMIN" : "USER",
        statusPersetujuan: normalizeServerSheetStatus(item?.statusPersetujuan),
        mulaiPada: normalizeDateCell(String(item?.mulaiPada ?? "")),
        berakhirPada: normalizeDateCell(String(item?.berakhirPada ?? "")),
        keterangan: clampField(item?.keterangan, 300),
        loginPertama: clampField(item?.loginPertama, 64),
        loginTerakhir: clampField(item?.loginTerakhir, 64),
        loginCount: Number(item?.loginCount) > 0 ? Math.floor(Number(item.loginCount)) : 1,
        sumber: clampField(item?.sumber, 64) || "Spreadsheet",
      });
    }
    if (normalized.length > 0) {
      const mergeStats = mergeSheetUsersIntoRealtimeHub(normalized);
      if (mergeStats.createdCount > 0 || mergeStats.updatedCount > 0) {
        const actor = resolveVerifiedActorInfo(verified);
        recordServerAuditLog({
          category: "aksi_massal",
          actionLabel: "Impor / Sinkronisasi Massal Spreadsheet",
          ...actor,
          targetUid: "sheet_sync",
          targetEmail: `${normalized.length} baris spreadsheet`,
          targetName: "Database Google Sheets",
          targetSppg: mergeStats.impactedEmails.slice(0, 4).join(", ") || "-",
          summary: `Sinkronisasi massal Spreadsheet memproses ${normalized.length} baris (${mergeStats.createdCount} baru, ${mergeStats.updatedCount} diperbarui).`,
          changes: [
            { field: "Akun Baru", before: "0", after: String(mergeStats.createdCount) },
            { field: "Akun Diperbarui", before: "0", after: String(mergeStats.updatedCount) },
          ],
        });
      }
    }
    res.json({ ok: true, cachedCount: normalized.length, totalCached: cachedSheetUsers.size });
  });

  app.get("/api/sheets/read-public", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin utama yang dapat membaca daftar Spreadsheet publik." });
      return;
    }

    res.setHeader("Cache-Control", "no-store");
    const spreadsheetId = clampField(req.query.spreadsheetId, 128) || sheetSyncConfig?.spreadsheetId || "";
    const gid = clampField(req.query.gid, 40) || sheetSyncConfig?.gid || "";
    const sheetTitle = clampField(req.query.sheetTitle, 120) || sheetSyncConfig?.sheetTitle || "";

    if (!spreadsheetId) {
      res.status(400).json({ ok: false, error: "Link Google Spreadsheet belum dikonfigurasi." });
      return;
    }

    const result = await fetchPublicGoogleSheetUsers({ spreadsheetId, gid, sheetTitle });
    if (
      result.ok &&
      result.mergeStats &&
      (result.mergeStats.createdCount > 0 || result.mergeStats.updatedCount > 0)
    ) {
      const actor = resolveVerifiedActorInfo(verified);
      recordServerAuditLog({
        category: "aksi_massal",
        actionLabel: "Sinkronisasi Publik Google Spreadsheet",
        ...actor,
        targetUid: "sheet_public_read",
        targetEmail: `${result.users.length} baris`,
        targetName: "Google Sheets Publik",
        targetSppg: result.mergeStats.impactedEmails.slice(0, 4).join(", ") || "-",
        summary: `Pembacaan Spreadsheet publik memperbarui data pengguna (${result.mergeStats.createdCount} baru, ${result.mergeStats.updatedCount} diperbarui).`,
        changes: [
          { field: "Akun Baru", before: "0", after: String(result.mergeStats.createdCount) },
          { field: "Akun Diperbarui", before: "0", after: String(result.mergeStats.updatedCount) },
        ],
      });
    }
    res.json({
      ok: result.ok,
      users: result.users,
      requiresOAuth: result.requiresOAuth,
      error: result.error,
      rowCount: result.users.length,
      serverTime: new Date().toISOString(),
    });
  });

  app.get("/api/sheets/lookup-email", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, found: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }

    res.setHeader("Cache-Control", "no-store");
    const requestedEmail = normalizeEmail(req.query.email);
    const email = verified.isAdmin ? requestedEmail || verified.email : verified.email;
    if (!verified.isAdmin && requestedEmail && requestedEmail !== verified.email) {
      res.status(403).json({ ok: false, found: false, error: "Akses ditolak untuk email pengguna lain." });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ ok: false, found: false, error: "Email tidak valid." });
      return;
    }

    // Only auto-refresh public Google Sheet if it was explicitly updated AFTER the active access reset floor
    const sheetUpdatedMs = parseEpochMs(sheetSyncConfig?.updatedAt);
    const sheetAllowedAfterReset = sheetUpdatedMs >= activeAccessResetFloorMs;
    if (
      sheetSyncConfig?.spreadsheetId &&
      sheetAllowedAfterReset &&
      Date.now() - lastPublicSheetFetchAt > 15_000
    ) {
      await fetchPublicGoogleSheetUsers({
        spreadsheetId: sheetSyncConfig.spreadsheetId,
        gid: sheetSyncConfig.gid,
        sheetTitle: sheetSyncConfig.sheetTitle,
      }).catch(() => {});
    }

    const rawMatch = sheetAllowedAfterReset ? cachedSheetUsers.get(email) || null : null;
    const match =
      rawMatch && parseEpochMs((rawMatch as any).approvedAt) >= activeAccessResetFloorMs ? rawMatch : null;
    res.json({
      ok: true,
      found: Boolean(match),
      sheetUser: match,
      hasLinkedSpreadsheet: Boolean(sheetSyncConfig?.spreadsheetId),
    });
  });

  // 2. Send 6-Digit Email Verification Code on Registration
  app.post("/api/auth/send-verification-code", async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const namaLengkap = typeof req.body?.namaLengkap === "string" ? req.body.namaLengkap.trim().slice(0, 140) : "";
      const namaSPPG = typeof req.body?.namaSPPG === "string" ? req.body.namaSPPG.trim().slice(0, 140) : "";
      const uid =
        typeof req.body?.uid === "string" && req.body.uid.trim()
          ? req.body.uid.trim().slice(0, 128)
          : `custom_user_${email.replace(/[@.]/g, "_")}`;

      if (!isValidEmail(email)) {
        res.status(400).json({ ok: false, error: "Format alamat email tidak valid." });
        return;
      }

      const existing = otpChallenges.get(email);
      const now = Date.now();
      if (existing && !existing.used && now - existing.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
        const retryAfter = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000);
        res.status(429).json({
          ok: false,
          error: `Mohon tunggu ${retryAfter} detik sebelum meminta kirim ulang kode verifikasi.`,
          retryAfterSeconds: retryAfter,
        });
        return;
      }

      const code = String(crypto.randomInt(100000, 1000000));
      const nonce = crypto.randomBytes(10).toString("hex");
      const expiresAt = now + OTP_TTL_MS;
      const codeHash = hashOtpCode(email, code, nonce);

      const record: OtpChallengeRecord = {
        email,
        uid,
        nonce,
        codeHash,
        expiresAt,
        attempts: 0,
        used: false,
        lastSentAt: now,
      };
      otpChallenges.set(email, record);

      const verificationToken = signVerificationToken({
        email,
        uid,
        nonce,
        codeHash,
        expiresAt,
      });

      const emailResult = await sendVerificationEmail({
        email,
        namaLengkap,
        namaSPPG,
        code,
      });

      if (emailResult.delivered) {
        res.json({
          ok: true,
          deliveryMode: "email",
          provider: emailResult.provider,
          recipientEmail: email,
          verificationToken,
          expiresAt,
          expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
          message: `Kode verifikasi 6 digit telah dikirim otomatis ke email ${email}. Silakan cek Kotak Masuk atau folder Spam.`,
        });
        return;
      }

      // When SMTP/Resend secrets are not yet configured in environment, deliver in-app email preview so verification still completes end-to-end
      res.json({
        ok: true,
        deliveryMode: "preview",
        provider: "preview",
        recipientEmail: email,
        verificationToken,
        expiresAt,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        emailSubject: `[SISPERMBG] Kode Verifikasi Pendaftaran Anda: ${code}`,
        previewCode: code,
        smtpWarning: emailResult.errorDetail || null,
        message: `Kode verifikasi 6 digit untuk ${email} telah dibuat otomatis. Masukkan kode pada pratinjau email di bawah untuk mengaktifkan akun.`,
      });
    } catch (err: any) {
      console.error("[OTP Send Error]:", err);
      res.status(500).json({
        ok: false,
        error: "Terjadi kesalahan saat mengirim kode verifikasi email. Silakan coba lagi.",
      });
    }
  });

  // 3. Validate 6-Digit Verification Code
  app.post("/api/auth/verify-code", (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const rawCode = typeof req.body?.code === "string" ? req.body.code.replace(/\D/g, "").trim() : "";
      const verificationToken = typeof req.body?.verificationToken === "string" ? req.body.verificationToken.trim() : "";

      if (!isValidEmail(email)) {
        res.status(400).json({ ok: false, error: "Alamat email tidak valid." });
        return;
      }
      if (!/^\d{6}$/.test(rawCode)) {
        res.status(400).json({ ok: false, error: "Kode verifikasi harus terdiri dari 6 digit angka." });
        return;
      }

      const tokenData = verifyAndDecodeToken(verificationToken);
      const memRecord = otpChallenges.get(email);

      const challenge = tokenData && tokenData.email === email
        ? {
            email: tokenData.email,
            uid: tokenData.uid,
            nonce: tokenData.nonce,
            codeHash: tokenData.codeHash,
            expiresAt: tokenData.expiresAt,
          }
        : memRecord
        ? {
            email: memRecord.email,
            uid: memRecord.uid,
            nonce: memRecord.nonce,
            codeHash: memRecord.codeHash,
            expiresAt: memRecord.expiresAt,
          }
        : null;

      if (!challenge) {
        res.status(400).json({
          ok: false,
          error: "Sesi kode verifikasi tidak ditemukan atau tidak valid. Silakan kirim ulang kode baru.",
        });
        return;
      }

      if (usedNonces.has(challenge.nonce) || (memRecord && memRecord.nonce === challenge.nonce && memRecord.used)) {
        res.status(400).json({
          ok: false,
          error: "Kode verifikasi ini sudah digunakan. Silakan masuk menggunakan akun Anda.",
        });
        return;
      }

      if (Date.now() > challenge.expiresAt) {
        res.status(400).json({
          ok: false,
          error: "Kode verifikasi telah kedaluwarsa (lebih dari 10 menit). Silakan klik Kirim Ulang Kode.",
        });
        return;
      }

      if (memRecord && memRecord.nonce === challenge.nonce && memRecord.attempts >= OTP_MAX_ATTEMPTS) {
        res.status(429).json({
          ok: false,
          error: "Batas percobaan kode verifikasi tercapai (5 kali). Silakan minta kode verifikasi baru.",
        });
        return;
      }

      const expectedHash = hashOtpCode(email, rawCode, challenge.nonce);
      const expectedBuf = Buffer.from(expectedHash, "hex");
      const actualBuf = Buffer.from(challenge.codeHash, "hex");
      const isMatch =
        expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

      if (!isMatch) {
        let remaining = OTP_MAX_ATTEMPTS - 1;
        if (memRecord && memRecord.nonce === challenge.nonce) {
          memRecord.attempts += 1;
          remaining = Math.max(0, OTP_MAX_ATTEMPTS - memRecord.attempts);
        }
        res.status(400).json({
          ok: false,
          error:
            remaining > 0
              ? `Kode verifikasi tidak sesuai. Sisa percobaan: ${remaining} kali.`
              : "Kode verifikasi salah dan batas percobaan habis. Silakan kirim ulang kode baru.",
        });
        return;
      }

      // Mark OTP challenge as used so it cannot be replayed
      usedNonces.add(challenge.nonce);
      if (memRecord && memRecord.nonce === challenge.nonce) {
        memRecord.used = true;
      }

      res.json({
        ok: true,
        verified: true,
        email: challenge.email,
        uid: challenge.uid,
        verifiedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error("[OTP Verify Error]:", err);
      res.status(500).json({
        ok: false,
        error: "Terjadi kesalahan saat memvalidasi kode verifikasi.",
      });
    }
  });

  // 2. Authenticated Per-User & Admin-All Workspace Backup Relay Endpoints
  app.post("/api/backup/user", async (req, res) => {
    try {
      const body = parseJsonBodySafe(req.body);
      const verified =
        (await verifyFirebaseBearerToken(req)) ||
        (typeof body.idToken === "string" && body.idToken.trim()
          ? await verifyFirebaseIdTokenString(body.idToken.trim())
          : null);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }

      const requestedUid = clampField(body.uid || verified.uid, 140);
      if (!requestedUid || !/^[a-zA-Z0-9_.:@-]{1,140}$/.test(requestedUid)) {
        res.status(400).json({ ok: false, error: "UID pengguna tidak valid." });
        return;
      }

      if (requestedUid !== verified.uid && !verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Akses ditolak untuk UID pengguna lain." });
        return;
      }

      const existing = userWorkspaceBackups.get(requestedUid);
      const isPartitionedPayload =
        body.partitionedMode === true && Array.isArray(body.partitions);
      const rawWorkspace = body.workspace;
      const rawPatchEntries =
        body.patchEntries && typeof body.patchEntries === "object" && !Array.isArray(body.patchEntries)
          ? (body.patchEntries as Record<string, any>)
          : null;

      if (
        !isPartitionedPayload &&
        (!rawWorkspace || typeof rawWorkspace !== "object" || Array.isArray(rawWorkspace)) &&
        !rawPatchEntries
      ) {
        res.status(400).json({ ok: false, error: "Payload workspace tidak valid." });
        return;
      }

      const serverSavedAtMs = Date.now();
      const finalEmail =
        requestedUid === verified.uid && !verified.isAdmin
          ? verified.email || existing?.email || ""
          : normalizeEmail(body.email) || existing?.email || (requestedUid === verified.uid ? verified.email : "");

      let cleanedWorkspace: Record<string, any>;
      let partitionSyncRes: ReturnType<typeof syncUserPartitionIndex>;

      if (isPartitionedPayload) {
        const incomingParts = normalizeIncomingPartitions(body.partitions);
        const deletedIds = Array.isArray(body.deletedPartitionIds)
          ? body.deletedPartitionIds.map((id: unknown) => clampField(id, 120)).filter(Boolean)
          : [];
        const expectedIds = Array.isArray(body.expectedPartitionIds)
          ? body.expectedPartitionIds.map((id: unknown) => clampField(id, 120)).filter(Boolean)
          : null;

        // Seed existing legacy workspace into partition map once if partition map is empty
        if (!userPartitionMaps.has(requestedUid) && existing?.workspace) {
          syncUserPartitionIndex(
            requestedUid,
            extractWorkspacePartitions(existing.workspace),
            { replaceAll: true }
          );
        }

        partitionSyncRes = syncUserPartitionIndex(requestedUid, incomingParts, {
          deletedPartitionIds: deletedIds,
          expectedPartitionIds: expectedIds,
          replaceAll: false,
        });

        const reassembled = reassembleWorkspaceFromPartitions(
          Array.from(partitionSyncRes.partMap.values())
        );
        cleanedWorkspace = {
          ...(existing?.workspace || {}),
          ...reassembled,
          schemaVersion: Number(body.schemaVersion || existing?.workspace?.schemaVersion || 3),
          uid: requestedUid,
          email: finalEmail,
          updatedAtMs: serverSavedAtMs,
        };
      } else {
        const workspace: Record<string, any> =
          rawWorkspace && typeof rawWorkspace === "object" && !Array.isArray(rawWorkspace)
            ? rawWorkspace
            : {
                ...(existing?.workspace || {}),
                ...rawPatchEntries,
                schemaVersion: Number(existing?.workspace?.schemaVersion || body.schemaVersion || 3),
              };

        cleanedWorkspace = {
          ...workspace,
          uid: requestedUid,
          email: finalEmail,
          updatedAtMs: serverSavedAtMs,
        };
        if (!workspace.dirtyAtMs) {
          delete cleanedWorkspace.dirtyAtMs;
        }

        const extractedParts = extractWorkspacePartitions(cleanedWorkspace);
        partitionSyncRes = syncUserPartitionIndex(requestedUid, extractedParts, {
          replaceAll: true,
        });
      }

      const record: ServerStoredUserBackup = {
        uid: requestedUid,
        email: finalEmail,
        namaLengkap: clampField(body.namaLengkap ?? existing?.namaLengkap ?? "", 160),
        namaSPPG: clampField(body.namaSPPG ?? existing?.namaSPPG ?? "", 160),
        updatedAtMs: serverSavedAtMs,
        updatedAtIso: new Date(serverSavedAtMs).toISOString(),
        workspace: cleanedWorkspace,
      };

      userWorkspaceBackups.set(requestedUid, record);
      setImmediate(() => {
        persistUserPartitionsToDisk(
          record,
          partitionSyncRes.partMap,
          partitionSyncRes.hashes,
          partitionSyncRes.changedPartitions,
          partitionSyncRes.deletedPartitions
        );
      });
      schedulePersistUserBackups();

      const isQuotaFailover = Boolean(body.isQuotaFailover);
      const isLocalStorageFull = Boolean(body.isLocalStorageFull);
      const isAnyFailover = isQuotaFailover || isLocalStorageFull;
      const failoverReasonLabel = isLocalStorageFull
        ? "local_storage_full"
        : isQuotaFailover
          ? "api_quota_limit"
          : backupDbConfig.alwaysMirrorOnWrite
            ? "mirror"
            : "";

      if (isAnyFailover) {
        lastBackupFailoverAtIso = record.updatedAtIso;
      }

      // Non-blocking legacy config hydration so Neon & Supabase writes start immediately
      void hydrateBackupDbConfigFromFirestore(verified.idToken).catch(() => {});

      // Automatic Primary Cloud Mirror: Neon PostgreSQL + Supabase (run in parallel, delta-only after initial catch-up)
      const sbServerReady = isSupabaseServerConfigured();
      const neonServerReady = isNeonConfigured();
      const mirrorParts = Array.from(partitionSyncRes.partMap.values());
      const changedParts = partitionSyncRes.changedPartitions || [];
      const mirrorDeletes = Array.from(partitionSyncRes.deletedPartitions || [])
        .map((d) => (typeof d === "string" ? d : d?.partitionId || ""))
        .filter(Boolean);
      const forceFull = Boolean(body.forceFullMirror);
      const neonNeedsFullCatchup = forceFull || !serverUserNeonFullSynced.get(requestedUid);
      const supabaseNeedsFullCatchup = forceFull || !serverUserSupabaseFullSynced.get(requestedUid);

      const neonPartsToSend = neonNeedsFullCatchup ? mirrorParts : changedParts;
      const supabasePartsToSend = supabaseNeedsFullCatchup ? mirrorParts : changedParts;

      const neonShouldWrite =
        neonServerReady && (neonPartsToSend.length > 0 || mirrorDeletes.length > 0);
      const supabaseShouldWrite =
        sbServerReady && (supabasePartsToSend.length > 0 || mirrorDeletes.length > 0);

      const neonMirrorTask = neonShouldWrite
        ? syncPartitionsToNeon(
            requestedUid,
            neonPartsToSend
              .slice(0, 200)
              .map((p) => ({
                partitionId: p.partitionId,
                panel: p.panel,
                kind: p.kind,
                dateKey: p.dateKey || null,
                data: p.data ?? {},
                writerId: "server_auto_sync",
              })),
            {
              email: finalEmail,
              displayName: record.namaLengkap || "",
              namaSPPG: record.namaSPPG || "",
              role: verified.isAdmin ? "ADMIN" : "USER",
              deletedPartitionIds: mirrorDeletes,
            }
          )
        : Promise.resolve({
            ok: neonServerReady && !neonNeedsFullCatchup,
            syncedCount: 0,
            projectedRows: 0,
            error: undefined as string | undefined,
          });

      const supabaseMirrorTask = supabaseShouldWrite
        ? pushPartitionsToSupabaseServer(
            requestedUid,
            supabasePartsToSend,
            mirrorDeletes,
            {
              reason: failoverReasonLabel || "server_auto_sync",
              timeoutMs: 12000,
            }
          )
        : Promise.resolve({
            ok: sbServerReady && !supabaseNeedsFullCatchup,
            syncedCount: 0,
            error: undefined as string | undefined,
          });

      const [neonMirrorRes, supabaseMirrorRes] = await Promise.all([
        neonMirrorTask,
        supabaseMirrorTask,
      ]);

      if (neonShouldWrite) {
        serverUserNeonFullSynced.set(requestedUid, Boolean(neonMirrorRes.ok));
      }
      if (supabaseShouldWrite) {
        serverUserSupabaseFullSynced.set(requestedUid, Boolean(supabaseMirrorRes.ok));
      }

      // Storage backends are strictly Neon PostgreSQL and Supabase (GitHub failover disabled)
      const githubReady = false;
      const shouldSyncGithub = false;
      const externalResult: { ok: boolean; provider: BackupDbProvider; error?: string } = {
        ok: false,
        provider: backupDbConfig.provider,
      };

      if (verified.isAdmin && (body.auditAction === "reset" || body.auditAction === "restore")) {
        const actor = resolveVerifiedActorInfo(verified);
        const isReset = body.auditAction === "reset";
        recordServerAuditLog({
          category: "reset_data",
          actionLabel: isReset ? "Reset Data Workspace Pengguna" : "Pemulihan Cadangan Workspace",
          ...actor,
          targetUid: requestedUid,
          targetEmail: finalEmail || requestedUid,
          targetName: record.namaLengkap || finalEmail || requestedUid,
          targetSppg: record.namaSPPG || "-",
          summary: isReset
            ? `Admin mereset data lembar kerja milik ${finalEmail || requestedUid}.`
            : `Admin memulihkan cadangan lembar kerja (${clampField(body.restoreMode || "merge", 24)}) untuk ${finalEmail || requestedUid}.`,
          changes: [
            {
              field: isReset ? "Operasi Reset" : "Mode Pemulihan",
              before: "Data Cloud Sebelumnya",
              after: isReset
                ? "Direset ke Standar Kosong"
                : body.restoreMode === "replace"
                ? "Timpa Cloud (.JSON)"
                : "Gabung Aman (.JSON)",
            },
          ],
        });
      }

      const activeFailoverTarget: "neon" | "supabase" | "server_vault" =
        neonServerReady && neonMirrorRes.ok
          ? "neon"
          : sbServerReady && supabaseMirrorRes.ok
            ? "supabase"
            : "server_vault";

      res.json({
        ok: true,
        uid: requestedUid,
        updatedAtMs: record.updatedAtMs,
        updatedAtIso: record.updatedAtIso,
        provider: backupDbConfig.provider,
        activeFailoverTarget,
        failoverReason: failoverReasonLabel || null,
        githubServerConfigured: githubReady,
        externalConfigured: shouldSyncGithub,
        externalMirrorOk: shouldSyncGithub ? externalResult.ok : false,
        externalMirrorError: externalResult.error || null,
        neonServerConfigured: neonServerReady,
        neonMirrorOk: neonServerReady ? neonMirrorRes.ok : false,
        neonMirrorCount: neonServerReady ? neonMirrorRes.syncedCount : 0,
        neonProjectedRows: neonServerReady ? neonMirrorRes.projectedRows : 0,
        neonMirrorError: neonServerReady ? (neonMirrorRes.error || null) : null,
        supabaseServerConfigured: sbServerReady,
        supabaseMirrorOk: sbServerReady ? supabaseMirrorRes.ok : false,
        supabaseMirrorCount: sbServerReady ? supabaseMirrorRes.syncedCount : 0,
        supabaseMirrorError: sbServerReady ? (supabaseMirrorRes.error || lastSupabaseMirrorError || null) : null,
        autoFailoverOnQuota: backupDbConfig.autoFailoverOnQuota,
        alwaysMirrorOnWrite: Boolean(backupDbConfig.alwaysMirrorOnWrite),
        payloadWarnKb: clampPayloadWarnKb(backupDbConfig.payloadWarnKb),
      });
    } catch (err: any) {
      console.error("[BackupRelay POST Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan cadangan pengguna di server." });
    }
  });

  app.get("/api/backup/user", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      const requestedUid = clampField(req.query.uid || verified.uid, 140) || verified.uid;
      if (requestedUid !== verified.uid && !verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Akses ditolak untuk UID pengguna lain." });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      let found = userWorkspaceBackups.get(requestedUid) || null;
      if (!found && verified.email && requestedUid === verified.uid) {
        for (const item of userWorkspaceBackups.values()) {
          if (normalizeEmail(item.email) === verified.email) {
            found = item;
            break;
          }
        }
      }

      const targetEmail =
        requestedUid === verified.uid
          ? verified.email
          : found?.email || normalizeEmail(req.query.email);

      void hydrateBackupDbConfigFromFirestore(verified.idToken).catch(() => {});

      // Harmonized auto-pull across Neon Console & Supabase with NON-DESTRUCTIVE per-partition newest merge
      const neonReady = isNeonConfigured();
      const sbReady = isSupabaseServerConfigured();
      const [neonPull, sbPull] = await Promise.all([
        neonReady
          ? Promise.race([
              loadWorkspaceFromNeon(requestedUid).catch(() => null),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500)),
            ])
          : Promise.resolve(null),
        sbReady
          ? Promise.race([
              pullPartitionsFromSupabaseServer(requestedUid, { timeoutMs: 4500 }).catch(() => null),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500)),
            ])
          : Promise.resolve(null),
      ]);

      const mergedByPid = new Map<
        string,
        { part: StoragePartitionRecord; updatedAtMs: number; source: "cache" | "neon" | "supabase" }
      >();
      const neonPidSet = new Set<string>();
      const sbPidSet = new Set<string>();
      const neonTsMap = new Map<string, number>();
      const sbTsMap = new Map<string, number>();

      // Seed from local /tmp cache partition index first
      const cachedPartMap = userPartitionMaps.get(requestedUid);
      const cachedUpdatedMs = Number(found?.updatedAtMs || 0);
      if (cachedPartMap && cachedPartMap.size > 0) {
        for (const [pid, part] of cachedPartMap.entries()) {
          mergedByPid.set(pid, { part, updatedAtMs: cachedUpdatedMs, source: "cache" });
        }
      }

      const considerMergedPart = (
        part: StoragePartitionRecord,
        tsMs: number,
        source: "neon" | "supabase"
      ) => {
        const cur = mergedByPid.get(part.partitionId);
        if (!cur || tsMs > cur.updatedAtMs) {
          mergedByPid.set(part.partitionId, { part, updatedAtMs: tsMs, source });
        }
      };

      let neonHasData = false;
      if (neonPull?.ok && neonPull.partitions.length > 0) {
        neonHasData = true;
        for (const p of neonPull.partitions) {
          const ts = Date.parse(p.updatedAt || "");
          const safeTs = Number.isFinite(ts) && ts > 0 ? ts : 0;
          const panel = String(p.panel || "") as StoragePanelId;
          if (!VALID_STORAGE_PANELS.has(panel)) continue;
          const kind: StoragePartitionKind =
            p.kind === "panel_date" || p.kind === "panel_item" ? p.kind : "panel_base";
          let parsedData: any = {};
          try {
            parsedData = typeof p.data === "string" ? JSON.parse(p.data) : p.data;
          } catch {
            continue;
          }
          const rec: StoragePartitionRecord = {
            partitionId: p.partitionId,
            panel,
            kind,
            ...(p.dateKey ? { dateKey: p.dateKey } : {}),
            relativePath: sanitizePartitionRelativePath(
              undefined,
              p.partitionId,
              panel,
              kind,
              p.dateKey || undefined
            ),
            data: parsedData,
          };
          neonPidSet.add(p.partitionId);
          neonTsMap.set(p.partitionId, safeTs);
          considerMergedPart(rec, safeTs, "neon");
        }
      }

      let sbHasData = false;
      if (sbPull?.ok && sbPull.partitions.length > 0) {
        sbHasData = true;
        for (const p of sbPull.partitions) {
          const safeTs = Number(sbPull.partitionTimestamps?.[p.partitionId] || sbPull.updatedAtMs || 0);
          sbPidSet.add(p.partitionId);
          sbTsMap.set(p.partitionId, safeTs);
          considerMergedPart(p, safeTs, "supabase");
        }
      }

      const mergedFromSources = Array.from(
        new Set(Array.from(mergedByPid.values()).map((e) => e.source))
      );

      if (mergedByPid.size > 0 && (neonHasData || sbHasData)) {
        const mergedParts = Array.from(mergedByPid.values()).map((e) => e.part);
        const maxMergedMs = Array.from(mergedByPid.values()).reduce(
          (acc, e) => (e.updatedAtMs > acc ? e.updatedAtMs : acc),
          cachedUpdatedMs
        );
        const reassembled = reassembleWorkspaceFromPartitions(mergedParts);
        const ws: Record<string, any> = {
          ...reassembled,
          uid: requestedUid,
          email: targetEmail || found?.email || "",
          schemaVersion: Number(reassembled?.schemaVersion || 3),
          updatedAtMs: maxMergedMs || Date.now(),
        };
        found = {
          uid: requestedUid,
          email: targetEmail || found?.email || "",
          namaLengkap: found?.namaLengkap || "",
          namaSPPG: found?.namaSPPG || ws.profile?.namaLembaga || "",
          updatedAtMs: maxMergedMs || Date.now(),
          updatedAtIso: new Date(maxMergedMs || Date.now()).toISOString(),
          workspace: ws,
        };
        userWorkspaceBackups.set(requestedUid, found);
        syncUserPartitionIndex(requestedUid, mergedParts, { replaceAll: true });
        schedulePersistUserBackups();

        // Flag catch-up if either DB is missing or older on any merged partition
        if (neonReady) {
          const neonBehind = Array.from(mergedByPid.entries()).some(
            ([pid, entry]) =>
              !neonPidSet.has(pid) || (neonTsMap.get(pid) || 0) + 1000 < entry.updatedAtMs
          );
          if (neonBehind) serverUserNeonFullSynced.set(requestedUid, false);
        }
        if (sbReady) {
          const sbBehind = Array.from(mergedByPid.entries()).some(
            ([pid, entry]) =>
              !sbPidSet.has(pid) || (sbTsMap.get(pid) || 0) + 1000 < entry.updatedAtMs
          );
          if (sbBehind) serverUserSupabaseFullSynced.set(requestedUid, false);
        }
      }

      res.json({
        ok: true,
        backup: found,
        provider: backupDbConfig.provider,
        externalConfigured: false,
        githubServerConfigured: false,
        neonServerConfigured: neonReady,
        supabaseServerConfigured: sbReady,
        mergedFromSources,
      });
    } catch (err: any) {
      console.error("[BackupRelay GET Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal membaca cadangan pengguna." });
    }
  });

  // =========================================================================
  // Durable Per-User Media Backup (IKSS Food Photos + Tombstones) & Supabase Relay
  // Strictly authenticated by Firebase Bearer token and confined to base directory.
  // =========================================================================
  const MEDIA_BACKUP_BASE_DIR = path.resolve("/tmp", "sispermbg_media_backups_v1");
  const MEDIA_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
  const MEDIA_MAX_PHOTOS_PER_USER = 160;
  const MEDIA_MAX_SINGLE_PHOTO_CHARS = 240_000;
  const MEDIA_KEY_REGEX = /^[a-zA-Z0-9_.:-]{1,140}$/;
  const mediaBackupCache = new Map<
    string,
    {
      photos: Record<string, string>;
      tombstones: Record<string, number>;
      photoUpdatedAt: Record<string, number>;
      updatedAtMs: number;
    }
  >();

  const resolveMediaBackupFilePath = (uid: string): string | null => {
    const safeUid = String(uid || "").trim().replace(/[^a-zA-Z0-9_-]/g, "_");
    if (!safeUid || safeUid.length > 140) return null;
    try {
      if (!fs.existsSync(MEDIA_BACKUP_BASE_DIR)) {
        fs.mkdirSync(MEDIA_BACKUP_BASE_DIR, { recursive: true });
      }
      const resolved = path.resolve(MEDIA_BACKUP_BASE_DIR, `${safeUid}.json`);
      if (!resolved.startsWith(MEDIA_BACKUP_BASE_DIR + path.sep)) return null;
      return resolved;
    } catch {
      return null;
    }
  };

  const readUserMediaRecord = (uid: string) => {
    const cached = mediaBackupCache.get(uid);
    if (cached) return cached;
    const fp = resolveMediaBackupFilePath(uid);
    if (!fp || !fs.existsSync(fp)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
      if (parsed && typeof parsed === "object") {
        const rec = {
          photos: parsed.photos && typeof parsed.photos === "object" ? parsed.photos : {},
          tombstones: parsed.tombstones && typeof parsed.tombstones === "object" ? parsed.tombstones : {},
          photoUpdatedAt:
            parsed.photoUpdatedAt && typeof parsed.photoUpdatedAt === "object"
              ? parsed.photoUpdatedAt
              : {},
          updatedAtMs: Number(parsed.updatedAtMs) || 0,
        };
        mediaBackupCache.set(uid, rec);
        return rec;
      }
    } catch {}
    return null;
  };

  const mirrorMediaToSupabaseServer = async (
    targetUid: string,
    record: {
      photos: Record<string, string>;
      tombstones: Record<string, number>;
      photoUpdatedAt: Record<string, number>;
      updatedAtMs: number;
    }
  ): Promise<boolean> => {
    const cfg = resolveSupabaseServerConfig();
    if (!cfg) return false;
    const entries = Object.entries(record.photos);
    const batches: Record<string, string>[] = [];
    let currentBatch: Record<string, string> = {};
    let currentChars = 2;
    for (const [k, v] of entries) {
      const cost = k.length + v.length + 8;
      if (currentChars + cost > 520_000 && Object.keys(currentBatch).length > 0) {
        if (batches.length < 23) {
          batches.push(currentBatch);
          currentBatch = {};
          currentChars = 2;
        } else {
          break;
        }
      }
      currentBatch[k] = v;
      currentChars += cost;
    }
    if (Object.keys(currentBatch).length > 0) batches.push(currentBatch);

    const nowIso = new Date().toISOString();
    const rows = batches.map((b, i) => ({
      user_id: targetUid,
      state_key: `ikss_photo_batch_${i}`,
      data: JSON.stringify(b),
      tx_id: `media_${record.updatedAtMs}`,
      writer_id: "server_media_relay",
      updated_at: nowIso,
    }));
    rows.push({
      user_id: targetUid,
      state_key: "ikss_photo_manifest",
      data: JSON.stringify({
        version: 2,
        batchCount: batches.length,
        totalPhotos: entries.length,
        updatedAt: nowIso,
        updatedAtMs: record.updatedAtMs,
      }),
      tx_id: `media_${record.updatedAtMs}`,
      writer_id: "server_media_relay",
      updated_at: nowIso,
    });
    rows.push({
      user_id: targetUid,
      state_key: "ikss_photo_meta",
      data: JSON.stringify({
        tombstones: record.tombstones,
        photoUpdatedAt: record.photoUpdatedAt,
        updatedAtMs: record.updatedAtMs,
      }),
      tx_id: `media_${record.updatedAtMs}`,
      writer_id: "server_media_relay",
      updated_at: nowIso,
    });

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch(`${cfg.url}/rest/v1/user_states?on_conflict=user_id,state_key`, {
          method: "POST",
          headers: buildSupabaseServerHeaders(cfg, {
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates,return=minimal",
          }),
          body: JSON.stringify(rows),
          signal: controller.signal,
        });
        return resp.ok;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return false;
    }
  };

  app.get("/api/backup/media", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      const requestedUid = clampField(req.query.uid || verified.uid, 140) || verified.uid;
      if (requestedUid !== verified.uid && !verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Akses ditolak untuk UID pengguna lain." });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      const rec = readUserMediaRecord(requestedUid);
      res.json({
        ok: true,
        media: rec || { photos: {}, tombstones: {}, photoUpdatedAt: {}, updatedAtMs: 0 },
      });
    } catch (err: any) {
      console.error("[MediaBackup GET Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal membaca cadangan foto." });
    }
  });

  app.post("/api/backup/media", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const requestedUid = clampField(body.uid || verified.uid, 140) || verified.uid;
      if (requestedUid !== verified.uid && !verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Akses ditolak untuk UID pengguna lain." });
        return;
      }

      const existing = readUserMediaRecord(requestedUid) || {
        photos: {},
        tombstones: {},
        photoUpdatedAt: {},
        updatedAtMs: 0,
      };

      const mergedTombstones: Record<string, number> = { ...existing.tombstones };
      if (body.tombstones && typeof body.tombstones === "object" && !Array.isArray(body.tombstones)) {
        Object.entries(body.tombstones).forEach(([k, v]) => {
          const ts = Number(v);
          if (MEDIA_KEY_REGEX.test(k) && Number.isFinite(ts) && ts > (mergedTombstones[k] || 0)) {
            mergedTombstones[k] = ts;
          }
        });
      }

      const mergedPhotoUpdatedAt: Record<string, number> = { ...existing.photoUpdatedAt };
      if (body.photoUpdatedAt && typeof body.photoUpdatedAt === "object" && !Array.isArray(body.photoUpdatedAt)) {
        Object.entries(body.photoUpdatedAt).forEach(([k, v]) => {
          const ts = Number(v);
          if (MEDIA_KEY_REGEX.test(k) && Number.isFinite(ts) && ts > (mergedPhotoUpdatedAt[k] || 0)) {
            mergedPhotoUpdatedAt[k] = ts;
          }
        });
      }

      const mergedPhotos: Record<string, string> = { ...existing.photos };
      if (body.photos && typeof body.photos === "object" && !Array.isArray(body.photos)) {
        Object.entries(body.photos).forEach(([k, v]) => {
          if (
            MEDIA_KEY_REGEX.test(k) &&
            typeof v === "string" &&
            v.length <= MEDIA_MAX_SINGLE_PHOTO_CHARS &&
            MEDIA_DATA_URL_REGEX.test(v.trim())
          ) {
            const incomingTs = Number(body.photoUpdatedAt?.[k]) || Date.now();
            const existingTs = Number(existing.photoUpdatedAt?.[k]) || 0;
            const delTs = Number(mergedTombstones[k]) || 0;
            if (incomingTs >= delTs && (incomingTs >= existingTs || !mergedPhotos[k])) {
              mergedPhotos[k] = v.trim();
              mergedPhotoUpdatedAt[k] = Math.max(incomingTs, mergedPhotoUpdatedAt[k] || 0);
            }
          }
        });
      }

      // Apply tombstones only when strictly newer than the photo's update timestamp
      Object.entries(mergedTombstones).forEach(([k, delTs]) => {
        const photoTs = Number(mergedPhotoUpdatedAt[k]) || 0;
        if (delTs > photoTs && k in mergedPhotos) {
          delete mergedPhotos[k];
        }
      });

      // Enforce safe maximum photo count (keep newest)
      const keys = Object.keys(mergedPhotos);
      if (keys.length > MEDIA_MAX_PHOTOS_PER_USER) {
        keys
          .sort((a, b) => (mergedPhotoUpdatedAt[a] || 0) - (mergedPhotoUpdatedAt[b] || 0))
          .slice(0, keys.length - MEDIA_MAX_PHOTOS_PER_USER)
          .forEach((oldKey) => delete mergedPhotos[oldKey]);
      }

      const nextRecord = {
        photos: mergedPhotos,
        tombstones: mergedTombstones,
        photoUpdatedAt: mergedPhotoUpdatedAt,
        updatedAtMs: Math.max(Date.now(), existing.updatedAtMs || 0),
      };
      mediaBackupCache.set(requestedUid, nextRecord);

      const fp = resolveMediaBackupFilePath(requestedUid);
      if (fp) {
        try {
          fs.writeFileSync(fp, JSON.stringify(nextRecord), "utf8");
        } catch (err) {
          console.warn("[MediaBackup] Notice writing media backup file:", err);
        }
      }

      const supabaseMirrored = await mirrorMediaToSupabaseServer(requestedUid, nextRecord).catch(
        () => false
      );

      res.json({
        ok: true,
        savedCount: Object.keys(mergedPhotos).length,
        updatedAtMs: nextRecord.updatedAtMs,
        supabaseMirrored,
      });
    } catch (err: any) {
      console.error("[MediaBackup POST Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal menyimpan cadangan foto di server." });
    }
  });

  app.get("/api/backup/all", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      if (!verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Hanya Admin yang dapat mengakses backup semua pengguna." });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        exportedAt: new Date().toISOString(),
        backups: Array.from(userWorkspaceBackups.values()),
        serverUsers: collectAllKnownHubUsers(),
      });
    } catch (err: any) {
      console.error("[BackupRelay ALL Error]:", err);
      res.status(500).json({ ok: false, error: "Gagal memuat daftar backup semua pengguna." });
    }
  });

  // 2b. Automatic Backup Database Setup & Quota Failover Control Endpoints
  app.get("/api/backup-db/public-status", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    res.setHeader("Cache-Control", "no-store");
    const neonTel = getNeonMirrorTelemetry();
    res.json({
      ok: true,
      provider: backupDbConfig.provider,
      autoFailoverOnQuota: backupDbConfig.autoFailoverOnQuota,
      autoBackfillPrimary: backupDbConfig.autoBackfillPrimary,
      alwaysMirrorOnWrite: Boolean(backupDbConfig.alwaysMirrorOnWrite),
      payloadWarnKb: clampPayloadWarnKb(backupDbConfig.payloadWarnKb),
      externalConfigured: isExternalBackupConfigured(backupDbConfig),
      githubServerConfigured: isGithubEnvBackupReady(backupDbConfig),
      activeFailoverChain: ["neon", "supabase"],
      lastBackupFailoverAtIso,
      lastExternalMirrorAtIso,
      lastExternalMirrorOk,
      neonServerConfigured: neonTel.configured,
      neonAutoSchemaReady: neonTel.autoSchemaReady,
      lastNeonMirrorAtIso: neonTel.lastMirrorAtIso,
      lastNeonMirrorOk: neonTel.lastMirrorOk,
      lastNeonMirrorError: neonTel.lastMirrorError,
      lastNeonMirrorCount: neonTel.lastMirrorCount,
      supabaseServerConfigured: isSupabaseServerConfigured(),
      lastSupabaseMirrorAtIso: lastSupabaseMirrorAtIso || null,
      lastSupabaseMirrorOk,
      lastSupabaseMirrorError: lastSupabaseMirrorError || null,
    });
  });

  app.get("/api/backup-db/github-repos", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat melihat daftar repositori GitHub." });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    const { token, source } = resolveGithubTokenForRequest(req);
    if (!token) {
      res.setHeader("Cache-Control", "no-store");
      res.json({ ok: true, hasToken: false, source: "none", repos: [] });
      return;
    }
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const repos = await fetchAccessibleGithubRepos(token, forceRefresh);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      hasToken: true,
      source,
      repos: repos.map((r) => ({
        fullName: r.fullName,
        defaultBranch: r.defaultBranch,
        private: r.private,
        canPush: r.canPush,
      })),
    });
  });

  app.post("/api/backup-db/github-auto-setup", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({
        ok: false,
        error: "Hanya Admin yang dapat menjalankan setup otomatis database GitHub.",
      });
      return;
    }

    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    const { token, source } = resolveGithubTokenForRequest(req);
    if (!token) {
      res.status(400).json({
        ok: false,
        needsCredentials: true,
        oauthConfigured: isGithubOAuthConfigured(),
        error:
          "Kredensial GitHub belum terhubung. Tambahkan BACKUP_GITHUB_TOKEN di Settings → Secrets atau hubungkan lewat tombol GitHub OAuth terlebih dahulu.",
      });
      return;
    }

    const body = parseJsonBodySafe(req.body);
    const requestedRepoName = String(body.repoName || "sispermbg-backup")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 64) || "sispermbg-backup";

    const ghHeaders = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "SISPERMBG-GiziSync-Backup",
      "Content-Type": "application/json",
    };

    try {
      const userCtrl = new AbortController();
      const userTimer = setTimeout(() => userCtrl.abort(), 7000);
      const userRes = await fetch("https://api.github.com/user", {
        method: "GET",
        headers: ghHeaders,
        signal: userCtrl.signal,
      }).finally(() => clearTimeout(userTimer));

      if (!userRes.ok) {
        const errJson: any = await userRes.json().catch(() => null);
        res.status(400).json({
          ok: false,
          error: `Gagal memverifikasi akun GitHub (HTTP ${userRes.status}): ${
            errJson?.message || "Periksa izin token atau sambungkan ulang GitHub OAuth."
          }`,
        });
        return;
      }

      const userJson: any = await userRes.json().catch(() => null);
      const ownerLogin = String(userJson?.login || "").trim();
      if (!ownerLogin) {
        res.status(400).json({
          ok: false,
          error: "Username akun GitHub tidak terbaca dari kredensial saat ini.",
        });
        return;
      }

      const accessible = await fetchAccessibleGithubRepos(token, true);
      const pushable = accessible.filter((r) => r.canPush);
      const configuredRepo = normalizeGithubRepo(
        String(body.githubRepo || backupDbConfig.githubRepo || envGithubRepo || "")
      );

      let chosenRepo = "";
      let chosenBranch = DEFAULT_BACKUP_GITHUB_BRANCH;
      let created = false;

      const existingConfigured = isValidGithubRepo(configuredRepo)
        ? pushable.find((r) => r.fullName.toLowerCase() === configuredRepo.toLowerCase())
        : undefined;
      const existingPreferred = pushable.find((r) => {
        const slug = (r.fullName.split("/")[1] || "").toLowerCase();
        return slug === requestedRepoName || slug === "sispermbg-backup" || slug === "e-mbg-backup";
      });

      if (existingConfigured) {
        chosenRepo = existingConfigured.fullName;
        chosenBranch = existingConfigured.defaultBranch || DEFAULT_BACKUP_GITHUB_BRANCH;
      } else if (existingPreferred) {
        chosenRepo = existingPreferred.fullName;
        chosenBranch = existingPreferred.defaultBranch || DEFAULT_BACKUP_GITHUB_BRANCH;
      } else {
        // Attempt to create a private backup repository automatically
        const createCtrl = new AbortController();
        const createTimer = setTimeout(() => createCtrl.abort(), 9000);
        const createRes = await fetch("https://api.github.com/user/repos", {
          method: "POST",
          headers: ghHeaders,
          body: JSON.stringify({
            name: requestedRepoName,
            private: true,
            auto_init: true,
            description: "Automatic private backup database for SISPERMBG GiziSync",
          }),
          signal: createCtrl.signal,
        }).finally(() => clearTimeout(createTimer));

        if (createRes.ok) {
          const createdJson: any = await createRes.json().catch(() => null);
          chosenRepo = normalizeGithubRepo(
            String(createdJson?.full_name || `${ownerLogin}/${requestedRepoName}`)
          );
          chosenBranch = normalizeGithubBranch(
            String(createdJson?.default_branch || DEFAULT_BACKUP_GITHUB_BRANCH)
          );
          created = true;
        } else if (pushable.length > 0) {
          // If token lacks repo-creation permission (e.g. Fine-grained PAT), reuse the first pushable repo
          chosenRepo = pushable[0].fullName;
          chosenBranch = pushable[0].defaultBranch || DEFAULT_BACKUP_GITHUB_BRANCH;
        } else {
          const createErr: any = await createRes.json().catch(() => null);
          res.status(400).json({
            ok: false,
            error: `Tidak dapat membuat repositori privat "${requestedRepoName}" (HTTP ${createRes.status}): ${
              createErr?.message ||
              "Pastikan token memiliki izin membuat repositori atau buat 1 repo privat manual lalu jalankan Setup Otomatis lagi."
            }`,
          });
          return;
        }
      }

      backupDbConfig = {
        ...backupDbConfig,
        provider: "github",
        autoFailoverOnQuota: true,
        autoBackfillPrimary: true,
        alwaysMirrorOnWrite: true,
        githubRepo: chosenRepo,
        githubBranch: chosenBranch,
        githubPath: normalizeGithubBasePath(
          String(body.githubPath || backupDbConfig.githubPath || DEFAULT_BACKUP_GITHUB_PATH)
        ),
        updatedAt: new Date().toISOString(),
        updatedBy: verified.email || verified.uid,
      };
      persistBackupDbConfigToDisk();
      await persistBackupDbConfigToFirestore(verified.idToken, backupDbConfig);

      const envNote =
        source === "oauth"
          ? " Catatan: Untuk failover otomatis di latar belakang setelah sesi berakhir, tambahkan juga BACKUP_GITHUB_TOKEN di Settings → Secrets."
          : "";

      res.json({
        ok: true,
        created,
        source,
        resolvedRepo: chosenRepo,
        resolvedBranch: chosenBranch,
        config: sanitizeBackupConfigForAdmin(backupDbConfig),
        message: created
          ? `Repositori privat "${chosenRepo}" otomatis dibuat & failover GitHub aktif (${chosenBranch}).${envNote}`
          : `Repositori "${chosenRepo}" otomatis terhubung & failover GitHub aktif (${chosenBranch}).${envNote}`,
      });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        error: `Setup otomatis GitHub gagal: ${err?.message || "Koneksi timeout"}`,
      });
    }
  });

  app.get("/api/backup-db/config", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat membuka pengaturan Database Cadangan." });
      return;
    }
    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    if (!isValidGithubRepo(backupDbConfig.githubRepo)) {
      const token = resolveGithubTokenFromEnv();
      if (token) {
        const resolved = await resolveGithubRepoWithToken("", token);
        if (resolved.autoResolved && isValidGithubRepo(resolved.repo)) {
          backupDbConfig = {
            ...backupDbConfig,
            githubRepo: resolved.repo,
            githubBranch: resolved.defaultBranch || backupDbConfig.githubBranch,
          };
          persistBackupDbConfigToDisk();
        }
      }
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      config: sanitizeBackupConfigForAdmin(backupDbConfig),
    });
  });

  app.post("/api/backup-db/config", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat mengubah pengaturan Database Cadangan." });
      return;
    }

    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    const body = parseJsonBodySafe(req.body);
    const provider: BackupDbProvider =
      body.provider === "github" ? "github" : "server_vault";
    const autoFailoverOnQuota =
      typeof body.autoFailoverOnQuota === "boolean"
        ? body.autoFailoverOnQuota
        : backupDbConfig.autoFailoverOnQuota;
    const autoBackfillPrimary =
      typeof body.autoBackfillPrimary === "boolean"
        ? body.autoBackfillPrimary
        : backupDbConfig.autoBackfillPrimary;
    const alwaysMirrorOnWrite =
      typeof body.alwaysMirrorOnWrite === "boolean"
        ? body.alwaysMirrorOnWrite
        : backupDbConfig.alwaysMirrorOnWrite;
    const payloadWarnKb =
      body.payloadWarnKb !== undefined
        ? clampPayloadWarnKb(body.payloadWarnKb)
        : clampPayloadWarnKb(backupDbConfig.payloadWarnKb);

    if (typeof body.githubToken === "string" && body.githubToken.trim()) {
      res.status(400).json({
        ok: false,
        error:
          "Token GitHub (PAT) tidak boleh dikirim lewat form browser. Setel variabel environment BACKUP_GITHUB_TOKEN di server (.env / Secrets).",
      });
      return;
    }

    const token = resolveGithubTokenFromEnv();
    const rawGithubRepo = clampField(
      pickNonEmptyString(body.githubRepo, backupDbConfig.githubRepo, envGithubRepo),
      200
    );
    const resolvedGithub =
      provider === "github"
        ? await resolveGithubRepoWithToken(rawGithubRepo, token)
        : { repo: normalizeGithubRepo(rawGithubRepo), autoResolved: false, accessibleRepos: [] };
    const normalizedGithubRepo = resolvedGithub.repo;
    const rawBranchInput = pickNonEmptyString(
      body.githubBranch,
      resolvedGithub.defaultBranch,
      backupDbConfig.githubBranch,
      DEFAULT_BACKUP_GITHUB_BRANCH
    );
    const normalizedGithubBranch = normalizeGithubBranch(clampField(rawBranchInput, 120));
    const normalizedGithubPath = normalizeGithubBasePath(
      clampField(
        pickNonEmptyString(body.githubPath, backupDbConfig.githubPath, DEFAULT_BACKUP_GITHUB_PATH),
        160
      )
    );

    if (provider === "github") {
      if (!isValidGithubRepo(normalizedGithubRepo)) {
        const pushableHints = resolvedGithub.accessibleRepos
          .filter((r) => r.canPush)
          .slice(0, 4)
          .map((r) => r.fullName);
        res.status(400).json({
          ok: false,
          repos: resolvedGithub.accessibleRepos,
          error:
            pushableHints.length > 0
              ? `Repositori GitHub belum dipilih atau format tidak valid. Pilih salah satu repo yang terbaca dari token: ${pushableHints.join(", ")}.`
              : "Repositori GitHub tidak valid. Gunakan format owner/nama-repo (contoh: syukriyusuf00-prog/e-mbg).",
        });
        return;
      }
    }

    backupDbConfig = {
      provider,
      autoFailoverOnQuota,
      autoBackfillPrimary,
      alwaysMirrorOnWrite,
      payloadWarnKb,
      githubRepo: isValidGithubRepo(normalizedGithubRepo)
        ? normalizedGithubRepo
        : backupDbConfig.githubRepo,
      githubBranch: normalizedGithubBranch,
      githubPath: normalizedGithubPath,
      updatedAt: new Date().toISOString(),
      updatedBy: verified.email || verified.uid,
    };

    persistBackupDbConfigToDisk();
    await persistBackupDbConfigToFirestore(verified.idToken, backupDbConfig);
    const effectiveTokenMissing = provider === "github" && !token;
    res.json({
      ok: true,
      config: sanitizeBackupConfigForAdmin(backupDbConfig),
      message:
        provider === "server_vault"
          ? "Penyimpanan cadangan otomatis (Server Vault) aktif."
          : effectiveTokenMissing
          ? `Pengaturan repositori GitHub (${backupDbConfig.githubRepo}) disimpan. Tambahkan Secret BACKUP_GITHUB_TOKEN (izin Contents: Read & Write) di Secrets aplikasi / .env server agar commit otomatis berjalan.`
          : `Database cadangan GitHub (${backupDbConfig.githubRepo}@${backupDbConfig.githubBranch}) aktif untuk semua penulisan baru!`,
    });
  });

  app.post("/api/backup-db/test", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ ok: false, error: "Hanya Admin yang dapat menguji koneksi Database Cadangan." });
      return;
    }

    await hydrateBackupDbConfigFromFirestore(verified.idToken);
    const body = parseJsonBodySafe(req.body);
    const provider: BackupDbProvider =
      body.provider === "github"
        ? "github"
        : body.provider === "server_vault"
        ? "server_vault"
        : backupDbConfig.provider;

    if (provider === "server_vault") {
      res.json({
        ok: true,
        provider: "server_vault",
        message: `Server Vault Otomatis siap (${userWorkspaceBackups.size} cadangan workspace tersimpan di server).`,
      });
      return;
    }

    if (provider === "github") {
      const { token } = resolveGithubTokenForRequest(req);
      if (!token) {
        res.status(400).json({
          ok: false,
          error:
            "Token GitHub server belum ditemukan. Tambahkan Secret bernama BACKUP_GITHUB_TOKEN (izin Contents: Read & Write) di panel Secrets aplikasi atau hubungkan lewat GitHub OAuth.",
        });
        return;
      }

      const rawCandidateRepo = clampField(
        pickNonEmptyString(body.githubRepo, backupDbConfig.githubRepo, envGithubRepo),
        200
      );
      const resolvedGithub = await resolveGithubRepoWithToken(rawCandidateRepo, token);
      const candidateRepo = resolvedGithub.repo;
      const candidateBranch = normalizeGithubBranch(
        clampField(
          pickNonEmptyString(
            body.githubBranch,
            resolvedGithub.defaultBranch,
            backupDbConfig.githubBranch,
            process.env.BACKUP_GITHUB_BRANCH,
            DEFAULT_BACKUP_GITHUB_BRANCH
          ),
          120
        )
      );

      if (!isValidGithubRepo(candidateRepo)) {
        const pushableHints = resolvedGithub.accessibleRepos
          .filter((r) => r.canPush)
          .slice(0, 4)
          .map((r) => r.fullName);
        res.status(400).json({
          ok: false,
          repos: resolvedGithub.accessibleRepos,
          error:
            pushableHints.length > 0
              ? `Repositori GitHub belum dipilih atau format tidak valid. Pilih salah satu repo yang terbaca: ${pushableHints.join(", ")}.`
              : "Format Repositori GitHub harus owner/nama-repo (contoh: syukriyusuf00-prog/e-mbg).",
        });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      try {
        const ghHeaders = {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "SISPERMBG-GiziSync-Backup",
        };
        const repoRes = await fetch(`https://api.github.com/repos/${candidateRepo}`, {
          method: "GET",
          headers: ghHeaders,
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!repoRes.ok) {
          const errJson: any = await repoRes.json().catch(() => null);
          res.status(400).json({
            ok: false,
            error: `GitHub menolak akses ke "${candidateRepo}" (HTTP ${repoRes.status}): ${
              errJson?.message || "Periksa BACKUP_GITHUB_TOKEN & nama repositori."
            }`,
          });
          return;
        }
        const repoJson: any = await repoRes.json().catch(() => null);
        if (repoJson?.permissions && repoJson.permissions.push === false) {
          res.status(400).json({
            ok: false,
            error: `Token terbaca pada "${candidateRepo}", tetapi tidak memiliki izin tulis (push / Contents: Read and write).`,
          });
          return;
        }

        // Probe branch availability
        const branchController = new AbortController();
        const branchTimer = setTimeout(() => branchController.abort(), 5000);
        const branchRes = await fetch(
          `https://api.github.com/repos/${candidateRepo}/branches/${encodeURIComponent(
            candidateBranch
          )}`,
          {
            method: "GET",
            headers: ghHeaders,
            signal: branchController.signal,
          }
        ).finally(() => clearTimeout(branchTimer));

        const branchMsg = branchRes.ok
          ? `branch "${candidateBranch}" siap`
          : `branch "${candidateBranch}" belum memiliki commit (akan dibuat/gunakan default "${repoJson?.default_branch || "main"}" saat commit)`;

        if (resolvedGithub.autoResolved || !isValidGithubRepo(backupDbConfig.githubRepo)) {
          backupDbConfig = {
            ...backupDbConfig,
            githubRepo: candidateRepo,
            githubBranch: candidateBranch,
            updatedAt: new Date().toISOString(),
            updatedBy: verified.email || verified.uid,
          };
          persistBackupDbConfigToDisk();
        }

        res.json({
          ok: true,
          provider: "github",
          resolvedRepo: candidateRepo,
          resolvedBranch: candidateBranch,
          config: sanitizeBackupConfigForAdmin(backupDbConfig),
          message: `Koneksi ke GitHub "${candidateRepo}" (${repoJson?.private ? "Private" : "Public"}, ${branchMsg}) berhasil! Setiap penulisan baru siap di-commit otomatis.`,
        });
        return;
      } catch (err: any) {
        clearTimeout(timer);
        res.status(400).json({
          ok: false,
          error: `Gagal menghubungi GitHub API: ${err?.message || "Timeout"}`,
        });
        return;
      }
    }
  });

  app.post("/api/backup-db/sync-all", async (req, res) => {
    try {
      const verified = await verifyFirebaseBearerToken(req);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
        return;
      }
      if (!verified.isAdmin) {
        res.status(403).json({ ok: false, error: "Hanya Admin yang dapat menyinkronkan semua cadangan." });
        return;
      }

      await hydrateBackupDbConfigFromFirestore(verified.idToken);
      const body = parseJsonBodySafe(req.body);
      const token = resolveGithubTokenFromEnv();
      const effectiveProvider: BackupDbProvider =
        body?.provider === "github"
          ? "github"
          : body?.provider === "server_vault"
          ? "server_vault"
          : backupDbConfig.provider;

      if (effectiveProvider === "github") {
        const rawCandidateRepo = clampField(
          pickNonEmptyString(body?.githubRepo, backupDbConfig.githubRepo, envGithubRepo),
          200
        );
        const resolvedGithub = await resolveGithubRepoWithToken(rawCandidateRepo, token);
        const candidateRepo = resolvedGithub.repo;
        if (!isValidGithubRepo(candidateRepo)) {
          const pushableHints = resolvedGithub.accessibleRepos
            .filter((r) => r.canPush)
            .slice(0, 4)
            .map((r) => r.fullName);
          res.status(400).json({
            ok: false,
            repos: resolvedGithub.accessibleRepos,
            error:
              pushableHints.length > 0
                ? `Repositori GitHub belum dipilih. Pilih salah satu repo yang terdeteksi dari token (${pushableHints.join(", ")}) atau ketik format owner/nama-repo.`
                : "Repositori GitHub belum diisi atau formatnya tidak valid. Gunakan format owner/nama-repo (contoh: syukriyusuf00-prog/e-mbg).",
          });
          return;
        }
        backupDbConfig = {
          ...backupDbConfig,
          provider: "github",
          autoFailoverOnQuota:
            typeof body?.autoFailoverOnQuota === "boolean"
              ? body.autoFailoverOnQuota
              : backupDbConfig.autoFailoverOnQuota,
          autoBackfillPrimary:
            typeof body?.autoBackfillPrimary === "boolean"
              ? body.autoBackfillPrimary
              : backupDbConfig.autoBackfillPrimary,
          alwaysMirrorOnWrite:
            typeof body?.alwaysMirrorOnWrite === "boolean" ? body.alwaysMirrorOnWrite : true,
          payloadWarnKb:
            body?.payloadWarnKb !== undefined
              ? clampPayloadWarnKb(body.payloadWarnKb)
              : backupDbConfig.payloadWarnKb,
          githubRepo: candidateRepo,
          githubBranch: normalizeGithubBranch(
            clampField(
              pickNonEmptyString(
                body?.githubBranch,
                resolvedGithub.defaultBranch,
                backupDbConfig.githubBranch,
                DEFAULT_BACKUP_GITHUB_BRANCH
              ),
              120
            )
          ),
          githubPath: normalizeGithubBasePath(
            clampField(
              pickNonEmptyString(body?.githubPath, backupDbConfig.githubPath, DEFAULT_BACKUP_GITHUB_PATH),
              160
            )
          ),
          updatedAt: new Date().toISOString(),
          updatedBy: verified.email || verified.uid,
        };
        persistBackupDbConfigToDisk();
        await persistBackupDbConfigToFirestore(verified.idToken, backupDbConfig);
      }

      if (backupDbConfig.provider !== "github") {
        res.status(400).json({
          ok: false,
          error:
            "Pilih opsi 'GitHub Repository Vault', isi Repositori (owner/nama-repo), lalu klik Simpan Setup Database sebelum migrasi.",
        });
        return;
      }

      const { repo } = resolveEffectiveGithubAuth(backupDbConfig);
      if (!isValidGithubRepo(repo)) {
        res.status(400).json({
          ok: false,
          error:
            "Repositori GitHub belum diisi. Masukkan target repositori format owner/nama-repo (contoh: syukriyusuf00-prog/e-mbg).",
        });
        return;
      }
      if (!token) {
        res.status(400).json({
          ok: false,
          error:
            "Token GitHub server belum terbaca. Tambahkan Secret BACKUP_GITHUB_TOKEN (izin Contents: Read & Write) di Secrets aplikasi / .env server — bukan di GitHub Actions Secrets — lalu coba lagi.",
        });
        return;
      }

      const backups = Array.from(userWorkspaceBackups.values());
      let migratedCount = 0;
      let failedCount = 0;
      let lastErr = "";

      for (const rec of backups) {
        const result = await pushBackupToExternalDb(rec, {
          reason: "admin_bulk_mirror",
          timeoutMs: backupDbConfig.provider === "github" ? 25000 : 7000,
          forceFullSync: true,
        });
        if (result.ok) {
          migratedCount++;
        } else {
          failedCount++;
          if (result.error) lastErr = result.error;
        }
      }

      const allFailed = backups.length > 0 && failedCount > 0 && migratedCount === 0;
      if (allFailed) {
        res.status(400).json({
          ok: false,
          total: backups.length,
          migratedCount,
          failedCount,
          lastError: lastErr || "Gagal memigrasikan cadangan ke GitHub.",
          error:
            lastErr ||
            `Seluruh ${failedCount} cadangan akun gagal dikirim ke GitHub. Periksa BACKUP_GITHUB_TOKEN (izin Contents: Read & Write) dan nama branch target.`,
          config: sanitizeBackupConfigForAdmin(backupDbConfig),
        });
        return;
      }

      res.json({
        ok: true,
        total: backups.length,
        migratedCount,
        failedCount,
        lastError: lastErr || null,
        error: failedCount > 0 ? lastErr || null : null,
        config: sanitizeBackupConfigForAdmin(backupDbConfig),
      });
    } catch (err: any) {
      console.error("[BackupDB Sync-All Error]:", err);
      res.status(500).json({
        ok: false,
        error:
          err?.message ||
          "Terjadi kesalahan internal server saat memigrasikan cadangan ke GitHub.",
      });
    }
  });

  // 3. Server-Isolated Audit Log Endpoints (Strictly Verified Admin Only; Non-Admins Always Rejected 403)
  app.get("/api/admin/audit-logs", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({
        ok: false,
        error: "Akses data audit ditolak: hanya sesi Admin terverifikasi yang diizinkan.",
      });
      return;
    }

    res.setHeader("Cache-Control", "no-store");
    const categoryParam = clampField(req.query.category, 40) as AuditCategory;
    const searchParam = clampField(req.query.search, 160).toLowerCase();
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(1000, Math.floor(rawLimit)) : 500;

    const categoryCounts: Record<string, number> = {
      semua: auditLogs.length,
      acc: 0,
      penangguhan: 0,
      pemblokiran: 0,
      perpanjangan: 0,
      kuota_kontrol: 0,
      pendaftaran: 0,
      aksi_massal: 0,
      reset_data: 0,
      penghapusan: 0,
    };

    const filtered: ServerAuditLogEntry[] = [];
    for (const item of auditLogs) {
      if (item.category in categoryCounts) {
        categoryCounts[item.category] += 1;
      }
      if (categoryParam && VALID_AUDIT_CATEGORIES.has(categoryParam) && item.category !== categoryParam) {
        continue;
      }
      if (searchParam) {
        const haystack = [
          item.targetEmail,
          item.targetName,
          item.targetSppg,
          item.actorName,
          item.actorEmail,
          item.actionLabel,
          item.summary,
          ...item.changes.map((c) => `${c.field} ${c.before} ${c.after}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(searchParam)) continue;
      }
      if (filtered.length < limit) {
        filtered.push(item);
      }
    }

    res.json({
      ok: true,
      logs: filtered,
      total: auditLogs.length,
      categoryCounts,
      serverTime: new Date().toISOString(),
    });
  });

  app.post("/api/admin/audit-logs/record", async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ ok: false, error: "Sesi Firebase tidak terverifikasi." });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({
        ok: false,
        error: "Penulisan log audit ditolak: hanya sesi Admin terverifikasi yang diizinkan.",
      });
      return;
    }

    const body = parseJsonBodySafe(req.body);
    const category = clampField(body.category, 40) as AuditCategory;
    if (!VALID_AUDIT_CATEGORIES.has(category)) {
      res.status(400).json({ ok: false, error: "Kategori log aktivitas tidak valid." });
      return;
    }

    const actor = resolveVerifiedActorInfo(verified);
    const changes = Array.isArray(body.changes)
      ? body.changes
          .filter((c: any) => c && typeof c.field === "string")
          .slice(0, 12)
          .map((c: any) => ({
            field: clampField(c.field, 80),
            before: clampField(String(c.before ?? "—"), 240) || "—",
            after: clampField(String(c.after ?? "—"), 240) || "—",
          }))
      : [];

    const entry = recordServerAuditLog({
      category,
      actionLabel: clampField(body.actionLabel, 140) || "Aktivitas Admin",
      ...actor,
      targetUid: clampField(body.targetUid, 128),
      targetEmail: normalizeEmail(body.targetEmail) || clampField(body.targetEmail, 160) || "-",
      targetName: clampField(body.targetName, 160) || "-",
      targetSppg: clampField(body.targetSppg, 160) || "-",
      summary: clampField(body.summary, 420) || "Perubahan tercatat oleh Admin.",
      changes,
    });

    res.json({ ok: true, log: entry });
  });

  // ==========================================================================
  // Neon PostgreSQL Integration Routes (Strictly Authenticated & Parameterized)
  // ==========================================================================
  app.get("/api/neon/status", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const status = await getNeonStatus(authUser.uid);
    res.json(status);
  });

  app.post("/api/neon/setup-schema", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    if (!authUser.isAdmin && !authUser.isMainAdmin) {
      res.status(403).json({
        ok: false,
        error: "Hanya Admin yang dapat menjalankan setup tabel otomatis.",
      });
      return;
    }
    const result = await setupNeonSchema(true);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/neon/sync-partition", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const rawPartitions = Array.isArray(req.body?.partitions)
      ? req.body.partitions
      : [];
    const deletedPartitionIds = Array.isArray(req.body?.deletedPartitionIds)
      ? req.body.deletedPartitionIds.map((id: unknown) => String(id || "")).slice(0, 100)
      : [];
    if (rawPartitions.length === 0 && deletedPartitionIds.length === 0) {
      res.status(400).json({ ok: false, error: "Daftar partisi kosong." });
      return;
    }
    const neonReady = isNeonConfigured();
    const sbReady = isSupabaseServerConfigured();
    const normalizedForSb = rawPartitions.slice(0, 200).map((p: any) => ({
      partitionId: String(p?.partitionId || ""),
      panel: String(p?.panel || "sppg"),
      kind: String(p?.kind || "panel_base"),
      dateKey: p?.dateKey ? String(p.dateKey) : undefined,
      data: p?.data ?? {},
    }));

    const [result, sbRes] = await Promise.all([
      neonReady
        ? syncPartitionsToNeon(authUser.uid, rawPartitions.slice(0, 200), {
            email: authUser.email,
            displayName:
              typeof req.body?.displayName === "string" ? req.body.displayName : "",
            namaSPPG:
              typeof req.body?.namaSPPG === "string" ? req.body.namaSPPG : "",
            role: authUser.isAdmin || authUser.isMainAdmin ? "ADMIN" : "USER",
            deletedPartitionIds,
          })
        : Promise.resolve({
            ok: false,
            syncedCount: 0,
            projectedRows: 0,
            error: "DATABASE_URL belum diatur di server.",
          }),
      sbReady
        ? pushPartitionsToSupabaseServer(
            authUser.uid,
            normalizedForSb,
            deletedPartitionIds,
            { reason: "unified_dual_sync", timeoutMs: 9000 }
          )
        : Promise.resolve({
            ok: false,
            syncedCount: 0,
            error: undefined as string | undefined,
          }),
    ]);

    const isFullSyncRequest = Boolean(req.body?.forceFullMirror || req.body?.isFullSnapshot);
    if (neonReady && result.ok && isFullSyncRequest) {
      serverUserNeonFullSynced.set(authUser.uid, true);
    } else if (neonReady && !result.ok) {
      serverUserNeonFullSynced.set(authUser.uid, false);
    }
    if (sbReady && sbRes.ok && isFullSyncRequest) {
      serverUserSupabaseFullSynced.set(authUser.uid, true);
    } else if (sbReady && !sbRes.ok) {
      serverUserSupabaseFullSynced.set(authUser.uid, false);
    }

    const anyOk = Boolean(result.ok || sbRes.ok);
    res.status(anyOk ? 200 : 400).json({
      ...result,
      ok: anyOk,
      neonServerConfigured: neonReady,
      neonOk: Boolean(result.ok),
      supabaseServerConfigured: sbReady,
      supabaseMirrorOk: sbReady ? Boolean(sbRes.ok) : false,
      supabaseMirrorCount: sbReady ? sbRes.syncedCount : 0,
      supabaseMirrorError: sbReady ? sbRes.error || null : null,
    });
  });

  app.get("/api/neon/load-workspace", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const result = await loadWorkspaceFromNeon(authUser.uid);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/neon/reset-user-data", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    if (req.body?.confirmReset !== true) {
      res.status(400).json({
        ok: false,
        error: "Konfirmasi reset diperlukan sebelum menghapus data.",
      });
      return;
    }
    const wantsAll = req.body?.scope === "all_users";
    if (wantsAll && !authUser.isAdmin && !authUser.isMainAdmin) {
      res.status(403).json({
        ok: false,
        error: "Hanya Admin yang dapat mereset data seluruh pengguna.",
      });
      return;
    }
    const neonReady = isNeonConfigured();
    const sbReady = isSupabaseServerConfigured();
    const [result, sbReset] = await Promise.all([
      neonReady
        ? resetNeonUserData({
            userId: authUser.uid,
            resetAllUsers: wantsAll,
          })
        : Promise.resolve({ ok: true, clearedTables: 0, error: undefined }),
      sbReady
        ? deleteUserStatesFromSupabaseServer(authUser.uid, wantsAll)
        : Promise.resolve({ ok: true, error: undefined }),
    ]);
    if (wantsAll) {
      serverUserNeonFullSynced.clear();
      serverUserSupabaseFullSynced.clear();
    } else {
      serverUserNeonFullSynced.delete(authUser.uid);
      serverUserSupabaseFullSynced.delete(authUser.uid);
    }
    const overallOk = Boolean(result.ok || (sbReady && sbReset.ok));
    res.status(overallOk ? 200 : 400).json({
      ...result,
      ok: overallOk,
      supabaseResetOk: sbReady ? Boolean(sbReset.ok) : false,
      supabaseConfigured: sbReady,
    });
  });

  app.get("/api/neon/comments", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const [neonRes, sbRes] = await Promise.all([
      isNeonConfigured()
        ? listNeonComments(authUser.uid)
        : Promise.resolve({ ok: false, comments: [] }),
      isSupabaseServerConfigured()
        ? pullCommentsFromSupabaseServer(authUser.uid)
        : Promise.resolve({ ok: false, comments: [] }),
    ]);
    const byId = new Map<string, any>();
    for (const c of neonRes.comments || []) if (c?.id) byId.set(c.id, c);
    for (const c of sbRes.comments || []) if (c?.id && !byId.has(c.id)) byId.set(c.id, c);
    const merged = Array.from(byId.values())
      .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0))
      .slice(0, 50);
    const anyOk = Boolean(neonRes.ok || sbRes.ok);
    res.status(anyOk ? 200 : 400).json({
      ok: anyOk,
      comments: merged,
    });
  });

  app.post("/api/neon/comments", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const commentId =
      typeof req.body?.id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(req.body.id)
        ? req.body.id
        : `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const cleanComment = String(req.body?.comment ?? "").trim().slice(0, 1000);
    const authorName = typeof req.body?.authorName === "string" ? req.body.authorName.slice(0, 160) : "";
    const createdAtMs = Number.isFinite(Number(req.body?.createdAtMs))
      ? Number(req.body.createdAtMs)
      : Date.now();
    const neonReady = isNeonConfigured();
    const sbReady = isSupabaseServerConfigured();
    const [result, sbSaved] = await Promise.all([
      neonReady
        ? insertNeonComment({
            id: commentId,
            userId: authUser.uid,
            comment: cleanComment,
            authorName,
            authorEmail: authUser.email,
            role: authUser.isAdmin || authUser.isMainAdmin ? "ADMIN" : "USER",
            createdAtMs,
          })
        : Promise.resolve({ ok: false, id: commentId, error: undefined }),
      sbReady && cleanComment
        ? (async () => {
            const cur = await pullCommentsFromSupabaseServer(authUser.uid);
            const next = [
              {
                id: commentId,
                userId: authUser.uid,
                comment: cleanComment,
                authorName,
                authorEmail: authUser.email || "",
                createdAt: new Date(createdAtMs).toISOString(),
                createdAtMs,
              },
              ...(cur.comments || []).filter((c) => c?.id !== commentId),
            ].slice(0, 50);
            return saveCommentsToSupabaseServer(authUser.uid, next);
          })()
        : Promise.resolve(false),
    ]);
    const anyOk = Boolean(result.ok || sbSaved);
    res.status(anyOk ? 200 : 400).json({
      ok: anyOk,
      id: result.id || commentId,
      neonOk: Boolean(result.ok),
      supabaseOk: Boolean(sbSaved),
    });
  });

  app.delete("/api/neon/comments/:id", async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });
      return;
    }
    const commentId = String(req.params.id || "");
    const neonReady = isNeonConfigured();
    const sbReady = isSupabaseServerConfigured();
    const [result, sbDeleted] = await Promise.all([
      neonReady
        ? deleteNeonComment({
            userId: authUser.uid,
            commentId,
          })
        : Promise.resolve({ ok: false, error: undefined }),
      sbReady && /^[a-zA-Z0-9_-]{1,64}$/.test(commentId)
        ? (async () => {
            const cur = await pullCommentsFromSupabaseServer(authUser.uid);
            const next = (cur.comments || []).filter((c) => c?.id !== commentId);
            return saveCommentsToSupabaseServer(authUser.uid, next);
          })()
        : Promise.resolve(false),
    ]);
    const anyOk = Boolean(result.ok || sbDeleted);
    res.status(anyOk ? 200 : 400).json({
      ok: anyOk,
      neonOk: Boolean(result.ok),
      supabaseOk: Boolean(sbDeleted),
    });
  });

  // Mount Vite middleware in development or serve static dist in production (skip in serverless)
  if (options?.serverless) {
    return app;
  }

  const isProduction = process.env.NODE_ENV === "production";
  let viteServer: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;
  let viteReadyError: Error | null = null;
  let viteReadyPromise: Promise<void> | null = null;

  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === "true";
    viteReadyPromise = (async () => {
      try {
        const { createServer: createViteServer } = await import("vite");
        const vite = await createViteServer({
          server: {
            middlewareMode: true,
            hmr: !disableHmr,
            ws: disableHmr ? false : undefined,
          },
          appType: "spa",
        });
        viteServer = vite;
      } catch (err: any) {
        viteReadyError = err instanceof Error ? err : new Error(String(err));
        console.error("[SISPERMBG] Gagal inisialisasi Vite middleware:", viteReadyError);
      }
    })();

    app.use(async (req, res, next) => {
      if (req.path.startsWith("/api/")) {
        next();
        return;
      }
      if (!viteServer && viteReadyPromise) {
        await viteReadyPromise;
      }
      if (viteServer) {
        viteServer.middlewares(req, res, next);
        return;
      }
      res
        .status(500)
        .send(viteReadyError?.message || "Vite dev middleware failed to initialize.");
    });
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found. Run npm run build first.");
      }
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`[SISPERMBG] Server aktif pada http://${HOST}:${PORT}`);
  });

  if (viteReadyPromise) {
    await viteReadyPromise;
    if (viteReadyError) {
      throw viteReadyError;
    }
  }

  const shutdownGracefully = async () => {
    for (const entry of sseClients) {
      try {
        entry.res.end();
      } catch {}
    }
    sseClients.clear();
    try {
      await viteServer?.close();
    } catch {}
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once("SIGTERM", shutdownGracefully);
  process.once("SIGINT", shutdownGracefully);
  return app;
}

let cachedServerlessAppPromise: Promise<express.Express> | null = null;

export function getServerlessApp(): Promise<express.Express> {
  if (!cachedServerlessAppPromise) {
    cachedServerlessAppPromise = createApp({ serverless: true });
  }
  return cachedServerlessAppPromise;
}

if (!process.env.VERCEL && process.env.DISABLE_AUTO_LISTEN !== "true") {
  createApp({ serverless: false }).catch((err) => {
    console.error("[SISPERMBG] Gagal menjalankan server:", err);
    process.exit(1);
  });
}
