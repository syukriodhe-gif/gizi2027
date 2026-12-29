/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  GitBranch,
  KeyRound,
  Loader2,
  LogOut,
  Sparkles,
} from "lucide-react";
import { getActiveFirebaseIdToken } from "../lib/firebase";
import { getOAuthCallbackUrlPreview, isTrustedOAuthOrigin } from "../lib/oauthOrigin";

interface GithubAuthStatus {
  oauthConfigured: boolean;
  envTokenConfigured: boolean;
  connected: boolean;
  source: "env" | "oauth" | "none";
  login: string | null;
}

export interface GithubAutoSetupCardProps {
  currentRepo?: string;
  currentPath?: string;
  onAutoSetupComplete: (result: {
    repo: string;
    branch: string;
    message: string;
    config?: Record<string, any>;
  }) => void;
  onFeedback?: (type: "success" | "error" | "info", text: string) => void;
}

export function GithubAutoSetupCard({
  currentRepo,
  currentPath,
  onAutoSetupComplete,
  onFeedback,
}: GithubAutoSetupCardProps) {
  const [status, setStatus] = useState<GithubAuthStatus>({
    oauthConfigured: false,
    envTokenConfigured: false,
    connected: false,
    source: "none",
    login: null,
  });
  const [connecting, setConnecting] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [showConsoleLinks, setShowConsoleLinks] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const callbackUrl = getOAuthCallbackUrlPreview();

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/github/auth/status", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json?.ok) {
        setStatus({
          oauthConfigured: Boolean(json.oauthConfigured),
          envTokenConfigured: Boolean(json.envTokenConfigured),
          connected: Boolean(json.connected),
          source:
            json.source === "env" || json.source === "oauth" ? json.source : "none",
          login: typeof json.login === "string" ? json.login : null,
        });
      }
    } catch {}
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === "OAUTH_AUTH_SUCCESS") {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setLocalError(null);
        void fetchStatus();
        onFeedback?.(
          "success",
          "GitHub berhasil terhubung! Tekan Setup Otomatis GitHub (1 Klik) untuk membuat/memilih repo cadangan privat."
        );
      } else if (event.data?.type === "OAUTH_AUTH_ERROR") {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        const msg = String(event.data?.error || "Otorisasi GitHub dibatalkan atau gagal.");
        setLocalError(msg);
        onFeedback?.("error", msg);
      }
    };
    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      stopPolling();
    };
  }, [fetchStatus, onFeedback, stopPolling]);

  const handleConnectOAuth = async () => {
    setLocalError(null);
    setConnecting(true);
    try {
      const res = await fetch("/api/github/auth/url", {
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.url) {
        const msg =
          json?.error ||
          "GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET belum disetel di Settings → Secrets.";
        setConnecting(false);
        setLocalError(msg);
        setShowConsoleLinks(true);
        onFeedback?.("error", msg);
        return;
      }

      const popup = window.open(
        String(json.url),
        "github_oauth_popup",
        "width=640,height=720"
      );
      if (!popup) {
        setConnecting(false);
        const msg = "Popup diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.";
        setLocalError(msg);
        onFeedback?.("error", msg);
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        await fetchStatus();
      }, 500);
    } catch (err) {
      setConnecting(false);
      const msg =
        err instanceof Error ? err.message : "Gagal membuka jendela login GitHub.";
      setLocalError(msg);
      onFeedback?.("error", msg);
    }
  };

  const handleAutoSetup = async () => {
    setLocalError(null);
    setAutoRunning(true);
    try {
      const token = await getActiveFirebaseIdToken();
      if (!token) {
        throw new Error("Sesi login belum aktif. Silakan masuk ulang terlebih dahulu.");
      }
      const res = await fetch("/api/backup-db/github-auto-setup", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          githubRepo: currentRepo || "",
          githubPath: currentPath || "backups/sispermbg",
          repoName: "sispermbg-backup",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        if (json?.needsCredentials) {
          setShowConsoleLinks(true);
        }
        throw new Error(
          json?.error ||
            "Setup otomatis GitHub belum dapat berjalan. Pastikan kredensial GitHub sudah disiapkan."
        );
      }
      await fetchStatus();
      onAutoSetupComplete({
        repo: String(json.resolvedRepo || ""),
        branch: String(json.resolvedBranch || "main"),
        message: String(json.message || "Setup otomatis GitHub selesai."),
        config: json.config,
      });
      onFeedback?.("success", String(json.message || "Setup otomatis GitHub selesai."));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Setup otomatis GitHub gagal.";
      setLocalError(msg);
      onFeedback?.("error", msg);
    } finally {
      setAutoRunning(false);
    }
  };

  const handleDisconnectOAuth = async () => {
    setLoggingOut(true);
    setLocalError(null);
    try {
      await fetch("/api/github/auth/logout", {
        method: "POST",
        credentials: "include",
      });
      await fetchStatus();
      onFeedback?.("info", "Sesi OAuth GitHub diputuskan.");
    } finally {
      setLoggingOut(false);
    }
  };

  const handleCopyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedCallback(true);
      setTimeout(() => setCopiedCallback(false), 1800);
    } catch {}
  };

  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-teal-950">
          <Sparkles className="w-3.5 h-3.5 text-teal-700 shrink-0" />
          <span>Setup Otomatis Database GitHub &amp; API Console</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
          <span
            className={`px-2 py-0.5 rounded-md border ${
              status.envTokenConfigured
                ? "bg-emerald-100 border-emerald-200 text-emerald-800"
                : "bg-white border-slate-200 text-slate-600"
            }`}
          >
            {status.envTokenConfigured ? "Token Server Siap" : "Token Server Belum Ada"}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md border ${
              status.source === "oauth"
                ? "bg-emerald-100 border-emerald-200 text-emerald-800"
                : status.oauthConfigured
                ? "bg-sky-100 border-sky-200 text-sky-800"
                : "bg-white border-slate-200 text-slate-600"
            }`}
          >
            {status.source === "oauth"
              ? `OAuth: @${status.login || "terhubung"}`
              : status.oauthConfigured
              ? "OAuth Siap"
              : "OAuth Belum Disetel"}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={autoRunning || connecting}
          onClick={() => void handleAutoSetup()}
          className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          {autoRunning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          <span>{autoRunning ? "Menyiapkan Repo..." : "Setup Otomatis GitHub (1 Klik)"}</span>
        </button>

        {status.source !== "oauth" ? (
          <button
            type="button"
            disabled={connecting || autoRunning}
            onClick={() => void handleConnectOAuth()}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {connecting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <GitBranch className="w-3.5 h-3.5" />
            )}
            <span>{connecting ? "Menghubungkan..." : "Hubungkan GitHub (OAuth)"}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleDisconnectOAuth()}
            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <LogOut className="w-3 h-3" />
            <span>Putuskan OAuth</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowConsoleLinks((v) => !v)}
          className="px-2.5 py-1.5 rounded-lg bg-white/80 hover:bg-white border border-teal-200 text-teal-900 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
        >
          <KeyRound className="w-3 h-3" />
          <span>{showConsoleLinks ? "Tutup API Console" : "Tautan API Console"}</span>
        </button>
      </div>

      {localError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-900 leading-relaxed">
          {localError}
        </div>
      )}

      {showConsoleLinks && (
        <div className="rounded-lg border border-teal-200 bg-white p-3 space-y-2.5 text-[11px] text-slate-700">
          <div className="space-y-1">
            <div className="font-bold text-slate-900">
              Callback URL OAuth GitHub (salin ke OAuth App Settings):
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2 py-1 rounded bg-slate-100 text-slate-900 font-mono text-[10px] break-all">
                {callbackUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCallback()}
                className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedCallback ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedCallback ? "Tersalin" : "Salin"}</span>
              </button>
            </div>
          </div>

          <div className="text-[11px] leading-relaxed">
            <strong>Variabel di Settings → Secrets:</strong>{" "}
            <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-900">BACKUP_GITHUB_TOKEN</code>{" "}
            (untuk failover otomatis latar belakang) atau{" "}
            <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-900">GITHUB_CLIENT_ID</code>{" "}
            &amp;{" "}
            <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-900">GITHUB_CLIENT_SECRET</code>{" "}
            (untuk tombol OAuth di atas).
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <a
              href="https://github.com/settings/developers"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold inline-flex items-center gap-1"
            >
              <span>GitHub OAuth Apps</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://github.com/settings/personal-access-tokens/new"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold inline-flex items-center gap-1"
            >
              <span>Buat Token GitHub (PAT)</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://console.cloud.google.com/apis/credentials"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold inline-flex items-center gap-1"
            >
              <span>Google Cloud API Console</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
