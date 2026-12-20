import { test, expect } from "./support/fixtures";
import { bingesResponse, indexersResponse, userSettings } from "./support/seeds";

const authenticatedShellMethods = () => ({
  GetDownloadFolder: {},
  ListBinges: bingesResponse([]),
  GetIndexers: indexersResponse([]),
  GetUserProfile: {},
  GetUserSettings: userSettings(),
});

test.describe("sign-in page", () => {
  test("retrying sign-in keeps the error and button in place while redirecting", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/sign-in?error=SessionExpired");
    await page.route(/\/auth\/putio\/start/, (route) => route.abort("aborted"));
    const button = page.getByRole("button", { name: "sign in again" });
    const before = await button.boundingBox();
    await button.click();
    await expect(button).toBeDisabled();
    await expect(page.getByText("your session expired")).toBeVisible();
    expect(await button.boundingBox()).toEqual(before);
  });

  test("shows access denied error with learn more action", async ({ page }) => {
    await page.goto("/sign-in?error=AccessDenied");

    await expect(page.getByText("needs an active put.io membership")).toBeVisible();
    const help = page.getByRole("button", { name: "learn more" });
    const retry = page.getByRole("button", { name: "try again" });
    await expect(help).toBeVisible();
    await expect(retry).toBeVisible();
    await expect(help).toHaveCSS(
      "height",
      await retry.evaluate((button) => getComputedStyle(button).height),
    );
    await help.click();
    await expect(page).toHaveURL("/help#sign-in");
    await expect(page.locator("#sign-in")).toBeInViewport();
  });

  for (const [errorCode, expectedMessage, hasLearnMore] of [
    ["PutioVerificationFailed", "did not confirm an active account", true],
    ["OAuthDenied", "put.io sign-in was cancelled", false],
    ["AuthFlowExpired", "that sign-in link expired", false],
    ["OAuthExchangeFailed", "put.io did not finish the sign-in handshake", false],
    ["PutioUnavailable", "we could not reach put.io", false],
  ] as const) {
    test(`shows ${errorCode} callback failure message`, async ({ page }) => {
      await page.goto(`/sign-in?error=${errorCode}`);

      await expect(page.getByText(expectedMessage)).toBeVisible();
      await expect(page.getByRole("button", { name: "try again" })).toBeVisible();
      if (hasLearnMore) {
        await expect(page.getByRole("button", { name: "learn more" })).toBeVisible();
      }
    });
  }

  test("shows generic error for unknown error type", async ({ page }) => {
    await page.goto("/sign-in?error=SomethingWrong");

    await expect(page.getByText("something went sideways while signing you in")).toBeVisible();
    await expect(page.getByRole("button", { name: "try again" })).toBeVisible();
  });

  test("rejects /auth/success token planted via phishing link with no stored nonce", async ({
    page,
  }) => {
    await page.goto("/auth/success?nonce=planted-by-attacker#auth_token=attacker-issued-token");

    await page.waitForURL("**/sign-in**");
    expect(page.url()).toContain("error=UnknownError");
    const storedToken = await page.evaluate(() => window.localStorage.getItem("chill.auth_token"));
    expect(storedToken).toBeNull();
  });

  test("authenticate-at-put.io click propagates a well-formed nonce into the OAuth start URL", async ({
    page,
  }) => {
    await page.goto("/sign-in");

    await page.route(/\/auth\/putio\/start/, (route) => route.fulfill({ status: 200, body: "" }));

    const requestPromise = page.waitForRequest(/\/auth\/putio\/start/);
    await page.getByRole("button", { name: "sign in with put.io" }).click();
    const startURL = (await requestPromise).url();

    const successURL = new URL(startURL).searchParams.get("success_url");
    expect(successURL).not.toBeNull();
    const successNonce = new URL(successURL!).searchParams.get("nonce");
    expect(successNonce).toMatch(/^[0-9a-f]{32}$/);
  });

  test("authenticated user is redirected away from sign-in", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(authenticatedShellMethods());
    await authenticatedPage.goto("/sign-in");

    await authenticatedPage.waitForURL("**/");
    expect(new URL(authenticatedPage.url()).pathname).toBe("/");
  });

  test("authenticated user returns to a callback route with search params", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(authenticatedShellMethods());
    await authenticatedPage.goto("/sign-in?callbackUrl=%2Fsearch%3Fq%3Daurora");

    await authenticatedPage.waitForURL("**/search?q=aurora");
    const url = new URL(authenticatedPage.url());
    expect(url.pathname).toBe("/search");
    expect(url.searchParams.get("q")).toBe("aurora");
  });

  test("public sign-in error URLs do not clear an existing session", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(authenticatedShellMethods());
    await authenticatedPage.goto("/sign-in?error=SomethingWrong");

    await expect(authenticatedPage.getByText("something went sideways")).toBeVisible();
    await authenticatedPage.goto("/settings");
    await expect(
      authenticatedPage.getByRole("heading", { name: "Settings", level: 3 }),
    ).toBeVisible();
  });

  test("retrying a public sign-in error URL preserves an existing session", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(authenticatedShellMethods());
    await authenticatedPage.goto("/sign-in?error=SomethingWrong");
    await authenticatedPage.route(/\/auth\/putio\/start/, (route) =>
      route.fulfill({ status: 200, body: "" }),
    );

    const requestPromise = authenticatedPage.waitForRequest(/\/auth\/putio\/start/);
    await authenticatedPage.getByRole("button", { name: "try again" }).click();
    await requestPromise;

    await authenticatedPage.goto("/settings");
    await expect(
      authenticatedPage.getByRole("heading", { name: "Settings", level: 3 }),
    ).toBeVisible();
  });

  test("auth success returns to a stored search callback without router URL errors", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(authenticatedShellMethods());
    await authenticatedPage.goto("/");
    await authenticatedPage.evaluate(() => {
      window.sessionStorage.setItem("chill.auth_nonce", "good-nonce");
      window.sessionStorage.setItem("chill.auth_callback", "/search?q=aurora");
    });

    await authenticatedPage.goto("/auth/success?nonce=good-nonce#auth_token=oauth-token");

    await authenticatedPage.waitForURL("**/search?q=aurora");
    const url = new URL(authenticatedPage.url());
    expect(url.pathname).toBe("/search");
    expect(url.searchParams.get("q")).toBe("aurora");
    await expect
      .poll(() => authenticatedPage.evaluate(() => window.localStorage.getItem("chill.auth_token")))
      .toBe("oauth-token");
  });

  test("auth success sends callback failures to sign-in UI", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      window.sessionStorage.setItem("chill.auth_nonce", "good-nonce");
      window.sessionStorage.setItem("chill.auth_callback", "/settings");
    });

    await page.goto(
      "/auth/success?nonce=good-nonce&error=PutioVerificationFailed&request_id=req-123",
    );

    await page.waitForURL("**/sign-in**");
    const url = new URL(page.url());
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("error")).toBe("PutioVerificationFailed");
    expect(url.searchParams.get("callbackUrl")).toBe("/settings");
    await expect(page.getByText("did not confirm an active account")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem("chill.auth_token")))
      .toBeNull();
  });

  test("auth success failure shows the error instead of reusing an old token", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(authenticatedShellMethods());
    await authenticatedPage.goto("/");
    await authenticatedPage.evaluate(() => {
      window.sessionStorage.setItem("chill.auth_nonce", "good-nonce");
      window.sessionStorage.setItem("chill.auth_callback", "/settings");
    });

    await authenticatedPage.goto("/auth/success?nonce=good-nonce&error=PutioVerificationFailed");

    await authenticatedPage.waitForURL("**/sign-in**");
    const url = new URL(authenticatedPage.url());
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("error")).toBe("PutioVerificationFailed");
    await expect(authenticatedPage.getByText("did not confirm an active account")).toBeVisible();
    await expect
      .poll(() => authenticatedPage.evaluate(() => window.localStorage.getItem("chill.auth_token")))
      .toBeNull();

    await authenticatedPage.evaluate(() => {
      window.history.pushState(null, "", "/settings");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await authenticatedPage.waitForURL("**/sign-in**");
    expect(new URL(authenticatedPage.url()).pathname).toBe("/sign-in");

    await authenticatedPage.goto("/settings");
    await authenticatedPage.waitForURL("**/sign-in**");
    expect(new URL(authenticatedPage.url()).searchParams.get("callbackUrl")).toBe("/settings");
  });

  test("retrying a trusted callback failure returns to the stored callback after OAuth success", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(authenticatedShellMethods());
    await authenticatedPage.goto("/");
    await authenticatedPage.evaluate(() => {
      window.sessionStorage.setItem("chill.auth_nonce", "good-nonce");
      window.sessionStorage.setItem("chill.auth_callback", "/settings");
    });

    await authenticatedPage.goto("/auth/success?nonce=good-nonce&error=PutioVerificationFailed");
    await authenticatedPage.waitForURL("**/sign-in**");
    expect(new URL(authenticatedPage.url()).searchParams.get("callbackUrl")).toBe("/settings");
    await authenticatedPage.route(/\/auth\/putio\/start/, (route) =>
      route.fulfill({ status: 200, body: "" }),
    );

    const requestPromise = authenticatedPage.waitForRequest(/\/auth\/putio\/start/);
    await authenticatedPage.getByRole("button", { name: "try again" }).click();
    const startURL = (await requestPromise).url();
    const successURL = new URL(startURL).searchParams.get("success_url");
    expect(successURL).not.toBeNull();

    await authenticatedPage.goto(`${successURL}#auth_token=retry-token`);

    await authenticatedPage.waitForURL("**/settings");
    await expect(
      authenticatedPage.getByRole("heading", { name: "Settings", level: 3 }),
    ).toBeVisible();
    await expect
      .poll(() => authenticatedPage.evaluate(() => window.localStorage.getItem("chill.auth_token")))
      .toBe("retry-token");
  });
});

test.describe("Chilly token page", () => {
  test("authenticated users can reveal and hide the token", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc({});

    await authenticatedPage.goto("/auth/chilly-token");

    await expect(
      authenticatedPage.getByRole("heading", { name: "Get your chilly token!" }),
    ).toBeVisible();

    const tokenInput = authenticatedPage.getByLabel("chill-institute-token");
    await expect(tokenInput).toHaveValue("test-token");
    await expect(tokenInput).toHaveAttribute("type", "password");

    await authenticatedPage.getByRole("button", { name: "show" }).click();
    await expect(tokenInput).toHaveAttribute("type", "text");

    await authenticatedPage.getByRole("button", { name: "hide" }).click();
    await expect(tokenInput).toHaveAttribute("type", "password");
  });

  for (const legacy of ["/auth/cli-token", "/auth/mcp-token", "/auth/setup-token"]) {
    test(`${legacy} redirects to the chilly token page`, async ({ authenticatedPage, mockRpc }) => {
      await mockRpc({});
      await authenticatedPage.goto(legacy);
      await authenticatedPage.waitForURL("**/auth/chilly-token");
      await expect(
        authenticatedPage.getByRole("heading", { name: "Get your chilly token!" }),
      ).toBeVisible();
    });
  }

  test("unauthenticated users are redirected to sign-in without storing auth-route callbacks", async ({
    page,
  }) => {
    await page.goto("/auth/chilly-token");

    await page.waitForURL("**/sign-in**");
    const url = new URL(page.url());
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("callbackUrl")).toBeNull();
  });
});

test.describe("sign-out", () => {
  test("clears auth and redirects to sign-in", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc({});
    await authenticatedPage.addInitScript(() => {
      if (location.pathname !== "/sign-out") return;
      localStorage.setItem("chill.user-settings.v1", "previous settings");
      localStorage.setItem("chill.indexers", "previous trackers");
    });
    await authenticatedPage.goto("/sign-out");

    await authenticatedPage.waitForURL("**/sign-in**");
    expect(
      await authenticatedPage.evaluate(() =>
        ["chill.auth_token", "chill.user-settings.v1", "chill.indexers"].map((key) =>
          localStorage.getItem(key),
        ),
      ),
    ).toEqual([null, null, null]);
  });

  test("passes error parameter through to sign-in", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc({});
    await authenticatedPage.goto("/sign-out?error=SessionExpired");

    await authenticatedPage.waitForURL("**/sign-in**");
    expect(authenticatedPage.url()).toContain("error=SessionExpired");
  });
});

test("blocked sign-in storage keeps the destination for retry", async ({
  authenticatedPage: page,
  mockRpc,
  sentryEnvelopes,
}) => {
  await mockRpc(authenticatedShellMethods());
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.removeItem("chill.auth_token");
    sessionStorage.setItem("block-write", "yes");
  });
  await page.addInitScript(() => {
    const localWrite = localStorage.setItem.bind(localStorage);
    const sessionWrite = sessionStorage.setItem.bind(sessionStorage);
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage) return sessionWrite(key, value);
      if (key === "chill.auth_token" && sessionStorage.getItem("block-write"))
        throw new DOMException("Blocked", "SecurityError");
      localWrite(key, value);
    };
  });
  let attempts = 0;
  await page.route(/\/auth\/putio\/start/, async (route) => {
    const callback = new URL(route.request().url()).searchParams.get("success_url");
    await route.fulfill({
      status: 302,
      headers: { location: `${callback}#auth_token=fixture-${++attempts}` },
    });
  });
  await page.goto("/sign-in?callbackUrl=%2Fsettings");
  await page.getByRole("button", { name: "sign in with put.io" }).click();
  await expect(
    page.getByText("couldn’t save your sign-in. allow storage for this site, then try again.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(page.url()).not.toContain("fixture-1");
  expect(sentryEnvelopes.join("")).not.toContain("fixture-1");
  await page.evaluate(() => sessionStorage.removeItem("block-write"));
  await page.getByRole("button", { name: "try again" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { name: "Settings", level: 3 })).toBeVisible();
  expect(attempts).toBe(2);
  expect(await page.evaluate(() => sessionStorage.getItem("chill.auth_callback"))).toBeNull();
});
