import { AppErrorFallback } from "@/ui/components/app-error-fallback";
import { page } from "./page";
export default { title: "Pages/Public" };
const signedOut = { signedOut: true };
export const About = page("/about", signedOut);
export const Privacy = page("/privacy", signedOut);
export const Help = page("/help", signedOut);
export const NotFound = page("/missing");
export const BackendUnavailable = page("/movies", { offline: true });
export const AppError = {
  render: () => (
    <AppErrorFallback error={new Error("Could not open the catalog.")} release="preview" />
  ),
};
