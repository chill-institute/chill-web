import { within } from "storybook/test";
import { showPwaUpdateToast } from "@/ui/lib/pwa-update-toast";
import { binge, bingesResponse } from "../e2e/support/seeds";
import { page, clickButtons } from "./page";

export default { title: "Pages/Home" };
export const LatestBinge = page("/");
export const NoBinges = page("/", { responses: { ListBinges: bingesResponse([]) } });
export const BingeEditor = {
  ...page("/", {
    responses: {
      ListBinges: bingesResponse([binge()], { canCurate: true, curatorName: "the night shift" }),
    },
  }),
  play: clickButtons("Edit this binge"),
};
export const UpdateAvailable = {
  name: "PWA Update Available",
  ...page("/"),
  play: async () => {
    await within(document.body).findByText("Welcome to The Institute");
    showPwaUpdateToast(() => Promise.resolve());
  },
};
