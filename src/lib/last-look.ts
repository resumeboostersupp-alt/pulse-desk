// tabs28: when this browser last had Today open, so "What changed" can compare with that moment. Pure: the component
// (what-changed.tsx) keeps the two times in localStorage, in this browser only; the server is told the time with the
// request, to pick the stored snapshots to compare, and keeps nothing.
export const LOOK_KEY = "pulse-desk-last-look";
/** A new look starts when Today was last on screen more than an hour ago: a reload is the same look. */
export const LOOK_GAP_MS = 60 * 60_000;

/** `prev`: when the look before this one ended (null on a first visit). `seen`: when Today was last on screen. */
export type Look = { prev: number | null; seen: number };

const time = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null);

export function readLook(raw: string | null): Look | null {
  try {
    const v = raw ? (JSON.parse(raw) as { prev?: unknown; seen?: unknown }) : null;
    const seen = time(v?.seen);
    return seen == null ? null : { prev: time(v?.prev), seen };
  } catch {
    return null;
  }
}

/** The look to keep now that Today is on screen at `now`. A kept time in the future (a clock set back) is dropped. */
export function nextLook(kept: Look | null, now: number): Look {
  if (!kept || kept.seen > now) return { prev: null, seen: now };
  return now - kept.seen > LOOK_GAP_MS ? { prev: kept.seen, seen: now } : { prev: kept.prev, seen: now };
}
