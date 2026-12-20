import Markdown from "markdown-to-jsx";
import type { ComponentProps } from "react";
import { useMountEffect } from "@/ui/hooks/use-effects";
import { AuthPage } from "@/ui/components/auth-page";

function DocumentLink({ href, ...props }: ComponentProps<"a">) {
  return <a {...props} href={href?.replace(/^https:\/\/chill\.institute(?:\/|$)/, "/")} />;
}

export function DocumentPage({ title, source }: { title: string; source: string }) {
  useMountEffect(() => {
    const previous = document.title;
    document.title = `${title} · chill.institute`;
    return () => {
      document.title = previous;
    };
  });
  const [heading, ...body] = source.trim().split("\n");
  return (
    <AuthPage
      title={heading?.replace(/^# /, "")}
      contentClassName="max-w-3xl translate-y-0"
      logoHref="/"
    >
      <article className="text-base leading-relaxed wrap-break-word [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-5 [&_h2]:mb-1 [&_h2]:scroll-mt-6 [&_h2]:text-2xl [&_h2:first-child]:mt-0 [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-4 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ul]:pl-6">
        <Markdown options={{ disableParsingRawHTML: true, overrides: { a: DocumentLink } }}>
          {body.join("\n").trim()}
        </Markdown>
      </article>
    </AuthPage>
  );
}
