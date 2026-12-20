import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, CircleHelp, ExternalLink, XCircle } from "lucide-react";
import { type PropsWithChildren, useRef, useState } from "react";

import type { CatalogOriginInput } from "@/api/api";
import { Button } from "@/ui/components/ui/button";
import { Spinner } from "@/ui/components/ui/spinner";
import { useMountEffect } from "@/ui/hooks/use-effects";

import { useApi } from "../api-context";
import { transferFailure } from "../errors";

type Props = PropsWithChildren<{
  ariaLabel?: string;
  className?: string;
  catalogOrigin?: CatalogOriginInput;
  url: string;
}>;

export function AddTransferButton({
  children = "send to put.io",
  ariaLabel,
  className,
  catalogOrigin,
  url,
}: Props) {
  const api = useApi();
  const [viewInPutio, setViewInPutio] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useMountEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  });
  const { mutate, status, error, reset } = useMutation({
    mutationFn: () => api.addTransfer(url, catalogOrigin),
    gcTime: 0,
    networkMode: "always",
    onSuccess: () => {
      if (!button.current) toast.success("sent transfer to put.io");
    },
    onError: (cause) => {
      toast.error(transferFailure(cause).message);
    },
  });
  const failure = status === "error" ? transferFailure(error) : null;

  const unknown = failure?.kind === "unknown";
  const coolingDown = status === "error" && !viewInPutio;
  const iconOnly = typeof children !== "string";
  const phase = viewInPutio ? "view" : status;
  const { icon, text } = (() => {
    if (viewInPutio && unknown) return { icon: <ExternalLink />, text: "check transfers" };
    if (viewInPutio)
      return { icon: <ExternalLink className="text-success" />, text: "see in put.io" };
    if (status === "pending") return { icon: <Spinner />, text: "sending" };
    if (status === "success")
      return { icon: <CheckCircle2 className="text-success" />, text: "sent!" };
    if (failure)
      return {
        icon: failure.kind === "unknown" ? <CircleHelp /> : <XCircle className="text-error" />,
        text: failure.kind === "unknown" ? "unconfirmed" : "failed",
      };
    return { icon: null, text: children };
  })();
  const accessibleLabel =
    viewInPutio && unknown
      ? "check transfers in put.io"
      : failure
        ? failure.message
        : typeof text === "string"
          ? text
          : (ariaLabel ?? "send to put.io");

  function sendOrOpenTransfer() {
    if (viewInPutio) {
      window.open("https://put.io/transfers", "_blank", "noopener,noreferrer");
      return;
    }
    if (status !== "idle") {
      return;
    }
    mutate(undefined, {
      onSuccess: () => {
        timer.current = setTimeout(() => setViewInPutio(true), 1000);
      },
      onError: (cause) => {
        timer.current = setTimeout(
          transferFailure(cause).kind === "unknown" ? () => setViewInPutio(true) : reset,
          3000,
        );
      },
    });
  }

  return (
    <Button
      ref={button}
      type="button"
      className={className}
      disabled={status === "pending" || coolingDown}
      focusableWhenDisabled={status === "pending" || coolingDown}
      onClick={sendOrOpenTransfer}
      aria-label={accessibleLabel}
      title={viewInPutio && unknown ? accessibleLabel : undefined}
      aria-live="polite"
    >
      <span className="grid items-center justify-items-center">
        <span aria-hidden="true" className="invisible col-start-1 row-start-1">
          {children}
        </span>
        {!iconOnly ? (
          <span
            aria-hidden="true"
            className="invisible col-start-1 row-start-1 flex items-center gap-1"
          >
            <ExternalLink />
            see in put.io
          </span>
        ) : null}
        <span
          key={phase}
          className="animate-feedback-in col-start-1 row-start-1 flex items-center gap-1"
        >
          {icon ? <span data-icon="inline-start">{icon}</span> : null}
          {!iconOnly || !icon ? <span>{text}</span> : null}
        </span>
      </span>
    </Button>
  );
}
