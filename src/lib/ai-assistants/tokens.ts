import { createHash } from "node:crypto";

import { InvalidAccessTokenError } from "./errors";

/**
 * RFC 6750 §2.1 `b64token`, bounded: what a Bearer token may look like.
 * Nutria's own tokens are 32 letters; anything longer than this is noise.
 */
const BEARER_TOKEN = /^[A-Za-z0-9\-._~+/]{1,512}=*$/;

/** `Bearer` followed by the token, scheme matched case-insensitively. */
const BEARER_HEADER = /^Bearer(?:\s+(.*))?$/i;

/**
 * Hashes an OAuth access or refresh token for storage. Better Auth's OAuth
 * provider stores tokens through this function (`storeTokens` in
 * `src/lib/auth/auth.ts`), and the MCP endpoint looks a presented token up
 * by the same hash, so a leaked database holds no usable token.
 *
 * @param token The token as issued to the client.
 * @returns Its SHA-256 digest, base64url-encoded.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/**
 * Reads the access token from an `Authorization` header.
 *
 * @param header The header's value, or `null` when the request has none.
 * @returns The token.
 * @throws {InvalidAccessTokenError} `missing` without a Bearer header,
 * `malformed` when the header holds no token or something that cannot be one.
 */
export function parseBearerToken(header: string | null): string {
  const match = BEARER_HEADER.exec(header?.trim() ?? "");

  if (!match) throw new InvalidAccessTokenError("missing");

  const token = match[1]?.trim() ?? "";
  if (!BEARER_TOKEN.test(token)) throw new InvalidAccessTokenError("malformed");

  return token;
}
