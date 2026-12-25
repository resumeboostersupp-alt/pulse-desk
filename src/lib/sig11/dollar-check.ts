// sig11 (G4, brief item 2: "dollar volume" on the Screener's rows hand-checked on stored rows): the Screener's stored
// dollar volume and its liquidity line worked out a second time from the stock's stored pack, for the screener audit
// (/api/collect?only=audit1&family=screener, ratings2/screener-audit.server.ts). Pure, and written without the site's
// figure code (screener-every.ts dollarVolume, liquidityOf): a mistake there cannot hide here.
//
// The figure as the page states it: the usual day's trading in dollars, the median of close x volume over the newest
// 20 stored sessions that carry a volume (5 needed), else the newest such session alone. Three readings are reported:
//   asStored   the site's convention: of an even count, the upper of the two middle values (20 values: the 11th smallest)
//   textbook   the median as usually defined: of an even count, the mean of the two middle values
//   noZeros    the site's convention with zero-volume sessions left out (the "x usual" figure reads a zero volume as a
//              missing print; the dollar volume counts it as a session nobody traded)
// and, for each, whether it puts the row on another side of the $1M or $100k line than the stored liquidity.
// Descriptive: it changes no row, record or rule (the liquidity line feeds registered records; any change is a new
// registered version).

export type PackLike = { d: readonly string[]; c: readonly number[]; v: readonly (number | null | undefined)[] };
export type DvRow = { symbol: string; dollarVol: number | null; dvBasis: string | null; liquidity: string | null };

const LIQUID = 1_000_000;
const VERY_THIN = 100_000;
const lineOf = (x: number | null): string | null => (x == null ? null : x < VERY_THIN ? "very-thin" : x < LIQUID ? "thin" : "liquid");

/** The newest 20 stored sessions with a volume (0 or more) and a positive close, newest first, as close x volume. */
export function windowDollars(p: PackLike): number[] {
  const out: number[] = [];
  for (let i = p.d.length - 1; i >= 0 && out.length < 20; i--) {
    const v = p.v[i];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && p.c[i] > 0) out.push(v * p.c[i]);
  }
  return out;
}

const sorted = (xs: readonly number[]) => [...xs].sort((a, b) => a - b);
/** Of an even count, the upper of the two middle values. */
export const upperMedian = (xs: readonly number[]): number | null => (xs.length ? sorted(xs)[Math.floor(xs.length / 2)] : null);
/** Of an even count, the mean of the two middle values. */
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = sorted(xs);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export type DvReading = { value: number | null; basis: "usual" | "session" | null };
/** One reading from the window's dollars: the middle value of 5 or more, else the newest session. */
const reading = (xs: readonly number[], mid: (xs: readonly number[]) => number | null): DvReading =>
  !xs.length ? { value: null, basis: null } : xs.length < 5 ? { value: xs[0], basis: "session" } : { value: mid(xs), basis: "usual" };

export type DvCheck = {
  symbol: string; stored: number | null; basis: string | null; window: number; zeros: number;
  asStored: DvReading; textbook: DvReading; noZeros: DvReading;
  /** The stored figure against the site's own convention, worked out here: same within $1 (the row rounds to dollars), or differs. */
  cell: "same" | "differs" | "blank" | "unread" | "unchecked";
  /** Readings that put the row on another side of a line than the stored figure (liquidity lines at $1M and $100k). */
  crosses: Array<"textbook" | "noZeros">;
};

/** One row against its pack. Rows read from another figure (Marketstack's) are unchecked: the pack did not make them. */
export function dvCheckRow(r: DvRow, p: PackLike | null): DvCheck {
  const xs = p ? windowDollars(p) : [];
  const zeros = xs.filter((x) => x === 0).length;
  const asStored = reading(xs, upperMedian);
  const textbook = reading(xs, median);
  const noZeros = reading(xs.filter((x) => x > 0), upperMedian);
  const packMade = r.dvBasis === "usual" || r.dvBasis === "session" || r.dvBasis == null;
  let cell: DvCheck["cell"];
  if (!packMade) cell = "unchecked";
  else if (r.dollarVol == null) cell = asStored.value == null ? "blank" : "unread";
  else if (asStored.value == null) cell = "unchecked";
  else cell = Math.abs(r.dollarVol - asStored.value) <= 1 && r.dvBasis === asStored.basis ? "same" : "differs";
  const storedLine = lineOf(r.dollarVol);
  const crosses: DvCheck["crosses"] = [];
  if (packMade && storedLine != null) {
    if (textbook.value != null && lineOf(textbook.value) !== storedLine) crosses.push("textbook");
    if (noZeros.value != null && lineOf(noZeros.value) !== storedLine) crosses.push("noZeros");
  }
  return { symbol: r.symbol, stored: r.dollarVol, basis: r.dvBasis, window: xs.length, zeros, asStored, textbook, noZeros, cell, crosses };
}

/** The sample's tally: cells, rows with a zero volume in the window, and rows each other reading would move across a line. */
export function dvTally(rows: readonly DvCheck[]) {
  const cells = { same: 0, differs: 0, blank: 0, unread: 0, unchecked: 0 };
  for (const r of rows) cells[r.cell]++;
  const rel = (a: number | null, b: number | null) => (a != null && b != null && b > 0 ? Math.abs(a / b - 1) : null);
  const gaps = rows.map((r) => rel(r.textbook.value, r.asStored.value)).filter((x): x is number => x != null).sort((a, b) => a - b);
  return {
    of: rows.length, cells,
    withZeroVolume: rows.filter((r) => r.zeros > 0).length,
    crossTextbook: rows.filter((r) => r.crosses.includes("textbook")).map((r) => r.symbol),
    crossNoZeros: rows.filter((r) => r.crosses.includes("noZeros")).map((r) => r.symbol),
    textbookGapMedian: gaps.length ? gaps[Math.floor(gaps.length / 2)] : null,
    textbookGapMax: gaps.length ? gaps[gaps.length - 1] : null,
    differs: rows.filter((r) => r.cell === "differs" || r.cell === "unread").slice(0, 20).map((r) => ({ symbol: r.symbol, stored: r.stored, basis: r.basis, want: r.asStored })),
  };
}
