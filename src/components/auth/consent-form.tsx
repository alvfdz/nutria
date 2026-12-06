"use client";

import { useState } from "react";

import { StatusLine } from "@/components/status-line";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authClient } from "@/lib/auth/client";
import {
  CARD_CLASS,
  CARD_TITLE_CLASS,
  INLINE_LINK_CLASS,
} from "@/lib/design-system";

/** Where to read about connecting an AI assistant and what it shares. */
export const AI_ASSISTANTS_DOCS =
  "https://alvfdz.github.io/nutria/guide/ai-assistants/";

/** What a click on Allow or Deny is doing. */
type Pending = "allow" | "deny" | null;

/**
 * The consent card: names the AI assistant, lists what it will be able to
 * do, and posts the Owner's decision to Better Auth's OAuth provider. The
 * client plugin adds the signed request from the page's URL, and the
 * provider answers with where the assistant waits, which the client opens:
 * with a code after Allow, with `access_denied` after Deny. Either way the
 * buttons stay disabled until the browser leaves.
 *
 * The name is whatever the assistant registered with, which Nutria cannot
 * verify, so the card says so and shows where the browser will return to.
 *
 * @param props.clientName The registered name, or `null` when it gave none.
 * @param props.clientUri The registered home page, or `null`.
 * @param props.returnHost Host of the redirect URI, or `null` for a native
 * app's custom scheme.
 * @param props.abilities What the requested scopes allow, one sentence each.
 * @param props.ownerEmail The signed-in Owner's email.
 * @returns The card; never throws.
 */
export function ConsentForm({
  clientName,
  clientUri,
  returnHost,
  abilities,
  ownerEmail,
}: {
  clientName: string | null;
  clientUri: string | null;
  returnHost: string | null;
  abilities: string[];
  ownerEmail: string;
}) {
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState<string>();
  const name = clientName?.trim() || "An AI assistant";

  async function decide(accept: boolean) {
    setPending(accept ? "allow" : "deny");
    setError(undefined);

    try {
      const { error: failure } = await authClient.oauth2.consent({ accept });
      if (!failure) return;
    } catch {
      // No answer at all (offline, server down): the client throws.
    }

    setError(
      "Nutria couldn't record your answer. Start connecting again from your AI assistant.",
    );
    setPending(null);
  }

  return (
    <Card className={CARD_CLASS}>
      <CardHeader>
        <CardTitle className={CARD_TITLE_CLASS}>
          <h1>Connect {name} to Nutria?</h1>
        </CardTitle>
        <CardDescription>
          {clientUri ? (
            <>
              <span className="text-foreground">{name}</span> ({clientUri})
            </>
          ) : (
            <span className="text-foreground">{name}</span>
          )}{" "}
          wants to act for {ownerEmail}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-2">
          <p className="font-medium">It will be able to:</p>
          <ul className="text-muted-foreground grid list-disc gap-1 pl-5">
            {abilities.map((ability) => (
              <li key={ability}>{ability}</li>
            ))}
          </ul>
        </div>
        <p className="text-muted-foreground type-caption text-pretty">
          What it reads goes to the assistant&apos;s provider.{" "}
          {returnHost ? (
            <>
              Allowing sends you back to{" "}
              <span className="text-foreground">{returnHost}</span>.{" "}
            </>
          ) : null}
          Nutria can&apos;t verify the assistant&apos;s name: allow only one you
          are connecting right now.{" "}
          <a
            href={AI_ASSISTANTS_DOCS}
            target="_blank"
            rel="noreferrer"
            className={INLINE_LINK_CLASS}
          >
            Learn more
          </a>
        </p>
        {error ? (
          <StatusLine valid={false} role="alert">
            {error}
          </StatusLine>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            disabled={pending !== null}
            onClick={() => decide(false)}
          >
            {pending === "deny" ? "Denying…" : "Deny"}
          </Button>
          <Button disabled={pending !== null} onClick={() => decide(true)}>
            {pending === "allow" ? "Allowing…" : "Allow"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
