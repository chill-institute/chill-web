import { isAuthFailure } from "@/api/auth-failure";
import {
  buildSessionExpiredSignInPath,
  clearStoredAuthState,
  readCurrentCallbackPath,
  writePendingAuthRedirectSearch,
} from "@/auth/auth-storage";

export const sessionExpiring = "chill:session-expiring";

export function redirectToSignInOnAuthFailure(error: unknown): void {
  if (!isAuthFailure(error) || typeof window === "undefined") {
    return;
  }
  if (window.location.pathname === "/sign-in" || window.location.pathname === "/sign-out") {
    return;
  }
  if (!window.dispatchEvent(new Event(sessionExpiring, { cancelable: true }))) return;
  const callbackPath = readCurrentCallbackPath();
  try {
    clearStoredAuthState();
    writePendingAuthRedirectSearch(callbackPath);
  } catch {}
  window.location.replace(buildSessionExpiredSignInPath(callbackPath));
}
