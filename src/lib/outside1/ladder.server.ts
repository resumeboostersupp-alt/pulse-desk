// outside1: the ladder's server half. Reads and writes the site's own database only; it asks no outside host.
//   keepRatesFrom  the base-rate classes from the value board's graded marks (RECORD_SQL rows it already read), in kv
//   writeLadderMarks  the forward record (register 2026-12-22-outside1-ladder-forward): once per UTC day, at the first
//                  bets run at or after 12:00 UTC, one row per open event with a ladder figure; never rewritten
//   readInventory  read only, for /api/jobs?outside1=inventory: every open event by family, which rung it has now
//                  and, without one, why; the before figure (the stored outside view alone) beside the after one
//   readForward    read only, for /api/jobs?outside1=forward: the forward record's counts and, from its judge date,
//                  the registered grade (printed, never stored here)
import type { Sql } from "../db.ts";
import { FAMILIES, LADDER_IDS, LADDER_VERSION, buildBaseRates, familyOf, ladderOf, rateOf, scoreCells, type BaseRates, type Family, type Ladder, type LadderMark, type RateCell, type Unit } from "./ladder.ts";
import { addedRecordLine, passesFor } from "./ladder-record.ts";

const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
export const RATES_KEY = "bet-base-rates:v1";

/** Raw RECORD_SQL rows to the ladder's marks. */
export function marksFromRecord(raw: ReadonlyArray<Record<string, unknown>>): LadderMark[] {
  const out: LadderMark[] = [];
  for (const r of raw) {
    const price = num(r.price);
    if (price == null || typeof r.yes !== "boolean") continue;
    out.push({ venue: String(r.venue), id: String(r.id), question: String(r.question ?? r.id), category: String(r.category ?? ""), day: String(r.day ?? ""), closesAt: String(r.closes_at ?? ""), price, yes: r.yes });
  }
  return out;
}

const isRates = (x: unknown): x is BaseRates => x != null && typeof x === "object" && (x as BaseRates).v === 1 && typeof (x as BaseRates).cells === "object";

/**
 * Keeps the base-rate table worked out from the value board's own record rows (bet-value.server.ts valueRecord hands
 * them over when it works the record out again, at most every six hours): no query of its own.
 */
export async function keepRatesFrom(sql: Pick<Sql, "query">, raw: ReadonlyArray<Record<string, unknown>>, now = Date.now()): Promise<BaseRates> {
  const t = buildBaseRates(marksFromRecord(raw), new Date(now).toISOString());
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [RATES_KEY, JSON.stringify(t)]);
  return t;
}

/** Kept copy only (no recompute): what a page reads. */
export async function keptRates(sql: Pick<Sql, "query">): Promise<BaseRates | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [RATES_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  if (!row) return null;
  try {
    const v = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
    return isRates(v) ? v : null;
  } catch {
    return null;
  }
}

export type LadderEvent = { venue: string; eventId: string; title: string; category: string; closesAt: string | null; exclusive: boolean; outcomes: Array<{ id: string; label: string; price: number | null; bid: number | null; ask: number | null; feeRate: number | null; category: string }> };

/** Open events from the stored board, the outcomes in the outside step's order (view.server.ts openEventsPriced), with each market's category kept. */
export async function openLadderEvents(sql: Sql, now: number): Promise<LadderEvent[]> {
  const [{ storedBoard }, { dollarsDay }] = await Promise.all([import("../bets-board.server.ts"), import("../bets-board.ts")]);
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
  const out: LadderEvent[] = [];
  for (const list of groups.values()) {
    const head = list[0];
    const exclusive = list.some((r) => r.exclusive) && list.length > 1;
    const sorted = [...list].sort((a, b) => (exclusive ? (b.price ?? -1) - (a.price ?? -1) : dollarsDay(b) - dollarsDay(a)) || a.outcome.localeCompare(b.outcome, "en"));
    out.push({ venue: head.venue, eventId: head.eventId || head.id, title: head.event, category: head.category ?? "", closesAt: list.map((r) => r.closesAt).filter((x): x is string => !!x).sort()[0] ?? null, exclusive, outcomes: sorted.slice(0, 40).map((r) => ({ id: r.id, label: r.outcome || r.event, price: r.price, bid: r.bid, ask: r.ask, feeRate: r.feeRate ?? null, category: r.category ?? "" })) });
  }
  return out;
}

export type ViewLite = { outcomeId: string; chance: number | null; sources: number; at: string; cost: number | null; beyond: boolean; proxies: number; coverage7: number; stale: number; weight: number };

/** The ladder of one stored event: the focus is the stored outside view's outcome when it has one, else the first listed outcome. */
export function eventLadder(e: LadderEvent, view: ViewLite | undefined, rates: BaseRates | null, now: number): { ladder: Ladder; family: Family; focus: LadderEvent["outcomes"][number] | null } {
  const focus = (view && view.chance != null && view.sources > 0 ? e.outcomes.find((o) => o.id === view.outcomeId) : undefined) ?? e.outcomes[0] ?? null;
  const family = familyOf(focus?.category ?? e.category, e.title);
  const ladder = ladderOf({
    venue: e.venue,
    family,
    outcome: focus ? { id: focus.id, label: focus.label, price: focus.price, category: focus.category } : null,
    view: view && focus && view.outcomeId === focus.id ? { chance: view.chance, sources: view.sources, at: view.at, cost: view.cost, beyond: view.beyond, proxies: view.proxies, stale: view.stale } : null,
    rates,
    field: e.exclusive ? { n: e.outcomes.length } : null,
    passes: passesFor,
    added: addedRecordLine,
    now,
  });
  return { ladder, family, focus };
}

/** Why an event the stored outside view leaves empty is empty (the before figure's reasons). */
export function beforeReason(view: ViewLite | undefined): "related only" | "source stale or too thin" | "media only" | "no same-question source found" | null {
  if (view && view.chance != null && view.sources > 0) return view.weight < 0.4 || view.stale > 0 ? "source stale or too thin" : null;
  if (view && view.proxies > 0) return "related only";
  if (view && view.coverage7 > 0) return "media only";
  return "no same-question source found";
}

const lite = (m: Map<string, import("../bet-outside/view-board.ts").ViewRow>): Map<string, ViewLite> => new Map([...m].map(([k, r]) => [k, { outcomeId: r.outcomeId, chance: r.chance, sources: r.sources, at: r.at, cost: r.cost, beyond: r.beyond, proxies: r.proxies, coverage7: r.coverage7, stale: r.stale, weight: r.weight }]));

/** Read only: the inventory before and after, by venue and family. */
export async function readInventory(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const [{ viewRows }, events, rates] = await Promise.all([import("../bet-outside/view.server.ts"), openLadderEvents(sql, now), keptRates(sql)]);
  const views = lite(await viewRows(sql));
  type Row = { events: number; before: Record<string, number>; after: Record<string, number>; none: Record<string, number> };
  const by = new Map<string, Row>();
  const put = (k: string) => by.get(k) ?? (by.set(k, { events: 0, before: {}, after: {}, none: {} }), by.get(k)!);
  const inc = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1);
  for (const e of events) {
    const v = views.get(`${e.venue}|${e.eventId}`);
    const { ladder, family } = eventLadder(e, v, rates, now);
    for (const key of [`${e.venue}|${family}`, `${e.venue}|all`, `all|${family}`, "all|all"]) {
      const r = put(key);
      r.events++;
      const why = beforeReason(v);
      inc(r.before, why == null ? "outside view (a or b)" : why);
      const best = ladder.best;
      inc(r.after, best ? `${best.id}${best.record === "passes" ? " (passing record)" : " (context)"}` : "none");
      if (!best) inc(r.none, ladder.none ?? "no outside evidence");
    }
  }
  const share = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);
  const table = [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([k, r]) => {
    const [venue, family] = k.split("|");
    return { venue, family, events: r.events, before: Object.fromEntries(Object.entries(r.before).map(([w, n]) => [w, { n, pct: share(n, r.events) }])), after: Object.fromEntries(Object.entries(r.after).map(([w, n]) => [w, { n, pct: share(n, r.events) }])), noneWhy: r.none };
  });
  return { ok: true, readAt: new Date(now).toISOString(), version: LADDER_VERSION, events: events.length, rates: rates ? { at: rates.at, settled: rates.settled, from: rates.from, to: rates.to, classes: Object.keys(rates.cells).length } : null, families: FAMILIES, table };
}

// ------------------------------------------------------------------ the forward record

export const FORWARD = Object.freeze({ judgeOn: "2027-03-22", lastOn: "2027-06-30" });

/** One forward row per event with a ladder figure. Pure; exported for the test. */
export function forwardRows(events: readonly LadderEvent[], views: ReadonlyMap<string, ViewLite>, rates: BaseRates | null, now: number) {
  const out: Array<Record<string, unknown>> = [];
  for (const e of events) {
    const v = views.get(`${e.venue}|${e.eventId}`);
    const { ladder, family, focus } = eventLadder(e, v, rates, now);
    if (!ladder.best || !focus) continue;
    const c = ladder.rungs.find((r) => r.id === "c");
    const a = ladder.rungs.find((r) => r.id === "a");
    const d = ladder.rungs.find((r) => r.id === "d");
    // outside2 (register 2026-12-22-outside2-ladder-forward-versions): a row whose base figure comes from a class version 1
    // does not have (the extreme bands, the pooled class) is written as version 2, never graded with version 1's rows.
    const version = c?.level === "extreme" || c?.level === "pooled" ? 2 : LADDER_VERSION;
    out.push({ venue: e.venue, event_id: e.eventId, version, family, closes_at: e.closesAt, outcome_id: focus.id, price: focus.price, bid: focus.bid, ask: focus.ask, fee_rate: focus.feeRate, best: ladder.best.id, best_chance: ladder.best.chance, view_chance: a?.chance ?? null, view_n: a?.n ?? null, base_chance: c?.chance ?? null, base_n: c?.n ?? null, base_class: c ? c.rule.slice(0, 200) : null, even_chance: d?.chance ?? null });
  }
  return out;
}

export async function writeLadderMarks(sql: Pick<Sql, "query">, now = Date.now(), deps: { events?: readonly LadderEvent[]; views?: ReadonlyMap<string, ViewLite>; rates?: BaseRates | null } = {}): Promise<string> {
  const d = new Date(now);
  if (d.getUTCHours() < 12) return "ladder marks wait for 12:00 UTC";
  const day = d.toISOString().slice(0, 10);
  const [{ n }] = (await sql.query(`select count(*)::int as n from bet_ladder_marks where day = $1::date`, [day])) as Array<{ n: number }>;
  if (n > 0) return `ladder marks written today (${n})`;
  const [events, views, rates] = await Promise.all([deps.events ?? openLadderEvents(sql as Sql, now), deps.views ?? import("../bet-outside/view.server.ts").then(async (m) => lite(await m.viewRows(sql as Sql))), deps.rates !== undefined ? deps.rates : keptRates(sql)]);
  const rows = forwardRows(events, views, rates, now);
  if (!rows.length) return "no ladder marks to write";
  let written = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const inserted = (await sql.query(
      `insert into bet_ladder_marks (venue, event_id, day, at, version, family, closes_at, outcome_id, price, bid, ask, fee_rate, best, best_chance, view_chance, view_n, base_chance, base_n, base_class, even_chance)
       select x.venue, x.event_id, $2::date, $3::timestamptz, x.version, x.family, x.closes_at, x.outcome_id, x.price, x.bid, x.ask, x.fee_rate, x.best, x.best_chance, x.view_chance, x.view_n, x.base_chance, x.base_n, x.base_class, x.even_chance
       from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, version integer, family text, closes_at timestamptz, outcome_id text, price double precision, bid double precision, ask double precision, fee_rate double precision, best text, best_chance double precision, view_chance double precision, view_n integer, base_chance double precision, base_n integer, base_class text, even_chance double precision)
       on conflict (venue, event_id, day) do nothing returning event_id`,
      [JSON.stringify(rows.slice(i, i + 500)), day, d.toISOString()],
    )) as unknown[];
    written += inserted.length;
  }
  return `${written} ladder marks for ${day}`;
}

/**
 * Forward units of one rung: each event once, at its first mark with that rung's figure, graded from bet_results. algo12: that
 * first mark is the event's one unit whether or not it can be graded, so `marks` must hold the unsettled ones too; before, an
 * event whose first mark had no answer or a price near 0 or 1 was graded at a later mark instead. Pure.
 */
export function forwardUnits(marks: ReadonlyArray<Record<string, unknown>>, results: ReadonlyMap<string, boolean>, rung: "a" | "c", settledBy: string): Unit[] {
  const col = rung === "a" ? "view_chance" : "base_chance";
  const seen = new Set<string>();
  const out: Unit[] = [];
  for (const m of [...marks].sort((a, b) => String(a.day).localeCompare(String(b.day)))) {
    const k = `${m.venue}|${m.event_id}`;
    const chance = num(m[col]);
    const price = num(m.price);
    if (seen.has(k) || chance == null) continue;
    seen.add(k);
    if (price == null || price <= 0.02 || price >= 0.98) continue;
    const y = results.get(`${m.venue}|${m.outcome_id}`);
    if (y == null || String(m.settled_at ?? "").slice(0, 10) > settledBy) continue;
    out.push({ family: (FAMILIES as readonly string[]).includes(String(m.family)) ? (m.family as Family) : "other", question: k, day: String(m.day).slice(0, 10), market: price, rung: chance, y: y ? 1 : 0 });
  }
  return out;
}

/** The entry's 18 cells, two p values each, corrected together with the rest of the register. */
export function scoreForward(a: readonly Unit[], c: readonly Unit[], others: readonly number[]) {
  const ps = (units: readonly Unit[]) => scoreCells(units, []).flatMap((x) => [x.pMatch ?? 1, x.pBeat ?? 1]);
  return { a: scoreCells(a, [...others, ...ps(c)]), c: scoreCells(c, [...others, ...ps(a)]) };
}

/** Read only: the forward record's size; from its judge date, the registered grade, printed for the integrator to store. */
export async function readForward(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const today = new Date(now).toISOString().slice(0, 10);
  const [count] = (await sql.query(`select count(*)::int as marks, count(distinct (venue, event_id))::int as events, min(day)::text as first, max(day)::text as last from bet_ladder_marks where version = $1`, [LADDER_VERSION]).catch(() => [{ marks: 0 }])) as Array<Record<string, unknown>>;
  const base = { ok: true, registerId: LADDER_IDS.forward, judgeOn: FORWARD.judgeOn, lastOn: FORWARD.lastOn, record: count };
  if (today < FORWARD.judgeOn) return { ...base, grade: null, note: `not judged before ${FORWARD.judgeOn}` };
  const marks = (await sql.query(`select m.*, to_char(r.checked_at at time zone 'UTC', 'YYYY-MM-DD') as settled_at, r.yes from bet_ladder_marks m left join bet_results r on r.venue = m.venue and r.id = m.outcome_id where m.version = $1`, [LADDER_VERSION])) as Array<Record<string, unknown>>;
  const results = new Map(marks.filter((m) => m.yes != null).map((m) => [`${m.venue}|${m.outcome_id}`, m.yes === true]));
  // The register as it stands on the judge date (outside3/family.ts), and the entry's 18 cells as one family: each rung's p
  // values count against the other's.
  const { registerOthers } = await import("../outside3/record.server.ts");
  return { ...base, grade: scoreForward(forwardUnits(marks, results, "a", today), forwardUnits(marks, results, "c", today), await registerOthers()), note: "printed only: the integrator stores it once, in the results file" };
}

/** Read only (the dry run of the base rates): the table's size and a few classes, worked out now without keeping it. */
export async function readRatesDry(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const { RECORD_SQL } = await import("../bet-value.server.ts");
  const marks = marksFromRecord((await sql.query(RECORD_SQL)) as unknown as Array<Record<string, unknown>>);
  const t = buildBaseRates(marks, new Date(now).toISOString());
  const kept = await keptRates(sql);
  const top = Object.entries(t.cells).sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([k, c]: [string, RateCell]) => ({ class: k, sides: c.n, won: c.won, questions: c.q, share: Math.round((c.won / c.n) * 1000) / 1000 }));
  return { ok: true, settled: t.settled, from: t.from, to: t.to, classes: Object.keys(t.cells).length, kept: kept ? { at: kept.at, classes: Object.keys(kept.cells).length } : null, top, sample: rateOf(t, "kalshi", "KXHIGHNY-X-B1", "Climate and Weather", 0.25) };
}

