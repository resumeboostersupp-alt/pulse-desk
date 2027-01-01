// The rule check of pair-check.ts for pairs named by their two listing ids, from stored rows only (bets, bet_rules, the
// series sources): the same check, on the same facts, that sets a pair aside on the Best bets list. No outside request.
import type { Sql } from "./db.ts";
import { paysApart, storedTerms } from "./bet-terms.ts";
import { pointsOf, type PointDiff } from "./pair-points.ts";
import { notLockIn, type PairCheck } from "./pair-check.ts";

export type PairIds = { kalshi: string; polymarket: string };
export const pairId = (p: PairIds): string => `${p.kalshi}|${p.polymarket}`;

/** Each pair's check by pairId. A pair with a listing no longer stored, or a failed read, is not accepted, and says so. */
export async function checkPairs(sql: Sql, pairs: readonly PairIds[], now = Date.now()): Promise<Map<string, PairCheck>> {
  const out = new Map<string, PairCheck>();
  if (!pairs.length) return out;
  const [{ storedFacts }, { setAsideOf, comparable }] = await Promise.all([import("./best-bets.server.ts"), import("./best-bets.ts")]);
  const facts = await storedFacts(sql, pairs.flatMap((p): Array<[string, string]> => [["kalshi", p.kalshi], ["polymarket", p.polymarket]])).catch(() => null);
  for (const p of pairs) {
    const k = facts?.get(`kalshi|${p.kalshi}`);
    const q = facts?.get(`polymarket|${p.polymarket}`);
    if (!k || !q) {
      out.set(pairId(p), { same: false, words: facts ? "One of the two listings is no longer on the stored list, so their rules could not be compared." : "The two listings' stored rules could not be read just now." });
      continue;
    }
    const pays = paysApart(k.side, q.side);
    const aside = setAsideOf({ key: pairId(p), kalshi: k, polymarket: q, pays, points: pointsOf(k.side, q.side) }, now);
    out.set(pairId(p), aside ? { same: false, words: aside.reason, ...(aside.points ? { points: true as const } : {}), ...(aside.points === "pays" ? { apart: true as const } : {}) } : { same: true, words: comparable(k, q, pays).words });
  }
  return out;
}

/** The gaps list as a page shows it: each cross-exchange pair the rule check does not accept says why (`unsure`). A copy; the kept list and the gap record are not touched. */
export async function withPairChecks<G extends { cross: ReadonlyArray<{ ids: PairIds }> }>(sql: Sql, gaps: G, now = Date.now()): Promise<G> {
  const checks = await checkPairs(sql, gaps.cross.map((g) => g.ids), now).catch(() => null);
  return { ...gaps, cross: gaps.cross.map((g) => ({ ...g, unsure: notLockIn({ kind: "cross", check: checks?.get(pairId(g.ids)) }) })) };
}

const PAYS_SQL = `with one as (select match_key, max(id) filter (where venue = 'kalshi') as k, max(id) filter (where venue = 'polymarket') as p from bets where match_key <> '' and closes_at > now()
    group by match_key having count(*) filter (where venue = 'kalshi') = 1 and count(*) filter (where venue = 'polymarket') = 1 and count(*) = 2)
  select k.id as kid, k.event as ke, k.outcome as ko, k.closes_at as kc, kr.rule as kr, to_jsonb(kr)->'terms' as kt, p.event as pe, p.outcome as po, p.closes_at as pc, pr.rule as pr, to_jsonb(pr)->'terms' as pt
  from one join bets k on k.venue = 'kalshi' and k.id = one.k join bets p on p.venue = 'polymarket' and p.id = one.p
    join bet_rules kr on kr.venue = 'kalshi' and kr.id = one.k join bet_rules pr on pr.venue = 'polymarket' and pr.id = one.p`;
export type PairReads = { pays: Map<string, string[]>; /** kpm192: where the two rules differ or leave a point open (pair-points.ts). */ points: Map<string, PointDiff[]> };
const paysKept = new WeakMap<object, { at: number; p: Promise<PairReads> }>();

/** For each matched pair whose two rules pay on something different: the Kalshi listing's id and what differs. Read at most once in five minutes; a failed read is empty and is not kept. */
export function pairReads(sql: Sql, now = Date.now()): Promise<PairReads> {
  const had = paysKept.get(sql as object);
  if (had && now - had.at < 5 * 60_000 && now >= had.at) return had.p;
  const day = (x: unknown) => (x ? new Date(x as string).toISOString() : null);
  const p = (sql.query(PAYS_SQL) as Promise<Array<Record<string, unknown>>>).then((rows) => {
    const out: PairReads = { pays: new Map(), points: new Map() };
    for (const r of rows) {
      const side = (v: "k" | "p") => ({ terms: storedTerms(v === "k" ? "kalshi" : "polymarket", String(r[`${v}r`] ?? ""), r[`${v}t`]), closesAt: day(r[`${v}c`]), event: String(r[`${v}e`] ?? ""), outcome: String(r[`${v}o`] ?? ""), rule: String(r[`${v}r`] ?? "") });
      const k = side("k"), p = side("p"), d = paysApart(k, p), open = pointsOf(k, p);
      if (d.length) out.pays.set(String(r.kid), d);
      if (open.length) out.points.set(String(r.kid), open);
    }
    return out;
  });
  paysKept.set(sql as object, { at: now, p });
  return p.catch(() => {
    paysKept.delete(sql as object);
    return { pays: new Map(), points: new Map() };
  });
}
