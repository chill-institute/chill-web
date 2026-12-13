import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { Check, CircleHelp, Download, X } from "lucide-react";
import { toast } from "sonner";

import { transferFailure } from "@/auth/errors";
import { useMountEffect } from "@/ui/hooks/use-effects";
import { useApi } from "@/auth/api-context";
import { Button } from "@/ui/components/ui/button";
import { Spinner } from "@/ui/components/ui/spinner";
import { formatSearchResults } from "@/lib/search";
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

function movieQuery(movie: Movie): string {
  return [movie.title, movie.year].filter(Boolean).join(" ").trim();
}

export function MoviePosterActions({ movie }: { movie: Movie }) {
  const api = useApi();
  const settings = useSettingsQuery().data;
  const resetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const remember = settings?.search?.rememberQuickFilters ?? false;
  const resolutionPref = remember ? (settings?.search?.resolutionFilters ?? []) : [];
  const codecPref = remember ? (settings?.search?.codecFilters ?? []) : [];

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
      const top = ranked[0];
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
  function downloadTopResult() {
    const query = movieQuery(movie);
    if (!query || status === "pending") return;
    if (resetRef.current) clearTimeout(resetRef.current);
    mutate(query, {
      onSettled: () => {
        resetRef.current = setTimeout(reset, 2500);
      },
    });
  }

  const downloadIcon =
    status === "pending" ? (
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
        disabled={status === "pending"}
        aria-label={`Download top result for ${movie.title}`}
        title={label ? `Download top ${label} result` : "Download top result"}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          downloadTopResult();
        }}
      >
        {downloadIcon}
        <span className="sm:hidden">send to put.io</span>
      </Button>
    </div>
  );
}
