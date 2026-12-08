// Polymarket's own order book: how much money stands behind the price this page shows. The reader finds the
// question's market on Polymarket by its exact title and outcome labels (the question carries no market id), then
// reads the book for the leading outcome from Polymarket's public order-book service: the gap between the best
// offer to buy and the best offer to sell, the dollars waiting within 2 cents of the middle, and the dollars it
// would take to push the price 5 points. Context only, never a chance: a thin book says the price deserves less
// weight, not which way it is wrong.
//
// The matching block here (shapeEvent, matchQuestion, fetchPolymarketMatch) is shared with polymarket-flow.ts. It
// rebuilds each Polymarket market's title and outcome label the way this site's list does (src/lib/bets.ts
// fromPolymarket and bet-detail.server.ts) and accepts a market only when both agree exactly.

import { getJson as pacedJson } from "../bets-guard.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";

// ---- finding the question's market on Polymarket (shared with polymarket-flow.ts) ----

const clean = (x: unknown, max = 200) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
const time = (x: unknown): number | null => {
  const t = typeof x === "string" ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? t : null;
};
const num = (x: unknown): number | null => {
  if (x == null || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
function jsonArray(x: unknown): unknown[] | null {
  if (Array.isArray(x)) return x;
  if (typeof x !== "string") return null;
  try {
    const parsed = JSON.parse(x);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** One Polymarket market as this site lists it. */
export type PolyMarket = {
  marketId: string;
  conditionId: string;
  /** The token whose price the site shows (the first outcome: "Yes", or the first named side). */
  tokenId: string;
  /** The other outcome's token ("No", or the second side). */
  otherTokenId: string;
  /** What the site calls that first outcome: "Yes", or a side's name such as "Pacers". */
  sideName: string;
  /** The other outcome's name: "No", or the second side. */
  otherName: string;
  /** The question title the site shows when this market is its own question. */
  ownTitle: string;
  /** The event title the site files it under (the title when it is part of a one-winner field). */
  fieldTitle: string;
  /** The outcome label the site shows for it. */
  label: string;
  closed: boolean;
  /** When the market closes (its end date, else the event's), as epoch ms: the site's closesAt comes from the same fields. */
  endsAt: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  lastTrade: number | null;
  volume24hr: number | null;
};

export type PolyEventInfo = {
  id: string;
  title: string;
  slug: string;
  negRisk: boolean;
  openInterest: number | null;
  volume24hr: number | null;
  /** Markets in the event that are still open. */
  openMarkets: number;
  /** Markets in the event, open or closed: the event's open interest is one market's only when this is 1. */
  allMarkets: number;
};

export type PolyMatch = { event: PolyEventInfo; market: PolyMarket };

/** An event's markets, each titled and labelled as this site's list does it. Pure. */
export function shapeEvent(event: unknown): { info: PolyEventInfo; markets: PolyMarket[] } | null {
  if (!event || typeof event !== "object") return null;
  const e = event as Record<string, unknown>;
  const title = clean(e.title);
  if (e.id == null || !title || !Array.isArray(e.markets)) return null;
  const markets: PolyMarket[] = [];
  for (const raw of e.markets) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Record<string, unknown>;
    const outcomes = jsonArray(m.outcomes);
    const tokens = jsonArray(m.clobTokenIds);
    if (!outcomes || outcomes.length !== 2 || !tokens || tokens.length !== 2) continue;
    const first = clean(outcomes[0], 40);
    const second = clean(outcomes[1], 40);
    const named = !!first && first.toLowerCase() !== "yes";
    const label = clean(m.groupItemTitle, 80) || clean(m.question) || title;
    const betEvent = named && label && label !== title && !label.startsWith(title) ? `${title}: ${label}` : named && label.startsWith(title) ? label : title;
    const outcome = named ? first : label;
    const other = named ? second : "";
    const ownTitle = other ? betEvent : outcome === betEvent || outcome.startsWith(betEvent) ? outcome : `${betEvent}: ${outcome}`;
    const conditionId = clean(m.conditionId, 80);
    if (!/^0x[0-9a-f]{64}$/i.test(conditionId) || !tokens[0] || !tokens[1]) continue;
    markets.push({
      marketId: String(m.id ?? ""),
      conditionId,
      tokenId: String(tokens[0]),
      otherTokenId: String(tokens[1]),
      sideName: first || "Yes",
      otherName: second || "No",
      ownTitle,
      fieldTitle: betEvent,
      label: outcome,
      closed: m.closed === true || m.active === false,
      endsAt: time(m.endDate) ?? time(e.endDate),
      bestBid: num(m.bestBid),
      bestAsk: num(m.bestAsk),
      lastTrade: num(m.lastTradePrice),
      volume24hr: num(m.volume24hr),
    });
  }
  const info: PolyEventInfo = {
    id: String(e.id),
    title,
    slug: clean(e.slug, 300),
    negRisk: e.negRisk === true,
    openInterest: num(e.openInterest),
    volume24hr: num(e.volume24hr),
    openMarkets: markets.filter((m) => !m.closed).length,
    allMarkets: e.markets.length,
  };
  return { info, markets };
}

/**
 * The market for the question's leading outcome, found among a search answer's events by exact title and labels.
 * A question with several outcomes must be one event's field: its title the event's, and every outcome label one
 * market of that event, each named once. A question with one outcome must be exactly one market's own title and
 * label (or, if it is a field of one, the event title and that market's label). Anything else, or more than one
 * candidate, is no match. Pure.
 */
export function matchQuestion(question: OutsideQuestion, json: unknown): PolyMatch | null {
  if (question?.venue !== "polymarket") return null;
  const title = clean(question.title);
  const labels = (question.outcomes ?? []).map((o) => clean(o?.label, 80));
  if (!title || labels.length === 0 || labels.some((l) => !l)) return null;
  // The leading outcome, the one read, must be named once; the others need only exist.
  if (labels.filter((l) => l === labels[0]).length !== 1) return null;
  const events = (json as { events?: unknown })?.events;
  if (!Array.isArray(events)) return null;
  const found: PolyMatch[] = [];
  const seen = new Set<string>();
  for (const raw of events) {
    if (!raw || typeof raw !== "object" || (raw as { closed?: unknown }).closed === true) continue;
    const shaped = shapeEvent(raw);
    if (!shaped || seen.has(shaped.info.id)) continue;
    seen.add(shaped.info.id);
    const { info, markets } = shaped;
    const hits = new Map<string, PolyMarket>();
    // As a field: every label is one market filed under this title.
    const field = markets.filter((m) => m.fieldTitle === title);
    const fieldHits = labels.map((l) => field.filter((m) => m.label === l));
    if (fieldHits[0].length > 1) return null;
    if (fieldHits[0].length === 1 && fieldHits.every((h) => h.length >= 1)) hits.set(fieldHits[0][0].conditionId, fieldHits[0][0]);
    // As its own question.
    if (labels.length === 1) {
      const own = markets.filter((m) => m.ownTitle === title && m.label === labels[0]);
      for (const m of own) hits.set(m.conditionId, m);
    }
    for (const m of hits.values()) found.push({ event: info, market: m });
  }
  if (found.length !== 1) return null;
  if (found[0].market.closed || !sameClose(question.closesAt, found[0].market.endsAt)) return null;
  return found[0];
}

/** Close times agreeing within this much are the same question; recurring events (the next game, next week's count) differ by more. */
export const CLOSE_SLACK_MS = 12 * 3600000;

/**
 * The question's closing time and the market's must agree when both are known: the same title and labels can be
 * reused for a rematch or the next period, and the search may return the wrong one. A question with no closing time
 * passes; a market with none, against a question that has one, does not. Pure.
 */
export function sameClose(closesAt: string | null | undefined, endsAt: number | null): boolean {
  const q = typeof closesAt === "string" && closesAt ? Date.parse(closesAt) : NaN;
  if (!Number.isFinite(q)) return closesAt == null || closesAt === "";
  return endsAt != null && Math.abs(q - endsAt) <= CLOSE_SLACK_MS;
}

/** The search words for a question: its title, shortened to what Polymarket's search takes well. */
export function searchQuery(question: OutsideQuestion): string {
  return clean(question.title, 120).replace(/[?]+$/, "");
}

/**
 * One Polymarket request through the site's shared pacer (bets-guard getJson, exchange-pacer.ts): paced per host,
 * not sent while that endpoint is paused after a refusal, and counted for the health page. null unless a 200 with JSON.
 */
export async function getJson(url: string, init: { method?: string; body?: string } = {}): Promise<unknown> {
  const got = await pacedJson(url, { method: init.method ?? "GET", body: init.body, headers: init.body ? { "Content-Type": "application/json" } : undefined, timeoutMs: 8000 });
  return got.status === 200 && got.body != null ? got.body : null;
}

// Both Polymarket readers run on the same question at the same moment, so one search answer serves both for a minute.
const searches = new Map<string, { at: number; json: Promise<unknown> }>();

/** Finds the question's market with one search request. Never throws; null when there is no exact match. */
export async function fetchPolymarketMatch(question: OutsideQuestion): Promise<PolyMatch | null> {
  try {
    if (question?.venue !== "polymarket") return null;
    const q = searchQuery(question);
    if (q.length < 4) return null;
    const url = `${GAMMA}/public-search?q=${encodeURIComponent(q)}&events_status=active&limit_per_type=10`;
    const now = Date.now();
    let hit = searches.get(url);
    if (!hit || now - hit.at > 60000) {
      if (searches.size > 100) for (const [k, v] of searches) if (now - v.at > 60000) searches.delete(k);
      hit = { at: now, json: getJson(url) };
      searches.set(url, hit);
    }
    return matchQuestion(question, await hit.json);
  } catch {
    return null;
  }
}

/** The event's page on polymarket.com. */
export function eventUrl(event: PolyEventInfo): string {
  return event.slug ? `https://polymarket.com/event/${encodeURIComponent(event.slug)}` : "https://polymarket.com";
}

/** Dollars in plain words: "$850", "$40,000", "$1.2 million". */
export function fmtUsd(x: number): string {
  if (!Number.isFinite(x) || x < 0) return "$0";
  if (x >= 1e6) return `$${(x / 1e6).toFixed(x >= 1e7 ? 0 : 1).replace(/\.0$/, "")} million`;
  const rounded = x >= 100000 ? Math.round(x / 1000) * 1000 : x >= 10000 ? Math.round(x / 1000) * 1000 : x >= 1000 ? Math.round(x / 100) * 100 : Math.round(x);
  return `$${rounded.toLocaleString("en-US")}`;
}

/** A price as cents: "31 cents", "0.4 cents", "99.6 cents"; with `fine`, always to a tenth of a cent ("93.9 cents"). */
export function fmtCents(p: number, fine = false): string {
  const c = p * 100;
  const text = fine || c < 1 || c > 99 ? (Math.round(c * 10) / 10).toFixed(Math.round(c * 10) % 10 === 0 && !fine ? 0 : 1) : Math.round(c).toString();
  return `${text} cent${text === "1" ? "" : "s"}`;
}

/** True when a price is not a whole number of cents, so it must be shown to a tenth of a cent. */
export const offGrid = (p: number) => Math.round(p * 1000) % 10 !== 0;

/** How the site names the outcome whose book or holders are read. */
export function sideText(question: OutsideQuestion, market: PolyMarket): string {
  if (market.sideName.toLowerCase() === "yes") return question.outcomes.length > 1 || market.label !== clean(question.title) ? `"Yes" on ${market.label}` : `"Yes"`;
  return market.sideName;
}

// ---- the order book ----

export type Level = { price: number; size: number };
export type Book = { bids: Level[]; asks: Level[]; time: number | null; tokenId: string };

function levels(x: unknown): Level[] {
  const out: Level[] = [];
  for (const l of Array.isArray(x) ? x : []) {
    const price = num((l as { price?: unknown })?.price);
    const size = num((l as { size?: unknown })?.size);
    if (price != null && size != null && price > 0 && price < 1 && size > 0) out.push({ price, size });
  }
  return out;
}

/** One token's book from /book or one entry of /books, best prices first. Null when it is not a book. Pure. */
export function parseBook(json: unknown): Book | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const b = json as Record<string, unknown>;
  if (!Array.isArray(b.bids) || !Array.isArray(b.asks)) return null;
  const bids = levels(b.bids).sort((a, c) => c.price - a.price);
  const asks = levels(b.asks).sort((a, c) => a.price - c.price);
  const ts = num(b.timestamp);
  return { bids, asks, time: ts != null && ts > 1e12 ? ts : ts != null && ts > 1e9 ? ts * 1000 : null, tokenId: String(b.asset_id ?? "") };
}

export type Depth = {
  bid: number;
  ask: number;
  mid: number;
  gap: number;
  /** Dollars bid within 2 cents below the middle, and offered within 2 cents above it. */
  bidNear: number;
  askNear: number;
  /** Dollars of selling to push the price 5 points down, and of buying to push it 5 points up; null when that move is impossible (past 0 or 100). */
  down: number | null;
  up: number | null;
  /** The whole side would be used up before the price moved 5 points. */
  downEmpty: boolean;
  upEmpty: boolean;
};

const milli = (p: number) => Math.round(p * 1000);

/**
 * The arithmetic on a book. Dollars are price times shares at each level. To push the price 5 points up a buyer
 * must take every offer priced below the middle plus 5 cents; to push it down a seller must fill every bid priced
 * above the middle less 5 cents. Pure.
 */
export function bookDepth(book: Book): Depth | null {
  const bestBid = book.bids[0];
  const bestAsk = book.asks[0];
  if (!bestBid || !bestAsk || bestBid.price > bestAsk.price) return null;
  const mid = (bestBid.price + bestAsk.price) / 2;
  const sum = (ls: Level[], keep: (p: number) => boolean) => ls.reduce((s, l) => (keep(milli(l.price)) ? s + l.price * l.size : s), 0);
  const m = milli(mid);
  const upTarget = m + 50;
  const downTarget = m - 50;
  const up = upTarget >= 1000 ? null : sum(book.asks, (p) => p < upTarget);
  const down = downTarget <= 0 ? null : sum(book.bids, (p) => p > downTarget);
  return {
    bid: bestBid.price,
    ask: bestAsk.price,
    mid,
    gap: bestAsk.price - bestBid.price,
    bidNear: sum(book.bids, (p) => p >= m - 20),
    askNear: sum(book.asks, (p) => p <= m + 20),
    up,
    down,
    upEmpty: up != null && !book.asks.some((l) => milli(l.price) >= upTarget),
    downEmpty: down != null && !book.bids.some((l) => milli(l.price) <= downTarget),
  };
}

/** A plain sentence on how much weight the money behind a price earns. */
export function weightText(cheapest: number): string {
  if (cheapest < 5000) return "A price this thinly backed can be off for a while before anyone corrects it, so give it less weight.";
  if (cheapest < 50000) return "That is a modest sum: one determined trader could move this price, so read it with some caution.";
  if (cheapest < 1e6) return "Hundreds of thousands of dollars stand behind this price, so a single small trade will not move it much.";
  return "Millions of dollars stand behind this price: it would take a very large trade to move it.";
}

/** Builds the read from a matched market and its book. Pure. */
export function buildBookRead(args: { question: OutsideQuestion; match: PolyMatch; book: Book; now: number }): OutsideRead | null {
  const { question, match, book, now } = args;
  if (book.tokenId && book.tokenId !== match.market.tokenId) return null;
  const d = bookDepth(book);
  if (!d) return null;
  const side = sideText(question, match.market);
  const moves: Array<{ dir: "up" | "down"; usd: number; empty: boolean }> = [];
  if (d.up != null) moves.push({ dir: "up", usd: d.up, empty: d.upEmpty });
  if (d.down != null) moves.push({ dir: "down", usd: d.down, empty: d.downEmpty });
  if (!moves.length) return null;
  const cheapest = moves.reduce((a, b) => (b.usd < a.usd ? b : a));
  const gapC = Math.round(d.gap * 1000) / 10;
  const fine = offGrid(d.bid) || offGrid(d.ask);
  const bidText = fmtCents(d.bid, fine);
  const askText = fmtCents(d.ask, fine);
  const parts: string[] = [];
  parts.push(
    d.gap <= 0.0105
      ? `The best offers to buy and to sell ${side} sit ${gapC <= 0.1 ? "a tenth of a cent" : gapC === 1 ? "1 cent" : `${gapC} cents`} apart (${bidText} to ${askText}).`
      : `The best offer to buy ${side} is ${bidText} and the best offer to sell is ${askText}, a gap of ${gapC} cents${d.gap > 0.05 ? ": wide enough that the middle price shown here is only a rough figure" : ""}.`,
  );
  parts.push(`Within 2 cents of the middle, buyers are waiting with ${fmtUsd(d.bidNear)} and sellers with ${fmtUsd(d.askNear)}.`);
  const moveWords = moves
    .map((m) => (m.empty ? `${m.dir === "up" ? "every offer to sell" : "every offer to buy"} within 5 points comes to only ${fmtUsd(m.usd)}, and there is nothing beyond it, so ${m.dir === "up" ? "buying" : "selling"} that much would empty that side of the book` : `about ${fmtUsd(m.usd)} of ${m.dir === "up" ? "buying" : "selling"} would push it 5 points ${m.dir}`))
    .join("; ");
  parts.push(`${moveWords.charAt(0).toUpperCase()}${moveWords.slice(1)}.`);
  parts.push(weightText(cheapest.usd));
  parts.push("Orders can be added or pulled at any moment, so this is a snapshot of the book, not a promise of what a trade would cost.");
  const asOf = book.time != null && Math.abs(book.time - now) < 3600000 ? book.time : now;
  return {
    id: "polymarket-book",
    source: "Polymarket order book",
    url: eventUrl(match.event),
    label: `Money behind the price of ${side}`,
    value: cheapest.empty ? `under ${fmtUsd(cheapest.usd)} would move it 5 points` : `about ${fmtUsd(cheapest.usd)} would move it 5 points`,
    detail: parts.join(" "),
    asOf: new Date(asOf).toISOString(),
  };
}

export const readPolymarketBook: OutsideReader = async (question, now) => {
  try {
    if (question?.venue !== "polymarket") return [];
    const match = await fetchPolymarketMatch(question);
    if (!match) return [];
    const json = await getJson(`${CLOB}/book?token_id=${encodeURIComponent(match.market.tokenId)}`);
    const book = parseBook(json);
    if (!book) return [];
    const read = buildBookRead({ question, match, book, now });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readPolymarketBook;
