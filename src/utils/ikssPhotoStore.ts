/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { supabase } from "../lib/supabase.ts";
import { getActiveSupabaseSession } from "../lib/supabaseSync.ts";
import { getActiveFirebaseIdToken } from "../lib/firebase.ts";

const IDB_NAME = "sispermbg_ikss_photos_db";
const IDB_VERSION = 2;
const STORE_NAME = "photos";
const META_STORE_NAME = "meta";

// Stay safely below 950,000 byte cap per user_states row
const MAX_BATCH_CHARS = 520_000;
const MAX_BATCH_COUNT = 24;
const CLOUD_TIMEOUT_MS = 9500;

export interface IkssPhotoMeta {
  dirtyKeys: string[];
  tombstones: Record<string, number>;
  photoUpdatedAt: Record<string, number>;
}

interface PhotoManifest {
  version: number;
  batchCount: number;
  totalPhotos: number;
  updatedAt: string;
  updatedAtMs?: number;
}

const emptyMeta = (): IkssPhotoMeta => ({
  dirtyKeys: [],
  tombstones: {},
  photoUpdatedAt: {},
});

const isValidPhotoDataUrl = (val: unknown): val is string => {
  if (typeof val !== "string") return false;
  return /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(val.trim());
};

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

async function readIkssStateDocLive(
  sbUid: string,
  docKey: string
): Promise<{ status: "found" | "missing" | "error"; rawData?: string }> {
  try {
    const res = await withTimeout(
      Promise.resolve(
        supabase
          .from("user_states")
          .select("data")
          .eq("user_id", sbUid)
          .eq("state_key", docKey)
          .maybeSingle()
      ),
      CLOUD_TIMEOUT_MS,
      null as any
    );
    if (!res) return { status: "error" };
    if (res.error) return { status: "error" };
    if (!res.data) return { status: "missing" };
    return typeof res.data.data === "string"
      ? { status: "found", rawData: res.data.data }
      : { status: "missing" };
  } catch {
    return { status: "error" };
  }
}

function openPhotoDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
        if (!database.objectStoreNames.contains(META_STORE_NAME)) {
          database.createObjectStore(META_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function getIdbRecordKey(scopeId: string): string {
  return `ikss_photos_${scopeId || "local"}`;
}

function getMetaRecordKey(scopeId: string): string {
  return `ikss_meta_${scopeId || "local"}`;
}

export async function loadIkssPhotosLocal(scopeId: string): Promise<Record<string, string>> {
  const database = await openPhotoDb();
  if (!database) return {};
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(getIdbRecordKey(scopeId));
      req.onsuccess = () => {
        const res = req.result;
        if (res && typeof res === "object" && !Array.isArray(res)) {
          const clean: Record<string, string> = {};
          Object.entries(res as Record<string, unknown>).forEach(([k, v]) => {
            if (typeof k === "string" && k.length > 0 && isValidPhotoDataUrl(v)) {
              clean[k] = v;
            }
          });
          resolve(clean);
        } else {
          resolve({});
        }
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

export async function saveIkssPhotosLocal(
  scopeId: string,
  photos: Record<string, string>
): Promise<boolean> {
  const database = await openPhotoDb();
  if (!database) return false;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(photos, getIdbRecordKey(scopeId));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadIkssPhotoMetaLocal(scopeId: string): Promise<IkssPhotoMeta> {
  const database = await openPhotoDb();
  const base = emptyMeta();

  // Merge any legacy localStorage dirty photo queue safely (one-time backfill)
  try {
    const legacyDirtyRaw = window.localStorage.getItem(`sisper_ikss_dirty_photos_${scopeId || "local"}`);
    if (legacyDirtyRaw) {
      const parsed = JSON.parse(legacyDirtyRaw);
      if (Array.isArray(parsed)) {
        base.dirtyKeys = Array.from(
          new Set(parsed.filter((item): item is string => typeof item === "string" && item.length > 0))
        );
      }
    }
  } catch {}

  if (!database || !database.objectStoreNames.contains(META_STORE_NAME)) {
    return base;
  }
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(META_STORE_NAME, "readonly");
      const req = tx.objectStore(META_STORE_NAME).get(getMetaRecordKey(scopeId));
      req.onsuccess = () => {
        const res = req.result as Partial<IkssPhotoMeta> | undefined;
        if (!res || typeof res !== "object") {
          resolve(base);
          return;
        }
        const dirtySet = new Set<string>(base.dirtyKeys);
        if (Array.isArray(res.dirtyKeys)) {
          res.dirtyKeys.forEach((k) => {
            if (typeof k === "string" && k.length > 0) dirtySet.add(k);
          });
        }
        const tombstones: Record<string, number> = {};
        if (res.tombstones && typeof res.tombstones === "object") {
          Object.entries(res.tombstones).forEach(([k, v]) => {
            const ts = Number(v);
            if (k && Number.isFinite(ts) && ts > 0) tombstones[k] = ts;
          });
        }
        const photoUpdatedAt: Record<string, number> = {};
        if (res.photoUpdatedAt && typeof res.photoUpdatedAt === "object") {
          Object.entries(res.photoUpdatedAt).forEach(([k, v]) => {
            const ts = Number(v);
            if (k && Number.isFinite(ts) && ts > 0) photoUpdatedAt[k] = ts;
          });
        }
        resolve({
          dirtyKeys: Array.from(dirtySet),
          tombstones,
          photoUpdatedAt,
        });
      };
      req.onerror = () => resolve(base);
    } catch {
      resolve(base);
    }
  });
}

export async function saveIkssPhotoMetaLocal(
  scopeId: string,
  meta: IkssPhotoMeta
): Promise<boolean> {
  // Best-effort small mirror to localStorage for quick synchronous inspection
  try {
    const key = `sisper_ikss_dirty_photos_${scopeId || "local"}`;
    if (meta.dirtyKeys.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(meta.dirtyKeys.slice(0, 500)));
    }
  } catch {}

  const database = await openPhotoDb();
  if (!database || !database.objectStoreNames.contains(META_STORE_NAME)) return false;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(META_STORE_NAME, "readwrite");
      tx.objectStore(META_STORE_NAME).put(meta, getMetaRecordKey(scopeId));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function clearIkssPhotosLocal(scopeId: string): Promise<void> {
  const database = await openPhotoDb();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const stores = database.objectStoreNames.contains(META_STORE_NAME)
        ? [STORE_NAME, META_STORE_NAME]
        : [STORE_NAME];
      const tx = database.transaction(stores, "readwrite");
      tx.objectStore(STORE_NAME).delete(getIdbRecordKey(scopeId));
      if (stores.includes(META_STORE_NAME)) {
        tx.objectStore(META_STORE_NAME).delete(getMetaRecordKey(scopeId));
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Non-destructive tombstone-aware merge:
 * - A valid local photo is NEVER wiped just because a cloud response is empty or missing it.
 * - An explicit deletion tombstone removes a photo only if the tombstone is strictly newer than the photo's timestamp.
 */
export function mergeIkssPhotosNonDestructive(
  localPhotos: Record<string, string>,
  localMeta: IkssPhotoMeta,
  cloudPhotos: Record<string, string>,
  cloudMeta?: Partial<IkssPhotoMeta>
): {
  mergedPhotos: Record<string, string>;
  mergedTombstones: Record<string, number>;
  mergedPhotoUpdatedAt: Record<string, number>;
  keysNeedingUpload: string[];
} {
  const mergedTombstones: Record<string, number> = { ...(localMeta.tombstones || {}) };
  if (cloudMeta?.tombstones && typeof cloudMeta.tombstones === "object") {
    Object.entries(cloudMeta.tombstones).forEach(([k, v]) => {
      const ts = Number(v);
      if (k && Number.isFinite(ts) && ts > (mergedTombstones[k] || 0)) {
        mergedTombstones[k] = ts;
      }
    });
  }

  const mergedPhotoUpdatedAt: Record<string, number> = { ...(localMeta.photoUpdatedAt || {}) };
  if (cloudMeta?.photoUpdatedAt && typeof cloudMeta.photoUpdatedAt === "object") {
    Object.entries(cloudMeta.photoUpdatedAt).forEach(([k, v]) => {
      const ts = Number(v);
      if (k && Number.isFinite(ts) && ts > (mergedPhotoUpdatedAt[k] || 0)) {
        mergedPhotoUpdatedAt[k] = ts;
      }
    });
  }

  const dirtySet = new Set(localMeta.dirtyKeys || []);
  const allKeys = new Set<string>([
    ...Object.keys(localPhotos || {}),
    ...Object.keys(cloudPhotos || {}),
  ]);

  const mergedPhotos: Record<string, string> = {};
  const keysNeedingUpload = new Set<string>();

  allKeys.forEach((k) => {
    const localImg = isValidPhotoDataUrl(localPhotos[k]) ? localPhotos[k] : "";
    const cloudImg = isValidPhotoDataUrl(cloudPhotos[k]) ? cloudPhotos[k] : "";
    const localTs = Number(localMeta.photoUpdatedAt?.[k]) || 0;
    const cloudTs = Number(cloudMeta?.photoUpdatedAt?.[k]) || 0;
    const delTs = Number(mergedTombstones[k]) || 0;

    if (dirtySet.has(k)) {
      if (localImg && localTs >= delTs) {
        mergedPhotos[k] = localImg;
        keysNeedingUpload.add(k);
      } else if (!localImg && delTs > 0) {
        keysNeedingUpload.add(k);
      }
      return;
    }

    // Check explicit deletion tombstone (only deletes if strictly newer than both timestamps)
    const newestImgTs = Math.max(localTs, cloudTs);
    if (delTs > 0 && delTs > newestImgTs) {
      return;
    }

    if (localImg && cloudImg) {
      mergedPhotos[k] = cloudTs > localTs ? cloudImg : localImg;
      if (localTs > cloudTs) keysNeedingUpload.add(k);
    } else if (localImg) {
      // NEVER drop a valid local photo simply because cloud doesn't have it yet
      mergedPhotos[k] = localImg;
      keysNeedingUpload.add(k);
    } else if (cloudImg) {
      mergedPhotos[k] = cloudImg;
    }
  });

  // Ensure any dirty deletion tombstones remain queued until synced
  dirtySet.forEach((k) => {
    if (!mergedPhotos[k] && (mergedTombstones[k] || 0) > 0) {
      keysNeedingUpload.add(k);
    }
  });

  return {
    mergedPhotos,
    mergedTombstones,
    mergedPhotoUpdatedAt,
    keysNeedingUpload: Array.from(keysNeedingUpload),
  };
}

async function fetchMediaFromServerBackup(
  uid: string
): Promise<{
  photos: Record<string, string>;
  tombstones: Record<string, number>;
  photoUpdatedAt: Record<string, number>;
} | null> {
  if (!uid || uid === "local") return null;
  try {
    const token = await getActiveFirebaseIdToken(false).catch(() => null);
    if (!token) return null;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);
    try {
      const resp = await fetch(`/api/backup/media?uid=${encodeURIComponent(uid)}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const json = await resp.json();
      if (!json?.ok || !json.media || typeof json.media !== "object") return null;
      const photos: Record<string, string> = {};
      if (json.media.photos && typeof json.media.photos === "object") {
        Object.entries(json.media.photos).forEach(([k, v]) => {
          if (typeof k === "string" && isValidPhotoDataUrl(v)) photos[k] = v;
        });
      }
      const tombstones: Record<string, number> = {};
      if (json.media.tombstones && typeof json.media.tombstones === "object") {
        Object.entries(json.media.tombstones).forEach(([k, v]) => {
          const ts = Number(v);
          if (k && Number.isFinite(ts) && ts > 0) tombstones[k] = ts;
        });
      }
      const photoUpdatedAt: Record<string, number> = {};
      if (json.media.photoUpdatedAt && typeof json.media.photoUpdatedAt === "object") {
        Object.entries(json.media.photoUpdatedAt).forEach(([k, v]) => {
          const ts = Number(v);
          if (k && Number.isFinite(ts) && ts > 0) photoUpdatedAt[k] = ts;
        });
      }
      return { photos, tombstones, photoUpdatedAt };
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function pushMediaToServerBackup(
  uid: string,
  photos: Record<string, string>,
  meta?: Partial<IkssPhotoMeta>
): Promise<{ ok: boolean; supabaseMirrored?: boolean; error?: string }> {
  if (!uid || uid === "local") return { ok: false, error: "Akun belum masuk." };
  try {
    const token = await getActiveFirebaseIdToken(false).catch(() => null);
    if (!token) return { ok: false, error: "Token sesi Firebase belum tersedia." };

    const cleanPhotos: Record<string, string> = {};
    Object.entries(photos || {}).forEach(([k, v]) => {
      if (typeof k === "string" && k.length > 0 && isValidPhotoDataUrl(v)) {
        cleanPhotos[k] = v;
      }
    });

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 14_000);
    try {
      const resp = await fetch("/api/backup/media", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          uid,
          photos: cleanPhotos,
          tombstones: meta?.tombstones || {},
          photoUpdatedAt: meta?.photoUpdatedAt || {},
          updatedAtMs: Date.now(),
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        return { ok: false, error: `Cadangan server merespons ${resp.status}.` };
      }
      const json = await resp.json().catch(() => null);
      if (json?.ok) {
        return { ok: true, supabaseMirrored: Boolean(json.supabaseMirrored) };
      }
      return { ok: false, error: json?.error || "Gagal mencadangkan foto ke server." };
    } finally {
      window.clearTimeout(timer);
    }
  } catch (err: any) {
    return { ok: false, error: err?.message || "Koneksi cadangan media server tertunda." };
  }
}

async function fetchMediaFromSupabaseClient(): Promise<{
  photos: Record<string, string>;
  tombstones: Record<string, number>;
  photoUpdatedAt: Record<string, number>;
} | null> {
  try {
    const session = await getActiveSupabaseSession();
    const sbUid = session?.user?.id;
    if (!sbUid) return null;

    const manifestRes = await readIkssStateDocLive(sbUid, "ikss_photo_manifest");
    if (manifestRes.status !== "found" || !manifestRes.rawData) return null;

    const manifest = JSON.parse(manifestRes.rawData) as PhotoManifest;
    const count = Math.min(Math.max(0, Number(manifest.batchCount) || 0), MAX_BATCH_COUNT);

    const metaRes = await readIkssStateDocLive(sbUid, "ikss_photo_meta");
    let tombstones: Record<string, number> = {};
    let photoUpdatedAt: Record<string, number> = {};
    if (metaRes.status === "found" && metaRes.rawData) {
      try {
        const parsedMeta = JSON.parse(metaRes.rawData);
        if (parsedMeta?.tombstones && typeof parsedMeta.tombstones === "object") {
          tombstones = parsedMeta.tombstones;
        }
        if (parsedMeta?.photoUpdatedAt && typeof parsedMeta.photoUpdatedAt === "object") {
          photoUpdatedAt = parsedMeta.photoUpdatedAt;
        }
      } catch {}
    }

    if (count === 0) return { photos: {}, tombstones, photoUpdatedAt };

    const batchKeys = Array.from({ length: count }, (_, i) => `ikss_photo_batch_${i}`);
    const { data: rows, error } = await withTimeout(
      Promise.resolve(
        supabase
          .from("user_states")
          .select("state_key,data")
          .eq("user_id", sbUid)
          .in("state_key", batchKeys)
      ),
      CLOUD_TIMEOUT_MS,
      { data: null, error: { message: "Timeout" } } as any
    );

    if (error || !Array.isArray(rows)) {
      return null;
    }

    const merged: Record<string, string> = {};
    for (const row of rows) {
      if (typeof row?.data !== "string") continue;
      try {
        const parsed = JSON.parse(row.data);
        if (parsed && typeof parsed === "object") {
          Object.entries(parsed).forEach(([k, v]) => {
            if (typeof k === "string" && isValidPhotoDataUrl(v)) {
              merged[k] = v;
            }
          });
        }
      } catch {}
    }
    return { photos: merged, tombstones, photoUpdatedAt };
  } catch (err) {
    console.warn("Gagal memuat batch foto IKSS dari Supabase:", err);
    return null;
  }
}

/**
 * Loads IKSS menu photos + tombstones from both Supabase Client SDK (if connected)
 * and Server Media Backup (authenticated via Firebase ID token).
 */
export async function loadIkssPhotosFromCloudDetailed(uid: string): Promise<{
  photos: Record<string, string>;
  tombstones: Record<string, number>;
  photoUpdatedAt: Record<string, number>;
  sourceFound: boolean;
}> {
  const [sbData, serverData] = await Promise.all([
    fetchMediaFromSupabaseClient(),
    fetchMediaFromServerBackup(uid),
  ]);

  if (!sbData && !serverData) {
    return { photos: {}, tombstones: {}, photoUpdatedAt: {}, sourceFound: false };
  }

  const basePhotos = sbData?.photos || {};
  const baseMeta: IkssPhotoMeta = {
    dirtyKeys: [],
    tombstones: sbData?.tombstones || {},
    photoUpdatedAt: sbData?.photoUpdatedAt || {},
  };

  if (!serverData) {
    return {
      photos: basePhotos,
      tombstones: baseMeta.tombstones,
      photoUpdatedAt: baseMeta.photoUpdatedAt,
      sourceFound: true,
    };
  }

  const merged = mergeIkssPhotosNonDestructive(
    basePhotos,
    baseMeta,
    serverData.photos,
    { tombstones: serverData.tombstones, photoUpdatedAt: serverData.photoUpdatedAt }
  );

  return {
    photos: merged.mergedPhotos,
    tombstones: merged.mergedTombstones,
    photoUpdatedAt: merged.mergedPhotoUpdatedAt,
    sourceFound: true,
  };
}

/**
 * Backward-compatible helper returning merged cloud photo map.
 */
export async function loadIkssPhotosFromCloud(uid: string): Promise<Record<string, string> | null> {
  const res = await loadIkssPhotosFromCloudDetailed(uid);
  return res.sourceFound ? res.photos : null;
}

async function writeIkssStateDocLive(
  sbUid: string,
  docKey: string,
  serializedData: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await withTimeout(
      Promise.resolve(
        supabase.from("user_states").upsert(
          {
            user_id: sbUid,
            state_key: docKey,
            data: serializedData,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,state_key" }
        )
      ),
      CLOUD_TIMEOUT_MS,
      { error: { message: "Waktu unggah ke Supabase habis." } } as any
    );
    if (res?.error) {
      return {
        ok: false,
        error: res.error.message || "Gagal menyimpan foto ke Supabase.",
      };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Gagal menghubungi Supabase." };
  }
}

/**
 * Saves IKSS photos & metadata across BOTH:
 *  1. Supabase Client SDK (when Supabase browser session is active)
 *  2. Server Media Backup & Supabase Service-Role Relay (authenticated via Firebase ID token)
 * Succeeds if at least one durable cloud layer persists the photos cleanly.
 */
export async function saveIkssPhotosToCloud(
  uid: string,
  photos: Record<string, string>,
  meta?: Partial<IkssPhotoMeta>
): Promise<{
  ok: boolean;
  batchCount: number;
  savedCount: number;
  serverOk?: boolean;
  supabaseOk?: boolean;
  needsAuth?: boolean;
  error?: string;
}> {
  const validEntries = Object.entries(photos || {}).filter(
    ([k, v]) => typeof k === "string" && k.length > 0 && isValidPhotoDataUrl(v)
  );
  const cleanPhotoMap = Object.fromEntries(validEntries);

  // Layer 1: Always attempt authenticated Server Media Backup (+ Supabase server relay)
  const serverPromise = pushMediaToServerBackup(uid, cleanPhotoMap, meta);

  // Layer 2: Also write directly to Supabase Client SDK when browser session is active
  const supabasePromise = (async () => {
    const session = await getActiveSupabaseSession();
    const sbUid = session?.user?.id;
    if (!sbUid) {
      return { ok: false, batchCount: 0, savedCount: 0, needsAuth: true, error: "" };
    }
    try {
      const batches: Record<string, string>[] = [];
      let currentBatch: Record<string, string> = {};
      let currentChars = 2;

      for (const [k, v] of validEntries) {
        const entryCost = k.length + v.length + 8;
        if (currentChars + entryCost > MAX_BATCH_CHARS && Object.keys(currentBatch).length > 0) {
          if (batches.length < MAX_BATCH_COUNT - 1) {
            batches.push(currentBatch);
            currentBatch = {};
            currentChars = 2;
          } else {
            break;
          }
        }
        currentBatch[k] = v;
        currentChars += entryCost;
      }

      if (Object.keys(currentBatch).length > 0) {
        batches.push(currentBatch);
      }

      let prevBatchCount = 0;
      try {
        const prevManifestRes = await readIkssStateDocLive(sbUid, "ikss_photo_manifest");
        if (prevManifestRes.status === "found" && typeof prevManifestRes.rawData === "string") {
          const parsed = JSON.parse(prevManifestRes.rawData) as PhotoManifest;
          prevBatchCount = Math.min(MAX_BATCH_COUNT, Math.max(0, Number(parsed.batchCount) || 0));
        }
      } catch {
        prevBatchCount = 0;
      }

      let savedCount = 0;
      for (let i = 0; i < batches.length; i++) {
        const batchKey = `ikss_photo_batch_${i}`;
        const serialized = JSON.stringify(batches[i]);
        if (serialized.length > 940_000) continue;
        const writeRes = await writeIkssStateDocLive(sbUid, batchKey, serialized);
        if (!writeRes.ok) {
          return {
            ok: false,
            batchCount: i,
            savedCount,
            needsAuth: false,
            error: writeRes.error || "Gagal menulis batch foto ke Supabase.",
          };
        }
        savedCount += Object.keys(batches[i]).length;
      }

      const nowMs = Date.now();
      const manifest: PhotoManifest = {
        version: 2,
        batchCount: batches.length,
        totalPhotos: savedCount,
        updatedAt: new Date(nowMs).toISOString(),
        updatedAtMs: nowMs,
      };
      const [manifestWriteRes] = await Promise.all([
        writeIkssStateDocLive(sbUid, "ikss_photo_manifest", JSON.stringify(manifest)),
        writeIkssStateDocLive(
          sbUid,
          "ikss_photo_meta",
          JSON.stringify({
            tombstones: meta?.tombstones || {},
            photoUpdatedAt: meta?.photoUpdatedAt || {},
            updatedAtMs: nowMs,
          })
        ),
      ]);

      if (prevBatchCount > batches.length) {
        const staleKeys = Array.from(
          { length: prevBatchCount - batches.length },
          (_, idx) => `ikss_photo_batch_${batches.length + idx}`
        );
        supabase
          .from("user_states")
          .delete()
          .eq("user_id", sbUid)
          .in("state_key", staleKeys)
          .then(() => {}, () => {});
      }

      return {
        ok: manifestWriteRes.ok,
        batchCount: batches.length,
        savedCount,
        needsAuth: false,
        error: manifestWriteRes.error || "",
      };
    } catch (err: any) {
      return {
        ok: false,
        batchCount: 0,
        savedCount: 0,
        needsAuth: false,
        error: err?.message || "Sinkronisasi Supabase tertunda.",
      };
    }
  })();

  const [serverRes, sbRes] = await Promise.all([serverPromise, supabasePromise]);
  const anyOk = Boolean(serverRes.ok || sbRes.ok);
  const errorMsg = anyOk
    ? undefined
    : serverRes.error ||
      sbRes.error ||
      "Foto aman di perangkat ini; sinkronisasi cloud akan dicoba ulang otomatis.";

  return {
    ok: anyOk,
    batchCount: sbRes.batchCount,
    savedCount: sbRes.ok ? sbRes.savedCount : validEntries.length,
    serverOk: serverRes.ok,
    supabaseOk: Boolean(sbRes.ok || serverRes.supabaseMirrored),
    needsAuth: sbRes.needsAuth && !serverRes.ok,
    error: errorMsg,
  };
}

export async function compressMenuPhoto(
  file: File,
  options?: { maxWidth?: number; maxHeight?: number; targetMaxChars?: number }
): Promise<string> {
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("Format file tidak didukung. Pilih file foto (JPG, PNG, WEBP).");
  }
  if (file.size > 30 * 1024 * 1024) {
    throw new Error("Ukuran file terlalu besar (maksimal 30 MB).");
  }

  const maxWidth = options?.maxWidth ?? 640;
  const maxHeight = options?.maxHeight ?? 480;
  const targetMaxChars = options?.targetMaxChars ?? 72_000;

  await new Promise<void>((r) => requestAnimationFrame(() => r()));

  let srcWidth = 0;
  let srcHeight = 0;
  let drawSource: CanvasImageSource | null = null;
  let bitmapToClose: ImageBitmap | null = null;
  let objectUrlToRevoke: string | null = null;

  try {
    if (typeof createImageBitmap === "function") {
      try {
        bitmapToClose = await createImageBitmap(file);
        srcWidth = bitmapToClose.width;
        srcHeight = bitmapToClose.height;
        drawSource = bitmapToClose;
      } catch {
        bitmapToClose = null;
      }
    }

    if (!drawSource) {
      objectUrlToRevoke = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.decoding = "async";
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("File gambar tidak dapat dibaca atau rusak."));
        el.src = objectUrlToRevoke!;
      });
      srcWidth = img.naturalWidth || img.width;
      srcHeight = img.naturalHeight || img.height;
      drawSource = img;
    }

    if (srcWidth <= 0 || srcHeight <= 0) {
      throw new Error("Dimensi foto tidak valid.");
    }

    const scale = Math.min(1, maxWidth / srcWidth, maxHeight / srcHeight);
    const outW = Math.max(1, Math.round(srcWidth * scale));
    const outH = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      throw new Error("Browser tidak mendukung pemrosesan gambar kanvas.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(drawSource, 0, 0, outW, outH);

    const qualities = [0.8, 0.7, 0.58, 0.46];
    let result = canvas.toDataURL("image/jpeg", qualities[0]);
    for (let i = 1; i < qualities.length && result.length > targetMaxChars; i++) {
      result = canvas.toDataURL("image/jpeg", qualities[i]);
    }
    return result;
  } finally {
    if (bitmapToClose && typeof bitmapToClose.close === "function") {
      try {
        bitmapToClose.close();
      } catch {}
    }
    if (objectUrlToRevoke) {
      try {
        URL.revokeObjectURL(objectUrlToRevoke);
      } catch {}
    }
  }
}

export async function rotatePhotoDataUrl90(dataUrl: string): Promise<string> {
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.decoding = "async";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Gagal memutar foto."));
    el.src = dataUrl;
  });

  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement("canvas");
  canvas.width = h;
  canvas.height = w;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Gagal memproses rotasi foto.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);

  return canvas.toDataURL("image/jpeg", 0.8);
}
