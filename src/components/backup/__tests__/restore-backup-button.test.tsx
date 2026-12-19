import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { restoreBackupAction } from "@/app/(app)/account/actions";
import { RestoreBackupButton } from "@/components/backup/restore-backup-button";
import { toast } from "@/components/ui/toast";
import type { BackupRestoreState } from "@/lib/backup/form-state";
import { BACKUP_MAX_BYTES } from "@/lib/backup/types";

vi.mock("@/app/(app)/account/actions", () => ({
  restoreBackupAction: vi.fn(),
}));
vi.mock("@/components/ui/toast", () => ({ toast: { add: vi.fn() } }));

const action = vi.mocked(restoreBackupAction);

const backup = new File(
  ['{"format":"nutria-backup"}'],
  "nutria-backup-2026-12-12-093000.json",
  { type: "application/json" },
);

/** The hidden file input behind the button. */
const fileInput = () =>
  screen.getByLabelText<HTMLInputElement>("Backup file to restore");

/** Renders the button and picks a file, which opens the confirmation. */
async function pick(file: File = backup) {
  const user = userEvent.setup();
  render(<RestoreBackupButton />);
  await user.upload(fileInput(), file);
  return user;
}

beforeEach(() => {
  vi.clearAllMocks();
  action.mockResolvedValue({ status: "success" });
});

describe("RestoreBackupButton", () => {
  test("opens the file picker", async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click");
    render(<RestoreBackupButton />);

    await userEvent.click(
      screen.getByRole("button", { name: "Restore from a backup" }),
    );

    expect(click.mock.contexts).toContain(fileInput());
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  test("asks before submitting anything: names the file, warns about the replacement and suggests a backup first", async () => {
    await pick();

    const dialog = screen.getByRole("alertdialog", {
      name: "Restore from a backup",
    });
    expect(dialog).toHaveClass("nutria-theme", "tabular-nums");
    expect(dialog).toHaveTextContent(backup.name);
    expect(dialog).toHaveTextContent(
      "Your current library, budget and planned meals will all be replaced",
    );
    expect(dialog).toHaveTextContent("download a backup of them first");
    expect(action).not.toHaveBeenCalled();
  });

  test("cancelling submits nothing, and the same file can be picked again", async () => {
    const user = await pick();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(action).not.toHaveBeenCalled();
    // Browsers fire no change event for a file the input already holds.
    expect(fileInput().value).toBe("");
    await user.upload(fileInput(), backup);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  test("submits the picked file once confirmed, then closes and says it's restored", async () => {
    const user = await pick();

    await user.click(screen.getByRole("button", { name: "Restore" }));

    await waitFor(() =>
      expect(toast.add).toHaveBeenCalledExactlyOnceWith({
        type: "success",
        title: "Your backup was restored.",
      }),
    );
    const submitted = action.mock.calls[0][1].get("file") as File;
    expect(submitted.name).toBe(backup.name);
    await expect(submitted.text()).resolves.toBe('{"format":"nutria-backup"}');
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
  });

  test("stays open with the reason when the file is refused", async () => {
    action.mockResolvedValue({
      status: "error",
      formError: "This file isn't a Nutria backup.",
    });
    const user = await pick();

    await user.click(screen.getByRole("button", { name: "Restore" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This file isn't a Nutria backup.",
    );
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(toast.add).not.toHaveBeenCalled();
  });

  test("claims neither success nor failure when the request gets no answer", async () => {
    action.mockRejectedValue(new Error("offline"));
    const user = await pick();

    await user.click(screen.getByRole("button", { name: "Restore" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Nutria couldn't confirm the restore. Reload the page to check your data, then try again if needed.",
    );
  });

  test("can't be dismissed or submitted again while restoring", async () => {
    let finish: (state: BackupRestoreState) => void = () => {};
    action.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const user = await pick();

    await user.click(screen.getByRole("button", { name: "Restore" }));

    expect(
      await screen.findByRole("button", { name: "Restoring…" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    finish({ status: "success" });
    await waitFor(() => expect(toast.add).toHaveBeenCalledOnce());
  });

  test("refuses a file over the size cap on the spot, and forgets it once another is picked", async () => {
    const user = await pick(
      new File(["x".repeat(BACKUP_MAX_BYTES + 1)], "video.json"),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This file is too large. A backup can be up to 5 MB.",
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.upload(fileInput(), backup);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(
      screen.queryByText("This file is too large. A backup can be up to 5 MB."),
    ).not.toBeInTheDocument();
  });

  test("does nothing when the picker is closed without a file", () => {
    render(<RestoreBackupButton />);

    fireEvent.change(fileInput(), { target: { files: [] } });

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
