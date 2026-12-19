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
