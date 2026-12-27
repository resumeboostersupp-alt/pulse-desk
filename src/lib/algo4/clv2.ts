// algo4 (the learning engine, round 4 of 175): closing line value v2 for Props, and the censoring read, pure.
//   v2 (register 2026-12-27-algo4-clv-v2-props-last-price-forward): the start, the open, the unit, the tie rule and the
//     agreement are v1's (algo3/clv.ts); the CLOSE is the contract's last stored exchange price before the start over
//     crowd, props-news and props-offline rows, later than the first row and, where both rows name when their price was
//     read, from a later read. props-inj-late(2) rows are never read: their `quoted` is our own late chance.
//   censoring (register 2026-12-27-algo4-clv-censoring-read): the Props board keeps one contract per player and stat, the
//     one nearest to even, so a contract is replaced when a nearer rung is quoted and then has no close. The rung that
//     replaced it bounds its price from one side; only a bound past the open shows a move. History rows only.
// Descriptive: CLV never changes a shown chance. Forward rows: counts only before the entry's first checkpoint.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { agreement, clvOf, gameOf, startOf, subOfTicker, units, type ClvContract, type ClvInputRow } from "../algo3/clv.ts";
import { censorRule as C, clv2Rule as R } from "./params.ts";

/** One stored price row: a CLV row with its kind and when its price was read. No hit, outcome or graded_at. */
export type PriceRow = ClvInputRow & { kind: string; priceAt: string | null };
export type ClvContract2 = ClvContract & { closeKind: string; crowdWrites: number };

const priced = (q: number | null): q is number => q != null && q > 0 && q < 1;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const rd = (x: number | null, k = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** k) / 10 ** k);

function kickoffsOf(rows: PriceRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const k = r.kickoffAt ? Date.parse(r.kickoffAt) : NaN;
    if (Number.isFinite(k)) out.set(gameOf(r.subject), k);
  }
  return out;
}

function bySubject(rows: PriceRow[]): Map<string, PriceRow[]> {
  const by = new Map<string, PriceRow[]>();
  for (const r of rows) {
    const xs = by.get(r.subject);
    if (xs) xs.push(r);
    else by.set(r.subject, [r]);
  }
  for (const xs of by.values()) xs.sort((a, b) => (a.made < b.made ? -1 : a.made > b.made ? 1 : 0));
  return by;
}

/** Every Props contract's v2 close. `noClose` counts contracts with a usable open and none. */
export function closesV2(rows: PriceRow[]): { contracts: ClvContract2[]; noClose: number; byKind: Record<string, number> } {
  const mine = rows.filter((r) => R.kinds.includes(r.kind) && (r.kind !== "crowd" || r.group === "Props"));
  const kicks = kickoffsOf(mine);
  const contracts: ClvContract2[] = [];
  const byKind: Record<string, number> = {};
  let noClose = 0;
  for (const [subject, rs] of bySubject(mine)) {
    const first = rs.find((r) => r.kind === "crowd");
    if (!first || !priced(first.quoted)) continue;
    const dueMs = Date.parse(first.due);
    if (!Number.isFinite(dueMs)) continue;
    const st = startOf("Props", subject, dueMs, kicks);
    const before = rs.filter((r) => Date.parse(r.made) < st.at);
    const later = before.filter((r) => r.made > first.made && priced(r.quoted) && !(r.priceAt && first.priceAt && Date.parse(r.priceAt) <= Date.parse(first.priceAt)));
    const last = later[later.length - 1];
    if (!last || Date.parse(first.made) >= st.at) {
      noClose++;
      continue;
    }
    const open = first.quoted;
    const close = last.quoted as number;
    const ours = first.ours != null && Number.isFinite(first.ours) ? Math.min(1, Math.max(0, first.ours)) : null;
    byKind[last.kind] = (byKind[last.kind] ?? 0) + 1;
    contracts.push({
      subject, group: "Props", sub: subOfTicker("Props", subject), made: first.made, due: first.due, day: first.due.slice(0, 10), start: new Date(st.at).toISOString(), startRule: st.rule,
      open, close, closeAt: last.made, hoursBeforeStart: Math.round(((st.at - Date.parse(last.made)) / 3600_000) * 10) / 10, ours, clvOurs: ours == null ? null : clvOf(ours, open, close), ch: {}, chClv: {},
      closeKind: last.kind, crowdWrites: before.filter((r) => r.kind === "crowd").length,
    });
  }
  return { contracts, noClose, byKind };
}

/** Forward coverage of v2: counts and price moves only, never an outcome or an agreement. */
export function forwardCountsV2(cl: { contracts: ClvContract2[] }, rows: PriceRow[], now: number) {
  const kicks = kickoffsOf(rows);
  const open = new Set<string>();
  const seen = new Set<string>();
  for (const [subject, rs] of bySubject(rows.filter((r) => r.kind === "crowd" && r.group === "Props"))) {
    if (rs[0].made < R.forwardFrom) continue;
    seen.add(subject);
    // Only games that have started: a contract still waiting for kickoff can yet get its close.
    if (startOf("Props", subject, Date.parse(rs[0].due), kicks).at <= now) open.add(subject);
  }
  const fwd = cl.contracts.filter((c) => c.made >= R.forwardFrom && open.has(c.subject));
  return {
    since: R.forwardFrom, firstLook: R.firstLook, contractsWritten: seen.size, started: open.size, withClose: fwd.length, share: open.size ? rd(fwd.length / open.size, 3) : null,
    withV1Close: fwd.filter((c) => c.crowdWrites >= 2).length, medianAbsMove: rd(median(fwd.map((c) => Math.abs(c.close - c.open)))), days: new Set(fwd.map((c) => c.day)).size,
  };
}

/** The forward statistic, refused before the entry's first checkpoint (a builder round records the look). */
export function forwardAgreementV2(contracts: ClvContract2[], graded: ReadonlyMap<string, 0 | 1>, today: string, only?: (c: ClvContract2) => boolean) {
  if (today < R.firstLook) throw new Error(`the Props CLV v2 entry's first checkpoint is ${R.firstLook}: no forward agreement before it (today ${today})`);
  const by = Date.parse(`${today}T00:00:00Z`) - 2 * 86_400_000;
  const fwd = contracts.filter((c) => c.made >= R.forwardFrom && Date.parse(c.due) < by && (!only || only(c)));
  return agreement(units(fwd, graded, "Props", R.minUnitRows));
}

// ------------------------------------------------------------------------------------------- the censoring read
const rungOf = (t: string) => Number(t.slice(t.lastIndexOf("-") + 1));
const ladderOf = (t: string) => t.slice(0, t.lastIndexOf("-"));

/** The one-sided bound a replacing rung puts on the dropped contract's price: null when the move's direction stays unknown. */
export function boundedClose(open: number, oldRung: number, newRung: number, q: number): number | null {
  if (!Number.isFinite(oldRung) || !Number.isFinite(newRung) || oldRung === newRung) return null;
  if (newRung > oldRung) return q > open ? q : null; // P(old) >= P(new) = q
  return q < open ? q : null; // P(old) <= P(new) = q
}

export function censoring(rows: PriceRow[], graded: ReadonlyMap<string, 0 | 1>) {
  const hist = rows.filter((r) => r.kind === "crowd" && r.group === "Props" && r.made < C.before);
  const kicks = kickoffsOf(rows);
  const by = bySubject(hist);
  const ladders = new Map<string, PriceRow[]>();
  for (const r of hist) {
    const xs = ladders.get(ladderOf(r.subject));
    if (xs) xs.push(r);
    else ladders.set(ladderOf(r.subject), [r]);
  }
  let oneWrite = 0, laterRung = 0, up = 0, down = 0;
  const bounded: ClvContract[] = [];
  const observed: ClvContract[] = [];
  for (const [subject, rs] of by) {
    const first = rs[0];
    if (!priced(first.quoted)) continue;
    const st = startOf("Props", subject, Date.parse(first.due), kicks);
    if (Date.parse(first.made) >= st.at) continue;
    const before = rs.filter((r) => Date.parse(r.made) < st.at);
    const ours = first.ours != null && Number.isFinite(first.ours) ? Math.min(1, Math.max(0, first.ours)) : null;
    const contract = (close: number, closeAt: string): ClvContract => ({
      subject, group: "Props", sub: subOfTicker("Props", subject), made: first.made, due: first.due, day: first.due.slice(0, 10), start: new Date(st.at).toISOString(), startRule: st.rule,
      open: first.quoted as number, close, closeAt, hoursBeforeStart: Math.round((st.at - Date.parse(closeAt)) / 360_000) / 10, ours, clvOurs: ours == null ? null : clvOf(ours, first.quoted as number, close), ch: {}, chClv: {},
    });
    if (before.length >= 2) {
      const last = before.filter((r) => priced(r.quoted)).pop();
      if (last && last.made > first.made) observed.push(contract(last.quoted as number, last.made));
      continue;
    }
    oneWrite++;
    const sib = (ladders.get(ladderOf(subject)) ?? []).filter((r) => r.subject !== subject && r.made > first.made && Date.parse(r.made) < st.at && priced(r.quoted)).sort((a, b) => (a.made < b.made ? -1 : 1)).pop();
    if (!sib) continue;
    laterRung++;
    const b = boundedClose(first.quoted, rungOf(subject), rungOf(sib.subject), sib.quoted as number);
    if (b == null) continue;
    if (b > first.quoted) up++;
    else down++;
    bounded.push(contract(b, sib.made));
  }
  const share = (xs: ClvContract[]) => {
    const live = xs.filter((c) => c.clvOurs != null && c.clvOurs !== 0);
    return { contracts: xs.length, towardOurs: live.length ? rd(live.filter((c) => (c.clvOurs as number) > 0).length / live.length, 3) : null, medianAbsMove: rd(median(xs.map((c) => Math.abs(c.close - c.open)))) };
  };
  return {
    registerId: C.registerId, rows: `first made before ${C.before}`, oneWrite, laterRung, knownDirection: bounded.length, up, down,
    observed: share(observed), bounded: share(bounded),
    agreement: { v1: agreement(units(observed, graded, "Props", R.minUnitRows)), withBounded: agreement(units([...observed, ...bounded], graded, "Props", R.minUnitRows)) },
    note: "history, ideas only: the board drops a contract when another rung is nearer to even; a bound past the open shows the price moved, any other replacement does not",
  };
}
