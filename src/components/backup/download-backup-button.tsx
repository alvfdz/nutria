"use client";

import { useState, useTransition } from "react";

import { Download } from "lucide-react";

import { downloadBackupAction } from "@/app/(app)/account/actions";
import { StatusLine } from "@/components/status-line";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ICON_STROKE } from "@/lib/design-system";

/** What the Owner sees when the Backup can't be made or fetched. */
const BACKUP_FAILED = "The backup could not be made. Please try again.";

/**
 * Hands a text file to the browser to save, through a temporary link.
 *
 * @param fileName The name to save it under.
 * @param contents The file's JSON text.
 */
function saveFile(fileName: string, contents: string) {
  const url = URL.createObjectURL(
    new Blob([contents], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * The Account page's Backup download: an outline button that asks the server
 * for a Backup of the Owner's Library, Budget and Planned meals and saves it
 * as `nutria-backup-YYYY-MM-DD.json`. It is disabled while the Backup is
 * made, confirms the saved file in a toast, and shows a failure under itself.
 *
 * @returns The button and its error line; never throws.
 */
export function DownloadBackupButton() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function download() {
    startTransition(async () => {
      const state = await downloadBackupAction().catch(() => null);

      if (state?.status !== "success") {
        setError(state?.formError ?? BACKUP_FAILED);
        return;
      }

      setError(null);
      saveFile(state.fileName, state.contents);
      toast.add({
        type: "success",
        title: `Backup saved as ${state.fileName}.`,
      });
    });
  }

  return (
    <div className="grid justify-items-start gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={download}
      >
        <Download aria-hidden="true" strokeWidth={ICON_STROKE} />
        {pending ? "Preparing backup…" : "Download a backup"}
      </Button>
      {error ? (
        <StatusLine valid={false} role="alert">
          {error}
        </StatusLine>
      ) : null}
    </div>
  );
}
