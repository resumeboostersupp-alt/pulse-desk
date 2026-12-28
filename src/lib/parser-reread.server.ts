// e2e14: when a kept copy made by an older version of its parser (parser-versions.ts) is read again before its refresh time.
// The asking stays inside what each host already gets:
//   - a copy the collector keeps warm: only by the collector's warm step, one job a lane each run (feed-warm.server.ts), so
//     a deploy that changes twenty parsers sends nothing itself and the re-reads spread over the runs that follow;
//   - any other copy: the next time its own reader is asked for it, as if it had run out;
//   - never within half an hour of its last read, one early try a copy, and every pause, quota and pacing rule still applies.
import { AsyncLocalStorage } from "node:async_hooks";
import { ruleFor } from "./feed-classes.ts";
import { NO_EARLY_READ, olderParser, parserVersion } from "./parser-versions.ts";

/** A copy younger than this is not read again for its parser. */
export const REREAD_GAP_MS = 30 * 60_000;
const DAY = 86400_000;
const turn = new AsyncLocalStorage<true>();
/** Runs the one warm job whose older copies may be read again now. */
export const rereadOlderParsers = <R>(fn: () => R): R => turn.run(true, fn);

export type ParsedCopy = { pv?: unknown; at?: unknown; triedAt?: unknown; pausedAt?: unknown };

/** Whether an older parser made this copy and an early read of it is allowed at all (whoever asks). */
export function rereadable(key: string, copy: ParsedCopy | null | undefined, now: number, version: number = parserVersion(key)): boolean {
  if (!copy || !olderParser(key, copy, version) || NO_EARLY_READ.has(key)) return false;
  const at = Number(copy.at);
  if (!(at > 0) || now - at < REREAD_GAP_MS) return false;
  // One early try: a read that failed since the last good one leaves the copy to its own refresh time.
  if (Number(copy.triedAt) > at) return false;
  return !(Number(copy.pausedAt) > 0 && now - Number(copy.pausedAt) < DAY);
}

/** Whether a loader asked for `key` now should read it again for its parser. */
export function rereadDue(key: string, copy: ParsedCopy | null | undefined, now: number, version?: number): boolean {
  return rereadable(key, copy, now, version) && (turn.getStore() === true || ruleFor(key)?.cls !== "warmed");
}
