// A page left open across a deploy still asks for the old build's code chunks, which the host no longer serves, and
// the first tab that needs one ("Failed to fetch dynamically imported module") used to replace the whole page with
// "Something went wrong" (debug 2026-12-07, seen on the Exploder tab after a deploy). Vite announces each such failure
// as a "vite:preloadError" event; components/stale-build-reload.tsx answers it with one reload, which loads the new
// build on the same tab (the tab is in the address). Pure rule here, tested in stale-build.test.ts.

/** sessionStorage key holding when this tab last reloaded for a missing chunk. */
export const STALE_RELOAD_KEY = "pulse-desk-stale-reload-at";
/** No second reload inside this window, so a chunk that is missing for another reason cannot loop the page. */
export const STALE_RELOAD_GAP_MS = 60_000;

/** Whether to reload now, given when this tab last reloaded for a missing chunk (null or unreadable: never). */
export function shouldReloadForStaleChunk(now: number, lastAt: string | null): boolean {
  const last = lastAt == null ? NaN : Number(lastAt);
  return !Number.isFinite(last) || now - last > STALE_RELOAD_GAP_MS || last > now;
}
