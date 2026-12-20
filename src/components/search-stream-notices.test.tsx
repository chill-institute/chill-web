import { describe, expect, it } from "vite-plus/test";
import { renderToStaticMarkup } from "react-dom/server";

import { SearchStreamError, SearchStreamUpdate } from "./search-stream-notices";

describe("search stream notices", () => {
  it("renders an update control with the accumulated result count", () => {
    const one = renderToStaticMarkup(<SearchStreamUpdate hiddenCount={1} onUpdate={() => {}} />);
    expect(one).toContain("Found 1 more result");
    expect(one).toContain(">Update<");

    const many = renderToStaticMarkup(<SearchStreamUpdate hiddenCount={3} onUpdate={() => {}} />);
    expect(many).toContain("Found 3 more results");
    expect(many).toContain(">Update<");
  });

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
