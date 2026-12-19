import { THIN_SPACE } from "@/lib/design-system";
import { BACKUP_MAX_BYTES } from "./types";

/**
 * What the Backup download action returns to the Account page's download
 * button, which saves the file on success or shows the message on failure.
 */
export type BackupDownloadState =
  | {
      /** The Backup was written. */
      status: "success";
      /** The name to save it under, `nutria-backup-YYYY-MM-DD-HHmmss.json`. */
      fileName: string;
      /** The Backup as indented JSON text. */
      contents: string;
    }
  | {
      /** The Backup could not be written. */
      status: "error";
      /** Message shown under the button. */
      formError: string;
    };

/** What the Owner is told when a Backup can't be made or saved. */
export const BACKUP_DOWNLOAD_FAILED =
  "The backup could not be made. Please try again.";

/**
 * State the restore action returns on every submit, consumed by
 * `useActionState` in the Restore confirmation.
 */
export type BackupRestoreState = {
  /** Outcome of the last submit. */
  status: "idle" | "error" | "success";
  /** Message for a failure, shown above the dialog's actions. */
  formError?: string;
};

/** State a freshly opened Restore confirmation starts from. */
export const initialBackupRestoreState: BackupRestoreState = {
  status: "idle",
};

/** What the Owner is told when a Restore fails for no fault of the file's. */
export const BACKUP_RESTORE_FAILED =
  "The backup could not be restored. Please try again.";

/**
 * What the Owner is told when the restore request gets no answer. The server
 * may have finished all the same, so it doesn't claim that nothing changed.
 */
export const BACKUP_RESTORE_UNCONFIRMED =
  "Nutria couldn't confirm the restore. Reload the page to check your data, then try again if needed.";

/** What the Owner is told when the file is over `BACKUP_MAX_BYTES`. */
export const BACKUP_TOO_LARGE = `This file is too large. A backup can be up to ${BACKUP_MAX_BYTES / 1024 ** 2}${THIN_SPACE}MB.`;
