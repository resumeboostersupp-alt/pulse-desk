// Opens the Options tab at one stock's row, from another tab (the Under $10 page's "options busy" mark). The desk keeps
// the open tab in the address bar and re-reads it on popstate, so moving the address to ?tab=options and announcing it
// switches tabs without a prop through the desk. The symbol waits here until the Options tab's first table holding it
// takes it (it then filters to that row and scrolls to it). Browser only; a no-op on the server.

let focus: string | null = null;

/** Switch to the Options tab, focused on `symbol`. */
export function openOptionsRow(symbol: string): void {
  if (typeof window === "undefined") return;
  focus = symbol.trim().toUpperCase();
  const params = new URLSearchParams(window.location.search);
  params.set("tab", "options");
  for (const k of ["s", "k", "sym", "n"]) params.delete(k);
  window.history.pushState(null, "", `${window.location.pathname}?${params.toString()}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}

/** The waiting symbol when it is among `symbols` (it is then cleared), else null. */
export function takeOptionsFocus(symbols: readonly string[]): string | null {
  if (!focus || !symbols.includes(focus)) return null;
  const f = focus;
  focus = null;
  return f;
}
