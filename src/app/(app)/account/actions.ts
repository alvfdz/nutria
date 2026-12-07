"use server";

import { refresh } from "next/cache";

import { ConnectedAppNotFoundError } from "@/lib/ai-assistants/errors";
import type { ConnectedAppRevokeState } from "@/lib/ai-assistants/form-state";
import { revokeConnectedApp } from "@/lib/ai-assistants/repository";
import { requireUser } from "@/lib/auth/session";

/** What a failed revocation tells the Owner. */
const REVOKE_FAILED = "The app could not be revoked. Please try again.";

/**
 * Revokes one of the signed-in Owner's Connected apps, from the Revoke
 * confirmation on the account page: drops their consent and revokes its
 * tokens, so it loses access at once and must ask for consent again to
 * reconnect. Only the Owner's own Connected app can be revoked.
 *
 * @param previousState The state from the last submit (unused beyond its
 *   type).
 * @param formData The hidden `clientId` and `name` fields.
 * @returns `success` with the name, or `error` with a message when the app
 * is unknown, no longer connected, or the revocation failed.
 * @throws The redirect to `/login` when nobody is signed in.
 */
export async function revokeConnectedAppAction(
  previousState: ConnectedAppRevokeState,
  formData: FormData,
): Promise<ConnectedAppRevokeState> {
  const user = await requireUser();

  const clientId = formData.get("clientId");
  const name = formData.get("name");

  if (typeof clientId !== "string" || clientId === "") {
    return { status: "error", formError: REVOKE_FAILED };
  }

  try {
    await revokeConnectedApp(user.id, clientId);
    refresh();

    return {
      status: "success",
      revokedName: typeof name === "string" ? name : "",
    };
  } catch (error) {
    // Revoked already, from another tab, or by a password change: show the
    // list as it is now.
    if (error instanceof ConnectedAppNotFoundError) {
      refresh();
      return { status: "error", formError: "This app is no longer connected." };
    }

    console.error("Could not revoke the Connected app", error);

    return { status: "error", formError: REVOKE_FAILED };
  }
}
