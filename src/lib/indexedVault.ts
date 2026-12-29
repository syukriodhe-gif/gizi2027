/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { StoragePanelId, StoragePartitionKind, StoragePartitionRecord } from "./storagePartitions";
import { UserWorkspaceSnapshot } from "./workspaceBackup";

const INDEXED_VAULT_DB_NAME = "sispermbg_durable_vault_v1";
const INDEXED_VAULT_DB_VERSION = 2;
const STORE_VAULTS = "vaults";
const STORE_STATE_ENTRIES = "state_entries";
const STORE_PARTITIONS = "partitions";
const DIRTY_JOURNAL_KEY_PREFIX = "sisper_dirty_journal_v1_";
const DIRTY_SLICE_KEY_PREFIX = "sisper_dirty_slice_v1_";
const MAX_SYNC_DIRTY_SLICE_CHARS = 450_000;

export interface DurableStateEntry {
  id: string; // `${uid}::${key}`
  uid: string;
  key: string;
  value: any;
  dirty: boolean;
  updatedAtMs: number;
}

export interface DurablePartitionEntry {
  id: string; // `${uid}::${partitionId}`
  uid: string;
  partitionId: string;
  panel: StoragePanelId;
  kind: StoragePartitionKind;
  dateKey?: string;
  relativePath: string;
  data: any;
  contentHash: string;
  byteSize: number;
  dirty: boolean;
  revision: number;
  updatedAtMs: number;
}

export interface DurableVaultStats {
  partitionCount: number;
  dirtyCount: number;
  totalBytes: number;
  totalKb: number;
  byPanel: Record<
    string,
    {
      count: number;
      dirtyCount: number;
      bytes: number;
      kb: number;
    }
  >;
}

export interface DurableVaultReadResult {
  snapshot: UserWorkspaceSnapshot | null;
  entryOverrides: Record<string, { value: any; dirty: boolean; updatedAtMs: number }>;
  dirtyKeys: string[];
  dirtyPartitionIds?: string[];
}

export const computeFastContentHash = (input: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}_${(h2 >>> 0).toString(16).padStart(8, "0")}`;
};

const estimateUtf8Bytes = (str: string): number => {
  try {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str).length;
    }
  } catch {}
  return str.length;
};

const cloneSafe = <T,>(val: T): T => {
  if (val === undefined || val === null) return val;
  if (typeof val !== "object") return val;
  try {
    if (typeof structuredClone === "function") {
      return structuredClone(val);
    }
  } catch {}
  try {
    return JSON.parse(JSON.stringify(val)) as T;
  } catch {
    return val;
  }
};

// ============================================================================
// Synchronous localStorage Dirty Journal + Slice Backup (0ms crash/close safety)
// ============================================================================

export const readLocalDirtyJournal = (uid?: string | null): Record<string, number> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(`${DIRTY_JOURNAL_KEY_PREFIX}${cleanUid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const ts = Number(v);
      if (k && Number.isFinite(ts) && ts > 0) {
        out[k] = ts;
      }
    }
    return out;
  } catch {
    return {};
  }
};

export const saveLocalDirtySliceSync = (
  uid?: string | null,
  key?: string,
  value?: any,
  timestampMs = Date.now()
): boolean => {
  const cleanUid = String(uid || "").trim();
  const cleanKey = String(key || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !cleanKey || value === undefined) return false;
  if (typeof localStorage === "undefined") return false;
  const storageKey = `${DIRTY_SLICE_KEY_PREFIX}${cleanUid}::${cleanKey}`;
  try {
    const serialized = JSON.stringify({ updatedAtMs: timestampMs, value });
    if (serialized.length > MAX_SYNC_DIRTY_SLICE_CHARS) {
      return false;
    }
    try {
      localStorage.setItem(storageKey, serialized);
      return true;
    } catch {
      // Free rebuildable caches without ever touching active vault or dirty slices
      const rebuildable = [
        "sisper_doc_archives",
        "sisper_saved_periods",
        "sisper_harian_pm_by_date",
        "sisper_food_cost_by_date",
        "sisper_ikss_data",
        "sisper_sop_data",
        "sisper_global_admin_tkpi",
      ];
      rebuildable.forEach((rk) => {
        try {
          localStorage.removeItem(rk);
        } catch {}
      });
      localStorage.setItem(storageKey, serialized);
      return true;
    }
  } catch {
    return false;
  }
};

export const readLocalDirtySlices = (
  uid?: string | null
): Record<string, { value: any; updatedAtMs: number }> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || typeof localStorage === "undefined") return {};
  const prefix = `${DIRTY_SLICE_KEY_PREFIX}${cleanUid}::`;
  const result: Record<string, { value: any; updatedAtMs: number }> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const stateKey = k.slice(prefix.length).trim();
      if (!stateKey) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && "value" in parsed) {
        result[stateKey] = {
          value: parsed.value,
          updatedAtMs: Number(parsed.updatedAtMs) || 0,
        };
      }
    }
  } catch {}
  return result;
};

export const markLocalKeysDirtySync = (
  uid?: string | null,
  keys?: string[],
  timestampMs = Date.now()
): void => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !Array.isArray(keys) || keys.length === 0) return;
  if (typeof localStorage === "undefined") return;
  try {
    const current = readLocalDirtyJournal(cleanUid);
    let changed = false;
    keys.forEach((rawKey) => {
      const k = String(rawKey || "").trim();
      if (!k) return;
      current[k] = timestampMs;
      changed = true;
    });
    if (changed) {
      localStorage.setItem(`${DIRTY_JOURNAL_KEY_PREFIX}${cleanUid}`, JSON.stringify(current));
    }
  } catch {
    // Never throw on quota/private mode
  }
};

export const clearLocalKeysDirtySync = (
  uid?: string | null,
  keys?: string[],
  onlyIfOlderThanMs?: number
): void => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !Array.isArray(keys) || keys.length === 0) return;
  if (typeof localStorage === "undefined") return;
  try {
    const current = readLocalDirtyJournal(cleanUid);
    let changed = false;
    keys.forEach((rawKey) => {
      const k = String(rawKey || "").trim();
      const journalTs = current[k] || 0;
      if (onlyIfOlderThanMs && journalTs > onlyIfOlderThanMs) return;
      if (k in current) {
        delete current[k];
        changed = true;
      }
      try {
        localStorage.removeItem(`${DIRTY_SLICE_KEY_PREFIX}${cleanUid}::${k}`);
      } catch {}
    });
    if (!changed) return;
    const storageKey = `${DIRTY_JOURNAL_KEY_PREFIX}${cleanUid}`;
    if (Object.keys(current).length === 0) {
      localStorage.removeItem(storageKey);
    } else {
      localStorage.setItem(storageKey, JSON.stringify(current));
    }
  } catch {
    // Ignore storage error
  }
};

// ============================================================================
// Durable IndexedDB Workspace Vault (Immune to 5MB localStorage eviction)
// ============================================================================

let openDbPromise: Promise<IDBDatabase | null> | null = null;

const getDurableVaultDb = (): Promise<IDBDatabase | null> => {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (openDbPromise) return openDbPromise;

  openDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(INDEXED_VAULT_DB_NAME, INDEXED_VAULT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_VAULTS)) {
          db.createObjectStore(STORE_VAULTS, { keyPath: "uid" });
        }
        if (!db.objectStoreNames.contains(STORE_STATE_ENTRIES)) {
          const entryStore = db.createObjectStore(STORE_STATE_ENTRIES, { keyPath: "id" });
          entryStore.createIndex("by_uid", "uid", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_PARTITIONS)) {
          const partStore = db.createObjectStore(STORE_PARTITIONS, { keyPath: "id" });
          partStore.createIndex("by_uid", "uid", { unique: false });
          partStore.createIndex("by_uid_panel", ["uid", "panel"], { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {}
          openDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        openDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        openDbPromise = null;
        resolve(null);
      };
    } catch {
      openDbPromise = null;
      resolve(null);
    }
  });

  return openDbPromise;
};

export const saveDurableVaultSnapshot = async (
  uid?: string | null,
  snapshot?: UserWorkspaceSnapshot | null
): Promise<boolean> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !snapshot) return false;
  const db = await getDurableVaultDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_VAULTS, "readwrite");
      const store = tx.objectStore(STORE_VAULTS);
      store.put({
        ...cloneSafe(snapshot),
        uid: cleanUid,
        savedAtMs: Date.now(),
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
};

export const saveDurableStateEntry = async (
  uid?: string | null,
  key?: string,
  value?: any,
  dirty = true,
  updatedAtMs = Date.now()
): Promise<boolean> => {
  const cleanUid = String(uid || "").trim();
  const cleanKey = String(key || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !cleanKey) return false;
  const db = await getDurableVaultDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_STATE_ENTRIES, "readwrite");
      const store = tx.objectStore(STORE_STATE_ENTRIES);
      const record: DurableStateEntry = {
        id: `${cleanUid}::${cleanKey}`,
        uid: cleanUid,
        key: cleanKey,
        value: cloneSafe(value),
        dirty,
        updatedAtMs,
      };
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
};

export const markDurableKeysSynced = async (
  uid?: string | null,
  syncedKeys?: string[]
): Promise<void> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !Array.isArray(syncedKeys) || syncedKeys.length === 0) {
    return;
  }
  const db = await getDurableVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_STATE_ENTRIES, "readwrite");
      const store = tx.objectStore(STORE_STATE_ENTRIES);
      syncedKeys.forEach((rawKey) => {
        const k = String(rawKey || "").trim();
        if (!k) return;
        const id = `${cleanUid}::${k}`;
        const getReq = store.get(id);
        getReq.onsuccess = () => {
          const existing = getReq.result as DurableStateEntry | undefined;
          if (existing && existing.dirty) {
            store.put({
              ...existing,
              dirty: false,
            });
          }
        };
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
};

export const saveDurableStateEntriesBatch = async (
  uid?: string | null,
  entries?: Array<{ key: string; value: any; dirty?: boolean; updatedAtMs?: number }>
): Promise<boolean> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !Array.isArray(entries) || entries.length === 0) {
    return false;
  }
  const db = await getDurableVaultDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_STATE_ENTRIES, "readwrite");
      const store = tx.objectStore(STORE_STATE_ENTRIES);
      const fallbackNow = Date.now();
      for (const item of entries) {
        const cleanKey = String(item?.key || "").trim();
        if (!cleanKey) continue;
        store.put({
          id: `${cleanUid}::${cleanKey}`,
          uid: cleanUid,
          key: cleanKey,
          value: cloneSafe(item.value),
          dirty: Boolean(item.dirty),
          updatedAtMs: Number(item.updatedAtMs) || fallbackNow,
        } satisfies DurableStateEntry);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
};

export const deleteDurableStateEntries = async (
  uid?: string | null,
  keys?: string[]
): Promise<void> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !Array.isArray(keys) || keys.length === 0) {
    return;
  }
  const db = await getDurableVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_STATE_ENTRIES, "readwrite");
      const store = tx.objectStore(STORE_STATE_ENTRIES);
      keys.forEach((rawKey) => {
        const cleanKey = String(rawKey || "").trim();
        if (!cleanKey) return;
        store.delete(`${cleanUid}::${cleanKey}`);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
};

export const readDurableVault = async (
  uid?: string | null
): Promise<DurableVaultReadResult> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest") {
    return { snapshot: null, entryOverrides: {}, dirtyKeys: [] };
  }
  const db = await getDurableVaultDb();
  if (!db) {
    return { snapshot: null, entryOverrides: {}, dirtyKeys: [] };
  }

  return new Promise<DurableVaultReadResult>((resolve) => {
    try {
      const storeNames = db.objectStoreNames.contains(STORE_PARTITIONS)
        ? [STORE_VAULTS, STORE_STATE_ENTRIES, STORE_PARTITIONS]
        : [STORE_VAULTS, STORE_STATE_ENTRIES];
      const tx = db.transaction(storeNames, "readonly");
      const vaultStore = tx.objectStore(STORE_VAULTS);
      const entryStore = tx.objectStore(STORE_STATE_ENTRIES);
      const entryIdx = entryStore.index("by_uid");

      let snapshot: UserWorkspaceSnapshot | null = null;
      const entryOverrides: Record<
        string,
        { value: any; dirty: boolean; updatedAtMs: number }
      > = {};
      const dirtyKeySet = new Set<string>();
      const dirtyPartitionIdSet = new Set<string>();

      const vaultReq = vaultStore.get(cleanUid);
      vaultReq.onsuccess = () => {
        const raw = vaultReq.result;
        if (raw && typeof raw === "object") {
          snapshot = raw as UserWorkspaceSnapshot;
          if (Array.isArray(raw.dirtyKeys)) {
            raw.dirtyKeys.forEach((dk: unknown) => {
              if (typeof dk === "string" && dk.trim()) dirtyKeySet.add(dk.trim());
            });
          }
        }
      };

      const entriesReq = entryIdx.getAll(cleanUid);
      entriesReq.onsuccess = () => {
        const rows = Array.isArray(entriesReq.result)
          ? (entriesReq.result as DurableStateEntry[])
          : [];
        rows.forEach((row) => {
          if (!row || !row.key) return;
          entryOverrides[row.key] = {
            value: row.value,
            dirty: Boolean(row.dirty),
            updatedAtMs: Number(row.updatedAtMs) || 0,
          };
          if (row.dirty) dirtyKeySet.add(row.key);
        });
      };

      if (db.objectStoreNames.contains(STORE_PARTITIONS)) {
        const partStore = tx.objectStore(STORE_PARTITIONS);
        const partIdx = partStore.index("by_uid");
        const partsReq = partIdx.getAll(cleanUid);
        partsReq.onsuccess = () => {
          const rows = Array.isArray(partsReq.result)
            ? (partsReq.result as DurablePartitionEntry[])
            : [];
          rows.forEach((row) => {
            if (!row || !row.partitionId) return;
            const partKey = `part::${row.partitionId}`;
            const existingOverride = entryOverrides[partKey];
            if (!existingOverride || row.updatedAtMs >= existingOverride.updatedAtMs) {
              entryOverrides[partKey] = {
                value: {
                  partitionId: row.partitionId,
                  panel: row.panel,
                  kind: row.kind,
                  dateKey: row.dateKey,
                  relativePath: row.relativePath,
                  data: row.data,
                } satisfies StoragePartitionRecord,
                dirty: Boolean(row.dirty),
                updatedAtMs: Number(row.updatedAtMs) || 0,
              };
            }
            if (row.dirty) {
              dirtyPartitionIdSet.add(row.partitionId);
              dirtyKeySet.add(partKey);
            }
          });
        };
      }

      tx.oncomplete = () => {
        resolve({
          snapshot,
          entryOverrides,
          dirtyKeys: Array.from(dirtyKeySet),
          dirtyPartitionIds: Array.from(dirtyPartitionIdSet),
        });
      };
      tx.onerror = () =>
        resolve({ snapshot: null, entryOverrides: {}, dirtyKeys: [], dirtyPartitionIds: [] });
      tx.onabort = () =>
        resolve({ snapshot: null, entryOverrides: {}, dirtyKeys: [], dirtyPartitionIds: [] });
    } catch {
      resolve({ snapshot: null, entryOverrides: {}, dirtyKeys: [], dirtyPartitionIds: [] });
    }
  });
};

export const saveDurablePartitionsBatch = async (
  uid?: string | null,
  records?: Array<{
    partition: StoragePartitionRecord;
    serializedData?: string;
    dirty?: boolean;
    updatedAtMs?: number;
    revision?: number;
  }>
): Promise<{ ok: boolean; savedCount: number; totalBytes: number }> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !Array.isArray(records) || records.length === 0) {
    return { ok: false, savedCount: 0, totalBytes: 0 };
  }
  const db = await getDurableVaultDb();
  if (!db || !db.objectStoreNames.contains(STORE_PARTITIONS)) {
    return { ok: false, savedCount: 0, totalBytes: 0 };
  }

  let savedCount = 0;
  let totalBytes = 0;
  const fallbackNow = Date.now();

  const prepared: DurablePartitionEntry[] = [];
  for (const item of records) {
    const p = item?.partition;
    const pid = String(p?.partitionId || "").trim();
    if (!p || !pid) continue;
    let serialized = "";
    if (typeof item.serializedData === "string") {
      serialized = item.serializedData;
    } else {
      try {
        serialized = JSON.stringify(p.data ?? null);
      } catch {
        continue;
      }
    }
    const byteSize = estimateUtf8Bytes(serialized);
    const contentHash = computeFastContentHash(serialized);
    totalBytes += byteSize;
    prepared.push({
      id: `${cleanUid}::${pid}`,
      uid: cleanUid,
      partitionId: pid,
      panel: p.panel,
      kind: p.kind,
      dateKey: p.dateKey,
      relativePath: p.relativePath,
      data: cloneSafe(p.data),
      contentHash,
      byteSize,
      dirty: item.dirty !== false,
      revision: Number(item.revision) || fallbackNow,
      updatedAtMs: Number(item.updatedAtMs) || fallbackNow,
    });
  }

  if (prepared.length === 0) {
    return { ok: true, savedCount: 0, totalBytes: 0 };
  }

  const ok = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_PARTITIONS, "readwrite");
      const store = tx.objectStore(STORE_PARTITIONS);
      for (const entry of prepared) {
        store.put(entry);
        savedCount += 1;
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

  return { ok, savedCount: ok ? savedCount : 0, totalBytes: ok ? totalBytes : 0 };
};

export const markDurablePartitionsSynced = async (
  uid?: string | null,
  partitionIds?: string[],
  onlyIfOlderThanOrEqualMs?: number
): Promise<void> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !Array.isArray(partitionIds) || partitionIds.length === 0) {
    return;
  }
  const db = await getDurableVaultDb();
  if (!db || !db.objectStoreNames.contains(STORE_PARTITIONS)) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PARTITIONS, "readwrite");
      const store = tx.objectStore(STORE_PARTITIONS);
      partitionIds.forEach((rawPid) => {
        const pid = String(rawPid || "").trim();
        if (!pid) return;
        const req = store.get(`${cleanUid}::${pid}`);
        req.onsuccess = () => {
          const existing = req.result as DurablePartitionEntry | undefined;
          if (!existing || !existing.dirty) return;
          if (
            typeof onlyIfOlderThanOrEqualMs === "number" &&
            existing.updatedAtMs > onlyIfOlderThanOrEqualMs
          ) {
            return;
          }
          store.put({
            ...existing,
            dirty: false,
          });
        };
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
};

export const deleteDurablePartitions = async (
  uid?: string | null,
  partitionIds?: string[]
): Promise<void> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest" || !Array.isArray(partitionIds) || partitionIds.length === 0) {
    return;
  }
  const db = await getDurableVaultDb();
  if (!db || !db.objectStoreNames.contains(STORE_PARTITIONS)) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PARTITIONS, "readwrite");
      const store = tx.objectStore(STORE_PARTITIONS);
      partitionIds.forEach((rawPid) => {
        const pid = String(rawPid || "").trim();
        if (!pid) return;
        store.delete(`${cleanUid}::${pid}`);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
};

export const readDurablePartitions = async (
  uid?: string | null,
  panel?: StoragePanelId
): Promise<DurablePartitionEntry[]> => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid || cleanUid === "__guest") return [];
  const db = await getDurableVaultDb();
  if (!db || !db.objectStoreNames.contains(STORE_PARTITIONS)) return [];
  return new Promise<DurablePartitionEntry[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_PARTITIONS, "readonly");
      const store = tx.objectStore(STORE_PARTITIONS);
      const req = panel
        ? store.index("by_uid_panel").getAll([cleanUid, panel])
        : store.index("by_uid").getAll(cleanUid);
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as DurablePartitionEntry[]) : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
};

export const getDurableVaultStats = async (
  uid?: string | null
): Promise<DurableVaultStats> => {
  const empty: DurableVaultStats = {
    partitionCount: 0,
    dirtyCount: 0,
    totalBytes: 0,
    totalKb: 0,
    byPanel: {},
  };
  const rows = await readDurablePartitions(uid);
  if (rows.length === 0) return empty;
  let totalBytes = 0;
  let dirtyCount = 0;
  const byPanel: DurableVaultStats["byPanel"] = {};
  for (const row of rows) {
    const b = Math.max(0, Number(row.byteSize) || 0);
    totalBytes += b;
    if (row.dirty) dirtyCount += 1;
    const p = row.panel || "sppg";
    if (!byPanel[p]) {
      byPanel[p] = { count: 0, dirtyCount: 0, bytes: 0, kb: 0 };
    }
    byPanel[p].count += 1;
    if (row.dirty) byPanel[p].dirtyCount += 1;
    byPanel[p].bytes += b;
    byPanel[p].kb = Math.round((byPanel[p].bytes / 1024) * 10) / 10;
  }
  return {
    partitionCount: rows.length,
    dirtyCount,
    totalBytes,
    totalKb: Math.round((totalBytes / 1024) * 10) / 10,
    byPanel,
  };
};
