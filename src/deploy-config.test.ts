import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

type Config = { run(): Promise<Record<string, unknown>> };

const sites: Array<{ domain: { name: string; aliases?: string[] } }> = [];

async function loadConfig(target: string, stage = "production") {
  vi.stubEnv("WEB_DEPLOY_TARGET", target);
  vi.stubEnv("CHILL_PRODUCTION_DOMAIN", "chill.institute");
  vi.stubEnv("BINGE_PRODUCTION_DOMAIN", "binge.institute");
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
  const module = (await import("../sst.config.ts")) as unknown as { default: Config };
  return module.default.run();
}

describe("deploy config", () => {
  beforeEach(() => {
    vi.resetModules();
    sites.length = 0;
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

  it("refuses to deploy outside production", async () => {
    await expect(loadConfig("app", "staging")).rejects.toThrow("SST stage must be production");
    expect(sites).toEqual([]);
  });

  it("rejects the retired redirects target", async () => {
    await expect(loadConfig("redirects", "production")).rejects.toThrow(
      "WEB_DEPLOY_TARGET must be set to app",
    );
    expect(sites).toEqual([]);
  });
});
