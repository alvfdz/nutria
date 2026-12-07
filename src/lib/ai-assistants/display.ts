import { formatShortDate, toDateKey } from "@/lib/calendar/week";
import type { ConnectedApp } from "./types";

/** What the account page calls a Connected app that registered no name. */
export const UNNAMED_CONNECTED_APP = "Unnamed AI assistant";

/** A Connected app as the account page shows it, dates already spelled. */
export type ConnectedAppView = {
  /** The `client_id`; what Revoke sends. */
  clientId: string;
  /** Its registered name, or {@link UNNAMED_CONNECTED_APP}. */
  name: string;
  /** When the Owner approved it, e.g. `7 Dec 2026`. */
  connectedOn: string;
  /** When it was last used, e.g. `7 Dec 2026`, or `null` if never. */
  lastUsedOn: string | null;
};

/**
 * Prepares a Connected app for the account page. Dates are spelled on the
 * server, in its zone, like every other day in Nutria, so the browser's zone
 * can't shift them.
 *
 * @param app The Connected app, as the repository lists it.
 * @returns Its name and dates, ready to show.
 */
export function toConnectedAppView(app: ConnectedApp): ConnectedAppView {
  return {
    clientId: app.clientId,
    name: app.name?.trim() || UNNAMED_CONNECTED_APP,
    connectedOn: formatShortDate(toDateKey(app.connectedAt)),
    lastUsedOn: app.lastUsedAt
      ? formatShortDate(toDateKey(app.lastUsedAt))
      : null,
  };
}
