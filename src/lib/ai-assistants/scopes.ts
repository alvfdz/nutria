/**
 * The one scope Nutria grants: acting on the Owner's data through the MCP
 * endpoint. What it allows grows with the tools; the consent screen lists it
 * from {@link SCOPE_ABILITIES}.
 */
export const NUTRIA_SCOPE = "nutria";

/**
 * The standard OAuth scope that asks for a refresh token. Without it an
 * assistant's access ends with its one-hour access token, so the Owner would
 * have to approve it again every hour.
 */
export const OFFLINE_ACCESS_SCOPE = "offline_access";

/** Every scope a client may request, in the order they are advertised. */
export const SUPPORTED_SCOPES = [NUTRIA_SCOPE, OFFLINE_ACCESS_SCOPE] as const;

/**
 * What each scope lets an AI assistant do, in the words the consent screen
 * shows the Owner.
 */
export const SCOPE_ABILITIES: Readonly<Record<string, string>> = {
  [NUTRIA_SCOPE]:
    "Read your Budget, Library and plan, add Ingredients and Meals to your Library, and change your plan",
  [OFFLINE_ACCESS_SCOPE]:
    "Stay connected without asking you to sign in again, until it goes unused for 90 days",
};

/**
 * Lists what a set of requested scopes lets an assistant do, for the consent
 * screen. Scopes Nutria doesn't know are left out: the authorization server
 * refuses them before the screen is ever shown.
 *
 * @param scope The space-separated `scope` of the authorization request. A
 * request without one is granted every scope the client registered, which
 * for an AI assistant is all of {@link SUPPORTED_SCOPES}.
 * @returns One sentence per known scope, in {@link SUPPORTED_SCOPES} order.
 */
export function abilitiesFor(scope: string | undefined): string[] {
  const requested = new Set(
    (scope?.trim() ? scope : SUPPORTED_SCOPES.join(" ")).split(/\s+/),
  );

  return SUPPORTED_SCOPES.filter((name) => requested.has(name)).map(
    (name) => SCOPE_ABILITIES[name],
  );
}
