import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/react";

/**
 * Browser-side Better Auth client. It talks to `/api/auth/*` on the current
 * origin, so it needs no base URL; the login, setup and sign-out controls use
 * it so every attempt goes through Better Auth's rate limiter.
 *
 * The OAuth provider plugin carries an AI assistant's signed authorization
 * request along: on the login and consent screens, whose URLs hold it, it
 * adds it to sign-in and consent requests, and the server answers with where
 * to go next, which the client opens.
 */
export const authClient = createAuthClient({
  plugins: [oauthProviderClient()],
});
