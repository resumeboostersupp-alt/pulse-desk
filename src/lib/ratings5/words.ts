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
};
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

export function searchRows(learn8: any | null, r5: any | null): SearchRow[] {
  const out: SearchRow[] = [];
  for (const c of learn8?.cells ?? []) {
    out.push({ id: c.id, name: NAMES[c.id] ?? c.id, group: groupOf(c.verdict), line: cellLine(c, "Later years", c.unit === "quarter" ? "quarters" : "months"), registerId: learn8.registerId });
  }
  if (!r5) {
    for (const id of R5_IDS) out.push({ id, name: NAMES[id], group: "not yet run", line: "Written down with its pass bar before any result; not run yet.", registerId: IDS5.family });
  } else {
    for (const c of r5.cells ?? []) {
      const unit = c.unit === "date" ? "list dates" : c.unit === "quarter" ? "quarters" : "months";
      out.push({ id: c.id, name: NAMES[c.id] ?? c.id, group: groupOf(c.verdict), line: cellLine(c, "Later period", unit), registerId: r5.registerId });
    }
  }
  out.push({ id: "INSIDER-CLUSTER", name: "Three or more insiders buying within 10 sessions", group: "forward record", line: "No stored history to test (insider rows start in 2026-08), so it is followed forward from 2026-12-23; nothing graded yet.", registerId: IDS5.insider });
  return out;
}

export function searchHeadline(rows: readonly SearchRow[]): string {
  const tested = rows.filter((r) => r.group === "failed" || r.group === "too few" || r.group === "survived, forward test needed");
  const surv = rows.filter((r) => r.group === "survived, forward test needed");
  const pending = rows.filter((r) => r.group === "not yet run");
  return `${tested.length} idea${tested.length === 1 ? "" : "s"} tested on past prices after costs, ${surv.length ? surv.length : "none"} survived${surv.length ? " and wait for a forward test before anything is shown as an edge" : ""}${pending.length ? `; ${pending.length} more written down and not run yet` : ""}.`;
}
