// algo21 item 1: the arithmetic of 2026-12-26-bp4-btc15-exchange-quote-forward, as the entry writes it. Pure.
//   pairs     a btc15 row of the build that stores the quote, with kx, kx.up true, the quote read at most 120 s from the
//             row's write, and an exchange chance (the middle of bid and ask, else the last price) in 0 to 1. Every other
//             row is left out and counted by reason.
//   the read  the FIRST 500 pairs in time order that have the exchange's own result, never more: whoever calls, and
//             whenever, reads the same 500 windows. Gain = (quote - y)^2 - (pAbove - y)^2; Newey-West t with lag 4.
//   the word  PASSES only after the whole-register correction (cells.ts finishOnce); a gain below 0 with t at most -2 is
//             THE EXCHANGE BETTER; anything else NO DIFFERENCE; under 500 when 2027-06-30 is over, TOO FEW TO TELL.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { studentUpper } from "../algo1/scan.ts";
import { rd, type OnceCell } from "../algo11/cells.ts";
import { kxChance, type Kx } from "../bp4/btc-quote.ts";
import { bp4Params } from "../bp4/params.ts";
import { neweyWestT } from "../harness.ts";

export const quoteTest = { registerId: bp4Params.btc.registerId, version: bp4Params.btc.version, readAt: 500, tBar: 2, lag: 4, gapSec: 120, /** the first day after the entry's last */ endsOn: "2027-07-01" } as const;
const Q = quoteTest;

export type QuoteRow = { slot: string; made: number; pAbove: number | null; kx: Partial<Kx> | null; /** what the read adds: the exchange's result, and the site's own */ yes?: boolean | null; siteAbove?: boolean | null };
export type QuotePair = { slot: string; made: number; ticker: string; p: number; quote: number; yes: boolean | null; siteAbove: boolean | null };

/** The pairs in time order, and why each other row is none. A window is one unit: a second row of it is left out. */
export function quotePairs(rows: readonly QuoteRow[]): { pairs: QuotePair[]; leftOut: Record<string, number> } {
  const leftOut: Record<string, number> = {}, pairs: QuotePair[] = [], seen = new Set<string>();
  const out = (why: string) => { leftOut[why] = (leftOut[why] ?? 0) + 1; };
  for (const r of [...rows].sort((a, b) => Date.parse(a.slot) - Date.parse(b.slot) || a.made - b.made)) {
    const kx = r.kx, at = typeof kx?.at === "string" ? Date.parse(kx.at) : NaN;
    if (!kx || typeof kx.ticker !== "string") { out("no quote"); continue; }
    if (kx.up !== true) { out("not an up question"); continue; }
    if (!(Math.abs(at - r.made) <= Q.gapSec * 1000)) { out("quote too far in time"); continue; }
    const quote = kxChance({ bid: kx.bid ?? null, ask: kx.ask ?? null, last: kx.last ?? null });
    if (quote == null) { out("no usable price in the quote"); continue; }
    if (r.pAbove == null || !(r.pAbove >= 0 && r.pAbove <= 1)) { out("no chance of ours"); continue; }
    if (seen.has(kx.ticker)) { out("a second row of the window"); continue; }
    seen.add(kx.ticker);
    pairs.push({ slot: r.slot, made: r.made, ticker: kx.ticker, p: r.pAbove, quote, yes: r.yes ?? null, siteAbove: r.siteAbove ?? null });
  }
  return { pairs, leftOut };
}

/** The entry's rows: the first 500 pairs that have a result. */
export const readPairs = (pairs: readonly QuotePair[]) => pairs.filter((p): p is QuotePair & { yes: boolean } => p.yes != null).slice(0, Q.readAt);

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export function quoteCell(pairs: readonly QuotePair[]): OnceCell {
  const mine = readPairs(pairs), n = mine.length, enough = n >= Q.readAt;
  const d = mine.map((x) => { const y = x.yes ? 1 : 0; return (x.quote - y) ** 2 - (x.p - y) ** 2; });
  const nw = n >= 3 ? neweyWestT(d, Q.lag) : null, m = mean(d), t = nw?.t != null && Number.isFinite(nw.t) ? nw.t : null;
  const half = Math.floor(n / 2);
  return {
    rows: n, dueDays: new Set(mine.map((x) => x.slot.slice(0, 10))).size, meanD: rd(m, 6), t: rd(t, 3), z: null, halves: [mean(d.slice(0, half)), mean(d.slice(half))].map((h) => rd(h, 6)),
    p: t == null ? null : studentUpper(t, n - 1), enough, barsOk: enough && m != null && m > 0 && t != null && t >= Q.tBar,
    otherwise: m != null && m < 0 && t != null && t <= -Q.tBar ? "THE EXCHANGE BETTER" : "NO DIFFERENCE",
  };
}

/** What the entry must also report, on the windows read. No verdict. */
export function quoteAlso(pairs: readonly QuotePair[], leftOut: Readonly<Record<string, number>>, failures: Readonly<Record<string, number>>) {
  const mine = readPairs(pairs), y = (x: { yes: boolean }) => (x.yes ? 1 : 0), rate = mean(mine.map(y)), both = mine.filter((x) => x.siteAbove != null);
  const slots = mine.map((x) => Date.parse(x.slot));
  return {
    note: "no verdict; a lower miss score is better",
    paired: pairs.length, leftOut: { ...leftOut, "no result of the exchange": pairs.filter((x) => x.yes == null).length },
    from: mine[0]?.slot ?? null, to: mine.at(-1)?.slot ?? null, /** places where the next window read is not the next quarter hour */ gaps: slots.filter((s, i) => i > 0 && s - slots[i - 1] > 900_000).length,
    missOurs: rd(mean(mine.map((x) => (x.p - y(x)) ** 2))), missExchange: rd(mean(mine.map((x) => (x.quote - y(x)) ** 2))), missFlat: rd(rate == null ? null : rate * (1 - rate)),
    sameChance: mine.filter((x) => x.p === x.quote).length,
    resultsDiffer: { compared: both.length, share: rd(mean(both.map((x) => (x.siteAbove === x.yes ? 0 : 1))), 4) },
    meanGap: rd(mean(mine.map((x) => x.p - x.quote)), 4), requestFailures: failures,
  };
}

export type QuoteLook = { date: string; cell: OnceCell; also?: unknown };
export type QuoteLine = { registerId: string; read: boolean; paired: number; line: string };
const f4 = (x: unknown) => (typeof x === "number" ? x.toFixed(4) : "not known");
/** What the Bitcoin card says: untested until the one read, then the answer with its count. `verdict`: the test ledger's word. */
export function quoteLine(withResult: number, look: QuoteLook | null, verdict: string | null): QuoteLine {
  const base = { registerId: Q.registerId, read: look != null, paired: look?.cell.rows ?? withResult };
  if (!look) return { ...base, line: `Untested against the exchange price: ${Math.min(withResult, Q.readAt)} of ${Q.readAt} windows collected.` };
  const c = look.cell, a = (look.also ?? {}) as ReturnType<typeof quoteAlso>;
  if (!c.enough) return { ...base, line: `Against Kalshi's own price: too few to tell, ${c.rows} windows where ${Q.readAt} were needed.` };
  const miss = `(miss score ${f4(a.missOurs)} for the estimate, ${f4(a.missExchange)} for Kalshi; lower is better)`;
  const said = c.barsOk
    ? verdict === "passed" ? "the estimate was the better forecast" : verdict === "did not pass" ? "the estimate's lead did not hold up once all our tests are counted" : "the estimate was ahead, but a last check across all our tests is still to come, so this is not a pass"
    : c.otherwise === "THE EXCHANGE BETTER" ? "Kalshi's price was the better forecast" : "no clear difference";
  return { ...base, line: `Against Kalshi's own price on ${c.rows} windows: ${said} ${miss}.` };
}
