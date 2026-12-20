import { createFileRoute, Navigate, useLocation } from "@tanstack/react-router";

import { SignInRedirect } from "@/auth/components/sign-in-redirect";
import { useAuth } from "@/auth/auth";
import { settingsMask, settingsPaths } from "@/components/shell-settings-menu";

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const auth = useAuth();
  const path = useLocation({
    select: (location) => location.maskedLocation?.pathname ?? location.pathname,
  });
  if (!auth.isAuthenticated) return <SignInRedirect />;
  const section =
    path === settingsPaths.search
      ? "search"
      : path === settingsPaths.trackers
        ? "trackers"
        : path === settingsPaths["download-folder"]
          ? "download-folder"
          : "general";
  return <Navigate to="/" replace {...settingsMask({ section, origin: "direct", depth: 0 })} />;
}
