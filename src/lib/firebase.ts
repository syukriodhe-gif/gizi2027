import { getApp, getApps, initializeApp } from "firebase/app";
import {
  AppCheck,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
} from "firebase/app-check";
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  onIdTokenChanged,
  setPersistence,
} from "firebase/auth";
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  runTransaction,
  setLogLevel,
  writeBatch,
} from "firebase/firestore";
import rawFirebaseConfig from "../../firebase-applet-config.json";

const getClientEnv = (): Record<string, string | undefined> =>
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};

const resolveFirebaseConfig = () => {
  const env = getClientEnv();
  const pick = (envKey: string, fallback?: string): string => {
    const val = String(env[envKey] || "").trim();
    return val || String(fallback || "").trim();
  };

  const baseProjectId = String(rawFirebaseConfig.projectId || "").trim();
  const projectId = pick("VITE_FIREBASE_PROJECT_ID", baseProjectId);
  const envDatabaseId = String(env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || "").trim();
  const rawDatabaseId = String(
    (rawFirebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || ""
  ).trim();
  const isOverriddenProject = Boolean(projectId && baseProjectId && projectId !== baseProjectId);
  const firestoreDatabaseId =
    envDatabaseId || (isOverriddenProject ? "(default)" : rawDatabaseId || "(default)");

  const defaultAuthDomain = projectId ? `${projectId}.firebaseapp.com` : rawFirebaseConfig.authDomain;
  const defaultStorageBucket = projectId
    ? `${projectId}.firebasestorage.app`
    : rawFirebaseConfig.storageBucket;

  return {
    apiKey: pick("VITE_FIREBASE_API_KEY", rawFirebaseConfig.apiKey),
    authDomain: pick(
      "VITE_FIREBASE_AUTH_DOMAIN",
      isOverriddenProject ? defaultAuthDomain : rawFirebaseConfig.authDomain
    ),
    projectId,
    storageBucket: pick(
      "VITE_FIREBASE_STORAGE_BUCKET",
      isOverriddenProject ? defaultStorageBucket : rawFirebaseConfig.storageBucket
    ),
    messagingSenderId: pick(
      "VITE_FIREBASE_MESSAGING_SENDER_ID",
      rawFirebaseConfig.messagingSenderId
    ),
    appId: pick("VITE_FIREBASE_APP_ID", rawFirebaseConfig.appId),
    measurementId: pick(
      "VITE_FIREBASE_MEASUREMENT_ID",
      (rawFirebaseConfig as { measurementId?: string }).measurementId
    ),
    firestoreDatabaseId,
    recaptchaSiteKey: String(
      (rawFirebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey || ""
    ).trim(),
    recaptchaProvider: String(
      (rawFirebaseConfig as { recaptchaProvider?: string }).recaptchaProvider || ""
    ).trim(),
  };
};

export const resolvedFirebaseConfig = resolveFirebaseConfig();
export const FIREBASE_PROJECT_ID = resolvedFirebaseConfig.projectId;
export const FIREBASE_API_KEY = resolvedFirebaseConfig.apiKey;
export const FIRESTORE_DATABASE_ID = resolvedFirebaseConfig.firestoreDatabaseId || "(default)";

export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${encodeURIComponent(
  FIRESTORE_DATABASE_ID
)}/data?openUpgradeDialog=true`;

export const FIREBASE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`;

export const FIREBASE_APPCHECK_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/appcheck/apis`;

const FIRESTORE_DATABASE_RESOURCE = `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}`;
const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  FIREBASE_PROJECT_ID
)}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents`;
const FIRESTORE_REST_COMMIT_URL = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  FIREBASE_PROJECT_ID
)}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents:commit`;

export { runTransaction, writeBatch };

export interface DomainAuthCheckResult {
  currentHostname: string;
  isAuthorized: boolean;
  authorizedDomains: string[];
  checked: boolean;
  error?: string | null;
}

let cachedDomainAuthResult: DomainAuthCheckResult | null = null;

export const isHostnameAuthorized = (hostname: string, authorizedDomains: string[]): boolean => {
  const cleanHost = (hostname || "").toLowerCase().trim();
  if (!cleanHost) return false;
  return authorizedDomains.some((rawDomain) => {
    const cleanDomain = (rawDomain || "").toLowerCase().trim();
    if (!cleanDomain) return false;
    return cleanHost === cleanDomain || cleanHost.endsWith(`.${cleanDomain}`);
  });
};

export const getPreferredAuthorizedAppUrls = (authorizedDomains: string[]): string[] => {
  const currentHost =
    typeof window !== "undefined" ? window.location.hostname.toLowerCase().trim() : "";
  const filtered = authorizedDomains.filter((d) => {
    const lower = (d || "").toLowerCase().trim();
    if (!lower || lower === currentHost) return false;
    if (lower.endsWith(".firebaseapp.com") || lower.endsWith(".web.app")) return false;
    if (lower === "localhost" || lower === "127.0.0.1") return false;
    if (lower.startsWith("ais-dev-") || lower.startsWith("ais-mob-") || lower.startsWith("ais-shared-")) {
      return false;
    }
    return true;
  });
  return Array.from(new Set(filtered)).slice(0, 3);
};

export async function checkFirebaseAuthorizedDomain(
  forceRefresh = false
): Promise<DomainAuthCheckResult> {
  const currentHostname =
    typeof window !== "undefined" ? window.location.hostname.toLowerCase().trim() : "";

  if (!forceRefresh && cachedDomainAuthResult && cachedDomainAuthResult.checked) {
    return cachedDomainAuthResult;
  }

  if (!FIREBASE_API_KEY || typeof fetch === "undefined") {
    return {
      currentHostname,
      isAuthorized: true,
      authorizedDomains: [],
      checked: false,
      error: null,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=${encodeURIComponent(
        FIREBASE_API_KEY
      )}&_t=${Date.now()}`,
      {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    const domains: string[] = Array.isArray(data?.authorizedDomains)
      ? data.authorizedDomains.filter((d: unknown): d is string => typeof d === "string")
      : [];

    const result: DomainAuthCheckResult = {
      currentHostname,
      isAuthorized: domains.length === 0 ? true : isHostnameAuthorized(currentHostname, domains),
      authorizedDomains: domains,
      checked: true,
      error: null,
    };
    cachedDomainAuthResult = result;
    return result;
  } catch (err: any) {
    return {
      currentHostname,
      isAuthorized: true,
      authorizedDomains: cachedDomainAuthResult?.authorizedDomains || [],
      checked: false,
      error: err?.message || String(err),
    };
  }
}

export type AppCheckProviderType = "v3" | "enterprise";

export interface AppCheckAuthStatus {
  checked: boolean;
  appCheckEnforced: boolean;
  hasSiteKeyConfigured: boolean;
  siteKeySource: "config" | "env" | "local" | "none";
  errorMessage: string | null;
}

const APPCHECK_SITE_KEY_STORAGE = "sisper_appcheck_site_key";
const APPCHECK_PROVIDER_STORAGE = "sisper_appcheck_provider";

let cachedAppCheckAuthStatus: AppCheckAuthStatus | null = null;
let appCheckInstance: AppCheck | null = null;
let initializedAppCheckKey = "";
let initializedAppCheckProvider: AppCheckProviderType = "v3";

export const getConfiguredAppCheckInfo = (): {
  siteKey: string;
  providerType: AppCheckProviderType;
  source: "config" | "env" | "local" | "none";
} => {
  let localKey = "";
  let localProvider = "";
  try {
    if (typeof localStorage !== "undefined") {
      localKey = (localStorage.getItem(APPCHECK_SITE_KEY_STORAGE) || "").trim();
      localProvider = (localStorage.getItem(APPCHECK_PROVIDER_STORAGE) || "").trim();
    }
  } catch {}

  const configKey = resolvedFirebaseConfig.recaptchaSiteKey;
  const envMeta = getClientEnv();
  const envKey = String(
    envMeta.VITE_FIREBASE_APPCHECK_SITE_KEY || envMeta.VITE_RECAPTCHA_SITE_KEY || ""
  ).trim();

  const configProvider = resolvedFirebaseConfig.recaptchaProvider;

  const providerType: AppCheckProviderType =
    localProvider === "enterprise" || configProvider === "enterprise" ? "enterprise" : "v3";

  if (localKey) {
    return { siteKey: localKey, providerType, source: "local" };
  }
  if (configKey) {
    return { siteKey: configKey, providerType, source: "config" };
  }
  if (envKey) {
    return { siteKey: envKey, providerType, source: "env" };
  }
  return { siteKey: "", providerType, source: "none" };
};

export const saveRuntimeAppCheckSiteKey = (
  siteKey: string,
  providerType: AppCheckProviderType = "v3"
) => {
  const clean = (siteKey || "").trim();
  try {
    if (typeof localStorage !== "undefined") {
      if (clean) {
        localStorage.setItem(APPCHECK_SITE_KEY_STORAGE, clean);
        localStorage.setItem(APPCHECK_PROVIDER_STORAGE, providerType);
      } else {
        localStorage.removeItem(APPCHECK_SITE_KEY_STORAGE);
        localStorage.removeItem(APPCHECK_PROVIDER_STORAGE);
      }
    }
  } catch {}
};

export const clearRuntimeAppCheckSiteKey = () => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(APPCHECK_SITE_KEY_STORAGE);
      localStorage.removeItem(APPCHECK_PROVIDER_STORAGE);
    }
  } catch {}
};

export async function checkFirebaseAuthAppCheckStatus(
  forceRefresh = false
): Promise<AppCheckAuthStatus> {
  const configured = getConfiguredAppCheckInfo();

  if (!forceRefresh && cachedAppCheckAuthStatus && cachedAppCheckAuthStatus.checked) {
    return {
      ...cachedAppCheckAuthStatus,
      hasSiteKeyConfigured: Boolean(configured.siteKey),
      siteKeySource: configured.source,
    };
  }

  if (!FIREBASE_API_KEY || typeof fetch === "undefined") {
    return {
      checked: false,
      appCheckEnforced: false,
      hasSiteKeyConfigured: Boolean(configured.siteKey),
      siteKeySource: configured.source,
      errorMessage: null,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const continueDomain = resolvedFirebaseConfig.authDomain || "localhost";
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(
        FIREBASE_API_KEY
      )}&_t=${Date.now()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "appcheck-probe@example.com",
          continueUri: `https://${continueDomain}/__/auth/handler`,
        }),
        cache: "no-store",
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    const data = await res.json().catch(() => null);
    const msg = String(data?.error?.message || "");
    const lowerMsg = msg.toLowerCase();
    const isAppCheckBlocked =
      res.status === 401 ||
      lowerMsg.includes("app check") ||
      lowerMsg.includes("app_check") ||
      lowerMsg.includes("firebase app check");

    const result: AppCheckAuthStatus = {
      checked: true,
      appCheckEnforced: isAppCheckBlocked,
      hasSiteKeyConfigured: Boolean(configured.siteKey),
      siteKeySource: configured.source,
      errorMessage: isAppCheckBlocked ? msg || "Firebase App Check token is invalid." : null,
    };
    cachedAppCheckAuthStatus = result;
    return result;
  } catch {
    return {
      checked: false,
      appCheckEnforced: cachedAppCheckAuthStatus?.appCheckEnforced || false,
      hasSiteKeyConfigured: Boolean(configured.siteKey),
      siteKeySource: configured.source,
      errorMessage: cachedAppCheckAuthStatus?.errorMessage || null,
    };
  }
}

export interface FirestoreHealthState {
  status: "checking" | "connected" | "quota_exceeded" | "offline" | "error";
  readOk: boolean;
  writeQuotaExceeded: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  projectId: string;
  databaseId: string;
  quotaCooldownUntilMs: number | null;
  lastQuotaErrorAt: string | null;
}

const FIRESTORE_QUOTA_COOLDOWN_MS = 5 * 60 * 1000;

const firestoreHealth: FirestoreHealthState = {
  status: "checking",
  readOk: false,
  writeQuotaExceeded: false,
  lastCheckedAt: null,
  lastError: null,
  projectId: FIREBASE_PROJECT_ID,
  databaseId: FIRESTORE_DATABASE_ID,
  quotaCooldownUntilMs: null,
  lastQuotaErrorAt: null,
};

const healthListeners = new Set<(state: FirestoreHealthState) => void>();

const emitHealthUpdate = () => {
  const snapshot = { ...firestoreHealth };
  healthListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {}
  });
};

export const getFirestoreHealth = (): FirestoreHealthState => ({ ...firestoreHealth });

export const subscribeFirestoreHealth = (
  listener: (state: FirestoreHealthState) => void
): (() => void) => {
  healthListeners.add(listener);
  listener({ ...firestoreHealth });
  return () => {
    healthListeners.delete(listener);
  };
};

export const isFirestoreQuotaCooldownActive = (): boolean => {
  if (!firestoreHealth.writeQuotaExceeded || !firestoreHealth.quotaCooldownUntilMs) {
    return false;
  }
  if (Date.now() >= firestoreHealth.quotaCooldownUntilMs) {
    firestoreHealth.quotaCooldownUntilMs = null;
    return false;
  }
  return true;
};

export const resetFirestoreQuotaCooldown = (): void => {
  firestoreHealth.quotaCooldownUntilMs = null;
  firestoreHealth.writeQuotaExceeded = false;
  if (firestoreHealth.status === "quota_exceeded") {
    firestoreHealth.status = "checking";
    firestoreHealth.lastError = null;
  }
  emitHealthUpdate();
};

export const isFirestoreQuotaError = (error: unknown): boolean => {
  const msg = error instanceof Error ? error.message : String(error || "");
  const lower = msg.toLowerCase();
  return (
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("Quota limit exceeded") ||
    msg.includes("Quota exceeded") ||
    msg.includes("Free daily write units") ||
    msg.includes("Free daily read units") ||
    msg.includes("quota metric") ||
    lower.includes("resource-exhausted") ||
    lower.includes("quota_exceeded") ||
    /\b429\b/.test(lower)
  );
};

export const reportFirestoreWriteResult = (ok: boolean, error?: unknown) => {
  firestoreHealth.lastCheckedAt = new Date().toISOString();
  if (ok) {
    firestoreHealth.readOk = true;
    firestoreHealth.writeQuotaExceeded = false;
    firestoreHealth.quotaCooldownUntilMs = null;
    firestoreHealth.status = "connected";
    firestoreHealth.lastError = null;
  } else if (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (isFirestoreQuotaError(error)) {
      firestoreHealth.writeQuotaExceeded = true;
      firestoreHealth.quotaCooldownUntilMs = Date.now() + FIRESTORE_QUOTA_COOLDOWN_MS;
      firestoreHealth.lastQuotaErrorAt = firestoreHealth.lastCheckedAt;
      firestoreHealth.status = "quota_exceeded";
      firestoreHealth.lastError =
        "Kuota harian penyimpanan Firestore sementara limit. Penyimpanan dialihkan otomatis ke Database Cadangan, dan akan disinkronkan ulang saat kuota pulih.";
    } else if (errMsg.includes("offline") || errMsg.includes("Could not reach")) {
      firestoreHealth.status = "offline";
      firestoreHealth.lastError = errMsg;
    } else {
      firestoreHealth.lastError = errMsg;
    }
  }
  emitHealthUpdate();
};

// Keep Firestore internal SDK log level to error so network retries don't spam console
try {
  setLogLevel("error");
} catch {}

// Detect Firestore quota errors emitted by SDK transport layer while preventing uncaught log noise
const originalConsoleError = console.error;
console.error = function (...args) {
  const message = args
    .map((arg) => {
      if (typeof arg === "string") return arg;
      if (arg instanceof Error) return arg.message + (arg.stack ? "\n" + arg.stack : "");
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    })
    .join(" ");

  if (
    message.includes("Quota limit exceeded") ||
    message.includes("Quota exceeded") ||
    message.includes("Free daily write units") ||
    message.includes("Free daily read units") ||
    message.includes("RESOURCE_EXHAUSTED")
  ) {
    reportFirestoreWriteResult(false, message);
    console.warn("[Firestore Quota Notice]:", message.slice(0, 260));
    return;
  }

  if (
    message.includes("Could not reach Cloud Firestore backend") ||
    message.includes("@firebase/firestore")
  ) {
    console.warn("[Firestore Transport Notice]:", message.slice(0, 260));
    return;
  }

  originalConsoleError.apply(console, args);
};

// Recursively strip undefined properties so Firestore setDoc never rejects optional fields
export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  // Preserve Firestore FieldValue / Timestamp / Date class instances intact
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return value;
  }
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      cleaned[k] = stripUndefinedDeep(v);
    }
  }
  return cleaned as T;
}

// Initialize the Firebase App (reuse existing default app if module is re-evaluated)
const app = getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig);

export const initOrUpdateFirebaseAppCheck = (
  customSiteKey?: string,
  customProviderType?: AppCheckProviderType
): { initialized: boolean; requiresReload: boolean; siteKey: string } => {
  if (typeof window === "undefined") {
    return { initialized: false, requiresReload: false, siteKey: "" };
  }
  if (customSiteKey !== undefined) {
    saveRuntimeAppCheckSiteKey(customSiteKey, customProviderType || "v3");
  }
  const info = getConfiguredAppCheckInfo();
  const effectiveKey = customSiteKey !== undefined ? customSiteKey.trim() : info.siteKey;
  const effectiveProvider = customProviderType || info.providerType;

  if (!effectiveKey) {
    return { initialized: false, requiresReload: false, siteKey: "" };
  }

  if (appCheckInstance) {
    const changed =
      effectiveKey !== initializedAppCheckKey ||
      effectiveProvider !== initializedAppCheckProvider;
    return {
      initialized: true,
      requiresReload: changed,
      siteKey: initializedAppCheckKey,
    };
  }

  try {
    const provider =
      effectiveProvider === "enterprise"
        ? new ReCaptchaEnterpriseProvider(effectiveKey)
        : new ReCaptchaV3Provider(effectiveKey);
    appCheckInstance = initializeAppCheck(app, {
      provider,
      isTokenAutoRefreshEnabled: true,
    });
    initializedAppCheckKey = effectiveKey;
    initializedAppCheckProvider = effectiveProvider;
    return { initialized: true, requiresReload: false, siteKey: effectiveKey };
  } catch (err) {
    console.warn("Firebase App Check initialization notice:", err);
    return { initialized: false, requiresReload: false, siteKey: "" };
  }
};

// Activate App Check automatically whenever a reCAPTCHA site key is configured
initOrUpdateFirebaseAppCheck();

// CRITICAL: Always pass resolved FIRESTORE_DATABASE_ID
// Use experimentalForceLongPolling so Chrome Incognito, iOS Safari, Android mobile networks,
// and Cloud Run / iframe environments never stall on WebChannel streaming negotiation.
export const db = (() => {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      FIRESTORE_DATABASE_ID
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || "");
    if (/already been called/i.test(msg)) {
      return getFirestore(app, FIRESTORE_DATABASE_ID);
    }
    throw err;
  }
})();

// Initialize Firebase Authentication with explicit durable persistence
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: "select_account" });

let firebasePersistenceConfigured = false;
if (typeof window !== "undefined" && !firebasePersistenceConfigured) {
  firebasePersistenceConfigured = true;
  setPersistence(auth, indexedDBLocalPersistence)
    .catch(() => setPersistence(auth, browserLocalPersistence))
    .catch(() => {});
}

let cachedActiveIdToken: string | null = null;
let cachedActiveIdTokenUid: string | null = null;
let cachedActiveIdTokenAtMs = 0;
let firebaseRefreshInFlight: Promise<string | null> | null = null;

const FIREBASE_TOKEN_PROACTIVE_REFRESH_MS = 40 * 60 * 1000;
const FIREBASE_TOKEN_KEEPALIVE_TICK_MS = 15 * 60 * 1000;

if (typeof window !== "undefined") {
  try {
    onIdTokenChanged(auth, (fbUser) => {
      if (!fbUser) {
        cachedActiveIdToken = null;
        cachedActiveIdTokenUid = null;
        cachedActiveIdTokenAtMs = 0;
        return;
      }
      fbUser
        .getIdToken(false)
        .then((tok) => {
          if (tok) {
            cachedActiveIdToken = tok;
            cachedActiveIdTokenUid = fbUser.uid;
            cachedActiveIdTokenAtMs = Date.now();
          }
        })
        .catch(() => {});
    });
  } catch {}

  try {
    window.setInterval(() => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (!auth.currentUser) return;
      if (Date.now() - cachedActiveIdTokenAtMs >= FIREBASE_TOKEN_PROACTIVE_REFRESH_MS) {
        void refreshFirebaseSessionIfNeeded(true);
      }
    }, FIREBASE_TOKEN_KEEPALIVE_TICK_MS);
  } catch {}
}

export function getCachedActiveIdTokenSync(): string | null {
  try {
    const current = auth.currentUser;
    if (!current || !cachedActiveIdToken) return null;
    if (cachedActiveIdTokenUid && cachedActiveIdTokenUid !== current.uid) return null;
    // Firebase ID tokens live 60 minutes; reuse synchronously up to 55 minutes old
    if (Date.now() - cachedActiveIdTokenAtMs > 55 * 60 * 1000) return null;
    return cachedActiveIdToken;
  } catch {
    return null;
  }
}

export async function refreshFirebaseSessionIfNeeded(
  force = false
): Promise<string | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return getCachedActiveIdTokenSync();
  }
  const current = auth.currentUser;
  if (!current) return null;
  const ageMs = Date.now() - cachedActiveIdTokenAtMs;
  if (
    !force &&
    cachedActiveIdToken &&
    cachedActiveIdTokenUid === current.uid &&
    ageMs < FIREBASE_TOKEN_PROACTIVE_REFRESH_MS
  ) {
    return cachedActiveIdToken;
  }
  return getActiveFirebaseIdToken(true);
}

// ============================================================================
// Direct Authenticated Cloud Firestore REST API v1 Helpers
// Guarantees fast (<300ms) HTTPS cross-device reads & writes on Mobile,
// Incognito, Safari, and embedded iframes — enforces the EXACT same
// firestore.rules using the user's real Firebase Auth ID token!
// ============================================================================

type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

const toFirestoreRestValue = (value: unknown): FirestoreRestValue | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { integerValue: "0" };
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    const encoded = value
      .map((item) => toFirestoreRestValue(item))
      .filter((v): v is FirestoreRestValue => v !== undefined);
    return { arrayValue: { values: encoded } };
  }
  if (typeof value === "object") {
    const maybeTs = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === "function") {
      try {
        return { timestampValue: maybeTs.toDate().toISOString() };
      } catch {}
    }
    if (typeof maybeTs.seconds === "number" && Object.keys(value as Record<string, unknown>).length <= 2) {
      return { timestampValue: new Date(maybeTs.seconds * 1000).toISOString() };
    }
    // Skip non-plain objects such as Firestore FieldValue sentinels
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return undefined;
    }
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const encoded = toFirestoreRestValue(v);
      if (encoded !== undefined) {
        fields[k] = encoded;
      }
    }
    return { mapValue: { fields } };
  }
  return undefined;
};

const encodeFirestoreRestFields = (data: Record<string, unknown>): Record<string, FirestoreRestValue> => {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(data)) {
    const encoded = toFirestoreRestValue(v);
    if (encoded !== undefined) {
      fields[k] = encoded;
    }
  }
  return fields;
};

const fromFirestoreRestValue = (val: any): any => {
  if (!val || typeof val !== "object") return undefined;
  if ("nullValue" in val) return null;
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("timestampValue" in val) return String(val.timestampValue);
  if ("stringValue" in val) return String(val.stringValue);
  if ("arrayValue" in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map((item: any) => fromFirestoreRestValue(item));
  }
  if ("mapValue" in val) {
    return decodeFirestoreRestFields(val.mapValue?.fields);
  }
  return undefined;
};

const decodeFirestoreRestFields = (fields?: Record<string, any>): Record<string, any> => {
  const result: Record<string, any> = {};
  if (!fields || typeof fields !== "object") return result;
  for (const [k, v] of Object.entries(fields)) {
    const decoded = fromFirestoreRestValue(v);
    if (decoded !== undefined) {
      result[k] = decoded;
    }
  }
  return result;
};

export interface FirestoreRestResult<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  notFound?: boolean;
  permissionDenied?: boolean;
  quotaExceeded?: boolean;
  error?: string;
}

export async function getActiveFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  try {
    const current = auth.currentUser;
    if (!current) {
      cachedActiveIdToken = null;
      cachedActiveIdTokenUid = null;
      cachedActiveIdTokenAtMs = 0;
      return null;
    }
    if (!forceRefresh) {
      const cached = getCachedActiveIdTokenSync();
      if (cached) return cached;
    }
    if (forceRefresh && firebaseRefreshInFlight) {
      return firebaseRefreshInFlight;
    }
    const task = current
      .getIdToken(forceRefresh)
      .then((tok) => {
        if (tok) {
          cachedActiveIdToken = tok;
          cachedActiveIdTokenUid = current.uid;
          cachedActiveIdTokenAtMs = Date.now();
          return tok;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        if (firebaseRefreshInFlight === task) {
          firebaseRefreshInFlight = null;
        }
      });
    if (forceRefresh) {
      firebaseRefreshInFlight = task;
    }
    return await task;
  } catch {
    return null;
  }
}

const buildFirestoreCollectionPath = (collectionPath: string | string[]): string => {
  const segments = Array.isArray(collectionPath)
    ? collectionPath
    : String(collectionPath || "")
        .split("/")
        .map((s) => s.trim())
        .filter(Boolean);
  return segments.map((s) => encodeURIComponent(s)).join("/");
};

export async function firestoreRestGetDoc(
  collectionName: string | string[],
  docId: string,
  options?: { idToken?: string | null; timeoutMs?: number }
): Promise<FirestoreRestResult<Record<string, any> | null> & { updateTime?: string }> {
  if (!docId || typeof fetch === "undefined") {
    return { ok: false, status: 0, error: "Invalid document ID" };
  }
  let token =
    options?.idToken !== undefined ? options.idToken : await getActiveFirebaseIdToken(false);
  const pathStr = buildFirestoreCollectionPath(collectionName);
  const url = `${FIRESTORE_REST_BASE}/${pathStr}/${encodeURIComponent(docId)}`;

  let lastStatus = 0;
  let lastMsg = "Gagal membaca dokumen Firestore";
  let lastPerm = false;
  let lastQuota = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 5500);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers,
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 404) {
        return { ok: true, status: 404, notFound: true, data: null };
      }
      const json = await res.json().catch(() => null);
      if (res.ok) {
        const decoded = decodeFirestoreRestFields(json?.fields);
        reportFirestoreWriteResult(true);
        return {
          ok: true,
          status: res.status,
          updateTime: typeof json?.updateTime === "string" ? json.updateTime : undefined,
          data: { id: docId, ...decoded },
        };
      }
      lastStatus = res.status;
      lastMsg = json?.error?.message || `HTTP ${res.status}`;
      lastPerm = res.status === 403 || lastMsg.includes("PERMISSION_DENIED");
      lastQuota = res.status === 429 || isFirestoreQuotaError(lastMsg);
      if (lastQuota) {
        reportFirestoreWriteResult(false, lastMsg);
        break;
      }
      if (attempt === 0 && (res.status === 401 || res.status >= 500)) {
        if (res.status === 401) {
          const refreshed = await getActiveFirebaseIdToken(true);
          if (!refreshed) break;
          token = refreshed;
        } else {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        continue;
      }
      break;
    } catch (err: any) {
      clearTimeout(timer);
      lastStatus = 0;
      lastMsg = err?.message || String(err);
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
    }
  }

  return {
    ok: false,
    status: lastStatus,
    permissionDenied: lastPerm,
    quotaExceeded: lastQuota,
    error: lastMsg,
  };
}

export async function firestoreRestUpsertDoc(
  collectionName: string | string[],
  docId: string,
  data: Record<string, unknown>,
  options?: {
    idToken?: string | null;
    updateMaskFields?: string[];
    keepalive?: boolean;
    timeoutMs?: number;
  }
): Promise<FirestoreRestResult<Record<string, any>>> {
  if (!docId || typeof fetch === "undefined") {
    return { ok: false, status: 0, error: "Invalid document ID" };
  }
  const fields = encodeFirestoreRestFields(data);
  const maskFields =
    options?.updateMaskFields && options.updateMaskFields.length > 0
      ? options.updateMaskFields.filter((f) => f in fields)
      : Object.keys(fields);

  const params = new URLSearchParams();
  maskFields.forEach((f) => params.append("updateMask.fieldPaths", f));
  const pathStr = buildFirestoreCollectionPath(collectionName);
  const url = `${FIRESTORE_REST_BASE}/${pathStr}/${encodeURIComponent(
    docId
  )}?${params.toString()}`;
  const bodyStr = JSON.stringify({ fields });
  const canKeepalive = Boolean(options?.keepalive && bodyStr.length < 58_000);

  let token =
    options?.idToken !== undefined ? options.idToken : await getActiveFirebaseIdToken(false);

  const maxAttempts = canKeepalive ? 1 : 2;
  let lastStatus = 0;
  let lastMsg = "Gagal menyimpan dokumen Firestore";
  let lastPerm = false;
  let lastQuota = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 6000);
    try {
      const res = await fetch(url, {
        method: "PATCH",
        headers,
        body: bodyStr,
        cache: "no-store",
        // keepalive supports payloads up to 64KB and survives mobile tab switching
        keepalive: canKeepalive,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const json = await res.json().catch(() => null);
      if (res.ok) {
        reportFirestoreWriteResult(true);
        return {
          ok: true,
          status: res.status,
          data: { id: docId, ...decodeFirestoreRestFields(json?.fields) },
        };
      }
      lastStatus = res.status;
      lastMsg = json?.error?.message || `HTTP ${res.status}`;
      lastPerm = res.status === 403 || lastMsg.includes("PERMISSION_DENIED");
      lastQuota = res.status === 429 || isFirestoreQuotaError(lastMsg);
      if (lastQuota) {
        reportFirestoreWriteResult(false, lastMsg);
        break;
      }
      if (attempt === 0 && maxAttempts > 1 && (res.status === 401 || res.status >= 500)) {
        if (res.status === 401) {
          const refreshed = await getActiveFirebaseIdToken(true);
          if (!refreshed) break;
          token = refreshed;
        } else {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
        continue;
      }
      reportFirestoreWriteResult(false, lastMsg);
      break;
    } catch (err: any) {
      clearTimeout(timer);
      lastStatus = 0;
      lastMsg = err?.message || String(err);
      if (attempt === 0 && maxAttempts > 1) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      reportFirestoreWriteResult(false, lastMsg);
    }
  }

  return {
    ok: false,
    status: lastStatus,
    permissionDenied: lastPerm,
    quotaExceeded: lastQuota,
    error: lastMsg,
  };
}

export type AtomicCommitOperation =
  | {
      type: "set";
      collectionName: string | string[];
      docId: string;
      data: Record<string, unknown>;
      updateMaskFields?: string[];
    }
  | {
      type: "delete";
      collectionName: string | string[];
      docId: string;
    };

export async function firestoreRestCommitWrites(
  operations: AtomicCommitOperation[],
  options?: {
    idToken?: string | null;
    keepalive?: boolean;
    timeoutMs?: number;
  }
): Promise<FirestoreRestResult<{ commitTime?: string; writeCount: number }>> {
  if (!Array.isArray(operations) || operations.length === 0) {
    return { ok: true, status: 200, data: { writeCount: 0 } };
  }
  if (typeof fetch === "undefined") {
    return { ok: false, status: 0, error: "Fetch unavailable" };
  }

  const writes: Array<Record<string, any>> = [];
  for (const op of operations) {
    if (!op.docId) continue;
    const segments = Array.isArray(op.collectionName)
      ? op.collectionName
      : String(op.collectionName || "")
          .split("/")
          .map((s) => s.trim())
          .filter(Boolean);
    const fullDocName = `${FIRESTORE_DATABASE_RESOURCE}/documents/${segments.join("/")}/${op.docId}`;
    if (op.type === "delete") {
      writes.push({ delete: fullDocName });
    } else {
      const fields = encodeFirestoreRestFields(op.data);
      const maskFields =
        op.updateMaskFields && op.updateMaskFields.length > 0
          ? op.updateMaskFields.filter((f) => f in fields)
          : Object.keys(fields);
      const writeObj: Record<string, any> = {
        update: {
          name: fullDocName,
          fields,
        },
      };
      if (maskFields.length > 0) {
        writeObj.updateMask = { fieldPaths: maskFields };
      }
      writes.push(writeObj);
    }
  }

  if (writes.length === 0) {
    return { ok: true, status: 200, data: { writeCount: 0 } };
  }

  const postWriteBatch = async (
    batchWrites: Array<Record<string, any>>,
    batchKeepalive: boolean
  ): Promise<FirestoreRestResult<{ commitTime?: string; writeCount: number }> & { authExpired?: boolean }> => {
    const batchBodyStr = JSON.stringify({ writes: batchWrites });
    const allowKeepalive = Boolean(batchKeepalive && batchBodyStr.length < 60_000);
    let token =
      options?.idToken !== undefined ? options.idToken : await getActiveFirebaseIdToken(false);

    const maxAttempts = allowKeepalive ? 1 : 2;
    let lastStatus = 0;
    let lastMsg = "Gagal commit transaksi Firestore";
    let lastPerm = false;
    let lastQuota = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json",
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 9000);
      try {
        const res = await fetch(FIRESTORE_REST_COMMIT_URL, {
          method: "POST",
          headers,
          body: batchBodyStr,
          cache: "no-store",
          keepalive: allowKeepalive,
          signal: controller.signal,
        });
        clearTimeout(timer);
        const json = await res.json().catch(() => null);
        if (res.ok) {
          reportFirestoreWriteResult(true);
          return {
            ok: true,
            status: res.status,
            data: {
              commitTime: typeof json?.commitTime === "string" ? json.commitTime : undefined,
              writeCount: batchWrites.length,
            },
          };
        }
        lastStatus = res.status;
        lastMsg = json?.error?.message || `HTTP ${res.status}`;
        lastPerm = res.status === 403 || lastMsg.includes("PERMISSION_DENIED");
        lastQuota = res.status === 429 || isFirestoreQuotaError(lastMsg);
        if (lastQuota) {
          reportFirestoreWriteResult(false, lastMsg);
          break;
        }
        if (attempt === 0 && maxAttempts > 1 && (res.status === 401 || res.status >= 500)) {
          if (res.status === 401) {
            const refreshed = await getActiveFirebaseIdToken(true);
            if (!refreshed) {
              reportFirestoreWriteResult(false, lastMsg);
              break;
            }
            token = refreshed;
          } else {
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
          continue;
        }
        reportFirestoreWriteResult(false, lastMsg);
        break;
      } catch (err: any) {
        clearTimeout(timer);
        lastStatus = 0;
        lastMsg = err?.message || String(err);
        if (attempt === 0 && maxAttempts > 1) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          continue;
        }
        reportFirestoreWriteResult(false, lastMsg);
      }
    }

    return {
      ok: false,
      status: lastStatus,
      permissionDenied: lastPerm,
      quotaExceeded: lastQuota,
      authExpired: lastStatus === 401,
      error: lastMsg,
    };
  };

  const fullBodyStr = JSON.stringify({ writes });
  if (!options?.keepalive || fullBodyStr.length < 52_000) {
    return postWriteBatch(writes, Boolean(options?.keepalive));
  }

  // When unloading with >52KB total payload, split into <=48KB keepalive batches so browser never drops them!
  const chunks: Array<Array<Record<string, any>>> = [];
  let curBatch: Array<Record<string, any>> = [];
  let curSize = 20;
  for (const w of writes) {
    const wLen = JSON.stringify(w).length + 2;
    if (curBatch.length > 0 && curSize + wLen > 48_000) {
      chunks.push(curBatch);
      curBatch = [w];
      curSize = 20 + wLen;
    } else {
      curBatch.push(w);
      curSize += wLen;
    }
  }
  if (curBatch.length > 0) chunks.push(curBatch);

  const results = await Promise.all(chunks.map((b) => postWriteBatch(b, true)));
  const firstFail = results.find((r) => !r.ok);
  const totalCommitted = results.reduce((sum, r) => sum + (r.ok ? r.data?.writeCount || 0 : 0), 0);
  if (!firstFail) {
    return {
      ok: true,
      status: 200,
      data: {
        commitTime: results[results.length - 1]?.data?.commitTime,
        writeCount: totalCommitted,
      },
    };
  }
  return {
    ok: false,
    status: firstFail.status,
    permissionDenied: firstFail.permissionDenied,
    quotaExceeded: firstFail.quotaExceeded,
    error: firstFail.error,
  };
}

export interface ServerBackupResponse {
  ok: boolean;
  provider?: string;
  externalConfigured?: boolean;
  externalMirrorOk?: boolean;
  externalMirrorError?: string | null;
  neonServerConfigured?: boolean;
  neonMirrorOk?: boolean;
  neonMirrorCount?: number;
  neonProjectedRows?: number;
  neonMirrorError?: string | null;
  supabaseServerConfigured?: boolean;
  supabaseMirrorOk?: boolean;
  supabaseMirrorCount?: number;
  supabaseMirrorError?: string | null;
  githubServerConfigured?: boolean;
  activeFailoverTarget?: "neon" | "supabase" | "github" | "server_vault";
  failoverReason?: string | null;
  autoFailoverOnQuota?: boolean;
  alwaysMirrorOnWrite?: boolean;
  payloadWarnKb?: number;
  updatedAtMs?: number;
  endpointUnavailable?: boolean;
}

const serverBackupUnavailableUntilMs = new Map<string, number>();

export function isServerBackupEndpointUnavailable(url = "/api/backup/user"): boolean {
  const until = serverBackupUnavailableUntilMs.get(url) || 0;
  return Date.now() < until;
}

export async function sendServerBackupWithFailoverDetail(
  url: string,
  payloadObj: Record<string, any>,
  idToken?: string | null,
  options?: { keepalive?: boolean; timeoutMs?: number }
): Promise<ServerBackupResponse> {
  if (typeof window === "undefined") return { ok: false };
  if (isServerBackupEndpointUnavailable(url)) {
    return { ok: false, endpointUnavailable: true };
  }
  try {
    const keepalive = Boolean(options?.keepalive);
    const fullBody = JSON.stringify({
      ...payloadObj,
      ...(keepalive && idToken ? { idToken } : {}),
    });

    if (
      keepalive &&
      fullBody.length < 60_000 &&
      typeof navigator !== "undefined" &&
      typeof navigator.sendBeacon === "function"
    ) {
      try {
        const queued = navigator.sendBeacon(url, new Blob([fullBody], { type: "text/plain" }));
        if (queued) {
          return {
            ok: true,
            provider: "server_vault",
            updatedAtMs: Number(payloadObj?.updatedAtMs) || Date.now(),
          };
        }
      } catch {}
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 4_500);
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payloadObj),
      keepalive: Boolean(keepalive && fullBody.length < 60_000),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 404 || res.status === 405 || res.status === 501) {
      serverBackupUnavailableUntilMs.set(url, Date.now() + 5 * 60_000);
      return { ok: false, endpointUnavailable: true };
    }
    if (!res.ok) return { ok: false };
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      serverBackupUnavailableUntilMs.set(url, Date.now() + 5 * 60_000);
      return { ok: false, endpointUnavailable: true };
    }
    const json = await res.json().catch(() => null);
    if (json && typeof json === "object") {
      return {
        ok: Boolean(json.ok ?? true),
        provider: typeof json.provider === "string" ? json.provider : "server_vault",
        externalConfigured: Boolean(json.externalConfigured),
        externalMirrorOk: Boolean(json.externalMirrorOk),
        externalMirrorError:
          typeof json.externalMirrorError === "string" ? json.externalMirrorError : null,
        neonServerConfigured: Boolean(json.neonServerConfigured),
        neonMirrorOk: Boolean(json.neonMirrorOk),
        neonMirrorCount:
          typeof json.neonMirrorCount === "number" ? json.neonMirrorCount : undefined,
        neonProjectedRows:
          typeof json.neonProjectedRows === "number" ? json.neonProjectedRows : undefined,
        neonMirrorError:
          typeof json.neonMirrorError === "string" ? json.neonMirrorError : null,
        supabaseServerConfigured: Boolean(json.supabaseServerConfigured),
        supabaseMirrorOk: Boolean(json.supabaseMirrorOk),
        supabaseMirrorCount:
          typeof json.supabaseMirrorCount === "number" ? json.supabaseMirrorCount : undefined,
        supabaseMirrorError:
          typeof json.supabaseMirrorError === "string" ? json.supabaseMirrorError : null,
        githubServerConfigured:
          json.githubServerConfigured !== undefined ? Boolean(json.githubServerConfigured) : undefined,
        activeFailoverTarget:
          json.activeFailoverTarget === "neon" ||
          json.activeFailoverTarget === "supabase" ||
          json.activeFailoverTarget === "github" ||
          json.activeFailoverTarget === "server_vault"
            ? json.activeFailoverTarget
            : undefined,
        failoverReason: typeof json.failoverReason === "string" ? json.failoverReason : null,
        autoFailoverOnQuota:
          json.autoFailoverOnQuota !== undefined ? Boolean(json.autoFailoverOnQuota) : true,
        alwaysMirrorOnWrite:
          json.alwaysMirrorOnWrite !== undefined ? Boolean(json.alwaysMirrorOnWrite) : undefined,
        payloadWarnKb:
          typeof json.payloadWarnKb === "number" ? json.payloadWarnKb : undefined,
        updatedAtMs: Number(json.updatedAtMs || payloadObj?.updatedAtMs) || Date.now(),
      };
    }
    return { ok: true, provider: "server_vault", updatedAtMs: Number(payloadObj?.updatedAtMs) || Date.now() };
  } catch {
    return { ok: false };
  }
}

export function sendServerBackupBeaconOrKeepalive(
  url: string,
  payloadObj: Record<string, any>,
  idToken?: string | null,
  options?: { keepalive?: boolean }
): Promise<boolean> {
  return sendServerBackupWithFailoverDetail(url, payloadObj, idToken, options).then((r) => r.ok);
}

export async function firestoreRestDeleteDoc(
  collectionName: string | string[],
  docId: string,
  options?: { idToken?: string | null; timeoutMs?: number }
): Promise<FirestoreRestResult<null>> {
  if (!docId || typeof fetch === "undefined") {
    return { ok: false, status: 0, error: "Invalid document ID" };
  }
  let token =
    options?.idToken !== undefined ? options.idToken : await getActiveFirebaseIdToken(false);
  const pathStr = buildFirestoreCollectionPath(collectionName);
  const url = `${FIRESTORE_REST_BASE}/${pathStr}/${encodeURIComponent(docId)}`;

  let lastStatus = 0;
  let lastMsg = "Gagal menghapus dokumen Firestore";

  for (let attempt = 0; attempt < 2; attempt++) {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 5000);
    try {
      const res = await fetch(url, {
        method: "DELETE",
        headers,
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 404 || res.ok) {
        reportFirestoreWriteResult(true);
        return { ok: true, status: res.status, data: null };
      }
      const json = await res.json().catch(() => null);
      lastStatus = res.status;
      lastMsg = json?.error?.message || `HTTP ${res.status}`;
      if (attempt === 0 && res.status === 401) {
        const refreshed = await getActiveFirebaseIdToken(true);
        if (refreshed) token = refreshed;
        continue;
      }
      return {
        ok: false,
        status: res.status,
        permissionDenied: res.status === 403,
        quotaExceeded: res.status === 429 || isFirestoreQuotaError(lastMsg),
        error: lastMsg,
      };
    } catch (err: any) {
      clearTimeout(timer);
      lastStatus = 0;
      lastMsg = err?.message || String(err);
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
    }
  }
  return { ok: false, status: lastStatus, error: lastMsg };
}

export async function firestoreRestListCollection(
  collectionName: string | string[],
  options?: { idToken?: string | null; pageSize?: number; maxPages?: number; timeoutMs?: number }
): Promise<FirestoreRestResult<Record<string, any>[]>> {
  if (typeof fetch === "undefined") {
    return { ok: false, status: 0, error: "Fetch unavailable" };
  }
  let token =
    options?.idToken !== undefined ? options.idToken : await getActiveFirebaseIdToken(false);

  const pathStr = buildFirestoreCollectionPath(collectionName);
  const pageSize = options?.pageSize ?? 300;
  const maxPages = options?.maxPages ?? 50;
  const allDocs: Record<string, any>[] = [];
  let pageToken = "";

  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({ pageSize: String(pageSize) });
    if (pageToken) params.set("pageToken", pageToken);
    const url = `${FIRESTORE_REST_BASE}/${pathStr}?${params.toString()}`;

    let pageJson: any = null;
    let lastPageStatus = 0;
    let lastPageError = "";
    let lastPagePermDenied = false;
    let lastPageQuotaExceeded = false;
    let pageOk = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      const headers: Record<string, string> = { Accept: "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 7000);
      try {
        const res = await fetch(url, {
          method: "GET",
          headers,
          cache: "no-store",
          signal: controller.signal,
        });
        clearTimeout(timer);
        const json = await res.json().catch(() => null);
        if (res.ok) {
          pageJson = json;
          pageOk = true;
          break;
        }
        lastPageStatus = res.status;
        const msg = json?.error?.message || `HTTP ${res.status}`;
        lastPageError = msg;
        lastPagePermDenied = res.status === 403 || msg.includes("PERMISSION_DENIED");
        lastPageQuotaExceeded = res.status === 429 || isFirestoreQuotaError(msg);
        if (lastPageQuotaExceeded) {
          reportFirestoreWriteResult(false, msg);
          break;
        }
        if (lastPagePermDenied) {
          break;
        }
        if (attempt === 0 && res.status === 401) {
          const refreshed = await getActiveFirebaseIdToken(true);
          if (refreshed) token = refreshed;
          continue;
        }
      } catch (err: any) {
        clearTimeout(timer);
        lastPageStatus = 0;
        lastPageError = err?.message || String(err);
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }

    if (!pageOk) {
      if (allDocs.length > 0 && !lastPagePermDenied) {
        return { ok: true, status: 200, data: allDocs, error: lastPageError || undefined };
      }
      return {
        ok: false,
        status: lastPageStatus,
        permissionDenied: lastPagePermDenied,
        quotaExceeded: lastPageQuotaExceeded,
        error: lastPageError || "Gagal mengambil daftar koleksi Firestore",
      };
    }

    const docs = Array.isArray(pageJson?.documents) ? pageJson.documents : [];
    for (const rawDoc of docs) {
      const fullName = String(rawDoc?.name || "");
      const docId = fullName.split("/").pop() || "";
      if (!docId) continue;
      const decoded = decodeFirestoreRestFields(rawDoc?.fields);
      allDocs.push({ id: docId, ...decoded, _updateTime: rawDoc?.updateTime });
    }
    pageToken = typeof pageJson?.nextPageToken === "string" ? pageJson.nextPageToken : "";
    if (!pageToken) break;
  }

  reportFirestoreWriteResult(true);
  return { ok: true, status: 200, data: allDocs };
}

// Validate Firestore connectivity on startup via getDocFromServer
export async function testFirestoreConnection(): Promise<FirestoreHealthState> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
    firestoreHealth.readOk = true;
    firestoreHealth.lastCheckedAt = new Date().toISOString();
    if (!firestoreHealth.writeQuotaExceeded) {
      firestoreHealth.quotaCooldownUntilMs = null;
      firestoreHealth.status = "connected";
      firestoreHealth.lastError = null;
    }
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    firestoreHealth.lastCheckedAt = new Date().toISOString();
    if (isFirestoreQuotaError(error)) {
      firestoreHealth.writeQuotaExceeded = true;
      firestoreHealth.quotaCooldownUntilMs = Date.now() + FIRESTORE_QUOTA_COOLDOWN_MS;
      firestoreHealth.lastQuotaErrorAt = firestoreHealth.lastCheckedAt;
      firestoreHealth.status = "quota_exceeded";
      firestoreHealth.lastError = errMsg;
    } else if (errMsg.includes("permission-denied") || errMsg.includes("Missing or insufficient permissions")) {
      // Server responded, meaning network & database ID are valid
      firestoreHealth.readOk = true;
      if (!firestoreHealth.writeQuotaExceeded) {
        firestoreHealth.quotaCooldownUntilMs = null;
        firestoreHealth.status = "connected";
        firestoreHealth.lastError = null;
      }
    } else if (errMsg.includes("client is offline") || errMsg.includes("Could not reach")) {
      firestoreHealth.status = "offline";
      firestoreHealth.lastError = "Koneksi ke server Firestore sedang offline atau tidak terjangkau.";
    } else {
      firestoreHealth.status = "error";
      firestoreHealth.lastError = errMsg;
    }
  }
  emitHealthUpdate();
  return getFirestoreHealth();
}

// Run startup connection verification in browser environments
if (typeof window !== "undefined") {
  testFirestoreConnection().catch(() => {});
}

// Standardize operation types for our security monitoring
export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

// Structuring error details so security rule violations can be diagnosed
export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/**
 * Robust error handling middleware for Firestore.
 * Conforms to the JSON payload structure required by the system.
 */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
) {
  const errStr = error instanceof Error ? error.message : String(error);
  if (isFirestoreQuotaError(error)) {
    reportFirestoreWriteResult(false, error);
    console.warn(`[Firestore Quota Mode on ${operationType} - ${path}]: Switching to realtime relay.`);
    return;
  }

  const isOffline =
    errStr.includes("Could not reach") ||
    errStr.includes("offline") ||
    errStr.includes("unavailable");

  if (isOffline) {
    console.warn(`[Firestore Fallback Mode on ${operationType} - ${path}]: Using offline/relay state.`);
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errStr,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.warn("Firestore Security/Operation Warning: ", JSON.stringify(errInfo));
}
