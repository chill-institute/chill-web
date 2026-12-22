import * as Sentry from "@sentry/react";
import type { Breadcrumb, ErrorEvent } from "@sentry/react";
import { CancelledError } from "@tanstack/react-query";
import type { ErrorInfo } from "react";

import { getClientRequestEvidence } from "@/api/request-evidence";
import { getClientRequestTimeoutDetails } from "@/api/request-timeout";
import { isRateLimitedError } from "@/auth/errors";

import { APP_NAME } from "./app-info";
import { browserModuleLoadEnvironment, moduleLoadDiagnosticTags } from "./module-load-diagnostics";
import {
  isPreloadRecoveryPending,
  isRouteReloadPending,
  moduleLoadRecoveryTags,
} from "./runtime-errors";

const sentryEventIds = new WeakMap<object, string>();
const disabledDefaultIntegrationNames = new Set(["Breadcrumbs", "BrowserSession", "Console"]);

type AppBreadcrumbData = Record<string, boolean | number | string | null | undefined>;

function isSentryConfigured() {
  return Boolean(import.meta.env.VITE_PUBLIC_SENTRY_DSN);
}

function configureCrashReportingIntegrations<T extends { name: string }>(integrations: T[]) {
  return integrations
    .map((integration) => {
      if (integration.name === "GlobalHandlers") {
        return Sentry.globalHandlersIntegration({
          onerror: true,
          onunhandledrejection: false,
        });
      }

      return integration;
    })
    .filter((integration) => !disabledDefaultIntegrationNames.has(integration.name));
}

function rememberSentryEventId(error: unknown, eventId: string) {
  if (error !== null && (typeof error === "object" || typeof error === "function")) {
    sentryEventIds.set(error, eventId);
  }
}

function getSentryEventId(error: unknown) {
  if (error !== null && (typeof error === "object" || typeof error === "function")) {
    return sentryEventIds.get(error);
  }

  return undefined;
}

function keepAppBreadcrumbOnly(breadcrumb: Breadcrumb) {
  return breadcrumb.category === "app" ? breadcrumb : null;
}

function addAppBreadcrumb(message: string, data?: AppBreadcrumbData) {
  if (!isSentryConfigured()) return;

  Sentry.addBreadcrumb({
    category: "app",
    data,
    level: "info",
    message,
  });
}

function initSentry() {
  if (!isSentryConfigured()) return;

  const release = import.meta.env.VITE_PUBLIC_RELEASE || "dev";
  const environment = import.meta.env.VITE_PUBLIC_SENTRY_ENVIRONMENT || import.meta.env.MODE;

  Sentry.init({
    dsn: import.meta.env.VITE_PUBLIC_SENTRY_DSN,
    environment,
    release,
    // SAFETY: keep Sentry from collecting user info, cookies, bodies and query params.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    sendClientReports: false,
    maxBreadcrumbs: 20,
    integrations: configureCrashReportingIntegrations,
    initialScope: {
      tags: {
        app: APP_NAME,
      },
    },
    beforeBreadcrumb: keepAppBreadcrumbOnly,
    beforeSend: sanitizeSentryEvent,
  });
  Sentry.addEventProcessor(addModuleLoadDiagnostics);
}

async function addModuleLoadDiagnostics(
  event: Sentry.Event,
  hint: { originalException?: unknown },
): Promise<Sentry.Event> {
  const tags = event.tags ?? {};
  if (tags.module_load_failure !== "true" || tags.module_recovery_attempted === "false") {
    return event;
  }
  const message =
    hint.originalException instanceof Error
      ? hint.originalException.message
      : (event.exception?.values?.[0]?.value ?? "");
  try {
    return {
      ...event,
      tags: {
        ...tags,
        ...(await moduleLoadDiagnosticTags(message, browserModuleLoadEnvironment())),
      },
    };
  } catch {
    return event;
  }
}

function exceptionValues(event: ErrorEvent) {
  return event.exception?.values ?? [];
}

function exceptionText(event: ErrorEvent, hint?: { originalException?: unknown }) {
  const fromHint =
    hint?.originalException instanceof Error
      ? `${hint.originalException.name}: ${hint.originalException.message}`
      : typeof hint?.originalException === "string"
        ? hint.originalException
        : "";
  const fromEvent = exceptionValues(event)
    .map((value) => `${value.type ?? ""}: ${value.value ?? ""}`)
    .join("\n");
  return `${fromHint}\n${fromEvent}\n${event.message ?? ""}`;
}

function isNoisyBrowserExtensionError(event: ErrorEvent, hint?: { originalException?: unknown }) {
  return (
    exceptionText(event, hint).includes("__firefox__") ||
    exceptionText(event, hint).includes("window.ethereum") ||
    exceptionValues(event).some(
      (value) =>
        value.value === "Error invoking log: Java bridge method invocation error" &&
        value.stacktrace?.frames?.some(
          (frame) => frame.filename === "<anonymous>" && frame.function === "scanForForms",
        ),
    )
  );
}

function hasStorageAccessEvidence(event: ErrorEvent, text: string) {
  if (/localStorage|sessionStorage|auth-storage|Storage\.getItem/i.test(text)) {
    return true;
  }
  for (const value of exceptionValues(event)) {
    for (const frame of value.stacktrace?.frames ?? []) {
      const location = `${frame.filename ?? ""} ${frame.abs_path ?? ""} ${frame.function ?? ""}`;
      if (/localStorage|sessionStorage|auth-storage/i.test(location)) {
        return true;
      }
    }
  }
  return false;
}

function isBlockedStorageAccessError(event: ErrorEvent, hint?: { originalException?: unknown }) {
  const text = exceptionText(event, hint);
  if (
    /Failed to read the '(?:local|session)Storage' property from 'Window'/.test(text) ||
    (/Access is denied for this document/.test(text) && /(?:local|session)Storage/.test(text)) ||
    /Can't find variable: (?:local|session)Storage/.test(text) ||
    /(?:local|session)Storage is null/.test(text)
  ) {
    return true;
  }
  if (
    text.includes("Cannot read properties of null (reading 'getItem')") &&
    hasStorageAccessEvidence(event, text)
  ) {
    return true;
  }
  return false;
}

function isRecoverableModuleLoadNoise(event: ErrorEvent) {
  const tags = event.tags ?? {};
  if (tags.module_load_failure !== "true") {
    return false;
  }
  return tags.module_recovery_attempted === "false";
}

function sanitizeSentryEvent(
  event: ErrorEvent,
  hint?: { originalException?: unknown },
): ErrorEvent | null {
  if (
    hint?.originalException instanceof CancelledError ||
    isRateLimitedError(hint?.originalException) ||
    isNoisyBrowserExtensionError(event, hint) ||
    isBlockedStorageAccessError(event, hint) ||
    isRecoverableModuleLoadNoise(event)
  ) {
    return null;
  }

  const timeout = getClientRequestTimeoutDetails(hint?.originalException);
  const requestEvidence = timeout ?? getClientRequestEvidence(hint?.originalException);
  return {
    ...event,
    fingerprint: timeout
      ? ["client-timeout", timeout.operation, timeout.surface ?? "unspecified"]
      : event.fingerprint,
    tags: requestEvidence
      ? {
          ...event.tags,
          "request.operation": requestEvidence.operation,
          ...(timeout?.surface ? { "request.surface": timeout.surface } : {}),
        }
      : event.tags,
    contexts: requestEvidence
      ? {
          ...event.contexts,
          ...(timeout
            ? {
                request_timeout: {
                  request_id: timeout.requestId,
                  timeout_ms: timeout.timeoutMs,
                },
              }
            : {
                request_failure: {
                  request_id: requestEvidence.requestId,
                },
              }),
        }
      : event.contexts,
    user: undefined,
    request: undefined,
  };
}

function shouldCaptureRuntimeError(error?: unknown) {
  return !isPreloadRecoveryPending() && !isRouteReloadPending(error);
}

function createSentryReactErrorHandler() {
  if (!isSentryConfigured()) {
    return () => {};
  }

  return (error: unknown, info: ErrorInfo) => {
    if (!shouldCaptureRuntimeError(error)) return;

    const eventId = Sentry.withScope((scope) => {
      scope.setTags(moduleLoadRecoveryTags(error));
      return Sentry.captureReactException(error, info);
    });

    rememberSentryEventId(error, eventId);
  };
}

function captureAppException(
  error: unknown,
  {
    componentStack,
    release,
    routePath,
  }: {
    componentStack?: string;
    release?: string;
    routePath?: string;
  } = {},
) {
  if (!shouldCaptureRuntimeError(error)) return undefined;

  const existing = getSentryEventId(error);
  if (existing) return existing;

  if (!isSentryConfigured()) return undefined;

  const eventId = Sentry.captureException(error, {
    tags: {
      app: APP_NAME,
      release: release ?? "dev",
      ...moduleLoadRecoveryTags(error),
    },
    contexts: componentStack
      ? {
          react: {
            componentStack,
          },
        }
      : undefined,
    extra: {
      routePath,
    },
  });

  rememberSentryEventId(error, eventId);
  return eventId;
}

export {
  addModuleLoadDiagnostics,
  addAppBreadcrumb,
  captureAppException,
  createSentryReactErrorHandler,
  configureCrashReportingIntegrations,
  getSentryEventId,
  initSentry,
  keepAppBreadcrumbOnly,
  sanitizeSentryEvent,
  shouldCaptureRuntimeError,
};
