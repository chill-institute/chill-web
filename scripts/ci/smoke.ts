import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, type Browser, type Page, type Request } from "@playwright/test";

export async function checkSignIn(page: Page, url: string, timeout = 15_000) {
  const failures = new Set<string>();
  const asset = (request: Request) => {
    const path = new URL(request.url());
    return path.origin === new URL(url).origin &&
      (request.resourceType() === "script" ||
        request.resourceType() === "stylesheet" ||
        /^\/assets\/.*\.(js|css)$/.test(path.pathname))
      ? path.pathname
      : undefined;
  };
  page.on("response", (response) => {
    const path = asset(response.request());
    if (
      path &&
      (response.status() >= 400 || response.headers()["content-type"]?.includes("text/html"))
    ) {
      failures.add(`${path}: HTTP ${response.status()} ${response.headers()["content-type"]}`);
    }
  });
  page.on("requestfailed", (request) => {
    const path = asset(request);
    if (path) failures.add(`${path}: ${request.failure()?.errorText}`);
  });

  const response = await page.goto(url, { timeout });
  if (!response?.ok()) throw new Error(`Document HTTP ${response?.status()}`);
  const button = page.getByRole("button", { name: "sign in with put.io", exact: true });
  await button.waitFor({ timeout }).catch(() => failures.add("Sign-in button missing"));
  if (failures.size) throw new Error([...failures].join("; "));
  if (new URL(page.url()).origin !== new URL(url).origin || !(await button.isEnabled())) {
    throw new Error("Expected an enabled sign-in button on the original host");
  }
}

async function checkRelease(browser: Browser, url: string, entry: string) {
  // A healthy previous release can still be serving during propagation. Never
  // retry a broken page: even a brief asset failure should fail the deployment.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await delay(10_000);
    const page = await browser.newPage({ serviceWorkers: "block" });
    try {
      await checkSignIn(page, url);
      if (await page.locator(`script[src="${entry}"]`).count()) {
        console.log(`${url}: sign-in rendered with ${entry}`);
        return;
      }
      console.log(`${url}: waiting for ${entry}`);
    } finally {
      await page.close();
    }
  }
  throw new Error(`Expected deployed entry ${entry}`);
}

if (import.meta.main) {
  const entry = readFileSync("dist/index.html", "utf8").match(
    /src="(\/assets\/index-[\w-]+\.js)"/,
  )?.[1];
  if (!entry) throw new Error("Missing entry script in tested artifact");
  const browser = await chromium.launch();
  try {
    const urls = ["https://chill.institute", "https://binge.institute"].flatMap((host) => [
      `${host}/`,
      `${host}/movies`,
    ]);
    const results = await Promise.allSettled(urls.map((url) => checkRelease(browser, url, entry)));
    for (const [i, result] of results.entries()) {
      if (result.status === "rejected") {
        console.error(urls[i], result.reason);
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
  }
}
