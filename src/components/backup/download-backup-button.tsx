"use client";

import { useState, useTransition } from "react";

import { Download } from "lucide-react";

import { downloadBackupAction } from "@/app/(app)/account/actions";
import { StatusLine } from "@/components/status-line";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { BACKUP_DOWNLOAD_FAILED } from "@/lib/backup/form-state";
import { ICON_STROKE } from "@/lib/design-system";

/**
 * How long the file's temporary URL outlives the click, in ms. Some browsers
 * (Firefox, Safari) fetch it after `click()` returns, so revoking at once
 * can cancel the download.
 */
const REVOKE_DELAY_MS = 60_000;

/**
 * Hands a text file to the browser to save, through a temporary link that is
 * attached to the page only for the click, as some browsers ignore a click on
 * a detached one.
 *
 * @param fileName The name to save it under.
 * @param contents The file's JSON text.
 * @throws Whatever the browser throws when it can't make the file's URL.
 */
function saveFile(fileName: string, contents: string) {
  const url = URL.createObjectURL(
    new Blob([contents], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/**
 * The Account page's Backup download: an outline button that asks the server
 * for a Backup of the Owner's Library, Budget and Planned meals and saves it
 * as `nutria-backup-YYYY-MM-DD-HHmmss.json`. It is disabled while the Backup is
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
        setError(state?.formError ?? BACKUP_DOWNLOAD_FAILED);
        return;
      }

      try {
        saveFile(state.fileName, state.contents);
      } catch {
        setError(BACKUP_DOWNLOAD_FAILED);
        return;
      }

      setError(null);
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
