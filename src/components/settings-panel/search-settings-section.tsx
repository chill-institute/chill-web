import { QuickFilters } from "@/components/quick-filters";
import { Button } from "@/ui/components/ui/button";
import { CheckboxField } from "@/ui/components/checkbox-field";
import { SettingsSection } from "@/ui/components/settings-section";
import type { FilterState } from "@/hooks/use-search-filters";
import type { ChillSettings } from "@/lib/types";

import type { PersistPatch } from "./types";

const NO_OTHER_FILTERS: FilterState["other"] = [];

function SearchSettingsSection({
  effective,
  onReset,
  canUndo,
  resetDisabled,
  persistPatch,
  disabled = false,
}: {
  disabled?: boolean;
  onReset: () => void;
  canUndo: boolean;
  resetDisabled: boolean;
  effective: ChillSettings;
  persistPatch: PersistPatch;
}) {
  const filters: FilterState = {
    resolution: effective.resolutionFilters,
    codec: effective.codecFilters,
    other: NO_OTHER_FILTERS,
    sortBy: effective.sortBy,
    sortDirection: effective.sortDirection,
  };

  return (
    <SettingsSection
      title={
        <span className="flex flex-wrap items-center justify-between gap-x-1">
          <span>Search preferences</span>
          <Button variant="ghost" size="sm" disabled={disabled || resetDisabled} onClick={onReset}>
            {canUndo ? "undo reset" : "reset search preferences"}
          </Button>
        </span>
      }
    >
      <QuickFilters
        className="mb-1"
        disabled={disabled}
        filters={filters}
        inlineOnDesktop
        onResolutionChange={(update) =>
          persistPatch({ resolutionFilters: update(filters.resolution) })
        }
        onCodecChange={(update) => persistPatch({ codecFilters: update(filters.codec) })}
        onSortChange={(next) =>
          persistPatch({ sortBy: next.sortBy, sortDirection: next.sortDirection })
        }
      />
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <CheckboxField
          disabled={disabled}
          id="remember-filters"
          checked={effective.rememberQuickFilters}
          onCheckedChange={(rememberQuickFilters) => persistPatch({ rememberQuickFilters })}
          aria-describedby="filter-scope"
        >
          remember filters
        </CheckboxField>
        <span id="filter-scope" className="text-fg-3 text-sm">
          {effective.rememberQuickFilters
            ? "changes in results update these defaults"
            : "changes in results apply to one search"}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-3">
        <CheckboxField
          disabled={disabled}
          id="filter-nasty"
          checked={effective.filterNastyResults}
          onCheckedChange={(checked) => persistPatch({ filterNastyResults: checked === true })}
        >
          Try to filter out nasty stuff
        </CheckboxField>
        <CheckboxField
          disabled={disabled}
          id="filter-no-seeders"
          checked={effective.filterResultsWithNoSeeders}
          onCheckedChange={(checked) =>
            persistPatch({ filterResultsWithNoSeeders: checked === true })
          }
        >
          hide results with no seeders
        </CheckboxField>
        <CheckboxField
          disabled={disabled}
          id="smart-search"
          checked={effective.smartSearch === true}
          onCheckedChange={(checked) => persistPatch({ smartSearch: checked === true })}
        >
          Smart search (beta)
        </CheckboxField>
      </div>
    </SettingsSection>
  );
}

export { SearchSettingsSection };
