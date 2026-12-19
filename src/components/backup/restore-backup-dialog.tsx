"use client";

import { useActionState, useEffect, useRef } from "react";

import { unstable_rethrow } from "next/navigation";

import type { AlertDialogRoot } from "@base-ui/react/alert-dialog";

import { restoreBackupAction } from "@/app/(app)/account/actions";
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
import {
  BACKUP_RESTORE_UNCONFIRMED,
  type BackupRestoreState,
  initialBackupRestoreState,
} from "@/lib/backup/form-state";
import { CARD_TITLE_CLASS, OVERLAY_THEME_CLASS } from "@/lib/design-system";

/**
 * Confirmation modal for a Restore. Names the file, warns that everything
 * current is replaced and suggests downloading a Backup first; only the submit
 * button restores, so cancelling is the safe default. It can't be dismissed
 * while the Restore runs, so its outcome is always shown.
 *
 * @param props.file The picked Backup.
 * @param props.onClose Called once the modal has finished closing.
 * @param props.onRestored Called once the Backup is restored.
 * @returns The modal; never throws.
 */
export function RestoreBackupDialog({
  file,
  onClose,
  onRestored,
}: {
  file: File;
  onClose: () => void;
  onRestored: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    async (
      previousState: BackupRestoreState,
      formData: FormData,
    ): Promise<BackupRestoreState> => {
      formData.set("file", file);

      try {
        return await restoreBackupAction(previousState, formData);
      } catch (error) {
        // The redirect to the login screen travels as an error too.
        unstable_rethrow(error);
        // Offline, refused by a proxy's own size limit, or cut off after the
        // server restored it: there is no telling which from here.
        return { status: "error", formError: BACKUP_RESTORE_UNCONFIRMED };
      }
    },
    initialBackupRestoreState,
  );
  const actionsRef = useRef<AlertDialogRoot.Actions>(null);
  const restored = state.status === "success";

  useEffect(() => {
    if (!restored) return;

    onRestored();
    actionsRef.current?.close();
  }, [restored, onRestored]);

  return (
    <AlertDialog
      defaultOpen
      actionsRef={actionsRef}
      onOpenChange={(open, details) => {
        if (!open && pending) details.cancel();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent size="sm" className={OVERLAY_THEME_CLASS}>
        <AlertDialogHeader>
          <AlertDialogTitle className={CARD_TITLE_CLASS}>
            Restore from a backup
          </AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            Your current library, budget and planned meals will all be replaced
            with the ones in {file.name}. If you might want them back, cancel
            and download a backup of them first.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <form action={formAction} className="grid gap-4">
          {state.formError ? (
            <StatusLine valid={false} role="alert">
              {state.formError}
            </StatusLine>
          ) : null}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              type="submit"
              variant="destructive"
              disabled={pending}
            >
              {pending ? "Restoring…" : "Restore"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
