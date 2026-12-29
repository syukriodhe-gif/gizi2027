import React, { useCallback, useEffect, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
} from "firebase/firestore";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Send,
  Trash2,
} from "lucide-react";
import {
  db,
  getActiveFirebaseIdToken,
  handleFirestoreError,
  OperationType,
} from "../lib/firebase";
import { NOTIF_MESSAGES } from "../lib/notifications";

const MAX_COMMENT_LENGTH = 1000;
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const COMMENTS_LIMIT = 50;

export interface CommentRecord {
  id: string;
  userId: string;
  comment: string;
  authorName?: string;
  authorEmail?: string;
  createdAt: string;
  createdAtMs: number;
}

interface CommentsPanelProps {
  userId?: string | null;
  authorName?: string | null;
  authorEmail?: string | null;
}

function buildCommentId(): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  const candidate = `cmt_${Date.now()}_${randomPart}`;
  return ID_PATTERN.test(candidate) ? candidate.slice(0, 64) : `cmt_${Date.now()}`;
}

function formatDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function CommentsPanel({
  userId,
  authorName,
  authorEmail,
}: CommentsPanelProps) {
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [draftComment, setDraftComment] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const loadComments = useCallback(async () => {
    const uid = String(userId || "").trim();
    if (!uid || !ID_PATTERN.test(uid)) {
      setComments([]);
      return;
    }

    const colPath = `users/${uid}/comments`;
    setLoading(true);
    try {
      const q = query(
        collection(db, colPath),
        orderBy("createdAtMs", "desc"),
        limit(COMMENTS_LIMIT)
      );
      const snapshot = await getDocs(q);
      const rows: CommentRecord[] = snapshot.docs.map((snap) => {
        const raw = snap.data() as Partial<CommentRecord>;
        return {
          id: snap.id,
          userId: String(raw.userId || uid),
          comment: String(raw.comment || ""),
          authorName: raw.authorName ? String(raw.authorName) : undefined,
          authorEmail: raw.authorEmail ? String(raw.authorEmail) : undefined,
          createdAt: String(raw.createdAt || ""),
          createdAtMs: Number(raw.createdAtMs || 0),
        };
      });
      setComments(rows);
      // Mirror check: if Neon is configured, pull and merge any comments created directly via Neon
      try {
        const token = await getActiveFirebaseIdToken(false).catch(() => null);
        if (token) {
          const neonRes = await fetch("/api/neon/comments", {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          });
          if (neonRes.ok) {
            const neonJson = (await neonRes.json().catch(() => null)) as {
              ok?: boolean;
              comments?: CommentRecord[];
            } | null;
            if (neonJson?.ok && Array.isArray(neonJson.comments) && neonJson.comments.length > 0) {
              const byId = new Map<string, CommentRecord>();
              for (const r of rows) byId.set(r.id, r);
              for (const nr of neonJson.comments) {
                if (nr?.id && !byId.has(nr.id)) byId.set(nr.id, nr);
              }
              const merged = Array.from(byId.values())
                .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
                .slice(0, COMMENTS_LIMIT);
              setComments(merged);
            }
          }
        }
      } catch {
        // Optional Neon mirror failure never blocks Firestore comments
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
      setNotice({ tone: "error", text: NOTIF_MESSAGES.GENERAL_SAVE_ERROR });
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  async function create(formData: FormData) {
    const uid = String(userId || "").trim();
    if (!uid || !ID_PATTERN.test(uid)) {
      setNotice({
        tone: "error",
        text: "Silakan masuk terlebih dahulu untuk mengirim komentar.",
      });
      return;
    }

    const rawComment = String(formData.get("comment") ?? "");
    const comment = rawComment.trim();
    if (!comment) {
      setNotice({ tone: "error", text: "Komentar tidak boleh kosong." });
      return;
    }
    if (comment.length > MAX_COMMENT_LENGTH) {
      setNotice({
        tone: "error",
        text: `Komentar maksimal ${MAX_COMMENT_LENGTH} karakter.`,
      });
      return;
    }

    const commentId = buildCommentId();
    const docPath = `users/${uid}/comments/${commentId}`;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const safeName = String(authorName || "").trim().slice(0, 160);
    const safeEmail = String(authorEmail || "").trim().slice(0, 256);

    const payload: CommentRecord = {
      id: commentId,
      userId: uid,
      comment,
      ...(safeName ? { authorName: safeName } : {}),
      ...(safeEmail ? { authorEmail: safeEmail } : {}),
      createdAt: nowIso,
      createdAtMs: nowMs,
    };

    setSubmitting(true);
    setNotice(null);
    try {
      await setDoc(doc(db, docPath), payload);
      // Automatically mirror comment to Neon PostgreSQL
      void getActiveFirebaseIdToken(false)
        .then((token) =>
          token
            ? fetch("/api/neon/comments", {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${token}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  id: commentId,
                  comment,
                  authorName: safeName,
                  createdAtMs: nowMs,
                }),
              })
            : null
        )
        .catch(() => {});
      setComments((prev) => [payload, ...prev].slice(0, COMMENTS_LIMIT));
      setDraftComment("");
      setNotice({ tone: "success", text: NOTIF_MESSAGES.OPERATIONAL_SUCCESS });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
      setNotice({ tone: "error", text: NOTIF_MESSAGES.GENERAL_SAVE_ERROR });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(commentId: string) {
    const uid = String(userId || "").trim();
    if (!uid || !ID_PATTERN.test(uid) || !ID_PATTERN.test(commentId)) return;

    const docPath = `users/${uid}/comments/${commentId}`;
    setDeletingId(commentId);
    setNotice(null);
    try {
      await deleteDoc(doc(db, docPath));
      // Mirror deletion to Neon PostgreSQL
      void getActiveFirebaseIdToken(false)
        .then((token) =>
          token
            ? fetch(`/api/neon/comments/${encodeURIComponent(commentId)}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
              })
            : null
        )
        .catch(() => {});
      setComments((prev) => prev.filter((item) => item.id !== commentId));
      setPendingDeleteId(null);
      setNotice({ tone: "success", text: "Komentar berhasil dihapus." });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
      setNotice({ tone: "error", text: NOTIF_MESSAGES.GENERAL_SAVE_ERROR });
    } finally {
      setDeletingId(null);
    }
  }

  const remaining = MAX_COMMENT_LENGTH - draftComment.length;

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Komentar & Catatan
            </h2>
            <p className="text-sm text-slate-500">
              Kirim komentar singkat yang langsung tersimpan ke akun Anda.
            </p>
          </div>
        </div>

        <form action={create} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="comment-input"
              className="block text-sm font-medium text-slate-700"
            >
              Komentar
            </label>
            <textarea
              id="comment-input"
              name="comment"
              rows={3}
              required
              maxLength={MAX_COMMENT_LENGTH}
              value={draftComment}
              onChange={(e) => setDraftComment(e.target.value)}
              placeholder="Tulis komentar Anda..."
              className="w-full resize-y rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Maksimal {MAX_COMMENT_LENGTH} karakter</span>
              <span className={remaining < 100 ? "text-amber-600" : ""}>
                Sisa {remaining} karakter
              </span>
            </div>
          </div>

          {notice && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${
                notice.tone === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              {notice.tone === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || !draftComment.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{submitting ? "Menyimpan..." : "Kirim Komentar"}</span>
            </button>
          </div>
        </form>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900">
            Riwayat Komentar
          </h3>
          <span className="text-xs font-medium text-slate-500">
            {comments.length} tersimpan
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Memuat komentar...</span>
          </div>
        ) : comments.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-8 text-center text-sm text-slate-500">
            Belum ada komentar tersimpan.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {comments.map((item) => (
              <li key={item.id} className="py-4 first:pt-1 last:pb-1">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="whitespace-pre-wrap break-words text-sm text-slate-800">
                      {item.comment}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      {item.authorName && <span>{item.authorName}</span>}
                      <span>{formatDateTime(item.createdAt)}</span>
                    </div>
                  </div>

                  {pendingDeleteId === item.id ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleConfirmDelete(item.id)}
                        disabled={deletingId === item.id}
                        className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-60"
                      >
                        {deletingId === item.id ? "Menghapus..." : "Hapus"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(null)}
                        disabled={deletingId === item.id}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPendingDeleteId(item.id)}
                      aria-label="Hapus komentar"
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
