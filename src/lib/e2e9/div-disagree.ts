// e2e9 brief item 3: the Dividends tab's 5- and 10-year total returns against a payment the two sources give different
// amounts for (audit1 div-event-yield, cause "Marketstack lists another amount", on today's share basis since e2e9).
// For each such payment: is its month inside the window a shown return compounds over, and by how much would that
// return move if Marketstack's amount (put on today's basis) were the right one. Size only: nothing is changed. Pure.
import { returnsOver } from "../dividends.ts";
import { oncePerPayment } from "../pipeline9/dividend-lists.ts";

export type MonthBar = { m: string; close: number };
export type DivEvent = { day: string; amount: number };
export type Disagreement = { symbol: string; day: string; amount: number; msToday: number };
export type ShownRow = { s: string; tr5?: number | null; tr10?: number | null; asOf?: string | null };
export type Window = { k: 5 | 10; shown: number | null; inside: boolean; recomputed: number | null; withMs: number | null; delta: number | null };
export type Sized = Disagreement & { windows: Window[] };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function sizeOne(p: Disagreement, row: ShownRow | null | undefined, months: readonly MonthBar[], events: readonly DivEvent[], today: string): Sized {
  const asOf = row?.asOf && /^\d{4}-\d{2}-\d{2}/.test(row.asOf) ? row.asOf.slice(0, 10) : today;
  const once = oncePerPayment(events.filter((e) => e && typeof e.day === "string" && fin(e.amount)));
  // The one payment replaced by Marketstack's amount on today's basis (the first event on its day with its amount).
  let swapped = false;
  const alt = once.map((e) => {
    if (!swapped && e.day === p.day && Math.abs(e.amount - p.amount) <= 1e-9 * Math.max(1, Math.abs(p.amount))) {
      swapped = true;
      return { ...e, amount: p.msToday };
    }
    return e;
  });
  const windows: Window[] = ([5, 10] as const).map((k) => {
    const shown = fin(row?.[k === 5 ? "tr5" : "tr10"]) ? (row![k === 5 ? "tr5" : "tr10"] as number) : null;
    const r0 = returnsOver(months, once, k, asOf, 0);
    const m = p.day.slice(0, 7);
    const inside = !!r0 && m > r0.from && m <= r0.to;
    const r1 = inside && swapped ? returnsOver(months, alt, k, asOf, 0) : null;
    return { k, shown, inside, recomputed: r0?.total ?? null, withMs: r1?.total ?? null, delta: r0 && r1 ? r1.total - r0.total : null };
  });
  return { ...p, windows };
}

export type DisagreeSummary = {
  payments: number;
  /** Inside the window of a return the tab shows (shown not null). */
  inShown5: number; inShown10: number;
  /** Of those, the return would move by more than one percentage point a year on Marketstack's amount. */
  over1pt5: number; over1pt10: number;
  /** The tab's shown figure against this check's own recompute from the same rows (within 1e-6): the recompute is the tab's. */
  recomputeAgrees: number; recomputeChecked: number;
  lines: string[];
};

export function summarise(sized: readonly Sized[]): DisagreeSummary {
  const w = (k: 5 | 10) => sized.map((s) => s.windows.find((x) => x.k === k)!).filter((x) => x && x.inside && x.shown != null);
  const big = (k: 5 | 10) => w(k).filter((x) => fin(x.delta) && Math.abs(x.delta) > 0.01).length;
  const checked = sized.flatMap((s) => s.windows).filter((x) => x.shown != null && x.recomputed != null);
  const agrees = checked.filter((x) => Math.abs((x.shown as number) - (x.recomputed as number)) <= 1e-6).length;
  const out: DisagreeSummary = { payments: sized.length, inShown5: w(5).length, inShown10: w(10).length, over1pt5: big(5), over1pt10: big(10), recomputeAgrees: agrees, recomputeChecked: checked.length, lines: [] };
  out.lines.push(`${out.payments} payments over 25% of their month's close that Marketstack lists at another amount on today's share basis`);
  out.lines.push(`inside a shown 5-year total return: ${out.inShown5} (${out.over1pt5} would move by more than 1 point a year on Marketstack's amount); 10-year: ${out.inShown10} (${out.over1pt10})`);
  out.lines.push(`the check's own recompute matches the tab's shown return on ${agrees} of ${checked.length}`);
  return out;
}
