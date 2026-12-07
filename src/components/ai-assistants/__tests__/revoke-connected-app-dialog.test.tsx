import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { revokeConnectedAppAction } from "@/app/(app)/account/actions";
import { RevokeConnectedAppDialog } from "@/components/ai-assistants/revoke-connected-app-dialog";
import { initialConnectedAppRevokeState } from "@/lib/ai-assistants/form-state";

vi.mock("@/app/(app)/account/actions", () => ({
  revokeConnectedAppAction: vi.fn(),
}));

const action = vi.mocked(revokeConnectedAppAction);

const claude = {
  clientId: "client-1",
  name: "Claude",
  connectedOn: "1 Dec 2026",
  lastUsedOn: "7 Dec 2026",
};

const renderDialog = () => {
  const onClose = vi.fn();
  const onRevoked = vi.fn();
  render(
    <RevokeConnectedAppDialog
      app={claude}
      onClose={onClose}
      onRevoked={onRevoked}
    />,
  );
  return { onClose, onRevoked };
};

beforeEach(() => {
  action.mockReset();
  action.mockImplementation(async () => initialConnectedAppRevokeState);
});

describe("RevokeConnectedAppDialog", () => {
  test("opts its portaled content into the design-system palette", () => {
    renderDialog();

    expect(screen.getByRole("alertdialog")).toHaveClass(
      "nutria-theme",
      "tabular-nums",
    );
  });

  test("names the app and says what revoking does", () => {
    renderDialog();

    const dialog = screen.getByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", { name: "Revoke connected app" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Claude loses access to your Nutria right away/),
    ).toBeInTheDocument();
  });

  test("posts the client id and name", async () => {
    const user = userEvent.setup();
    let submitted: FormData | undefined;
    action.mockImplementation(async (_state, formData) => {
      submitted = formData;
      return initialConnectedAppRevokeState;
    });

    const { onRevoked } = renderDialog();
    await user.click(screen.getByRole("button", { name: "Revoke" }));

    await waitFor(() => expect(action).toHaveBeenCalled());
    expect(submitted!.get("clientId")).toBe("client-1");
    expect(submitted!.get("name")).toBe("Claude");
    expect(onRevoked).not.toHaveBeenCalled();
  });

  test("reports the revocation and closes once the action succeeds", async () => {
    const user = userEvent.setup();
    action.mockImplementation(async () => ({
      status: "success",
      revokedName: "Claude",
    }));

    const { onClose, onRevoked } = renderDialog();
    await user.click(screen.getByRole("button", { name: "Revoke" }));

    await waitFor(() => expect(onRevoked).toHaveBeenCalledWith("Claude"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  test("cancelling revokes nothing", async () => {
    const user = userEvent.setup();
    const { onClose, onRevoked } = renderDialog();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(action).not.toHaveBeenCalled();
    expect(onRevoked).not.toHaveBeenCalled();
  });

  test("stays open with the message when the revocation fails", async () => {
    const user = userEvent.setup();
    action.mockImplementation(async () => ({
      status: "error",
      formError: "This app is no longer connected.",
    }));

    const { onClose, onRevoked } = renderDialog();
    await user.click(screen.getByRole("button", { name: "Revoke" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This app is no longer connected.",
    );
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onRevoked).not.toHaveBeenCalled();
  });
});
