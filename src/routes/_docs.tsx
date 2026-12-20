import { createFileRoute, Outlet } from "@tanstack/react-router";
import { InstituteFooter } from "@/ui/components/institute-footer";
import { instituteLogoUrl } from "@/ui/lib/brand-assets";

export const Route = createFileRoute("/_docs")({ component: DocumentLayout });

function DocumentLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <main className="mx-auto w-full max-w-2xl px-5 pt-8 pb-16 sm:pt-14">
        <a href="/" className="text-fg-2 inline-flex items-center gap-2 text-sm hover:underline">
          <img
            src={instituteLogoUrl}
            alt=""
            width={32}
            height={32}
            className="border-border-strong rounded border"
          />
          chill.institute home
        </a>
        <article className="border-border-strong mt-6 border-t pt-8 text-lg leading-relaxed wrap-break-word [&_a]:underline [&_a]:underline-offset-4 [&_h1]:mb-6 [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:scroll-mt-6 [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-4 [&_ul]:list-disc [&_ul]:pl-6">
          <Outlet />
        </article>
      </main>
      <InstituteFooter />
    </div>
  );
}
