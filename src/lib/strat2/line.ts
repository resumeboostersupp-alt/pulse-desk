// strat2: WHAT A TREASURY BOND OF FIXED LENGTH EARNED, worked out from published yields. The formula, the gaps and the
// bars: research/strat2/line-rules.md. A second program written from that page alone (research/strat2/second/line.py)
// must agree. Pure: rows in, lines out. A length that was not published on a day has no figure; nothing is filled in.

export const LENGTHS = [2, 5, 7, 10, 20, 30] as const;
export type Length = (typeof LENGTHS)[number];
/** The next shorter length for the length that is left, first one published that day. */
export const SHORTER: Record<Length, readonly number[]> = { 2: [1], 5: [3], 7: [5], 10: [7, 5], 20: [10], 30: [20, 10] };
/** The columns of H.15's daily file, in years (null: bills, not used). */
export const COLUMNS = [null, null, null, 1, 2, 3, 5, 7, 10, 20, 30] as const;
/** Treasury published no 30-year yield in these days, whatever a later file holds. */
export const NO_THIRTY = ["2002-02-19", "2006-02-08"] as const;
/** The oldest open test began on 2026-12-02. */
export const LAST = "2026-12-01";

export type YieldDay = { day: string; y: Partial<Record<number, number>> };
export const dayNumber = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** H.15's file as rows of yields in percent. A published day has a 10-year yield. */
export function parseH15(text: string, last = LAST): YieldDay[] {
  const out: YieldDay[] = [];
  for (const l of text.split(/\r?\n/).slice(6)) {
    const [day, ...x] = l.split(",").map((z) => z.trim().replace(/^"|"$/g, ""));
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || day > last) continue;
    const y: Partial<Record<number, number>> = {};
    COLUMNS.forEach((n, i) => { if (n === null || x[i] === undefined || x[i] === "" || x[i] === "ND") return; const v = Number(x[i]); if (!Number.isFinite(v)) throw new Error(`${day}: a yield that is no number: ${x[i]}`); y[n] = v; });
    if (day >= NO_THIRTY[0] && day <= NO_THIRTY[1]) delete y[30];
    if (y[10] !== undefined) out.push({ day, y });
  }
  return out;
}

/** What 1 paid for a new bond of n years at yield y (a fraction) is worth `days` later at yield z, interest gathered included. */
export function worth(n: number, y: number, z: number, days: number): number {
  const v = 1 / (1 + z / 2), k = 2 * n, end = v ** k, paid = z === 0 ? k : (1 - end) / (z / 2);
  return (1 + z / 2) ** ((2 * days) / 365.25) * ((y / 2) * paid + end);
}
/** The yield (percent) on a day for a bond of n years with `days` gone. */
export function leftYield(q: YieldDay, n: Length, days: number): number | null {
  const a = q.y[n], m = SHORTER[n].find((s) => q.y[s] !== undefined);
  if (a === undefined) return null;
  return m === undefined ? a : a - ((a - (q.y[m] as number)) * (days / 365.25)) / (n - m);
}
export function gainOf(n: Length, from: YieldDay, to: YieldDay): number | null {
  const y = from.y[n], days = dayNumber(to.day) - dayNumber(from.day), z = leftYield(to, n, days);
  return y === undefined || z === null ? null : worth(n, y / 100, z / 100, days) - 1;
}

export type Lines = { days: string[]; gain: Record<Length | "long", Array<number | null>> };
export function linesOf(rows: readonly YieldDay[]): Lines {
  const g = (n: Length) => rows.map((r, i) => (i ? gainOf(n, rows[i - 1], r) : null));
  const gain = { 2: g(2), 5: g(5), 7: g(7), 10: g(10), 20: g(20), 30: g(30) };
  return { days: rows.map((r) => r.day), gain: { ...gain, long: gain[20].map((x, i) => x ?? gain[30][i]) } };
}
/** What a dollar in 13-week bills was worth on each day, from 100. bills: [day, discount rate in percent], in order. */
export function cashOf(days: readonly string[], bills: ReadonlyArray<readonly [string, number]>): number[] {
  const out = [100]; let k = -1;
  for (let i = 1; i < days.length; i++) {
    while (k + 1 < bills.length && bills[k + 1][0] <= days[i - 1]) k++;
    if (k < 0) throw new Error(`no bill rate on or before ${days[i - 1]}`);
    out.push(out[i - 1] * (1 - ((bills[k][1] / 100) * 91) / 360) ** (-(dayNumber(days[i]) - dayNumber(days[i - 1])) / 91));
  }
  return out;
}
