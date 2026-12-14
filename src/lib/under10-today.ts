// "Today's 10" for the Under $10 tab (u10explode2 stage a; owner 2026-12-14: "Today's 10" as Under $10's default view).
//
// Which ten: the cheap group's strongest 20-session runs, by arm B's own rule and ranking (register
// 2026-12-02-cheap-stock-jump, arm B: top tenth of the group by 20-session return; the forward record writes the same
// names each session, ranked by that return). Arm B is the only Under $10 rule whose history pass survives the
// correction across every idea the register tried (models6, 2026-12-14-m6-register-wide-fdr: its cell B is the one BH
// survivor), and it still passes when measured from the next open with costs by price band
// (2026-12-14-m6-next-open-rescore). Both on TODAY'S SURVIVORS only: companies that failed are missing from that
// history, and the survivor-free test has not run. The live record has graded nothing yet.
//
// So the card says what the rule found on past data as RANGES (95%, month-block standard errors from the stored
// results), shows the 30% falls with equal weight, says the live record's state, and gives every row its risk flags
// (or "not read") and what a round trip costs at its price. No buy or sell words, no sizing, no orders.
import { costBand, costLine, seRange } from "./trade-cost.ts";
import { dilutionWord, inputsOf, riskFlags, type Flag, type SetupCompact } from "./under10-setup.ts";
import { comparableShares, type WideRow } from "./under10-wide.ts";

export const U10_TODAY_REGISTER = "2026-12-02-cheap-stock-jump";
export const U10_RESCORE_REGISTER = "2026-12-14-m6-next-open-rescore";
export const U10_FDR_REGISTER = "2026-12-14-m6-register-wide-fdr";
export const THIN_DOLLARS = 1_000_000;

/** One flag as the forward record wrote it (estimates.detail of kind cheap-a / cheap-b). */
export type ArmFlag = { arm: "A" | "B"; symbol: string; name: string; close: number; ret20: number; volumeMultiple: number; rank: number };

/** The forward tally the record keeps in kv "cheap-tally" (cheap-forward.ts ArmTally; only what the card reads). */
export type ArmRecord = { written: number; graded: number; jumps: number; drops: number; statusNote: string | null } | null;

export type U10Row = {
  rank: number;
  s: string;
  name: string;
  close: number;
  ret20: number;
  /** Dollars traded a day (20-day average) from the wide list; null when the stock is not on it today. */
  dv: number | null;
  sector: string | null;
  /** Risk facts as flags (under10-setup riskFlags) plus thin trading; empty when none was found. */
  flags: Array<{ text: string; avoid: boolean }>;
  /** True when neither the company's filings nor its share count were read: the row then says so. */
  unread: boolean;
  /** The dilution word for the year's share change, when comparable. */
  dilution: string | null;
  cost: string | null;
  /** Also flagged by arm A (breakout on heavy volume) today. */
  alsoA: boolean;
};

export type U10Today = {
  day: string | null;
  rows: U10Row[];
  /** Arm A's flags today, for the line under the ten (its pass does not survive the whole-register correction). */
  armA: Array<{ s: string; name: string; close: number }>;
  /** How many arm B flags the session wrote (the ten are the first ten by rank). */
  armBCount: number;
  record: ArmRecord;
  /** Wide-list and setup coverage for the ten, for the "what was read" line. */
  read: { onWide: number; setupRead: number };
};

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** The row's risk flags: the setup module's facts, then thin trading (dollar volume under $1 million a day). */
export function rowFlags(w: WideRow | null, c: SetupCompact | null): { flags: Array<{ text: string; avoid: boolean }>; unread: boolean } {
  const x = inputsOf(c);
  const flags: Flag[] = w ? riskFlags(w, x) : [];
  const out = flags.map((f) => ({ text: f.text, avoid: f.avoid }));
  if (w && fin(w.dv) && w.dv < THIN_DOLLARS) out.push({ text: `thin trading: about $${Math.round(w.dv / 1000).toLocaleString("en-US")}K a day`, avoid: false });
  const sharesRead = !!w && comparableShares(w.shares) != null;
  const unread = !x.filings && !sharesRead && (!w || w.st !== "ok");
  return { flags: out, unread };
}

/** Build the ten from the session's flags, the wide list's rows and the setup view's compact inputs. Pure. */
export function buildToday(a: {
  day: string | null;
  flags: readonly ArmFlag[];
  wide: ReadonlyMap<string, WideRow>;
  setup: ReadonlyMap<string, SetupCompact>;
  record: ArmRecord;
  limit?: number;
}): U10Today {
  const limit = a.limit ?? 10;
  const b = a.flags.filter((f) => f.arm === "B").sort((x, y) => x.rank - y.rank || (x.symbol < y.symbol ? -1 : 1));
  const aSet = new Set(a.flags.filter((f) => f.arm === "A").map((f) => f.symbol));
  const rows: U10Row[] = b.slice(0, limit).map((f, i) => {
    const w = a.wide.get(f.symbol) ?? null;
    const c = a.setup.get(f.symbol) ?? null;
    const { flags, unread } = rowFlags(w, c);
    return {
      rank: i + 1,
      s: f.symbol,
      name: f.name || w?.n || f.symbol,
      close: f.close,
      ret20: f.ret20,
      dv: w?.dv ?? null,
      sector: w?.sec || null,
      flags,
      unread,
      dilution: w ? dilutionWord(w.shares) : null,
      cost: costLine(f.close),
      alsoA: aSet.has(f.symbol),
    };
  });
  return {
    day: a.day,
    rows,
    armA: a.flags.filter((f) => f.arm === "A").sort((x, y) => x.rank - y.rank).map((f) => ({ s: f.symbol, name: f.name, close: f.close })),
    armBCount: b.length,
    record: a.record,
    read: { onWide: rows.filter((r) => a.wide.has(r.s)).length, setupRead: rows.filter((r) => a.setup.has(r.s)).length },
  };
}

// ------------------------------------------------------------------ the history, as ranges

/** The parts of the next-open re-score's results the card reads (src/lib/m6-next-open-results.ts). */
export type RescoreArm = {
  id: string;
  label: string;
  verdict: string;
  whole: { n: number; rate: number; baseRate: number; excess: number; se: number; avg: number; baseAvg: number; retSe: number; months: number };
  summary: { flagged: { n: number; stocks: number; dropRate: number; median: number } };
};
export type Rescore = {
  registerId: string;
  costs: string;
  oneX: { base: { whole: { n: number; jumpRate: number; dropRate: number; avg: number; median: number } }; arms: readonly RescoreArm[] };
  twoX: { base: { whole: { avg: number } }; arms: ReadonlyArray<{ id: string; whole: { avg: number } }> };
};

const pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const pts = (x: number) => (x * 100).toFixed(1);
const sgn = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;

export type HistoryLines = { says: string; ranges: string; falls: string; costs: string; caveat: string; verdict: string } | null;

/**
 * Arm B's past record in plain words, with 95% ranges from the stored month-block standard errors, the falls beside the
 * rises, and the twice-the-cost figure. `fdrWord` is the whole-register word for the entry ("survives ..."), or null
 * when that count is not on this build.
 */
export function armBHistory(r: Rescore | null | undefined, fdrWord: string | null): HistoryLines {
  const b = r?.oneX.arms.find((x) => x.id === "B");
  if (!r || !b) return null;
  const w = b.whole;
  const base = r.oneX.base.whole;
  const rise = seRange(w.excess, w.se);
  const gap = seRange(w.avg - w.baseAvg, w.retSe);
  const b2 = r.twoX.arms.find((x) => x.id === "B")?.whole.avg;
  return {
    says: `On five years of past prices, ${pc(w.rate)} of this rule's ${w.n.toLocaleString("en-US")} picks rose 30% within 20 trading days of the next morning's open, against ${pc(w.baseRate)} for all stocks from $1 to $10.`,
    ranges: `95% ranges, by resampling whole months: ${rise ? `${pts(rise.lo)} to ${pts(rise.hi)} points more 30% rises` : "–"}, and ${gap ? `${pts(gap.lo)} to ${pts(gap.hi)} points more average return over 20 trading days after costs` : "–"} (average ${sgn(w.avg)} against ${sgn(w.baseAvg)}).`,
    falls: `It also fell 30% more often: ${pc(b.summary.flagged.dropRate)} of picks against ${pc(base.dropRate)}, and the typical pick (the median) ended ${sgn(b.summary.flagged.median)}.`,
    costs: `Costs assumed: ${r.costs}.${b2 != null ? ` At twice those costs the average was ${sgn(b2)} against ${sgn(r.twoX.base.whole.avg)}.` : ""}`,
    caveat: "Measured on stocks still listed today: companies that failed are missing, which flatters these figures. The test that includes failed companies has not run yet.",
    verdict: `Passed its test on past data (${U10_TODAY_REGISTER}, re-measured from the next open in ${U10_RESCORE_REGISTER})${fdrWord ? `; ${fdrWord} (${U10_FDR_REGISTER})` : ""}. Not a live result.`,
  };
}

/** The live record in plain words: counts only, and when the first grades come. */
export function recordLine(r: ArmRecord): string {
  if (!r) return "Live record: not read.";
  if (!r.graded) return `Live record: ${r.written.toLocaleString("en-US")} picks written down since 2026-12-02, none graded yet (each is graded 20 trading days later).`;
  return `Live record: ${r.graded.toLocaleString("en-US")} of ${r.written.toLocaleString("en-US")} picks graded; ${r.jumps} rose 30%, ${r.drops} fell 30%.${r.graded < 300 ? " Too few to tell yet (judged at 300)." : ""}`;
}

/** Counts across the ten: risks on file, rows not read, thin trading, price bands. */
export function u10Counts(rows: readonly U10Row[]): string {
  const band = (k: string) => rows.filter((r) => costBand(r.close)?.key === k).length;
  const withRisk = rows.filter((r) => r.flags.length > 0).length;
  const avoid = rows.filter((r) => r.flags.some((f) => f.avoid)).length;
  const unread = rows.filter((r) => r.unread).length;
  return `${rows.length} names · ${band("under5")} under $5 · ${withRisk} with a risk on file${avoid ? ` (${avoid} with a serious one)` : ""} · ${unread} not yet read for risks`;
}

/**
 * The whole-register correction's word for one arm of the jump test, read from models6's results file
 * (src/lib/m6-register-fdr-results.ts, register 2026-12-14-m6-register-wide-fdr): survives when the arm's cell is
 * among its Benjamini-Hochberg survivors. Null when the file carries no survivor list.
 */
export function fdrWordFor(fdr: { bhSurvivors?: ReadonlyArray<{ registerId: string; label: string }> } | null | undefined, arm: "A" | "B"): string | null {
  if (!fdr || !Array.isArray(fdr.bhSurvivors)) return null;
  return fdr.bhSurvivors.some((s) => s.registerId === U10_TODAY_REGISTER && s.label === arm) ? "survives the whole-register correction" : "does not survive the whole-register correction";
}
