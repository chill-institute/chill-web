import type { StorybookConfig } from "@storybook/react-vite";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";

export default {
  framework: { name: "@storybook/react-vite", options: { builder: { viteConfigPath: null } } },
  stories: ["../stories/**/*.stories.tsx"],
  staticDirs: ["fonts", "test"].map((name) => ({ from: `../public/${name}`, to: `/${name}` })),
  core: { disableTelemetry: true },
  typescript: { reactDocgen: false },
  features: { sidebarOnboardingChecklist: false, menuOnboardingChecklist: false },
  viteFinal(config) {
    return mergeConfig(config, {
      envDir: false,
      define: {
        "import.meta.env.VITE_PUBLIC_API_BASE_URL": JSON.stringify("https://api.example.invalid"),
        "import.meta.env.VITE_PUBLIC_STREMIO_BASE_URL": JSON.stringify(
          "https://stremio.example.invalid",
        ),
        "import.meta.env.VITE_PUBLIC_SENTRY_DSN": JSON.stringify(""),
      },
      resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
      plugins: [tailwindcss()],
    });
  },
} satisfies StorybookConfig;
