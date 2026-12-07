import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth/login-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isSignedOAuthRequest } from "@/lib/auth/oauth-request";
import { safeNextPath } from "@/lib/auth/redirect";
import { getCurrentUser, hasAnyUser } from "@/lib/auth/session";
import {
  CARD_CLASS,
  CARD_TITLE_CLASS,
  INLINE_LINK_CLASS,
} from "@/lib/design-system";

export const metadata: Metadata = { title: "Sign in" };

/** How to reset a forgotten password, for a server and for the desktop app. */
const PASSWORD_RESET_DOCS =
  "https://alvfdz.github.io/nutria/deployment/password-reset/";

/**
 * Login screen. A fresh install with no account yet goes to `/setup`
 * instead, and an already signed-in visitor goes straight to `next`.
 *
 * The exception is an AI assistant's signed authorization request: Better
 * Auth's OAuth provider sends a signed-in Owner here when the assistant asks
 * for a fresh sign-in (`prompt=login`, `prompt=create`, or a `max_age` the
 * session is older than). Redirecting would drop the request, so the form is
 * shown, and signing in hands it back to the provider. Nutria
 * sends no email, so the screen points a locked-out owner at the guide to
 * resetting the password, which covers both a server and the desktop app.
 */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const rawNext = params.next;
  const next = safeNextPath(Array.isArray(rawNext) ? rawNext[0] : rawNext);

  if (!(await hasAnyUser())) redirect("/setup");

  const user = await getCurrentUser();
  const reprompted = user !== null && (await isSignedOAuthRequest(params));
  if (user && !reprompted) redirect(next);

  return (
    <Card className={CARD_CLASS}>
      <CardHeader>
        <CardTitle className={CARD_TITLE_CLASS}>
          <h1>Sign in</h1>
        </CardTitle>
        {reprompted ? (
          <CardDescription>
            Your AI assistant asked you to sign in again.
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-4">
        <LoginForm next={next} />
        <p className="text-muted-foreground type-caption text-balance">
          Forgot your password?{" "}
          <a
            href={PASSWORD_RESET_DOCS}
            target="_blank"
            rel="noreferrer"
            className={INLINE_LINK_CLASS}
          >
            See how to reset it
          </a>
          .
        </p>
      </CardContent>
    </Card>
  );
}
