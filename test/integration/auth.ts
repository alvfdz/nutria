import { createHash, randomBytes } from "node:crypto";

import { GET, POST } from "@/app/api/auth/[...all]/route";
import { mcpUrl, publicOrigin } from "@/lib/ai-assistants/endpoints";

/** What the Owner signs up with. */
export const ownerCredentials = {
  name: "Owner",
  email: "owner@example.com",
  password: "correct horse battery",
};

/** The tokens an AI assistant holds once it is connected. */
export type ConnectedClient = {
  clientId: string;
  accessToken: string;
  refreshToken: string;
};

const REDIRECT_URI = "http://127.0.0.1:8976/callback";

/**
 * Posts JSON to a Better Auth endpoint, as Nutria's own pages do.
 *
 * @param path The endpoint, under `/api/auth`.
 * @param body What to send.
 * @param cookie The session cookie, when signed in.
 * @returns The endpoint's response, whatever its status.
 */
export function postAuth(
  path: string,
  body: unknown,
  cookie = "",
): Promise<Response> {
  return POST(
    new Request(`${publicOrigin()}/api/auth${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: publicOrigin(),
        ...(cookie && { Cookie: cookie }),
      },
      body: JSON.stringify(body),
    }),
  );
}

/**
 * Creates the Owner's account through sign-up.
 *
 * @returns The Owner's id and session cookie.
 * @throws {Error} If sign-up is refused.
 */
export async function signUpOwner(): Promise<{
  userId: string;
  cookie: string;
}> {
  const response = await expectOk(postAuth("/sign-up/email", ownerCredentials));
  const { user } = await response.json();

  return { userId: user.id, cookie: sessionCookie(response) };
}

/** Reads the cookies a response sets, as a browser would send them back. */
function sessionCookie(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

/**
 * Registers an AI assistant, which grants it nothing yet.
 *
 * @param name The name it gives itself.
 * @returns Its client id.
 * @throws {Error} If the registration is refused.
 */
export async function registerClient(name: string): Promise<string> {
  const response = await expectOk(
    postAuth("/oauth2/register", {
      client_name: name,
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  );

  return (await response.json()).client_id;
}

/**
 * Connects an AI assistant the way a real one does: it registers, the Owner
 * allows it on the consent screen, and it exchanges the code for its tokens.
 *
 * @param cookie The Owner's session cookie.
 * @param name The name the assistant gives itself.
 * @returns The client and its tokens.
 * @throws {Error} If any step is refused.
 */
export async function connectClient(
  cookie: string,
  name: string,
): Promise<ConnectedClient> {
  const clientId = await registerClient(name);
  const verifier = randomBytes(32).toString("base64url");

  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: "nutria offline_access",
    state: "state",
    resource: mcpUrl(),
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  const authorization = await GET(
    new Request(`${publicOrigin()}/api/auth/oauth2/authorize?${query}`, {
      headers: { Cookie: cookie },
    }),
  );
  const consentPage = new URL(
    authorization.headers.get("Location") ?? "",
    publicOrigin(),
  );

  const consent = await expectOk(
    postAuth(
      "/oauth2/consent",
      { accept: true, oauth_query: consentPage.search.slice(1) },
      cookie,
    ),
  );
  const code = new URL((await consent.json()).url).searchParams.get("code");

  const response = await expectOk(
    requestToken({
      grant_type: "authorization_code",
      client_id: clientId,
      code: code ?? "",
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
      resource: mcpUrl(),
    }),
  );
  const tokens = await response.json();

  return {
    clientId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
  };
}

/**
 * Trades a refresh token for new tokens.
 *
 * @param client The connected client.
 * @returns The token endpoint's response, whatever its status.
 */
export function refreshTokens(client: ConnectedClient): Promise<Response> {
  return requestToken({
    grant_type: "refresh_token",
    client_id: client.clientId,
    refresh_token: client.refreshToken,
    resource: mcpUrl(),
  });
}

/** Posts a form to the token endpoint. */
function requestToken(form: Record<string, string>): Promise<Response> {
  return POST(
    new Request(`${publicOrigin()}/api/auth/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams(form),
    }),
  );
}

/** Passes a successful response on, and fails with the body of any other. */
async function expectOk(pending: Promise<Response>): Promise<Response> {
  const response = await pending;

  if (!response.ok) {
    throw new Error(`${response.status}: ${await response.text()}`);
  }

  return response;
}
