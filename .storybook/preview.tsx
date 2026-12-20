import type { Preview } from "@storybook/react-vite";
import { setThemeStore } from "@/ui/hooks/theme-store";
import "./preview.css";

export default {
  parameters: {
    throwPlayFunctionExceptions: true,
    layout: "fullscreen",
    backgrounds: { disable: true },
    options: { storySort: { order: ["Foundations", "Components", "Patterns", "Pages"] } },
  },
  globalTypes: {
    theme: { toolbar: { icon: "paintbrush", items: ["light", "dark"], dynamicTitle: true } },
  },
  initialGlobals: { theme: "light" },
  afterEach({ id }) {
    document.documentElement.dataset.storyReady = id;
  },
  decorators: [
    (Story, context) => {
      const dark = context.globals.theme === "dark";
      setThemeStore(dark ? "dark" : "light");
      document.documentElement.classList.toggle("dark", dark);
      return <Story />;
    },
  ],
} satisfies Preview;
