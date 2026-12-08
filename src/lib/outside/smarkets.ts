// Smarkets: a UK betting exchange where people bet real money against each other on politics. The reader looks
// for an open Smarkets politics event asking the same question, worded the same way on names, numbers and years,
// and reads the live middle price of the matching choice. Politics questions only.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

// ---- strict question matcher (the same block is in manifold.ts, smarkets.ts and predictit.ts) ----

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_SHORT: Record<string, string> = {
  jan: "january", feb: "february", mar: "march", apr: "april", jun: "june", jul: "july", aug: "august",
  sep: "september", sept: "september", oct: "october", nov: "november", dec: "december",
};
/** Words that change nothing about which event a question is about. Everything else must agree exactly. */
const SOFT = new Set([
  "the", "a", "an", "of", "in", "on", "at", "to", "for", "and", "or", "is", "are", "be", "been", "being", "will", "would",
  "who", "which", "what", "when", "how", "many", "much", "does", "do", "did", "with", "this", "that", "than", "as", "by",
  "end", "its", "it", "his", "her", "their", "there", "market", "question", "resolve", "resolves", "yes", "no", "win",
  "wins", "won", "winner", "winning", "become", "becomes", "next", "us", "usa", "officially", "formally", "year", "calendar",
  "happen", "any", "get", "s", "election", "elections", "elected", "between", "from", "one", "these", "those",
]);
const UP = new Set(["above", "over", "exceed", "exceeds", "exceeding", "more", "higher", "greater", "reach", "reaches", "hit", "hits", "least", "top", "tops"]);
const DOWN = new Set(["below", "under", "less", "lower", "fewer", "beneath"]);
const NEG = new Set(["not", "never", "fail", "fails", "without", "lose", "loses"]);
const STEM_SUFFIXES = ["ations", "ation", "ential", "ents", "ent", "ees", "ee", "ial", "ing", "ic", "ed"];

export type TitleFeatures = {
  years: Set<string>;
  nums: Set<string>;
  months: Set<string>;
  hard: Set<string>;
  dir: "up" | "down" | null;
  neg: boolean;
  /** A deadline word ("by", "before", "until", "through"): "by March" is not "in March". */
  by: boolean;
};

/** Lowercase-free normalisation: accents off, country abbreviations unified, possessives dropped. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/\bUnited States(?: of America)?\b/gi, "US")
    .replace(/\bU\.S\.(?:A\.)?/gi, "US")
    .replace(/\bUnited Kingdom\b/gi, "UK")
    .replace(/\bU\.K\./gi, "UK")
    .replace(/'s\b/gi, "");
}

/** A light word stem, so "president"/"presidential" and "nominee"/"nomination" compare equal. */
export function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.length > 5) {
    for (const suffix of STEM_SUFFIXES) {
      if (w.endsWith(suffix) && w.length - suffix.length >= 4) {
        w = w.slice(0, -suffix.length);
        break;
      }
    }
  }
  if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  return w;
}

/** Pulls out the parts of a question that must agree: years, other numbers, months, direction, negation, content words. */
export function features(text: string): TitleFeatures {
  const out: TitleFeatures = { years: new Set(), nums: new Set(), months: new Set(), hard: new Set(), dir: null, neg: false, by: false };
  let rest = normalizeText(text);
  out.by = /\b(by|before|until|through|thru)\b/i.test(rest);
  const numRe = /(\$)?(\d[\d,]*(?:\.\d+)?)(st|nd|rd|th)?\s?(%|k\b|m\b|bn\b|b\b|thousand\b|million\b|billion\b|trillion\b)?/gi;
  rest = rest.replace(numRe, (_all, dollar: string | undefined, digits: string, _ord: string | undefined, unit: string | undefined) => {
    const raw = digits.replace(/,/g, "");
    let value = Number(raw);
    if (!Number.isFinite(value)) return " ";
    const u = (unit ?? "").toLowerCase();
    const mult = u === "k" || u === "thousand" ? 1e3 : u === "m" || u === "million" ? 1e6 : u === "b" || u === "bn" || u === "billion" ? 1e9 : u === "trillion" ? 1e12 : 1;
    value *= mult;
    const isYear = !dollar && !digits.includes(",") && mult === 1 && u !== "%" && /^\d{4}$/.test(raw) && value >= 1900 && value <= 2100;
    if (isYear) out.years.add(raw);
    else out.nums.add(String(Number(value.toPrecision(12))));
    return " ";
  });
  const words = rest.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
  words.forEach((original, index) => {
    for (const part of original.split(/[-']/)) {
      if (!part) continue;
      const lower = part.toLowerCase();
      const capitalised = /^[A-Z]/.test(part) && index > 0;
      if (MONTHS.includes(lower) && (lower !== "may" && lower !== "march" ? true : capitalised)) {
        out.months.add(lower);
        continue;
      }
      if (MONTH_SHORT[lower] && capitalised) {
        out.months.add(MONTH_SHORT[lower]);
        continue;
      }
      if (UP.has(lower)) { out.dir = out.dir === "down" ? out.dir : "up"; continue; }
      if (DOWN.has(lower)) { out.dir = "down"; continue; }
      if (NEG.has(lower)) { out.neg = true; continue; }
      if (SOFT.has(lower)) continue;
      out.hard.add(stem(lower));
    }
  });
  return out;
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/**
 * True only when two question wordings are about the same thing: the same content words (after dropping filler),
 * the same numbers, months and direction, no negation on one side only, and years that agree. A year hint (the
 * year a question closes) stands in for a title that names no year. At least two content words must be shared.
 */
export function titlesAgree(ours: string, theirs: string, ourYearHint: number | null = null, theirYearHint: number | null = null): boolean {
  const a = features(ours);
  const b = features(theirs);
  if (a.years.size && b.years.size) {
    if (!sameSet(a.years, b.years)) return false;
  } else if (a.years.size || b.years.size) {
    const explicit = a.years.size ? a.years : b.years;
    const hint = a.years.size ? theirYearHint : ourYearHint;
    if (hint == null || explicit.size !== 1 || !explicit.has(String(hint))) return false;
  } else if (ourYearHint != null && theirYearHint != null && ourYearHint !== theirYearHint) {
    return false;
  }
  if (!sameSet(a.nums, b.nums) || !sameSet(a.months, b.months)) return false;
  if (a.dir !== b.dir || a.neg !== b.neg || a.by !== b.by) return false;
  if (a.hard.size < 2 || !sameSet(a.hard, b.hard)) return false;
  return true;
}

function labelTokens(label: string): string[] {
  return normalizeText(label)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !["the", "party", "mr", "mrs", "ms", "dr"].includes(t))
    .reduce<string[]>((out, t, i, all) => {
      // Run-together initials: "J.D. Vance" reads as "jd vance".
      if (t.length === 1 && i > 0 && all[i - 1].length === 1 && out.length) out[out.length - 1] += t;
      else out.push(t);
      return out;
    }, []);
}

/** Whether two outcome names mean the same choice: "JD Vance" = "Vance" = "J.D. Vance", but "Donald Trump" ≠ "Donald Trump Jr.". */
export function labelsAgree(a: string, b: string): boolean {
  const ta = labelTokens(a);
  const tb = labelTokens(b);
  if (!ta.length || !tb.length) return false;
  const digitsA = ta.filter((t) => /\d/.test(t)).join(" ");
  const digitsB = tb.filter((t) => /\d/.test(t)).join(" ");
  if (digitsA !== digitsB) return false;
  if (ta.join(" ") === tb.join(" ")) return true;
  const within = (short: string[], long: string[]) => {
    const last = short[short.length - 1];
    if (short.length > long.length || last !== long[long.length - 1] || last.length < 3) return false;
    return short.every((t) => long.includes(t) || (t.length === 1 && long.some((x) => x.startsWith(t))));
  };
  return within(ta, tb) || within(tb, ta);
}

/** Pairs our outcome labels with the outside source's choices; a label that fits two choices (or the reverse) is dropped. */
export function pairOutcomes(ours: string[], theirs: string[]): Array<{ ours: string; theirs: string }> {
  const pairs: Array<{ ours: string; theirs: string }> = [];
  for (const label of ours) {
    const hits = theirs.filter((name) => labelsAgree(label, name));
    if (hits.length !== 1) continue;
    if (ours.filter((other) => labelsAgree(other, hits[0])).length !== 1) continue;
    pairs.push({ ours: label, theirs: hits[0] });
  }
  return pairs;
}

/**
 * True when a one-outcome question is a match-up ("Pacers vs. Cavaliers", "Lakers vs. Celtics: Spread -5.5") and
 * its one outcome is one of the sides. The exchange's price is for that side, but a yes/no market elsewhere with
 * the same title cannot say which side its "yes" is, so such a question is paired by name, never by "yes". A
 * one-outcome question of the "<event>: <outcome>" form ("Pacers vs. Cavaliers: Donovan Mitchell: Points O/U
 * 26.5") is a plain yes/no question about that outcome.
 */
export function namesOneSide(question: OutsideQuestion): boolean {
  if (question.outcomes.length !== 1) return false;
  const flat = (s: string) => normalizeText(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const title = flat(question.title);
  const label = flat(question.outcomes[0].label);
  if (!label || label === "yes" || label === title) return false;
  // Kalshi writes its games "Detroit at Atlanta", so "at" marks a match-up too.
  if (!/\s(?:vs\.?|v\.?|versus|@|at)\s/i.test(question.title)) return false;
  if (!` ${title} `.includes(` ${label} `)) return false;
  return !(title.endsWith(` ${label}`) && question.title.includes(":"));
}

/** For a yes/no question (or a question with a single outcome), the label that "yes" stands for; otherwise null. */
export function yesLabel(question: OutsideQuestion): string | null {
  const labels = question.outcomes.map((o) => o.label);
  if (labels.length === 1) return namesOneSide(question) ? null : labels[0];
  const lower = labels.map((l) => l.trim().toLowerCase());
  if (lower.length && lower.every((l) => l === "yes" || l === "no")) {
    const index = lower.indexOf("yes");
    return index >= 0 ? labels[index] : null;
  }
  return null;
}

/** The year the question closes, used when its title names none. */
export function closeYear(question: OutsideQuestion): number | null {
  if (!question.closesAt) return null;
  const t = Date.parse(question.closesAt);
  return Number.isFinite(t) ? new Date(t).getUTCFullYear() : null;
}

/** A chance as plain words: "37%", "under 1%", "over 99%". */
export function pct(chance: number): string {
  if (chance < 0.01) return "under 1%";
  if (chance > 0.99) return "over 99%";
  return `${Math.round(chance * 100)}%`;
}

/** A sentence when the outside chance and the exchange's price for the same outcome are more than 5 points apart. */
export function gapSentence(question: OutsideQuestion, outcome: string, chance: number): string {
  const price = question.outcomes.find((o) => o.label === outcome)?.price;
  if (typeof price !== "number" || !Number.isFinite(price)) return "";
  if (Math.abs(chance - price) <= 0.05) return "";
  const gap = Math.round(Number((Math.abs(chance - price) * 100).toFixed(6)));
  return ` That is ${gap} points ${chance > price ? "higher" : "lower"} than this exchange's price of ${pct(price)} for "${outcome}", but the two questions' wording and settlement rules can differ.`;
}

// ---- end of the strict question matcher ----

const UA = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const API = "https://api.smarkets.com/v3";

export type SmarketsEvent = { id: string; name: string; fullSlug: string };
export type SmarketsMarket = { id: string; name: string; description: string };
export type SmarketsContract = { id: string; name: string };
export type SmarketsQuote = { bid: number | null; offer: number | null };

/** Politics questions only: by category, or by unmistakable election words in the title. */
export function isPolitics(question: OutsideQuestion): boolean {
  if (/politic|election|government|geopolit/i.test(question.category)) return true;
  return /\b(election|elected|nominee|nomination|prime minister|president|presidential|senate|parliament|chancellor|party leader|referendum|impeach\w*|resign\w*)\b/i.test(question.title);
}

/** Bettable politics events from the events list. */
export function parseEvents(json: unknown): SmarketsEvent[] {
  const events = (json as { events?: unknown })?.events;
  if (!Array.isArray(events)) return [];
  const out: SmarketsEvent[] = [];
  for (const e of events as Array<Record<string, unknown>>) {
    if (!e || typeof e.id !== "string" || typeof e.name !== "string") continue;
    if (e.bettable === false || e.hidden === true) continue;
    if (e.state !== "upcoming" && e.state !== "live") continue;
    out.push({ id: e.id, name: e.name, fullSlug: typeof e.full_slug === "string" ? e.full_slug : "" });
  }
  return out;
}

/**
 * Events worth opening for this question. For a question with named outcomes the event name must agree with our
 * title outright; for a yes/no question every content word of the event name must also be in our title (the
 * choice's name then has to account for the rest, which is checked once the choices are known).
 */
export function eventCandidates(question: OutsideQuestion, events: SmarketsEvent[]): SmarketsEvent[] {
  const yes = yesLabel(question);
  const ourYear = closeYear(question);
  const ours = features(question.title);
  const exact = events.filter((e) => titlesAgree(question.title, e.name, ourYear, null));
  if (exact.length || !yes) return exact;
  const loose = events.filter((e) => {
    const theirs = features(e.name);
    if (theirs.hard.size < 1 || (theirs.hard.size < 2 && !theirs.years.size)) return false;
    for (const w of theirs.hard) if (!ours.hard.has(w)) return false;
    for (const y of theirs.years) if (!ours.years.has(y)) return false;
    return true;
  });
  // Keep only the most specific events (the most words in common); a tie stays a tie and is refused later.
  const size = (e: SmarketsEvent) => features(e.name).hard.size;
  const best = Math.max(0, ...loose.map(size));
  return loose.filter((e) => size(e) === best);
}

export function parseMarkets(json: unknown): SmarketsMarket[] {
  const markets = (json as { markets?: unknown })?.markets;
  if (!Array.isArray(markets)) return [];
  return (markets as Array<Record<string, unknown>>)
    .filter((m) => m && typeof m.id === "string" && typeof m.name === "string" && m.state === "open" && m.hidden !== true)
    .map((m) => ({ id: m.id as string, name: m.name as string, description: typeof m.description === "string" ? m.description : "" }));
}

/** The event's one open market, or the one whose wording agrees with ours; null when that is not clear. */
export function pickMarket(question: OutsideQuestion, event: SmarketsEvent, markets: SmarketsMarket[]): SmarketsMarket | null {
  if (markets.length === 1) return markets[0];
  const year = closeYear(question);
  const hits = markets.filter(
    (m) => titlesAgree(question.title, m.description, year, null) || titlesAgree(question.title, `${event.name} ${m.name}`, year, null),
  );
  return hits.length === 1 ? hits[0] : null;
}

export function parseContracts(json: unknown): SmarketsContract[] {
  const contracts = (json as { contracts?: unknown })?.contracts;
  if (!Array.isArray(contracts)) return [];
  return (contracts as Array<Record<string, unknown>>)
    .filter((c) => c && typeof c.id === "string" && typeof c.name === "string" && c.hidden !== true && c.state_or_outcome === "open")
    .map((c) => ({ id: c.id as string, name: c.name as string }));
}

/** Best bid and offer per contract, in basis points of a percent (2439 = 24.39%). */
export function parseQuotes(json: unknown): Map<string, SmarketsQuote> {
  const out = new Map<string, SmarketsQuote>();
  if (!json || typeof json !== "object") return out;
  for (const [id, raw] of Object.entries(json as Record<string, unknown>)) {
    const q = raw as { bids?: Array<{ price?: unknown }>; offers?: Array<{ price?: unknown }> };
    if (!q || typeof q !== "object") continue;
    const prices = (side: Array<{ price?: unknown }> | undefined) =>
      (Array.isArray(side) ? side : []).map((x) => x?.price).filter((p): p is number => typeof p === "number" && p > 0 && p < 10000);
    const bids = prices(q.bids);
    const offers = prices(q.offers);
    out.set(id, { bid: bids.length ? Math.max(...bids) : null, offer: offers.length ? Math.min(...offers) : null });
  }
  return out;
}

/** The middle of the best bid and offer as a chance (0 to 1); null without both sides or with a gap over 15 points. */
export function midChance(quote: SmarketsQuote | undefined): number | null {
  if (!quote || quote.bid == null || quote.offer == null) return null;
  if (quote.offer < quote.bid || quote.offer - quote.bid > 1000) return null;
  return (quote.bid + quote.offer) / 2 / 10000;
}

/** Which of the event's choices stand for which of our outcomes. */
export function matchContracts(
  question: OutsideQuestion,
  event: SmarketsEvent,
  market: SmarketsMarket,
  contracts: SmarketsContract[],
): Array<{ outcome: string; contract: SmarketsContract }> {
  const yes = yesLabel(question);
  const year = closeYear(question);
  if (yes) {
    const sameQuestion = titlesAgree(question.title, event.name, year, null) || titlesAgree(question.title, market.description, year, null);
    if (sameQuestion) {
      const yesContract = contracts.filter((c) => c.name.trim().toLowerCase() === "yes");
      return yesContract.length === 1 ? [{ outcome: yes, contract: yesContract[0] }] : [];
    }
    const hits = contracts.filter((c) => titlesAgree(question.title, `${event.name} ${c.name}`, year, null));
    return hits.length === 1 ? [{ outcome: yes, contract: hits[0] }] : [];
  }
  return pairOutcomes(question.outcomes.map((o) => o.label), contracts.map((c) => c.name))
    .map((p) => ({ outcome: p.ours, contract: contracts.find((c) => c.name === p.theirs)! }))
    .slice(0, 3);
}

export function toRead(
  question: OutsideQuestion,
  event: SmarketsEvent,
  market: SmarketsMarket,
  hit: { outcome: string; contract: SmarketsContract },
  chance: number,
  now: number,
): OutsideRead {
  const asked = market.description || `${event.name}: ${market.name}`;
  return {
    id: "smarkets",
    source: "Smarkets (UK betting exchange)",
    url: `https://smarkets.com/event/${event.id}${event.fullSlug}`,
    label: `Smarkets bettors on "${hit.contract.name}"`,
    value: `${pct(chance)} chance of "${hit.outcome}"`,
    detail:
      `Smarkets is a UK exchange where people bet real money against each other; the figure carries no bookmaker margin, but thinly traded choices can be off. ` +
      `Its market asks "${asked}", which may settle under different rules.` +
      gapSentence(question, hit.outcome, chance),
    chance,
    chanceFor: hit.outcome,
    method: "The middle of the best price to back (bet for) and to lay (bet against) this choice on Smarkets, read as a chance.",
    asOf: new Date(now).toISOString(),
  };
}

// The events list, each event's markets and each market's choices change rarely, so they are kept for a while;
// that keeps a question within three requests once they are known (the list, the market, then its live prices).
const cache = new Map<string, { at: number; data: unknown }>();
const TTL = { events: 10 * 60_000, markets: 30 * 60_000, contracts: 30 * 60_000 };
let blockedUntil = 0;

async function getJson(url: string, budget: { left: number }, now: number): Promise<unknown> {
  if (budget.left <= 0 || now < blockedUntil) return null;
  budget.left -= 1;
  try {
    const res = await politeFetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
    if (res.status === 429 || res.status === 403) {
      blockedUntil = now + 30 * 60_000;
      return null;
    }
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function cached(key: string, ttl: number, url: string, budget: { left: number }, now: number): Promise<unknown> {
  const hit = cache.get(key);
  if (hit && now - hit.at < ttl) return hit.data;
  const data = await getJson(url, budget, now);
  if (data != null) cache.set(key, { at: now, data });
  return data;
}

export const smarketsReader: OutsideReader = async (question, now) => {
  try {
    if (!isPolitics(question)) return [];
    const budget = { left: 3 };
    const events = parseEvents(
      await cached("events", TTL.events, `${API}/events/?type_domain=politics&type=politics&state=upcoming&limit=100`, budget, now),
    );
    const candidates = eventCandidates(question, events);
    if (candidates.length !== 1) return [];
    const event = candidates[0];
    const market = pickMarket(question, event, parseMarkets(await cached(`m:${event.id}`, TTL.markets, `${API}/events/${event.id}/markets/`, budget, now)));
    if (!market) return [];
    const contracts = parseContracts(await cached(`c:${market.id}`, TTL.contracts, `${API}/markets/${market.id}/contracts/`, budget, now));
    const hits = matchContracts(question, event, market, contracts);
    if (!hits.length) return [];
    const quotes = parseQuotes(await getJson(`${API}/markets/${market.id}/quotes/`, budget, now));
    const reads: OutsideRead[] = [];
    for (const hit of hits) {
      const chance = midChance(quotes.get(hit.contract.id));
      if (chance != null) reads.push(toRead(question, event, market, hit, chance, now));
    }
    return reads;
  } catch {
    return [];
  }
};

export default smarketsReader;
