// The growth card for ANY US stock (under10all, 2026-12-12; owner 2026-12-09, with a screenshot of the Under $10 growth
// cards: "Can you make this info appear when you click on the ticket and make sure that you can add this to each stock
// we have that is under or goes under 10 bucks in the under 10 bucks tab").
//
// Pure: the one builder of a card's row (the Under $10 lists' loader and the any-stock loader both call it, so a card
// reads the same wherever it is opened), the one-line reason when a company has no card, the two-line summary the
// market page shows without changing tab, and the queue of companies a visitor asked for that the SEC step has not read.
//
// WHAT A CARD IS BUILT FROM. Stored figures only: the Nasdaq-era reads where they exist (frozen since that host refused
// the site on 2026-12-08) or the company's own SEC-filed quarters (sec-figures.ts), whichever holds the newest quarter.
// Owner decision 2026-12-09: cards may be built from SEC-filed quarters.
//
// WHAT IT NEVER TOUCHES. The registered Under $10 arms (2026-12-02-cheap-growth-forward, 2026-12-07-cheap-accel-forward)
// read their own frozen inputs ("cheap-growth-figs:<SYMBOL>") and their own lists; nothing built here is fed to them or
// to their forward records, and the revenue-continuation forward record (2026-12-08-revgrowth-forward) is written from
// "a card's figures" in that same frozen store, not from this builder.
import { fmtPct, fmtUsd } from "../components/ui/format.ts";
import { GROWTH_RULE, ageNote, growthSummary, type Facts, type Lean, type NewsItem, type QuarterFig } from "./cheap-growth.ts";
import { rowTrend, type FlowLike, type RowTrend, type SharesLike } from "./growth-row.ts";
import { closerRead, outlook, type Outlook } from "./revgrowth-card.ts";
import type { Evidence } from "./revgrowth-evidence.ts";
import type { RevgrowthResults } from "./revgrowth-score.ts";

/** The row every growth card draws (the Under $10 lists' GrowthRow; cheap-growth.server.ts re-exports it). */
export type CardRow = {
  symbol: string;
  name: string;
  close: number;
  summary: string;
  ageNote: string | null;
  counted: boolean;
  facts: Facts | null;
  quarters: QuarterFig[];
  trend?: RowTrend;
  lean?: Lean | null;
  outlook?: Outlook;
  evidence?: Evidence | null;
};

export type CardRowArgs = {
  symbol: string;
  name: string;
  close: number;
  /** Counted in a registered list's record this session; always true for a card that is on no registered list. */
  counted: boolean;
  facts: Facts | null;
  lean: Lean | null;
  quarters: QuarterFig[];
  flows: readonly FlowLike[];
  shares: SharesLike;
  news: { readAt: string; items: NewsItem[] } | null;
  evidence: Evidence | null;
  /** Reasons the source's figures look unreliable (business-note.ts figureDoubts); said first in the summary. */
  doubts: readonly string[];
  results: RevgrowthResults;
  /** Which base-rate cells and which test verdicts apply (revgrowth-card.ts outlook). */
  small: boolean;
};

/** One card's row: the summary sentence, the trend parts and the "will revenue growth continue?" line. */
export function cardRow(a: CardRowArgs): CardRow {
  const f = a.facts;
  const trend = rowTrend({ quarters: a.quarters, flows: a.flows, facts: f, shares: a.shares, news: a.news });
  // One lean in the summary: the closer read of the same 14 days of headlines, with the reason where the frozen word count differs.
  const closer = closerRead(a.news, a.symbol, a.name, GROWTH_RULE.nWindowDays);
  const look = outlook({ quarters: a.quarters, results: a.results, small: a.small, facts: f ? { runway: f.runway, noBurn: f.noBurn } : null, shareGrowth: trend.dilution?.growth ?? null, rounded: a.quarters.slice(-8).some((q) => !!q.revenue && q.revenue.lo !== q.revenue.hi), bars: trend.bars });
  return {
    symbol: a.symbol,
    name: a.name,
    close: a.close,
    summary: `${a.doubts.length ? `Caution, the source's figures look unreliable: ${a.doubts.join("; ")}. As the source shows them: ` : ""}${growthSummary(f, a.lean, { closer })}`,
    ageNote: f ? ageNote(f) : null,
    counted: a.counted,
    facts: f,
    quarters: a.quarters,
    trend,
    lean: a.lean,
    outlook: look,
    evidence: a.evidence,
  };
}

// ------------------------------------------------------------------ which test group a card is read against

/** The history test's own line for a small filer without a filer status on record (revgrowth-fsds.ts SMALL_REVENUE). */
export const SMALL_REVENUE = 100_000_000;

/**
 * Whether a card is read against the SMALL-filer results (as every Under $10 card is) or the all-filer ones. The test
 * called a filer small by its SEC filer status, or by under $100 million of yearly revenue when no status was filed.
 * The site does not store the status, so: priced under $10 (the Under $10 cards' own rule), or under $100 million of
 * revenue in the last four quarters, or no four quarters to add up. Both groups' verdicts are shown as they were scored.
 */
export function smallFor(close: number | null | undefined, ttm: number | null | undefined): boolean {
  if (close != null && Number.isFinite(close) && close > 0 && close < 10) return true;
  if (ttm == null || !Number.isFinite(ttm)) return true;
  return ttm < SMALL_REVENUE;
}

// ------------------------------------------------------------------ a company with no card says why

export type CardStatus = "ok" | "no-quarters" | "unread";

/** What the listing master says a symbol is (symbol-master.ts KIND_CODE), when it is listed. */
export type ListedAs = { kind: string; etf: boolean } | null;

const KIND_WORDS: Record<string, string> = { p: "a preferred share", w: "a warrant", u: "a unit", r: "a right", n: "a note" };

/**
 * One line for a stock without usable quarters. `kept` is what the site's one SEC copy of the company says
 * (company-fundamentals.server.ts): never read, not on the SEC's list, read with yearly figures only, read with none.
 */
export function whyNoCard(a: { symbol: string; listed: ListedAs; kept: { read: boolean; onSecList: boolean; ok: boolean; quarters: number; years: number } }): { status: CardStatus; why: string } {
  if (a.listed?.etf || a.listed?.kind === "f") return { status: "no-quarters", why: `${a.symbol} is a fund: it files no company revenue, so there is no growth card for it.` };
  const other = a.listed ? KIND_WORDS[a.listed.kind] : undefined;
  if (other) return { status: "no-quarters", why: `${a.symbol} is ${other}, not a company's common stock, so it has no revenue of its own to show.` };
  if (!a.kept.read) return { status: "unread", why: "Figures being fetched: nothing has been read from the SEC for this company yet. It is first in line for the next read on the server (twice an hour); nothing is fetched from your browser." };
  if (!a.kept.onSecList) return { status: "no-quarters", why: "Not on the SEC's list of companies under this symbol (usual for funds and some foreign listings), so there are no filed quarters to read." };
  if (a.kept.quarters === 0 && a.kept.years > 0) return { status: "no-quarters", why: "This company files yearly figures only (a foreign company on forms 20-F or 40-F reports no quarters to the SEC), so quarter-by-quarter revenue growth cannot be read. Its yearly figures are under Company figures." };
  if (!a.kept.ok) return { status: "unread", why: "The SEC's file for this company could not be read on the last try; it is tried again on the next pass." };
  return { status: "no-quarters", why: "The SEC holds no quarterly figures in US dollars for this company: a new listing that has not filed a quarterly report yet, or a foreign company on forms 20-F and 6-K." };
}

// ------------------------------------------------------------------ a last quarter too old to be called "latest"

/**
 * A quarterly filer's newest quarter is at most about six months old even just before its yearly report (a September
 * quarter is still its newest in late March). Past this many days the newest stored quarter is not "the latest
 * quarter" of anything: owner 2026-12-12, Alibaba read "Latest quarter (to 2014-06-30) revenue $2.5B ... no cash burn"
 * from the one quarter in its 2014 listing papers, twelve years on. Such a company gets no revenue, burn, runway or
 * growth reading from that quarter; the card says what is on file and stops.
 */
export const STALE_QUARTER_DAYS = 200;

/** Whole days from a quarter's end to today (both YYYY-MM-DD); null when either is not a date. */
export function quarterAgeDays(end: string | null | undefined, today: string): number | null {
  const a = Date.parse(`${end ?? ""}T00:00:00Z`), b = Date.parse(`${today}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86_400_000) : null;
}

export const isStaleQuarter = (end: string | null | undefined, today: string): boolean => {
  const d = quarterAgeDays(end, today);
  return d != null && d > STALE_QUARTER_DAYS;
};

/**
 * The line for a company whose newest stored quarter is stale. `yearlySince`: the SEC copy holds a fiscal year that
 * ended after that quarter (a foreign company that reports to the SEC once a year).
 */
export function whyStale(lastEnd: string, yearlySince: boolean): string {
  return `No recent quarterly figures: the last quarter on file ended ${lastEnd}${yearlySince ? "; this company files yearly (a foreign company on form 20-F or 40-F reports no quarters to the SEC). Its yearly figures are under Company figures" : "; nothing newer has been filed with the SEC in a form the site reads"}. No revenue growth, cash burn or runway is read from a quarter that old.`;
}

// ------------------------------------------------------------------ the two-line summary

const pct0 = (x: number) => fmtPct(x, 0);

/**
 * The second line of the market page's compact summary: the latest quarter's revenue against a year ago, the cash
 * runway and the share count change, each a figure from the card. The first line is the card's own outlook line.
 */
export function businessLine(r: Pick<CardRow, "facts" | "trend">): string {
  const f = r.facts;
  const parts: string[] = [];
  if (f) {
    const capped = f.yoyLo != null && f.yoyLo >= 9;
    const yoy = f.yoy != null && Number.isFinite(f.yoy) ? (capped ? "more than 10 times a year ago" : Math.abs(f.yoy) < 0.005 ? "flat on a year ago" : `${f.yoy > 0 ? "up" : "down"} ${f.exact ? "" : "about "}${pct0(Math.abs(f.yoy)).replace(/^\+/, "")} on a year ago`) : f.yearAgo === 0 ? "up from nil a year ago" : "no year-ago quarter to compare";
    parts.push(f.revenue > 0 ? `Latest quarter (to ${f.latestEnd}) revenue ${fmtUsd(f.revenue, 1)}, ${yoy}` : `No revenue in the latest quarter (to ${f.latestEnd})`);
    if (f.noBurn) parts.push("no cash burn");
    else if (f.runway != null) parts.push(`${f.runway < 1 ? "cash covers less than a quarter" : f.runway > 40 ? "cash covers more than 40 quarters" : `cash covers about ${Math.round(f.runway)} quarter${Math.round(f.runway) === 1 ? "" : "s"}`} at the latest quarter's burn`);
  } else {
    const r0 = r.trend?.runway;
    parts.push("No revenue figure on file");
    if (r0?.noBurn) parts.push("no cash burn");
    else if (r0?.quarters != null) parts.push(`cash covers about ${Math.round(r0.quarters)} quarter${Math.round(r0.quarters) === 1 ? "" : "s"}`);
  }
  const d = r.trend?.dilution;
  if (d?.growth != null) parts.push(d.note);
  return `${parts.join(" · ")}.`;
}

// ------------------------------------------------------------------ the queue of asked-for companies

/** kv key: { SYMBOL: time first asked (ms) } for companies a visitor opened whose figures or evidence are not read. */
export const CARD_QUEUE_KEY = "growth-card-queue";
/** At most this many companies wait at once (the oldest asks are kept), and an ask is dropped after this long. */
export const CARD_QUEUE_MAX = 400;
export const CARD_QUEUE_DAYS = 14;

export type CardQueue = Record<string, number>;

const SYMBOL = /^[A-Z0-9]{1,6}(-[A-Z]{1,2})?$/;
/** The site's spelling of a stock symbol (BRK-B), or null when it cannot be one. */
export function cardSymbol(raw: unknown): string | null {
  const s = String(raw ?? "").trim().toUpperCase().replace(/[/. ]/g, "-");
  return SYMBOL.test(s) ? s : null;
}

/** The queue with stale and malformed asks removed. */
export function cleanQueue(q: unknown, nowMs: number): CardQueue {
  const out: CardQueue = {};
  if (!q || typeof q !== "object" || Array.isArray(q)) return out;
  for (const [s, at] of Object.entries(q as Record<string, unknown>)) {
    if (cardSymbol(s) !== s || typeof at !== "number" || !Number.isFinite(at)) continue;
    if (nowMs - at > CARD_QUEUE_DAYS * 86_400_000 || at > nowMs + 3_600_000) continue;
    out[s] = at;
  }
  return out;
}

/** Adds one ask. An ask already waiting keeps its place; a full queue takes no more (the oldest asks are served first). */
export function queueAdd(q: CardQueue, symbol: string, nowMs: number): { queue: CardQueue; added: boolean; waiting: boolean } {
  if (q[symbol] != null) return { queue: q, added: false, waiting: true };
  if (Object.keys(q).length >= CARD_QUEUE_MAX) return { queue: q, added: false, waiting: false };
  return { queue: { ...q, [symbol]: nowMs }, added: true, waiting: true };
}

/** The asks in the order they are served: oldest first, then by symbol. */
export const queueOrder = (q: CardQueue): string[] => Object.keys(q).sort((a, b) => q[a] - q[b] || (a < b ? -1 : 1));
