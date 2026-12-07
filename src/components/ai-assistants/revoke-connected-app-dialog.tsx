"use client";

import { useActionState, useEffect, useRef } from "react";

import type { AlertDialogRoot } from "@base-ui/react/alert-dialog";

import { revokeConnectedAppAction } from "@/app/(app)/account/actions";
import { StatusLine } from "@/components/status-line";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { ConnectedAppView } from "@/lib/ai-assistants/display";
import { initialConnectedAppRevokeState } from "@/lib/ai-assistants/form-state";
import { CARD_TITLE_CLASS, OVERLAY_THEME_CLASS } from "@/lib/design-system";

/**
 * Confirmation modal for revoking a Connected app. Names the app and says
 * what revoking does; only the submit button revokes, so cancelling is the
 * safe default.
 *
 * @param props.app The Connected app to revoke.
 * @param props.onClose Called once the modal has finished closing.
 * @param props.onRevoked Called with the app's name once it is revoked.
 * @returns The modal; never throws.
 */
export function RevokeConnectedAppDialog({
  app,
  onClose,
  onRevoked,
}: {
  app: ConnectedAppView;
  onClose: () => void;
  onRevoked: (name: string) => void;
}) {
  const [state, formAction, pending] = useActionState(
    revokeConnectedAppAction,
    initialConnectedAppRevokeState,
  );
  const actionsRef = useRef<AlertDialogRoot.Actions>(null);
  const revokedName =
    state.status === "success" ? state.revokedName : undefined;

  useEffect(() => {
    if (revokedName === undefined) return;

    onRevoked(revokedName);
    actionsRef.current?.close();
  }, [revokedName, onRevoked]);

  return (
    <AlertDialog
      defaultOpen
      actionsRef={actionsRef}
      onOpenChangeComplete={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent size="sm" className={OVERLAY_THEME_CLASS}>
        <AlertDialogHeader>
          <AlertDialogTitle className={CARD_TITLE_CLASS}>
            Revoke connected app
          </AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            {app.name} loses access to your Nutria right away. To use it again,
            connect it from the assistant and allow it once more.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <form action={formAction} className="grid gap-4">
          <input type="hidden" name="clientId" value={app.clientId} />
          <input type="hidden" name="name" value={app.name} />

          {state.formError ? (
            <StatusLine valid={false} role="alert">
              {state.formError}
            </StatusLine>
          ) : null}

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              type="submit"
              variant="destructive"
              disabled={pending}
            >
              {pending ? "Revoking…" : "Revoke"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
