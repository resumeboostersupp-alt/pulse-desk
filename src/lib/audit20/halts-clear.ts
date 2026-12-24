// audit20 (owner 2026-12-24, "Yes to everything", through the integrator: clear www.nasdaqtrader.com's self-pause once).
// The halts reader (halts.server.ts) and the daily symbol files (symbol-master.server.ts) share one pause: `paused` in
// kv "halts-state", written on a refusal and "not asked again until the pause is cleared by hand". This is that hand,
// once: a plan of what a clear removes, pure, so the route prints it dry before anything is written, and the write
// removes exactly that pause and nothing else (lastTry, lastOk and the notes stay). The stop-on-refusal rule itself is
// unchanged: a new refusal after the clear writes `paused` again and holds both readers again.
//
// Once: the owner's yes is for one clear. When the log of clears (kv "halts-state:cleared") already holds an entry, the
// write is refused and names it; a second clear needs a new owner yes and a code change. The write also has to name the
// pause it clears (&since=, the stored pause's time to the minute), so a newer pause written between the dry run and the
// write is never cleared by mistake.

export const HALTS_STATE_KEY = "halts-state";
export const HALTS_CLEARED_KEY = `${HALTS_STATE_KEY}:cleared`;
export const HALTS_CLEAR_HOST = "www.nasdaqtrader.com";

export type HaltsPause = { status: number | null; at: string; why: string };
export type HaltsClearPlan = {
  host: string;
  /** The stored pause, or null when nothing is held. */
  paused: HaltsPause | null;
  /** Earlier clears from the log, newest last. */
  clearedBefore: Array<{ at: string; paused: unknown }>;
  /** Whether a write (dry=0) would clear it, and why not when it would not. */
  mayClear: boolean;
  why: string | null;
  text: string;
};

const asObject = (v: unknown): Record<string, unknown> | null => {
  let x = v;
  if (typeof x === "string") {
    try {
      x = JSON.parse(x);
    } catch {
      return null;
    }
  }
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
};

/** The stored pause read from kv halts-state's value (null when there is none or it is not the pause's shape). */
export function pauseOf(value: unknown): HaltsPause | null {
  const p = asObject(asObject(value)?.paused ?? null);
  if (!p || typeof p.at !== "string") return null;
  return { status: typeof p.status === "number" ? p.status : null, at: p.at, why: typeof p.why === "string" ? p.why : "no reason stored" };
}

/** The log of clears as stored (an array of entries); anything else is no clear. */
export function clearsOf(value: unknown): Array<{ at: string; paused: unknown }> {
  let x = value;
  if (typeof x === "string") {
    try {
      x = JSON.parse(x);
    } catch {
      return [];
    }
  }
  return Array.isArray(x) ? x.filter((e): e is { at: string; paused: unknown } => !!e && typeof e === "object" && typeof (e as { at?: unknown }).at === "string") : [];
}

/** What a clear would do. `since` is the pause's time the write names (to the minute, "2026-12-24T06:07"); null on a dry run. */
export function haltsClearPlan(state: unknown, log: unknown, since: string | null): HaltsClearPlan {
  const paused = pauseOf(state);
  const clearedBefore = clearsOf(log);
  const said = (p: HaltsPause) => `${HALTS_CLEAR_HOST} paused since ${p.at.slice(0, 16).replace("T", " ")} UTC (${p.why}${p.status ? `, status ${p.status}` : ""})`;
  let why: string | null = null;
  if (!paused) why = "nothing is held: the halts reader and the symbol files are not paused";
  else if (clearedBefore.length) why = `already cleared once, at ${clearedBefore[clearedBefore.length - 1].at.slice(0, 16).replace("T", " ")} UTC; a second clear needs a new owner yes`;
  else if (since != null && paused.at.slice(0, 16) !== since.slice(0, 16)) why = `the stored pause is from ${paused.at.slice(0, 16)}, not ${since.slice(0, 16)}: run the dry route again and name the pause it prints`;
  const mayClear = why == null;
  const text = !paused
    ? why!
    : mayClear
      ? `clears ${said(paused)}; both readers ask again at their next allowed run (the halts feed and the daily symbol files), and a new refusal pauses them again`
      : `held: ${said(paused)}; ${why}`;
  return { host: HALTS_CLEAR_HOST, paused, clearedBefore, mayClear, why, text };
}
