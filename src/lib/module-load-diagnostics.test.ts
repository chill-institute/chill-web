import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { moduleLoadDiagnosticTags, type ModuleLoadEnvironment } from "./module-load-diagnostics";
import { addModuleLoadDiagnostics } from "./sentry";

const chromeUserAgent =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const iphoneUserAgent =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const goneChunk = "https://chill.institute/assets/search-BQyPmpyV.js";

describe("moduleLoadDiagnosticTags", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a chunk removed by a deploy while an update waits behind the old worker", async () => {
    const requests: Array<[string, RequestInit]> = [];
    const environment: ModuleLoadEnvironment = {
      userAgent: chromeUserAgent,
      serviceWorker: {
        controller: {},
        getRegistration: async () => ({ waiting: {} }),
      },
      caches: { match: async () => undefined },
      fetch: async (input, init) => {
        requests.push([input, init]);
        return { status: 404 };
      },
    };

    const tags = await moduleLoadDiagnosticTags(
      `Failed to fetch dynamically imported module: ${goneChunk}`,
      environment,
    );

    expect(tags).toEqual({
      browser_engine: "chromium",
      sw_controlled: "true",
      sw_update_waiting: "true",
      module_chunk_cached: "false",
      module_chunk_status: "404",
    });
    expect(requests).toEqual([[goneChunk, { method: "HEAD", cache: "no-store" }]]);
  });

  it("reports what it cannot know for WebKit messages and browsers without workers", async () => {
    const fetch = vi.fn();

    const tags = await moduleLoadDiagnosticTags("Importing a module script failed.", {
      userAgent: iphoneUserAgent,
      fetch,
    });

    expect(tags).toEqual({
      browser_engine: "webkit",
      sw_controlled: "unsupported",
      sw_update_waiting: "unsupported",
      module_chunk_cached: "unknown",
      module_chunk_status: "unknown",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("answers within its budget when the worker and network hang", async () => {
    vi.useFakeTimers();
    const never = new Promise<never>(() => {});

    const pending = moduleLoadDiagnosticTags(
      `Failed to fetch dynamically imported module: ${goneChunk}`,
      {
        userAgent: chromeUserAgent,
        serviceWorker: { controller: null, getRegistration: () => never },
        caches: { match: () => never },
        fetch: () => never,
      },
    );
    await vi.advanceTimersByTimeAsync(2000);

    await expect(pending).resolves.toEqual({
      browser_engine: "chromium",
      sw_controlled: "false",
      sw_update_waiting: "unknown",
      module_chunk_cached: "unknown",
      module_chunk_status: "error",
    });
  });
});

describe("addModuleLoadDiagnostics", () => {
  it("leaves events other than a failed module recovery untouched", async () => {
    const unrelated = { tags: { app: "chill-web" } };
    const recoverable = {
      tags: { module_load_failure: "true", module_recovery_attempted: "false" },
    };

    await expect(addModuleLoadDiagnostics(unrelated, {})).resolves.toBe(unrelated);
    await expect(addModuleLoadDiagnostics(recoverable, {})).resolves.toBe(recoverable);
  });
});
