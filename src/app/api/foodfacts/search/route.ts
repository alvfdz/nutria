import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";
import {
  DEFAULT_SEARCH_LIMIT,
  type FoodSearchOutcome,
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_QUERY_LENGTH,
  searchFoods,
} from "@/lib/foodfacts/search";

/**
 * Turns a search outcome into the route's response. A fresh `Response` is
 * built per call, so requests sharing one in-flight search each get their
 * own.
 *
 * @param outcome What the search came back with.
 * @returns The mapped results, or a JSON error: `429` when the user is
 * throttled, the upstream status when OpenFoodFacts refused (503 is what it
 * returns when its own global rate limit is hit, so the UI can explain it),
 * or `500` when OpenFoodFacts could not be reached or understood.
 */
function toResponse(outcome: FoodSearchOutcome): NextResponse {
  switch (outcome.kind) {
    case "ok":
      return NextResponse.json(outcome.data);
    case "rate-limited":
      return NextResponse.json(
        { error: "Too many searches. Please wait a moment and try again." },
        {
          status: 429,
          headers: { "Retry-After": String(outcome.retryAfterSeconds) },
        },
      );
    case "unavailable":
      return NextResponse.json(
        { error: "OpenFoodFacts is unavailable right now." },
        {
          status: outcome.status,
          headers: outcome.retryAfter
            ? { "Retry-After": outcome.retryAfter }
            : undefined,
        },
      );
    case "unreachable":
    case "unreadable":
      return NextResponse.json(
        { error: "Could not reach OpenFoodFacts. Please try again." },
        { status: 500 },
      );
  }
}

/**
 * Handles `GET /api/foodfacts/search`. Requires a signed-in user, validates
 * the query, and hands it to {@link searchFoods}, which caches, shares
 * identical concurrent searches and applies the user's rate limit.
 *
 * @param req Request carrying `q` (required) and optional `page` and `limit`.
 * @returns The mapped results, or a JSON error with `401`, `400` (missing or
 * over-long query), `429`, or the upstream status.
 */
export async function GET(req: NextRequest) {
  // `src/proxy.ts` only checks that a session cookie is present; this is the
  // check that the session is actually valid.
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in to search OpenFoodFacts." },
      { status: 401 },
    );
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();
  const page = Math.max(
    1,
    Number.parseInt(searchParams.get("page") ?? "1", 10) || 1,
  );
  const limit = Math.min(
    MAX_SEARCH_LIMIT,
    Math.max(
      1,
      Number.parseInt(searchParams.get("limit") ?? "", 10) ||
        DEFAULT_SEARCH_LIMIT,
    ),
  );

  if (!q) {
    return NextResponse.json(
      { error: "A search query is required." },
      { status: 400 },
    );
  }

  if (q.length > MAX_SEARCH_QUERY_LENGTH) {
    return NextResponse.json(
      {
        error: `Keep the search to ${MAX_SEARCH_QUERY_LENGTH} characters or fewer.`,
      },
      { status: 400 },
    );
  }

  return toResponse(await searchFoods(user.id, q, page, limit));
}
