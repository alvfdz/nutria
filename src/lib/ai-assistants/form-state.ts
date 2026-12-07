/**
 * State the revoke action returns on every submit, consumed by
 * `useActionState` in the Revoke confirmation.
 */
export type ConnectedAppRevokeState = {
  /** Outcome of the last submit. */
  status: "idle" | "error" | "success";
  /** Message for a failure, shown above the dialog's actions. */
  formError?: string;
  /** Name echoed back on success so it can be announced. */
  revokedName?: string;
};

/** State a freshly opened Revoke confirmation starts from. */
export const initialConnectedAppRevokeState: ConnectedAppRevokeState = {
  status: "idle",
};
