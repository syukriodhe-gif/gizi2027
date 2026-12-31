/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from "firebase/auth";
import { auth } from "./firebase";
import { GOOGLE_DOCS_SCOPE, GOOGLE_DRIVE_SCOPE } from "./googleDrive";
const GOOGLE_SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";

export const GMAIL_SCOPES = [
  "https://mail.google.com/",
  "https://www.googleapis.com/auth/gmail.addons.current.action.compose",
  "https://www.googleapis.com/auth/gmail.addons.current.message.action",
  "https://www.googleapis.com/auth/gmail.addons.current.message.metadata",
  "https://www.googleapis.com/auth/gmail.addons.current.message.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.insert",
  "https://www.googleapis.com/auth/gmail.labels",
  "https://www.googleapis.com/auth/gmail.metadata",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.settings.basic",
  "https://www.googleapis.com/auth/gmail.settings.sharing",
] as const;

export const ALL_GOOGLE_WORKSPACE_SCOPES = [
  GOOGLE_DRIVE_SCOPE,
  GOOGLE_DOCS_SCOPE,
  GOOGLE_SHEETS_SCOPE,
  ...GMAIL_SCOPES,
] as const;

export interface GmailSessionInfo {
  accessToken: string;
  email: string;
  displayName?: string | null;
  connectedAt: number;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  cc?: string;
  subject: string;
  date: string;
  snippet: string;
  labelIds: string[];
  isUnread: boolean;
  isStarred: boolean;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  bodyText: string;
}

export interface GmailLabelInfo {
  id: string;
  name: string;
  type: "system" | "user";
}

export interface GmailApiResult<T> {
  ok: boolean;
  data?: T;
  needsReauth?: boolean;
  error?: string;
}

// Strictly in-memory OAuth access token cache (NEVER persisted to localStorage / sessionStorage)
let inMemoryGmailSession: GmailSessionInfo | null = null;
let authWatcherInitialized = false;
let isSigningIn = false;

function ensureAuthSignOutWatcher() {
  if (authWatcherInitialized || typeof window === "undefined") return;
  authWatcherInitialized = true;
  try {
    onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser && !isSigningIn) {
        inMemoryGmailSession = null;
      }
    });
  } catch {}
}

export function getGmailSession(): GmailSessionInfo | null {
  ensureAuthSignOutWatcher();
  return inMemoryGmailSession;
}

export function clearGmailSession(): void {
  inMemoryGmailSession = null;
}

export async function connectGmailWithGoogle(
  hintEmail?: string | null
): Promise<GmailSessionInfo> {
  ensureAuthSignOutWatcher();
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

  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        "Token akses Gmail tidak diterima dari Google. Izinkan popup dan coba kembali."
      );
    }
    const session: GmailSessionInfo = {
      accessToken: credential.accessToken,
      email: result.user.email || hintEmail || "",
      displayName: result.user.displayName || null,
      connectedAt: Date.now(),
    };
    inMemoryGmailSession = session;
    return session;
  } finally {
    isSigningIn = false;
  }
}

function getHeader(
  headers: Array<{ name?: string; value?: string }> | undefined,
  name: string
): string {
  if (!Array.isArray(headers)) return "";
  const target = name.toLowerCase();
  const found = headers.find((h) => String(h?.name || "").toLowerCase() === target);
  return String(found?.value || "");
}

function decodeBase64UrlUtf8(data?: string): string {
  if (!data) return "";
  try {
    const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return "";
  }
}

function encodeBase64UrlUtf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeMimeHeaderUtf8(value: string): string {
  const clean = String(value || "").replace(/[\r\n]+/g, " ").trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function stripHtmlToPlainText(html: string): string {
  if (!html) return "";
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    doc.querySelectorAll("script, style, noscript").forEach((el) => el.remove());
    return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
  } catch {
    return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
}

function extractPlainBodyFromPayload(payload: any): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).trim();
  }
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  for (const part of parts) {
    if (part?.mimeType === "text/plain" && part?.body?.data) {
      const text = decodeBase64UrlUtf8(part.body.data).trim();
      if (text) return text;
    }
  }
  for (const part of parts) {
    if (Array.isArray(part?.parts)) {
      const nested = extractPlainBodyFromPayload(part);
      if (nested) return nested;
    }
  }
  if (payload.mimeType === "text/html" && payload.body?.data) {
    return stripHtmlToPlainText(decodeBase64UrlUtf8(payload.body.data));
  }
  for (const part of parts) {
    if (part?.mimeType === "text/html" && part?.body?.data) {
      const text = stripHtmlToPlainText(decodeBase64UrlUtf8(part.body.data));
      if (text) return text;
    }
  }
  if (payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).trim();
  }
  return "";
}

async function gmailFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<GmailApiResult<T>> {
  const session = getGmailSession();
  if (!session?.accessToken) {
    return {
      ok: false,
      needsReauth: true,
      error: "Sesi Gmail belum terhubung. Silakan masuk dengan Google.",
    };
  }
  try {
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers || {}),
      },
    });
    if (res.status === 401) {
      clearGmailSession();
      return {
        ok: false,
        needsReauth: true,
        error: "Sesi Gmail telah berakhir. Silakan hubungkan kembali akun Google Anda.",
      };
    }
    if (res.status === 204) {
      return { ok: true, data: undefined as T };
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const apiMsg = json?.error?.message || `Permintaan Gmail gagal (HTTP ${res.status}).`;
      return { ok: false, error: apiMsg };
    }
    return { ok: true, data: json as T };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Gagal menghubungi server Gmail. Periksa koneksi internet Anda.",
    };
  }
}

export async function listGmailLabels(): Promise<GmailApiResult<GmailLabelInfo[]>> {
  const res = await gmailFetch<{ labels?: Array<{ id?: string; name?: string; type?: string }> }>(
    "/labels"
  );
  if (!res.ok) {
    return { ok: false, needsReauth: res.needsReauth, error: res.error };
  }
  const labels = (res.data?.labels || [])
    .filter((l) => Boolean(l?.id && l?.name))
    .map((l) => ({
      id: String(l.id),
      name: String(l.name),
      type: l.type === "user" ? ("user" as const) : ("system" as const),
    }));
  return { ok: true, data: labels };
}

export async function listGmailMessages(params: {
  labelId?: string;
  query?: string;
  maxResults?: number;
}): Promise<GmailApiResult<GmailMessageSummary[]>> {
  const sp = new URLSearchParams();
  sp.set("maxResults", String(Math.min(50, Math.max(1, params.maxResults || 20))));
  if (params.labelId && params.labelId !== "ALL") {
    sp.set("labelIds", params.labelId);
  }
  if (params.query && params.query.trim()) {
    sp.set("q", params.query.trim());
  }

  const listRes = await gmailFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    `/messages?${sp.toString()}`
  );
  if (!listRes.ok) {
    return { ok: false, needsReauth: listRes.needsReauth, error: listRes.error };
  }
  const ids = listRes.data?.messages || [];
  if (ids.length === 0) return { ok: true, data: [] };

  const detailPromises = ids.map((item) =>
    gmailFetch<any>(
      `/messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date`
    )
  );
  const results = await Promise.all(detailPromises);
  const reauthErr = results.find((r) => !r.ok && r.needsReauth);
  if (reauthErr && !reauthErr.ok) {
    return { ok: false, needsReauth: true, error: reauthErr.error };
  }

  const summaries: GmailMessageSummary[] = [];
  for (const r of results) {
    if (!r.ok || !r.data?.id) continue;
    const msg = r.data;
    const headers = msg.payload?.headers;
    const labelIds = Array.isArray(msg.labelIds) ? msg.labelIds.map(String) : [];
    summaries.push({
      id: String(msg.id),
      threadId: String(msg.threadId || msg.id),
      from: getHeader(headers, "From") || "(Tanpa pengirim)",
      to: getHeader(headers, "To"),
      cc: getHeader(headers, "Cc") || undefined,
      subject: getHeader(headers, "Subject") || "(Tanpa subjek)",
      date: getHeader(headers, "Date"),
      snippet: String(msg.snippet || ""),
      labelIds,
      isUnread: labelIds.includes("UNREAD"),
      isStarred: labelIds.includes("STARRED"),
    });
  }
  return { ok: true, data: summaries };
}

export async function getGmailMessage(
  messageId: string
): Promise<GmailApiResult<GmailMessageDetail>> {
  const res = await gmailFetch<any>(`/messages/${encodeURIComponent(messageId)}?format=full`);
  if (!res.ok) {
    return { ok: false, needsReauth: res.needsReauth, error: res.error };
  }
  const msg = res.data;
  const headers = msg?.payload?.headers;
  const labelIds = Array.isArray(msg?.labelIds) ? msg.labelIds.map(String) : [];
  const bodyText = extractPlainBodyFromPayload(msg?.payload) || String(msg?.snippet || "");
  return {
    ok: true,
    data: {
      id: String(msg.id),
      threadId: String(msg.threadId || msg.id),
      from: getHeader(headers, "From") || "(Tanpa pengirim)",
      to: getHeader(headers, "To"),
      cc: getHeader(headers, "Cc") || undefined,
      subject: getHeader(headers, "Subject") || "(Tanpa subjek)",
      date: getHeader(headers, "Date"),
      snippet: String(msg.snippet || ""),
      labelIds,
      isUnread: labelIds.includes("UNREAD"),
      isStarred: labelIds.includes("STARRED"),
      bodyText,
    },
  };
}

function buildMimeMessageRaw(params: {
  to: string;
  cc?: string;
  subject: string;
  body: string;
}): string {
  const lines = [
    `To: ${params.to.replace(/[\r\n]+/g, " ").trim()}`,
    ...(params.cc?.trim() ? [`Cc: ${params.cc.replace(/[\r\n]+/g, " ").trim()}`] : []),
    `Subject: ${encodeMimeHeaderUtf8(params.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    String(params.body || ""),
  ];
  return encodeBase64UrlUtf8(lines.join("\r\n"));
}

export async function sendGmailMessage(params: {
  to: string;
  cc?: string;
  subject: string;
  body: string;
}): Promise<GmailApiResult<{ id: string }>> {
  const raw = buildMimeMessageRaw(params);
  return gmailFetch<{ id: string }>("/messages/send", {
    method: "POST",
    body: JSON.stringify({ raw }),
  });
}

export async function createGmailDraft(params: {
  to: string;
  cc?: string;
  subject: string;
  body: string;
}): Promise<GmailApiResult<{ id: string }>> {
  const raw = buildMimeMessageRaw(params);
  return gmailFetch<{ id: string }>("/drafts", {
    method: "POST",
    body: JSON.stringify({ message: { raw } }),
  });
}

export async function modifyGmailMessageLabels(
  messageId: string,
  addLabelIds: string[],
  removeLabelIds: string[]
): Promise<GmailApiResult<unknown>> {
  return gmailFetch(`/messages/${encodeURIComponent(messageId)}/modify`, {
    method: "POST",
    body: JSON.stringify({ addLabelIds, removeLabelIds }),
  });
}

export async function trashGmailMessage(messageId: string): Promise<GmailApiResult<unknown>> {
  return gmailFetch(`/messages/${encodeURIComponent(messageId)}/trash`, {
    method: "POST",
  });
}

export async function permanentlyDeleteGmailMessage(
  messageId: string
): Promise<GmailApiResult<void>> {
  return gmailFetch<void>(`/messages/${encodeURIComponent(messageId)}`, {
    method: "DELETE",
  });
}
