import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { revokeConnectedAppAction } from "@/app/(app)/account/actions";
import { ConnectedApps } from "@/components/ai-assistants/connected-apps";
import { AI_ASSISTANTS_DOCS } from "@/components/auth/consent-form";
import { toast } from "@/components/ui/toast";

vi.mock("@/app/(app)/account/actions", () => ({
  revokeConnectedAppAction: vi.fn(),
}));
vi.mock("@/components/ui/toast", () => ({ toast: { add: vi.fn() } }));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));

const apps = [
  {
    clientId: "client-1",
    name: "Claude",
    connectedOn: "1 Dec 2026",
    lastUsedOn: "7 Dec 2026",
  },
  {
    clientId: "client-2",
    name: "Codex",
    connectedOn: "3 Dec 2026",
    lastUsedOn: null,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ConnectedApps", () => {
  test("lists each app with when it was connected and last used", () => {
    render(<ConnectedApps apps={apps} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Claude")).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent(
      "Connected 1 Dec 2026 · Last used 7 Dec 2026",
    );
    expect(within(rows[1]).getByText("Codex")).toBeInTheDocument();
    expect(rows[1]).toHaveTextContent("Connected 3 Dec 2026 · Not used yet");
  });

  test("truncates a long name, keeping the full text in `title`", () => {
    const name = "N".repeat(200);
    render(<ConnectedApps apps={[{ ...apps[0], name }]} />);

    const element = screen.getByText(name);
    expect(element).toHaveClass("min-w-0", "truncate");
    expect(element).toHaveAttribute("title", name);
  });

  test("offers a Revoke button per app, labelled with its name", () => {
    render(<ConnectedApps apps={apps} />);

    expect(
      screen.getByRole("button", { name: "Revoke Claude" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Revoke Codex" }),
    ).toBeInTheDocument();
  });

  test("confirms before revoking, then toasts the result", async () => {
    const user = userEvent.setup();
    vi.mocked(revokeConnectedAppAction).mockResolvedValue({
      status: "success",
      revokedName: "Codex",
    });
    render(<ConnectedApps apps={apps} />);

    await user.click(screen.getByRole("button", { name: "Revoke Codex" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Codex loses access");
    expect(revokeConnectedAppAction).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Revoke" }));

    await waitFor(() =>
      expect(toast.add).toHaveBeenCalledWith({
        type: "success",
        title: "Codex was revoked.",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
  });

  test("with no apps, says so and points to the guide", () => {
    render(<ConnectedApps apps={[]} />);

    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByText("No connected apps")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Connect an AI assistant" });
    expect(link).toHaveAttribute("href", AI_ASSISTANTS_DOCS);
    expect(link).toHaveAttribute("target", "_blank");
  });
});
