import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { downloadBackupAction } from "@/app/(app)/account/actions";
import { DownloadBackupButton } from "@/components/backup/download-backup-button";
import { toast } from "@/components/ui/toast";

vi.mock("@/app/(app)/account/actions", () => ({
  downloadBackupAction: vi.fn(),
}));
vi.mock("@/components/ui/toast", () => ({ toast: { add: vi.fn() } }));

const contents = '{\n  "format": "nutria-backup"\n}';

/** The anchors the button clicked to save the file. */
let clicked: HTMLAnchorElement[];

beforeEach(() => {
  vi.clearAllMocks();
  clicked = [];
  URL.createObjectURL = vi.fn(() => "blob:backup");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this);
  });
  vi.mocked(downloadBackupAction).mockResolvedValue({
    status: "success",
    fileName: "nutria-backup-2026-12-12-093000.json",
    contents,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DownloadBackupButton", () => {
  test("saves the Backup under the action's file name, as JSON", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    render(<DownloadBackupButton />);

    await userEvent.click(
      screen.getByRole("button", { name: "Download a backup" }),
    );

    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0]).toHaveAttribute(
      "download",
      "nutria-backup-2026-12-12-093000.json",
    );
    expect(clicked[0]).toHaveAttribute("href", "blob:backup");
    // Attached for the click only, then taken away again.
    expect(clicked[0].isConnected).toBe(false);
    expect(document.querySelector("a[download]")).toBeNull();

    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(blob.type).toBe("application/json");
    await expect(blob.text()).resolves.toBe(contents);
    // The URL outlives the click, for browsers that fetch it afterwards.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    const revoke = setTimeoutSpy.mock.calls.find(
      ([, delay]) => delay === 60_000,
    );
    expect(revoke).toBeDefined();
    (revoke?.[0] as () => void)();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:backup");
    expect(toast.add).toHaveBeenCalledWith({
      type: "success",
      title: "Backup saved as nutria-backup-2026-12-12-093000.json.",
    });
  });

  test("says so under the button, and saves nothing, when the Backup can't be made", async () => {
    vi.mocked(downloadBackupAction).mockResolvedValue({
      status: "error",
      formError: "The backup could not be made. Please try again.",
    });
    render(<DownloadBackupButton />);

    await userEvent.click(
      screen.getByRole("button", { name: "Download a backup" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The backup could not be made. Please try again.",
    );
    expect(clicked).toHaveLength(0);
    expect(toast.add).not.toHaveBeenCalled();
  });

  test("says so when the request itself fails", async () => {
    vi.mocked(downloadBackupAction).mockRejectedValue(new Error("offline"));
    render(<DownloadBackupButton />);

    await userEvent.click(
      screen.getByRole("button", { name: "Download a backup" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The backup could not be made. Please try again.",
    );
  });

  test("says so, and claims nothing was saved, when the browser can't save the file", async () => {
    vi.mocked(URL.createObjectURL).mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<DownloadBackupButton />);

    await userEvent.click(
      screen.getByRole("button", { name: "Download a backup" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The backup could not be made. Please try again.",
    );
    expect(toast.add).not.toHaveBeenCalled();
  });

  test("clears an earlier error once a retry succeeds", async () => {
    vi.mocked(downloadBackupAction).mockResolvedValueOnce({
      status: "error",
      formError: "The backup could not be made. Please try again.",
    });
    render(<DownloadBackupButton />);
    const button = screen.getByRole("button", { name: "Download a backup" });

    await userEvent.click(button);
    await screen.findByRole("alert");
    await userEvent.click(button);

    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("can't be pressed twice while the Backup is being made", async () => {
    let finish: (
      value: Awaited<ReturnType<typeof downloadBackupAction>>,
    ) => void = () => {};
    vi.mocked(downloadBackupAction).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<DownloadBackupButton />);

    await userEvent.click(
      screen.getByRole("button", { name: "Download a backup" }),
    );

    expect(
      screen.getByRole("button", { name: "Preparing backup…" }),
    ).toBeDisabled();
    finish({
      status: "success",
      fileName: "nutria-backup-2026-12-12-093000.json",
      contents,
    });
    expect(
      await screen.findByRole("button", { name: "Download a backup" }),
    ).toBeEnabled();
  });
});
