"use client";

import { useCallback, useState } from "react";

import { cn } from "cn";

import { RevokeConnectedAppDialog } from "@/components/ai-assistants/revoke-connected-app-dialog";
import { AI_ASSISTANTS_DOCS } from "@/components/auth/consent-form";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { toast } from "@/components/ui/toast";
import type { ConnectedAppView } from "@/lib/ai-assistants/display";
import { CARD_TITLE_CLASS } from "@/lib/design-system";

/**
 * The account page's list of Connected apps: each AI assistant the Owner
 * allowed, with when it was connected and last used, and a Revoke button
 * that confirms first. With none, an empty state points to the guide on
 * connecting one.
 *
 * @param props.apps The Owner's Connected apps, newest first.
 * @returns The list or the empty state; never throws.
 */
export function ConnectedApps({ apps }: { apps: ConnectedAppView[] }) {
  const [revoking, setRevoking] = useState<ConnectedAppView | null>(null);
  const closeRevoking = useCallback(() => setRevoking(null), []);
  const handleRevoked = useCallback((name: string) => {
    toast.add({ type: "success", title: `${name} was revoked.` });
  }, []);

  if (apps.length === 0) {
    return (
      <Empty className="py-6">
        <EmptyHeader>
          <EmptyTitle className={CARD_TITLE_CLASS}>
            No connected apps
          </EmptyTitle>
          <EmptyDescription>
            Connect an AI assistant to ask it what&apos;s left for today or to
            plan your week.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <a
            href={AI_ASSISTANTS_DOCS}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            Connect an AI assistant
          </a>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <>
      <ul className="divide-border-subtle divide-y text-sm">
        {apps.map((app) => (
          <li
            key={app.clientId}
            className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
          >
            <div className="grid min-w-0 gap-0.5">
              <span className="min-w-0 truncate font-medium" title={app.name}>
                {app.name}
              </span>
              <span className="text-muted-foreground flex flex-wrap gap-x-1.5 text-xs">
                <span className="whitespace-nowrap">
                  Connected {app.connectedOn}
                </span>{" "}
                {/* Whitespace between flex items isn't drawn, but keeps the
                    phrases apart for screen readers and copy. */}
                <span>·</span>{" "}
                <span className="whitespace-nowrap">
                  {app.lastUsedOn
                    ? `Last used ${app.lastUsedOn}`
                    : "Not used yet"}
                </span>
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              aria-label={`Revoke ${app.name}`}
              onClick={() => setRevoking(app)}
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>

      {revoking ? (
        <RevokeConnectedAppDialog
          key={revoking.clientId}
          app={revoking}
          onClose={closeRevoking}
          onRevoked={handleRevoked}
        />
      ) : null}
    </>
  );
}
