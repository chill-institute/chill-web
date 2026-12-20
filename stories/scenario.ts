import { fromJson, fromJsonString } from "@bufbuild/protobuf";
import {
  CreateBingeRequestSchema,
  UpdateBingeRequestSchema,
  SetBingeCuratorNameRequestSchema,
  GetFolderResponseSchema,
  GetFolderRequestSchema,
  ListBingesResponseSchema,
  UserSettingsSchema,
} from "@chill-institute/contracts/chill/v4/api_pb";
import { toast } from "sonner";
import { appScenarioMethods } from "../e2e/support/app-scenarios";
import {
  binge,
  bingeItem,
  bingeItemsUnresolvedError,
  createBingeResponse,
  updateBingeResponse,
  deleteBingeResponse,
  setBingeCuratorNameResponse,
  downloadFolderResponse,
  folderResponse,
  bingeResponse,
  bingesResponse,
  searchBingeTitlesResponse,
} from "../e2e/support/seeds";

const titles = [
  ...binge().items,
  bingeItem({ imdbId: "tt9000002", title: "Synthetic Feature Beta", year: 2014 }),
];
const matches = titles.map(({ imdbId, mediaType, title, year, posterUrl }) => ({
  imdbId,
  mediaType,
  title,
  year,
  posterUrl,
}));

const responses = {
  ...appScenarioMethods(),
  ListBinges: bingesResponse([binge()]),
  GetBinge: bingeResponse(binge()),
  AddTransfer: { status: "OK" },
};
type Method =
  | keyof typeof responses
  | "SearchBingeTitles"
  | "CreateBinge"
  | "UpdateBinge"
  | "DeleteBinge"
  | "SetBingeCuratorName";
export type Scenario = {
  signedOut?: boolean;
  grouped?: boolean;
  saveOutcome?: "conflict" | "rate-limit";
  offline?: boolean;
  loading?: Method;
  failure?: Method;
  failOnce?: Method;
  responses?: Partial<Record<keyof typeof responses, unknown>>;
};

export function startScenario(scenario: Scenario) {
  const original = window.fetch;
  const methods = new Map(Object.entries({ ...responses, ...scenario.responses }));
  const root = fromJson(GetFolderResponseSchema, responses.GetFolder);
  const folders = [root.parent, ...root.files];
  const initialList = fromJsonString(
    ListBingesResponseSchema,
    JSON.stringify(methods.get("ListBinges")),
  );
  let curatorName = initialList.curatorName;
  let outcome = scenario.saveOutcome;
  let failOnce = scenario.failOnce;
  const saved = new Map(
    Object.keys(localStorage)
      .filter((key) => key.startsWith("chill."))
      .map((key) => [key, localStorage.getItem(key)]),
  );
  function clear() {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("chill.") && key !== "chill.theme") localStorage.removeItem(key);
  }
  clear();
  if (!scenario.signedOut) localStorage.setItem("chill.auth_token", "story-fixture");
  if (scenario.grouped) localStorage.setItem("chill.search.groupReleases", "1");
  let movieSource: string | undefined;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin === location.origin) return original(input, init);
    if (url.origin !== import.meta.env.VITE_PUBLIC_API_BASE_URL)
      throw new Error(`Unexpected request to ${url.origin}`);
    if (url.pathname === "/healthz")
      return Response.json(
        { status: scenario.offline ? "unavailable" : "ok" },
        { status: scenario.offline ? 503 : 200 },
      );
    if (url.pathname === "/stremio/credential") return Response.json({ credential: "demo" });
    if (url.pathname.startsWith("/stremio/")) return Response.json({});
    const method = url.pathname.split("/").at(-1);
    if (method && method === scenario.loading) {
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      return new Promise<Response>((_, reject) => {
        signal?.throwIfAborted();
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
    if (method && (method === scenario.failure || method === failOnce)) {
      if (method === failOnce) failOnce = undefined;
      return Response.json(
        {
          code: "unavailable",
          message: "Service temporarily unavailable. Please try again shortly.",
        },
        { status: 503 },
      );
    }
    if (method === "SearchBingeTitles") {
      const { query } = await new Request(input, init).json();
      const term = typeof query === "string" ? query.trim().toLowerCase() : "";
      return Response.json(
        searchBingeTitlesResponse(
          matches.filter((match) => match.title.toLowerCase().includes(term)),
        ),
      );
    }
    if (method === "GetFolder") {
      const { id } = fromJson(GetFolderRequestSchema, await new Request(input, init).json());
      const folder = root.files.find((file) => file.id === id);
      if (folder) return Response.json(folderResponse(folder, []));
    }
    if (method === "SetBingeCuratorName") {
      const request = fromJson(
        SetBingeCuratorNameRequestSchema,
        await new Request(input, init).json(),
      );
      curatorName = request.displayName;
      return Response.json(setBingeCuratorNameResponse(curatorName));
    }
    if (method === "DeleteBinge") {
      methods.set("ListBinges", bingesResponse([], { canCurate: true, curatorName }));
      methods.delete("GetBinge");
      return Response.json(deleteBingeResponse());
    }
    if (method === "CreateBinge" || method === "UpdateBinge") {
      const body = await new Request(input, init).json();
      const request =
        method === "CreateBinge"
          ? fromJson(CreateBingeRequestSchema, body)
          : fromJson(UpdateBingeRequestSchema, body);
      if (outcome === "rate-limit") {
        outcome = undefined;
        return Response.json(
          { code: "resource_exhausted", message: "rate limited" },
          { status: 429, headers: { "chill-error-code": "account_rate_limited" } },
        );
      }
      if (outcome === "conflict") {
        outcome = undefined;
        methods.set("GetBinge", bingeResponse(binge({ title: "Signals in the dark, revised" })));
        return Response.json(
          { code: "failed_precondition", message: "binge changed" },
          { status: 400 },
        );
      }
      const choices = [...(initialList.latest?.items ?? []), ...titles];
      const items = [];
      for (const { imdbId, comment } of request.items) {
        const item = choices.find((entry) => entry.imdbId === imdbId);
        if (!item)
          return Response.json(bingeItemsUnresolvedError("title not found", [imdbId]), {
            status: 400,
          });
        items.push({ ...item, comment });
      }
      const updated = binge({ title: request.title, blurb: request.blurb, items, curatorName });
      methods.set("ListBinges", bingesResponse([updated], { canCurate: true, curatorName }));
      methods.set("GetBinge", bingeResponse(updated));
      return Response.json(
        method === "CreateBinge" ? createBingeResponse(updated) : updateBingeResponse(updated),
      );
    }
    if (method === "SaveUserSettings") {
      const body = await new Request(input, init).json();
      const { download } = fromJson(UserSettingsSchema, body.settings);
      const selected = folders.find((folder) => folder?.id === download?.folderId);
      if (selected) methods.set("GetDownloadFolder", downloadFolderResponse(selected));
      const source = body.settings?.catalog?.moviesSource;
      if (typeof source === "string") movieSource = source;
      methods.set("GetUserSettings", body.settings);
      return Response.json(body.settings);
    }
    if (method === "GetMovies" || method === "GetTVShows") {
      const source =
        method === "GetMovies" ? movieSource : (await new Request(input, init).json()).source;
      const initial = methods.get(method);
      const fallback = responses[method];
      if (
        typeof source === "string" &&
        initial &&
        typeof initial === "object" &&
        "source" in initial &&
        source !== initial.source &&
        fallback &&
        typeof fallback === "object"
      )
        return Response.json({ ...fallback, source });
    }
    if (method && methods.has(method)) return Response.json(methods.get(method));
    throw new Error(`Missing fixture for ${url.pathname}`);
  };
  return () => {
    window.fetch = original;
    toast.dismiss();
    clear();
    for (const [key, value] of saved)
      if (value !== null && key !== "chill.theme") localStorage.setItem(key, value);
  };
}
