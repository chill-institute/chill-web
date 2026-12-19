import type { Page, Route } from "@playwright/test";
import { test, expect } from "./support/fixtures";
import { downloadFolderResponse, folderResponse, userFile } from "./support/seeds";

const credential = "fixture-credential";
const manifestUrl = `https://stremio.chill.institute/s/${credential}/manifest.json`;
const maskedUrl = "stremio.chill.institute/s/••••/manifest.json";
const root = userFile({ id: 0n, name: "your files" });

function folderMethods(folder = root) {
  return {
    GetDownloadFolder: downloadFolderResponse(folder),
    GetFolder: folderResponse(root, [
      userFile({ id: 1n, name: "Movies" }),
      userFile({ id: 2n, name: "TV Shows" }),
    ]),
  };
}

type EngineRequest = { path: string; auth: string | undefined; body: string | null };

async function routeEngine(page: Page, handle: (route: Route, path: string) => Promise<void>) {
  const requests: EngineRequest[] = [];
  await page.route("https://api.chill.institute/stremio/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    expect(request.method()).toBe("POST");
    requests.push({ path, auth: request.headers().authorization, body: request.postData() });
    await handle(route, path);
  });
  return requests;
}

async function stubClipboard(page: Page, fails = false) {
  await page.addInitScript((shouldFail) => {
    let copied = "";
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          if (shouldFail) throw new Error("Fixture clipboard denied");
          copied = text;
        },
        readText: async () => copied,
      },
    });
  }, fails);
}

test("gets a masked add-on link, copies it and keeps it out of storage, URLs and reports", async ({
  authenticatedPage: page,
  mockRpc,
  sentryEnvelopes,
}) => {
  await mockRpc(folderMethods());
  const requests = await routeEngine(page, (route) => route.fulfill({ json: { credential } }));
  await stubClipboard(page);
  await page.goto("/stremio");
  await expect(page.getByText("your files", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "get add-on link" }).click();

  await expect(page.getByRole("link", { name: "install chill" })).toHaveAttribute(
    "href",
    `stremio://stremio.chill.institute/s/${credential}/manifest.json`,
  );
  const link = page.getByRole("textbox", { name: "Add-on link" });
  await expect(link).toHaveValue(maskedUrl);
  await expect(page.getByText(credential)).toHaveCount(0);
  await expect(page.getByText("This link is shown once.")).toBeVisible();

  await page.getByRole("button", { name: "copy link" }).click();
  await expect(page.getByRole("status")).toContainText("Keep it private");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(manifestUrl);
  await expect(link).toHaveValue(maskedUrl);

  await page.getByRole("button", { name: "show link" }).click();
  await expect(link).toHaveValue(manifestUrl);
  await page.getByRole("button", { name: "hide link" }).click();
  await expect(link).toHaveValue(maskedUrl);

  expect(requests).toEqual([
    { path: "/stremio/credential", auth: "Bearer test-token", body: "{}" },
  ]);
  const stored = await page.evaluate(() =>
    JSON.stringify([
      Object.entries(localStorage),
      Object.entries(sessionStorage),
      location.href,
      document.cookie,
    ]),
  );
  expect(stored).not.toContain(credential);
  expect(sentryEnvelopes.join("\n")).not.toContain(credential);

  await page.reload();
  await expect(page.getByRole("button", { name: "get add-on link" })).toBeVisible();
  await expect(page.getByRole("link", { name: "install chill" })).toHaveCount(0);
});

test("uses the isolated auth layout", async ({ authenticatedPage: page, mockRpc }) => {
  await mockRpc(folderMethods());
  await page.goto("/stremio");
  await expect(page.locator('[data-slot="auth-page"]')).toBeVisible();
  await expect(page.getByRole("heading", { name: "Watch with Stremio" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "external links" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "settings" })).toHaveCount(0);
});

test("blocks a second link request while one is pending", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(folderMethods());
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requests = await routeEngine(page, async (route) => {
    await held;
    await route.fulfill({ json: { credential } });
  });
  await page.goto("/stremio");
  await page.getByRole("button", { name: "get add-on link" }).click();
  await expect(page.getByRole("button", { name: "getting link…" })).toBeDisabled();
  release();
  await expect(page.getByRole("link", { name: "install chill" })).toBeVisible();
  expect(requests).toHaveLength(1);
});

test("gets a link for a chosen folder", async ({ authenticatedPage: page, mockRpc }) => {
  await mockRpc(folderMethods());
  const requests = await routeEngine(page, (route) => route.fulfill({ json: { credential } }));
  await page.goto("/stremio");
  await page.getByRole("button", { name: "change download folder" }).click();
  await page.getByRole("button", { name: "Open folder TV Shows" }).click();
  await page.getByRole("button", { name: "Use TV Shows as download folder" }).click();
  await expect(page.getByRole("dialog", { name: "choose download folder" })).toBeHidden();
  await expect(page.getByTitle("TV Shows", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "get add-on link" }).click();
  await expect(page.getByRole("link", { name: "install chill" })).toBeVisible();
  expect(requests.map((request) => request.body)).toEqual(['{"folder_id":"2"}']);

  await page.getByRole("button", { name: "change download folder" }).click();
  await page.getByRole("button", { name: "Open folder Movies" }).click();
  await page.getByRole("button", { name: "Use Movies as download folder" }).click();
  await expect(page.getByRole("dialog", { name: "choose download folder" })).toBeHidden();
  await expect(page.getByRole("link", { name: "install chill" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "get add-on link" })).toBeVisible();
});

function hidePage(page: Page) {
  return page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "visibilityState");
  });
}

function workerMessagesWhileHidden(page: Page) {
  return page.evaluate(async () => {
    const { waiting } = await navigator.serviceWorker.ready;
    if (!waiting) throw new Error("No app update is waiting");
    const sent: unknown[] = [];
    Object.defineProperty(waiting, "postMessage", {
      configurable: true,
      value: (message: unknown) => sent.push(message),
    });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "visibilityState");
    await new Promise((resolve) => setTimeout(resolve));
    Reflect.deleteProperty(waiting, "postMessage");
    return sent;
  });
}

test("keeps a shown link when an app update waits in the background", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(folderMethods());
  await routeEngine(page, (route) => route.fulfill({ json: { credential } }));
  await page.goto("/.well-known/security.txt");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js?release=previous");
    await navigator.serviceWorker.ready;
  });
  await page.goto("/stremio");
  await page.getByRole("button", { name: "get add-on link" }).click();
  await expect(page.getByRole("link", { name: "install chill" })).toBeVisible();
  await expect(page.getByText("new version available")).toBeVisible();

  expect(await workerMessagesWhileHidden(page)).toEqual([]);
  await expect(page.getByRole("link", { name: "install chill" })).toBeVisible();

  await page.getByRole("button", { name: "change download folder" }).click();
  await page.getByRole("button", { name: "Open folder Movies" }).click();
  await page.getByRole("button", { name: "Use Movies as download folder" }).click();
  await expect(page.getByRole("link", { name: "install chill" })).toHaveCount(0);
  const reloaded = page.waitForEvent("load");
  await hidePage(page);
  await reloaded;
  await expect(page.getByRole("button", { name: "get add-on link" })).toBeVisible();
});

test("reveals and selects the link when copying fails", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(folderMethods());
  await routeEngine(page, (route) => route.fulfill({ json: { credential } }));
  await stubClipboard(page, true);
  await page.goto("/stremio");
  await page.getByRole("button", { name: "get add-on link" }).click();
  await page.getByRole("button", { name: "copy link" }).click();
  await expect(page.getByRole("status")).toContainText("copy it manually");
  const link = page.getByRole("textbox", { name: "Add-on link" });
  await expect(link).toBeFocused();
  expect(
    await link.evaluate((element: HTMLInputElement) =>
      element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0),
    ),
  ).toBe(manifestUrl);
});

for (const { name, response, message } of [
  {
    name: "a missing download folder",
    response: { status: 409, json: { code: "download_folder_missing", message: "x" } },
    message: "Pick a download folder first.",
  },
  {
    name: "an unconfigured add-on",
    response: { status: 503, json: { code: "stremio_not_configured", message: "x" } },
    message: "Can't manage Stremio links right now.",
  },
  {
    name: "an expired session",
    response: { status: 401, json: { code: "unauthenticated", message: "x" } },
    message: "Session expired",
  },
  { name: "a network failure", response: null, message: "Couldn't reach chill.institute" },
]) {
  test(`explains ${name} and allows a retry`, async ({ authenticatedPage: page, mockRpc }) => {
    await mockRpc(folderMethods());
    let attempts = 0;
    await routeEngine(page, async (route) => {
      attempts += 1;
      if (attempts > 1) await route.fulfill({ json: { credential } });
      else if (response) await route.fulfill(response);
      else await route.abort("internetdisconnected");
    });
    await page.goto("/stremio");
    await page.getByRole("button", { name: "get add-on link" }).click();
    await expect(page.getByRole("alert")).toContainText(message);
    if (response?.status === 401) {
      await expect(page.getByRole("button", { name: "sign in again" })).toBeVisible();
    }
    await page.getByRole("button", { name: "get add-on link" }).click();
    await expect(page.getByRole("link", { name: "install chill" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("shows no folder selected with a choose action", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc({ ...folderMethods(), GetDownloadFolder: downloadFolderResponse() });
  await page.goto("/stremio");
  await expect(page.getByText("no folder selected")).toBeVisible();
  await expect(page.getByRole("button", { name: "choose download folder" })).toBeVisible();
});

test("disconnects after confirmation and recovers from a failed attempt", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockRpc(folderMethods());
  let disconnects = 0;
  const pending = Promise.withResolvers<void>();
  const requests = await routeEngine(page, async (route, path) => {
    if (path === "/stremio/credential") {
      await route.fulfill({ json: { credential } });
      return;
    }
    disconnects += 1;
    if (disconnects === 1) {
      await route.fulfill({ status: 503, json: { code: "unavailable", message: "x" } });
      return;
    }
    await pending.promise;
    await route.fulfill({ status: 204 });
  });
  await page.goto("/stremio");
  await page.getByRole("button", { name: "get add-on link" }).click();
  await expect(page.getByRole("link", { name: "install chill" })).toBeVisible();

  const open = page.getByRole("button", { name: "disconnect Stremio" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Disconnect Stremio?" });
  await expect(dialog).toContainText("every device");
  await expect(dialog).toContainText("The website and CLI stay signed in.");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(open).toBeFocused();
  expect(disconnects).toBe(0);

  await open.click();
  await dialog.getByRole("button", { name: "disconnect", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Can't manage Stremio links right now.");
  await dialog.getByRole("button", { name: "disconnect", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "disconnecting…" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "cancel" })).toBeDisabled();
  pending.resolve();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("status")).toContainText("Disconnected");
  await expect(page.getByRole("link", { name: "install chill" })).toHaveCount(0);
  expect(requests.filter((request) => request.path === "/stremio/disconnect")).toEqual([
    { path: "/stremio/disconnect", auth: "Bearer test-token", body: null },
    { path: "/stremio/disconnect", auth: "Bearer test-token", body: null },
  ]);
});

test("redirects signed-out visitors to sign in", async ({ page }) => {
  await page.goto("/stremio");
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole("button", { name: "get add-on link" })).toHaveCount(0);
});

for (const action of ["replace", "disconnect"]) {
  for (const outcome of ["resolve", "reject"]) {
    test(`late copy ${outcome} after ${action} keeps the current notice`, async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      await mockRpc(folderMethods());
      let count = 0;
      await routeEngine(page, (route, path) =>
        path.endsWith("/disconnect")
          ? route.fulfill({ status: 204 })
          : route.fulfill({ json: { credential: `fixture-${++count}` } }),
      );
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: () =>
              new Promise<void>((resolve, reject) => {
                window.addEventListener(
                  "finish-copy",
                  (event) =>
                    event instanceof CustomEvent && event.detail === "resolve"
                      ? resolve()
                      : reject(new Error("denied")),
                  { once: true },
                );
              }),
          },
        });
      });
      await page.goto("/stremio");
      await page.getByRole("button", { name: "get add-on link" }).click();
      await page.getByRole("button", { name: "copy link" }).click();
      if (action === "replace") {
        await page.getByRole("button", { name: "get a new link" }).click();
        await expect(page.getByRole("link", { name: "install chill" })).toHaveAttribute(
          "href",
          /fixture-2/,
        );
      } else {
        await page.getByRole("button", { name: "disconnect Stremio" }).click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "disconnect", exact: true })
          .click();
        await expect(page.getByRole("status")).toContainText("Disconnected");
      }
      await page.evaluate(async (result) => {
        window.dispatchEvent(new CustomEvent("finish-copy", { detail: result }));
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      }, outcome);
      await expect(page.getByRole("status")).toContainText(
        action === "replace" ? "Add-on link ready" : "Disconnected",
      );
      if (action === "replace")
        await expect(page.getByRole("textbox", { name: "Add-on link" })).toHaveValue(maskedUrl);
    });
  }
}
