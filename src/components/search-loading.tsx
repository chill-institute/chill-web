import { Skeleton } from "@/ui/components/ui/skeleton";

const TABLE_ROW_SKELETON_SLOTS = Array.from({ length: 8 }, (_, i) => `row-${i}`);
const CARD_SKELETON_SLOTS = Array.from({ length: 4 }, (_, i) => `card-${i}`);
const metaSkeletonSlots = ["source", "size", "seeders", "age"];

function SearchResultCardLoading() {
  return (
    <div className="border-border-strong bg-surface mb-4 overflow-hidden rounded border">
      <div className="px-6 py-5">
        <Skeleton className="h-[2.45rem] w-full" />
        <div className="border-border-faint my-3 flex min-h-15 flex-wrap items-center gap-x-3 gap-y-1.5 border-y py-2.5">
          {metaSkeletonSlots.map((slot) => (
            <Skeleton key={slot} className="h-3 w-14" />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-[1.875rem] w-8" />
          <Skeleton className="h-[1.875rem] w-28" />
        </div>
      </div>
    </div>
  );
}

function SearchResultTableHeaderLoading() {
  return (
    <thead className="border-border-strong border-b">
      <tr>
        <th scope="col" className="pr-2 pb-1.5 text-left">
          <Skeleton className="h-5 w-56" />
        </th>
        <th scope="col" className="px-2 pb-1 text-center">
          <Skeleton className="mx-auto h-4 w-12" />
        </th>
        <th scope="col" className="px-2 pb-1 text-center">
          <Skeleton className="mx-auto h-4 w-8" />
        </th>
        <th scope="col" className="px-2 pb-1 text-center">
          <Skeleton className="mx-auto h-4 w-12" />
        </th>
        <th scope="col" className="px-2 pb-1 text-center">
          <Skeleton className="mx-auto h-4 w-7" />
        </th>
        <th scope="col" className="px-2 pb-1 text-center">
          <Skeleton className="mx-auto h-4 w-6" />
        </th>
        <th scope="col" className="pb-1 text-center">
          <Skeleton className="mx-auto h-4 w-5" />
        </th>
      </tr>
    </thead>
  );
}

function SearchResultRowLoading() {
  return (
    <tr className="border-border-faint border-b last:border-b-0">
      <td className="py-2.5 pr-2 pl-0 align-middle">
        <Skeleton className="h-4 w-full max-w-xl" />
      </td>
      <td className="px-2 py-2.5 text-center align-middle whitespace-nowrap">
        <Skeleton className="mx-auto h-4 w-12" />
      </td>
      <td className="px-2 py-2.5 text-center align-middle whitespace-nowrap">
        <Skeleton className="mx-auto h-4 w-14" />
      </td>
      <td className="px-2 py-2.5 text-center align-middle whitespace-nowrap">
        <Skeleton className="mx-auto h-4 w-10" />
      </td>
      <td className="px-2 py-2.5 text-center align-middle whitespace-nowrap">
        <Skeleton className="mx-auto h-4 w-14" />
      </td>
      <td className="px-2 py-2.5 text-center align-middle whitespace-nowrap">
        <Skeleton className="mx-auto size-7" />
      </td>
      <td className="w-[130px] py-2.5 pr-0 pl-1 align-middle whitespace-nowrap">
        <Skeleton className="h-7 w-[130px]" />
      </td>
    </tr>
  );
}

export function SearchLoading() {
  return (
    <>
      <span role="status" className="sr-only">
        Loading search results…
      </span>
      <div aria-hidden="true" className="mx-auto hidden w-full max-w-7xl lg:block">
        <table className="w-full min-w-full border-collapse">
          <SearchResultTableHeaderLoading />
          <tbody>
            {TABLE_ROW_SKELETON_SLOTS.map((slot) => (
              <SearchResultRowLoading key={slot} />
            ))}
          </tbody>
        </table>
      </div>

      <ul
        aria-hidden="true"
        className="m-0 list-none p-0 lg:hidden"
        aria-label="Loading search results"
      >
        {CARD_SKELETON_SLOTS.map((slot) => (
          <li key={slot}>
            <SearchResultCardLoading />
          </li>
        ))}
      </ul>
    </>
  );
}
