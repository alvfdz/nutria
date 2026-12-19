import { beforeEach, describe, expect, test, vi } from "vitest";

import { searchFoods } from "@/lib/foodfacts/search";
import packageJson from "../../../../package.json";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

/** A product Open Food Facts returns, with a barcode and calories. */
const hit = {
  code: "123",
  product_name: "Oats",
  nutriments: { "energy-kcal_100g": 389 },
};

/** Makes the stubbed upstream search answer with one product. */
function upstreamOk() {
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => JSON.stringify({ hits: [hit], count: 1 }),
  });
}

beforeEach(() => {
  mockFetch.mockReset();
});

// The cache and the limiter live for the module's lifetime, so each test
// uses users and queries of its own.
describe("searchFoods", () => {
  test("asks Open Food Facts' full-text search as Nutria, and maps the answer", async () => {
    upstreamOk();

    const outcome = await searchFoods("u-map", "oats", 2, 5);

    const [url, init] = mockFetch.mock.calls[0];
    const params = new URL(url).searchParams;
    expect(new URL(url).origin).toBe("https://search.openfoodfacts.org");
    expect(params.get("q")).toBe("oats");
    expect(params.get("page")).toBe("2");
    expect(params.get("page_size")).toBe("5");
    expect(init.headers["User-Agent"]).toContain(
      `Nutria/${packageJson.version}`,
    );
    expect(outcome).toMatchObject({
      kind: "ok",
      data: { results: [{ code: "123", productName: "Oats" }], page: 2 },
    });
  });

  test("answers a repeated search from the cache, spending nothing", async () => {
    upstreamOk();

    await searchFoods("u-cache", "cached oats", 1, 10);
    const again = await searchFoods("u-cache", "cached oats", 1, 10);

    expect(again.kind).toBe("ok");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  test("shares one upstream call between identical concurrent searches", async () => {
    upstreamOk();

    const outcomes = await Promise.all([
      searchFoods("u-a", "shared oats", 1, 10),
      searchFoods("u-b", "shared oats", 1, 10),
    ]);

    expect(outcomes.map(({ kind }) => kind)).toEqual(["ok", "ok"]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  test("limits each user to 30 upstream searches a minute", async () => {
    upstreamOk();

    for (let index = 0; index < 30; index++) {
      expect((await searchFoods("u-limit", `q-${index}`, 1, 10)).kind).toBe(
        "ok",
      );
    }
    const limited = await searchFoods("u-limit", "one more", 1, 10);
    const other = await searchFoods("u-other", "one more", 1, 10);

    expect(limited).toEqual({
      kind: "rate-limited",
      retryAfterSeconds: expect.any(Number),
    });
    expect(other.kind).toBe("ok");
  });

  test("reports Open Food Facts' refusal and caches nothing", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers({ "Retry-After": "60" }),
    });

    const first = await searchFoods("u-503", "down", 1, 10);
    await searchFoods("u-503", "down", 1, 10);

    expect(first).toEqual({
      kind: "unavailable",
      status: 503,
      retryAfter: "60",
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  test("reports a failed request as unreachable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFetch.mockRejectedValue(new Error("offline"));

    expect(await searchFoods("u-off", "offline", 1, 10)).toEqual({
      kind: "unreachable",
    });
  });

  test.each([
    ["isn't JSON", "<html>Moved</html>"],
    ["no longer holds a list of products", '{"hits":{"total":1}}'],
  ])("reports an answer that %s as unreadable", async (name, body) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFetch.mockResolvedValue(new Response(body));

    expect(await searchFoods("u-changed", name, 1, 10)).toEqual({
      kind: "unreadable",
    });
  });

  test("reports an answer cut off midway as unreachable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFetch.mockResolvedValue({
      ok: true,
      text: () => Promise.reject(new Error("connection lost")),
    });

    expect(await searchFoods("u-cut", "cut off", 1, 10)).toEqual({
      kind: "unreachable",
    });
  });
});
