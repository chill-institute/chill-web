import { useState } from "react";
import { InstituteBrand, InstituteTabs } from "@/components/top-nav";
import { SearchResults } from "@/components/search-results";
import { SearchResultTitleBehavior, SortBy, SortDirection } from "@/lib/types";
import { formatSearchResults } from "@/lib/search";
import { searchResult } from "../e2e/support/seeds";
import { page } from "./page";
import { Specimen, Sample } from "./specimen";

export default { title: "Patterns/Browsing" };
export const Navigation = page(
  "/",
  {},
  <Specimen title="Navigation">
    <Sample label="Home">
      <InstituteBrand />
    </Sample>
    {(["search", "movies", "tv-shows"] as const).map((active) => (
      <Sample label={active} key={active}>
        <div className="@container w-full">
          <InstituteTabs active={active} />
        </div>
      </Sample>
    ))}
  </Specimen>,
);
const results = [
  searchResult({ title: "Synthetic.Feature.Alpha.2010.1080p", seeders: 84n }),
  searchResult({
    id: "missing",
    title: "Synthetic.Feature.Beta.2014.720p",
    link: "",
    size: 4000000000n,
  }),
];
function Rows() {
  const [sort, setSort] = useState({ by: SortBy.SEEDERS, direction: SortDirection.DESC });
  return (
    <main className="mx-auto max-w-6xl p-4">
      <SearchResults
        results={formatSearchResults(results, [], [], [], sort.by, sort.direction)}
        sortBy={sort.by}
        sortDirection={sort.direction}
        titleBehavior={SearchResultTitleBehavior.TEXT}
        onSort={(by) =>
          setSort({
            by,
            direction:
              sort.by === by && sort.direction === SortDirection.DESC
                ? SortDirection.ASC
                : SortDirection.DESC,
          })
        }
      />
    </main>
  );
}
export const ResultRows = page("/search?q=synthetic", {}, <Rows />);
