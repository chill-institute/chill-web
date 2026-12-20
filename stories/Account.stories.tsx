import { within } from "storybook/test";
import { AuthSuccessFallback } from "@/auth/components/auth-success-fallback";
import { page, clickButtons } from "./page";
export default { title: "Pages/Account" };
const signedOut = { signedOut: true };
export const SignIn = page("/sign-in", signedOut);
export const MembershipError = page("/sign-in?error=AccessDenied", signedOut);
export const SessionExpired = page("/sign-in?error=SessionExpired", signedOut);
export const ProviderUnavailable = page("/sign-in?error=PutioUnavailable", signedOut);
export const SigningIn = { render: () => <AuthSuccessFallback /> };
export const CliAndMcp = { name: "CLI and MCP", ...page("/auth/chilly-token") };
export const Stremio = page("/stremio");
export const AddOnLink = {
  name: "Add-on Link",
  ...page("/stremio"),
  play: async () => {
    await clickButtons("get add-on link")();
    await within(document.body).findByRole("link", { name: "install chill" });
  },
};
export const Disconnect = { ...page("/stremio"), play: clickButtons("disconnect Stremio") };
