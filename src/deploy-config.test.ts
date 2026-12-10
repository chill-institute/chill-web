import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

type Config = { run(): Promise<Record<string, unknown>> };

const sites: Array<{ domain: { name: string; aliases?: string[]; redirects?: string[] } }> = [];
const scripts: Array<{ content: string; scriptName: string }> = [];
const routes: Array<{ name: string; pattern: string; script: string; zoneId: string }> = [];

async function loadConfig(target: "app" | "redirects", stage = "production") {
  vi.stubEnv("WEB_DEPLOY_TARGET", target);
  vi.stubEnv("CHILL_PRODUCTION_DOMAIN", "chill.institute");
  vi.stubEnv("BINGE_PRODUCTION_DOMAIN", "binge.institute");
  vi.stubEnv("CLOUDFLARE_DEFAULT_ACCOUNT_ID", "account");
  vi.stubGlobal("$app", { stage });
  vi.stubGlobal("$config", (config: Config) => config);
  vi.stubGlobal("sst", {
    cloudflare: {
      StaticSiteV2: class {
        url = "";
        constructor(_name: string, args: (typeof sites)[number]) {
          sites.push(args);
        }
      },
    },
  });
  vi.stubGlobal("cloudflare", {
    getZones: async ({ name }: { name: string }) => ({ results: [{ id: `zone:${name}`, name }] }),
    WorkersScript: class {
      constructor(_name: string, args: (typeof scripts)[number]) {
        scripts.push(args);
      }
    },
    WorkersRoute: class {
      constructor(name: string, args: Omit<(typeof routes)[number], "name">) {
        routes.push({ name, ...args });
      }
    },
  });
  const module = (await import("../sst.config.ts")) as unknown as { default: Config };
  return module.default.run();
}

describe("deploy config", () => {
  beforeEach(() => {
    vi.resetModules();
    sites.length = 0;
    scripts.length = 0;
    routes.length = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("serves the production app on chill.institute and binge.institute", async () => {
    await loadConfig("app", "production");

    expect(sites).toHaveLength(1);
    expect(sites[0].domain.name).toBe("chill.institute");
    expect(sites[0].domain.aliases).toEqual(["binge.institute"]);
  });

  it.each(["app", "redirects"] as const)(
    "refuses to deploy %s outside production",
    async (target) => {
      await expect(loadConfig(target, "staging")).rejects.toThrow("SST stage must be production");
      expect(sites).toEqual([]);
      expect(routes).toEqual([]);
    },
  );

  it("declares no site, worker, or route for the redirects target", async () => {
    const output = await loadConfig("redirects", "production");

    expect(sites).toEqual([]);
    expect(scripts).toEqual([]);
    expect(routes).toEqual([]);
    expect(output).toEqual({ target: "redirects", stage: "production" });
  });
});
