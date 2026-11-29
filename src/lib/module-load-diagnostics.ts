type ServiceWorkerState = {
  controller: unknown;
  getRegistration(): Promise<{ waiting: unknown } | undefined>;
};

type CacheLookup = {
  match(request: string): Promise<unknown>;
};

type ChunkProbeResponse = { status: number; type?: string };

type ModuleLoadEnvironment = {
  origin: string;
  userAgent: string;
  serviceWorker?: ServiceWorkerState;
  caches?: CacheLookup;
  fetch: (input: string, init: RequestInit) => Promise<ChunkProbeResponse>;
};

type Capability<T> =
  | { state: "available"; value: T }
  | { state: "unsupported" }
  | { state: "unknown" };

const diagnosticTimeoutMs = 2000;
const failedModuleMessage =
  /^(?:Failed to fetch dynamically imported module|error loading dynamically imported module): (\S+)$/;
const appChunkPath = /^\/assets\/.+\.m?js$/;

function browserEngine(userAgent: string) {
  if (/iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/.test(userAgent)) return "webkit";
  if (/Firefox\//.test(userAgent)) return "firefox";
  if (/(Chrome|Chromium|Edg)\//.test(userAgent)) return "chromium";
  if (/Safari\//.test(userAgent)) return "webkit";
  return "other";
}

function capability<T>(read: () => T | undefined): Capability<T> {
  try {
    const value = read();
    return value === undefined ? { state: "unsupported" } : { state: "available", value };
  } catch {
    return { state: "unknown" };
  }
}

function parsedUrl(candidate: string) {
  try {
    return new URL(candidate);
  } catch {
    return undefined;
  }
}

function appChunkUrl(message: string, origin: string) {
  const candidate = failedModuleMessage.exec(message.trim())?.[1];
  const url = candidate ? parsedUrl(candidate) : undefined;
  return url && url.origin === origin && appChunkPath.test(url.pathname) ? url.href : undefined;
}

function withinBudget<T>(work: (signal: AbortSignal) => Promise<T>, fallback: T) {
  const controller = new AbortController();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work(controller.signal).catch(() => fallback),
    new Promise<T>((resolve) => {
      deadline = setTimeout(() => {
        controller.abort();
        resolve(fallback);
      }, diagnosticTimeoutMs);
    }),
  ]).finally(() => clearTimeout(deadline));
}

function workerControlled(serviceWorker: Capability<ServiceWorkerState>) {
  if (serviceWorker.state !== "available") return serviceWorker.state;
  try {
    return String(Boolean(serviceWorker.value.controller));
  } catch {
    return "unknown";
  }
}

async function waitingUpdate(serviceWorker: Capability<ServiceWorkerState>) {
  if (serviceWorker.state !== "available") return serviceWorker.state;
  const registration = await serviceWorker.value.getRegistration();
  if (!registration) return "unregistered";
  return registration.waiting ? "true" : "false";
}

async function chunkCached(cacheStorage: Capability<CacheLookup>, chunkUrl: string | undefined) {
  if (cacheStorage.state !== "available" || !chunkUrl) return "unknown";
  return (await cacheStorage.value.match(chunkUrl)) ? "true" : "false";
}

async function chunkStatus(
  environment: ModuleLoadEnvironment,
  chunkUrl: string | undefined,
  signal: AbortSignal,
) {
  if (!chunkUrl) return "unknown";
  const response = await environment.fetch(chunkUrl, {
    method: "HEAD",
    cache: "no-store",
    redirect: "manual",
    signal,
  });
  return response.type === "opaqueredirect" ? "redirect" : String(response.status);
}

async function moduleLoadDiagnosticTags(message: string, environment: ModuleLoadEnvironment) {
  const chunkUrl = appChunkUrl(message, environment.origin);
  const serviceWorker = capability(() => environment.serviceWorker);
  const cacheStorage = capability(() => environment.caches);
  const [updateWaiting, cached, status] = await Promise.all([
    withinBudget(() => waitingUpdate(serviceWorker), "unknown"),
    withinBudget(() => chunkCached(cacheStorage, chunkUrl), "unknown"),
    withinBudget((signal) => chunkStatus(environment, chunkUrl, signal), "error"),
  ]);

  return {
    browser_engine: browserEngine(environment.userAgent),
    sw_controlled: workerControlled(serviceWorker),
    sw_update_waiting: updateWaiting,
    module_chunk_cached: cached,
    module_chunk_status: status,
  };
}

function browserModuleLoadEnvironment(): ModuleLoadEnvironment {
  return {
    origin: location.origin,
    userAgent: navigator.userAgent,
    get serviceWorker() {
      return "serviceWorker" in navigator ? navigator.serviceWorker : undefined;
    },
    get caches() {
      return typeof caches === "undefined" ? undefined : caches;
    },
    fetch: (input, init) => fetch(input, init),
  };
}

export { browserModuleLoadEnvironment, moduleLoadDiagnosticTags };
export type { ModuleLoadEnvironment };
