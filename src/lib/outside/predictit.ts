// PredictIt: a US real-money prediction market, mostly on politics, with capped stakes per trader. One public
// feed lists every open market with its choices and prices; the reader accepts a market only when its wording
// agrees with this question on names, numbers and years, and only when exactly one market does.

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
const FEED = "https://www.predictit.org/api/marketdata/all/";

export type PredictItContract = {
  name: string;
  shortName: string;
  lastTradePrice: number | null;
  bestBuyYesCost: number | null;
  bestSellYesCost: number | null;
};
export type PredictItMarket = { id: number; name: string; url: string; contracts: PredictItContract[] };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Open markets and their open contracts from the all-markets feed. */
export function parseFeed(json: unknown): PredictItMarket[] {
  const markets = (json as { markets?: unknown })?.markets;
  if (!Array.isArray(markets)) return [];
  const out: PredictItMarket[] = [];
  for (const m of markets as Array<Record<string, unknown>>) {
    if (!m || typeof m.id !== "number" || typeof m.name !== "string" || typeof m.url !== "string") continue;
    if (m.status !== "Open" || !Array.isArray(m.contracts)) continue;
    const contracts: PredictItContract[] = [];
    for (const c of m.contracts as Array<Record<string, unknown>>) {
      if (!c || c.status !== "Open" || typeof c.name !== "string") continue;
      contracts.push({
        name: c.name,
        shortName: typeof c.shortName === "string" ? c.shortName : c.name,
        lastTradePrice: num(c.lastTradePrice),
        bestBuyYesCost: num(c.bestBuyYesCost),
        bestSellYesCost: num(c.bestSellYesCost),
      });
    }
    if (contracts.length) out.push({ id: m.id, name: m.name, url: m.url, contracts });
  }
  return out;
}

/**
 * A contract's price: the middle of the best price to buy and to sell "yes" when those are no more than 10 cents
 * apart, otherwise the last trade held inside whatever quote there is (a share on offer at 35 cents is not worth
 * the 50 someone once paid); null when neither is there. Only the middle of a tight quote is used as a chance: a
 * last trade can be days old, so it is shown but not counted (see toRead).
 */
export function contractChance(c: PredictItContract): { chance: number; how: "mid" | "last" } | null {
  const buy = c.bestBuyYesCost;
  const sell = c.bestSellYesCost;
  if (buy != null && sell != null && buy >= sell && buy - sell <= 0.1 && sell >= 0 && buy <= 1) {
    return { chance: (buy + sell) / 2, how: "mid" };
  }
  const last = c.lastTradePrice;
  if (last == null || !(last > 0 && last < 1)) return null;
  let held = last;
  if (buy != null && buy > 0 && buy < 1 && held > buy) held = buy;
  if (sell != null && sell > 0 && sell < 1 && held < sell) held = sell;
  return { chance: held, how: "last" };
}

/** Which of a market's contracts stand for which of our outcomes; empty unless the wording agrees. */
export function matchMarket(question: OutsideQuestion, market: PredictItMarket): Array<{ outcome: string; contract: PredictItContract }> {
  const yes = yesLabel(question);
  const year = closeYear(question);
  if (yes) {
    if (market.contracts.length === 1) {
      return titlesAgree(question.title, market.name, year, null) ? [{ outcome: yes, contract: market.contracts[0] }] : [];
    }
    const hits = market.contracts.filter(
      (c) => titlesAgree(question.title, `${market.name} ${c.name}`, year, null) || titlesAgree(question.title, `${market.name} ${c.shortName}`, year, null),
    );
    return hits.length === 1 ? [{ outcome: yes, contract: hits[0] }] : [];
  }
  if (market.contracts.length < 2 || !titlesAgree(question.title, market.name, year, null)) return [];
  const out: Array<{ outcome: string; contract: PredictItContract }> = [];
  for (const o of question.outcomes) {
    const fits = (c: PredictItContract, label: string) => labelsAgree(label, c.name) || labelsAgree(label, c.shortName);
    const hits = market.contracts.filter((c) => fits(c, o.label));
    if (hits.length !== 1) continue;
    if (question.outcomes.filter((other) => fits(hits[0], other.label)).length !== 1) continue;
    out.push({ outcome: o.label, contract: hits[0] });
    if (out.length >= 3) break;
  }
  return out;
}

/** The matches across the whole feed; a question that matches more than one market is left alone. */
export function matchFeed(question: OutsideQuestion, markets: PredictItMarket[]) {
  const found = markets.map((market) => ({ market, hits: matchMarket(question, market) })).filter((m) => m.hits.length);
  return found.length === 1 ? found[0] : null;
}

export function toRead(
  question: OutsideQuestion,
  market: PredictItMarket,
  hit: { outcome: string; contract: PredictItContract },
  price: { chance: number; how: "mid" | "last" },
  now: number,
): OutsideRead {
  const single = market.contracts.length === 1;
  const asked = `It asks "${market.name}"${single ? "" : ` (choice "${hit.contract.name}")`}, which may settle under different rules.`;
  const base = {
    id: "predictit",
    source: "PredictIt (US prediction market)",
    url: market.url,
    label: single ? "PredictIt traders on the same question" : `PredictIt traders on "${hit.contract.name}"`,
    asOf: new Date(now).toISOString(),
  };
  // With no tight quote the last trade may be days old, so it is shown as context and not offered as a chance.
  if (price.how === "last") {
    return {
      ...base,
      value: `last traded at ${pct(price.chance)} for "${hit.outcome}"`,
      detail:
        `PredictIt is a US real-money market where each trader's stake is capped, so prices can lean toward long shots. ` +
        `There is no tight quote on this choice now, so this is the last traded price, which may be stale; it is not counted as PredictIt's chance. ` +
        asked,
    };
  }
  return {
    ...base,
    value: `${pct(price.chance)} chance of "${hit.outcome}"`,
    detail:
      `PredictIt is a US real-money market where each trader's stake is capped, so prices can lean toward long shots. ` +
      asked +
      gapSentence(question, hit.outcome, price.chance),
    chance: price.chance,
    chanceFor: hit.outcome,
    method: "The middle of PredictIt's best price to buy and to sell yes on this choice, read as a chance.",
  };
}

// One request returns every market, so it is kept for a minute and shared by all questions.
let feed: { at: number; markets: PredictItMarket[] } | null = null;
let blockedUntil = 0;

async function loadFeed(now: number): Promise<PredictItMarket[]> {
  if (feed && now - feed.at < 60_000) return feed.markets;
  if (now < blockedUntil) return [];
  try {
    const res = await politeFetch(FEED, { headers: UA, signal: AbortSignal.timeout(8000) });
    if (res.status === 429 || res.status === 403) {
      blockedUntil = now + 30 * 60_000;
      return [];
    }
    if (!res.ok) return [];
    const markets = parseFeed(await res.json());
    feed = { at: now, markets };
    return markets;
  } catch {
    return [];
  }
}

export const predictItReader: OutsideReader = async (question, now) => {
  try {
    const match = matchFeed(question, await loadFeed(now));
    if (!match) return [];
    const reads: OutsideRead[] = [];
    for (const hit of match.hits) {
      const price = contractChance(hit.contract);
      if (price) reads.push(toRead(question, match.market, hit, price, now));
    }
    return reads;
  } catch {
    return [];
  }
};

export default predictItReader;
