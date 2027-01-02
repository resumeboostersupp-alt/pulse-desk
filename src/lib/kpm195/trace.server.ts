// kpm195: /api/jobs?mode=buys-traced, reads only. Every BUY the boards show now and every row of Best bets as a visitor sees it,
// followed by the second program (trace.ts) to its stored question, rule and price. The answer is counts by kind, exchange
// and fault, and (kpm197, in `rows` alone) each BUY with a fault: its name, the figure and the two values that differ. It is read with
// the cron secret, and no public log calls it: the half-hourly run keeps counts only (kpm197/keep.server.ts). No ending
// is counted or said, and no exchange is asked. It writes nothing of its own; the boards' own reader (verdictContext) may renew the
// three copies it keeps (KEPT_BY_BOARDS), as it does on any view of a bet tab.
import type { BestBetsPart } from "../best-bets.ts";
import type { Sql } from "../db.ts";
import { fromBest, fromBoard, type Listing } from "./from.ts";
import { BEST_KINDS, BOARD_KINDS, FAULTS, foundIn, traceAll, type Fault, type Found, type TraceCount, type Traced } from "./trace.ts";

export const KEPT_BY_BOARDS = ["bet-base-rates:v1", "bet-value-record", "bet-value-record:run"] as const;
/** What no reading of stored rows can show, said with every answer. */
export const CANNOT = [
  "whether the outside source's own small print matches the exchange's: only its question is stored",
  "a rule past its first 400 letters, where no more was kept",
  "a price that changed after it was read",
  "whether a chance is right: only that it is the chance of this bet and beats this cost",
  "overtime, a tie, a move or a call-off on a single bet: the page quotes the rule, and no chance of ours prices them",
  "a time zone, where the question's name gives none",
] as const;
export type BuysTraced = {
  ok: true; at: string;
  /** false: that part could not be read just now, so its count is not "none". */
  read: { boards: boolean; best: boolean; rules: boolean };
  looked: number; clean: number; ruleHeld: number;
  byKind: Record<string, TraceCount>;
  faults: Partial<Record<Fault, { buys: number; means: string }>>;
  /** kpm197: rows of Best bets that say themselves that they have no lean at this price. They are no BUY; they are followed all the same. */
  noLean: number;
  /** kpm197: each BUY with a fault: which row, which figure, what it says and what is held. */
  rows: TracedRow[];
  kinds: { board: string[]; best: string[] };
  cannot: readonly string[];
};

export type TracedRow = { where: Traced["where"]; kind: string; venue: string; id: string; side: "yes" | "no"; name: string; priceAt: string | null; faults: Found[] };

type RuleRow = { venue: string; id: string; rule: string | null; event: string | null; outcome: string | null; event_id: string | null; exclusive: boolean | null; closes_at: string | Date | null };
/** The stored question and rule of each listing named. */
async function listings(sql: Sql, want: ReadonlyArray<{ venue: string; id: string }>): Promise<Map<string, Listing>> {
  const keys = [...new Map(want.filter((x) => x.id).map((x) => [`${x.venue}|${x.id}`, x])).values()].slice(0, 2000);
  if (!keys.length) return new Map();
  const rows = (await sql.query(`select b.venue, b.id, r.rule, b.event, b.outcome, b.event_id, b.exclusive, b.closes_at from unnest($1::text[], $2::text[]) as x(venue, id) join bets b on b.venue = x.venue and b.id = x.id left join bet_rules r on r.venue = b.venue and r.id = b.id`, [keys.map((x) => x.venue), keys.map((x) => x.id)])) as RuleRow[];
  return new Map(rows.map((r) => [`${r.venue}|${r.id}`, { event: r.event ?? "", outcome: r.outcome ?? "", eventId: r.event_id || r.id, exclusive: r.exclusive === true, rule: r.rule ?? "", closesAt: r.closes_at ? new Date(r.closes_at).toISOString() : null }]));
}

/** Best bets as the page shows it: the same steps as top-picks.functions.ts, without the page. */
async function bestShown(sql: Sql, now: number): Promise<BestBetsPart | null> {
  const [{ shownView }, { oneShown }, { readShut }, { heldSets }, { shownBest }] = await Promise.all([import("../kpm196/view3.server.ts"), import("../kpm164/one.server.ts"), import("../shut-markets.server.ts"), import("../best-bets.ts"), import("../best-bets-shown.ts")]);
  const [{ two, added }, shut, kept] = await Promise.all([shownView(sql, now), readShut(sql), sql.query(`select value->'best' as best from kv where key = 'top-picks-view'`) as Promise<Array<{ best: unknown }>>]);
  const one = kept[0]?.best, part = two ?? ((typeof one === "string" ? JSON.parse(one) : one) as BestBetsPart | null | undefined) ?? null;
  if (!part) return null;
  const held = heldSets(part, now);
  return shownBest(two && added ? await oneShown(sql, held, added, shut, now) : held, now).part;
}

export async function buysTraced(sql: Sql, now: number = Date.now()): Promise<BuysTraced> {
  const [{ visitorBoard, boardVerdicts, twinKey }, { verdictContext }] = await Promise.all([import("../bets-board.server.ts"), import("../bet-verdict.server.ts")]);
  const board = await Promise.all([visitorBoard(sql, now), verdictContext(sql, now).catch(() => null)]).then(([s, ctx]) => ({ s, ctx, v: boardVerdicts(s, ctx, now) })).catch(() => null);
  const best = await bestShown(sql, now).catch(() => null);
  const buys = board ? board.s.rows.filter((r) => (board.v.get(`${r.venue}|${r.id}`)?.call ?? "NO BET") !== "NO BET") : [];
  const held = await listings(sql, [...buys, ...(best?.rows ?? []).map((r) => r.leg)]).catch(() => null);
  const of = (venue: string, id: string) => held?.get(`${venue}|${id}`) ?? null;
  const all: Traced[] = [
    ...buys.flatMap((r) => { const k = `${r.venue}|${r.id}`, t = fromBoard(r, board!.v.get(k)!, board!.ctx?.refs.get(k) ?? null, of(r.venue, r.id)?.rule ?? "", ((twin) => (twin ? [k, twin].sort()[0] : null))(twinKey(r, board!.s))); return t ? [t] : []; }),
    ...(best?.rows ?? []).map((r) => fromBest(r, of(r.leg.venue, r.leg.id))),
  ];
  const { byKind, faults } = traceAll(all), found: BuysTraced["faults"] = {};
  for (const list of faults) for (const f of list) found[f] = { buys: (found[f]?.buys ?? 0) + 1, means: FAULTS[f] };
  return { ok: true, at: new Date(now).toISOString(), read: { boards: board != null, best: best != null, rules: held != null }, looked: all.length, clean: faults.filter((f) => !f.length).length, ruleHeld: all.filter((b) => b.rule).length, byKind, faults: found,
    noLean: all.filter((b) => b.notNow).length, rows: all.flatMap((b, i) => (faults[i].length ? [{ where: b.where, kind: b.kind, venue: b.venue, id: b.id, side: b.side, name: [b.event, b.outcome].filter(Boolean).join(": "), priceAt: b.priceAt, faults: foundIn(all, i, faults[i]) }] : [])),
    kinds: { board: Object.keys(BOARD_KINDS), best: Object.keys(BEST_KINDS) }, cannot: CANNOT };
}
