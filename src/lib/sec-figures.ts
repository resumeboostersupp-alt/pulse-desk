// Company figures from SEC filings in the shape the growth readers store (feeds round 4, 2026-12-08).
//
// WHY. api.nasdaq.com refused this site on 2026-12-08 and is not asked again (ingest/refused-hosts.ts), so the two
// company-figures readers that asked it (cheap-growth.server.ts for the Under $10 group, growth-any.server.ts for
// every other stock) stopped. The same figures - quarterly revenue, cash, operating cash flow, debt - are in each
// company's own 10-Q and 10-K filings, which the site already reads from data.sec.gov on the deployed server
// (company-fundamentals.server.ts keeps one parsed copy per company under kv "sec-fundamentals:<SYMBOL>"; owner
// decision D1). This file turns that copy into the stored-figures shape, so every page that shows business health
// (Explosive, Screener, the daily tabs) reads SEC figures where a Nasdaq read is missing or older.
//
// WHAT IS DIFFERENT FROM THE NASDAQ READ, and said on the page ("SEC filings"):
//  - revenue is the exact filed figure (Nasdaq's revenue page gave older quarters as cut ranges);
//  - short-term investments are not split out: the SEC cash line is cash and cash equivalents only, so a cash pile
//    worked out from these figures can be smaller than the Nasdaq one for a company holding securities;
//  - a fourth quarter is a subtraction (year less three quarters), marked `derived` by the parser; it is kept;
//  - companies that file as foreign issuers (20-F, 40-F) have no quarterly figures here: status "none".
//
// NOT CHANGED: the Under $10 record's registered arms (register 2026-12-02-cheap-growth-forward) read only
// "cheap-growth-figs:<SYMBOL>" and never this. Feeding them SEC figures would change a registered capture: an owner
// decision (research/feeds4-audit.md), not made here.
import type { Fundamentals } from "./outside/sec-facts.ts";
import type { NoteFigures, QuarterFlow } from "./business-note.ts";
import type { QuarterFig } from "./cheap-growth.ts";

export const SEC_FIGS_SOURCE = "SEC filings (10-Q, 10-K)";
export type SecStoredFigs = { readAt: string; status: "ok" | "none" | "error"; figures: NoteFigures | null; note?: string };

/** The stored-figures shape from a parsed companyfacts copy. Null when it holds no quarter with revenue or cash. */
export function figuresFromFundamentals(f: Fundamentals | null | undefined): NoteFigures | null {
  const qs = (f?.quarters ?? []).filter((q) => /^\d{4}-\d{2}-\d{2}$/.test(q.end)).slice().sort((a, b) => (a.end < b.end ? -1 : 1));
  if (!qs.length) return null;
  const quarters: QuarterFig[] = qs.map((q) => ({
    end: q.end,
    // Revenue below zero is not a figure a growth rate can be read from; it is kept as "not reported".
    revenue: q.revenue != null && Number.isFinite(q.revenue) && q.revenue >= 0 ? { lo: q.revenue, hi: q.revenue } : null,
    exact: true,
  }));
  const flows: QuarterFlow[] = qs.map((q) => ({ end: q.end, cash: q.cash, shortTerm: null, ocf: q.operatingCashFlow, debt: q.totalDebt, grossProfit: q.grossProfit }));
  if (!quarters.some((q) => q.revenue) && !flows.some((x) => x.cash != null || x.ocf != null)) return null;
  // The newest quarter that carries a balance figure (a quarter worked out by subtraction has none of its own).
  const withBalance = [...qs].reverse().find((q) => q.cash != null || q.operatingCashFlow != null) ?? null;
  return {
    quarters,
    balance: withBalance ? { end: withBalance.end, cash: withBalance.cash, shortTerm: null, ocf: withBalance.operatingCashFlow } : null,
    // Filed figures are in dollars as tagged; there is no second page to check units against.
    unitsChecked: null,
    problem: null,
    flows,
  };
}

/** A kept companyfacts copy (company-fundamentals.server.ts `Kept`) as a stored-figures record. */
export function storedFromKept(kept: { at?: number; ok?: boolean; cik?: string | null; data?: Fundamentals | null } | null | undefined): SecStoredFigs | null {
  if (!kept || typeof kept.at !== "number" || !Number.isFinite(kept.at)) return null;
  const readAt = new Date(kept.at).toISOString();
  if (kept.cik == null) return { readAt, status: "none", figures: null, note: "not on the SEC's company list" };
  const figures = figuresFromFundamentals(kept.data);
  if (figures) return { readAt, status: "ok", figures };
  return { readAt, status: kept.ok === false ? "error" : "none", figures: null };
}

/** The newest quarter end in a figures record with revenue or a balance, or null. */
export function newestQuarter(figs: NoteFigures | null | undefined): string | null {
  let best: string | null = null;
  for (const q of figs?.quarters ?? []) if (q.revenue && (!best || q.end > best)) best = q.end;
  const b = figs?.balance?.end ?? null;
  return best && b ? (best > b ? best : b) : best ?? b;
}

export type FigChoice<T> = { stored: T; from: "under-10" | "any-price" | "sec-filings" };

/**
 * Which stored read a page shows for a company: the one holding the NEWEST filed quarter; on a tie the Nasdaq-era
 * read is kept (its revenue ranges and short-term investments are what the stored notes were written for). A read
 * without figures never beats one with figures.
 */
export function pickFigures<T extends { readAt: string; figures: NoteFigures | null }>(nasdaq: FigChoice<T> | null, sec: T | null): FigChoice<T> | null {
  if (!sec) return nasdaq;
  if (!nasdaq) return { stored: sec, from: "sec-filings" };
  if (!sec.figures) return nasdaq;
  if (!nasdaq.stored.figures) return { stored: sec, from: "sec-filings" };
  const a = newestQuarter(nasdaq.stored.figures);
  const b = newestQuarter(sec.figures);
  return b != null && (a == null || b > a) ? { stored: sec, from: "sec-filings" } : nasdaq;
}

// ------------------------------------------------------------------ the refresh order

/** One collector pass: at most this many companies and this long; one request at a time with this pause. */
export const SEC_FIGS_PER_PASS = 25;
export const SEC_FIGS_PASS_MS = 20_000;
/** The SEC allows 10 requests a second per user; this step takes at most 2. */
export const SEC_FIGS_GAP_MS = 500;
/**
 * While a backlog waits (more companies due than an ordinary pass reads; under10all 2026-12-12, the wide Under $10
 * list): up to 40 companies and 30 seconds a pass with a 300 ms pause, about 3 requests a second against the SEC's 10.
 * With no backlog the ordinary limits above apply, so the step takes no extra time when nothing is due.
 */
export const SEC_FIGS_BACKLOG_PER_PASS = 40;
export const SEC_FIGS_BACKLOG_MS = 30_000;
export const SEC_FIGS_BACKLOG_GAP_MS = 300;

/** One pass's limits for `due` companies waiting. */
export function passPlan(due: number): { backlog: boolean; perPass: number; maxMs: number; gapMs: number } {
  return due > SEC_FIGS_PER_PASS ? { backlog: true, perPass: SEC_FIGS_BACKLOG_PER_PASS, maxMs: SEC_FIGS_BACKLOG_MS, gapMs: SEC_FIGS_BACKLOG_GAP_MS } : { backlog: false, perPass: SEC_FIGS_PER_PASS, maxMs: SEC_FIGS_PASS_MS, gapMs: SEC_FIGS_GAP_MS };
}

/** A company's facts are read again after this long (filings come quarterly; company-fundamentals keeps a day). */
export const SEC_FIGS_REREAD_DAYS = 7;

/**
 * The order companies are refreshed in: stocks on a list a visitor is looking at now (Explosive, the Under $10 lists),
 * then never read, then oldest read first. Only companies due (never read, or read over SEC_FIGS_REREAD_DAYS ago;
 * a failed read after a day) are returned.
 */
export function secFigsOrder(onLists: readonly string[], universe: readonly string[], readAt: ReadonlyMap<string, { at: number; ok: boolean }>, nowMs: number, cards: CardsFirst | null = null, asked: ReadonlySet<string> | null = null, wide: readonly string[] | null = null, chase: ReadonlySet<string> | null = null): string[] {
  // jobs1 (2026-12-20): a company that has reported a quarter its kept SEC copy does not hold yet (financials-fresh.ts
  // chaseDue: within CHASE_DAYS of the report) is due a day after its last read, not a week, and goes right after the
  // asks and the cards. The only readers that chased a new quarter were Nasdaq's, gated since 2026-12-08, so 75 of 76
  // companies showed a quarter older than their last report and waited for the weekly SEC re-read.
  const chasing = (s: string) => {
    if (!chase?.has(s)) return false;
    const e = readAt.get(s);
    return !e || nowMs - e.at > 86_400_000;
  };
  // An Under $10 card with no "evidence from the latest report" yet (revgrowth2, 2026-12-09): the evidence is worked
  // out from the very file this step fetches, so the card's company goes first, and is due as soon as the reader will
  // fetch again (a kept copy under a day old is answered from the store, with no file to read the evidence from).
  const wantsEvidence = (s: string) => {
    if (!cards || !cards.cheap.has(s) || cards.settled.has(s)) return false;
    const e = readAt.get(s);
    return !e || nowMs - e.at > 86_400_000;
  };
  const due = (s: string) => {
    if (wantsEvidence(s) || chasing(s)) return true;
    const e = readAt.get(s);
    if (!e) return true;
    return nowMs - e.at > (e.ok ? SEC_FIGS_REREAD_DAYS : 1) * 86_400_000;
  };
  // The wide Under $10 list (under10all stage B): after the asks, the cards and the lists a visitor is looking at,
  // before the rest of the universe, in the order given (most traded first).
  const wideAt = new Map<string, number>();
  for (const s of wide ?? []) if (!wideAt.has(s)) wideAt.set(s, wideAt.size);
  // A wide-list company whose evidence is not kept yet is due as soon as the reader will fetch its file again (a day
  // after its last read), so its card is completed in days, not at the weekly re-read. It keeps its place in the wide
  // list's order: it is not put ahead of the lists.
  const wideEvidence = (s: string) => {
    if (!cards || !wideAt.has(s) || cards.settled.has(s)) return false;
    const e = readAt.get(s);
    return !!e && e.ok && nowMs - e.at > 86_400_000;
  };
  const all = [...new Set([...onLists, ...(wide ?? []), ...universe, ...(chase ?? [])])].filter((s) => due(s) || wideEvidence(s));
  const first = new Set(onLists);
  // A company a visitor's card asked for (under10all, 2026-12-12; kv "growth-card-queue") goes before everything,
  // in the order asked (onLists carries the asks first, oldest first).
  const askedAt = new Map<string, number>();
  if (asked) for (const s of onLists) if (asked.has(s) && !askedAt.has(s)) askedAt.set(s, askedAt.size);
  const rank = (s: string) => (askedAt.has(s) ? -2 : wantsEvidence(s) ? -1 : chasing(s) ? -0.5 : first.has(s) ? 0 : wideAt.has(s) ? 0.5 : readAt.has(s) ? 2 : 1);
  const place = (s: string) => askedAt.get(s) ?? (first.has(s) ? 0 : wideAt.get(s) ?? 0);
  return all.sort((a, b) => rank(a) - rank(b) || place(a) - place(b) || (readAt.get(a)?.at ?? 0) - (readAt.get(b)?.at ?? 0) || (a < b ? -1 : 1));
}

/**
 * Dividend payers' own share of a pass (tabs3 leftover, 2026-12-14): the Dividends tab's payout ratios come from this
 * step's kept copies, and with the Under $10 companies first a pass of 25 rarely reached a payer (payout blank on 29 of
 * 37 rows live). At least one slot in every DIVIDEND_SHARE_EVERY goes to a due payer, counted from the first slot after
 * the asked-for companies; a payer already that early in the order fills its own slot. The pass's size, time and pause
 * are unchanged (no extra request a pass), so this step's lane seconds do not move.
 */
export const DIVIDEND_SHARE_EVERY = 5;

/**
 * `order` (secFigsOrder's) with due dividend payers moved forward so every DIVIDEND_SHARE_EVERY slots after the first
 * `head` (the asks) hold at least one, while payers last. Payers not in `order` are not due and are not added. The
 * payers keep the order given (`payers`: those with no SEC figures kept first).
 */
export function withDividendShare(order: readonly string[], payers: readonly string[], head = 0, every = DIVIDEND_SHARE_EVERY): string[] {
  const inOrder = new Set(order);
  const due = [...new Set(payers)].filter((s) => inOrder.has(s));
  if (!due.length || every < 1) return [...order];
  const isPayer = new Set(due);
  const out: string[] = order.slice(0, head);
  const taken = new Set(out);
  let p = 0;
  let i = head;
  let payersIn = 0;
  while (out.length < order.length) {
    while (i < order.length && taken.has(order[i])) i++;
    while (p < due.length && taken.has(due[p])) p++;
    const slot = out.length - head + 1;
    const owed = Math.floor(slot / every) > payersIn;
    const next = owed && p < due.length ? due[p] : i < order.length ? order[i] : due[p];
    out.push(next);
    taken.add(next);
    if (isPayer.has(next)) payersIn++;
  }
  return out;
}

/**
 * The Undervalued tab's quality figures (tabs13 stage b, 2026-12-20). Its F-score, Altman Z and past years come from
 * the value figures kept with each company's SEC copy (value/facts.ts), which a copy holds only if it was read after
 * value1 stage 1 (2026-12-19) or under the current VALUE_FACTS_VERSION; the weekly re-read alone would reach the last of
 * them a week later. Measured on the live collector, 2026-12-20 05:30-08:00Z: every pass ended with "0 due" (19 to 34
 * companies read, slowest read 0.4 to 1.0 s, the step 15 to 19 s against its 20 or 30 s), and over 7 days the step's
 * median was 14 s, p90 23 s, max 32 s (db-audit collectorStats). So the slots a pass leaves unused go to companies
 * whose kept copy lacks the current value figures, oldest copy first, and only once the copy is over a day old (a
 * younger one is answered from the store with no file to read). The pass's limits are worked out from the due
 * companies alone (passPlan as before), so its size, time limit and pause are unchanged: the SEC pace does not move,
 * and the step never runs past the time it already had.
 */
export function qualityFill(order: readonly string[], kept: ReadonlyMap<string, { at: number; ok: boolean; v: number | null; held?: boolean }>, version: number, nowMs: number): string[] {
  const inOrder = new Set(order);
  return [...kept.entries()]
    .filter(([s, e]) => !inOrder.has(s) && e.ok && e.v !== version && nowMs - e.at > 86_400_000)
    // sig19: the companies whose revenue is set aside first, so their total can be looked for soonest.
    .sort((a, b) => Number(!!b[1].held) - Number(!!a[1].held) || a[1].at - b[1].at || (a[0] < b[0] ? -1 : 1))
    .map(([s]) => s);
}

/** The Under $10 companies (the growth cards), and those whose evidence is already kept or was tried in the last week. */
export type CardsFirst = { cheap: ReadonlySet<string>; settled: ReadonlySet<string> };
/** Where the step notes the cards it tried and found nothing to keep for (so they do not stay first for ever). */
export const EVIDENCE_TRIED_KEY = "revgrowth-evidence-tried";

/** A read's own time limit: the SEC reader's 20 s, cut to what the pass has left (never under 5 s), so one slow file cannot take the pass past its end. */
export function readTimeoutMs(leftMs: number): number {
  return Math.max(5_000, Math.min(20_000, Math.round(leftMs) + 2_000));
}

/** The pass's own account of its time, for the run log: how long it had, and its slowest read. */
export function passTiming(budgetMs: number, slowestMs: number, reads: number): string {
  const s = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  return reads ? `had ${s(budgetMs)}, slowest read ${s(slowestMs)}` : `had ${s(budgetMs)}`;
}
