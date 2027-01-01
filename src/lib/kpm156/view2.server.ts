// kpm156 (register 2026-12-30-kpm156-outside-view-v2-forward): version 2 of the outside view, made each half hour after the
// re-reads from what is already stored, kept beside version 1's picture, and written down once a day. NO OUTSIDE HOST.
// Version 1's list, its record and its judge neither read nor wait for anything here. The page shows it only while its
// switch is on.
import { rowWaitWords, shownOrder } from "@/lib/best-bets-shown";
import type { Sql } from "@/lib/db";
import type { BestBet, BestBetsPart, LockIn, PairIn } from "@/lib/best-bets";
import { outsideView, weightOf } from "@/lib/bet-outside/outside-view";
import { chanceB, type SourceB } from "@/lib/kpm156/newest-b";
import { newestRows, PREDICTIT_KEY, refKey, TOGETHER_MIN, V2_ID, type LiveRef, type Newest, type PredictItFields } from "@/lib/kpm156/newest";
import { dayDue, gradeMarks, RECORD_RULE, toWrite, type Grade, type Mark, type Side } from "@/lib/kpm156/record";
import { readSwitch } from "@/lib/kpm156/reading.server";
import type { OutsideRow } from "@/lib/bet-outside/outside-read";
import type { ViewNow } from "@/lib/kpm173/spare";

/** kv: {on, since}. Absent or on: false = version 1 is shown. */
export const VIEW2_SWITCH_KEY = "outside-view-2";
export const VIEW2_KEY = "best-bets-2";
export const VIEW2_DAY_KEY = "outside-view-2-day";
export const VIEW2_GRADE_KEY = "outside-view-2-grade";
/** A picture older than this is not shown; version 1's is. */
const SHOWN_FOR_MS = 60 * 60_000;

const parsed = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : v ?? null) as T | null; } catch { return null; } };
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const iso = (x: unknown): string | null => { const t = x == null ? NaN : new Date(x as string).getTime(); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const read = async <T,>(sql: Sql, key: string): Promise<T | null> => parsed<T>(((await sql.query(`select value from kv where key = $1`, [key]).catch(() => [])) as Array<{ value: unknown }>)[0]?.value);
const keep = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);

export type View2Counts = {
  /** Outcomes an outside source prices as the same question; those with a figure within an hour of the price; those with none, and those whose only figure is not counted. */
  outcomes: number; together: number; noFresh: number; notCounted: number;
  /** Listed outside-view rows, and those of them with chance and price within an hour. */
  listed: number; listedTogether: number;
  /** PredictIt figures of those outcomes: middle of a quote, last trade, not in the kept feed. */
  predictIt: { mid: number; last: number; unknown: number };
  /** The second program's chance against the first's. */
  programs: { same: number; different: number };
  pairs: { version1: number; version2: number };
};
export type Differs = { version1: number; version2: number; both: number; only1: number; only2: number; otherSide: number; moved: number; same: number };
type Kept = { v: 1; at: string; part: BestBetsPart; counts: View2Counts; differs: Differs | null };

/** Rows of the two lists compared by listing: gone, new, on the other side, or with another chance or cost to the tenth of a cent. */
export function differs(one: readonly BestBet[], two: readonly BestBet[]): Differs {
  const key = (r: BestBet) => (r.setLegs.length || !r.leg.id ? r.key : `${r.leg.venue}|${r.leg.id}`);
  const a = new Map(one.map((r) => [key(r), r])), b = new Map(two.map((r) => [key(r), r]));
  const d: Differs = { version1: one.length, version2: two.length, both: 0, only1: 0, only2: 0, otherSide: 0, moved: 0, same: 0 };
  const same = (x: number | null | undefined, y: number | null | undefined) => (x == null || y == null ? x == y : Math.abs(x - y) < 0.0005);
  for (const [k, r] of a) {
    const s = b.get(k);
    if (!s) { d.only1++; continue; }
    d.both++;
    if (s.leg.side !== r.leg.side) d.otherSide++;
    else if (same(r.implied, s.implied) && same(r.cost, s.cost)) d.same++;
    else d.moved++;
  }
  for (const k of b.keys()) if (!a.has(k)) d.only2++;
  return d;
}

/** kpm173: the oldest of some times; null when one is not known. */
const oldestOf = (ats: ReadonlyArray<string | null>): string | null => { const ts = ats.map((a) => Date.parse(a ?? "")); return ts.length && ts.every(Number.isFinite) ? new Date(Math.min(...ts)).toISOString() : null; };
const leanOf = (verdict: string): Side | null => (verdict === "higher" ? "yes" : verdict === "lower" ? "no" : null);

/** One run: work the list out, count, keep it, and write the day's rows when they are due. */
export async function makeView2(sql: Sql, now = Date.now(), opts: { dry?: boolean } = {}): Promise<{ ok: true; at: string; note: string; counts: View2Counts; differs: Differs | null; wrote: number; day: string | null; judged: string | null }> {
  const [{ buildBest, withRecords }, { buildBets, VIEW_KEY }, { liveKept }, { newestAll }] = await Promise.all([import("@/lib/best-bets.server"), import("@/lib/top-picks.server"), import("@/lib/bet-models/reference.server"), import("@/lib/bets-board.server")]);
  const [live, fields, reads, first, bets] = await Promise.all([liveKept(sql, now), read<PredictItFields>(sql, PREDICTIT_KEY), newestAll(sql), read<{ best?: BestBetsPart }>(sql, VIEW_KEY), buildBets(sql, now)]);
  const n: Newest = { refs: new Map((live?.refs ?? []).map((r): [string, LiveRef] => [refKey(r.venue, r.id, r.family), { venue: r.venue, id: r.id, family: r.family, p: r.p, asOf: r.asOf }])), fields: fields ?? {} };
  const counts: View2Counts = { outcomes: 0, together: 0, noFresh: 0, notCounted: 0, listed: 0, listedTogether: 0, predictIt: { mid: 0, last: 0, unknown: 0 }, programs: { same: 0, different: 0 }, pairs: { version1: first?.best?.header.pairs ?? 0, version2: 0 } };
  const marks: Mark[] = [];
  const day = new Date(now).toISOString().slice(0, 10);
  const others = new Map<string, { price: number | null; at: string | null } | null>();
  // kpm164: heard while the list is made, for what is kept beside it; the list, its counts and its record do not read it.
  const heard = { pairs: [] as readonly PairIn[], locks: [] as readonly LockIn[], twins: [] as Array<{ of: string; row: BestBet }>, views: new Map<string, ViewNow>(), ours: new Map(bets.ranked.flatMap((r): Array<[string, number]> => (r.side && r.near != null ? [[`${r.venue}|${r.id}|${r.side}`, r.near]] : []))) };
  const made = await buildBest(sql, bets.ranked, now, {
    reads,
    made: (x) => void Object.assign(heard, x),
    twin: (x) => void heard.twins.push(x),
    pick: (rows, f, other) => {
      const there = other ? { price: other.price, at: other.seenAt } : null;
      others.set(`${f.venue}|${f.id}`, there);
      return newestRows(rows, { venue: f.venue, id: f.id, at: f.seenAt }, there, n);
    },
    seen: ({ f, rowsOne, picked, view, oldPair }) => {
      heard.views.set(`${f.venue}|${f.id}`, { chance: view.chance, low: view.low, high: view.high, at: picked.noFresh ? null : oldestOf(view.sources.map((s) => s.asOf)), closes: f.closesAt });
      counts.outcomes++;
      if (!picked.rows.length) counts.notCounted++;
      else if (picked.noFresh) counts.noFresh++;
      else counts.together++;
      const mine = rowsOne.filter((r) => r.relation === "same" && r.pairs.some((p) => p.outcomeId === f.id));
      for (const r of mine) if (r.source === "predictit") counts.predictIt[howOf(n.fields, r, f.id)]++;
      if (picked.noFresh || !picked.rows.length || view.chance == null) return;
      const b = chanceB(f.seenAt, mine.flatMap((r) => sourceB(r, f, others.get(`${f.venue}|${f.id}`) ?? null, n, now)), now);
      if (b && Math.abs(b.chance - view.chance) < 0.00011) counts.programs.same++;
      else counts.programs.different++;
      const one = outsideView(f.venue, { id: f.id, label: "", price: f.price, bid: f.bid, ask: f.ask, feeRate: f.feeRate }, { rows: rowsOne.filter((r) => r.kind !== "exchange" || oldPair), state: "same" }, null, now);
      marks.push({
        venue: f.venue, eventId: f.eventId || f.id, day, outcomeId: f.id, label: f.outcome || f.event, closesAt: f.closesAt, one: one.chance, two: view.chance, bid: f.bid, ask: f.ask, quoteAt: f.seenAt, feeRate: f.feeRate,
        leanOne: leanOf(one.verdict), leanTwo: leanOf(view.verdict), sources: view.sources.map((s) => ({ source: s.source, kind: s.kind, asOf: s.asOf, chance: s.chance })),
      });
    },
  });
  // Every outside-view row of version 2 is untested until its own test has passed, whatever version 1's comes to.
  const recorded = first?.best?.records?.length ? withRecords(made, first.best.records as unknown as Parameters<typeof withRecords>[1]) : made;
  const untested = { badge: "Untested" as const, testId: V2_ID, record: "Untested: this newer reading of the outside sources has its own forward test, and no result yet. The record below is of the older version." };
  const part: BestBetsPart = { ...recorded, rows: recorded.rows.map((r, i) => (r.reason.type === "outside-view" ? { ...r, lead: made.rows[i].lead, tested: untested } : r)) };
  const outsideRows = part.rows.filter((r) => r.reason.type === "outside-view");
  Object.assign(counts, { listed: outsideRows.length, listedTogether: outsideRows.filter((r) => !r.noFresh).length });
  counts.pairs.version2 = part.header.pairs;
  const diff = first?.best ? differs(first.best.rows, part.rows) : null;
  const at = new Date(now).toISOString();
  let wrote = 0, wroteDay: string | null = null, judged: string | null = null;
  if (!opts.dry) {
    await keep(sql, VIEW2_KEY, { v: 1, at, part, counts, differs: diff } satisfies Kept);
    const state = await read<{ done: string | null; share?: Record<string, [number, number]> }>(sql, VIEW2_DAY_KEY);
    const due = part.note ? null : dayDue(now, state?.done ?? null);
    if (due) {
      const got = await writeMarks(sql, marks).catch(() => null);
      if (got != null) {
        [wrote, wroteDay] = [got, due];
        await keep(sql, VIEW2_DAY_KEY, { done: due, share: { ...(state?.share ?? {}), [due]: [counts.together, counts.outcomes] } });
      }
    }
    judged = await judgeView2(sql, now).catch(() => null);
    // kpm164: last, so that nothing in it can delay or stop what is written above; a failure leaves the page as it was.
    await import("@/lib/kpm164/one.server").then(async (m) => m.keepAllAdded(sql, part, await m.addedFor(sql, part, { ...heard, twins: heard.twins.map((t) => ({ ...t, row: { ...t.row, tested: untested } })) }, reads, now))).catch(() => null);
  }
  const note = `outside view 2: ${counts.together} of ${counts.outcomes} outcomes have a chance and a price within ${TOGETHER_MIN} minutes; ${counts.listedTogether} of ${counts.listed} listed rows; ${counts.pairs.version2} matched questions against ${counts.pairs.version1} in version 1${wroteDay ? `; wrote ${wrote} rows for ${wroteDay}` : ""}`;
  return { ok: true, at, note, counts, differs: diff, wrote, day: wroteDay, judged };
}

function howOf(fields: PredictItFields, r: OutsideRow, id: string): "mid" | "last" | "unknown" {
  const f = fields[r.url], theirs = r.pairs.find((p) => p.outcomeId === id)?.theirs;
  return (f?.choices.length === 1 ? f.choices[0] : f?.choices.find((c) => c.name === theirs))?.how ?? "unknown";
}
/** A stored row as the second program takes it. */
export function sourceB(r: OutsideRow, f: { venue: string; id: string }, other: { price: number | null; at: string | null } | null, n: Newest, now: number): SourceB[] {
  const pair = r.pairs.find((p) => p.outcomeId === f.id)!;
  if (r.kind === "exchange") return [{ is: "exchange", name: r.source, p: other?.price ?? pair.chance, at: other?.price != null ? other.at : r.asOf }];
  if (r.kind === "reference") {
    const ref = n.refs.get(refKey(f.venue, f.id, r.source));
    return [{ is: "reference", name: r.source, p: ref?.p ?? pair.chance, at: ref ? ref.asOf : r.asOf, passed: weightOf(r, now).parts.kind === 1 }];
  }
  if (r.source !== "predictit") return [{ is: "play", name: r.source, p: pair.chance, at: r.asOf, traders: r.traders }];
  const field = n.fields[r.url], mine = field ? (field.choices.length === 1 ? 0 : field.choices.findIndex((c) => c.name === pair.theirs)) : -1;
  return field && mine >= 0 ? [{ is: "predictit", name: r.source, at: field.at, mine, quotes: field.choices.map((c) => ({ mid: c.how === "mid" ? c.chance : null, last: c.how === "last" ? c.chance : null })) }] : [];
}

/** Writes the questions that are due today; a row is never written twice or changed. */
export async function writeMarks(sql: Sql, marks: readonly Mark[]): Promise<number> {
  const had = (await sql.query(`select venue, event_id, bool_or(lean_two is not null) as leaned from outside_view2_marks group by venue, event_id`)) as Array<Record<string, unknown>>;
  const rows = toWrite(marks, new Map(had.map((h) => [`${h.venue}|${h.event_id}`, { leaned: h.leaned === true }])));
  if (!rows.length) return 0;
  return ((await sql.query(
    `insert into outside_view2_marks (venue, event_id, day, outcome_id, label, closes_at, chance_one, chance_two, bid, ask, quote_at, fee_rate, lean_one, lean_two, sources)
     select x.venue, x."eventId", x.day::date, x."outcomeId", x.label, x."closesAt"::timestamptz, x.one, x.two, x.bid, x.ask, x."quoteAt"::timestamptz, x."feeRate", x."leanOne", x."leanTwo", x.sources
       from jsonb_to_recordset($1::jsonb) as x(venue text, "eventId" text, day text, "outcomeId" text, label text, "closesAt" text, one float8, two float8, bid float8, ask float8, "quoteAt" text, "feeRate" float8, "leanOne" text, "leanTwo" text, sources jsonb)
     on conflict do nothing returning outcome_id`,
    [JSON.stringify(rows)],
  )) as unknown[]).length;
}

/** The one judgement, on its day; before it, no result is read here. */
export async function judgeView2(sql: Sql, now = Date.now()): Promise<string | null> {
  if (new Date(now).toISOString().slice(0, 10) < RECORD_RULE.judgeOn || (await read(sql, VIEW2_GRADE_KEY))) return null;
  const rows = (await sql.query(`select m.*, m.day::text as on_day, r.yes from outside_view2_marks m left join bet_results r on r.venue = m.venue and r.id = m.outcome_id and r.checked_at < ($1::date + 1)`, [RECORD_RULE.resultsBy])) as Array<Record<string, unknown>>;
  const results = new Map<string, boolean>();
  const marks = rows.map((r): Mark => {
    if (typeof r.yes === "boolean") results.set(`${r.venue}|${r.outcome_id}`, r.yes);
    return { venue: String(r.venue), eventId: String(r.event_id), day: String(r.on_day), outcomeId: String(r.outcome_id), label: String(r.label), closesAt: iso(r.closes_at), one: num(r.chance_one), two: Number(r.chance_two), bid: num(r.bid), ask: num(r.ask), quoteAt: iso(r.quote_at), feeRate: num(r.fee_rate), leanOne: r.lean_one as Side | null, leanTwo: r.lean_two as Side | null, sources: parsed<Mark["sources"]>(r.sources) ?? [] };
  });
  const share = (await read<{ share?: Record<string, [number, number]> }>(sql, VIEW2_DAY_KEY))?.share ?? {};
  const grade: Grade & { judgedOn: string; share: typeof share } = { ...gradeMarks(marks, results), judgedOn: new Date(now).toISOString(), share };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [VIEW2_GRADE_KEY, JSON.stringify(grade)]);
  return `A ${grade.A.verdict}, B ${grade.B.verdict}`;
}

/** What the page shows in version 1's place; null while the switch is off, or when no picture under an hour old is kept. Never throws. */
export async function shownView2(sql: Sql, now = Date.now()): Promise<BestBetsPart | null> {
  try {
    if (!(await readSwitch(sql, VIEW2_SWITCH_KEY)).on) return null;
    const k = await read<Kept>(sql, VIEW2_KEY);
    return k?.v === 1 && now - Date.parse(k.at) < SHOWN_FOR_MS ? k.part : null;
  } catch {
    return null;
  }
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** One row of the status. card3: a pair or a single bet has its cost a share; a kept set has the dollars that fill all of it and, apart from that, what one sure dollar costs. */
export const statusLine = (r: BestBet, now: number) => ({ name: r.name, on: r.leg.venue, side: r.leg.side, ...(r.setLegs.length ? { fillWholeSetDollars: Math.round(r.cost * 100) / 100, costToGetOneDollar: r3(1 / (1 + r.payoff.pct)) } : { cost: r3(r.cost) }), ...(rowWaitWords(r, now) ? { wait: rowWaitWords(r, now) } : {}), chance: r.implied == null ? null : Math.round(r.implied * 1000) / 1000, why: r.reason.type, ...(r.noFresh ? { noFresh: true } : {}), ...(r.twins ? { alsoListed: r.twins.length } : {}) });

/** The switch, the last picture's counts, and the rows that differ, by name. No result is read. */
export async function view2Status(sql: Sql): Promise<Record<string, unknown>> {
  const [sw, k, one, day, rows] = await Promise.all([
    readSwitch(sql, VIEW2_SWITCH_KEY), read<Kept>(sql, VIEW2_KEY), read<{ best?: BestBetsPart }>(sql, "top-picks-view"), read<{ done: string | null; share?: unknown }>(sql, VIEW2_DAY_KEY),
    sql.query(`select count(*)::int as rows, count(distinct (venue, event_id))::int as questions from outside_view2_marks`).catch(() => null) as Promise<Array<Record<string, unknown>> | null>,
  ]);
  const now = Date.now(), shown = (p: BestBetsPart | undefined) => shownOrder(p?.rows ?? [], now).map((r) => statusLine(r, now));
  return { ok: true, ...sw, register: V2_ID, madeAt: k?.at ?? null, counts: k?.counts ?? null, differs: k?.differs ?? null, record: rows ? { ...rows[0], lastDay: day?.done ?? null, share: day?.share ?? {} } : "no table yet", version1: shown(one?.best), version2: shown(k?.part) };
}
