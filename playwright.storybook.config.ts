import { defineConfig } from "@playwright/test";
import { playwrightPort } from "./e2e/support/port";
const port = playwrightPort(58330);
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: "./stories",
  testMatch: "catalog.spec.ts",
  workers: 3,
  fullyParallel: true,
  use: { baseURL, reducedMotion: "reduce", serviceWorkers: "block" },
  forbidOnly: !!process.env.CI,
  projects: (["light", "dark"] as const).flatMap((colorScheme) => [
    { name: colorScheme === "light" ? "desktop" : "desktop-dark", use: { colorScheme } },
    {
      name: colorScheme === "light" ? "mobile" : "mobile-dark",
      use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme },
    },
  ]),
  webServer: {
    command: `pnpm exec vp preview tmp/storybook --outDir . --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL + "/index.json",
  },
});
