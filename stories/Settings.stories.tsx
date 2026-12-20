import { page, clickButtons } from "./page";
export default { title: "Pages/Settings" };
export const General = page("/settings");
export const Loading = page("/settings", { loading: "GetUserSettings" });
export const Modal = { ...page("/movies"), play: clickButtons("settings") };
export const SearchPreferences = {
  ...page("/settings"),
  play: clickButtons("Manage search preferences"),
};
export const Trackers = { ...page("/settings"), play: clickButtons(/^Manage trackers/) };
export const TrackerError = page("/settings", { failure: "GetIndexers" });
export const ProviderError = page("/settings", { failure: "GetUserSettings" });
export const DownloadFolder = {
  ...page("/settings"),
  play: clickButtons(/^Change download folder/),
};
