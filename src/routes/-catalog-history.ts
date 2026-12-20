import { useLayoutEffect } from "react";
import { useLocation, useRouter } from "@tanstack/react-router";

type CatalogPath = "/movies" | "/tv-shows";

declare module "@tanstack/react-router" {
  interface HistoryState {
    catalogFrom?: CatalogPath;
  }
}

export function useCatalogClose(path: CatalogPath, id: string, replaceWithList: () => void) {
  const router = useRouter();
  const fromCatalog = useLocation({ select: (location) => location.state.catalogFrom === path });

  useLayoutEffect(() => {
    if (!fromCatalog) return;
    return () => {
      if (router.state.location.pathname !== path) return;
      requestAnimationFrame(() => {
        if (router.state.location.pathname === path) {
          document.getElementById(`poster-${id}`)?.focus({ preventScroll: true });
        }
      });
    };
  }, [fromCatalog, id, path, router]);

  return () => {
    if (fromCatalog && router.history.canGoBack()) {
      router.history.back();
    } else {
      replaceWithList();
    }
  };
}
