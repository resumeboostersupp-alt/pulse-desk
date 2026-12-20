// bets7: the job of the two backtests (2026-12-20-bets7-history-v2-backtest, 2026-12-20-bets7-time-decay-backtest),
// run as its own /api/jobs mode (mode=bets7-history, .github/workflows/bets7-history.yml, inside the database's write
// window). Store only: bet_marks, bet_results, bet_mark_events, bets (fee rates) and kv. No exchange or other host is
// asked, and it takes nothing from the collector's grade lane.
//
// Each run on or after the judge time: (1) reads the observations (per settled bet and hours band, its first mark) and
// the bets5 record marks; (2) the first time only, judges both backtests and keeps them in kv bets7-history-v2-judged,
// never again; (3) every run, keeps the v2 cells as of now with the kept judgement in kv bets7-history-v2 for the boards.
import type { Sql } from "./db.ts";
import { subjectOf } from "./bets-board.ts";
import { HISTORY_V2, judgeV2, liveCells, timeDecayGrid, type GridJudgement, type HistoryGate, type Obs, type V1Mark, type V2Judgement } from "./bets7.ts";

export const GATE_KEY = "bets7-history-v2";
export const JUDGED_KEY = "bets7-history-v2-judged";

const stem = `case when m.venue = 'kalshi' and position('-' in m.id) > 0 then regexp_replace(m.id, '-[^-]*$', '') end`;

/** Per settled bet and hours band, its first mark written before the cutoff (times as epoch seconds). */
export const OBS_SQL = `select distinct on (m.venue, m.id, m.hb) m.venue, m.id, m.hb,
    extract(epoch from m.marked_at)::float8 as marked_s, extract(epoch from m.closes_at)::float8 as closes_s,
    extract(epoch from r.checked_at)::float8 as checked_s, m.price, m.bid, m.ask, m.category,
    coalesce(m.fee_rate, b.fee_rate) as fee_rate, r.yes,
    coalesce(e.event_id, b.event_id, ${stem}, m.id) as question
  from (select x.*, case when x.h < 24 then 0 when x.h < 72 then 1 when x.h < 168 then 2 when x.h < 336 then 3 else 4 end as hb
          from (select bm.*, extract(epoch from (bm.closes_at - bm.marked_at)) / 3600.0 as h from bet_marks bm
                 where bm.marked_at is not null and bm.marked_at < $1::timestamptz) x
         where x.h >= 6 and x.h <= 1080) m
  join bet_results r on r.venue = m.venue and r.id = m.id
  left join bet_mark_events e on e.venue = m.venue and e.id = m.id
  left join bets b on b.venue = m.venue and b.id = m.id
  where r.yes is not null
  order by m.venue, m.id, m.hb, m.marked_at`;

/** The bets5 record's marks (bet-value.server.ts RECORD_SQL) with the time each result was written, for the control. */
export const V1_SQL = `select distinct on (m.venue, m.id) m.venue, m.id, extract(epoch from r.checked_at)::float8 as checked_s,
    m.price, m.bid, m.ask, m.category, coalesce(m.fee_rate, b.fee_rate) as fee_rate, r.yes,
    coalesce(e.event_id, b.event_id, ${stem}, m.id) as question
  from bet_marks m join bet_results r on r.venue = m.venue and r.id = m.id
  left join bet_mark_events e on e.venue = m.venue and e.id = m.id
  left join bets b on b.venue = m.venue and b.id = m.id
  where r.yes is not null and m.day <= (m.closes_at - interval '1 day')::date
  order by m.venue, m.id, m.day desc`;

const num = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

export function obsOf(raw: ReadonlyArray<Record<string, unknown>>): Obs[] {
  const out: Obs[] = [];
  for (const r of raw) {
    const price = num(r.price), bid = num(r.bid), ask = num(r.ask), marked = num(r.marked_s), closes = num(r.closes_s), checked = num(r.checked_s), hb = num(r.hb);
    if (price == null || bid == null || ask == null || marked == null || closes == null || checked == null || hb == null) continue;
    out.push({ venue: String(r.venue), id: String(r.id), question: String(r.question ?? r.id), subject: subjectOf(String(r.category ?? "")), hb, markedAt: marked * 1000, closesAt: closes * 1000, checkedAt: checked * 1000, price, bid, ask, feeRate: num(r.fee_rate), yes: r.yes === true });
  }
  return out;
}

export function v1Of(raw: ReadonlyArray<Record<string, unknown>>): V1Mark[] {
  const out: V1Mark[] = [];
  for (const r of raw) {
    const price = num(r.price), bid = num(r.bid), ask = num(r.ask), checked = num(r.checked_s);
    if (price == null || bid == null || ask == null || checked == null) continue;
    out.push({ venue: String(r.venue), question: String(r.question ?? r.id), subject: subjectOf(String(r.category ?? "")), checkedAt: checked * 1000, price, bid, ask, feeRate: num(r.fee_rate), yes: r.yes === true });
  }
  return out;
}

export type Judged = { v2: V2Judgement; grid: GridJudgement; at: string };
export type HistoryJobRun = { ran: boolean; judgedNow: boolean; observations: number; cells: number; note: string };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The grid kept compact: every cell's figures, rounded. */
function compactGrid(g: GridJudgement) {
  const r = (x: number | null) => (x == null ? null : Math.round(x * 1e4) / 1e4);
  return { ...g, cells: g.cells.map((c) => ({ ...c, price: r(c.price), won: r(c.won), gap: r(c.gap), gapT: r(c.gapT), mean: r(c.mean), t: r(c.t), early: { ...c.early, mean: r(c.early.mean), t: r(c.early.t) }, late: { ...c.late, mean: r(c.late.mean), t: r(c.late.t) } })), passed: g.passed.map((c) => ({ venue: c.venue, pb: c.pb, hb: c.hb, mean: r(c.mean), t: r(c.t) })) };
}

export async function runHistoryJob(sql: Sql, opts: { now?: number } = {}): Promise<HistoryJobRun> {
  const now = opts.now ?? Date.now();
  if (now < Date.parse(HISTORY_V2.judgeFrom)) return { ran: false, judgedNow: false, observations: 0, cells: 0, note: `bets7 history: waits for ${HISTORY_V2.judgeFrom} (the registered judge time); nothing read.` };
  const obs = obsOf((await sql.query(OBS_SQL, [HISTORY_V2.cutoff])) as unknown as Array<Record<string, unknown>>);
  const kvSet = (key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
  const [kept] = (await sql.query(`select value from kv where key = $1`, [JUDGED_KEY])) as unknown as Array<{ value: unknown }>;
  let judged: Judged;
  let judgedNow = false;
  if (kept) judged = asJson<Judged>(kept.value);
  else {
    const v1 = v1Of((await sql.query(V1_SQL)) as unknown as Array<Record<string, unknown>>);
    judged = { v2: judgeV2(obs, v1), grid: compactGrid(timeDecayGrid(obs)) as unknown as GridJudgement, at: new Date(now).toISOString() };
    // Once only: a second writer finds the row and keeps the first.
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [JUDGED_KEY, JSON.stringify(judged)]);
    const [again] = (await sql.query(`select value from kv where key = $1`, [JUDGED_KEY])) as unknown as Array<{ value: unknown }>;
    judged = again ? asJson<Judged>(again.value) : judged;
    judgedNow = true;
  }
  // bets8: 2026-12-20-bets8-history-v3-backtest (the gap against each side's own price), judged once on the same
  // observations, with the v2 replay's band positions beside it; kept in kv bets8-history-v3-judged, never again.
  const v3 = await import("./bets8.ts");
  const [v3Kept] = (await sql.query(`select value from kv where key = $1`, [v3.V3_JUDGED_KEY])) as unknown as Array<{ value: unknown }>;
  let v3Line = v3Kept ? (asJson<{ line?: string }>(v3Kept.value)?.line ?? "") : "";
  if (!v3Kept) {
    const { replay } = await import("./bets7.ts");
    const j = { ...v3.judgeV3(obs, replay(obs, []).v2), at: new Date(now).toISOString() };
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [v3.V3_JUDGED_KEY, JSON.stringify(j)]);
    v3Line = `${j.line} (judged now)`;
  }
  const cells = liveCells(obs);
  const gate: HistoryGate & { registerId: string; at: string; judgedAt: string } = { registerId: judged.v2.registerId, judged: true, void: judged.v2.void, passed: judged.v2.passed, cells: judged.v2.passed.length ? cells : {}, line: judged.v2.line, at: new Date(now).toISOString(), judgedAt: judged.at };
  await kvSet(GATE_KEY, gate);
  const note = `bets7 history: ${obs.length.toLocaleString("en-US")} observations${judgedNow ? " (judged now)" : ""}. History v2: ${judged.v2.line} Time decay: ${judged.grid.line} History v3 (bets8): ${v3Line}`;
  return { ran: true, judgedNow, observations: obs.length, cells: Object.keys(gate.cells).length, note };
}

/** The boards' view of the gate (kv bets7-history-v2); null before the first judged run. */
export async function historyGate(sql: Sql): Promise<HistoryGate | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [GATE_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  if (!row) return null;
  const v = asJson<Partial<HistoryGate> & { registerId?: string }>(row.value);
  if (!v || v.registerId !== "2026-12-20-bets7-history-v2-backtest" || v.judged !== true) return null;
  return { judged: true, void: v.void === true, passed: Array.isArray(v.passed) ? v.passed.filter((x) => Number.isInteger(x)) : [], cells: v.cells && typeof v.cells === "object" ? v.cells : {}, line: typeof v.line === "string" ? v.line : null };
}
