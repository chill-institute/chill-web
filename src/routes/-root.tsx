import { Outlet, useMatches } from "@tanstack/react-router";
import { AppErrorBoundary } from "@/ui/components/app-error-boundary";
import { AuthProvider } from "@/auth/auth";
import { ChillApiProvider } from "@/lib/api";
import { TooltipProvider } from "@/ui/components/ui/tooltip";
import { RootContent } from "@/routes/-root-content";

function Root() {
  const isDocument = useMatches({
    select: (matches) => matches.some((match) => match.routeId === "/_docs"),
  });
  return (
    <AppErrorBoundary release={import.meta.env.VITE_PUBLIC_RELEASE}>
      {isDocument ? (
        <Outlet />
      ) : (
        <AuthProvider>
          <ChillApiProvider>
            <TooltipProvider>
              <RootContent />
            </TooltipProvider>
          </ChillApiProvider>
        </AuthProvider>
      )}
    </AppErrorBoundary>
  );
}

export { Root };
