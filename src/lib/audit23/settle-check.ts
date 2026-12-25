// audit23 (G2, register 2026-12-25-audit23-settlement-cross-check, descriptive): our stored outcomes checked against the
// exchanges' own settled results, from the grading requests we already send. No new host, no new request.
//
// (1) Every reply the grader reads is checked again on a field of the same market that our verdict does not read:
//     Kalshi's settlement value (`settlement_value_dollars`, else `settlement_value` in cents) and its status;
//     Polymarket's resolution status (`umaResolutionStatus`) and whether the paid side is paid exactly 1 and 0.
// (2) The free places of each exchange's last grading request (a request holds at most 60 Kalshi tickers or 40
//     Polymarket ids, and the queue rarely fills the last one) carry stored results written one to thirty days ago,
//     asked again. What the exchange says now is compared with what we stored. Nothing is ever re-scored or rewritten:
//     a difference is listed for the owner, never applied.
import { kalshiVerdict, polymarketVerdict, type Verdict } from "../bets-guard.ts";

/** The most stored results one run re-asks, per exchange: the free places of its last request, never a new request. */
export const RECHECK_PER_ASK = { kalshi: 60, polymarket: 40 } as const;
/** The kv row the tally is kept in. */
export const SETTLE_CHECK_KEY = "audit23-settle-check";
/** Examples kept of each kind of difference, newest first. */
export const KEEP_EXAMPLES = 40;

/** Free places in the last request of a list asked `per` at a time: none when the list is empty or fills it. */
export function spareOf(n: number, per: number): number {
  if (!(n > 0)) return 0;
  const r = n % per;
  return r === 0 ? 0 : per - r;
}

const num = (x: unknown): number | null => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) ? v : null;
};

/** How the other field of one returned market reads our verdict. */
export type Cross = "agree" | "disagree" | "no field";

/**
 * Kalshi: a market our verdict settles yes (no) should carry a settlement value of one dollar (zero), and a status
 * that is not a trading one. `settlement_value_dollars` is read first, then `settlement_value` in cents.
 * Returns null for a market our verdict does not settle.
 */
export function kalshiCross(m: Record<string, unknown>): { verdict: Verdict; value: Cross; status: Cross } | null {
  const verdict = kalshiVerdict(m);
  if (verdict !== "yes" && verdict !== "no") return null;
  const dollars = num(m.settlement_value_dollars);
  const cents = num(m.settlement_value);
  const paid = dollars != null ? dollars : cents != null ? cents / 100 : null;
  const value: Cross = paid == null ? "no field" : (verdict === "yes" ? paid >= 0.99 : paid <= 0.01) ? "agree" : "disagree";
  const s = typeof m.status === "string" ? m.status.toLowerCase() : "";
  const status: Cross = !s ? "no field" : ["active", "open", "initialized", "unopened", "paused"].includes(s) ? "disagree" : "agree";
  return { verdict, value, status };
}

const pricesOf = (x: unknown): number[] | null => {
  let p = x;
  try {
    if (typeof p === "string") p = JSON.parse(p);
  } catch {
    return null;
  }
  return Array.isArray(p) ? p.map((v) => Number(v)) : null;
};

/**
 * Polymarket: a market our verdict settles should be resolved ("resolved" in umaResolutionStatus; our verdict also
 * settles a closed market with no status at all, `status` "no field") and pay the winning side exactly 1 and the
 * other exactly 0 (our verdict accepts 0.99 and 0.01, `exact` "disagree" when it took one in between).
 */
export function polymarketCross(m: Record<string, unknown>): { verdict: Verdict; status: Cross; exact: Cross } | null {
  const verdict = polymarketVerdict(m);
  if (verdict !== "yes" && verdict !== "no") return null;
  const s = typeof m.umaResolutionStatus === "string" ? m.umaResolutionStatus.toLowerCase() : "";
  const status: Cross = !s ? "no field" : s === "resolved" ? "agree" : "disagree";
  const p = pricesOf(m.outcomePrices);
  const exact: Cross = !p || p.length !== 2 ? "no field" : (verdict === "yes" ? p[0] === 1 && p[1] === 0 : p[0] === 0 && p[1] === 1) ? "agree" : "disagree";
  return { verdict, status, exact };
}

/** A stored result, as bet_results keeps it. */
export type Stored = { venue: string; id: string; yes: boolean | null; reason: string | null };

/** What the exchange says now about a stored result. */
export type Recheck = "same" | "flipped" | "unsettled" | "settled now" | "not returned";

/**
 * One stored result against the exchange's word now. `now` undefined: the market was not in the reply.
 * flipped: stored yes, now no (or the reverse). unsettled: stored yes or no, now void, open or pending.
 * settled now: stored void, now yes or no. same: anything else (a stored void still void, open or pending).
 */
export function recheckOf(stored: Stored, now: Verdict | undefined): Recheck {
  if (now === undefined) return "not returned";
  if (stored.yes === true || stored.yes === false) {
    if (now === "yes" || now === "no") return (now === "yes") === stored.yes ? "same" : "flipped";
    return "unsettled";
  }
  return now === "yes" || now === "no" ? "settled now" : "same";
}

type VenueTally = Record<string, number>;
export type SettleTally = {
  v: 1;
  since: string;
  at: string;
  runs: number;
  /** (1): markets our verdict settled, and how the other field read them. */
  cross: { kalshi: VenueTally; polymarket: VenueTally };
  /** (2): stored results asked again, by what the exchange says now. */
  recheck: { kalshi: VenueTally; polymarket: VenueTally };
  /** Examples of every difference, newest first, at most KEEP_EXAMPLES. */
  examples: Array<{ at: string; venue: string; id: string; what: string }>;
  /** The last run alone. */
  last: { at: string; cross: { kalshi: VenueTally; polymarket: VenueTally }; recheck: { kalshi: VenueTally; polymarket: VenueTally }; spare: { kalshi: number; polymarket: number } };
};

const add = (into: VenueTally, key: string, n = 1) => {
  into[key] = (into[key] ?? 0) + n;
};
const sumInto = (a: VenueTally, b: VenueTally): VenueTally => {
  const out = { ...a };
  for (const [k, n] of Object.entries(b)) add(out, k, n);
  return out;
};

/** One run's findings, from the replies the grader read and the stored results it re-asked. */
export type RunFindings = {
  at: string;
  spare: { kalshi: number; polymarket: number };
  kalshiMarkets: ReadonlyArray<Record<string, unknown>>;
  polymarketMarkets: ReadonlyArray<Record<string, unknown>>;
  rechecked: ReadonlyArray<{ stored: Stored; now: Verdict | undefined }>;
};

/** The run's own tally and the differences it found. */
export function runTally(f: RunFindings): { last: SettleTally["last"]; examples: SettleTally["examples"] } {
  const cross = { kalshi: {} as VenueTally, polymarket: {} as VenueTally };
  const recheck = { kalshi: {} as VenueTally, polymarket: {} as VenueTally };
  const examples: SettleTally["examples"] = [];
  for (const m of f.kalshiMarkets) {
    const c = kalshiCross(m);
    if (!c) continue;
    add(cross.kalshi, "settled");
    add(cross.kalshi, `value ${c.value}`);
    add(cross.kalshi, `status ${c.status}`);
    if (c.value === "disagree" || c.status === "disagree") examples.push({ at: f.at, venue: "kalshi", id: String(m.ticker ?? ""), what: `read ${c.verdict}; settlement value ${String(m.settlement_value_dollars ?? m.settlement_value ?? "none")}, status ${String(m.status ?? "none")}` });
  }
  for (const m of f.polymarketMarkets) {
    const c = polymarketCross(m);
    if (!c) continue;
    add(cross.polymarket, "settled");
    add(cross.polymarket, `status ${c.status}`);
    add(cross.polymarket, `exact ${c.exact}`);
    if (c.status === "disagree" || c.exact === "disagree") examples.push({ at: f.at, venue: "polymarket", id: String(m.id ?? ""), what: `read ${c.verdict}; resolution ${String(m.umaResolutionStatus ?? "none")}, prices ${typeof m.outcomePrices === "string" ? m.outcomePrices : JSON.stringify(m.outcomePrices ?? null)}` });
  }
  for (const r of f.rechecked) {
    const venue = r.stored.venue === "kalshi" ? "kalshi" : "polymarket";
    const what = recheckOf(r.stored, r.now);
    add(recheck[venue], what);
    if (what === "flipped" || what === "unsettled" || what === "settled now") examples.push({ at: f.at, venue, id: r.stored.id, what: `stored ${r.stored.yes == null ? `void${r.stored.reason ? ` (${r.stored.reason})` : ""}` : r.stored.yes ? "yes" : "no"}, now ${r.now}` });
  }
  return { last: { at: f.at, cross, recheck, spare: f.spare }, examples };
}

/** The kept tally with one run added. A kept value of another shape starts a new tally. */
export function mergeTally(prev: SettleTally | null, f: RunFindings): SettleTally {
  const { last, examples } = runTally(f);
  const p = prev && prev.v === 1 ? prev : null;
  return {
    v: 1,
    since: p?.since ?? f.at,
    at: f.at,
    runs: (p?.runs ?? 0) + 1,
    cross: { kalshi: sumInto(p?.cross.kalshi ?? {}, last.cross.kalshi), polymarket: sumInto(p?.cross.polymarket ?? {}, last.cross.polymarket) },
    recheck: { kalshi: sumInto(p?.recheck.kalshi ?? {}, last.recheck.kalshi), polymarket: sumInto(p?.recheck.polymarket ?? {}, last.recheck.polymarket) },
    examples: [...examples, ...(p?.examples ?? [])].slice(0, KEEP_EXAMPLES),
    last,
  };
}

export function isTally(x: unknown): x is SettleTally {
  return !!x && typeof x === "object" && (x as { v?: unknown }).v === 1 && typeof (x as { since?: unknown }).since === "string";
}
