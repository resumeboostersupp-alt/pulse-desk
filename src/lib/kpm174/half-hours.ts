// kpm174 (register 2026-12-31-kpm174-half-hours-without-kalshi): which half hours passed without a read of Kalshi's list, and why; and the
// rules of the two late reads. Pure: rows in, words out. A half hour is judged once 20 of its minutes have passed.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { LANE_MS, laneWindowOpen } from "../jobs/lanes.ts";
import type { LoggedRefusal } from "../exchange-queue.ts";

const MIN = 60_000;
export const HALF_HOUR = 30 * MIN;
export const HALF = {
  /** Minutes of a half hour after which its reads are over: the lanes start in its first 13 and run 270 s. */
  judgedAfterMin: 20,
  /** The health row turns amber at this many in a row (the entry's limit). */
  amberInARow: 2,
  /** Requests by name of one late read, and names in each: the regular gap check's own two. */
  requests: 2,
  perRequest: 100,
  /** A question closing sooner than this is over before anyone reads the price. */
  leastMin: 10,
  /** The late read is over this long before the run's own end. */
  spareMs: 20_000,
} as const;

/**
 * The exchanges' run as its note begins: how many pages of Kalshi's list were stored, whether an exchange refused, and whether the regular
 * check says that it did not ask Kalshi because of a refusal. null for another note.
 */
export function readNote(note: string | null | undefined): { pages: number; refused: boolean; notAsked: boolean } | null {
  const s = String(note ?? ""), stored = /\bbets stored \d+ Kalshi \((\d+) pages?\b/.exec(s), none = /\bbets: nothing read\b/.test(s);
  if (!stored && !none) return null;
  const part = s.slice(stored ? stored.index : s.indexOf("bets: nothing read")).split(" · ")[0];
  return { pages: stored ? Number(stored[1]) : 0, refused: /an exchange refused/.test(part), notAsked: /\bgaps not checked: [^·]*Kalshi[^·]*refused/.test(s) };
}

export const CAUSES = ["refusal before the run", "refusal during the run", "refusal, its time not kept", "not started", "time ran out", "other"] as const;
export type Cause = (typeof CAUSES)[number];
export type HalfHour = { slot: string; how: "read" | "read by name" | "without a read" | "not known"; cause: Cause | null };
/** `end`: when the note was written. `began`: when the exchanges' lane began, when that is kept. */
export type RunRow = { end: number; note: string };
export type LaneRow = { slot: number; began: number; status: string; note: string };
export type LateRow = { slot: number; prices: number };

/** The lane's own summary, when its exchanges' step was the one cut short (run-lane.server.ts, lane-verdict.ts). */
const OUT_OF_TIME = /(?:left running at the deadline|skipped[^:;]*): [^;]*\bbets\b/;
const slotOf = (t: number) => Math.floor(t / HALF_HOUR) * HALF_HOUR;
/** Every finished half hour in [from, now), oldest first. */
export function halfHours(x: { runs: readonly RunRow[]; lanes: readonly LaneRow[]; late: readonly LateRow[]; refusals: readonly Pick<LoggedRefusal, "at">[] }, from: number, now: number): HalfHour[] {
  const runs = new Map<number, RunRow[]>(), lanes = new Map(x.lanes.map((l) => [l.slot, l])), late = new Map(x.late.map((l) => [l.slot, l.prices]));
  for (const r of x.runs) { const s = slotOf(r.end), had = runs.get(s); if (had) had.push(r); else runs.set(s, [r]); }
  const said = x.refusals.map((r) => Date.parse(r.at)).filter(Number.isFinite).sort((a, b) => a - b);
  const out: HalfHour[] = [];
  for (let s = Math.ceil(from / HALF_HOUR) * HALF_HOUR; s + HALF.judgedAfterMin * MIN <= now; s += HALF_HOUR) {
    const mine = (runs.get(s) ?? []).map((r) => ({ ...r, read: readNote(r.note) })), lane = lanes.get(s), slot = new Date(s).toISOString();
    if (mine.some((r) => r.read && r.read.pages > 0)) { out.push({ slot, how: "read", cause: null }); continue; }
    if ((late.get(s) ?? 0) > 0) { out.push({ slot, how: "read by name", cause: null }); continue; }
    const no = (cause: Cause) => out.push({ slot, how: "without a read", cause });
    const refused = mine.find((r) => r.read?.refused);
    if (refused) {
      // The newest refusal kept before the note was written, if its pause of 15 minutes can have touched the run.
      const at = said.filter((t) => t <= refused.end && refused.end - t < 20 * MIN).at(-1);
      no(at == null ? "refusal, its time not kept" : at < (lane?.began ?? s + 8 * MIN) ? "refusal before the run" : "refusal during the run");
    } else if (!mine.length && !lane) no("not started");
    // Before kpm174 a run left at its deadline kept no word of what it had read: its trail says only that the read was over.
    else if (mine.some((r) => /\b(?:before it|done): refresh /.test(r.note))) out.push({ slot, how: "not known", cause: null });
    else if (mine.some((r) => /out of time|too little time/.test(r.note)) || OUT_OF_TIME.test(lane?.note ?? "")) no("time ran out");
    else no("other");
  }
  return out;
}

export type Tally = { halfHours: number; read: number; readByName: number; without: number; notKnown: number; byCause: Record<Cause, number>; longestInARow: number };
export function tally(list: readonly HalfHour[]): Tally {
  const byCause = Object.fromEntries(CAUSES.map((c) => [c, 0])) as Record<Cause, number>;
  let row = 0, longest = 0;
  for (const h of list) {
    if (h.cause) byCause[h.cause] += 1;
    row = h.how === "without a read" ? row + 1 : 0;
    longest = Math.max(longest, row);
  }
  const n = (how: HalfHour["how"]) => list.filter((h) => h.how === how).length;
  return { halfHours: list.length, read: n("read"), readByName: n("read by name"), without: n("without a read"), notKnown: n("not known"), byCause, longestInARow: longest };
}

/** The health row: amber when the last two finished half hours in a row had no read. */
export function halfHourSays(list: readonly HalfHour[]): { ok: boolean; text: string } {
  if (!list.length) return { ok: true, text: "Kalshi's prices every half hour: no finished half hour to judge yet." };
  let row = 0;
  for (let i = list.length - 1; i >= 0 && list[i].how === "without a read"; i -= 1) row += 1;
  const t = tally(list), last = list[list.length - 1];
  const all = `read in ${t.read + t.readByName} of the last ${t.halfHours} half hours`;
  return row >= HALF.amberInARow
    ? { ok: false, text: `Kalshi's prices every half hour: none for the last ${row} half hours in a row (limit ${HALF.amberInARow}); the last one: ${last.cause}. ${all[0].toUpperCase()}${all.slice(1)}.` }
    : { ok: true, text: `Kalshi's prices every half hour: ${all}${row ? `; not in the last one (${last.cause})` : ""}.` };
}

// ------------------------------------------------------------------ the late read

export type LateFacts = {
  /** When the call came. */
  now: number;
  start: boolean; pause: boolean;
  /** The exchanges' lane in this half hour: null when no run of it began. */
  lane: { status: string } | null;
  /** What the exchanges' step says of its list and of the regular check, kept as soon as both are done; null when it is not there (yet). */
  bets: string | null;
  /** The newest kept refusal, so a half hour without one is not waited for. */
  refusedAt: number | null;
  /** The end of the pause Kalshi's last refusal began; null when none is running. */
  until: number | null;
  /** That refusal was a request limit, not a block or a challenge. null: not kept. */
  limit: boolean | null;
};
export type LatePlan = { do: "lane" } | { do: "names"; at: number } | { do: "wait"; why: string } | { do: "nothing"; why: string };
/** What the one late call of a half hour may do. */
export function latePlan(f: LateFacts): LatePlan {
  const no = (why: string): LatePlan => ({ do: "nothing", why });
  if (!laneWindowOpen(new Date(f.now))) return no("outside the lanes' window");
  if (!f.start && !f.pause) return no("switched off");
  if (!f.lane) return f.start ? { do: "lane" } : no("no run of the exchanges' lane began, and the late start is switched off");
  if (!f.pause) return no("the exchanges' lane has run");
  const read = readNote(f.bets);
  // The lane usually runs to about minute 13: the call waits for the two parts that matter, but only when Kalshi has refused of late.
  if (!read && f.lane.status === "claimed") return f.refusedAt != null && f.now - f.refusedAt < HALF_HOUR ? { do: "wait", why: "the exchanges' step is still reading" } : no("the exchanges' lane is running and Kalshi has not refused of late");
  if (!read) return no("the exchanges' step left no note of a read");
  if (read.pages > 0 || !read.refused) return no("the half hour's own read was not stopped by a refusal");
  if (!read.notAsked) return no("the regular check does not say that it left Kalshi alone: the allowance may be used");
  if (f.limit !== true) return no("the last refusal was not a plain request limit, or was not kept");
  const at = Math.max(f.now, f.until ?? f.now), last = f.now + LANE_MS - HALF.spareMs;
  if (at > last) return no(`Kalshi's pause ends at ${new Date(at).toISOString().slice(11, 19)} UTC, after this run must be over (${new Date(last).toISOString().slice(11, 19)})`);
  return { do: "names", at };
}

/** The names of one late read: our coin questions first, then those that close soonest. Never more than two requests hold. */
export function lateNames(coins: readonly string[], soon: readonly string[]): string[][] {
  const all = [...new Set([...coins, ...soon])].filter((id) => /^[A-Za-z0-9._-]{1,80}$/.test(id)).slice(0, HALF.requests * HALF.perRequest), out: string[][] = [];
  for (let i = 0; i < all.length; i += HALF.perRequest) out.push(all.slice(i, i + HALF.perRequest));
  return out;
}
