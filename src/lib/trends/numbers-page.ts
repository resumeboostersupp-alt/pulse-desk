// earn8: "What the numbers show": which trends may be shown, in which order, and their words. Pure. Facts with their reports; no
// score, no rank, no call. Only kinds that passed on real company-quarters kept apart are here (numbers-results.ts; a test holds it).
import { KINDS, SIDE, type Found, type Kind, type Mark } from "./numbers.ts";
import { monthOf } from "./page.ts";

export const SHOWN = ["cash-low", "sales-slower", "gross-better", "shares-fewer", "shares-more"] as const satisfies readonly Kind[];
export type Shown = (typeof SHOWN)[number];
export const MOST = 3;
/** One line as stored: the kind and its two figures, each with its quarter-end, its report's day and the report. */
export type Line = { kind: Shown; from: Mark & { url: string | null }; to: Mark & { url: string | null } };
/** One company at its newest quarter-end; `unread` are the kinds its figures do not allow. */
export type StockNumbers = { name: string | null; end: string; filed: string; unread: Shown[]; lines: Line[] };
export type NumbersMeta = { v: 1; asOf: string; builtAt: string; companies: number; read: number; byKind: Record<Shown, number> };
export type NumbersRow = StockNumbers & { s: string };

export const isShown = (k: string): k is Shown => (SHOWN as readonly string[]).includes(k);
export const shownOf = (found: readonly Found[]): Array<Found & { kind: Shown }> => KINDS.flatMap((k) => found.filter((f): f is Found & { kind: Shown } => f.kind === k && isShown(k)));
/** At most three: the first good one and the first bad one before any second of the same side, in the fixed order of the kinds. */
export function pick<T extends { kind: Kind }>(lines: readonly T[], most = MOST): T[] {
  const inOrder = [...lines].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)), first = (side: string) => inOrder.find((l) => SIDE[l.kind] === side), lead = [first("good"), first("bad")].filter((x): x is T => x != null);
  const chosen = [...lead, ...inOrder.filter((l) => !lead.includes(l))].slice(0, most);
  return inOrder.filter((l) => chosen.includes(l));
}

const whole = (x: number) => `${Math.abs(100 * x).toFixed(Math.abs(x) < 0.0995 ? 1 : 0)}%`;
const than = (x: number) => (Math.abs(x) < 0.0005 ? "the same as" : `${whole(x)} ${x < 0 ? "lower than" : "higher than"}`);
const dollars = (x: number) => `$${(100 * x).toFixed(2)}`;
const months = (x: number) => { const n = Math.round(x); return n < 1 ? "less than one month" : `${n} month${n === 1 ? "" : "s"}`; };
const count = (x: number) => (x >= 999.5e6 ? `${(x / 1e9).toFixed(2)} billion` : x >= 1e6 ? `${(x / 1e6).toFixed(x < 99.95e6 ? 1 : 0)} million` : Math.round(x).toLocaleString("en-US"));
/** What stands on the filter and at the head of a line. */
export const HEADS: Readonly<Record<Shown, string>> = { "cash-low": "Cash is running low", "sales-slower": "Sales growth slowed or ended", "gross-better": "Keeps more of each $100 of sales", "shares-fewer": "Fewer shares", "shares-more": "More shares" };
export const EXPLAIN: Readonly<Record<Shown, string>> = {
  "cash-low": "The business has spent more cash than it took in for a year, and what it holds would last less than 12 months at that rate",
  "sales-slower": "Sales were growing a year ago. Since then the growth has become smaller, or has turned into a fall",
  "gross-better": "After paying what it costs to make or buy the things it sells, the company keeps more of each $100 than a year ago. Office pay, interest and tax still come out of that",
  "shares-fewer": "There are fewer shares than a year ago, so each one is a bigger part of the company",
  "shares-more": "There are more shares than a year ago, so each one is a smaller part of the company",
};
export const headOf = (l: Pick<Line, "kind" | "to">): string => (l.kind === "sales-slower" && l.to.x! < -0.0005 ? "Sales were growing, and now fall" : l.kind === "sales-slower" ? "Sales growth is slowing" : HEADS[l.kind]);
/** The two figures in words, the newest first: [now, a year before]. */
export function figuresOf(l: Pick<Line, "kind"> & { from: Mark; to: Mark }): [now: string, then: string] {
  const a = l.from.x, b = l.to.x!, now = monthOf(l.to.end), then = monthOf(l.from.end);
  if (l.kind === "sales-slower") return [`Sales of the 12 months to ${now} were ${than(b)} in the 12 months before.`, `A year earlier (to ${then}) they were ${than(a!)} in the 12 months before.`];
  if (l.kind === "gross-better") return [
    b < 0 ? `For every $100 of sales, it paid ${dollars(1 - b)} to make or buy what it sold, in the 12 months to ${now}.` : `Of every $100 of sales, ${dollars(b)} was left after paying to make or buy what it sold, in the 12 months to ${now}.`,
    a! < 0 ? `A year earlier (to ${then}) nothing was left: it paid ${dollars(1 - a!)} for every $100 of sales.` : `A year earlier (to ${then}) it was ${dollars(a!)}.`,
  ];
  if (l.kind === "cash-low") return [`If it keeps using cash as it did over the last 12 months, the cash it held at the end of ${now} would last about ${months(b)} from then.`, a == null ? `A year earlier (${then}) the business took in more cash than it used.` : `A year earlier (${then}) it was about ${months(a)}.`];
  const r = b / a! - 1;
  return [`${count(b)} shares in the report for ${now}, ${whole(r)} ${r < 0 ? "fewer" : "more"} than a year earlier.`, `In the report for ${then} it was ${count(a!)}.`];
}
