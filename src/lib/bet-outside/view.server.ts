// The stored outside view per event (betsmedia3 stage B, 2026-12-12): written by the bets run after the media and
// outside steps, read by the boards. Reads and writes the site's own database only; it asks no outside host.
import type { Sql } from "../db.ts";
import type { MediaRead } from "../bet-media/read.ts";
import type { OutsideSummary } from "./outside-read.ts";
import { OUTSIDE_VIEW_VERSION, type OutsideView } from "./outside-view.ts";
import { rowOf, type ViewRow } from "./view-board.ts";

const asJson = <T,>(v: unknown): T | null => {
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) as T;
  } catch {
    return null;
  }
};
const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

export type PricedEvent = { venue: string; eventId: string; title: string; subject: string; closesAt: string | null; outcomes: Array<{ id: string; label: string; price: number | null; bid: number | null; ask: number | null; /** The stored fee rate (Polymarket); recorded in the forward marks, not used by the view (the card does not use it either). */ feeRate?: number | null }> };

/** The open events with their outcomes' stored price, bid and ask, in the same order the outside step reads them. */
export async function openEventsPriced(sql: Sql, now: number): Promise<PricedEvent[]> {
  const [{ storedBoard }, { subjectOf, dollarsDay }] = await Promise.all([import("../bets-board.server.ts"), import("../bets-board.ts")]);
  const s = await storedBoard(sql, now);
  const rows = s.rows as Array<{ venue: string; id: string; eventId: string; event: string; outcome: string; category: string; price: number | null; bid: number | null; ask: number | null; closesAt: string | null; feeRate?: number | null; exclusive?: boolean } & Parameters<typeof dollarsDay>[0]>;
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    if (r.price == null || (r.closesAt && Date.parse(r.closesAt) <= now)) continue;
    const k = `${r.venue}|${r.eventId || r.id}`;
    const list = groups.get(k);
    if (list) list.push(r);
    else groups.set(k, [r]);
  }
  const out: PricedEvent[] = [];
  for (const list of groups.values()) {
    const head = list[0];
    const exclusive = list.some((r) => r.exclusive) && list.length > 1;
    const sorted = [...list].sort((a, b) => (exclusive ? (b.price ?? -1) - (a.price ?? -1) : dollarsDay(b) - dollarsDay(a)) || a.outcome.localeCompare(b.outcome, "en"));
    out.push({ venue: head.venue, eventId: head.eventId || head.id, title: head.event, subject: subjectOf(head.category, head.event), closesAt: list.map((r) => r.closesAt).filter((x): x is string => !!x).sort()[0] ?? null, outcomes: sorted.slice(0, 40).map((r) => ({ id: r.id, label: r.outcome || r.event, price: r.price, bid: r.bid, ask: r.ask, feeRate: r.feeRate ?? null })) });
  }
  return out;
}

const COLS = "venue, event_id, at, version, outcome_id, label, market, chance, gap, cost, spread, sources, proxies, weight, verdict, beyond, stale, coverage7, stance_yes, stance_no, stance_neutral, stance_word";

/**
 * Rewrite bet_outside_view from the stored outside rows, the stored media readings and the stored prices. One row per
 * open event with any outside evidence; rows of events that no longer have any (or have closed) are removed.
 */
export async function writeOutsideViews(sql: Sql, deps: { now?: number; open?: typeof openEventsPriced; /** false: leave the ladder's forward record out (tests of this step alone). */ ladder?: boolean } = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const at = new Date(now).toISOString();
  const [events, outside, media] = await Promise.all([
    (deps.open ?? openEventsPriced)(sql, now),
    sql.query(`select venue, event_id, read from bet_outside`) as Promise<Array<{ venue: string; event_id: string; read: unknown }>>,
    sql.query(`select venue, event_id, read from bet_media where read->>'state' = 'coverage'`) as Promise<Array<{ venue: string; event_id: string; read: unknown }>>,
  ]);
  const outsideOf = new Map(outside.map((r) => [`${r.venue}|${r.event_id}`, asJson<OutsideSummary>(r.read)]));
  const mediaOf = new Map(media.map((r) => [`${r.venue}|${r.event_id}`, asJson<MediaRead>(r.read)]));
  const { viewFor } = await import("../bet-media/media.server.ts");
  const rows: ViewRow[] = [];
  const marked: Array<{ e: PricedEvent; view: OutsideView }> = [];
  for (const e of events) {
    const k = `${e.venue}|${e.eventId}`;
    const o = outsideOf.get(k) ?? null;
    const m = mediaOf.get(k) ?? null;
    if (!o && !m) continue;
    const read = m && m.v === 1 && m.state === "coverage" ? m : null;
    const view = viewFor(e, read, o && Array.isArray(o.rows) ? o : null, now);
    // The forward mark's focus is fixed by its registered entry: the first outcome IN STORED PRICE ORDER that a
    // same-question source prices. The card orders a field that is not one-winner by money traded, so the mark's
    // focus can differ from the card's; the mark follows the entry.
    if (view && view.n > 0) {
      const byPrice = [...e.outcomes].sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
      const markView = byPrice.every((x, i) => x.id === e.outcomes[i].id) ? view : viewFor({ ...e, outcomes: byPrice }, read, o && Array.isArray(o.rows) ? o : null, now);
      if (markView && markView.n > 0) marked.push({ e, view: markView });
    }
    const row = rowOf(e.venue, e.eventId, view, read?.n7 ?? 0, at);
    if (row) rows.push(row);
  }
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500).map((r) => ({ venue: r.venue, event_id: r.eventId, at, version: OUTSIDE_VIEW_VERSION, outcome_id: r.outcomeId, label: r.label.slice(0, 200), market: r.market, chance: r.chance, gap: r.gap, cost: r.cost, spread: r.spread, sources: r.sources, proxies: r.proxies, weight: r.weight, verdict: r.verdict, beyond: r.beyond, stale: r.stale, coverage7: r.coverage7, stance_yes: r.stanceYes, stance_no: r.stanceNo, stance_neutral: r.stanceNeutral, stance_word: r.stanceWord }));
    await sql.query(
      `insert into bet_outside_view (${COLS})
       select ${COLS} from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, at timestamptz, version integer, outcome_id text, label text, market double precision, chance double precision, gap double precision, cost double precision, spread double precision, sources integer, proxies integer, weight double precision, verdict text, beyond boolean, stale integer, coverage7 integer, stance_yes integer, stance_no integer, stance_neutral integer, stance_word text)
       on conflict (venue, event_id) do update set at = excluded.at, version = excluded.version, outcome_id = excluded.outcome_id, label = excluded.label, market = excluded.market, chance = excluded.chance, gap = excluded.gap, cost = excluded.cost, spread = excluded.spread, sources = excluded.sources, proxies = excluded.proxies, weight = excluded.weight, verdict = excluded.verdict, beyond = excluded.beyond, stale = excluded.stale, coverage7 = excluded.coverage7, stance_yes = excluded.stance_yes, stance_no = excluded.stance_no, stance_neutral = excluded.stance_neutral, stance_word = excluded.stance_word`,
      [JSON.stringify(part)],
    );
  }
  await sql.query(`delete from bet_outside_view where at < $1::timestamptz`, [at]);
  const withView = rows.filter((r) => r.chance != null && r.sources > 0).length;
  const marks = await writeViewMarks(sql, marked, now).catch((e: unknown) => `view marks failed: ${e instanceof Error ? e.message : "unknown"}`);
  // outside1: the ladder's forward record (2026-12-22-outside1-ladder-forward), once a day from 12:00 UTC, after the rows above.
  const ladder = deps.ladder === false ? "" : `; ${await import("../outside1/ladder.server.ts").then((m) => m.writeLadderMarks(sql, now)).catch((e: unknown) => `ladder marks failed: ${e instanceof Error ? e.message : "unknown"}`)}`;
  return `outside views: ${rows.length} of ${events.length} events have outside evidence (${withView} with an outside view, ${rows.filter((r) => r.coverage7 > 0).length} with coverage, ${rows.filter((r) => r.beyond).length} gaps beyond fees and spread); ${marks}${ladder}`;
}

/** Every stored row, by "venue|eventId". A few hundred small rows; an absent table or an empty one reads as no rows. */
export async function viewRows(sql: Sql, venue?: string): Promise<Map<string, ViewRow>> {
  const rows = (await sql.query(`select ${COLS} from bet_outside_view where version = $1 ${venue === "kalshi" || venue === "polymarket" ? "and venue = $2" : ""}`, venue === "kalshi" || venue === "polymarket" ? [OUTSIDE_VIEW_VERSION, venue] : [OUTSIDE_VIEW_VERSION]).catch(() => [])) as Array<Record<string, unknown>>;
  const out = new Map<string, ViewRow>();
  for (const r of rows) {
    const venueOf = String(r.venue);
    const eventId = String(r.event_id);
    out.set(`${venueOf}|${eventId}`, { venue: venueOf, eventId, at: r.at instanceof Date ? r.at.toISOString() : new Date(String(r.at)).toISOString(), outcomeId: String(r.outcome_id), label: String(r.label ?? ""), market: num(r.market), chance: num(r.chance), gap: num(r.gap), cost: num(r.cost), spread: num(r.spread), sources: Number(r.sources) || 0, proxies: Number(r.proxies) || 0, weight: Number(r.weight) || 0, verdict: String(r.verdict) as ViewRow["verdict"], beyond: r.beyond === true, stale: Number(r.stale) || 0, coverage7: Number(r.coverage7) || 0, stanceYes: Number(r.stance_yes) || 0, stanceNo: Number(r.stance_no) || 0, stanceNeutral: Number(r.stance_neutral) || 0, stanceWord: String(r.stance_word) as ViewRow["stanceWord"] });
  }
  return out;
}

/**
 * The forward record for registered test 2026-12-12-bet-outside-view-forward: once per UTC day, at the first run at or
 * after 12:00 UTC, one row per event with at least one same-question source (the view's own focus outcome, its stored
 * quote and fee rate, and the view as computed now). Rows are never rewritten: a second run the same day inserts
 * nothing (on conflict do nothing). Exported for the test.
 */
export async function writeViewMarks(sql: Sql, marked: ReadonlyArray<{ e: PricedEvent; view: OutsideView }>, now: number): Promise<string> {
  const d = new Date(now);
  if (d.getUTCHours() < 12) return "view marks wait for 12:00 UTC";
  const day = d.toISOString().slice(0, 10);
  const [{ n }] = (await sql.query(`select count(*)::int as n from bet_view_marks where day = $1::date`, [day])) as Array<{ n: number }>;
  if (n > 0) return `view marks written today (${n})`;
  const rows = marked.map(({ e, view: v }) => {
    const o = e.outcomes.find((x) => x.id === v.outcomeId);
    return { venue: e.venue, event_id: e.eventId, version: OUTSIDE_VIEW_VERSION, subject: e.subject, closes_at: e.closesAt, outcome_id: v.outcomeId, label: v.label.slice(0, 200), price: v.market, bid: v.bid, ask: v.ask, fee_rate: o?.feeRate ?? null, chance: v.chance, n: v.n, spread: v.spread, weight: v.weight, cost: v.cost, gap: v.gap, verdict: v.verdict, sources: v.sources.map((x) => ({ source: x.source, kind: x.kind, chance: x.chance, weight: x.weight, ageHours: x.ageHours, asOf: x.asOf })) };
  });
  if (!rows.length) return "no view marks to write";
  let written = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const inserted = (await sql.query(
      `insert into bet_view_marks (venue, event_id, day, at, version, subject, closes_at, outcome_id, label, price, bid, ask, fee_rate, chance, n, spread, weight, cost, gap, verdict, sources)
       select x.venue, x.event_id, $2::date, $3::timestamptz, x.version, x.subject, x.closes_at, x.outcome_id, x.label, x.price, x.bid, x.ask, x.fee_rate, x.chance, x.n, x.spread, x.weight, x.cost, x.gap, x.verdict, x.sources
       from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, version integer, subject text, closes_at timestamptz, outcome_id text, label text, price double precision, bid double precision, ask double precision, fee_rate double precision, chance double precision, n integer, spread double precision, weight double precision, cost double precision, gap double precision, verdict text, sources jsonb)
       on conflict (venue, event_id, day) do nothing returning event_id`,
      [JSON.stringify(rows.slice(i, i + 500)), day, d.toISOString()],
    )) as unknown[];
    written += inserted.length;
  }
  return `${written} view marks for ${day}`;
}

/** The two registered judgements and their fixed dates (research/register.json). */
export const VIEW_JUDGE = Object.freeze({
  history: { id: "2026-12-12-bet-outside-view-history", key: "bet-view-grade-history", judgeOn: "2026-12-31", from: "2026-12-02", marksBy: "2026-12-13", settledBy: "2026-12-30" },
  forward: { id: "2026-12-12-bet-outside-view-forward", key: "bet-view-grade-forward", judgeOn: "2027-06-30", from: "2026-12-12", marksBy: "2027-06-15", settledBy: "2027-06-29" },
});

export async function resultsFor(sql: Sql, keys: ReadonlyArray<{ venue: string; id: string }>): Promise<Map<string, import("./view-grade.ts").GradeResult>> {
  const out = new Map<string, import("./view-grade.ts").GradeResult>();
  for (let i = 0; i < keys.length; i += 5000) {
    const part = keys.slice(i, i + 5000);
    const rows = (await sql.query(`select r.venue, r.id, r.yes, r.checked_at from bet_results r join unnest($1::text[], $2::text[]) as k(venue, id) on r.venue = k.venue and r.id = k.id`, [part.map((k) => k.venue), part.map((k) => k.id)])) as Array<{ venue: string; id: string; yes: boolean | null; checked_at: unknown }>;
    for (const r of rows) out.set(`${r.venue}|${r.id}`, { yes: r.yes, at: r.checked_at instanceof Date ? r.checked_at.toISOString() : new Date(String(r.checked_at)).toISOString() });
  }
  return out;
}

/** The history entry's marks and the stored rows they are made of, for its judge and for the two readings kept beside it (audit34). */
export async function historyRows(sql: Sql): Promise<{ marks: import("./view-grade.ts").GradeMark[]; refs: import("./view-history.ts").RefRow[]; crowds: import("./view-history.ts").CrowdRow[] }> {
  const j = VIEW_JUDGE.history;
  const { historyMarks } = await import("./view-history.ts");
  const iso = (x: unknown) => (x instanceof Date ? x.toISOString() : x == null ? "" : new Date(String(x)).toISOString());
  const refs = ((await sql.query(`select venue, id, family, day::text as day, at, event_id, p, source_as_of, bid, ask, fee_rate from bet_refs where day >= $1::date and day <= $2::date`, [j.from, j.marksBy])) as Array<Record<string, unknown>>)
    .map((r) => ({ venue: String(r.venue), id: String(r.id), family: String(r.family), day: String(r.day), at: iso(r.at), eventId: String(r.event_id ?? ""), p: Number(r.p), sourceAsOf: String(r.source_as_of ?? ""), bid: num(r.bid), ask: num(r.ask), feeRate: num(r.fee_rate) }));
  const crowds = ((await sql.query(`select venue, id, source, day::text as day, at, event_id, chance, source_as_of, bid, ask from outside_marks where source = 'predictit' and day >= $1::date and day <= $2::date`, [j.from, j.marksBy])) as Array<Record<string, unknown>>)
    .map((r) => ({ venue: String(r.venue), id: String(r.id), source: String(r.source), day: String(r.day), at: iso(r.at), eventId: String(r.event_id ?? ""), chance: Number(r.chance), sourceAsOf: String(r.source_as_of ?? ""), bid: num(r.bid), ask: num(r.ask) }));
  return { marks: historyMarks(refs, crowds), refs, crowds };
}

/**
 * Each registered judgement, ONCE, at the first bets run on or after its judge date: the grade is written to kv under
 * its key and never recomputed. Before the date it does nothing (one kv read). Exported for the test.
 */
export async function judgeViewTests(sql: Sql, now = Date.now()): Promise<string> {
  const [{ gradeViewMarks }, { isLateRow }] = await Promise.all([import("./view-grade.ts"), import("../game-start.ts")]);
  const today = new Date(now).toISOString().slice(0, 10);
  const said: string[] = [];
  for (const which of ["history", "forward"] as const) {
    const j = VIEW_JUDGE[which];
    if (today < j.judgeOn) continue;
    const [had] = (await sql.query(`select 1 from kv where key = $1`, [j.key])) as unknown[];
    if (had) continue;
    let marks: import("./view-grade.ts").GradeMark[];
    if (which === "history") {
      marks = (await historyRows(sql)).marks;
    } else {
      const [{ newestLines }, { rowStart }] = await Promise.all([import("../game-start.server.ts"), import("../game-start.ts")]);
      const lines = await newestLines(sql).catch(() => new Map<string, string>());
      const rows = (await sql.query(`select venue, event_id, day::text as day, version, subject, outcome_id, at, price, bid, ask, fee_rate, chance, n, weight, gap, verdict, sources from bet_view_marks where version = 1 and day <= $1::date`, [j.marksBy])) as Array<Record<string, unknown>>;
      marks = rows.map((r) => ({ venue: String(r.venue), eventId: String(r.event_id), day: String(r.day), version: Number(r.version), subject: String(r.subject ?? ""), outcomeId: String(r.outcome_id), price: num(r.price), bid: num(r.bid), ask: num(r.ask), feeRate: num(r.fee_rate), chance: num(r.chance), n: Number(r.n) || 0, weight: Number(r.weight) || 0, gap: num(r.gap), verdict: String(r.verdict), sources: (asJson<Array<{ source: string; kind: string; weight: number }>>(r.sources) ?? []).map((s) => ({ source: String(s.source), kind: String(s.kind), weight: Number(s.weight) || 0 })), start: rowStart([{ venue: String(r.venue), id: String(r.outcome_id) }], new Date(r.at as string).getTime(), lines) }));
    }
    const results = await resultsFor(sql, [...new Map(marks.map((m) => [`${m.venue}|${m.outcomeId}`, { venue: m.venue, id: m.outcomeId }])).values()]);
    const grade = gradeViewMarks(marks, results, { version: 1, marksBy: j.marksBy, settledBy: j.settledBy });
    // algo27 (register 2026-12-30-algo27-prices-during-games, rule 6): the forward record is read once more without its late games' rows. It decides nothing.
    const late = marks.filter((m) => isLateRow(m.start)).length;
    const beside = late ? { withoutLateGames: { marksLeftOut: late, cells: gradeViewMarks(marks, results, { version: 1, marksBy: j.marksBy, settledBy: j.settledBy, withoutLateGames: true }).cells } } : {};
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [j.key, JSON.stringify({ registerId: j.id, judgedOn: today, ...grade, ...beside })]);
    said.push(`${j.id}: ${grade.events} events, ${grade.settledEvents} settled; ${grade.cells.map((c) => `${c.id} ${c.verdict} (n ${c.n})`).join(", ")}`);
  }
  return said.length ? `view tests judged: ${said.join("; ")}` : "view tests: nothing to judge yet";
}
