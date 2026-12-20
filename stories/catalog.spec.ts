import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import * as v from "valibot";
const index = v.parse(
  v.object({ entries: v.record(v.string(), v.object({ type: v.string() })) }),
  JSON.parse(readFileSync("tmp/storybook/index.json", "utf8")),
);
for (const [id, entry] of Object.entries(index.entries)) {
  if (entry.type !== "story") continue;
  test(id, async ({ page, baseURL, isMobile }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === baseURL) return route.continue();
      errors.push(url.origin);
      return route.abort();
    });
    const theme = isMobile ? "dark" : "light";
    await page.goto(`/iframe.html?viewMode=story&id=${id}&globals=theme:${theme}`);
    await expect(page.locator("html")).toHaveAttribute("data-story-ready", id);
    await expect(page.locator("#storybook-root")).not.toBeEmpty();
    if (id.startsWith("pages-settings--")) {
      const name =
        id === "pages-settings--download-folder" ? /choose download folder/i : /^settings$/i;
      await expect(page.getByRole("dialog", { name })).toBeVisible();
    }
    await expect(page.locator("body")).toHaveClass(/sb-show-main/);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(
      isMobile,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
