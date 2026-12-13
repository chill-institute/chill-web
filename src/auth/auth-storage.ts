import {
  AUTH_FLOW_EXPIRED_ERROR,
  OAUTH_DENIED_ERROR,
  OAUTH_EXCHANGE_FAILED_ERROR,
  PUTIO_UNAVAILABLE_ERROR,
  PUTIO_VERIFICATION_FAILED_ERROR,
  SESSION_EXPIRED_ERROR,
  UNKNOWN_AUTH_ERROR,
} from "@/api/auth-errors";

import {
  USER_SETTINGS_STORAGE_KEY,
  LEGACY_SEARCH_SETTINGS_STORAGE_KEY,
  LEGACY_CATALOG_SETTINGS_STORAGE_KEY,
  INDEXERS_STORAGE_KEY,
} from "@/queries/settings-storage";

const AUTH_TOKEN_STORAGE_KEY = "chill.auth_token";
const AUTH_CALLBACK_STORAGE_KEY = "chill.auth_callback";
const AUTH_CALLBACK_FAILURE_STORAGE_KEY = "chill.auth_callback_failure";
const AUTH_NONCE_STORAGE_KEY = "chill.auth_nonce";
const AUTH_REDIRECT_STORAGE_KEY = "chill.auth_redirect";
const AUTH_NONCE_QUERY_PARAM = "nonce";
const SIGN_IN_PATH = "/sign-in";
const SIGN_OUT_PATH = "/sign-out";
const AUTH_ROUTE_PREFIX = "/auth/";

type AuthRedirectSearch = {
  error: string | undefined;
  callbackUrl: string | undefined;
};

type AuthCallbackFailure = AuthRedirectSearch & {
  requestId: string | undefined;
};

function readBrowserStorage(kind: "localStorage" | "sessionStorage"): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const storage = window[kind];
    return storage ?? null;
  } catch {
    return null;
  }
}

function readStorageItem(kind: "localStorage" | "sessionStorage", key: string): string | null {
  const storage = readBrowserStorage(kind);
  if (!storage) {
    return null;
  }

  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorageItem(kind: "localStorage" | "sessionStorage", key: string, value: string) {
  const storage = readBrowserStorage(kind);
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeStorageItem(kind: "localStorage" | "sessionStorage", key: string) {
  const storage = readBrowserStorage(kind);
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(key);
  } catch {
    /* blocked or unavailable storage */
  }
}

function readStoredToken() {
  const raw = readStorageItem("localStorage", AUTH_TOKEN_STORAGE_KEY);
  const token = raw?.trim() ?? "";
  return token.length > 0 ? token : null;
}

function clearAccountCache() {
  for (const key of [
    USER_SETTINGS_STORAGE_KEY,
    LEGACY_SEARCH_SETTINGS_STORAGE_KEY,
    LEGACY_CATALOG_SETTINGS_STORAGE_KEY,
    INDEXERS_STORAGE_KEY,
  ]) {
    removeStorageItem("localStorage", key);
  }
}

function storeAuthToken(token: string) {
  if (readStoredToken() !== token) clearAccountCache();
  return (
    writeStorageItem("localStorage", AUTH_TOKEN_STORAGE_KEY, token) && readStoredToken() === token
  );
}

function storePendingCallbackURL(url: string) {
  const normalized = normalizeCallbackPath(url);
  if (!normalized) {
    removeStorageItem("sessionStorage", AUTH_CALLBACK_STORAGE_KEY);
    return;
  }
  writeStorageItem("sessionStorage", AUTH_CALLBACK_STORAGE_KEY, normalized);
}

function consumePendingCallbackURL() {
  const stored = readStorageItem("sessionStorage", AUTH_CALLBACK_STORAGE_KEY)?.trim() ?? "";
  removeStorageItem("sessionStorage", AUTH_CALLBACK_STORAGE_KEY);
  return stored.length > 0 ? stored : null;
}

function clearStoredAuthState() {
  clearAccountCache();
  removeStorageItem("localStorage", AUTH_TOKEN_STORAGE_KEY);
  removeStorageItem("sessionStorage", AUTH_CALLBACK_STORAGE_KEY);
  removeStorageItem("sessionStorage", AUTH_CALLBACK_FAILURE_STORAGE_KEY);
  removeStorageItem("sessionStorage", AUTH_NONCE_STORAGE_KEY);
  removeStorageItem("sessionStorage", AUTH_REDIRECT_STORAGE_KEY);
}

function storeAuthNonce(nonce: string) {
  writeStorageItem("sessionStorage", AUTH_NONCE_STORAGE_KEY, nonce);
}

function consumeAuthNonce(location: Pick<Location, "search">): boolean {
  const stored = readStorageItem("sessionStorage", AUTH_NONCE_STORAGE_KEY)?.trim() ?? "";
  removeStorageItem("sessionStorage", AUTH_NONCE_STORAGE_KEY);
  if (!stored) {
    return false;
  }
  const received = new URLSearchParams(location.search).get(AUTH_NONCE_QUERY_PARAM)?.trim() ?? "";
  return received !== "" && received === stored;
}

function clearPendingAuthRedirectSearch() {
  removeStorageItem("sessionStorage", AUTH_REDIRECT_STORAGE_KEY);
}

function writePendingAuthRedirectSearch(callbackUrl: string | null) {
  writeStorageItem(
    "sessionStorage",
    AUTH_REDIRECT_STORAGE_KEY,
    JSON.stringify({
      error: SESSION_EXPIRED_ERROR,
      callbackUrl: callbackUrl ?? undefined,
    }),
  );
}

function readPendingAuthRedirectSearch(fallbackCallbackUrl: null | string): AuthRedirectSearch {
  const fallbackCallback = normalizeCallbackPath(fallbackCallbackUrl);
  const fallback = { error: undefined, callbackUrl: fallbackCallback ?? undefined };
  const raw = readStorageItem("sessionStorage", AUTH_REDIRECT_STORAGE_KEY);
  if (!raw) {
    return fallback;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return fallback;
    }
    const rawError = Reflect.get(parsed, "error");
    const rawCallback = Reflect.get(parsed, "callbackUrl");
    const error = typeof rawError === "string" && rawError.trim() ? rawError.trim() : undefined;
    const callbackUrl =
      typeof rawCallback === "string" ? (normalizeCallbackPath(rawCallback) ?? undefined) : null;
    return {
      error,
      callbackUrl: callbackUrl ?? fallback.callbackUrl,
    };
  } catch {
    return fallback;
  }
}

function normalizeCallbackPath(raw: null | string | undefined): null | string {
  const trimmed = raw?.trim() ?? "";
  if (trimmed.length === 0) {
    return null;
  }

  try {
    const origin = readWindowOrigin();
    const parsed = new URL(trimmed, origin);
    if (parsed.origin !== origin) {
      return null;
    }
    if (isAuthPath(parsed.pathname)) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function readWindowOrigin() {
  const origin = window.location.origin;
  if (origin) return origin;
  return "http://localhost";
}

function authCallbackHref(raw: null | string | undefined): string {
  return normalizeCallbackPath(raw) ?? "/";
}

function readCurrentCallbackPath(): null | string {
  if (typeof window === "undefined") {
    return null;
  }

  return normalizeCallbackPath(
    `${window.location.pathname}${window.location.search}${window.location.hash}`,
  );
}

function buildSessionExpiredSignInPath(callbackPath: string | null): string {
  const params = new URLSearchParams({ error: SESSION_EXPIRED_ERROR });
  if (callbackPath) {
    params.set("callbackUrl", callbackPath);
  }
  return `${SIGN_IN_PATH}?${params.toString()}`;
}

function readAuthTokenFromLocation(location: Pick<Location, "hash">): string {
  const fragment = new URLSearchParams(location.hash.replace(/^#/, ""));
  return (fragment.get("auth_token") ?? "").trim();
}

function normalizeCallbackError(raw: null | string | undefined): string {
  switch (raw?.trim()) {
    case AUTH_FLOW_EXPIRED_ERROR:
    case OAUTH_DENIED_ERROR:
    case OAUTH_EXCHANGE_FAILED_ERROR:
    case PUTIO_UNAVAILABLE_ERROR:
    case PUTIO_VERIFICATION_FAILED_ERROR:
      return raw.trim();
    default:
      return UNKNOWN_AUTH_ERROR;
  }
}

function consumeCallbackFailure(): AuthCallbackFailure | null {
  const searchParams = new URLSearchParams(window.location.search);
  const rawError = searchParams.get("error")?.trim() ?? "";
  if (!rawError) {
    return null;
  }

  const nonceMatched = consumeAuthNonce(window.location);
  const error = nonceMatched ? normalizeCallbackError(rawError) : UNKNOWN_AUTH_ERROR;
  const requestId = searchParams.get("request_id")?.trim() || undefined;
  const callbackUrl = nonceMatched
    ? (normalizeCallbackPath(consumePendingCallbackURL()) ?? undefined)
    : undefined;
  if (nonceMatched) {
    removeStorageItem("localStorage", AUTH_TOKEN_STORAGE_KEY);
    writeStorageItem("sessionStorage", AUTH_CALLBACK_FAILURE_STORAGE_KEY, "1");
  } else {
    removeStorageItem("sessionStorage", AUTH_CALLBACK_STORAGE_KEY);
  }
  window.history.replaceState(null, "", "/auth/success");

  return {
    callbackUrl,
    error,
    requestId,
  };
}

function consumeCallbackFailureAuthReset(): boolean {
  const shouldReset = readStorageItem("sessionStorage", AUTH_CALLBACK_FAILURE_STORAGE_KEY) === "1";
  removeStorageItem("sessionStorage", AUTH_CALLBACK_FAILURE_STORAGE_KEY);
  return shouldReset;
}

function consumeCallbackToken(): { kind: "signed-in" | "storage-blocked"; path: string } | null {
  if (!consumeAuthNonce(window.location)) {
    removeStorageItem("sessionStorage", AUTH_CALLBACK_STORAGE_KEY);
    return null;
  }

  const token = readAuthTokenFromLocation(window.location);
  if (!token) {
    removeStorageItem("sessionStorage", AUTH_CALLBACK_STORAGE_KEY);
    return null;
  }

  const stored = storeAuthToken(token);
  window.history.replaceState(null, "", "/auth/success");

  const pending = consumePendingCallbackURL();
  const callbackPath = normalizeCallbackPath(pending);

  return { kind: stored ? "signed-in" : "storage-blocked", path: callbackPath ?? "/" };
}

function isAuthPath(pathname: string) {
  return (
    pathname === SIGN_IN_PATH ||
    pathname === SIGN_OUT_PATH ||
    pathname.startsWith(AUTH_ROUTE_PREFIX)
  );
}

export {
  AUTH_NONCE_QUERY_PARAM,
  buildSessionExpiredSignInPath,
  clearPendingAuthRedirectSearch,
  clearStoredAuthState,
  consumeCallbackFailure,
  consumeCallbackFailureAuthReset,
  consumeCallbackToken,
  consumePendingCallbackURL,
  authCallbackHref,
  readAuthTokenFromLocation,
  readCurrentCallbackPath,
  readPendingAuthRedirectSearch,
  readStoredToken,
  storeAuthNonce,
  storeAuthToken,
  storePendingCallbackURL,
  writePendingAuthRedirectSearch,
  normalizeCallbackPath,
};
