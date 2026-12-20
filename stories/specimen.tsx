import type { ReactNode } from "react";

export function Specimen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-8 sm:py-12">
      <h1>{title}</h1>
      <div className="border-border-strong bg-surface shadow-press divide-border-faint divide-y rounded-xl border">
        {children}
      </div>
    </main>
  );
}

export function Sample({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="grid items-start gap-4 p-5 sm:grid-cols-[9rem_1fr] sm:p-6">
      <h2 className="text-fg-3 font-sans text-sm font-medium">{label}</h2>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-6">{children}</div>
    </section>
  );
}
