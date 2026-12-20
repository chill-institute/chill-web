import Markdown from "markdown-to-jsx";
import type { ComponentProps } from "react";
import { useMountEffect } from "@/ui/hooks/use-effects";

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
  return (
    <Markdown options={{ disableParsingRawHTML: true, overrides: { a: DocumentLink } }}>
      {source}
    </Markdown>
  );
}
