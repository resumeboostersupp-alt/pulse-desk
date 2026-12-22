// pipeline13 (brief item 2; owner: "We need accurate buy ratings"): two Yahoo copies of one stock that disagree more
// than JUMP times (the every-stock row against the Screener's pack: MECPF 0.005 against 0.11, GLTR 151.70 against 15.17
// on 2026-12-18), and a newest close more than JUMP times its previous one that no split list explains (CDT 0.019 to
// 1.35, RETO 0.1275 to 6.66 on 2026-12-21). Pure; the store side is price-checks.server.ts.
//
// The rule (decided before any outcome was read, from the stored evidence only):
//   - a listed split of the same size (either list, within 3 sessions, ratio within 25%) explains the jump;
//   - under a cent, a jump is one-tick noise;
//   - otherwise as-traded volume decides: a reverse split of N shares into one leaves the money traded about the same
//     and cuts the shares traded about N times. Shares traded on the jump day at or under 3/N of the median of the 5
//     sessions before: a share change not yet listed (for a fall, the money traded within 3x of before while the
//     price fell more than 3x). Shares traded up and the money traded at least 10x: a real move;
//   - anything else is uncertain.
// Only "real move" counts as a move. Every other verdict leaves no day change and no gain, with the reason, and the
// stock is skipped by anything that ranks it on the jump.
import { subCentNote } from "../formulas2/ticks.ts";

export const JUMP = 3;
export const PRICE_CHECKS_KEY = "pipeline13-price-checks";

export type JumpVerdict = "real move" | "listed split" | "share change not listed" | "one-tick noise" | "uncertain";
export type Split = { day: string; ratio: number };
export type JumpInput = { day: string; before: number; after: number; volAfter: number | null; volBefore: ReadonlyArray<number | null>; splits: readonly Split[]; daysNear: (a: string, b: string) => number };
export type Jump = { day: string; before: number; after: number; times: number; verdict: JumpVerdict; why: string; shareVolRatio: number | null; moneyRatio: number | null };

const median = (xs: number[]): number | null => {
  const s = xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

export function judgeJump(a: JumpInput): Jump {
  const r = a.after / a.before;
  const times = r2(Math.max(r, 1 / r));
  const base = { day: a.day, before: a.before, after: a.after, times };
  // A split's ratio is new shares per old (a 1-for-25 is 0.04), so the price moves by 1 / ratio.
  const listed = a.splits.find((s) => s.ratio > 0 && a.daysNear(s.day, a.day) <= 3 && Math.abs(Math.log((1 / s.ratio) / r)) <= Math.log(1.25));
  const vb = median(a.volBefore.map((v) => Number(v ?? 0)));
  const va = a.volAfter != null && a.volAfter > 0 ? a.volAfter : null;
  const shareVolRatio = vb && va ? va / vb : null;
  const moneyRatio = shareVolRatio != null ? shareVolRatio * r : null;
  const ev = { shareVolRatio: shareVolRatio == null ? null : Math.round(shareVolRatio * 1000) / 1000, moneyRatio: moneyRatio == null ? null : Math.round(moneyRatio * 100) / 100 };
  if (listed) return { ...base, ...ev, verdict: "listed split", why: `a split of ${listed.ratio} is listed on ${listed.day}; the price moved ${r2(r)}x, the same size` };
  if (Math.max(a.before, a.after) < 0.01) return { ...base, ...ev, verdict: "one-tick noise", why: `both closes are under a cent (${a.before} to ${a.after}); one tick is ${times}x` };
  if (shareVolRatio == null) return { ...base, ...ev, verdict: "uncertain", why: "no as-traded volume for the day or the 5 sessions before, so a share change cannot be told from a move" };
  if (r > 1 && shareVolRatio <= JUMP / r) return { ...base, ...ev, verdict: "share change not listed", why: `the price rose ${r2(r)}x while the shares traded fell to ${ev.shareVolRatio} of the 5 sessions before (money traded ${ev.moneyRatio}x): a reverse split no list holds yet` };
  if (r < 1 && moneyRatio! >= 1 / JUMP && moneyRatio! <= JUMP) return { ...base, ...ev, verdict: "share change not listed", why: `the price fell to ${r2(r)} of the close before while the shares traded rose ${r2(shareVolRatio)}x (money traded ${ev.moneyRatio}x): a split no list holds yet` };
  if (r > 1 && shareVolRatio >= 1 && moneyRatio! >= 10) return { ...base, ...ev, verdict: "real move", why: `the shares traded rose ${r2(shareVolRatio)}x and the money traded ${ev.moneyRatio}x with the price: a real move` };
  return { ...base, ...ev, verdict: "uncertain", why: `the price moved ${r2(r)}x and the shares traded ${ev.shareVolRatio}x of the 5 sessions before: neither a share change nor a move is shown` };
}

export type CopyVerdict = "row right" | "pack right" | "uncertain";
export type CopyInput = { day: string; row: number; pack: number; /** Closes of the same stock from stores other than these two Yahoo copies, on that day or within 5 sessions. */ others: ReadonlyArray<{ store: string; day: string; close: number }>; /** The pack's level change nearest before the day, if its closes moved more than JUMP times between two sessions. */ packJump: Jump | null };
export type Copies = { symbol: string; day: string; row: number; pack: number; times: number; verdict: CopyVerdict; why: string };

/** Which of two copies more than JUMP times apart is right, from the stored evidence alone. */
export function judgeCopies(symbol: string, a: CopyInput): Copies {
  const times = r2(Math.max(a.row / a.pack, a.pack / a.row));
  const base = { symbol, day: a.day, row: a.row, pack: a.pack, times };
  const near = (x: number, y: number) => Math.abs(Math.log(x / y)) <= Math.log(1.5);
  const rowOk = a.others.filter((o) => near(o.close, a.row));
  const packOk = a.others.filter((o) => near(o.close, a.pack));
  if (rowOk.length && !packOk.length) return { ...base, verdict: "row right", why: `${rowOk.map((o) => `${o.store} ${o.day} ${o.close}`).join(", ")} agree with the row` };
  if (packOk.length && !rowOk.length) return { ...base, verdict: "pack right", why: `${packOk.map((o) => `${o.store} ${o.day} ${o.close}`).join(", ")} agree with the pack` };
  if (a.packJump && a.packJump.verdict === "share change not listed" && near(a.row, a.packJump.before)) return { ...base, verdict: "pack right", why: `the pack's closes stepped ${a.packJump.times}x on ${a.packJump.day} with the shares traded falling to ${a.packJump.shareVolRatio} (a share change), and the row is still at the level before it` };
  const seen = a.others.length ? `the other stores (${a.others.map((o) => `${o.store} ${o.day} ${o.close}`).join(", ")}) agree with neither or both` : "no other store holds the stock near that day";
  return { ...base, verdict: "uncertain", why: `${seen}${a.packJump ? `; the pack's step on ${a.packJump.day} is ${a.packJump.verdict}` : ""}` };
}

export type PriceChecks = {
  at: string;
  rule: string;
  jumps: Record<string, Jump>;
  copies: Record<string, Copies>;
  /** formulas2: per symbol, the days of one-session spikes another store holds too; every other spike is left out of the figures (formulas2/spikes.ts). */
  spikesConfirmed?: Record<string, string[]>;
  /** formulas2: how many one-session spikes the census found, and how many another store confirmed. */
  spikeCount?: { found: number; confirmed: number };
};

/** The day change a page may show from a row's price and previous close, with the reason when it may not. Pure. */
export function guardDayChange(symbol: string, price: number | null, prev: number | null, day: string | null, checks: PriceChecks | null): { change: number | null; note: string | null } {
  const copy = checks?.copies[symbol];
  if (copy && copy.verdict === "uncertain") return { change: null, note: copyNote(copy) };
  if (price == null || !(prev != null && prev > 0) || !(price > 0)) return { change: null, note: null };
  // formulas2: under a cent one price step is more than 1% of the price (formulas2/ticks.ts).
  const tick = subCentNote(prev, price);
  if (tick) return { change: null, note: tick };
  const r = price / prev;
  if (r <= JUMP && r >= 1 / JUMP) return { change: r - 1, note: null };
  const j = checks?.jumps[symbol];
  if (j && j.verdict === "real move" && j.day === day) return { change: r - 1, note: null };
  return { change: null, note: `No day change: the price moved ${r2(Math.max(r, 1 / r))}x from the previous close (${prev} to ${price})${j && j.day === day ? `, and ${j.why}` : ", which is not yet checked against the shares traded and the split lists"}. It is not counted as a gain or a loss.` };
}

/** The sentence a page shows for two copies that disagree and cannot be settled. */
export function copyNote(c: Copies): string {
  return `Uncertain price: two Yahoo copies of ${c.day} disagree ${c.times}x (${c.row} on the every-stock list, ${c.pack} in the Screener's daily store), and ${c.why}. Neither is used for a rating.`;
}

/** Whether a stock must be left out of any ranking, rating or record that reads its newest move (for the ratings round). */
export function skipForRatings(symbol: string, checks: PriceChecks | null): string | null {
  const c = checks?.copies[symbol];
  if (c && c.verdict !== "row right" && c.verdict !== "pack right") return copyNote(c);
  const j = checks?.jumps[symbol];
  if (j && j.verdict !== "real move" && j.verdict !== "listed split") return `the newest close moved ${j.times}x on ${j.day}: ${j.why}`;
  return null;
}
