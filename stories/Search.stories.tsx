import { within, userEvent } from "storybook/test";
import { searchResponse, searchResult, indexersResponse } from "../e2e/support/seeds";
import { page, clickButtons } from "./page";
export default { title: "Pages/Search" };
const path = "/search?q=synthetic";
export const Results = page(path);
export const Grouped = {
  ...page(path, { grouped: true }),
  play: clickButtons(/Synthetic Feature Alpha 2010 2 releases/),
};
export const Loading = page(path, { loading: "Search" });
export const Empty = page(path, { responses: { Search: searchResponse("synthetic", []) } });
export const NoTrackers = page(path, { responses: { GetIndexers: indexersResponse([]) } });
export const Failed = page(path, { failure: "Search" });
export const MissingLink = page(path, {
  responses: {
    Search: searchResponse("synthetic", [
      searchResult({
        uploadedAt: new Date(Date.now() - 490 * 86_400_000).toISOString(),
        title: "Synthetic Feature Alpha 2010",
        link: "",
      }),
    ]),
  },
});
async function sendFirst() {
  const buttons = await within(document.body).findAllByRole("button", { name: "send to put.io" });
  await userEvent.click(buttons[0]);
}
export const TransferError = {
  ...page(path, { failure: "AddTransfer" }),
  play: async () => {
    await sendFirst();
    await within(document.body).findByRole("button", { name: /confirm the send/ });
  },
};
export const TransferSuccess = {
  ...page(path),
  play: async () => {
    await sendFirst();
    await within(document.body).findByRole("button", { name: "sent!" });
  },
};

export const FilteredEmpty = {
  ...page(path),
  play: async () => {
    const view = within(document.body);
    await view.findAllByRole("button", { name: "send to put.io" });
    await userEvent.click(view.getByRole("checkbox", { name: "720p" }));
    await view.findByRole("button", { name: "clear filters" });
  },
};
