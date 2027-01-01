// kpm196 (register 2027-01-01-kpm196-outside-view-v3-forward): version 3 of the outside view, made each half hour after version 2's from
// what is already stored, and written down once a day. NO OUTSIDE HOST, no ending of a bet before its judge's day. Version 2's list, the
// additions beside it, its record and its judge neither read nor wait for anything here. Nothing is made, kept or shown while its switch
// is off; the page shows it from the later of its day and the switch.
import { shownOrder } from "../best-bets-shown.ts";
import type { Sql } from "../db.ts";
import type { BestBet, BestBetsPart, LockIn, PairIn } from "../best-bets.ts";
import { outsideView, type OutsideView } from "../bet-outside/outside-view.ts";
import { sortOf } from "../audit34/held.ts";
import { newestRows, PREDICTIT_KEY, refKey, type LiveRef, type Newest, type PredictItFields } from "../kpm156/newest.ts";
import { readSwitch } from "../kpm156/reading.server.ts";
import { differs, shownView2, sourceB, statusLine, type Differs } from "../kpm156/view2.server.ts";
import type { Added } from "../kpm164/one-row.ts";
import type { ViewNow } from "../kpm173/spare.ts";
import { joinView, rangedRows, V3_ID, type JoinedView, type Known, type Range } from "./range.ts";
import { endsJoinedB } from "./range-b.ts";
import { day3Due, gradeMarks3, RECORD3, startOf, toWrite3, type Mark3, type Side, type Why } from "./record.ts";
import { WORDS_KEY, type KeptWords } from "./words-kept.ts";

/** kv: {on, since}. Absent or on: false = nothing is made, and the page shows what it showed before. */
export const VIEW3_SWITCH_KEY = "outside-view-3";
export const VIEW3_KEY = "best-bets-3";
export const VIEW3_DAY_KEY = "outside-view-3-day";
export const VIEW3_GRADE_KEY = "outside-view-3-grade";
/** What kpm164 keeps beside a stored list, for this one. */
export const ONE3_KEY = "best-bets-one-3";
const SHOWN_FOR_MS = 60 * 60_000;

const parsed = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : v ?? null) as T | null; } catch { return null; } };
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const iso = (x: unknown): string | null => { const t = x == null ? NaN : new Date(x as string).getTime(); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const read = async <T,>(sql: Sql, key: string): Promise<T | null> => parsed<T>(((await sql.query(`select value from kv where key = $1`, [key]).catch(() => [])) as Array<{ value: unknown }>)[0]?.value);
const keep = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
const oldest = (ats: ReadonlyArray<string | null>): string | null => { const ts = ats.map((a) => Date.parse(a ?? "")); return ts.length && ts.every(Number.isFinite) ? new Date(Math.min(...ts)).toISOString() : null; };

/** One outcome whose lean is not the same in the two versions. */
export type Change = { name: string; on: string; two: Side | null; three: Side | null; why: Why; chanceTwo: number | null; low: number | null; high: number | null };
export type View3Counts = {
  outcomes: number; /** with a figure read within an hour of the price, version 2's way */ together: number; /** of those, with a range that is not one point */ ranged: number;
  /** What was known of the words of each source on those outcomes. */
  known: Record<Known, number>;
  /** Leans past every bar, the quote's age too: version 2's, version 3's, and how the second list differs from the first. */
  leans: { two: number; three: number; same: number; went: number; came: number; otherSide: number };
  why: Partial<Record<Why, number>>; programs: { same: number; different: number }; listed: number;
};
type Kept = { v: 1; at: string; part: BestBetsPart; counts: View3Counts; changes: Change[]; differs: Differs | null };

/** The side a view leans to once what the quote's age can move is taken off too. */
const leanOf = (v: Pick<OutsideView, "verdict" | "gap" | "cost" | "spread"> | null, allow: number): Side | null =>
  v && v.gap != null && v.cost != null && Math.abs(v.gap) - v.cost - (v.spread ?? 0) - allow > 0 ? (v.verdict === "higher" ? "yes" : v.verdict === "lower" ? "no" : null) : null;

export async function makeView3(sql: Sql, now = Date.now(), opts: { dry?: boolean } = {}): Promise<Record<string, unknown>> {
  const sw = await readSwitch(sql, VIEW3_SWITCH_KEY), start = startOf(sw);
  if (!sw.on && !opts.dry) return { ok: true, on: false, note: "outside view 3: off, nothing made" };
  const [{ buildBest }, { buildBets }, { liveKept }, { newestAll }] = await Promise.all([import("../best-bets.server.ts"), import("../top-picks.server.ts"), import("../bet-models/reference.server.ts"), import("../bets-board.server.ts")]);
  const [live, fields, words, reads, bets, two] = await Promise.all([liveKept(sql, now), read<PredictItFields>(sql, PREDICTIT_KEY), read<KeptWords>(sql, WORDS_KEY), newestAll(sql), buildBets(sql, now), read<{ part: BestBetsPart }>(sql, "best-bets-2")]);
  const n: Newest = { refs: new Map((live?.refs ?? []).map((r): [string, LiveRef] => [refKey(r.venue, r.id, r.family), { venue: r.venue, id: r.id, family: r.family, p: r.p, asOf: r.asOf }])), fields: fields ?? {} };
  const counts: View3Counts = { outcomes: 0, together: 0, ranged: 0, known: { same: 0, open: 0, "not stored": 0, ours: 0, different: 0 }, leans: { two: 0, three: 0, same: 0, went: 0, came: 0, otherSide: 0 }, why: {}, programs: { same: 0, different: 0 }, listed: 0 };
  const marks: Mark3[] = [], changes: Change[] = [], day = new Date(now).toISOString().slice(0, 10), views = new Map<string, ViewNow>(), ranges = new Map<string, Range>();
  const asked = new Map<string, { there: { price: number | null; at: string | null } | null; high: ReturnType<typeof rangedRows>["high"]; known: Record<string, Known> }>();
  const heard = { pairs: [] as readonly PairIn[], locks: [] as readonly LockIn[], twins: [] as Array<{ of: string; row: BestBet }> };
  const made = await buildBest(sql, bets.ranked, now, {
    reads,
    made: (x) => void Object.assign(heard, x),
    twin: (x) => void heard.twins.push(x),
    pick: (rows, f, other, points) => {
      const there = other ? { price: other.price, at: other.seenAt } : null;
      const got = rangedRows(rows, { venue: f.venue, id: f.id, at: f.seenAt, event: f.event, outcome: f.outcome, rule: f.rule }, there, n, words ?? {}, points);
      asked.set(`${f.venue}|${f.id}`, { there, high: got.high, known: got.known });
      return got;
    },
    join: (picked, f, label) => joinView(f.venue, { id: f.id, label, price: f.price, bid: f.bid, ask: f.ask, feeRate: f.feeRate }, picked.rows, asked.get(`${f.venue}|${f.id}`)!.high, now),
    seen: ({ f, rowsOne, picked, view: plain, allow }) => {
      const view = plain as JoinedView, k = `${f.venue}|${f.id}`, { there, high, known } = asked.get(k)!;
      const was = newestRows(rowsOne, { venue: f.venue, id: f.id, at: f.seenAt }, there, n), fresh2 = !was.noFresh && was.rows.length > 0, fresh3 = !picked.noFresh && picked.rows.length > 0;
      views.set(k, { chance: view.chance, low: view.low, high: view.high, at: picked.noFresh ? null : oldest(view.sources.map((s) => s.asOf)), closes: f.closesAt });
      if (view.range) ranges.set(k, view.range);
      counts.outcomes++;
      if (fresh2) counts.together++;
      for (const w of Object.values(known)) counts.known[w]++;
      if (!fresh2 && !fresh3) return;
      const old = outsideView(f.venue, { id: f.id, label: "", price: f.price, bid: f.bid, ask: f.ask, feeRate: f.feeRate }, { rows: was.rows, state: "same" }, null, now);
      if (fresh3 && view.chance != null) {
        if (view.range) counts.ranged++;
        const [lo, hi] = view.range ?? [view.chance, view.chance], left = rowsOne.filter((r) => r.relation === "same" && r.pairs.some((p) => p.outcomeId === f.id) && picked.rows.some((x) => x.source === r.source && x.url === r.url));
        const b = endsJoinedB(f.seenAt, left.flatMap((r) => sourceB(r, f, there, n, now)), now);
        counts.programs[b && Math.abs(b.lo - lo) < 0.00011 && Math.abs(b.hi - hi) < 0.00011 ? "same" : "different"]++;
      }
      const leanTwo = fresh2 ? leanOf(old, allow) : null, leanThree = fresh3 ? leanOf(view, allow) : null;
      if (!leanTwo && !leanThree) return;
      const dropped = Object.values(known).includes("different"), why: Why | null = leanTwo === leanThree ? null : dropped && view.range ? "both" : dropped ? "another question" : view.range ? "lowest or highest price" : "other";
      if (leanTwo) counts.leans.two++;
      if (leanThree) counts.leans.three++;
      counts.leans[leanTwo === leanThree ? "same" : !leanThree ? "went" : !leanTwo ? "came" : "otherSide"]++;
      const ends = { low: fresh3 ? view.range?.[0] ?? view.chance : null, high: fresh3 ? view.range?.[1] ?? view.chance : null };
      if (why) {
        counts.why[why] = (counts.why[why] ?? 0) + 1;
        changes.push({ name: `${f.event}: ${f.outcome}`, on: f.venue, two: leanTwo, three: leanThree, why, chanceTwo: old.chance, ...ends });
      }
      const top = new Map(high.map((r) => [`${r.source}|${r.url}`, r.pairs[0].chance])), low = new Map(picked.rows.map((r) => [`${r.source}|${r.url}`, r.pairs[0].chance]));
      marks.push({
        venue: f.venue, eventId: f.eventId || f.id, day, outcomeId: f.id, label: f.outcome || f.event, sort: old.sources.some((s) => s.source === "sports") ? gameSort(f) : sortOf({ id: f.id, event: `${f.event} ${f.url}` }), closesAt: f.closesAt,
        two: fresh2 ? old.chance : null, ...ends, bid: f.bid, ask: f.ask, quoteAt: f.seenAt, feeRate: f.feeRate, leanTwo, leanThree, why,
        sources: (fresh3 ? view : old).sources.map((s) => { const at = `${s.source}|${s.url}`; return { source: s.source, kind: s.kind, asOf: s.asOf, low: low.get(at) ?? s.chance, high: top.get(at) ?? s.chance, known: known[s.source] ?? null }; }),
      });
    },
  });
  const untested = { badge: "Untested" as const, testId: V3_ID, record: "Untested: this newer reading of the outside sources has its own forward test, and no result yet." };
  // The other kinds of row keep the lead version 2's stored list gives them, which carries their own records.
  const lead = new Map((two?.part.rows ?? []).filter((r) => r.reason.type !== "outside-view").map((r) => [r.key, { lead: r.lead, tested: r.tested }]));
  const part: BestBetsPart = { ...made, rows: made.rows.map((r) => (r.reason.type === "outside-view" ? { ...r, tested: untested } : { ...r, ...(lead.get(r.key) ?? {}) })) };
  counts.listed = part.rows.filter((r) => r.reason.type === "outside-view").length;
  const diff = two ? differs(two.part.rows, part.rows) : null, at = new Date(now).toISOString();
  let wrote = 0, wroteDay: string | null = null, judged: string | null = null;
  if (!opts.dry) {
    await keep(sql, VIEW3_KEY, { v: 1, at, part, counts, changes, differs: diff } satisfies Kept);
    const due = part.note ? null : day3Due(now, start, (await read<{ done: string | null }>(sql, VIEW3_DAY_KEY))?.done ?? null);
    if (due) {
      const got = await writeMarks3(sql, marks).catch(() => null);
      if (got != null) { [wrote, wroteDay] = [got, due]; await keep(sql, VIEW3_DAY_KEY, { done: due }); }
    }
    judged = await judgeView3(sql, now).catch(() => null);
    // A view between two ends is told to a row by the end that row's side has to hold at.
    const twins = heard.twins.map((t) => ({ ...t, row: { ...t.row, ...(t.row.reason.type === "outside-view" ? { tested: untested } : {}) } }));
    for (const r of [...part.rows, ...twins.map((t) => t.row)]) { const k = `${r.leg.venue}|${r.leg.id}`, ends = ranges.get(k), v = views.get(k); if (ends && v) views.set(k, { ...v, chance: ends[r.leg.side === "yes" ? 0 : 1] }); }
    const ours = new Map(bets.ranked.flatMap((r): Array<[string, number]> => (r.side && r.near != null ? [[`${r.venue}|${r.id}|${r.side}`, r.near]] : [])));
    // Kept under its own name, and the names whose prices are read again for the page stay version 2's: no request is added.
    await import("../kpm164/one.server.ts").then(async (m) => m.keepAdded(sql, await m.addedFor(sql, part, { ...heard, twins, views, ours }, reads, now), ONE3_KEY)).catch(() => null);
  }
  const l = counts.leans;
  return { ok: true, on: sw.on, at, startsAt: start == null ? null : new Date(start).toISOString(), note: `outside view 3: ${l.three} leans against ${l.two} in version 2 (${l.went} went, ${l.came} came, ${l.otherSide} on the other side); ${counts.ranged} of ${counts.together} chances are a range${wroteDay ? `; wrote ${wrote} rows for ${wroteDay}` : ""}`, counts, changes, differs: diff, wrote, day: wroteDay, judged };
}
/** A bookmaker's line is on a game, whatever its name says. */
const gameSort = (f: { id: string; event: string; url: string }) => { const s = sortOf({ id: f.id, event: `${f.event} ${f.url}` }); return s === "any" ? "game" : s; };

/** Writes the questions that are due today; a row is never written twice or changed. */
export async function writeMarks3(sql: Sql, marks: readonly Mark3[]): Promise<number> {
  const had = (await sql.query(`select venue, event_id, bool_or(lean_three is not null) as leaned from outside_view3_marks group by venue, event_id`)) as Array<Record<string, unknown>>;
  const rows = toWrite3(marks, new Map(had.map((h) => [`${h.venue}|${h.event_id}`, { leaned: h.leaned === true }])));
  if (!rows.length) return 0;
  return ((await sql.query(
    `insert into outside_view3_marks (venue, event_id, day, outcome_id, label, sort, closes_at, chance_two, low, high, bid, ask, quote_at, fee_rate, lean_two, lean_three, why, sources)
     select x.venue, x."eventId", x.day::date, x."outcomeId", x.label, x.sort, x."closesAt"::timestamptz, x.two, x.low, x.high, x.bid, x.ask, x."quoteAt"::timestamptz, x."feeRate", x."leanTwo", x."leanThree", x.why, x.sources
       from jsonb_to_recordset($1::jsonb) as x(venue text, "eventId" text, day text, "outcomeId" text, label text, sort text, "closesAt" text, two float8, low float8, high float8, bid float8, ask float8, "quoteAt" text, "feeRate" float8, "leanTwo" text, "leanThree" text, why text, sources jsonb)
     on conflict do nothing returning outcome_id`,
    [JSON.stringify(rows)],
  )) as unknown[]).length;
}

/** The one judgement, on its day; before it, and for a sort other tests hold, no result is read here. */
export async function judgeView3(sql: Sql, now = Date.now()): Promise<string | null> {
  if (new Date(now).toISOString().slice(0, 10) < RECORD3.judgeOn || (await read(sql, VIEW3_GRADE_KEY))) return null;
  const rows = (await sql.query(`select m.*, m.day::text as on_day, r.yes from outside_view3_marks m left join bet_results r on m.sort = 'any' and r.venue = m.venue and r.id = m.outcome_id and r.checked_at < ($1::date + 1)`, [RECORD3.resultsBy])) as Array<Record<string, unknown>>;
  const results = new Map<string, boolean>();
  const marks = rows.map((r): Mark3 => {
    if (typeof r.yes === "boolean") results.set(`${r.venue}|${r.outcome_id}`, r.yes);
    return { venue: String(r.venue), eventId: String(r.event_id), day: String(r.on_day), outcomeId: String(r.outcome_id), label: String(r.label), sort: String(r.sort) as Mark3["sort"], closesAt: iso(r.closes_at), two: num(r.chance_two), low: num(r.low), high: num(r.high), bid: num(r.bid), ask: num(r.ask), quoteAt: iso(r.quote_at), feeRate: num(r.fee_rate), leanTwo: r.lean_two as Side | null, leanThree: r.lean_three as Side | null, why: r.why as Why | null, sources: parsed<Mark3["sources"]>(r.sources) ?? [] };
  });
  const grade = { ...gradeMarks3(marks, results), judgedOn: new Date(now).toISOString() };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [VIEW3_GRADE_KEY, JSON.stringify(grade)]);
  return grade.leans.verdict;
}

/** Version 3's list; null while its switch is off, before its day, or when no picture under an hour old is kept. Never throws. */
export async function shownView3(sql: Sql, now = Date.now()): Promise<BestBetsPart | null> {
  try {
    const start = startOf(await readSwitch(sql, VIEW3_SWITCH_KEY));
    if (start == null || now < start) return null;
    const k = await read<Kept>(sql, VIEW3_KEY);
    return k?.v === 1 && now - Date.parse(k.at) < SHOWN_FOR_MS ? k.part : null;
  } catch {
    return null;
  }
}
/** What the page shows in version 1's place, with the additions that belong to it: version 3, else version 2, else nothing. Never throws. */
export async function shownView(sql: Sql, now = Date.now()): Promise<{ two: BestBetsPart | null; added: Added | null }> {
  const { addedOn, ONE_KEY } = await import("../kpm164/one.server.ts"), three = await shownView3(sql, now);
  const [two, added] = await Promise.all([three ?? shownView2(sql, now), addedOn(sql, three ? ONE3_KEY : ONE_KEY).catch(() => null)]);
  return { two, added };
}

/** The switch, the last picture's counts, and the leans that differ, by name. No result is read. */
export async function view3Status(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const [sw, k, day, words, rows] = await Promise.all([
    readSwitch(sql, VIEW3_SWITCH_KEY), read<Kept>(sql, VIEW3_KEY), read<{ done: string | null }>(sql, VIEW3_DAY_KEY), read<KeptWords>(sql, WORDS_KEY),
    sql.query(`select count(*)::int as rows, count(distinct (venue, event_id))::int as questions from outside_view3_marks`).catch(() => null) as Promise<Array<Record<string, unknown>> | null>,
  ]);
  const start = startOf(sw);
  return { ok: true, ...sw, register: V3_ID, startsAt: start == null ? null : new Date(start).toISOString(), madeAt: k?.at ?? null, counts: k?.counts ?? null, changes: k?.changes ?? [], differs: k?.differs ?? null, sourceRulesKept: Object.keys(words ?? {}).length, record: rows ? { ...rows[0], lastDay: day?.done ?? null } : "no table yet", version3: shownOrder(k?.part.rows ?? [], now).map((r) => statusLine(r, now)) };
}
