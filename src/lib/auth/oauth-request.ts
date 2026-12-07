import "server-only";

import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";

import { getAuth } from "./auth";

/** A page's query, as Next.js hands it over. */
export type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Rebuilds the query the authorization server signed, keeping repeated
 * parameters.
 *
 * @param params The page's search params.
 * @returns The query string, without a leading `?`.
 */
export function toQuery(params: SearchParams): string {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) query.append(key, item);
    }
  }

  return query.toString();
}

/**
 * Tells whether a page was opened with an AI assistant's authorization
 * request, signed by Better Auth's OAuth provider and still valid. The
 * provider sends the browser to `/login` or `/consent` with such a request;
 * a forged, tampered or expired one (it lasts ten minutes) doesn't count.
 *
 * @param params The page's search params.
 * @returns `true` if they hold a valid signed request.
 */
export async function isSignedOAuthRequest(
  params: SearchParams,
): Promise<boolean> {
  if (params.sig === undefined) return false;

  const { secret } = await getAuth().$context;
  return verifyOAuthQueryParams(toQuery(params), secret);
}
