// algo3 (the learning engine, round 3 of 175; trader item TR2): edge labels, pure. Registered first:
// 2026-12-27-algo3-edge-labels-read. Three words, from judged evidence only (graded rows and recorded register
// verdicts), by fixed thresholds:
//   our chance against the price, per group and per group x stat or station (the first crowd rows, each written before
//   its outcome): proven-edge = at least 300 rows on 10+ due days, the 95% interval of (Brier ours - Brier price),
//   clustered by due day, wholly below 0, and the gap below 0 in both halves of the due days; no-edge = enough rows and
//   days but not proven ('trails the price' when the interval is wholly above 0, else 'no clear difference');
//   too-little-data = fewer rows or days;
//   a registered challenger (JUDGE_FENCE) or the learning rule: only its own recorded verdict counts (PASSES =
//   proven-edge over our chance, DID NOT PASS = no-edge, anything else too-little-data: 'running until <judge date>').
//   Nothing about a challenger is computed. An unregistered idea is never proven-edge.
// Silent where no edge: only proven-edge is meant to be shown beside a chance. Analysis only: no order, size or advice.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { score } from "../bp2/scoreboard.ts";
import { subOf, type Row } from "../algo1/scan.ts";
import { JUDGE_FENCE } from "../algo1/params.ts";
import { learningRule } from "../algo2/params.ts";
import { edgeRule as E, JUDGED } from "./params.ts";

export type EdgeLabel = "proven-edge" | "no-edge" | "too-little-data";
export type EdgeCell = { who: string; group: string; cell: string; label: EdgeLabel; why: string; n?: number; days?: number; gap?: number | null; ci95?: [number | null, number | null] | null; halves?: Array<number | null>; registerId?: string; judgeOn?: string };

const rd = (x: number, k = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);

/** One cell of our chance against the price. */
export function labelCell(group: string, cell: string, rs: Row[]): EdgeCell | null {
  const s = score(rs);
  if (!s) return null;
  const days = [...new Set(rs.map((r) => r.day))].sort();
  const h = Math.floor(days.length / 2);
  const half = (ds: string[]) => {
    const set = new Set(ds);
    const x = rs.filter((r) => set.has(r.day));
    return x.length ? rd(x.reduce((a, r) => a + (r.o - r.y) ** 2 - (r.p - r.y) ** 2, 0) / x.length) : null;
  };
  const halves = [half(days.slice(0, h)), half(days.slice(h))];
  const base = { who: "ours", group, cell, n: s.n, days: s.days, gap: s.gap, ci95: s.ci95, halves };
  if (s.n < E.minRows || s.days < E.minDays) return { ...base, label: "too-little-data", why: `${s.n} rows on ${s.days} due days (needs ${E.minRows} on ${E.minDays})` };
  const lo = s.ci95?.[0];
  const hi = s.ci95?.[1];
  if (hi != null && hi < 0 && halves.every((x) => x != null && x < 0)) return { ...base, label: "proven-edge", why: `ours closer to the outcome than the price: gap ${s.gap}, 95% ${lo} to ${hi}, both halves below 0` };
  if (lo != null && lo > 0) return { ...base, label: "no-edge", why: `trails the price: gap ${s.gap}, 95% ${lo} to ${hi}` };
  return { ...base, label: "no-edge", why: `no clear difference: gap ${s.gap}, 95% ${lo} to ${hi}${hi != null && hi < 0 ? " (one half not below 0)" : ""}` };
}

/** Every label for tonight: groups and their stats or stations, then each registered challenger and the learning rule. */
export function edgeLabels(rows: Row[], today: string, judged: Readonly<Record<string, string>> = JUDGED): EdgeCell[] {
  const out: EdgeCell[] = [];
  for (const g of [...new Set(rows.map((r) => r.g))].sort()) {
    const gr = rows.filter((r) => r.g === g);
    const all = labelCell(g, "all", gr);
    if (all) out.push(all);
    const subs = new Map<string, Row[]>();
    for (const r of gr) {
      const k = subOf(r);
      subs.set(k, [...(subs.get(k) ?? []), r]);
    }
    for (const [k, rs] of [...subs.entries()].sort()) {
      if (rs.length < 30) continue;
      const c = labelCell(g, k, rs);
      if (c) out.push(c);
    }
  }
  const fenced = [...JUDGE_FENCE.map((f) => ({ who: f.field, group: f.group, registerId: f.registerId, judgeOn: f.judgeOn })), { who: "learning rule", group: learningRule.groups.join(" + "), registerId: learningRule.registerId, judgeOn: learningRule.judgeOn }];
  for (const f of fenced) {
    const v = judged[f.registerId];
    const label: EdgeLabel = v === "PASSES" ? "proven-edge" : v === "DID NOT PASS" ? "no-edge" : "too-little-data";
    const why = v === "PASSES" ? `its registered test passed (over our chance), ${f.registerId}` : v === "DID NOT PASS" ? `its registered test did not pass, ${f.registerId}` : v ? `its registered test read ${v}` : f.judgeOn > today ? `running until ${f.judgeOn} (${f.registerId}); nothing is computed before then` : `the read is due (${f.judgeOn}); no verdict recorded yet`;
    out.push({ who: f.who, group: f.group, cell: "all", label, why, registerId: f.registerId, judgeOn: f.judgeOn });
  }
  return out;
}

/** Counts per label, and the cells meant to be shown (proven-edge only: silent where no edge). */
export function edgeSummary(cells: EdgeCell[]) {
  const counts: Record<EdgeLabel, number> = { "proven-edge": 0, "no-edge": 0, "too-little-data": 0 };
  for (const c of cells) counts[c.label]++;
  return { counts, shown: cells.filter((c) => c.label === "proven-edge").map((c) => `${c.who} ${c.group} ${c.cell}`), note: "silent where no edge: only proven-edge is meant to be shown beside a chance; analysis only, no advice" };
}
