// audit33: every day the register names, and who acts on it. algo11/judges.ts holds the entries that give a pass or a fail;
// this file holds what that list cannot: a reading that somebody has to start, a described record with a day of its own, and
// an entry that only repeats another entry's day. dated.test.ts fails for a NEW entry that names a day and is in none of
// these places. It never fails because a day went by: a passed day is shown on the Data status page (passedDays below).
// Pure: no store, no clock, no result of any test.
import { looksOf, type Entry, type Look } from "../algo10/calendar.ts";

export type Reading = {
  id: string; /** the first day it may be read */ from: string; /** its last day, where the entry names one */ to?: string;
  /** what to call: a path on the site ("/api/...") or a script ("scripts/..."); null when nothing in the code can do it */ call: string | null;
  /** the first day no open test holds its contracts any more, where that is later than `from`: it is not late before then */ heldUntil?: string;
  how: string; /** the note that holds the answer, once read */ written?: string;
};
const j = "/api/jobs?mode=", b14 = "/api/bets14?mode=";
/** Readings nothing starts by itself. A person calls them on or after `from`, then writes the answer down and names the note. */
export const READINGS: readonly Reading[] = [
  { id: "2026-12-22-outside3-combination", from: "2026-12-31", call: `${j}outside-history-rest`, how: "Look first, then the same with &go=1, once. After the history has judged itself.", written: "research/audit34/audit.md" },
  { id: "2026-12-22-outside2-view-history-age-split", from: "2026-12-31", call: `${j}outside-history-rest`, how: "The same call answers both.", written: "research/audit34/audit.md" },
  { id: "2026-12-25-e2e6-futures-rolls-kept-joined", from: "2027-01-08", call: "/api/collect?only=audit1&family=e2e9&step=kept-joins", how: "Was a gasoline contract change kept by 8 January?" },
  { id: "2026-12-26-e2e9-futures-tab-kept-rolls-direction", from: "2027-01-08", call: "/api/collect?only=audit1&family=e2e9&step=kept-joins", how: "Was a kept contract change laid on a row by 8 January?" },
  { id: "2026-12-25-models4-props-current-record-read", from: "2027-01-12", to: "2027-02-15", heldUntil: "2028-02-17", call: `${j}models4-props-read`, how: "Counts from its first day. The scoring (&go=1, once) refuses while an open test holds the contracts; that ends after its last day." },
  { id: "2026-12-31-algo34-price-after-buy-counts", from: "2027-01-14", to: "2027-02-28", call: `${j}price-after-buy-counts`, how: "Its counts say for which kinds a test may be built." },
  { id: "2026-12-25-models4-weather-obs-trail-read", from: "2027-01-20", to: "2027-02-15", heldUntil: "2028-01-09", call: `${j}models4-weather-read`, how: "Without &go=1 it answers the first part (are the readings on the rows?) from its first day. The second part (&go=1, once) refuses while an open test holds the contracts; that ends after its last day." },
  { id: "2026-12-25-e2e4-squeeze-chart-by-session", from: "2027-02-15", call: "/api/collect?only=audit1&family=e2e4&step=sessions-read", how: "Read once at 20 written sessions, or on this day with fewer." },
  { id: "2026-12-25-e2e6-squeeze-rvol2-by-session", from: "2027-02-15", call: "/api/collect?only=audit1&family=e2e4&step=sessions-read", how: "Read with the squeeze chart reading." },
  { id: "2026-12-26-sig14-sessions-read-v1-stocks", from: "2027-02-15", call: "/api/collect?only=audit1&family=e2e4&step=sessions-read", how: "The same reading, on the stocks the first version scored." },
  { id: "2026-12-02-props-model-gate", from: "2027-02-16", call: `${j}props-gate-decide`, how: "Look first, then the same with &go=1, once. Then scripts/backtest-props-gate.mjs --decision <saved answer>." },
  { id: "2026-12-30-kpm151-where-buys-go-wrong", from: "2027-02-17", heldUntil: "2028-01-01", call: `${j}buys-map`, how: "Counts a kind at a time. &go=1 reads the kinds that are free, each once: none before 2028, because other open tests hold the same contracts." },
  { id: "2026-12-26-e2e9-roll-clean-roll-day-raw-step", from: "2027-02-26", call: "/api/collect?only=audit1&family=e2e9&step=kept-joins", how: "Does every kept contract change have its marked row?" },
  { id: "2026-12-06-h10-gap-sightings", from: "2027-03-06", call: "/api/collect?only=audit23&step=rules", how: `One reading, by rule; ${b14}e2e7-spells gives the joined spells.` },
  { id: "2026-12-22-outside1-ladder-forward", from: "2027-03-22", call: "/api/jobs?outside1=forward", how: "Its judge runs only when called." },
  { id: "2026-12-22-outside3-disagreement", from: "2027-03-22", call: "/api/jobs?outside3=record", how: "Its judge runs only when called." },
  { id: "2026-12-23-weak1-stance-fast-entry-forward", from: "2027-06-30", call: `${b14}fast-entry&part=forward`, how: "Scored once, when called." },
  { id: "2026-12-23-weak2-stance-maker-entry-forward", from: "2027-06-30", call: `${b14}maker-entry&part=forward`, how: "Scored once, when called." },
  { id: "2026-12-31-earn12-weak-controls-ws2", from: "2027-04-15", to: "2027-06-30", call: "/api/jobs?signs=lot&sign=picked", how: "Part two: sentences picked from whole reports, 150 by lot, two blind readers, once. Needs report-said on; under 100 by its last day: too few to tell." },
  { id: "2026-12-31-earn13-who-names-whom", from: "2027-04-15", to: "2027-06-30", call: "/api/jobs?numbers=names-kept&lot=1", how: "Part two: sentences that name another company, kept from whole reports, 300 by lot, two blind readers, once. Needs report-names on; under 200 by its last day: too few to tell. Part one is read: nothing passed (research/earn/round14.md)." },
  { id: "2026-12-22-ratings5-insider-cluster-forward", from: "2027-12-31", call: `${j}ratings6-insider-grade`, how: "Sooner once 150 clusters are graded. Its judge runs only when called." },
  { id: "2026-12-29-sig23-coins-page-reading-record", from: "2027-12-31", call: `${j}sig23-describe`, how: "Described at each year's end." },
  { id: "2026-12-29-sig23-commodities-page-reading-record", from: "2027-12-31", call: `${j}sig23-describe`, how: "Described at each year's end." },
  { id: "2026-12-29-sig23-currencies-page-reading-record", from: "2027-12-31", call: `${j}sig23-describe`, how: "Described at each year's end." },
  { id: "2026-12-22-ratings6-lag-short-forward", from: "2029-12-31", call: `${j}ratings6-lag-short-grade`, how: "Sooner once 24 lists are graded. Its judge runs only when called." },
];

/** Entries that name a day which is not theirs to be read on, by reason. */
export const NOT_THEIR_DAY: ReadonlyArray<readonly [why: string, ids: readonly string[]]> = [
  ["The day its rows, its code or its first list begins, not a day it is read on.", ["2026-12-07-sports-exchange-favourites-forward", "2026-12-21-ratings2-scan-stock-label-closes", "2026-12-23-bets14-stance-model-key-amendment", "2026-12-25-sig13-blank-check-trust-band", "2026-12-29-tests2-strict-buy-written-on-time"]],
  ["The day a stopped source or an old row drops out of a moving window, or a fallback that was not needed.", ["2026-12-22-sentiment5-inputs-fresh-and-matched", "2026-12-22-sentiment7-no-lean-and-v3", "2026-12-22-sentiment7-corpus-pool-widened"]],
  ["An example, a forecast or a count that ends on that day; nothing is read then.", ["2026-12-14-catalysts5-explosion-precursors-history", "2026-12-21-formulas1-cboe-sessions-calendar", "2026-12-25-src4-props-gate-archive-amendment", "2026-12-28-bp13-buy-gate-map-read", "2026-12-29-algo22-catalysts-calendar-rows"]],
  ["The day of another test, which has a judge of its own.", ["2026-12-14-m9-live-vs-history-read", "2026-12-28-algo7-weather-family-one-count", "2026-12-30-earn5-filings-forward-judge-rows"]],
  ["The day the running tests it names begin. Their own judges read them, and the code itself lets nothing new in from that day (kpm185/spreads.server.ts).", ["2026-12-31-kpm185-polymarket-spreads-counted", "2026-12-31-kpm187-four-hockey-clubs-read"]],
  ["Read already; the day is the end of the rows it read, or the day they were written.", ["2026-12-24-sig8-first-one-class-records-read", "2026-12-27-algo4-clv-censoring-read", "2026-12-27-algo4-conformal-intervals-read", "2026-12-28-algo5-stock-records-watch-read"]],
];

/** Fields that look back, or say what stays as it was. */
const ASIDE = new Set(["id", "registered", "entered", "why", "whyNew", "costs", "source", "testLedger", "unchanged", "defect", "planItem", "seenBefore", "nothingWasRead", "barNote", "display"]);
const ACTS = /\b(judged?|read|scored?|graded?|decided?|described|run|runs|verdict|too few|void|by)\b/i;
const registeredOf = (e: Entry) => (/^20\d\d-\d\d-\d\d/.exec(String(e.registered ?? "")) ?? /^20\d\d-\d\d-\d\d/.exec(e.id) ?? [""])[0];

/**
 * The days after its own that an entry says something is read, judged or due on, without those of an entry it names (a
 * change to a running test repeats that test's day) and without a day the calendar already reads as its look.
 */
export function ownDays(e: Entry, lookDays: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const after = registeredOf(e), whole = JSON.stringify(e);
  const others = new Set([...whole.matchAll(/20\d\d-\d\d-\d\d-[a-z][a-z0-9-]*[a-z0-9]/g)].map((m) => m[0]).filter((id) => id !== e.id).flatMap((id) => [...(lookDays.get(id) ?? [])]));
  const out = new Set<string>();
  for (const [field, v] of Object.entries(e)) {
    if (ASIDE.has(field) || v == null) continue;
    for (const part of (typeof v === "string" ? v : JSON.stringify(v)).split(/[.;]\s+/)) {
      if (!ACTS.test(part)) continue;
      for (const m of part.matchAll(/\b20\d\d-\d\d-\d\d(?!-[a-z]|\d)/g)) if (m[0] > after && !others.has(m[0])) out.add(m[0]);
    }
  }
  return [...out].sort();
}
/** The look days of every entry, for ownDays. A reading's day counts too: its amendments repeat it. */
export function lookDaysOf(entries: readonly Entry[]): Map<string, Set<string>> {
  const out = new Map(entries.map((e) => [e.id, new Set(looksOf(e).map((l) => l.date))]));
  for (const r of READINGS) for (const d of [r.from, r.to]) if (d) out.get(r.id)?.add(d);
  return out;
}

/** Days after its date before an unanswered test is named: the night reads it, a person writes it down. */
export const GRACE_DAYS = 7;
export type Passed = { id: string; day: string; why: string };
const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The tests whose day went by a week or more ago without an answer in the ledger. `open`: no verdict yet. `looksWritten`:
 * how many looks of a test read several times are written down. `kept`: an answer is stored and waits to be written down.
 */
export function passedDays(entries: readonly Entry[], today: string, open: (id: string) => boolean, looksWritten: (id: string) => number, kept: (id: string, look: number) => boolean, readings: readonly Reading[] = READINGS): Passed[] {
  const out: Passed[] = [], mine = new Map(readings.map((r) => [r.id, r]));
  const late = (day: string) => plus(day, GRACE_DAYS) <= today;
  for (const e of entries) {
    const r = mine.get(e.id);
    if (r) {
      // A described record has no verdict, so only its note ends it; a judged one ends with its verdict too.
      if (!r.written && late(r.heldUntil && r.heldUntil > r.from ? r.heldUntil : r.from) && (open(e.id) || !isJudged(e))) out.push({ id: e.id, day: r.from, why: r.call ? `waits for a call: ${r.call}` : "nothing in the code reads it" });
      continue;
    }
    if (!open(e.id)) continue;
    const done = looksWritten(e.id), next: Look | undefined = looksOf(e).find((l) => l.look > done);
    if (next && late(next.date)) out.push({ id: e.id, day: next.date, why: kept(e.id, next.look) ? "its answer is stored and waits to be written down" : "no answer is stored" });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id < b.id ? -1 : 1));
}
const isJudged = (e: Entry) => typeof e.passRule === "string" && !/^\s*none/i.test(e.passRule);

export const DAYS_KEY = "test-days";
/** For the Data status page: the tests named by the last daily check. */
export const DAYS_ALARM_SQL = `select count(*)::int as bad, string_agg((x->>'id') || ' (' || (x->>'day') || ': ' || (x->>'why') || ')', ', ' order by x->>'day', x->>'id') as which
  from kv, lateral jsonb_array_elements(value->'passed') as x where key = '${DAYS_KEY}'`;
