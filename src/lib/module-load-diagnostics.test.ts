import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { moduleLoadDiagnosticTags, type ModuleLoadEnvironment } from "./module-load-diagnostics";
import { addModuleLoadDiagnostics } from "./sentry";

const chromeUserAgent =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const iphoneUserAgent =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const appOrigin = "https://chill.institute";
const goneChunk = `${appOrigin}/assets/search-BQyPmpyV.js`;

describe("moduleLoadDiagnosticTags", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a chunk removed by a deploy while an update waits behind the old worker", async () => {
    const requests: Array<[string, RequestInit]> = [];
    const environment: ModuleLoadEnvironment = {
      origin: appOrigin,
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
    expect(requests).toEqual([
      [
        goneChunk,
        {
          method: "HEAD",
          cache: "no-store",
          redirect: "manual",
          signal: expect.any(AbortSignal),
        },
      ],
    ]);
  });

  it("reports what it cannot know for WebKit messages and browsers without workers", async () => {
    const fetch = vi.fn();

    const tags = await moduleLoadDiagnosticTags("Importing a module script failed.", {
      origin: appOrigin,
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
    const probeSignals: Array<AbortSignal | null | undefined> = [];

    const pending = moduleLoadDiagnosticTags(
      `Failed to fetch dynamically imported module: ${goneChunk}`,
      {
        origin: appOrigin,
        userAgent: chromeUserAgent,
        serviceWorker: { controller: null, getRegistration: () => never },
        caches: { match: () => never },
        fetch: (_input, init) => {
          probeSignals.push(init.signal);
          return never;
        },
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
    expect(probeSignals.map((signal) => signal?.aborted)).toEqual([true]);
  });

  it.each([
    ["a version query", `${goneChunk}?v=2`],
    ["parentheses in the query", `${goneChunk}?build=release(2)`],
    ["a trailing dot in the query", `${goneChunk}?v=2.`],
    ["Firefox's message", `${goneChunk}?v=2`, "error loading dynamically imported module"],
  ])(
    "probes and looks up the exact chunk URL that failed with %s",
    async (_case, versionedChunk, prefix = "Failed to fetch dynamically imported module") => {
      const lookups: string[] = [];
      const requests: string[] = [];

      await moduleLoadDiagnosticTags(`${prefix}: ${versionedChunk}`, {
        origin: appOrigin,
        userAgent: chromeUserAgent,
        caches: {
          match: async (request) => {
            lookups.push(request);
            return undefined;
          },
        },
        fetch: async (input) => {
          requests.push(input);
          return { status: 404 };
        },
      });

      expect(lookups).toEqual([versionedChunk]);
      expect(requests).toEqual([versionedChunk]);
    },
  );

  it.each([
    ["another host", "https://cdn.example.net/assets/search-BQyPmpyV.js"],
    ["a path outside the app's assets", `${appOrigin}/sw.js`],
    ["a lookalike host", "https://chill.institute.example.net/assets/search-BQyPmpyV.js"],
  ])("makes no request for a script on %s", async (_case, foreignScript) => {
    const fetch = vi.fn();
    const match = vi.fn();

    const tags = await moduleLoadDiagnosticTags(
      `Failed to fetch dynamically imported module: ${foreignScript}`,
      { origin: appOrigin, userAgent: chromeUserAgent, caches: { match }, fetch },
    );

    expect(tags).toMatchObject({ module_chunk_cached: "unknown", module_chunk_status: "unknown" });
    expect(fetch).not.toHaveBeenCalled();
    expect(match).not.toHaveBeenCalled();
  });

  it.each([
    ["a URL inside other text", `Could not load (${goneChunk}) during startup`],
    [
      "a URL followed by more text",
      `Failed to fetch dynamically imported module: ${goneChunk} (retry)`,
    ],
  ])("makes no request when the message has %s", async (_case, message) => {
    const fetch = vi.fn();
    const match = vi.fn();

    const tags = await moduleLoadDiagnosticTags(message, {
      origin: appOrigin,
      userAgent: chromeUserAgent,
      caches: { match },
      fetch,
    });

    expect(tags).toMatchObject({ module_chunk_cached: "unknown", module_chunk_status: "unknown" });
    expect(fetch).not.toHaveBeenCalled();
    expect(match).not.toHaveBeenCalled();
  });

  it("reports unknown worker and cache state when the browser blocks reading them", async () => {
    const blocked = () => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    };

    const tags = await moduleLoadDiagnosticTags(
      `Failed to fetch dynamically imported module: ${goneChunk}`,
      {
        origin: appOrigin,
        userAgent: chromeUserAgent,
        get serviceWorker() {
          return blocked();
        },
        get caches() {
          return blocked();
        },
        fetch: async () => ({ status: 200 }),
      },
    );

    expect(tags).toEqual({
      browser_engine: "chromium",
      sw_controlled: "unknown",
      sw_update_waiting: "unknown",
      module_chunk_cached: "unknown",
      module_chunk_status: "200",
    });
  });
});

describe("addModuleLoadDiagnostics", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const failedRecovery = {
    tags: { module_load_failure: "true", module_recovery_attempted: "true" },
    exception: { values: [{ value: `Failed to fetch dynamically imported module: ${goneChunk}` }] },
  };

  it("still reports the chunk failure when the browser blocks storage access", async () => {
    vi.stubGlobal("location", { origin: appOrigin });
    vi.stubGlobal("fetch", async () => ({ status: 404 }));
    vi.stubGlobal("navigator", {
      userAgent: chromeUserAgent,
      get serviceWorker() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
    vi.stubGlobal("caches", undefined);
    Object.defineProperty(globalThis, "caches", {
      configurable: true,
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });

    const event = await addModuleLoadDiagnostics(failedRecovery, {});

    expect(event.tags).toMatchObject({
      module_load_failure: "true",
      sw_controlled: "unknown",
      module_chunk_status: "404",
    });
  });

  it("returns the original event when the browser environment cannot be read", async () => {
    vi.stubGlobal("navigator", {
      get userAgent(): string {
        throw new Error("navigator unavailable");
      },
    });

    await expect(addModuleLoadDiagnostics(failedRecovery, {})).resolves.toBe(failedRecovery);
  });

  it("leaves events other than a failed module recovery untouched", async () => {
    const unrelated = { tags: { app: "chill-web" } };
    const recoverable = {
      tags: { module_load_failure: "true", module_recovery_attempted: "false" },
    };

    await expect(addModuleLoadDiagnostics(unrelated, {})).resolves.toBe(unrelated);
    await expect(addModuleLoadDiagnostics(recoverable, {})).resolves.toBe(recoverable);
  });
});
