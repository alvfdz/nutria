import { RateLimiter } from "@/lib/rate-limit";
import { TtlCache } from "@/lib/ttl-cache";
import packageJson from "../../../package.json";
import { type FoodfactsSearchResponse, mapSearchResponse } from "./mapping";

/**
 * OpenFoodFacts full-text search endpoint (Search-a-licious). The `/api/v2`
 * search only does structured filters, and the legacy `/cgi/search.pl` is
 * discouraged, so full-text search lives here.
 */
const OFF_SEARCH_URL = "https://search.openfoodfacts.org/search";

/** User-Agent OpenFoodFacts asks integrations to send to identify their app. */
const USER_AGENT = `Nutria/${packageJson.version} (+https://github.com/alvfdz/nutria)`;

/** Result page size used when the caller does not ask for one. */
export const DEFAULT_SEARCH_LIMIT = 20;

/** Upper bound on a page's size, so one search cannot ask for the whole database. */
export const MAX_SEARCH_LIMIT = 50;

/** Longest query accepted; also bounds the size of each cache key. */
export const MAX_SEARCH_QUERY_LENGTH = 200;

/** How long a mapped response stays in the in-memory cache. */
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Most responses cached at once. Each holds at most {@link MAX_SEARCH_LIMIT}
 * mapped products, so the cache stays in the low megabytes however many
 * distinct queries arrive.
 */
const CACHE_MAX_ENTRIES = 500;

/** Searches one user may run per minute before being throttled. */
const RATE_LIMIT_PER_MIN = 30;

/** Most users the limiter tracks at once; far above a single-owner instance. */
const RATE_LIMIT_MAX_KEYS = 1000;

/** The fields requested from OpenFoodFacts; anything else is dropped upstream. */
const OFF_FIELDS = [
  "code",
  "product_name",
  "generic_name",
  "brands",
  "image_thumb_url",
  "nutriments",
].join(",");

/**
 * Query results keyed by `query|page|limit`, so repeated searches stay inside
 * the quota. Shared by every caller: the browser's search route and the AI
 * assistants' `search_foods` tool.
 */
const cache = new TtlCache<FoodfactsSearchResponse>({
  ttlMs: CACHE_TTL_MS,
  maxEntries: CACHE_MAX_ENTRIES,
});

/**
 * Upstream searches allowed per user, whichever way they search: in the
 * browser or through an AI assistant. Keyed by the user rather than the
 * client address, which would come from `X-Forwarded-For` and can be forged.
 */
const limiter = new RateLimiter({
  perMinute: RATE_LIMIT_PER_MIN,
  maxKeys: RATE_LIMIT_MAX_KEYS,
});

/** What one upstream search came back with. */
type UpstreamResult =
  | { kind: "ok"; data: FoodfactsSearchResponse }
  | { kind: "unavailable"; status: number; retryAfter: string | null }
  | { kind: "unreachable" }
  | { kind: "unreadable" };

/**
 * What a search came back with:
 *
 * - `ok`: the mapped results, fresh or from the cache;
 * - `rate-limited`: the user used up their searches for the minute;
 * - `unavailable`: OpenFoodFacts answered with an error status (503 when its
 *   own global rate limit is hit), and its `Retry-After`, if any;
 * - `unreachable`: the request to OpenFoodFacts failed;
 * - `unreadable`: OpenFoodFacts answered, but not with search results this app
 *   understands. The weekly live check tells a changed response by it.
 */
export type FoodSearchOutcome =
  UpstreamResult | { kind: "rate-limited"; retryAfterSeconds: number };

/**
 * Searches in flight, keyed like {@link cache}. Every request for a key that
 * is already being fetched waits on the same promise. Entries are removed as
 * soon as the fetch settles, so the map only ever holds live requests.
 */
const pending = new Map<string, Promise<UpstreamResult>>();

/**
 * Runs one full-text search against OpenFoodFacts.
 *
 * @param query The query, already validated.
 * @param page Result page, from 1.
 * @param limit Results per page.
 * @returns The mapped results, the upstream status when OpenFoodFacts
 * refused, `unreachable` when the request itself failed, or `unreadable` when
 * the answer could not be mapped. Never rejects.
 */
async function searchUpstream(
  query: string,
  page: number,
  limit: number,
): Promise<UpstreamResult> {
  const params = new URLSearchParams({
    q: query,
    page: String(page),
    page_size: String(limit),
    fields: OFF_FIELDS,
  });

  let body: string;
  try {
    const response = await fetch(`${OFF_SEARCH_URL}?${params}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      // Next.js would otherwise fold this into its own fetch cache; we keep
      // the fresh result and manage freshness with the cache above.
      cache: "no-store",
    });

    if (!response.ok) {
      return {
        kind: "unavailable",
        status: response.status,
        retryAfter: response.headers.get("Retry-After"),
      };
    }

    body = await response.text();
  } catch (error) {
    console.error("Could not reach OpenFoodFacts", error);
    return { kind: "unreachable" };
  }

  try {
    return {
      kind: "ok",
      data: mapSearchResponse(JSON.parse(body), page, limit),
    };
  } catch (error) {
    console.error("Could not read OpenFoodFacts' answer", error);
    return { kind: "unreadable" };
  }
}

/**
 * Searches OpenFoodFacts for a user, with caching, with identical concurrent
 * searches sharing one upstream call, and with a per-user rate limit, so
 * repeated searches do not spend the shared quota. A search answered from the
 * cache or by a search already in flight spends none of the user's
 * allowance.
 *
 * @param userId The user searching; their allowance is the one spent.
 * @param query The query: trimmed, not empty, at most
 * {@link MAX_SEARCH_QUERY_LENGTH} characters.
 * @param page Result page, from 1.
 * @param limit Results per page, from 1 to {@link MAX_SEARCH_LIMIT}.
 * @returns What the search came back with. Never rejects.
 */
export async function searchFoods(
  userId: string,
  query: string,
  page: number,
  limit: number,
): Promise<FoodSearchOutcome> {
  const cacheKey = `${query}|${page}|${limit}`;
  const cached = cache.get(cacheKey);
  if (cached) return { kind: "ok", data: cached };

  // An identical search already on its way upstream answers this one too,
  // without spending another token or another OpenFoodFacts call.
  const inFlight = pending.get(cacheKey);
  if (inFlight) return inFlight;

  const throttle = limiter.take(userId);
  if (!throttle.allowed) {
    return {
      kind: "rate-limited",
      retryAfterSeconds: throttle.retryAfterSeconds,
    };
  }

  const search = searchUpstream(query, page, limit).then((result) => {
    if (result.kind === "ok") cache.set(cacheKey, result.data);
    return result;
  });
  pending.set(cacheKey, search);

  try {
    return await search;
  } finally {
    pending.delete(cacheKey);
  }
}
