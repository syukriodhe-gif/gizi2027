/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  FileEdit,
  Inbox,
  Loader2,
  LogOut,
  Mail,
  MailOpen,
  RefreshCw,
  Reply,
  Search,
  Send,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  clearGmailSession,
  connectGmailWithGoogle,
  createGmailDraft,
  getGmailMessage,
  getGmailSession,
  listGmailMessages,
  modifyGmailMessageLabels,
  permanentlyDeleteGmailMessage,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageDetail,
  type GmailMessageSummary,
  type GmailSessionInfo,
} from "../lib/gmail";

interface GmailWorkspaceTabProps {
  userEmail?: string | null;
  sppgName?: string;
}

const FOLDER_TABS = [
  { id: "INBOX", label: "Kotak Masuk", icon: Inbox },
  { id: "STARRED", label: "Berbintang", icon: Star },
  { id: "SENT", label: "Terkirim", icon: Send },
  { id: "DRAFT", label: "Draf", icon: FileEdit },
  { id: "TRASH", label: "Sampah", icon: Trash2 },
] as const;

type ConfirmAction =
  | { kind: "send"; to: string; cc: string; subject: string; body: string }
  | { kind: "trash"; id: string; subject: string }
  | { kind: "delete"; id: string; subject: string };

const formatShortDate = (raw: string): string => {
  if (!raw) return "";
  try {
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return raw.slice(0, 16);
    const sameDay = dt.toDateString() === new Date().toDateString();
    return sameDay
      ? dt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
      : dt.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  } catch {
    return raw.slice(0, 16);
  }
};

export default function GmailWorkspaceTab({ userEmail, sppgName }: GmailWorkspaceTabProps) {
  const [session, setSession] = useState<GmailSessionInfo | null>(() => getGmailSession());
  const [connecting, setConnecting] = useState(false);
  const [activeLabel, setActiveLabel] = useState<string>("INBOX");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<GmailMessageDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [notice, setNotice] = useState<{ type: "error" | "success" | "info"; text: string } | null>(
    null
  );
  const [busyAction, setBusyAction] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");

  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const loadMessages = useCallback(
    async (labelId: string, query: string) => {
      if (!getGmailSession()) return;
      setLoadingList(true);
      setNotice((cur) => (cur?.type === "error" ? null : cur));
      try {
        const res = await listGmailMessages({
          labelId,
          query,
          maxResults: 25,
        });
        if (!res.ok) {
          if (res.needsReauth) {
            setSession(null);
            setMessages([]);
            setSelectedId(null);
            setSelectedDetail(null);
          }
          setNotice({ type: "error", text: res.error });
          return;
        }
        setMessages(res.data);
        if (res.data.length === 0) {
          setSelectedId(null);
          setSelectedDetail(null);
        }
      } finally {
        setLoadingList(false);
      }
    },
    []
  );

  useEffect(() => {
    if (session) {
      void loadMessages(activeLabel, appliedQuery);
    }
  }, [session, activeLabel, appliedQuery, loadMessages]);

  const handleConnect = async () => {
    setConnecting(true);
    setNotice(null);
    try {
      const nextSession = await connectGmailWithGoogle(userEmail);
      setSession(nextSession);
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Gagal menghubungkan Gmail. Izinkan popup Google dan coba lagi.",
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    clearGmailSession();
    setSession(null);
    setMessages([]);
    setSelectedId(null);
    setSelectedDetail(null);
    setNotice({ type: "info", text: "Sesi Gmail di tab ini telah diputuskan." });
  };

  const handleOpenMessage = async (msg: GmailMessageSummary) => {
    setSelectedId(msg.id);
    setLoadingDetail(true);
    try {
      const res = await getGmailMessage(msg.id);
      if (!res.ok) {
        if (res.needsReauth) {
          setSession(null);
        }
        setNotice({ type: "error", text: res.error });
        return;
      }
      setSelectedDetail(res.data);
      if (msg.isUnread) {
        const mod = await modifyGmailMessageLabels(msg.id, [], ["UNREAD"]);
        if (mod.ok) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msg.id
                ? {
                    ...m,
                    isUnread: false,
                    labelIds: m.labelIds.filter((l) => l !== "UNREAD"),
                  }
                : m
            )
          );
          setSelectedDetail((cur) =>
            cur && cur.id === msg.id ? { ...cur, isUnread: false } : cur
          );
        }
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleToggleStar = async (msg: GmailMessageSummary | GmailMessageDetail) => {
    setBusyAction(true);
    try {
      const res = await modifyGmailMessageLabels(
        msg.id,
        msg.isStarred ? [] : ["STARRED"],
        msg.isStarred ? ["STARRED"] : []
      );
      if (!res.ok) {
        if (res.needsReauth) setSession(null);
        setNotice({ type: "error", text: res.error });
        return;
      }
      const nextStar = !msg.isStarred;
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isStarred: nextStar } : m))
      );
      setSelectedDetail((cur) =>
        cur && cur.id === msg.id ? { ...cur, isStarred: nextStar } : cur
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleUnread = async (msg: GmailMessageDetail) => {
    setBusyAction(true);
    try {
      const res = await modifyGmailMessageLabels(
        msg.id,
        msg.isUnread ? [] : ["UNREAD"],
        msg.isUnread ? ["UNREAD"] : []
      );
      if (!res.ok) {
        if (res.needsReauth) setSession(null);
        setNotice({ type: "error", text: res.error });
        return;
      }
      const nextUnread = !msg.isUnread;
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isUnread: nextUnread } : m))
      );
      setSelectedDetail((cur) =>
        cur && cur.id === msg.id ? { ...cur, isUnread: nextUnread } : cur
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleArchive = async (msg: GmailMessageDetail) => {
    setBusyAction(true);
    try {
      const res = await modifyGmailMessageLabels(msg.id, [], ["INBOX"]);
      if (!res.ok) {
        if (res.needsReauth) setSession(null);
        setNotice({ type: "error", text: res.error });
        return;
      }
      setNotice({ type: "success", text: "Email berhasil diarsipkan dari Kotak Masuk." });
      setSelectedDetail(null);
      setSelectedId(null);
      await loadMessages(activeLabel, appliedQuery);
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!composeTo.trim() && !composeSubject.trim() && !composeBody.trim()) {
      setNotice({ type: "error", text: "Isi minimal tujuan, subjek, atau pesan untuk menyimpan draf." });
      return;
    }
    setBusyAction(true);
    try {
      const res = await createGmailDraft({
        to: composeTo.trim(),
        cc: composeCc.trim() || undefined,
        subject: composeSubject.trim(),
        body: composeBody,
      });
      if (!res.ok) {
        if (res.needsReauth) setSession(null);
        setNotice({ type: "error", text: res.error });
        return;
      }
      setComposeOpen(false);
      setComposeTo("");
      setComposeCc("");
      setComposeSubject("");
      setComposeBody("");
      setNotice({ type: "success", text: "Draf berhasil disimpan ke Gmail." });
      if (activeLabel === "DRAFT") {
        await loadMessages(activeLabel, appliedQuery);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const requestSendConfirm = () => {
    const cleanTo = composeTo.trim();
    if (!cleanTo || !cleanTo.includes("@")) {
      setNotice({ type: "error", text: "Masukkan alamat email tujuan yang valid." });
      return;
    }
    if (!composeSubject.trim()) {
      setNotice({ type: "error", text: "Subjek email wajib diisi." });
      return;
    }
    setConfirmAction({
      kind: "send",
      to: cleanTo,
      cc: composeCc.trim(),
      subject: composeSubject.trim(),
      body: composeBody,
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setBusyAction(true);
    try {
      if (action.kind === "send") {
        const res = await sendGmailMessage({
          to: action.to,
          cc: action.cc || undefined,
          subject: action.subject,
          body: action.body,
        });
        if (!res.ok) {
          if (res.needsReauth) setSession(null);
          setNotice({ type: "error", text: res.error });
          return;
        }
        setComposeOpen(false);
        setComposeTo("");
        setComposeCc("");
        setComposeSubject("");
        setComposeBody("");
        setNotice({ type: "success", text: `Email berhasil dikirim ke ${action.to}.` });
        if (activeLabel === "SENT") {
          await loadMessages(activeLabel, appliedQuery);
        }
      } else if (action.kind === "trash") {
        const res = await trashGmailMessage(action.id);
        if (!res.ok) {
          if (res.needsReauth) setSession(null);
          setNotice({ type: "error", text: res.error });
          return;
        }
        setSelectedDetail(null);
        setSelectedId(null);
        setNotice({ type: "success", text: "Email dipindahkan ke Sampah." });
        await loadMessages(activeLabel, appliedQuery);
      } else if (action.kind === "delete") {
        const res = await permanentlyDeleteGmailMessage(action.id);
        if (!res.ok) {
          if (res.needsReauth) setSession(null);
          setNotice({ type: "error", text: res.error });
          return;
        }
        setSelectedDetail(null);
        setSelectedId(null);
        setNotice({ type: "success", text: "Email dihapus permanen dari Gmail." });
        await loadMessages(activeLabel, appliedQuery);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleReply = (msg: GmailMessageDetail) => {
    const rawFrom = msg.from;
    const match = rawFrom.match(/<([^>]+)>/);
    const replyAddr = match ? match[1] : rawFrom;
    setComposeTo(replyAddr.trim());
    setComposeCc("");
    setComposeSubject(
      msg.subject.toLowerCase().startsWith("re:") ? msg.subject : `Re: ${msg.subject}`
    );
    setComposeBody(`\n\n--- Pesan sebelumnya dari ${msg.from} ---\n${msg.bodyText}`);
    setComposeOpen(true);
  };

  if (!session) {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center">
            <Mail className="w-7 h-7 text-rose-600" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-black text-slate-900">Hubungkan Gmail</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              Akses kotak masuk, baca pesan, simpan draf, dan kirim email laporan{" "}
              {sppgName ? `untuk ${sppgName}` : "SPPG"} langsung dari akun Gmail Anda dengan izin Anda.
            </p>
          </div>

          {notice && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-900 flex items-center justify-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{notice.text}</span>
            </div>
          )}

          <div className="flex justify-center pt-1">
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleConnect()}
              className="inline-flex items-center gap-3 px-5 py-2.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 shadow-2xs text-sm font-semibold text-slate-800 cursor-pointer transition disabled:opacity-60"
            >
              {connecting ? (
                <Loader2 className="w-5 h-5 animate-spin text-slate-600" />
              ) : (
                <svg viewBox="0 0 48 48" className="w-5 h-5 shrink-0" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              )}
              <span>{connecting ? "Menghubungkan..." : "Sign in with Google"}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Token akses Gmail hanya disimpan sementara di memori tab ini dan tidak pernah disimpan di penyimpanan lokal.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5 text-rose-600" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-black text-slate-900 truncate">Gmail</h2>
            <p className="text-xs text-slate-600 truncate">{session.email || "Akun Google Aktif"}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchInput.trim());
            }}
            className="relative"
          >
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari email..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-rose-500 w-44 sm:w-56"
            />
          </form>

          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadMessages(activeLabel, appliedQuery)}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? "animate-spin" : ""}`} />
            <span>Muat Ulang</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setComposeTo("");
              setComposeCc("");
              setComposeSubject("");
              setComposeBody("");
              setComposeOpen(true);
            }}
            className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Tulis Email</span>
          </button>

          <button
            type="button"
            onClick={handleDisconnect}
            className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            title="Putuskan sesi Gmail"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 ${
            notice.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-900"
              : notice.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-slate-50 border-slate-200 text-slate-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-0.5 hover:bg-black/5 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Folder Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {FOLDER_TABS.map((folder) => {
          const Icon = folder.icon;
          const active = activeLabel === folder.id;
          return (
            <button
              key={folder.id}
              type="button"
              onClick={() => {
                setActiveLabel(folder.id);
                setSelectedId(null);
                setSelectedDetail(null);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition border ${
                active
                  ? "bg-slate-900 border-slate-900 text-white"
                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{folder.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* List */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col max-h-[600px]">
          <div className="overflow-y-auto divide-y divide-slate-100">
            {loadingList ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="animate-pulse space-y-2">
                    <div className="h-3.5 bg-slate-200 rounded w-1/2" />
                    <div className="h-3 bg-slate-100 rounded w-3/4" />
                    <div className="h-2.5 bg-slate-100 rounded w-full" />
                  </div>
                ))}
              </div>
            ) : messages.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 space-y-2">
                <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="font-semibold text-slate-700">Tidak ada email di folder ini</div>
                {appliedQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setAppliedQuery("");
                    }}
                    className="text-rose-600 font-bold hover:underline cursor-pointer"
                  >
                    Hapus filter pencarian
                  </button>
                )}
              </div>
            ) : (
              messages.map((msg) => {
                const selected = selectedId === msg.id;
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => void handleOpenMessage(msg)}
                    className={`w-full text-left p-3.5 transition cursor-pointer hover:bg-slate-50 ${
                      selected ? "bg-rose-50/70" : msg.isUnread ? "bg-slate-50/60" : "bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-xs truncate ${
                          msg.isUnread ? "font-black text-slate-900" : "font-semibold text-slate-700"
                        }`}
                      >
                        {msg.from}
                      </span>
                      <span className="text-[10px] text-slate-500 whitespace-nowrap tabular-nums">
                        {formatShortDate(msg.date)}
                      </span>
                    </div>
                    <div
                      className={`text-xs truncate mt-0.5 ${
                        msg.isUnread ? "font-bold text-slate-900" : "text-slate-700"
                      }`}
                    >
                      {msg.subject}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <span className="text-[11px] text-slate-500 truncate">{msg.snippet}</span>
                      {msg.isStarred && (
                        <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400 shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Reader */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 min-h-[360px] max-h-[600px] overflow-y-auto flex flex-col">
          {loadingDetail ? (
            <div className="flex-1 flex items-center justify-center text-slate-500 text-xs gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Memuat isi email...</span>
            </div>
          ) : !selectedDetail ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-slate-500 space-y-2 py-12">
              <MailOpen className="w-9 h-9 text-slate-300" />
              <span>Pilih salah satu email di sebelah kiri untuk membaca isinya.</span>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <h3 className="text-base font-black text-slate-900 break-words">
                    {selectedDetail.subject}
                  </h3>
                  <div className="text-xs text-slate-600 space-y-0.5 break-all">
                    <div>
                      <strong className="text-slate-800">Dari:</strong> {selectedDetail.from}
                    </div>
                    {selectedDetail.to && (
                      <div>
                        <strong className="text-slate-800">Kepada:</strong> {selectedDetail.to}
                      </div>
                    )}
                    {selectedDetail.cc && (
                      <div>
                        <strong className="text-slate-800">CC:</strong> {selectedDetail.cc}
                      </div>
                    )}
                    {selectedDetail.date && (
                      <div className="text-[11px] text-slate-500">{selectedDetail.date}</div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handleReply(selectedDetail)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>Balas</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleToggleStar(selectedDetail)}
                    title="Bintangi"
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        selectedDetail.isStarred
                          ? "text-amber-500 fill-amber-400"
                          : "text-slate-500"
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleToggleUnread(selectedDetail)}
                    title={selectedDetail.isUnread ? "Tandai dibaca" : "Tandai belum dibaca"}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <Mail className="w-4 h-4 text-slate-600" />
                  </button>
                  {selectedDetail.labelIds.includes("INBOX") && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleArchive(selectedDetail)}
                      title="Arsipkan"
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      <Archive className="w-4 h-4 text-slate-600" />
                    </button>
                  )}
                  {activeLabel === "TRASH" ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        setConfirmAction({
                          kind: "delete",
                          id: selectedDetail.id,
                          subject: selectedDetail.subject,
                        })
                      }
                      title="Hapus permanen"
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Permanen</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        setConfirmAction({
                          kind: "trash",
                          id: selectedDetail.id,
                          subject: selectedDetail.subject,
                        })
                      }
                      title="Pindah ke sampah"
                      className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <pre className="whitespace-pre-wrap break-words font-sans text-sm text-slate-800 leading-relaxed">
                {selectedDetail.bodyText || "(Tidak ada teks isi email)"}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Compose Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">Tulis Email Baru</h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Kepada</label>
                <input
                  type="email"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="tujuan@email.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">CC (Opsional)</label>
                <input
                  type="text"
                  value={composeCc}
                  onChange={(e) => setComposeCc(e.target.value)}
                  placeholder="cc@email.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Subjek</label>
                <input
                  type="text"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Laporan Harian SPPG"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Pesan</label>
                <textarea
                  rows={7}
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="Tulis isi email Anda..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500 resize-y"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleSaveDraft()}
                className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Simpan Draf
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={requestSendConfirm}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kirim Email</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Confirmation Dialog for Send / Trash / Permanent Delete */}
      {confirmAction && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-base font-black text-slate-900">
              {confirmAction.kind === "send"
                ? "Konfirmasi Kirim Email"
                : confirmAction.kind === "delete"
                ? "Hapus Email Permanen?"
                : "Pindahkan Email ke Sampah?"}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {confirmAction.kind === "send" ? (
                <>
                  Email dengan subjek <strong>{confirmAction.subject}</strong> akan dikirim ke{" "}
                  <strong>{confirmAction.to}</strong>
                  {confirmAction.cc ? ` (CC: ${confirmAction.cc})` : ""} menggunakan akun Gmail{" "}
                  <strong>{session.email}</strong>.
                </>
              ) : confirmAction.kind === "delete" ? (
                <>
                  Email <strong>{confirmAction.subject}</strong> akan dihapus permanen dan tidak dapat dipulihkan.
                </>
              ) : (
                <>
                  Email <strong>{confirmAction.subject}</strong> akan dipindahkan ke folder Sampah Gmail Anda.
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedAction()}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  confirmAction.kind === "send"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {confirmAction.kind === "send"
                  ? "Ya, Kirim"
                  : confirmAction.kind === "delete"
                  ? "Hapus Permanen"
                  : "Pindah ke Sampah"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
