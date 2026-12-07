"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { AuthField } from "@/components/auth/auth-field";
import { useFocusFirstInvalid } from "@/components/auth/use-focus-first-invalid";
import { StatusLine } from "@/components/status-line";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";
import {
  authFieldErrors,
  loginSchema,
  type AuthFieldErrors,
} from "@/lib/auth/schema";

type LoginField = "email" | "password";

/**
 * Email and password form of the login screen. Validates locally, then signs
 * in through the Better Auth client (so the attempt is rate limited) and sends
 * the browser on to `next`.
 *
 * When the screen was opened to sign in for an AI assistant, its URL holds
 * the assistant's signed authorization request. The client sends it along,
 * the server answers with a redirect to the consent screen (or straight back
 * to the assistant, once it is approved), and the client opens that instead
 * of `next`; the form stays pending until the browser leaves.
 *
 * @param props.next Already-validated path to open after signing in.
 */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors<LoginField>>(
    {},
  );
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);
  const formRef = useFocusFirstInvalid(fieldErrors);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const result = loginSchema.safeParse({
      email: formData.get("email"),
      password: formData.get("password"),
    });

    if (!result.success) {
      setFieldErrors(authFieldErrors<LoginField>(result.error));
      setFormError(undefined);
      return;
    }

    setFieldErrors({});
    setFormError(undefined);
    setPending(true);

    try {
      const { data, error } = await authClient.signIn.email(result.data);

      if (error) {
        setFormError(authErrorMessage(error, "login"));
        setPending(false);
        return;
      }

      // Signing in for an AI assistant: the client is already opening the
      // URL the server answered with.
      if (data?.redirect) return;
    } catch {
      // The request never got an answer (offline, server down); the client
      // throws instead of returning `{ error }`.
      setFormError(authErrorMessage({ status: 0 }, "login"));
      setPending(false);
      return;
    }

    router.replace(next);
    router.refresh();
  }

  return (
    <form ref={formRef} noValidate onSubmit={handleSubmit}>
      <FieldGroup className="gap-4">
        <AuthField
          id="login-email"
          name="email"
          type="email"
          label="Email"
          autoComplete="email"
          autoFocus
          errors={fieldErrors.email}
        />
        <AuthField
          id="login-password"
          name="password"
          type="password"
          label="Password"
          autoComplete="current-password"
          errors={fieldErrors.password}
        />
        {formError ? (
          <StatusLine valid={false} role="alert">
            {formError}
          </StatusLine>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </FieldGroup>
    </form>
  );
}
