import type { ChillSettings } from "@/lib/types";

export type PersistPatch = (patch: Partial<ChillSettings>) => void;
