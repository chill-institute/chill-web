import { redirect } from "@tanstack/react-router";

import { STORAGE_BLOCKED_ERROR, UNKNOWN_AUTH_ERROR } from "@/api/auth-errors";
import { AuthSuccessFallback } from "@/auth/components/auth-success-fallback";

import { authCallbackHref, consumeCallbackFailure, consumeCallbackToken } from "../auth-storage";

type AuthSuccessRedirect =
  | { kind: "href"; href: string }
  | { kind: "sign-in"; error: string | undefined; callbackUrl: string | undefined };

let lastDecision: { key: string; redirect: AuthSuccessRedirect } | null = null;

function decideAuthSuccessRedirect(): AuthSuccessRedirect {
  const failure = consumeCallbackFailure();
  if (failure) {
    return { kind: "sign-in", error: failure.error, callbackUrl: failure.callbackUrl };
  }
  const result = consumeCallbackToken();
  if (result?.kind === "storage-blocked") {
    return { kind: "sign-in", error: STORAGE_BLOCKED_ERROR, callbackUrl: result.path };
  }
  if (result) {
    return { kind: "href", href: authCallbackHref(result.path) };
  }
  return { kind: "sign-in", error: UNKNOWN_AUTH_ERROR, callbackUrl: undefined };
}

function throwAuthSuccessRedirect(decision: AuthSuccessRedirect): never {
  if (decision.kind === "href") {
    throw redirect({ href: decision.href });
  }
  throw redirect({
    to: "/sign-in",
    search: { error: decision.error, callbackUrl: decision.callbackUrl },
  });
}

export const authSuccessRouteOptions = {
  beforeLoad: ({ preload }: { preload: boolean }) => {
    if (preload) return;
    const key = `${window.location.search}${window.location.hash}`;
    if (key === "" && lastDecision) {
      throwAuthSuccessRedirect(lastDecision.redirect);
    }
    const decision = decideAuthSuccessRedirect();
    lastDecision = { key, redirect: decision };
    throwAuthSuccessRedirect(decision);
  },
  component: AuthSuccessFallback,
};
