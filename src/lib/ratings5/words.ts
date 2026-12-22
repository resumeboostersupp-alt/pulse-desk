// ratings5: the What works page's "every idea we searched" list, worded from the runs' own results files (learn8's edge
// scan and ratings5's edge family) and the register; no figure is typed here. An idea is shown as working only if its
// cell survived AND its own forward test later passes; until then it is "tried and failed" or "being tested".
/* eslint-disable @typescript-eslint/no-explicit-any */
import { IDS5 } from "./ids.ts";

export type SearchRow = { id: string; name: string; group: "failed" | "too few" | "survived, forward test needed" | "not yet run" | "forward record"; line: string; registerId: string };

const NAMES: Record<string, string> = {
  SPLIT: "Stock splits, bought (60 sessions)",
  LATE: "Late earnings reports, sold short (20 sessions)",
  OFFERING: "New share offerings, sold short (60 sessions)",
  ACTIVIST: "Activist stakes, bought (60 sessions)",
  "BOND-END": "Long bonds over cash in month-end weeks",
  REBALANCE: "Month-end stock and bond rebalancing",
  "LAG-SHORT-20": "Likely laggards, sold short after borrow (20 sessions)",
  "LAG-SHORT-60": "Likely laggards, sold short after borrow (60 sessions)",
  "LAG-SHORT-120": "Likely laggards, sold short after borrow (120 sessions)",
  "SPIN-120": "Spin-off parents, bought (120 sessions)",
  "SPIN-250": "Spin-off parents, bought (250 sessions)",
  "NOTICE-60": "Exchange listing-rule notices, sold short (60 sessions)",
  "DIV-INIT-120": "First dividend in two years, bought at the ex-dividend close (120 sessions)",
  "DIV-INIT-250": "First dividend in two years, bought at the ex-dividend close (250 sessions)",
  "DIV-RAISE-60": "Dividend raised 10% or more, bought at the ex-dividend close (60 sessions)",
  "DIV-RAISE-120": "Dividend raised 10% or more, bought at the ex-dividend close (120 sessions)",
};
const R6_IDS = ["DIV-INIT-120", "DIV-INIT-250", "DIV-RAISE-60", "DIV-RAISE-120"];
const R6_DIV = "2026-12-22-ratings6-dividend-family";
const R6_FORWARD = "2026-12-22-ratings6-lag-short-forward";

/** ratings6's attack on LAG-SHORT-120, in words from its results file. */
function attackWords(att: any | null): string {
  if (!att) return " Attacked on history by ratings6 (ten break rules, written down first): not run yet.";
  if (att.verdict === "held under attack") return " Attacked on history by ratings6 with ten break rules written down first: none broke it, which is not a pass; only its forward test can make it one.";
  const names: Record<string, string> = { A1: "rebuilt code", A2: "inputs known in time", A3: "overlapping windows", A4: "harsher spread and borrow", A5a: "one stock removed", A5b: "one month removed", A5c: "extremes clipped", A6: "the largest names", A7: "an earlier period" };
  const broke = (att.broke ?? []).map((b: string) => names[b] ?? b);
  return ` Attacked on history by ratings6 with ten break rules written down first: it broke on ${broke.join(", ")}.`;
}
const R5_IDS = ["LAG-SHORT-20", "LAG-SHORT-60", "LAG-SHORT-120", "SPIN-120", "SPIN-250", "NOTICE-60"];

const pct = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(2)}%` : null);
const groupOf = (v: string): SearchRow["group"] => (v === "survives" ? "survived, forward test needed" : v === "too few to tell" ? "too few" : "failed");

function cellLine(c: any, laterWord: string, unit: string): string {
  const net = pct(c?.later?.mean ?? c?.holdout?.mean);
  const t = c?.later?.t ?? c?.holdout?.t;
  const n = c?.later?.n ?? c?.holdout?.n;
  const tw = typeof t === "number" ? t.toFixed(2) : "–";
  const head = net == null ? "No later result" : `${laterWord}: ${net} a trade${c?.side === "sell" ? " as a short" : ""} after costs on average (t ${tw}, ${n} ${unit})`;
  return `${head}. ${c?.why ? `${String(c.why).charAt(0).toUpperCase()}${String(c.why).slice(1)}.` : ""}`.trim();
}

export function searchRows(learn8: any | null, r5: any | null, r6: any | null = null): SearchRow[] {
  const out: SearchRow[] = [];
  for (const c of learn8?.cells ?? []) {
    out.push({ id: c.id, name: NAMES[c.id] ?? c.id, group: groupOf(c.verdict), line: cellLine(c, "Later years", c.unit === "quarter" ? "quarters" : "months"), registerId: learn8.registerId });
  }
  if (!r5) {
    for (const id of R5_IDS) out.push({ id, name: NAMES[id], group: "not yet run", line: "Written down with its pass bar before any result; not run yet.", registerId: IDS5.family });
  } else {
    for (const c of r5.cells ?? []) {
      const unit = c.unit === "date" ? "list dates" : c.unit === "quarter" ? "quarters" : "months";
      const extra = c.id === "LAG-SHORT-120" ? attackWords(r6?.attack ?? null) : "";
      out.push({ id: c.id, name: NAMES[c.id] ?? c.id, group: groupOf(c.verdict), line: `${cellLine(c, "Later period", unit)}${extra}`, registerId: r5.registerId });
    }
  }
  if (!r6?.dividends) {
    for (const id of R6_IDS) out.push({ id, name: NAMES[id], group: "not yet run", line: "Written down with its pass bar before any result; not run yet.", registerId: R6_DIV });
  } else {
    for (const c of r6.dividends.cells ?? []) out.push({ id: c.id, name: NAMES[c.id] ?? c.id, group: groupOf(c.verdict), line: cellLine(c, "Later years", c.unit === "quarter" ? "quarters" : "months"), registerId: R6_DIV });
  }
  out.push({ id: "LAG-SHORT-FORWARD", name: "Likely laggards sold short after borrow, followed forward (120 sessions)", group: "forward record", line: "The monthly likely-laggard lists from January 2027, read as a short against SPY after costs and borrow and against random names of the same day; judged at 24 lists or on 2029-12-31; nothing graded yet.", registerId: R6_FORWARD });
  out.push({ id: "INSIDER-CLUSTER", name: "Three or more insiders buying within 10 sessions", group: "forward record", line: "No stored history to test (insider rows start in 2026-08), so it is followed forward from 2026-12-23; nothing graded yet.", registerId: IDS5.insider });
  return out;
}

export function searchHeadline(rows: readonly SearchRow[]): string {
  const tested = rows.filter((r) => r.group === "failed" || r.group === "too few" || r.group === "survived, forward test needed");
  const surv = rows.filter((r) => r.group === "survived, forward test needed");
  const pending = rows.filter((r) => r.group === "not yet run");
  return `${tested.length} idea${tested.length === 1 ? "" : "s"} tested on past prices after costs, ${surv.length ? surv.length : "none"} survived${surv.length ? " and wait for a forward test before anything is shown as an edge" : ""}${pending.length ? `; ${pending.length} more written down and not run yet` : ""}.`;
}
