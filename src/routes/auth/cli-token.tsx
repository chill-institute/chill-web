import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/auth/cli-token")({
  beforeLoad: () => {
    throw redirect({ to: "/auth/chilly-token", replace: true });
  },
});
