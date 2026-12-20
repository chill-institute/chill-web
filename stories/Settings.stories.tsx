import { page, clickButtons } from "./page";
import type { Scenario } from "./scenario";

export default { title: "Pages/Settings" };

function settings(scenario: Scenario = {}, ...steps: (string | RegExp)[]) {
  return { ...page("/movies", scenario), play: clickButtons("settings", ...steps) };
}

export const General = settings();
export const Loading = settings({ loading: "GetUserSettings" });
export const Modal = { ...page("/search?q=synthetic"), play: clickButtons("settings") };
export const SearchPreferences = settings({}, "Manage search preferences");
export const Trackers = settings({}, /^Manage trackers/);
export const TrackerError = settings({ failure: "GetIndexers" });
export const ProviderError = settings({ failure: "GetUserSettings" });
export const DownloadFolder = settings({}, /^Change download folder/);
