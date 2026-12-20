import { createFileRoute, Outlet } from "@tanstack/react-router";
import { InstituteFooter } from "@/ui/components/institute-footer";

export const Route = createFileRoute("/_docs")({ component: DocumentLayout });

function DocumentLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Outlet />
      <InstituteFooter />
    </div>
  );
}
