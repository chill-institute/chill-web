type ServiceWorkerState = {
  controller: unknown;
  getRegistration(): Promise<{ waiting: unknown } | undefined>;
};

type CacheLookup = {
  match(request: string): Promise<unknown>;
};

type ModuleLoadEnvironment = {
  userAgent: string;
  serviceWorker?: ServiceWorkerState;
  caches?: CacheLookup;
  fetch: (input: string, init: RequestInit) => Promise<{ status: number }>;
};

const diagnosticTimeoutMs = 2000;
const chunkUrlPattern = /https?:\/\/\S+?\.m?js\b/;

function browserEngine(userAgent: string) {
  if (/iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/.test(userAgent)) return "webkit";
  if (/Firefox\//.test(userAgent)) return "firefox";
  if (/(Chrome|Chromium|Edg)\//.test(userAgent)) return "chromium";
  if (/Safari\//.test(userAgent)) return "webkit";
  return "other";
}

function failedChunkUrl(message: string) {
  return chunkUrlPattern.exec(message)?.[0];
}

function withinBudget<T>(work: Promise<T>, fallback: T) {
  return Promise.race([
    work.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), diagnosticTimeoutMs)),
  ]);
}

async function waitingUpdate(serviceWorker: ServiceWorkerState | undefined) {
  if (!serviceWorker) return "unsupported";
  const registration = await serviceWorker.getRegistration();
  if (!registration) return "unregistered";
  return registration.waiting ? "true" : "false";
}

async function chunkCached(cacheStorage: CacheLookup | undefined, chunkUrl: string | undefined) {
  if (!cacheStorage || !chunkUrl) return "unknown";
  return (await cacheStorage.match(chunkUrl)) ? "true" : "false";
}

async function chunkStatus(environment: ModuleLoadEnvironment, chunkUrl: string | undefined) {
  if (!chunkUrl) return "unknown";
  const response = await environment.fetch(chunkUrl, { method: "HEAD", cache: "no-store" });
  return String(response.status);
}

async function moduleLoadDiagnosticTags(message: string, environment: ModuleLoadEnvironment) {
  const chunkUrl = failedChunkUrl(message);
  const [updateWaiting, cached, status] = await Promise.all([
    withinBudget(waitingUpdate(environment.serviceWorker), "unknown"),
    withinBudget(chunkCached(environment.caches, chunkUrl), "unknown"),
    withinBudget(chunkStatus(environment, chunkUrl), "error"),
  ]);

  return {
    browser_engine: browserEngine(environment.userAgent),
    sw_controlled: environment.serviceWorker
      ? String(Boolean(environment.serviceWorker.controller))
      : "unsupported",
    sw_update_waiting: updateWaiting,
    module_chunk_cached: cached,
    module_chunk_status: status,
  };
}

function browserModuleLoadEnvironment(): ModuleLoadEnvironment {
  return {
    userAgent: navigator.userAgent,
    serviceWorker: "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
    caches: typeof caches === "undefined" ? undefined : caches,
    fetch: (input, init) => fetch(input, init),
  };
}

export { browserModuleLoadEnvironment, moduleLoadDiagnosticTags };
export type { ModuleLoadEnvironment };
