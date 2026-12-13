import { useId } from "react";
import { CheckboxField } from "@/ui/components/checkbox-field";
import { NativeSelect } from "@/ui/components/ui/native-select";
import { cn } from "@/ui/lib/cn";
import type { FilterState } from "@/hooks/use-search-filters";
import {
  SortBy,
  SortDirection,
  codecFilterLabels,
  codecFilters,
  resolutionFilterLabels,
  resolutionFilters,
  type ChillSettings,
} from "@/lib/types";

type QuickFilterSort = {
  sortBy: ChillSettings["sortBy"];
  sortDirection: ChillSettings["sortDirection"];
};

type Props = {
  filters: FilterState;
  onResolutionChange: (
    update: (values: FilterState["resolution"]) => FilterState["resolution"],
  ) => void;
  onCodecChange: (update: (values: FilterState["codec"]) => FilterState["codec"]) => void;
  onSortChange: (next: QuickFilterSort) => void;
  groupReleases?: { enabled: boolean; onChange: (next: boolean) => void };
  className?: string;
  inlineOnDesktop?: boolean;
  disabled?: boolean;
};

// Each option pins both a field and a direction; both directions are offered so the
// select can always represent (and switch between) the sorts it exposes.
const sortOptions = [
  { label: "↓ seeders", sortBy: SortBy.SEEDERS, sortDirection: SortDirection.DESC },
  { label: "↑ seeders", sortBy: SortBy.SEEDERS, sortDirection: SortDirection.ASC },
  { label: "↓ size", sortBy: SortBy.SIZE, sortDirection: SortDirection.DESC },
  { label: "↑ size", sortBy: SortBy.SIZE, sortDirection: SortDirection.ASC },
  { label: "↓ age", sortBy: SortBy.UPLOADED_AT, sortDirection: SortDirection.DESC },
  { label: "↑ age", sortBy: SortBy.UPLOADED_AT, sortDirection: SortDirection.ASC },
] as const;

// The value includes the direction so the select shows the active sort and
// switching the same field to the opposite direction still fires onChange.
function sortOptionValue(
  sortBy: ChillSettings["sortBy"],
  sortDirection: ChillSettings["sortDirection"],
) {
  return `${String(sortBy)}:${String(sortDirection)}`;
}

// Highest first: 2160p → 720p, x265 → x264.
const resolutionOrder = [...resolutionFilters].reverse();
const codecOrder = [...codecFilters].reverse();

function toggle<T>(values: readonly T[], value: T, checked: boolean): T[] {
  if (!checked) return values.filter((v) => v !== value);
  return values.includes(value) ? [...values] : [...values, value];
}

function FilterGroup({
  label,
  children,
  inlineOnDesktop = false,
}: {
  label: string;
  children: React.ReactNode;
  inlineOnDesktop?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "text-fg-3 w-20 shrink-0 text-sm @4xl:inline @4xl:w-auto",
          inlineOnDesktop ? "md:w-auto" : "@2xl:hidden",
        )}
      >
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{children}</div>
    </div>
  );
}

export function QuickFilters({
  filters,
  onResolutionChange,
  onCodecChange,
  onSortChange,
  groupReleases,
  className,
  inlineOnDesktop = false,
  disabled = false,
}: Props) {
  const id = useId();
  const activeSortValue = sortOptionValue(filters.sortBy, filters.sortDirection);

  return (
    <div role="group" aria-label="Quick filters" className={cn("@container", className)}>
      <div
        className={cn(
          "flex flex-col gap-3",
          inlineOnDesktop
            ? "md:flex-row md:items-center md:gap-x-4 md:gap-y-2"
            : "@2xl:flex-row @2xl:items-center @2xl:gap-x-4 @2xl:gap-y-2",
        )}
      >
        <FilterGroup label="resolution" inlineOnDesktop={inlineOnDesktop}>
          {resolutionOrder.map((filter) => (
            <CheckboxField
              key={String(filter)}
              id={`${id}-qf-res-${String(filter)}`}
              disabled={disabled}
              checked={filters.resolution.includes(filter)}
              onCheckedChange={(checked) =>
                onResolutionChange((values) => toggle(values, filter, checked))
              }
            >
              {resolutionFilterLabels[filter]}
            </CheckboxField>
          ))}
        </FilterGroup>

        <span
          aria-hidden="true"
          className={cn(
            "bg-border-hairline hidden h-3.5 w-px",
            inlineOnDesktop ? "md:block" : "@2xl:block",
          )}
        />

        <FilterGroup label="codec" inlineOnDesktop={inlineOnDesktop}>
          {codecOrder.map((filter) => (
            <CheckboxField
              key={String(filter)}
              id={`${id}-qf-codec-${String(filter)}`}
              disabled={disabled}
              checked={filters.codec.includes(filter)}
              onCheckedChange={(checked) =>
                onCodecChange((values) => toggle(values, filter, checked))
              }
            >
              {codecFilterLabels[filter]}
            </CheckboxField>
          ))}
        </FilterGroup>

        <div
          className={
            groupReleases
              ? "flex flex-col items-start gap-3 @min-[19rem]:flex-row @min-[19rem]:flex-wrap @min-[19rem]:items-center @min-[19rem]:justify-between @2xl:contents"
              : "contents"
          }
        >
          {groupReleases ? (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "bg-border-hairline hidden h-3.5 w-px",
                  inlineOnDesktop ? "md:block" : "@2xl:block",
                )}
              />
              <CheckboxField
                id="qf-group-releases"
                disabled={disabled}
                checked={groupReleases.enabled}
                onCheckedChange={groupReleases.onChange}
              >
                group releases
              </CheckboxField>
            </>
          ) : null}

          <div
            className={cn(
              "hidden",
              inlineOnDesktop ? "md:block md:flex-1" : "@2xl:block @2xl:flex-1",
            )}
          />

          <div
            className={
              groupReleases ? "flex items-center gap-2 @2xl:gap-3" : "flex items-center gap-3"
            }
          >
            <span
              className={cn(
                "text-fg-3 w-20 shrink-0 text-sm",
                groupReleases ? "w-auto" : inlineOnDesktop ? "md:w-auto" : "@2xl:w-auto",
              )}
            >
              sort by
            </span>
            <NativeSelect
              disabled={disabled}
              aria-label="Sort results"
              wrapperClassName={groupReleases ? "w-28 @2xl:w-32" : "w-32"}
              size="xs"
              value={activeSortValue}
              onChange={(event) => {
                const option = sortOptions.find(
                  (o) => sortOptionValue(o.sortBy, o.sortDirection) === event.target.value,
                );
                if (option) {
                  onSortChange({ sortBy: option.sortBy, sortDirection: option.sortDirection });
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
          </div>
        </div>
      </div>
    </div>
  );
}
