// bp13 (register 2026-12-28-bp13-buy-gate-map-read): the owner-only, read-only route GET /api/jobs?mode=bp13-map (cron
// secret, database window). What each family of markets needs before a bet there could earn a BUY, with tonight's
// counts beside the frozen gates (map.ts) and how likely each gate is to pass a good or a useless forecast (power.ts).
// Store only: no request leaves the server and nothing is written. For the two own-fees-v1 records: rows, quotes and
// flags only, never a result, until a look is due.
import type { Sql } from "@/lib/db";
import { modelRecords } from "@/lib/bet-models/reference.server";
import { subjectOf } from "@/lib/bets-board";
import { bpScoreboard } from "@/lib/bp2/scoreboard.server";
import { FAMILIES_MAP, GATES, gatePower, noBuySentence, type Gate } from "./map.ts";
import { ownFees } from "./own-fees.ts";
import { GOOD, modelNeeded } from "./power.ts";

const n = (v: unknown) => Number(v ?? 0);
const rd = (x: number) => Math.round(x * 1e4) / 1e4;
/** The weight frozen for the props gate's blend (12-26, 1,792 LEARN units; mode=models8-exam-check prints it). */
export const PROPS_BLEND = 0.0677;

type Row = Record<string, unknown>;
const failed = (e: unknown) => ({ error: (e instanceof Error ? e.message : String(e)).slice(0, 120) });

/** Rows, quotes and flags of own-fees-v1 by group and write day. No outcome is selected. */
export async function ownFeesCounts(sql: Sql) {
  const rows = await sql<Row>`
    select detail->>'group' as "group", to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail->>'feesV' = ${ownFees.version})::int as quoted,
      count(*) filter (where detail ? 'feesSide')::int as flagged,
      count(distinct subject) filter (where detail ? 'feesSide')::int as contracts
    from estimates where kind in ('crowd', 'wx-more') and detail->>'group' in ('Weather', 'Weather more', 'Props') and made_at >= now() - interval '14 days'
    group by 1, 2 order by 1, 2`;
  return rows.map((r) => ({ group: String(r.group), day: String(r.day), rows: n(r.rows), quoted: n(r.quoted), flagged: n(r.flagged), contracts: n(r.contracts) }));
}

/** Settled contracts with a kept daily price, by the board's subjects. */
export async function settledCounts(sql: Sql): Promise<Record<string, number>> {
  const rows = await sql<Row>`
    select m.category, count(*)::int as n from (select distinct venue, id, category from bet_marks) m
    join bet_results r on r.venue = m.venue and r.id = m.id where r.yes is not null group by 1`;
  const out: Record<string, number> = {};
  for (const r of rows) {
    const s = subjectOf(String(r.category ?? ""), "");
    out[s] = (out[s] ?? 0) + n(r.n);
  }
  return out;
}

/** Outside chances written in the last 14 days by source: a source a gate needs and this list lacks is not being written. */
async function marksBySource(sql: Sql) {
  const rows = await sql<Row>`select source, count(*)::int as n from outside_marks where at >= now() - interval '14 days' group by 1 order by 2 desc limit 40`;
  return Object.fromEntries(rows.map((r) => [String(r.source), n(r.n)]));
}

export async function bp13Map(sql: Sql, now: number = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  // One read at a time: the route is the owner's, and the database has other work in its window.
  const board = await bpScoreboard(sql).catch(failed);
  const fair = await modelRecords(sql, now).catch(failed);
  const own = await ownFeesCounts(sql).catch(failed);
  const settled = await settledCounts(sql).catch(failed);
  const marks = await marksBySource(sql).catch(failed);
  // buys14: whether our own chance may be called a BUY, and why not; no statement is sent without a recorded pass.
  const ownBuy = await import("../buys14/own-buy.server.ts").then((m) => m.ownStates(sql, now)).catch(failed);
  const groups = "groups" in board ? (board.groups as Record<string, { all?: unknown }>) : {};
  const score = (g: string) => groups[g]?.all ?? null;
  const scoreOf = { weather: score("Weather"), props: score("Props"), games: score("NFL"), crypto: null, politics: score("Politics"), economy: score("Economy"), companies: null, other: null };
  return {
    ok: true, registerId: "2026-12-28-bp13-buy-gate-map-read", readAt: new Date(now).toISOString(),
    families: FAMILIES_MAP.map((f) => ({
      family: f.name, own: f.own ?? "none", judgedAgainst: f.judgedAgainst, blocks: f.blocks,
      againstPrice: scoreOf[f.key], sentence: noBuySentence(f.subject, today),
      gates: f.gates.map((k) => {
        const g: Gate = GATES[k];
        const p = gatePower(g);
        return { id: g.id, asks: g.asks, firstOn: g.firstOn, needs: g.needs, expected: g.expected, passIfGood: rd(p.good), passIfUseless: rd(p.useless), canPass2027: p.canPass2027, why: g.why ?? null };
      }),
    })),
    verdictGate: { id: GATES.fair.id, firstOn: GATES.fair.firstOn, needs: GATES.fair.needs, passIfGood: rd(gatePower(GATES.fair).good) },
    propsBlend: { weight: PROPS_BLEND, ourChanceNeededToBreakEven: rd(modelNeeded(PROPS_BLEND, GOOD.fee + GOOD.halfSpread)), ourChanceNeededFor2Cents: rd(modelNeeded(PROPS_BLEND, GOOD.distance)) },
    fairValue: fair, outsideMarks14d: marks, settledBySubject: settled, ownAfterFees: own, ownBuy,
    waiting: "waiting" in board ? board.waiting : null,
    boardSentence: noBuySentence(null, today),
    note: "facts about frozen gates; no gate is moved and no BUY is promised; own-fees-v1 shows rows, quotes and flags only until a look",
    ms: Date.now() - now,
  };
}
