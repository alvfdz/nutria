"use server";

import { refresh } from "next/cache";

import { ConnectedAppNotFoundError } from "@/lib/ai-assistants/errors";
import type { ConnectedAppRevokeState } from "@/lib/ai-assistants/form-state";
import { revokeConnectedApp } from "@/lib/ai-assistants/repository";
import { requireUser } from "@/lib/auth/session";
import { backupFileName, writeBackup } from "@/lib/backup/format";
import type { BackupDownloadState } from "@/lib/backup/form-state";
import { readBackupSource } from "@/lib/backup/repository";
import packageJson from "../../../../package.json";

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

/** What a failed Backup download tells the Owner. */
const BACKUP_FAILED = "The backup could not be made. Please try again.";

/**
 * Makes a Backup of the signed-in Owner's Library, Budget and Planned meals,
 * from the download button on the account page, which saves the returned
 * text under the returned name. Only the Owner's own data is read, and
 * nothing about their account, sessions, Connected apps or preferences.
 *
 * @returns `success` with the file name (`nutria-backup-YYYY-MM-DD.json`,
 *   dated with the server's local day) and the Backup as indented JSON, or
 *   `error` with a message when it could not be made.
 * @throws The redirect to `/login` when nobody is signed in.
 */
export async function downloadBackupAction(): Promise<BackupDownloadState> {
  const user = await requireUser();

  try {
    const createdAt = new Date();
    const backup = writeBackup(await readBackupSource(user.id), {
      createdAt,
      appVersion: packageJson.version,
    });

    return {
      status: "success",
      fileName: backupFileName(createdAt),
      contents: JSON.stringify(backup, null, 2),
    };
  } catch (error) {
    console.error("Could not make the Backup", error);

    return { status: "error", formError: BACKUP_FAILED };
  }
}
