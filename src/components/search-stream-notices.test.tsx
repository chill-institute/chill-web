import { describe, expect, it } from "vite-plus/test";
import { renderToStaticMarkup } from "react-dom/server";

import { SearchStreamError } from "./search-stream-notices";

describe("search stream notices", () => {
  it("renders the stream error message and retries only when retryable", () => {
    const retryable = renderToStaticMarkup(
      <SearchStreamError
        error={{ code: "internal", message: "Search failed halfway.", retryable: true }}
        onRetry={() => {}}
      />,
    );
    expect(retryable).toContain('role="alert"');
    expect(retryable).toContain("Search failed halfway.");
    expect(retryable).toContain("try again");

    const final = renderToStaticMarkup(
      <SearchStreamError
        error={{ code: "invalid", message: "Search could not continue.", retryable: false }}
        onRetry={() => {}}
      />,
    );
    expect(final).toContain("Search could not continue.");
    expect(final).not.toContain("try again");
  });
});
