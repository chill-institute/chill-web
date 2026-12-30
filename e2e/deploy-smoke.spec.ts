import { expect, test } from "@playwright/test";
import { checkSignIn } from "../scripts/ci/smoke";

const url = "https://example.test/movies";
const signIn = "<button>sign in with put.io</button>";

test("deployment smoke accepts a rendered sign-in", async ({ page }) => {
  await page.route(url, (route) => route.fulfill({ contentType: "text/html", body: signIn }));
  await checkSignIn(page, url);
});

test("deployment smoke rejects a blank HTTP 200", async ({ page }) => {
  await page.route(url, (route) =>
    route.fulfill({ contentType: "text/html", body: "<main></main>" }),
  );
  await expect(checkSignIn(page, url, 1000)).rejects.toThrow("Sign-in button missing");
});

test("deployment smoke retains script failures even when sign-in renders", async ({ page }) => {
  await page.route("**/assets/app.js", (route) => route.fulfill({ status: 404 }));
  await page.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<script src="/assets/app.js"></script>${signIn}`,
    }),
  );
  await expect(checkSignIn(page, url)).rejects.toThrow("/assets/app.js: HTTP 404");
});
