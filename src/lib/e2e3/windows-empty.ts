// e2e3 (e2e2's ranked item 5): Today's "Open buying windows" card when it lists none. A run whose Yahoo closes were
// refused or could not be read stored no window and said why only in its notes, so the card read "No tested signal has
// an open window right now", as if the signals had been read and none was open. Pure.

/** A stored note that says the closes behind the windows were not all read this run (buying-windows.server.ts closesFor). */
export const READ_FAILURE = /refus|could not be read|not read|have no daily closes/i;

export function windowsEmptyText(store: { notes?: readonly string[] | null } | null | undefined): string {
  const failed = (store?.notes ?? []).filter((n) => READ_FAILURE.test(n));
  if (!failed.length) return "No tested signal has an open window right now.";
  return `No open window was found, but this run's closes were not all read (${failed.slice(0, 2).join("; ")}), so a window may be missing.`;
}
