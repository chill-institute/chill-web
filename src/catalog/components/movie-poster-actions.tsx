import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Check, CircleHelp, Download, ExternalLink, X } from "lucide-react";
import { toast } from "sonner";

import { transferFailure } from "@/auth/errors";
import { useMountEffect } from "@/ui/hooks/use-effects";
import { useApi } from "@/auth/api-context";
import { Button } from "@/ui/components/ui/button";
import { Spinner } from "@/ui/components/ui/spinner";
import { movieSearchQuery } from "@/catalog/queries/options";
import { canSendResult, formatSearchResults } from "@/lib/search";
import {
  codecFilterLabels,
  codecFilters,
  resolutionFilterLabels,
  resolutionFilters,
  SortBy,
  SortDirection,
} from "@/lib/types";
import { useSettingsQuery } from "@/queries/settings";
import type { Movie } from "@/catalog/lib/types";

export function MoviePosterActions({ movie }: { movie: Movie }) {
  const api = useApi();
  const settingsQuery = useSettingsQuery();
  const settings = settingsQuery.data;
  const [inspect, setInspect] = useState(false);
  const resetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resolutionPref = settings?.search?.resolutionFilters ?? [];
  const codecPref = settings?.search?.codecFilters ?? [];

  function preferenceLabel(): string {
    const res =
      resolutionPref.length === 1
        ? resolutionFilters.find((f) => f === resolutionPref[0])
        : undefined;
    const codec = codecPref.length === 1 ? codecFilters.find((f) => f === codecPref[0]) : undefined;
    return [
      res !== undefined ? resolutionFilterLabels[res] : null,
      codec !== undefined ? codecFilterLabels[codec] : null,
    ]
      .filter(Boolean)
      .join(" ");
  }

  useMountEffect(() => () => {
    if (resetRef.current) clearTimeout(resetRef.current);
  });

  const { mutate, status, data, reset } = useMutation({
    gcTime: 0,
    networkMode: "always",
    mutationFn: async (query: string) => {
      const response = await api.search(query, undefined);
      const ranked = formatSearchResults(
        response.results,
        resolutionPref,
        codecPref,
        [],
        SortBy.SEEDERS,
        SortDirection.DESC,
      );
      const top = ranked.find(canSendResult);
      if (!top) {
        const label = preferenceLabel();
        toast(label ? `no ${label} result for ${movie.title}` : `no results for ${movie.title}`);
        return "empty";
      }
      try {
        await api.addTransfer(top.link, { media: "movie", source: movie.source });
      } catch (error) {
        const failure = transferFailure(error);
        toast.error(failure.message);
        return failure.kind;
      }
      toast.success(`sent “${top.title}” to put.io`);
      return "sent";
    },
    onError: () => {
      toast.error(`couldn't find releases for ${movie.title}`);
    },
  });
  const canSend = status === "idle" && settingsQuery.isSuccess && !settingsQuery.isPlaceholderData;
  function downloadTopResult() {
    const query = movieSearchQuery(movie);
    if (!query || !canSend) return;
    mutate(query, {
      onSettled: (outcome) => {
        resetRef.current = setTimeout(outcome === "unknown" ? () => setInspect(true) : reset, 2500);
      },
    });
  }

  const downloadIcon = inspect ? (
    <ExternalLink />
  ) : status === "pending" ? (
    <Spinner />
  ) : status === "success" && data === "sent" ? (
    <Check className="text-success" />
  ) : data === "unknown" ? (
    <CircleHelp />
  ) : status !== "idle" ? (
    <X className="text-error" />
  ) : (
    <Download />
  );

  const label = preferenceLabel();

  return (
    <div className="flex w-full gap-1.5 sm:w-auto">
      <Button
        variant="default"
        size="sm-icon"
        className="w-full"
        disabled={!canSend && !inspect}
        aria-label={
          inspect
            ? `Check transfers in put.io for ${movie.title}`
            : `Download top result for ${movie.title}`
        }
        title={
          inspect
            ? "check transfers in put.io"
            : label
              ? `Download top ${label} result`
              : "Download top result"
        }
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (inspect) {
            window.open("https://put.io/transfers", "_blank", "noopener,noreferrer");
            return;
          }
          downloadTopResult();
        }}
      >
        {downloadIcon}
        <span className="sm:hidden">{inspect ? "check transfers" : "send to put.io"}</span>
      </Button>
    </div>
  );
}
