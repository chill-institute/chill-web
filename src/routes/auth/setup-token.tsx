import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/auth/setup-token")({
  beforeLoad: () => {
    throw redirect({ to: "/auth/chilly-token", replace: true });
  },
});
