import { create, toJsonString } from "@bufbuild/protobuf";
import {
  BingeMediaType,
  MoviesSource,
  SearchCompletion,
  SearchSettingsSchema,
  SearchStreamDoneSchema,
  SearchStreamEventSchema,
  SearchStreamStartedSchema,
  TVShowsSource,
  UserSettingsSchema,
  type SearchStreamEvent,
} from "@chill-institute/contracts/chill/v4/api_pb";
import { Code, ConnectError } from "@connectrpc/connect";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { queryClient } from "@/query-client";
import { createApi, toCatalogOrigin } from "./api";
import { getClientRequestEvidence } from "./request-evidence";
import { getClientRequestTimeoutDetails } from "./request-timeout";

describe("toCatalogOrigin", () => {
  it("omits unknown and unspecified origins", () => {
    expect(toCatalogOrigin(undefined)).toBeUndefined();
    expect(toCatalogOrigin({ media: "movie", source: MoviesSource.UNSPECIFIED })).toBeUndefined();
    expect(
      toCatalogOrigin({
        media: "tv",
        source: TVShowsSource.TV_SHOWS_SOURCE_UNSPECIFIED,
      }),
    ).toBeUndefined();
    expect(
      toCatalogOrigin({ media: "binge", mediaType: BingeMediaType.UNSPECIFIED }),
    ).toBeUndefined();
  });

  it("maps movie and tv origins", () => {
    expect(toCatalogOrigin({ media: "movie", source: MoviesSource.TRAKT })).toEqual(
      expect.objectContaining({
        catalog: { case: "moviesSource", value: MoviesSource.TRAKT },
      }),
    );
    expect(
      toCatalogOrigin({
        media: "tv",
        source: TVShowsSource.TV_SHOWS_SOURCE_NETFLIX,
      }),
    ).toEqual(
      expect.objectContaining({
        catalog: { case: "tvShowsSource", value: TVShowsSource.TV_SHOWS_SOURCE_NETFLIX },
      }),
    );
  });
});

describe("createApi request metadata", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends client metadata on Connect requests", async () => {
    let capturedRequest: Request | undefined;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedRequest = new Request(input, init);
      return new Response("{}", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const api = createApi({
      authToken: "placeholder",
      baseUrl: "https://api.example.test",
    });
    await api.getUserProfile();

    expect(capturedRequest).toBeDefined();
    expect(capturedRequest?.headers.get("X-Chill-Client")).toBe("web");
    expect(capturedRequest?.headers.get("X-Chill-Client-Version")).toBe(
      import.meta.env.VITE_PUBLIC_VERSION?.trim() || "unknown",
    );
    expect(capturedRequest?.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("sends the auth token as a bearer Authorization header", async () => {
    let capturedRequest: Request | undefined;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedRequest = new Request(input, init);
      return new Response("{}", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const api = createApi({ authToken: "sample-token", baseUrl: "https://api.example.test" });
    await api.getUserProfile();

    expect(capturedRequest?.headers.get("Authorization")).toBe("Bearer sample-token");
  });

  it("streams SearchStream events with request metadata", async () => {
    let capturedRequest: Request | undefined;
    const encoder = new TextEncoder();
    const frame = (flags: number, payload: Uint8Array) => {
      const bytes = new Uint8Array(payload.length + 5);
      const view = new DataView(bytes.buffer);
      view.setUint8(0, flags);
      view.setUint32(1, payload.length);
      bytes.set(payload, 5);
      return bytes;
    };
    const events = [
      create(SearchStreamEventSchema, {
        sequence: 1n,
        event: {
          case: "started",
          value: create(SearchStreamStartedSchema, { query: "dune", trackerIds: ["yts"] }),
        },
      }),
      create(SearchStreamEventSchema, {
        sequence: 2n,
        event: {
          case: "done",
          value: create(SearchStreamDoneSchema, {
            completion: SearchCompletion.FINAL,
            totalResults: 0n,
          }),
        },
      }),
    ];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedRequest = new Request(input, init);
      const chunks = events.map((event: SearchStreamEvent) =>
        frame(0, encoder.encode(toJsonString(SearchStreamEventSchema, event))),
      );
      chunks.push(frame(2, encoder.encode("{}")));
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": "application/connect+json" },
      });
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });
    const received: bigint[] = [];
    for await (const event of api.searchStream("dune")) {
      received.push(event.sequence);
    }

    expect(received).toEqual([1n, 2n]);
    expect(capturedRequest?.url).toContain("/v4/chill.v4.UserService/SearchStream");
    expect(capturedRequest?.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("aborts a SearchStream request when the caller signal aborts", async () => {
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          requestSignal?.addEventListener(
            "abort",
            () => controller.error(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        },
      });
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": "application/connect+json" },
      });
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });
    const controller = new AbortController();
    const iterator = api.searchStream("dune", undefined, controller.signal)[Symbol.asyncIterator]();
    const pending = iterator.next();
    await Promise.resolve();
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(Error);
    expect(requestSignal?.aborted).toBe(true);
  });

  it("reports an unauthenticated Connect response to onAuthFailure", async () => {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response('{"code":"unauthenticated","message":"session expired"}', {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const onAuthFailure = vi.fn();

    const api = createApi({
      authToken: "sample-token",
      baseUrl: "https://api.example.test",
      onAuthFailure,
    });
    const error = await api.getUserSettings().catch((reason: unknown) => reason);

    expect(error).toMatchObject({ code: Code.Unauthenticated });
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).toHaveBeenCalledWith(error);
  });

  it("sends catalog origin on attributed AddTransfer requests", async () => {
    let capturedBody: unknown;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      capturedBody = await request.json();
      return new Response("{}", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const api = createApi({
      authToken: "placeholder",
      baseUrl: "https://api.example.test",
    });
    await api.addTransfer("magnet:?xt=urn:btih:abc", {
      media: "movie",
      source: MoviesSource.TRAKT,
    });

    expect(capturedBody).toEqual(
      expect.objectContaining({
        url: "magnet:?xt=urn:btih:abc",
        catalogOrigin: { moviesSource: "MOVIES_SOURCE_TRAKT" },
      }),
    );
  });

  it("sends only the media type for AddTransfer requests from a binge", async () => {
    const capturedBodies: unknown[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(await new Request(input, init).json());
      return new Response("{}", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const api = createApi({
      authToken: "placeholder",
      baseUrl: "https://api.example.test",
    });
    await api.addTransfer("magnet:?xt=urn:btih:abc", {
      media: "binge",
      mediaType: BingeMediaType.MOVIE,
    });
    await api.addTransfer("magnet:?xt=urn:btih:def", {
      media: "binge",
      mediaType: BingeMediaType.TV_SHOW,
    });

    expect(capturedBodies).toEqual([
      {
        url: "magnet:?xt=urn:btih:abc",
        catalogOrigin: { bingeMediaType: "BINGE_MEDIA_TYPE_MOVIE" },
      },
      {
        url: "magnet:?xt=urn:btih:def",
        catalogOrigin: { bingeMediaType: "BINGE_MEDIA_TYPE_TV_SHOW" },
      },
    ]);
  });

  it("omits catalog origin on direct AddTransfer requests", async () => {
    let capturedBody: unknown;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      capturedBody = await request.json();
      return new Response("{}", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const api = createApi({
      authToken: "placeholder",
      baseUrl: "https://api.example.test",
    });
    await api.addTransfer("magnet:?xt=urn:btih:abc");

    expect(capturedBody).toEqual({ url: "magnet:?xt=urn:btih:abc" });
  });

  it("keeps timeout evidence aligned with the request sent to the API", async () => {
    vi.useFakeTimers();
    let capturedRequestId: string | null = null;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      capturedRequestId = request.headers.get("X-Request-Id");
      await new Promise<void>((_resolve, reject) => {
        request.signal.addEventListener("abort", () => reject(request.signal.reason), {
          once: true,
        });
      });
      return new Response();
    });

    const api = createApi({
      authToken: "placeholder",
      baseUrl: "https://api.example.test",
    });
    const request = api.getUserSettings().catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(20000);
    const error = await request;

    expect(capturedRequestId).toBeTruthy();
    expect(getClientRequestTimeoutDetails(error)).toEqual({
      operation: "Settings request",
      requestId: capturedRequestId,
      timeoutMs: 20000,
    });
  });

  it("keeps transport failure evidence aligned with the request sent to the API", async () => {
    let capturedRequestId: string | null = null;
    const cause = new TypeError("Load failed");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      capturedRequestId = request.headers.get("X-Request-Id");
      throw cause;
    });

    const api = createApi({
      authToken: "placeholder",
      baseUrl: "https://api.example.test",
    });
    const error = await api.getMovies().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ConnectError);
    expect(error).toMatchObject({ code: Code.Unavailable, cause });
    expect(capturedRequestId).toBeTruthy();
    expect(getClientRequestEvidence(error)).toEqual({
      operation: "Movies request",
      requestId: capturedRequestId,
    });
  });

  it("recovers a settings query after one browser fetch failure", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Load failed"))
      .mockResolvedValue(
        new Response("{}", {
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const client = new QueryClient({
      defaultOptions: {
        queries: { ...queryClient.getDefaultOptions().queries, retryDelay: 0 },
      },
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });
    try {
      await expect(
        client.fetchQuery({
          queryKey: ["settings-network-recovery"],
          queryFn: ({ signal }) => api.getUserSettings(signal),
        }),
      ).resolves.toBeDefined();
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      client.clear();
    }
  });

  it("preserves cancellation instead of classifying it as unavailable", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new DOMException("Aborted", "AbortError");
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });
    await expect(api.getUserSettings()).rejects.toMatchObject({ code: Code.Canceled });
  });

  it("preserves server errors and failures outside fetch", async () => {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response('{"code":"internal","message":"server failure"}', {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });
    await expect(api.getUserSettings()).rejects.toMatchObject({ code: Code.Internal });

    vi.stubGlobal(
      "fetch",
      async () => new Response("{}", { headers: { "Content-Type": "application/json" } }),
    );
    const cause = new TypeError("settings mapping failed");
    const mappingApi = createApi({
      authToken: "placeholder",
      baseUrl: "https://api.example.test",
      normalizeSettings: () => {
        throw cause;
      },
    });
    await expect(mappingApi.getUserSettings()).rejects.toBe(cause);
  });
});

describe("createApi settings saves", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubSettingsServer({
    saveResponse,
    stored,
  }: {
    saveResponse: Record<string, unknown>;
    stored: Record<string, unknown>;
  }) {
    const methods: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = new Request(input, init).url.split("/").at(-1) ?? "";
      methods.push(method);
      const body = method === "SaveUserSettings" ? saveResponse : stored;
      return new Response(JSON.stringify(body), {
        headers: { "Content-Type": "application/json" },
      });
    });
    return methods;
  }

  const savedWithoutSmartSearch = create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, { filterNastyResults: true }),
  });

  it("keeps the confirmed smart search value when the save response leaves it out", async () => {
    const methods = stubSettingsServer({
      saveResponse: { search: { filterNastyResults: true } },
      stored: { search: { filterNastyResults: true, smartSearch: false } },
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });

    const saved = await api.saveUserSettings(savedWithoutSmartSearch, true);

    expect(saved.search?.smartSearch).toBe(true);
    expect(saved.search?.filterNastyResults).toBe(true);
    expect(methods).toEqual(["SaveUserSettings"]);
  });

  it("does not certify an unconfirmed smart search write the response leaves out", async () => {
    const methods = stubSettingsServer({
      saveResponse: { search: { filterNastyResults: true } },
      stored: { search: { filterNastyResults: true, smartSearch: true } },
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });
    const smartSearchWrite = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { filterNastyResults: true, smartSearch: true }),
    });

    const confirmedOff = await api.saveUserSettings(smartSearchWrite, false);
    const neverConfirmed = await api.saveUserSettings(smartSearchWrite);

    expect(confirmedOff.search?.smartSearch).toBe(false);
    expect(neverConfirmed.search?.smartSearch).toBe(false);
    expect(methods).toEqual(["SaveUserSettings", "SaveUserSettings"]);
  });

  it("takes smart search from the save response when it sets the value", async () => {
    const methods = stubSettingsServer({
      saveResponse: { search: { filterNastyResults: true, smartSearch: false } },
      stored: { search: { filterNastyResults: true, smartSearch: true } },
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });

    const saved = await api.saveUserSettings(savedWithoutSmartSearch);

    expect(saved.search?.smartSearch).toBe(false);
    expect(methods).toEqual(["SaveUserSettings"]);
  });

  it("takes search redesign from the save response when it sets the value", async () => {
    stubSettingsServer({
      saveResponse: { search: { filterNastyResults: true, searchRedesign: true } },
      stored: { search: { filterNastyResults: true } },
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });

    const saved = await api.saveUserSettings(
      create(UserSettingsSchema, {
        search: create(SearchSettingsSchema, { filterNastyResults: true, searchRedesign: true }),
      }),
      undefined,
      false,
    );

    expect(saved.search?.searchRedesign).toBe(true);
  });

  it("takes an explicit search redesign opt-out from the save response", async () => {
    stubSettingsServer({
      saveResponse: { search: { filterNastyResults: true, searchRedesign: false } },
      stored: { search: { filterNastyResults: true, searchRedesign: true } },
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });

    const saved = await api.saveUserSettings(savedWithoutSmartSearch, undefined, true);

    expect(saved.search?.searchRedesign).toBe(false);
  });

  it("keeps the confirmed search redesign value when the save response leaves it out", async () => {
    stubSettingsServer({
      saveResponse: { search: { filterNastyResults: true } },
      stored: { search: { filterNastyResults: true } },
    });
    const api = createApi({ authToken: "placeholder", baseUrl: "https://api.example.test" });

    const savedTrue = await api.saveUserSettings(savedWithoutSmartSearch, undefined, true);
    const savedFalse = await api.saveUserSettings(savedWithoutSmartSearch, undefined, false);

    expect(savedTrue.search?.searchRedesign).toBe(true);
    expect(savedFalse.search?.searchRedesign).toBe(false);
  });
});
