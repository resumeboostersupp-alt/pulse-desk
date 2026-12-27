// algo4 (the learning engine, round 4 of 175): the search's repeat check, pure. Registered first:
// 2026-12-27-algo4-search-skips-repeats-read. Before a candidate is scored on its held-out days, it is compared ON ITS
// TRAINING ROWS ONLY with what is already under test, in this order: (a) a registered entry covers its family and cell;
// (b) it is a stored proposal of an earlier night; (c) its per-row training gains correlate at 0.8+ with a member of the
// registered learning rule; (d) the same with a try already kept tonight or a stored proposal, on half its rows or more.
// A skipped candidate is never scored on a held-out row, so it is not a try and skipping cannot pick winners.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { applyFrozen, coveredBy, fitFamily, inCell, type Fitted, type RepeatCheck, type Row, type StoredProposal } from "../algo1/scan.ts";
import { pearson } from "../algo3/skeptic.ts";
import { learningRule } from "../algo2/params.ts";
import { members } from "../algo2/rule.ts";
import { searchRule as S } from "./params.ts";

const gains = (rs: Row[], f: (o: number) => number) => rs.map((r) => (r.o - r.y) ** 2 - (f(r.o) - r.y) ** 2);

/** The night's repeat check over the stored proposals. It remembers each try it lets through. */
export function repeatCheck(stored: StoredProposal[]): RepeatCheck {
  const byKey = new Set(stored.map((p) => p.key));
  const kept: Array<{ key: string; group: string; dim: string; cell: string; f: (o: number) => number }> = [];
  const recals = new Map<string, Fitted>();
  const other = (train: Row[], mine: number[], o: { group: string; dim: string; cell: string; f: (x: number) => number }) => {
    const idx = train.map((r, i) => (inCell(r, o.group, o.dim, o.cell) ? i : -1)).filter((i) => i >= 0);
    if (idx.length < S.overlapShare * train.length) return null;
    const rs = idx.map((i) => train[i]);
    return pearson(idx.map((i) => mine[i]), gains(rs, o.f));
  };
  return ({ key, fitted, group, dim, cell, train, groupTrain, trainId }) => {
    const cov = coveredBy(fitted.family, group, dim);
    if (cov) return { reason: `already registered as ${cov}`, kind: "registered", corr: null };
    if (byKey.has(key)) return { reason: "already proposed on an earlier night (its track record follows it)", kind: "proposed", corr: null };
    const mine = gains(train, fitted.apply);
    const rk = `${group}|${trainId}`;
    const recal = recals.get(rk) ?? fitFamily("recal", groupTrain);
    recals.set(rk, recal);
    // temper and sharpen as the rule defines them (base and recal slots of members() are not used here).
    const rule: Array<[string, (o: number) => number]> = [
      ["learning rule temper", (o) => members(o, 0.5, null)[learningRule.members.indexOf("temper")]],
      ["learning rule sharpen", (o) => members(o, 0.5, null)[learningRule.members.indexOf("sharpen")]],
      ["learning rule recal", recal.apply],
    ];
    const best = (xs: Array<{ name: string; corr: number }>) => xs.sort((a, b) => b.corr - a.corr)[0];
    const r = best(rule.map(([name, f]) => ({ name, corr: pearson(mine, gains(train, f)) })));
    if (r.corr >= S.overlapCorr) return { reason: `repeats the ${r.name}`, kind: "rule member", corr: Math.round(r.corr * 1000) / 1000 };
    const others = [...kept, ...stored.map((p) => ({ key: p.key, group: p.group, dim: p.dim, cell: p.cell, f: applyFrozen(p.family, p.params) }))]
      .map((o) => ({ name: o.key, corr: other(train, mine, o) })).filter((x): x is { name: string; corr: number } => x.corr != null);
    const o = best(others);
    if (o && o.corr >= S.overlapCorr) return { reason: `repeats ${o.name}`, kind: "another idea", corr: Math.round(o.corr * 1000) / 1000 };
    kept.push({ key, group, dim, cell, f: fitted.apply });
    return null;
  };
}
