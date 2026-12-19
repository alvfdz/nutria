"use client";

import { type ChangeEvent, useCallback, useRef, useState } from "react";

import { Upload } from "lucide-react";

import { RestoreBackupDialog } from "@/components/backup/restore-backup-dialog";
import { StatusLine } from "@/components/status-line";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { BACKUP_TOO_LARGE } from "@/lib/backup/form-state";
import { BACKUP_MAX_BYTES } from "@/lib/backup/types";
import { ICON_STROKE } from "@/lib/design-system";

/**
 * The Account page's Restore control: an outline button that opens the file
 * picker, then a confirmation for the picked Backup. Nothing is sent before
 * the Owner confirms. A file over the size cap is refused on the spot, under
 * the button, and a finished Restore is confirmed in a toast.
 *
 * @returns The button, its error line and, once a file is picked, the
 *   confirmation; never throws.
 */
export function RestoreBackupButton() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => setFile(null), []);
  const handleRestored = useCallback(() => {
    toast.add({ type: "success", title: "Your backup was restored." });
  }, []);

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    if (!picked) return;

    // Emptied so that picking the same file again still fires a change.
    event.target.value = "";

    if (picked.size > BACKUP_MAX_BYTES) {
      setError(BACKUP_TOO_LARGE);
      return;
    }

    setError(null);
    setFile(picked);
  }

  return (
    <div className="grid justify-items-start gap-2">
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        aria-label="Backup file to restore"
        hidden
        onChange={pick}
      />
      <Button
        type="button"
        variant="outline"
        onClick={() => inputRef.current?.click()}
      >
        <Upload aria-hidden="true" strokeWidth={ICON_STROKE} />
        Restore from a backup
      </Button>
      {error ? (
        <StatusLine valid={false} role="alert">
          {error}
        </StatusLine>
      ) : null}

      {file ? (
        <RestoreBackupDialog
          file={file}
          onClose={close}
          onRestored={handleRestored}
        />
      ) : null}
    </div>
  );
}
