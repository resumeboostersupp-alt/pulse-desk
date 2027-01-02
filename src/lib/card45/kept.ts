// card45: the device's own memory for the line (line.ts says what is in it). Every other open tab hears of a change. Nothing leaves the device.
import { KEPT_EVENT, KEPT_KEY, readKept, type Kept } from "./line.ts";

/** Used where the browser keeps nothing: then it lasts as long as the page. */
let here: string | null = null;
export const keptNow = (): Kept => { let raw = here; try { raw = window.localStorage.getItem(KEPT_KEY) ?? here; } catch { /* a private window */ } return readKept(raw, Date.now()); };
export function keep(change: (k: Kept) => Kept): void {
  here = JSON.stringify(change(keptNow()));
  try { window.localStorage.setItem(KEPT_KEY, here); } catch { /* not kept past this visit */ }
  window.dispatchEvent(new Event(KEPT_EVENT));
}
export function onKept(fn: () => void): () => void {
  const other = (e: StorageEvent) => { if (e.key === KEPT_KEY || e.key === null) { here = null; fn(); } };
  window.addEventListener(KEPT_EVENT, fn);
  window.addEventListener("storage", other);
  return () => { window.removeEventListener(KEPT_EVENT, fn); window.removeEventListener("storage", other); };
}
