// audit19 (audit18's ranked list, Edges 1): a breadcrumb of the exchanges' run (ledger.server.ts runBets) part by part.
//
// The 05:00Z bets lane of 2026-12-24 ran past the host's 300 s limit inside runBets: it stored the list at 05:09:03Z,
// checked the gaps at 05:09:15Z, sent its last shared-host request at 05:10:20Z and then nothing for about 170 s. runBets
// joins eleven parts and writes its note only at its end, so no stored row said which part was running. The lane guard
// (audit17) now leaves a step at the lane's deadline; with this trail the lane's note for a step it leaves names the part
// that was running and for how long, and the parts finished before it with their seconds.
//
// In memory only (no write, no request): the lane reads it in the same function, while the run it describes is still
// going. Pure apart from the module's one trail; the clock is passed in for tests.

export type PartMark = { part: string; startMs: number; ms: number | null };
export type PartTrail = { startMs: number; parts: PartMark[] };

let current: PartTrail | null = null;

/** Starts a new trail for one exchanges' run; the previous one is forgotten. */
export function startTrail(now = Date.now()): PartTrail {
  current = { startMs: now, parts: [] };
  return current;
}

/** The latest trail (null before any run in this process). */
export const latestTrail = (): PartTrail | null => current;

/** Runs one part of the exchanges' run, marking when it began and how long it took (also when it throws). */
export async function part<T>(trail: PartTrail, name: string, work: () => Promise<T>, clock: () => number = Date.now): Promise<T> {
  const mark: PartMark = { part: name, startMs: clock(), ms: null };
  trail.parts.push(mark);
  try {
    return await work();
  } finally {
    mark.ms = clock() - mark.startMs;
  }
}

const s = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)} s`;

/**
 * The trail in words, for the note of a run the lane left at its deadline: "running: outside marks for 170.4 s (from
 * 32.1 s); before it: refresh 21.0 s, question groups 0.3 s, ...". null without a trail. A part still running is named
 * first; when none is (the run was between parts or writing its note), "between parts" with the last one finished.
 */
export function trailWords(trail: PartTrail | null, now = Date.now()): string | null {
  if (!trail) return null;
  const open = trail.parts.filter((p) => p.ms == null);
  const done = trail.parts.filter((p) => p.ms != null);
  const doneWords = done.map((p) => `${p.part} ${s(p.ms as number)}`).join(", ");
  if (open.length) {
    const p = open[open.length - 1];
    return `running: ${p.part} for ${s(now - p.startMs)} (from ${s(p.startMs - trail.startMs)} into the run)${doneWords ? `; before it: ${doneWords}` : ""}`;
  }
  return done.length ? `between parts after ${done[done.length - 1].part}; done: ${doneWords}` : "no part started";
}

/** The finished parts as [name, seconds to 0.1], slowest first (kept with the run's note in kv 'bets-notes'). */
export const partSeconds = (trail: PartTrail): Array<[string, number]> =>
  trail.parts.filter((p) => p.ms != null).map((p): [string, number] => [p.part, Math.round((p.ms as number) / 100) / 10]).sort((a, b) => b[1] - a[1]);
