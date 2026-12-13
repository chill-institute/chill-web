import { ConnectError, Code } from "@connectrpc/connect";

import { isClientRequestTimeoutError } from "@/api/request-timeout";
import { isAbortLikeError } from "@/lib/runtime-errors";
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/search";

export type LocalizedErrorRecoveryAction =
  | {
      readonly kind: "retry";
      readonly label: string;
    }
  | {
      readonly kind: "sign-in-again";
      readonly label: string;
    };

type LocalizedErrorRecoverySuggestion = {
  readonly description?: string;
  readonly actions?: ReadonlyArray<LocalizedErrorRecoveryAction>;
};

type LocalizedError = {
  readonly message: string;
  readonly recoverySuggestion?: LocalizedErrorRecoverySuggestion;
};

function messageIncludesPutioProviderUnavailable(message: string) {
  return (
    message.includes("putio_provider_unavailable") || message.includes("putio provider unavailable")
  );
}

function messageIncludesBackendFailure(message: string) {
  return (
    message.includes("provider unavailable") ||
    message.includes("lookup redis") ||
    message.includes("dial tcp") ||
    message.includes("connection refused") ||
    message.includes("failed to fetch") ||
    message.includes("fetch failed") ||
    message.includes("networkerror") ||
    message.includes("network error") ||
    message.includes("bad gateway") ||
    message.includes("gateway timeout") ||
    message.includes("upstream connect error") ||
    message.includes("service unavailable") ||
    message.includes("unsupported content type") ||
    message.includes("not a valid json object") ||
    message.includes("unexpected token '<'") ||
    message.includes("timed out") ||
    message.includes("timeout")
  );
}

// The API sends a stable error code in this header beside the Connect error.
const ERROR_CODE_HEADER = "chill-error-code";

function isInvalidQueryError(error: ConnectError) {
  if (error.code !== Code.InvalidArgument) {
    return false;
  }
  return (
    error.metadata.get(ERROR_CODE_HEADER) === "invalid_query" ||
    error.rawMessage === "invalid query"
  );
}

export function isIgnorableAbortError(error: unknown) {
  if (error instanceof ConnectError) {
    return error.code === Code.Canceled;
  }
  return isAbortLikeError(error);
}

export function isPutioProviderUnavailableError(error: unknown) {
  if (error instanceof ConnectError) {
    const message = `${error.rawMessage} ${error.message}`.toLowerCase();
    return messageIncludesPutioProviderUnavailable(message);
  }
  if (error instanceof Error) {
    return messageIncludesPutioProviderUnavailable(error.message.toLowerCase());
  }
  return false;
}

const RATE_LIMIT_ERROR_CODES = new Set(["putio_rate_limited", "account_rate_limited"]);

export function isRateLimitedError(error: unknown) {
  return (
    error instanceof ConnectError &&
    error.code === Code.ResourceExhausted &&
    RATE_LIMIT_ERROR_CODES.has(error.metadata.get(ERROR_CODE_HEADER) ?? "")
  );
}

export function isBackendUnavailableError(error: unknown) {
  if (isPutioProviderUnavailableError(error)) {
    return true;
  }
  if (error instanceof ConnectError) {
    if (error.code === Code.Unavailable || error.code === Code.DeadlineExceeded) {
      return true;
    }
    const message = `${error.rawMessage} ${error.message}`.toLowerCase();
    return messageIncludesBackendFailure(message);
  }
  if (error instanceof Error) {
    return messageIncludesBackendFailure(error.message.toLowerCase());
  }
  return false;
}

export function shouldRetryQueryError(failureCount: number, error: unknown) {
  if (isClientRequestTimeoutError(error)) {
    return false;
  }
  return failureCount < 1 && isBackendUnavailableError(error);
}

export function localizeError(error: unknown): LocalizedError {
  if (isRateLimitedError(error)) {
    return {
      message: "Too many requests right now. Wait a minute, then try again.",
      recoverySuggestion: {
        actions: [{ kind: "retry", label: "retry" }],
      },
    };
  }
  if (isPutioProviderUnavailableError(error)) {
    return {
      message: "Could not connect to put.io. Please try again.",
      recoverySuggestion: {
        description: "If this keeps happening, sign in again to refresh your put.io session.",
        actions: [
          { kind: "retry", label: "retry" },
          { kind: "sign-in-again", label: "sign in again" },
        ],
      },
    };
  }
  if (isBackendUnavailableError(error)) {
    return {
      message: "Service temporarily unavailable. Please try again shortly.",
    };
  }
  if (error instanceof ConnectError) {
    if (error.code === Code.Unauthenticated || error.code === Code.PermissionDenied) {
      return {
        message: "Session expired. Please sign in again.",
      };
    }
    if (isInvalidQueryError(error)) {
      return {
        message: `Add at least one word to search for, and keep it to ${MAX_SEARCH_QUERY_LENGTH} characters or fewer.`,
      };
    }
    if (error.rawMessage) {
      return {
        message: error.rawMessage,
      };
    }
  }
  if (error instanceof Error) {
    return {
      message: error.message,
    };
  }
  return {
    message: "Unexpected error",
  };
}

export function transferFailure(error: unknown) {
  if (
    error instanceof ConnectError &&
    [
      Code.InvalidArgument,
      Code.PermissionDenied,
      Code.Unauthenticated,
      Code.FailedPrecondition,
      Code.ResourceExhausted,
      Code.AlreadyExists,
      Code.NotFound,
    ].includes(error.code)
  ) {
    return { kind: "rejected", message: localizeError(error).message } as const;
  }
  return {
    kind: "unknown",
    message: "couldn’t confirm the send to put.io. check your transfers before trying again.",
  } as const;
}
