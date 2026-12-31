// earn6: a company's own figures as first filed, taken from the SEC file the site already downloads for its stock page (about
// one company a week each; sec-figures.server.ts). No request of its own. It holds what no other store has: inventories, money
// owed by customers, debt due within a year and spending on plant. Pure; the switch and the store are in store.server.ts.
import { compactFacts, compactTags, measuresAt, ttmByTag, type Pt } from "../filings/xbrl.ts";
import { REVENUE_EVIDENCE_TAGS } from "../sig19/revenue.ts";
import type { Fig, Quarter } from "./readings.ts";
import { daysBetween } from "./rule.ts";

export const FIGURES_VERSION = 1;
/** Quarters ending before this are not kept: a turn on the page reaches back 13 quarters and one year. */
export const FIGURES_FROM = "2019-12-01";
const HEADINGS = {
  inventory: ["InventoryNet"],
  receivables: ["AccountsReceivableNetCurrent", "ReceivablesNetCurrent", "AccountsNotesAndLoansReceivableNetCurrent"],
  dueSoon: ["DebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent", "LongTermDebtCurrent"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
} as const;
export const FIGURE_KEYS = ["ni", "capex", "inventory", "receivables", "dueSoon", "cashHeld", "cash", "debt", "shares"] as const;
/** [filed day, period end, twelve-month sales by heading, FIGURE_KEYS values]. A null was not on file that day. */
export type FigureRow = [filed: string, end: string, sales: Record<string, number>, values: Array<number | null>];

const sig = (x: number | null | undefined): number | null => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(6)));
/** One heading a company: the one it filed for the most period ends (the first of the list on a tie), so a change of heading is never read as a change of the figure. */
function oneHeading(all: Record<string, Pt[]>, tags: readonly string[]): Pt[] {
  let best: Pt[] = [], most = 0;
  for (const t of tags) { const n = new Set((all[t] ?? []).map((p) => p[1])).size; if (n > most) { most = n; best = all[t]; } }
  return best;
}
/** A balance on `end` (within five days) as known on `day`: the latest value filed by then. */
function balance(pts: readonly Pt[], end: string, day: string): number | null {
  let got: Pt | null = null;
  for (const p of pts) if (!p[0] && p[4] <= day && Math.abs(daysBetween(p[1], end)) <= 5) got = p; // oldest filing first
  return got ? got[2] : null;
}

export function figureRows(raw: unknown, from = FIGURES_FROM): FigureRow[] {
  const c = compactFacts(raw), sales = Object.fromEntries(Object.entries({ ...c.revenue, ...compactTags(raw, REVENUE_EVIDENCE_TAGS) }).filter(([t]) => REVENUE_EVIDENCE_TAGS.includes(t)));
  const extra = compactTags(raw, Object.values(HEADINGS).flat()), pick = Object.fromEntries(Object.entries(HEADINGS).map(([k, tags]) => [k, oneHeading(extra, tags)])) as Record<keyof typeof HEADINGS, Pt[]>;
  const days = new Map<string, Set<string>>();
  for (const pts of Object.values(c.assets ?? {})) for (const p of pts) if (!p[0] && p[1] >= from) (days.get(p[1]) ?? days.set(p[1], new Set()).get(p[1])!).add(p[4]);
  const newestBy = (day: string) => [...days].reduce((n, [e, ds]) => (e > n && [...ds].some((d) => d <= day) ? e : n), "");
  const cashTags = Object.values(c.cash ?? {})[0] ?? [], short = Object.values(c.sti ?? {})[0] ?? [], out: FigureRow[] = [];
  for (const end of [...days.keys()].sort()) {
    const first = [...days.get(end)!].sort()[0], now = newestBy(first) === end, m = now ? measuresAt({ assets: c.assets ?? {}, ni: c.ni ?? {}, cfo: c.cfo ?? {}, cash: c.cash ?? {}, sti: c.sti ?? {}, ltd: c.ltd ?? {}, shares: c.shares ?? {}, dilShares: c.dilShares ?? {} }, first, end) : null;
    const ttm = (byTag: Record<string, readonly Pt[]> | undefined) => ttmByTag(byTag ?? {}, first, end), ni = ttm(c.ni), held = balance(cashTags, end, first);
    out.push([first, end, Object.fromEntries(Object.entries(ttm(sales)).map(([t, v]) => [t, sig(v)!])), [ni.NetIncomeLoss ?? ni.ProfitLoss ?? null, ttm({ x: pick.capex }).x ?? null, balance(pick.inventory, end, first), balance(pick.receivables, end, first), balance(pick.dueSoon, end, first), held == null ? null : held + (balance(short, end, first) ?? 0), m?.runway_months ?? null, m?.debt_assets ?? null, m?.share_chg_12m ?? null].map(sig)]);
  }
  return out.filter((r) => Object.keys(r[2]).length || r[3].some((v) => v != null));
}
export function quartersFromFigures(rows: readonly FigureRow[]): Quarter[] {
  return rows.map(([filed, end, sales, v]) => {
    const q: Record<string, unknown> = { end, sales: Object.fromEntries(Object.entries(sales).map(([t, x]) => [t, [x, filed] as Fig])) };
    FIGURE_KEYS.forEach((k, i) => { if (v[i] != null) q[k] = [v[i], filed] as Fig; });
    return q as Quarter;
  }).sort((a, b) => (a.end < b.end ? -1 : 1));
}
