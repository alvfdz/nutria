import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ConsentForm } from "@/components/auth/consent-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getConsentClient } from "@/lib/ai-assistants/repository";
import { abilitiesFor } from "@/lib/ai-assistants/scopes";
import { getAuth } from "@/lib/auth/auth";
import { getCurrentUser } from "@/lib/auth/session";
import { CARD_CLASS, CARD_TITLE_CLASS } from "@/lib/design-system";

export const metadata: Metadata = { title: "Connect an AI assistant" };

/** What a consent screen's query holds, as Next.js hands it over. */
type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Rebuilds the query the authorization server signed, keeping repeated
 * parameters.
 *
 * @param params The page's search params.
 * @returns The query string, without a leading `?`.
 */
function toQuery(params: SearchParams): string {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) query.append(key, item);
    }
  }

  return query.toString();
}

/**
 * Reads the first value of a parameter.
 *
 * @param value The parameter as Next.js hands it over.
 * @returns Its first value, if any.
 */
function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Host the browser returns to once the Owner decides, shown so they can tell
 * which assistant is really asking.
 *
 * @param redirectUri The request's `redirect_uri`.
 * @returns The host of an `http(s)` URI, or `null` for a native app's
 * custom scheme, whose "host" names nothing the Owner would recognize, and
 * for anything that is not a URL.
 */
function returnHost(redirectUri: string | undefined): string | null {
  if (!redirectUri) return null;

  try {
    const url = new URL(redirectUri);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.host
      : null;
  } catch {
    return null;
  }
}

/**
 * The consent screen: where the Owner allows or denies an AI assistant that
 * asked to connect. Better Auth's OAuth provider sends the browser here with
 * the authorization request, signed; the page checks that signature before
 * showing anything, then names the assistant and lists what it will be able
 * to do. The decision goes back to the provider from {@link ConsentForm}.
 *
 * A signed-out visitor signs in first and comes back here. A request whose
 * signature is invalid or expired (the provider gives ten minutes), or names
 * a client that no longer exists, gets a note to start again from the
 * assistant.
 */
export default async function ConsentPage({
  searchParams,
}: PageProps<"/consent">) {
  const params: SearchParams = await searchParams;
  const query = toQuery(params);

  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/consent?${query}`)}`);
  }

  const clientId = first(params.client_id);
  const { secret } = await getAuth().$context;
  const client =
    clientId && (await verifyOAuthQueryParams(query, secret))
      ? await getConsentClient(clientId)
      : null;

  if (!client) {
    return (
      <Card className={CARD_CLASS}>
        <CardHeader>
          <CardTitle className={CARD_TITLE_CLASS}>
            <h1>This request has expired</h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            Start connecting again from your AI assistant.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <ConsentForm
      clientName={client.name}
      clientUri={client.uri}
      returnHost={returnHost(first(params.redirect_uri))}
      abilities={abilitiesFor(first(params.scope))}
      ownerEmail={user.email}
    />
  );
}
