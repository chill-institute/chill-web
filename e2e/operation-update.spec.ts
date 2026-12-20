import type { Page } from "@playwright/test";
import { test, expect } from "./support/fixtures";
import { appScenarioMethods } from "./support/app-scenarios";
import { bingesResponse } from "./support/seeds";

async function waitingUpdate(page: Page, path: string) {
  await page.goto("/manifest.json");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js?previous");
    await navigator.serviceWorker.ready;
  });
  await page.goto(path);
  await expect(page.getByText("new version available")).toBeVisible();
  await page.getByRole("button", { name: "later", exact: true }).click();
  await page.evaluate(async () => {
    const worker = (await navigator.serviceWorker.ready).waiting;
    if (!worker) throw new Error("Expected a waiting update");
    worker.postMessage = new Proxy(worker.postMessage.bind(worker), {
      apply(post, worker, args) {
        if (args[0].type === "SKIP_WAITING") sessionStorage.setItem("activation", "requested");
        return Reflect.apply(post, worker, args);
      },
    });
  });
}

async function background(page: Page) {
  return page.evaluate(() => {
    for (const visibilityState of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: visibilityState,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    return Promise.resolve().then(() => sessionStorage.getItem("activation"));
  });
}

async function expectUpdate(page: Page) {
  const reload = page.waitForEvent("load");
  await background(page);
  await reload;
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(
    /\/sw.js$/,
  );
}

test("a waiting update preserves an open draft until dismissal", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(appScenarioMethods({ ListBinges: bingesResponse([], { canCurate: true }) }));
  await waitingUpdate(page, "/");
  await page.getByRole("button", { name: "new binge" }).click();
  const title = page.locator("#binge-title");
  await title.fill("Unsaved");
  expect(await background(page)).toBeNull();
  await expect(title).toHaveValue("Unsaved");
  await page.getByRole("button", { name: "cancel", exact: true }).click();
  await expect(title).toHaveValue("Unsaved");
  expect(await background(page)).toBeNull();
  await page.getByRole("button", { name: "discard changes" }).click();
  await expect(title).toHaveCount(0);
  await expectUpdate(page);
});

for (const flow of ["lookup", "quick send", "direct send"]) {
  test(`a waiting update defers through ${flow} and navigation`, async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(appScenarioMethods({ AddTransfer: { status: "OK" } }));
    const held = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    let sends = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/AddTransfer")) sends++;
    });
    await page.route(
      `**/chill.v4.UserService/${flow === "lookup" ? "Search" : "AddTransfer"}`,
      async (route) => {
        if (flow === "quick send" && sends > 1)
          return route.fulfill({
            status: 400,
            json: { code: "invalid_argument", message: "invalid transfer link" },
          });
        started.resolve();
        await held.promise;
        await route.fallback();
      },
    );
    const direct = flow === "direct send";
    await waitingUpdate(page, direct ? "/search?q=alpha" : "/movies");
    await page
      .getByRole("button", {
        name: direct ? "send to put.io" : "Download top result for Synthetic Feature Alpha",
        exact: true,
      })
      .first()
      .click();
    await started.promise;
    if (flow === "quick send") {
      await page
        .getByRole("button", { name: "Download top result for Synthetic Feature Beta" })
        .click();
      await expect(page.getByText("invalid transfer link")).toBeVisible();
    }
    expect(await background(page)).toBeNull();
    await page.getByRole("link", { name: "tv shows", exact: true }).click();
    await expect(page).toHaveURL(/\/tv-shows/);
    await expect(
      page.getByRole("button", {
        name: direct ? "send to put.io" : "Download top result for Synthetic Feature Alpha",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("activation"))).toBeNull();
    held.resolve();
    await expect(page.getByText(/sent .*to put\.io/i)).toBeVisible();
    expect(sends).toBe(flow === "quick send" ? 2 : 1);
    await expectUpdate(page);
  });
}

for (const surface of ["search", "movie"]) {
  for (const outcome of ["unknown", "rejected"]) {
    test(`transfer response is ${outcome} from ${surface}`, async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      await mockRpc(appScenarioMethods());
      await page.clock.install();
      await page.addInitScript(() => {
        window.open = (url) => {
          document.body.dataset.opened = String(url);
          return null;
        };
      });
      let sends = 0;
      page.on("request", (request) => {
        if (request.url().endsWith("/AddTransfer")) sends++;
      });
      await page.route("**/chill.v4.UserService/AddTransfer", (route) =>
        outcome === "unknown"
          ? route.abort("connectionreset")
          : route.fulfill({
              status: 400,
              json: { code: "invalid_argument", message: "invalid transfer link" },
            }),
      );
      const direct = surface === "search";
      await page.goto(direct ? "/search?q=alpha" : "/movies");
      const send = page
        .getByRole("button", {
          name: direct ? "send to put.io" : "Download top result for Synthetic Feature Alpha",
          exact: true,
        })
        .first();
      await send.evaluate((button) => button.setAttribute("data-transfer-target", ""));
      const target = page.locator("[data-transfer-target]");
      await send.click();
      await expect(
        page.getByText(
          outcome === "unknown"
            ? /check your transfers before trying again/i
            : /invalid transfer link/i,
        ),
      ).toBeVisible();
      await expect(target).toBeDisabled();
      await page.clock.fastForward(3100);
      if (outcome === "unknown") {
        const inspect = page.getByRole("button", { name: /check transfers in put.io/i });
        await expect(inspect).toBeEnabled();
        await inspect.click();
        await expect(page.locator("body")).toHaveAttribute(
          "data-opened",
          "https://put.io/transfers",
        );
        await expect(inspect).toBeEnabled();
      } else {
        await expect(target).toBeEnabled();
        await expect(target).toHaveAccessibleName(
          direct ? "send to put.io" : "Download top result for Synthetic Feature Alpha",
        );
      }
      expect(sends).toBe(1);
    });
  }
}
