import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import type { ComponentProps } from "react";

import { cn } from "../../lib/cn";

function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "group border-border-control bg-surface-2 data-checked:bg-fg-1 focus-visible:ring-ring-focus focus-visible:ring-offset-app relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="bg-fg-3 group-data-checked:bg-surface block size-3.5 rounded-full transition-transform group-data-checked:translate-x-4" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
