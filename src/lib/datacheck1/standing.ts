// datacheck1 part b (owner 2026-12-22: "make sure all of our data doesn't have any bugs and is showing in real time and
// all tables and charts are correct"): the standing check. Every half hour, inside the database window, the site
// recomputes a rotating sample of its tables from the stored rows they are made of, by the independent code the audits
// already use (audit1's row checks and formulas, the Screener audit, the pairs read), and checks the stored page answers'
// ages against their own refresh times. Each check's disagreement count is kept with the last count it had, so
// /api/health can tell a NEW disagreement (red: a table just broke) from a standing, already reported one (amber), and a
// check that has stopped running (amber past two hours, red past six). Pure: standing.server.ts runs the reads.

/** Every check the rotation runs, in order. "answers" (page copies' ages) is cheap and runs every time. */
export const STANDING_CHECKS = ["formulas", "prices", "bets", "screener", "pairs", "listings", "dividends"] as const;
export type StandingCheckId = (typeof STANDING_CHECKS)[number] | "answers";
/** How many rotating checks one half hour runs, beside "answers". */
export const PER_SLOT = 2;
export const SLOT_MS = 30 * 60_000;
export const STANDING_KEY = "datacheck1:standing";
/** A stored run older than this is amber (the check has stopped); older than STALE_RED_MS, red. */
export const STALE_AMBER_MS = 2 * 3600_000;
export const STALE_RED_MS = 6 * 3600_000;

/** The checks a half hour runs: "answers" and PER_SLOT of the rotation, so every check runs at least every 2 hours. */
export function checksFor(now: number): StandingCheckId[] {
  const slot = Math.floor(now / SLOT_MS);
  const n = STANDING_CHECKS.length;
  const out: StandingCheckId[] = ["answers"];
  for (let i = 0; i < PER_SLOT; i++) out.push(STANDING_CHECKS[(slot * PER_SLOT + i) % n]);
  return out;
}

/** One sub-check's figures: how many rows were compared and how many disagreed, with a few of them. */
export type SubResult = { id: string; text: string; checked: number; bad: number; examples: unknown[] };
export type CheckRun = { id: StandingCheckId; at: string; ms: number; parts: SubResult[]; error?: string };
/** Per sub-check: the newest count, the count before it, and when each was read. */
export type Tally = { bad: number; checked: number; at: string; prevBad: number | null; prevAt: string | null; check: StandingCheckId; text: string; examples: unknown[] };
export type Standing = { v: 1; at: string; ran: StandingCheckId[]; errors: Array<{ id: StandingCheckId; error: string }>; tallies: Record<string, Tally> };

/** Folds this run into the stored tallies: a sub-check keeps its last count as prevBad; ones not run this time stay as they were. */
export function foldRuns(prev: Standing | null, runs: readonly CheckRun[], now: number): Standing {
  const tallies: Record<string, Tally> = { ...(prev?.tallies ?? {}) };
  for (const run of runs) {
    for (const p of run.parts) {
      const key = `${run.id}:${p.id}`;
      const was = tallies[key];
      tallies[key] = { bad: p.bad, checked: p.checked, at: run.at, prevBad: was ? was.bad : null, prevAt: was ? was.at : null, check: run.id, text: p.text, examples: p.examples.slice(0, 3) };
    }
  }
  return { v: 1, at: new Date(now).toISOString(), ran: runs.map((r) => r.id), errors: runs.filter((r) => r.error).map((r) => ({ id: r.id, error: String(r.error).slice(0, 200) })), tallies };
}

export type Level = "green" | "amber" | "red";
export type StandingItem = { id: string; level: Level; text: string };
export type StandingVerdict = { level: Level; text: string; at: string | null; ageMin: number | null; items: StandingItem[] };

/**
 * /api/health's block. Red: a sub-check whose disagreements rose since its last run (a table just went wrong), or the
 * check not run for six hours. Amber: disagreements that stand (already there last time, so already in an audit), a
 * check that errored, or no run for two hours. Green: every table sampled agreed with its rows.
 */
export function judgeStanding(s: Standing | null, now: number): StandingVerdict {
  if (!s || typeof s.at !== "string") return { level: "amber", text: "The standing data check has not run yet (it runs each half hour in the database window).", at: null, ageMin: null, items: [] };
  const age = now - Date.parse(s.at);
  const ageMin = Number.isFinite(age) ? Math.round(age / 60_000) : null;
  const items: StandingItem[] = [];
  for (const [key, t] of Object.entries(s.tallies ?? {})) {
    if (!(t.bad > 0)) continue;
    const rose = t.prevBad != null && t.bad > t.prevBad;
    const first = t.prevBad == null;
    items.push({ id: key, level: rose ? "red" : "amber", text: `${t.text}: ${t.bad.toLocaleString("en-US")} of ${t.checked.toLocaleString("en-US")} disagree with their stored rows${rose ? ` (was ${t.prevBad} at ${String(t.prevAt).slice(11, 16)} UTC: new)` : first ? " (first reading)" : " (unchanged since the last reading)"}, read ${t.at.slice(11, 16)} UTC.` });
  }
  for (const e of s.errors ?? []) items.push({ id: `${e.id}:error`, level: "amber", text: `The ${e.id} check could not run: ${e.error}` });
  if (ageMin != null && age > STALE_AMBER_MS) items.push({ id: "standing-age", level: age > STALE_RED_MS ? "red" : "amber", text: `The standing data check last ran ${Math.round(age / 3600_000)} hours ago; it should run every half hour.` });
  const level: Level = items.some((i) => i.level === "red") ? "red" : items.length ? "amber" : "green";
  const sampled = Object.values(s.tallies ?? {}).reduce((a, t) => a + (t.checked || 0), 0);
  const text = level === "green"
    ? `Every table the standing check samples agreed with its stored rows (${sampled.toLocaleString("en-US")} rows compared; last run ${ageMin} min ago).`
    : `${items.filter((i) => i.level === "red").length} new and ${items.filter((i) => i.level === "amber").length} standing disagreements or gaps in the standing data check (last run ${ageMin} min ago).`;
  return { level, text, at: s.at, ageMin, items: items.sort((a, b) => (a.level === b.level ? a.id.localeCompare(b.id) : a.level === "red" ? -1 : 1)) };
}

/** A kept page answer (stored-answer.server.ts): late when older than twice its own refresh age. Pure. */
export function answerAges(rows: ReadonlyArray<{ key: string; at: number | null; refreshMs: number | null }>, now: number): SubResult {
  const late = rows.filter((r) => r.at != null && r.refreshMs != null && r.refreshMs > 0 && now - r.at > 2 * Math.max(r.refreshMs, 30 * 60_000));
  return {
    id: "page-answer-age",
    text: "Stored page answers (weather, economy, props, records, Congress…) older than twice their own refresh time (at least an hour: the collector warms them each half hour)",
    checked: rows.length,
    bad: late.length,
    examples: late.slice(0, 5).map((r) => ({ key: r.key, ageMin: Math.round((now - (r.at as number)) / 60_000), refreshMin: Math.round((r.refreshMs as number) / 60_000) })),
  };
}
