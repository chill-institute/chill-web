import { RotateCcw, Undo2 } from "lucide-react";

import { sortOptionValue, sortOptions } from "@/components/quick-filters";
import { Button } from "@/ui/components/ui/button";
import { NativeSelect } from "@/ui/components/ui/native-select";
import { Switch } from "@/ui/components/ui/switch";
import {
  codecFilterLabels,
  codecFilters,
  resolutionFilterLabels,
  resolutionFilters,
  searchResultDisplayBehaviorLabels,
  searchResultDisplayBehaviors,
  searchResultTitleBehaviorLabels,
  searchResultTitleBehaviors,
  type ChillSettings,
} from "@/lib/types";

import type { PersistPatch } from "./types";

const row = "grid min-h-13 grid-cols-[minmax(0,1fr)_min(58vw,14rem)] items-center gap-2 py-2";

function Choices<T extends number>({
  label,
  values,
  labels,
  selected,
  disabled,
  change,
}: {
  label: string;
  values: readonly T[];
  labels: Record<T, string>;
  selected: readonly number[];
  disabled: boolean;
  change: (next: number[]) => void;
}) {
  return (
    <div className={row} role="group" aria-label={label}>
      <span>{label}</span>
      <div className="flex flex-wrap justify-end gap-1.5">
        {values.toReversed().map((value) => (
          <Button
            key={value}
            aria-pressed={selected.includes(value)}
            variant={selected.includes(value) ? "primary" : "default"}
            disabled={disabled}
            onClick={() =>
              change(
                selected.includes(value)
                  ? selected.filter((item) => item !== value)
                  : [...selected, value],
              )
            }
          >
            {labels[value]}
          </Button>
        ))}
      </div>
    </div>
  );
}

const toggles = [
  ["rememberQuickFilters", "Remember filters"],
  ["filterNastyResults", "Try to filter out nasty stuff"],
  ["filterResultsWithNoSeeders", "Hide results with no seeders"],
  ["smartSearch", "Smart search (beta)"],
  ["searchRedesign", "Search redesign (beta)"],
] as const;

const toggleDescriptions: Partial<Record<(typeof toggles)[number][0], string>> = {
  rememberQuickFilters: "Use the filters you choose in results for future searches.",
  searchRedesign: "Stream results as trackers respond and show live tracker status.",
};

function SearchPreferences({
  effective,
  persistPatch,
  onReset,
  canUndo,
  resetDisabled,
  disabled = false,
}: {
  effective: ChillSettings;
  persistPatch: PersistPatch;
  onReset: () => void;
  canUndo: boolean;
  resetDisabled: boolean;
  disabled?: boolean;
}) {
  const activeSort = sortOptionValue(effective.sortBy, effective.sortDirection);
  return (
    <div>
      <div className="divide-border-faint divide-y px-5 py-1 text-sm sm:px-6">
        <Choices
          label="Resolution"
          values={resolutionFilters}
          labels={resolutionFilterLabels}
          selected={effective.resolutionFilters}
          disabled={disabled}
          change={(resolutionFilters) => persistPatch({ resolutionFilters })}
        />
        <Choices
          label="Codec"
          values={codecFilters}
          labels={codecFilterLabels}
          selected={effective.codecFilters}
          disabled={disabled}
          change={(codecFilters) => persistPatch({ codecFilters })}
        />
        <label className={row}>
          <span>Sort by</span>
          <NativeSelect
            size="xs"
            disabled={disabled}
            aria-label="Sort results"
            value={activeSort}
            onChange={(event) => {
              const option = sortOptions.find(
                (item) => sortOptionValue(item.sortBy, item.sortDirection) === event.target.value,
              );
              if (option) {
                persistPatch({ sortBy: option.sortBy, sortDirection: option.sortDirection });
              }
            }}
          >
            {sortOptions.map((option) => (
              <option
                key={option.label}
                value={sortOptionValue(option.sortBy, option.sortDirection)}
              >
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </label>
        {toggles.map(([key, label]) => {
          const id = `settings-toggle-${key}`;
          const description = toggleDescriptions[key];
          const descriptionId = description
            ? key === "rememberQuickFilters"
              ? "filter-scope"
              : `${id}-description`
            : undefined;
          return (
            <label
              key={key}
              htmlFor={id}
              className="flex min-h-13 cursor-pointer items-center justify-between gap-3 py-2"
            >
              <span>
                {label}
                {description && (
                  <span id={descriptionId} className="text-fg-3 block">
                    {description}
                  </span>
                )}
              </span>
              <Switch
                id={id}
                aria-label={label}
                aria-describedby={descriptionId}
                disabled={disabled}
                checked={effective[key] === true}
                onCheckedChange={(checked) => persistPatch({ [key]: checked })}
              />
            </label>
          );
        })}
        {!effective.searchRedesign && (
          <label className={row}>
            <span>Show results</span>
            <NativeSelect
              size="xs"
              disabled={disabled}
              aria-label="Search result display behavior"
              name="search-result-display-behavior"
              value={String(effective.searchResultDisplayBehavior)}
              onChange={(event) => {
                const next = searchResultDisplayBehaviors.find(
                  (behavior) => String(behavior) === event.target.value,
                );
                if (next !== undefined) persistPatch({ searchResultDisplayBehavior: next });
              }}
            >
              {searchResultDisplayBehaviors.map((behavior) => (
                <option key={behavior} value={String(behavior)}>
                  {searchResultDisplayBehaviorLabels[behavior]}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
        <label className={row}>
          <span>Result titles</span>
          <NativeSelect
            size="xs"
            disabled={disabled}
            aria-label="Search result name behavior"
            name="search-result-name-behavior"
            value={String(effective.searchResultTitleBehavior)}
            onChange={(event) => {
              const next = searchResultTitleBehaviors.find(
                (behavior) => String(behavior) === event.target.value,
              );
              if (next !== undefined) persistPatch({ searchResultTitleBehavior: next });
            }}
          >
            {searchResultTitleBehaviors.map((behavior) => (
              <option key={behavior} value={String(behavior)}>
                {searchResultTitleBehaviorLabels[behavior]}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>
      <button
        type="button"
        disabled={disabled || resetDisabled}
        onClick={onReset}
        className="border-border-faint hover:bg-hover text-fg-1 flex min-h-13 w-full cursor-pointer items-center gap-3 border-t px-5 text-left text-sm font-medium disabled:cursor-not-allowed disabled:opacity-70 sm:px-6"
      >
        {canUndo ? (
          <Undo2 className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
        ) : (
          <RotateCcw className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
        )}
        {canUndo ? "Undo reset" : "Reset search preferences"}
      </button>
    </div>
  );
}

export { SearchPreferences };
