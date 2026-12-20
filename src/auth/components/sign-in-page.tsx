import { useMemo, useState } from "react";
import { useSearch } from "@tanstack/react-router";
import { ArrowRight, Loader, RefreshCw } from "lucide-react";

import { AuthPage } from "@/ui/components/auth-page";
import { Button } from "@/ui/components/ui/button";
import {
  ACCESS_DENIED_ERROR,
  AUTH_FLOW_EXPIRED_ERROR,
  OAUTH_DENIED_ERROR,
  OAUTH_EXCHANGE_FAILED_ERROR,
  PUTIO_UNAVAILABLE_ERROR,
  PUTIO_VERIFICATION_FAILED_ERROR,
  SESSION_EXPIRED_ERROR,
  STORAGE_BLOCKED_ERROR,
  UNKNOWN_AUTH_ERROR,
} from "@/api/auth-errors";
import { useGetPutioStartURL } from "@/auth/api-context";
import { consumeCallbackFailureAuthReset, normalizeCallbackPath } from "@/auth/auth-storage";
import { prepareAuthSuccessURL, useAuth } from "@/auth/auth";
import { useMountEffect } from "@/ui/hooks/use-effects";
import { publicLinks } from "@/ui/lib/public-links";

export function SignInPage() {
  const { isAuthenticated, setPendingCallbackURL, signOut } = useAuth();
  const search = useSearch({ from: "/sign-in" });
  const getPutioStartURL = useGetPutioStartURL();
  const [loading, setLoading] = useState<null | "help" | "sign-in">(null);
  const authSuccessURL = useMemo(
    () => new URL("/auth/success", window.location.origin).toString(),
    [],
  );

  useMountEffect(() => {
    if (search.error && consumeCallbackFailureAuthReset()) {
      signOut();
    }
  });

  const error = useMemo(() => {
    if (!search.error) {
      return null;
    }
    if (search.error === STORAGE_BLOCKED_ERROR) {
      return {
        message: "couldn’t save your sign-in. allow storage for this site, then try again.",
        type: STORAGE_BLOCKED_ERROR,
      };
    }
    if (search.error === ACCESS_DENIED_ERROR) {
      return {
        showHelp: true,
        message:
          "The Institute needs an active put.io membership. Did you sign in with the right account?",
        type: ACCESS_DENIED_ERROR,
      };
    }
    if (search.error === SESSION_EXPIRED_ERROR) {
      return {
        message: "your session expired. sign in again to keep going.",
        type: SESSION_EXPIRED_ERROR,
      };
    }
    if (search.error === OAUTH_DENIED_ERROR) {
      return {
        message: "put.io sign-in was cancelled. try again whenever you're ready.",
        type: OAUTH_DENIED_ERROR,
      };
    }
    if (search.error === AUTH_FLOW_EXPIRED_ERROR) {
      return {
        message: "that sign-in link expired. start again to reconnect put.io.",
        type: AUTH_FLOW_EXPIRED_ERROR,
      };
    }
    if (search.error === OAUTH_EXCHANGE_FAILED_ERROR) {
      return {
        message: "put.io did not finish the sign-in handshake. try again in a moment.",
        type: OAUTH_EXCHANGE_FAILED_ERROR,
      };
    }
    if (search.error === PUTIO_UNAVAILABLE_ERROR) {
      return {
        message: "we could not reach put.io to verify your account. try again shortly.",
        type: PUTIO_UNAVAILABLE_ERROR,
      };
    }
    if (search.error === PUTIO_VERIFICATION_FAILED_ERROR) {
      return {
        showHelp: true,
        message:
          "put.io did not confirm an active account for this sign-in. The Institute needs an active put.io membership to work.",
        type: PUTIO_VERIFICATION_FAILED_ERROR,
      };
    }
    return {
      message:
        "something went sideways while signing you in. try clearing cookies, or pop a different browser open.",
      type: UNKNOWN_AUTH_ERROR,
    };
  }, [search.error]);

  if (isAuthenticated && !error) {
    return (
      <AuthPage title="redirecting">
        <div className="text-fg-2 flex items-center gap-2 text-sm">
          <Loader className="motion-safe:animate-spin" data-icon="inline-start" />
          <span>taking you to the institute…</span>
        </div>
      </AuthPage>
    );
  }

  function startSignIn() {
    setLoading("sign-in");
    const callback = search.callbackUrl?.trim();
    if (callback) {
      const normalized = normalizeCallbackPath(callback);
      if (normalized) {
        setPendingCallbackURL(normalized);
      }
    }
    window.location.href = getPutioStartURL(prepareAuthSuccessURL(authSuccessURL));
  }

  const retry = error && error.type !== SESSION_EXPIRED_ERROR;
  return (
    <AuthPage title="Welcome to The Institute">
      {error ? (
        <p className="text-fg-2 m-0 text-center text-sm leading-relaxed text-balance">
          {error.message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-center gap-2">
        {error?.showHelp ? (
          <Button
            disabled={loading === "help"}
            onClick={() => {
              setLoading("help");
              window.location.href = `${publicLinks.help}#sign-in`;
            }}
          >
            {loading === "help" ? (
              <Loader className="motion-safe:animate-spin" data-icon="inline-start" />
            ) : null}
            learn more
          </Button>
        ) : null}
        <Button
          variant="primary"
          size={error?.showHelp ? "default" : "hero"}
          disabled={loading === "sign-in"}
          onClick={startSignIn}
        >
          {loading === "sign-in" ? (
            <Loader className="motion-safe:animate-spin" data-icon="inline-start" />
          ) : retry ? (
            <RefreshCw data-icon="inline-start" />
          ) : null}
          <span>
            {error?.type === SESSION_EXPIRED_ERROR
              ? "sign in again"
              : error
                ? "try again"
                : "sign in with put.io"}
          </span>
          {loading !== "sign-in" && !retry ? <ArrowRight data-icon="inline-end" /> : null}
        </Button>
      </div>
    </AuthPage>
  );
}
