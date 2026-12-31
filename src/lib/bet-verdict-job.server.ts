// bets5: the recording and grading job of register 2026-12-14-bets5-verdict-forward, run as its own /api/jobs mode
// (mode=bets5-verdicts, .github/workflows/bets5-verdicts.yml, twice an hour inside the database's write window). It is
// NOT a collector step and takes no time from the grade lane. Store only: the board as the site shows it (the stored
// list with the hot quotes, bets-board.server.ts displayBoard), the verdict context (kv), bet_results. No exchange or
// other host is asked.
//
// Each call: (1) writes every BUY verdict on an open market once per market, edge kind and side (on conflict nothing is
// rewritten); (2) grades, once, every written verdict whose market (both legs for a cross gap) has a result; (3) keeps
// the record in kv bets5-verdict-record for the pages; (4) on or after the judge date writes the judgement ONCE into
// kv bets5-verdict-judged and never again.
import type { Sql } from "./db.ts";
import { subjectOf } from "./bets-board.ts";
import { rowStart } from "./game-start.ts";
import { JUDGE, VERDICT_ID, verdictRecord, type EdgeKind, type GradedVerdict } from "./bet-verdict.ts";
import { RECORD_KEY } from "./bet-verdict.server.ts";

export const JUDGED_KEY = "bets5-verdict-judged";
/** At most this many verdicts are graded a call (the oldest closes first). */
export const GRADE_PER_CALL = 2000;

export type VerdictJobRun = { ran: true; written: number; buys: number; graded: number; voided: number; judged: boolean; note: string };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const num = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const iso = (v: unknown): string | null => {
  if (v == null) return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Grades one written row from its results: null when a needed result is missing (wait), voided when one is void. */
export function gradeRow(r: { kind: string; side: string; cost: number; other_side: string | null; other_cost: number | null; placebo_cost: number | null }, yes: boolean | null | undefined, otherYes: boolean | null | undefined): { result: number | null; placebo: number | null; voided: boolean } | null {
  if (yes === undefined) return null;
  if (r.kind === "cross" || r.kind === "ladder") {
    if (otherYes === undefined) return null;
    if (yes === null || otherYes === null || r.other_cost == null || !r.other_side) return { result: null, placebo: null, voided: true };
    const here = (r.side === "yes") === yes ? 1 : 0;
    const there = (r.other_side === "yes") === otherYes ? 1 : 0;
    return { result: here + there - r.cost - r.other_cost, placebo: null, voided: false };
  }
  if (yes === null) return { result: null, placebo: null, voided: true };
  const won = (r.side === "yes") === yes;
  return { result: (won ? 1 : 0) - r.cost, placebo: r.placebo_cost == null ? null : (won ? 0 : 1) - r.placebo_cost, voided: false };
}

/**
 * bets6: whether a graded row won, from its result and what was paid: a single side won when result + cost is its
 * dollar; a cross pair paid back when both legs together paid at least its dollar. Null when voided or unreadable.
 */
export function wonOf(r: { kind?: unknown; result?: unknown; cost?: unknown; other_cost?: unknown }): boolean | null {
  const result = num(r.result);
  const cost = num(r.cost);
  if (result == null || cost == null) return null;
  const pair = String(r.kind) === "cross" || String(r.kind) === "ladder";
  const paid = result + cost + (pair ? (num(r.other_cost) ?? NaN) : 0);
  return Number.isFinite(paid) ? paid > 0.5 : null;
}

export async function runVerdictJob(sql: Sql, opts: { now?: number } = {}): Promise<VerdictJobRun> {
  const now = opts.now ?? Date.now();
  // (1) Record: the verdicts the board shows now.
  const [{ displayBoard, rawVerdicts, ladderVerdicts }, { verdictContext, LADDER_RECORD_KEY }] = await Promise.all([import("./bets-board.server.ts"), import("./bet-verdict.server.ts")]);
  const s = await displayBoard(sql, now);
  const ctx = await verdictContext(sql, now).catch(() => null);
  // The registered rule's verdicts, not the board's shown ones (bets6 shows NO BET where $25 cannot fill): the record
  // keeps measuring the rule it registered.
  const verdicts = rawVerdicts(s, ctx, now);
  // bets6: the ladder BUYs the board shows (register 2026-12-19-bets6-ladder-forward), each pair from its easier rung.
  // (bets7: without the history gate, so the ladder record keeps its registered population.)
  const shown = ladderVerdicts(s, ctx, now);
  const byKey = new Map(s.rows.map((r) => [`${r.venue}|${r.id}`, r]));
  const cols: Record<string, unknown[]> = { venue: [], id: [], kind: [], side: [], event_id: [], subject: [], closes_at: [], price: [], fee: [], cost: [], edge: [], contracts: [], other_venue: [], other_id: [], other_side: [], other_cost: [], placebo_cost: [], reason: [] };
  let buys = 0;
  for (const [key, v] of verdicts) {
    if (v.call === "NO BET" || !v.kind) continue;
    const r = byKey.get(key);
    const e = v.edges.find((x) => x.kind === v.kind);
    if (!r || !e) continue;
    buys += 1;
    // A cross pair shows a verdict on both exchanges: written from its Kalshi listing only, so it counts once (register).
    if (e.kind === "cross" && r.venue !== "kalshi") continue;
    const row: Record<string, unknown> = { venue: r.venue, id: r.id, kind: e.kind, side: e.side, event_id: r.eventId, subject: subjectOf(r.category, r.event), closes_at: r.closesAt, price: e.price, fee: e.fee, cost: e.cost, edge: e.edge, contracts: e.contracts ?? null, other_venue: e.other?.venue ?? null, other_id: e.other?.id || null, other_side: e.other?.side ?? null, other_cost: e.other?.cost ?? null, placebo_cost: e.oppositeCost ?? null, reason: v.reason.slice(0, 400) };
    for (const c of Object.keys(cols)) cols[c].push(row[c]);
  }
  for (const [key, v] of shown) {
    if (v.call === "NO BET" || v.kind !== "ladder") continue;
    const r = byKey.get(key);
    const e = v.edges.find((x) => x.kind === "ladder");
    if (!r || !e || e.side !== "yes") continue;
    buys += 1;
    const row: Record<string, unknown> = { venue: r.venue, id: r.id, kind: "ladder", side: e.side, event_id: r.eventId, subject: subjectOf(r.category, r.event), closes_at: r.closesAt, price: e.price, fee: e.fee, cost: e.cost, edge: e.edge, contracts: e.contracts ?? null, other_venue: e.other?.venue ?? null, other_id: e.other?.id || null, other_side: e.other?.side ?? null, other_cost: e.other?.cost ?? null, placebo_cost: null, reason: v.reason.slice(0, 400) };
    for (const c of Object.keys(cols)) cols[c].push(row[c]);
  }
  // bets8: the two forward records (2026-12-20-bets8-history-v2-forward: the v2 history BUYs the boards SHOW, after the
  // bets7 gate; 2026-12-20-bets8-time-decay-forward: picks in the grid cells judged passed). Own kinds, so neither the
  // bets5 record nor the ladder record reads them.
  // buys14: without our own forecasts, so these records keep the verdicts they read before.
  const { recordVerdicts } = await import("./bets-board.server.ts");
  const { forwardRows, keptJudgement } = await import("./bets8.server.ts");
  const fwd = forwardRows(s.rows.filter((r) => verdicts.has(`${r.venue}|${r.id}`)), recordVerdicts(s, ctx, now), await keptJudgement(sql), now);
  for (const row of fwd) {
    for (const c of Object.keys(cols)) cols[c].push((row as unknown as Record<string, unknown>)[c]);
  }
  // algo28: when each price behind the row was read (migration 0392). Kept, never a reason to leave a row out.
  const { hasColumn } = await import("./game-start.server.ts");
  const aged = cols.venue.length > 0 && (await hasColumn(sql, "bet_verdicts", "quote_at").catch(() => false));
  if (aged) {
    cols.quote_at = cols.id.map((id, i) => iso(byKey.get(`${cols.venue[i]}|${id}`)?.seenAt));
    cols.other_quote_at = cols.other_id.map((id, i) => (id ? iso(byKey.get(`${cols.other_venue[i]}|${id}`)?.seenAt) : null));
  }
  let written = 0;
  if (cols.venue.length) {
    const res = (await sql.query(
      `insert into bet_verdicts (venue, id, kind, side, event_id, subject, closes_at, price, fee, cost, edge, contracts, other_venue, other_id, other_side, other_cost, placebo_cost, reason${aged ? ", quote_at, other_quote_at" : ""})
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::timestamptz[], $8::float8[], $9::float8[], $10::float8[], $11::float8[], $12::int[], $13::text[], $14::text[], $15::text[], $16::float8[], $17::float8[], $18::text[]${aged ? ", $19::timestamptz[], $20::timestamptz[]" : ""})
       on conflict (venue, id, kind, side) do nothing returning 1`,
      Object.values(cols),
    )) as unknown as unknown[];
    written = res.length;
  }
  // (2) Grade: written rows whose results are in.
  const open = (await sql.query(
    `select v.venue, v.id, v.kind, v.side, v.cost, v.other_side, v.other_cost, v.placebo_cost, v.other_venue, v.other_id,
            r.yes as yes, r.venue is not null as has, o.yes as other_yes, o.venue is not null as other_has
       from bet_verdicts v
       left join bet_results r on r.venue = v.venue and r.id = v.id
       left join bet_results o on o.venue = v.other_venue and o.id = v.other_id
      where v.graded_at is null and r.venue is not null
      order by v.closes_at nulls last limit ${GRADE_PER_CALL}`,
  )) as unknown as Array<Record<string, unknown>>;
  let graded = 0;
  let voided = 0;
  const g: Record<string, unknown[]> = { venue: [], id: [], kind: [], side: [], result: [], placebo: [], voided: [] };
  for (const o of open) {
    const yes = o.has ? (o.yes == null ? null : o.yes === true) : undefined;
    const otherYes = o.other_has ? (o.other_yes == null ? null : o.other_yes === true) : undefined;
    const out = gradeRow({ kind: String(o.kind), side: String(o.side), cost: Number(o.cost), other_side: o.other_side == null ? null : String(o.other_side), other_cost: num(o.other_cost), placebo_cost: num(o.placebo_cost) }, yes, otherYes);
    if (!out) continue;
    graded += 1;
    if (out.voided) voided += 1;
    g.venue.push(o.venue);
    g.id.push(o.id);
    g.kind.push(o.kind);
    g.side.push(o.side);
    g.result.push(out.result);
    g.placebo.push(out.placebo);
    g.voided.push(out.voided);
  }
  if (graded)
    await sql.query(
      `update bet_verdicts v set graded_at = now(), result = x.result, placebo = x.placebo, voided = x.voided
         from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::float8[], $6::float8[], $7::bool[]) as x(venue, id, kind, side, result, placebo, voided)
        where v.venue = x.venue and v.id = x.id and v.kind = x.kind and v.side = x.side and v.graded_at is null`,
      Object.values(g),
    );
  // algo27: on the judge's day the record is read a second time without its late games' rows; until then no start is looked up.
  const lines = now >= Date.parse(`${JUDGE.on}T00:00:00Z`) ? await import("./game-start.server.ts").then((m) => m.newestLines(sql)).catch(() => new Map<string, string>()) : null;
  // (3) The record for the pages, and (4) the judgement once when due.
  const rows = ((await sql.query(`select venue, id, at, other_venue, other_id, kind, result, placebo, edge, closes_at, price, cost, other_cost from bet_verdicts where graded_at is not null and closes_at is not null`)) as unknown as Array<Record<string, unknown>>).map(
    (r): GradedVerdict => {
      const closesAt = iso(r.closes_at) ?? "";
      return { kind: String(r.kind) as EdgeKind, result: num(r.result), placebo: num(r.placebo), edge: Number(r.edge), closeDay: closesAt.slice(0, 10), closesAt, venue: String(r.venue), price: num(r.price), won: wonOf(r), ...(lines ? { start: rowStart([{ venue: String(r.venue), id: String(r.id) }, ...(r.other_id ? [{ venue: String(r.other_venue), id: String(r.other_id) }] : [])], Date.parse(iso(r.at) ?? ""), lines) } : {}) };
    },
  );
  const [{ n: total }] = (await sql.query(`select count(*)::int as n from bet_verdicts`)) as unknown as Array<{ n: number }>;
  const rec = verdictRecord(rows, now);
  const kvSet = (key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
  let judged = false;
  if (rec.judged) {
    const [already] = (await sql.query(`select 1 from kv where key = $1`, [JUDGED_KEY])) as unknown as unknown[];
    if (!already) {
      await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [JUDGED_KEY, JSON.stringify({ ...rec, at: new Date(now).toISOString() })]);
      judged = true;
    }
  }
  // Once judged, the pages read the kept judgement; the running record is never re-judged.
  const [kept] = (await sql.query(`select value from kv where key = $1`, [JUDGED_KEY])) as unknown as Array<{ value: unknown }>;
  const shownRecord = kept ? asJson<typeof rec>(kept.value) : rec;
  await kvSet(RECORD_KEY, { ...shownRecord, written: Number(total) || 0, at: new Date(now).toISOString() });
  const { ladderRecord } = await import("./bets6.ts");
  // algo12: these three are judged once as well; their first verdict stands on every later run.
  const { keepVerdict, storedNow } = await import("./algo12/kept.server.ts");
  const decided = (x: { state: string }) => x.state !== "collecting";
  const today = ladderRecord(rows, now);
  const ladder = await keepVerdict(sql, today.registerId, today, decided, await storedNow<typeof today>(sql, LADDER_RECORD_KEY));
  await kvSet(LADDER_RECORD_KEY, { ...ladder, at: new Date(now).toISOString() });
  // bets8: both forward records for the pages and the owner route (kv bets8-forward-record).
  const { forwardRecords, FORWARD_RECORD_KEY, appendPolls } = await import("./bets8.server.ts");
  const forward = await forwardRecords(sql, rows, now);
  const shownForward = await storedNow<typeof forward>(sql, FORWARD_RECORD_KEY);
  for (const [kind, cell] of Object.entries(forward)) forward[kind] = await keepVerdict(sql, cell.registerId, cell, decided, shownForward?.[kind]);
  await kvSet(FORWARD_RECORD_KEY, { ...forward, at: new Date(now).toISOString() });
  // bets8: the day's VoteHub poll average, append-only, from the kept read (no request).
  const polls = await appendPolls(sql).catch((e: unknown) => ({ note: `polls not stored (${e instanceof Error ? e.message.slice(0, 120) : "error"})` }));
  // buys14: a group of our own forecasts that has lost since it passed is ended for good.
  const ownClosed = await import("./buys14/own-buy.server.ts").then((m) => m.keepOwnClose(sql, now)).catch(() => [] as string[]);
  // algo29: the chance that knows the score, beside each bet on a running NFL or NHL game (2026-12-30-algo29-score-buys-nhl-
  // forward and -nfl-forward). Last, in its own tables, off until switched on; it changes no verdict and never fails this job.
  const withScore = await import("./algo29/live.server.ts").then((m) => m.runScoreStep(sql, s.rows, Date.now())).then((r) => (r.on ? ` ${r.note}.` : "")).catch((e: unknown) => ` with the score (algo29): not run (${e instanceof Error ? e.message.slice(0, 120) : "error"}).`);
  // kpm158: our own chance on every open Bitcoin and Ether question, from the site's stored coin prices, and once a question beside
  // the price (2026-12-30-kpm158-coins-own-chance-forward). Off until switched on; asks nobody; never fails this job.
  const withCoins = await import("./kpm158/live.server.ts").then((m) => m.runCoinStep(sql, s.rows, Date.now())).then((r) => (r.on ? ` ${r.note}.` : "")).catch((e: unknown) => ` our coin chance (kpm158): not run (${e instanceof Error ? e.message.slice(0, 120) : "error"}).`);
  await import("./kpm158/coin-buy.server.ts").then((m) => m.keepCoinClose(sql, now)).catch(() => null);
  // kpm166: the bookmakers' lines the outside pass has kept, set beside the open winner questions, and once a question written
  // beside the price (2026-12-31-kpm166-game-lines-forward). Off until switched on; asks nobody; never fails this job.
  const withLines = await import("./kpm166/lines.server.ts").then(async (m) => ((await m.lineSwitch(sql)).record ? m.runLineStep(sql, Date.now(), await import("./bets-board.server").then((b) => b.newestAll(sql))) : null)).then((r) => (r?.on ? ` ${r.note}.` : "")).catch((e: unknown) => ` bookmakers' lines (kpm166): not run (${e instanceof Error ? e.message.slice(0, 120) : "error"}).`);
  const note = `bets5 verdicts: ${buys} buys on the board, ${written} newly written (${Number(total) || 0} in all); ${graded} graded (${voided} void). ${shownRecord.line} Ladder (bets6): ${ladder.line}. ${fwd.length} bets8 forward picks this run. History v2 (bets8): ${forward["history-v2"].line}. Time decay (bets8): ${forward.decay.line}. ${polls.note}.${ownClosed.length ? ` Our own forecasts (buys14): ${ownClosed.join("; ")}.` : ""}${withScore}${withCoins}${withLines}`;
  return { ran: true, written, buys, graded, voided, judged, note };
}

export { VERDICT_ID };
