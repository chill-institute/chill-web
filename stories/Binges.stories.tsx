import { expect, userEvent, within } from "storybook/test";
import { binge, bingeItem, bingeResponse, bingesResponse } from "../e2e/support/seeds";
import { clickButtons, page } from "./page";
import type { Scenario } from "./scenario";

export default { title: "Pages/Binges" };

function editor(scenario: Scenario = {}, source = binge()) {
  return page("/", {
    ...scenario,
    responses: {
      ListBinges: bingesResponse([source], { canCurate: true, curatorName: "the night shift" }),
      GetBinge: bingeResponse(source),
      ...scenario.responses,
    },
  });
}
const openEditor = clickButtons("Edit this binge");
async function dialog() {
  await openEditor();
  return within(await within(document.body).findByRole("dialog"));
}
const empty = { ListBinges: bingesResponse([], { canCurate: true }) };
export const NewBinge = {
  ...editor({ responses: empty }),
  play: clickButtons("new binge"),
};
export const Validation = {
  ...editor({ responses: empty }),
  play: async () => {
    await clickButtons("new binge", "publish binge")();
    await within(document.body).findByText("add at least one title");
  },
};
function search(term: string, expected: string | RegExp, scenario: Scenario = {}) {
  return {
    ...editor(scenario),
    play: async () => {
      const view = await dialog();
      await userEvent.type(view.getByRole("combobox"), term);
      await view.findByText(expected, {}, { timeout: 4000 });
    },
  };
}
export const TitleMatches = search("synthetic", /Synthetic Feature Beta \(2014\)/);
export const NoMatches = search("missing", "no titles found");
export const SearchUnavailable = search("synthetic", /title search is temporarily unavailable/i, {
  failOnce: "SearchBingeTitles",
});
export const IMDbLink = {
  name: "IMDb Link",
  ...search("https://www.imdb.com/title/tt9000002/", "tt9000002"),
};
export const DuplicateTitle = {
  ...editor(),
  play: async () => {
    const view = await dialog();
    await userEvent.type(view.getByRole("combobox"), "tt9000001{Enter}");
    await view.findByText(/already in this binge/);
  },
};
export const EditingNote = {
  ...editor(),
  play: async () => {
    const view = await dialog();
    await userEvent.clear(view.getByLabelText("note for Synthetic Feature Alpha"));
  },
};
export const Reordered = {
  ...editor(),
  play: async () => {
    const view = await dialog();
    view.getByRole("button", { name: /^move Synthetic Show Gamma/ }).focus();
    await userEvent.keyboard("{ArrowUp}");
    await view.findByRole("button", { name: /^move Synthetic Show Gamma, position 1 of 2/ });
  },
};
export const LongList = {
  ...editor(
    {},
    binge({
      items: [
        ...binge().items,
        ...Array.from({ length: 8 }, (_, index) =>
          bingeItem({
            imdbId: `tt900001${index}`,
            title: `Signals from the abandoned relay station, chapter ${index + 1}`,
            year: 2015 + index,
            comment: index % 2 ? "" : "Watch through the end credits.",
          }),
        ),
      ],
    }),
  ),
  play: openEditor,
};

export const DismissResults = {
  ...editor(),
  play: async () => {
    const view = await dialog();
    const field = view.getByRole("combobox");
    await userEvent.type(field, "synthetic");
    await view.findByRole("option", { selected: true }, { timeout: 4000 });
    await userEvent.keyboard("{Escape}");
    await expect(field).toHaveFocus();
    await expect(field).toHaveValue("synthetic");
    await expect(view.queryByRole("listbox")).toBeNull();
  },
};

export const DeleteConfirmation = { ...editor(), play: clickButtons("Edit this binge", "delete") };
export const SaveConflict = {
  ...editor({ saveOutcome: "conflict" }),
  play: async () => {
    const view = await dialog();
    await userEvent.type(view.getByLabelText("title"), ", my edit");
    await userEvent.click(view.getByRole("button", { name: "save binge" }));
    await view.findByRole("button", { name: "load latest version" });
  },
};
export const SaveRateLimited = {
  ...editor({ saveOutcome: "rate-limit" }),
  play: async () => {
    const view = await dialog();
    await userEvent.type(view.getByLabelText("title"), ", my edit");
    await userEvent.click(view.getByRole("button", { name: "save binge" }));
    await view.findByText(/too many requests/i);
  },
};
export const DiscardConfirmation = {
  ...editor(),
  play: async () => {
    const view = await dialog();
    await userEvent.type(view.getByLabelText("title"), ", my edit");
    await userEvent.keyboard("{Escape}");
    await view.findByRole("button", { name: "discard changes" });
  },
};
