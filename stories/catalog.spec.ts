import { readFileSync } from "node:fs";
import { test as base, expect } from "@playwright/test";
import * as v from "valibot";
const index = v.parse(
  v.object({ entries: v.record(v.string(), v.object({ type: v.string() })) }),
  JSON.parse(readFileSync("tmp/storybook/index.json", "utf8")),
);
const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors: string[] = [];
    await page.clock.setFixedTime(new Date("2026-05-20T12:00:00Z"));
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === baseURL) return route.continue();
      errors.push(url.origin);
      return route.abort();
    });
    await use(page);
    expect(errors).toEqual([]);
  },
});
for (const [id, entry] of Object.entries(index.entries)) {
  if (entry.type !== "story") continue;
  test(id, async ({ page, colorScheme }) => {
    const theme = colorScheme === "dark" ? "dark" : "light";
    await page.goto(`/iframe.html?viewMode=story&id=${id}&globals=theme:${theme}`);
    await expect(page.locator("html")).toHaveAttribute("data-story-ready", id);
    await expect(page.locator("#storybook-root")).not.toBeEmpty();
    const dialog = page.getByRole("dialog");
    const main = page.getByRole("main").first();
    if (id.startsWith("pages-binges--") || id === "pages-home--binge-editor") {
      await expect(dialog.locator("[role=combobox]")).toBeAttached();
      await expect(dialog.getByRole("heading", { name: /binge|discard changes/i })).toHaveCount(1);
    } else if (id.startsWith("pages-home--"))
      await expect(main).toContainText("Welcome to The Institute");
    if (id.startsWith("pages-search--")) await expect(main).toContainText("Search results");
    if (id === "pages-search--results") await expect(main).toContainText("490 days");
    if (id.startsWith("pages-catalog--")) {
      if (id.includes("--movies") || id.includes("--tv-shows")) {
        await expect(
          main.getByRole("heading", {
            name: id.includes("--movies") ? "movies" : "tv shows",
            exact: true,
          }),
        ).toBeVisible();
        if (id.endsWith("-error"))
          await expect(main.getByRole("button", { name: "retry" })).toBeVisible();
      } else await expect(dialog).toBeVisible();
    }
    if (id === "pages-catalog--movies" || id === "pages-catalog--tv-shows") {
      const cards = page.locator("[data-slot=poster-card]");
      await expect(cards.first().locator("a[id^=poster-]")).toHaveAccessibleName(/Synthetic/);
      await expect(cards.locator("a button, a [role=link]")).toHaveCount(0);
    }
    const expectedText: Record<string, string> = {
      "pages-public--about": "About The Institute",
      "pages-public--privacy": "Your account",
      "pages-public--help": "Sign in",
      "pages-public--not-found": "page not found",
      "pages-public--backend-unavailable": "The Institute is having a moment",
      "pages-public--app-error": "Something went wrong.",
      "pages-account--sign-in": "sign in with put.io",
      "pages-account--membership-error": "active put.io membership",
      "pages-account--session-expired": "your session expired",
      "pages-account--provider-unavailable": "could not reach put.io",
      "pages-account--signing-in": "Signing you in",
      "pages-account--cli-and-mcp": "Get your chilly token",
      "pages-account--stremio": "Watch with Stremio",
      "pages-account--add-on-link": "install chill",
      "pages-account--disconnect": "Disconnect Stremio?",
    };
    const text = expectedText[id];
    if (text) await expect(page.locator("body")).toContainText(text);
    if (id.startsWith("pages-settings--")) {
      const name =
        id === "pages-settings--download-folder" ? /choose download folder/i : /^settings$/i;
      await expect(page.getByRole("dialog", { name })).toBeVisible();
    }
    await expect(page.locator("body")).toHaveClass(/sb-show-main/);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(
      theme === "dark",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test("folder save updates the field after the picker closes", async ({ page, colorScheme }) => {
  await page.goto(
    `/iframe.html?viewMode=story&id=pages-settings--download-folder&globals=theme:${colorScheme}`,
  );
  await page.getByRole("button", { name: "Open folder Movies" }).click();
  await page.getByRole("button", { name: "Use Movies as download folder" }).click();
  await expect(page.getByRole("button", { name: "Change download folder: Movies" })).toBeVisible();
});

test("editor saves a title and reopens the saved draft", async ({ page, colorScheme }) => {
  await page.goto(
    `/iframe.html?viewMode=story&id=pages-home--binge-editor&globals=theme:${colorScheme}`,
  );
  const dialog = page.getByRole("dialog");
  const title = dialog.getByLabel("title", { exact: true });
  await title.fill("Late night signals");
  await dialog.getByRole("button", { name: "save binge" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Late night signals" })).toBeVisible();
  await page.getByRole("button", { name: "Edit this binge" }).click();
  await expect(title).toHaveValue("Late night signals");
});

test("appending to a long binge reveals the new row and removal restores keyboard focus", async ({
  page,
  colorScheme,
}) => {
  const id = "pages-binges--long-list";
  await page.goto(`/iframe.html?viewMode=story&id=${id}&globals=theme:${colorScheme}`);
  await expect(page.locator("html")).toHaveAttribute("data-story-ready", id);
  const input = page.getByRole("combobox");
  await input.fill("synthetic");
  await page.getByRole("option", { name: /Synthetic Feature Beta/ }).click();
  const remove = page.getByRole("button", { name: "remove Synthetic Feature Beta" });
  await expect(remove).toBeInViewport({ ratio: 1 });
  await remove.press("Enter");
  await expect(
    page.getByRole("button", { name: /^move Signals from the abandoned relay station, chapter 8/ }),
  ).toBeFocused();
});

test("a rate-limited save accepts the revised draft without a page reload", async ({
  page,
  colorScheme,
}) => {
  const id = "pages-binges--save-rate-limited";
  await page.goto(`/iframe.html?viewMode=story&id=${id}&globals=theme:${colorScheme}`);
  await expect(page.locator("html")).toHaveAttribute("data-story-ready", id);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("title", { exact: true })).toHaveValue(/my edit/);
  await dialog.getByLabel("title", { exact: true }).fill("Another night");
  await dialog.getByRole("button", { name: "save binge" }).click();
  await expect(page.getByRole("heading", { name: "Another night" })).toBeVisible();
});

test("Enter recovers a failed search without adding the match", async ({ page, colorScheme }) => {
  const id = "pages-binges--search-unavailable";
  await page.goto(`/iframe.html?viewMode=story&id=${id}&globals=theme:${colorScheme}`);
  await expect(page.locator("html")).toHaveAttribute("data-story-ready", id);
  const input = page.getByRole("combobox");
  await input.press("Enter");
  await expect(page.getByRole("option", { name: /Synthetic Feature Beta/ })).toBeVisible();
  await expect(input).toHaveValue("synthetic");
  await expect(page.getByRole("button", { name: "remove Synthetic Feature Beta" })).toHaveCount(0);
});

test("retry replaces a failed catalog with results", async ({ page, colorScheme }) => {
  const id = "pages-catalog--movies-error";
  await page.goto(`/iframe.html?viewMode=story&id=${id}&globals=theme:${colorScheme}`);
  await page.getByRole("button", { name: "retry" }).click();
  await expect(page.locator('[data-slot="poster-card"]').first()).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the transfer warning icon follows the first line when the message wraps", async ({
  page,
  colorScheme,
}) => {
  await page.goto(
    `/iframe.html?viewMode=story&id=pages-search--transfer-error&globals=theme:${colorScheme}`,
  );
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: /confirm the send/ });
  await expect(toast).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const wrapped of [true, false]) {
    if (!wrapped)
      await page.addStyleTag({ content: "[data-sonner-toast] { width: 700px !important }" });
    const icon = await toast.locator("[data-icon] svg").boundingBox();
    const title = await toast.locator("[data-title]").evaluate((el) => {
      const { top, height } = el.getBoundingClientRect();
      return { top, height, line: parseFloat(getComputedStyle(el).lineHeight) };
    });
    if (!icon) throw new Error("Missing transfer icon");
    expect(title.height > title.line + 1).toBe(wrapped);
    expect(Math.abs(icon.y + icon.height / 2 - title.top - title.line / 2)).toBeLessThan(1);
  }
});

test("an unlisted movie keeps a searchable title", async ({ page }) => {
  await page.goto("/iframe.html?viewMode=story&id=pages-catalog--unlisted-movie");
  const link = page.getByRole("dialog").getByRole("link", { name: "search for this movie" });
  await expect(link).toBeVisible();
  expect(new URL((await link.getAttribute("href")) ?? "", page.url()).searchParams.get("q")).toBe(
    "Synthetic Feature Gamma 2014",
  );
});

test("rename can be canceled without leaving the editor and list changes are announced", async ({
  page,
}) => {
  await page.goto("/iframe.html?viewMode=story&id=pages-home--binge-editor");
  const dialog = page.getByRole("dialog");
  const rename = dialog.getByRole("button", { name: "change", exact: true });
  await rename.click();
  const name = dialog.getByLabel("your curator name");
  await expect(name).toBeFocused();
  await name.fill("temporary");
  await dialog.getByRole("button", { name: "cancel rename" }).click();
  await expect(rename).toBeFocused();
  await expect(dialog).toContainText("the night shift");
  await dialog
    .getByRole("button", { name: /^move / })
    .first()
    .press("ArrowDown");
  await expect(dialog.getByRole("status")).toContainText("position 2 of 2");
  await dialog
    .getByRole("button", { name: /^remove / })
    .first()
    .click();
  await expect(dialog.getByRole("status")).toContainText("Removed");
});
