"use server";

import { refresh } from "next/cache";

import { ConnectedAppNotFoundError } from "@/lib/ai-assistants/errors";
import type { ConnectedAppRevokeState } from "@/lib/ai-assistants/form-state";
import { revokeConnectedApp } from "@/lib/ai-assistants/repository";
import { requireUser } from "@/lib/auth/session";
import {
  BackupFormatError,
  BackupInvalidError,
  BackupVersionError,
} from "@/lib/backup/errors";
import { backupFileName, readBackup, writeBackup } from "@/lib/backup/format";
import {
  BACKUP_DOWNLOAD_FAILED,
  BACKUP_RESTORE_FAILED,
  BACKUP_TOO_LARGE,
  type BackupDownloadState,
  type BackupRestoreState,
} from "@/lib/backup/form-state";
import { readBackupSource, replaceWithBackup } from "@/lib/backup/repository";
import { BACKUP_MAX_BYTES } from "@/lib/backup/types";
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

/**
 * Makes a Backup of the signed-in Owner's Library, Budget and Planned meals,
 * from the download button on the account page, which saves the returned
 * text under the returned name. Only the Owner's own data is read, and
 * nothing about their account, sessions, Connected apps or preferences.
 *
 * @returns `success` with the file name (`nutria-backup-YYYY-MM-DD-HHmmss.json`,
 *   stamped with the server's local time) and the Backup as indented JSON, or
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

    return { status: "error", formError: BACKUP_DOWNLOAD_FAILED };
  }
}

/**
 * Explains to the Owner why their file can't be Restored.
 *
 * @param error What reading or restoring the file threw.
 * @returns The message, or `null` when the file isn't to blame.
 */
function restoreRefusal(error: unknown): string | null {
  if (error instanceof BackupFormatError) {
    return "This file isn't a Nutria backup. Choose one you downloaded from the Account page.";
  }

  if (error instanceof BackupVersionError) {
    return "This backup was made by a newer version of Nutria. Update Nutria, then restore it.";
  }

  // Broken links and repeated ids are kinds of it.
  if (error instanceof BackupInvalidError) {
    return `Nothing was restored because this backup is invalid. ${error.record}: ${error.problem}.`;
  }

  return null;
}

/**
 * Restores a Backup for the signed-in Owner, from the Restore confirmation on
 * the account page: replaces all of their Library, Budget and Planned meals
 * with the file's, or changes nothing. The file's size is checked before it
 * is read.
 *
 * @param previousState The state from the last submit (unused beyond its
 *   type).
 * @param formData The picked Backup, as `file`.
 * @returns `success`, or `error` with a message when the file is missing, too
 *   large, not a Backup, from a newer Nutria or invalid (naming the record at
 *   fault), or the Restore failed.
 * @throws The redirect to `/login` when nobody is signed in.
 */
export async function restoreBackupAction(
  previousState: BackupRestoreState,
  formData: FormData,
): Promise<BackupRestoreState> {
  const user = await requireUser();

  const file = formData.get("file");

  if (!(file instanceof File)) {
    return { status: "error", formError: "Choose a backup file to restore." };
  }

  if (file.size > BACKUP_MAX_BYTES) {
    return { status: "error", formError: BACKUP_TOO_LARGE };
  }

  try {
    await replaceWithBackup(user.id, readBackup(await file.text()));
    refresh();

    return { status: "success" };
  } catch (error) {
    const refusal = restoreRefusal(error);
    if (refusal) return { status: "error", formError: refusal };

    console.error("Could not restore the Backup", error);

    return { status: "error", formError: BACKUP_RESTORE_FAILED };
  }
}
