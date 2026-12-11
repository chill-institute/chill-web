import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

const root = join(__dirname, "..");

function readConfig(): Record<string, unknown> {
  const config: unknown = JSON.parse(readFileSync(join(root, "wrangler.json"), "utf8"));
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    throw new Error("wrangler.json must be an object");
  }
  return Object.fromEntries(Object.entries(config));
}

describe("deploy config", () => {
  const config = readConfig();

  it("deploys in place over the live app Worker", () => {
    expect(config.name).toBe("chill-web-app-production-webrouterscript");
    expect(config.main).toBe("src/workers/static-assets.ts");
    expect(config.compatibility_date).toBe("2025-05-05");
    expect(config.compatibility_flags).toEqual(["nodejs_compat"]);
  });

  it("serves exactly the two apex hosts as custom domains", () => {
    expect(config.routes).toEqual([
      { pattern: "chill.institute", custom_domain: true },
      { pattern: "binge.institute", custom_domain: true },
    ]);
  });

  it("serves the built SPA with the live asset settings", () => {
    expect(config.assets).toEqual({
      directory: "dist",
      binding: "ASSETS",
      not_found_handling: "single-page-application",
      html_handling: "auto-trailing-slash",
      run_worker_first: false,
    });
  });

  it("keeps the live workers.dev, preview, and observability settings", () => {
    expect(config.workers_dev).toBe(true);
    expect(config.preview_urls).toBe(true);
    expect(config.observability).toEqual({ enabled: false });
  });

  it("declares no other environments", () => {
    expect(config.env).toBeUndefined();
  });
});
