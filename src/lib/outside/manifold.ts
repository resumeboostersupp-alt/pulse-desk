// Manifold Markets: a play-money forecasting site. People bet virtual "mana", not real money, so its figures are
// enthusiasts' opinions with nothing real at stake. The reader searches Manifold for a market asking the same
// question, accepts one only when the wording agrees word for word on names, numbers, years and months, and only
// when at least 20 different people have traded on it.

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
const MIN_TRADERS = 20;

export type ManifoldMarket = {
  id: string;
  question: string;
  url: string;
  outcomeType: string;
  probability?: number;
  uniqueBettorCount?: number;
  closeTime?: number;
  lastBetTime?: number;
  lastUpdatedTime?: number;
  isResolved?: boolean;
  token?: string;
  answers?: Array<{ text?: string; probability?: number; resolution?: string | null }>;
};

/** Parses the search response into usable open markets: unresolved, play money, at least 20 traders. */
export function parseSearch(json: unknown): ManifoldMarket[] {
  if (!Array.isArray(json)) return [];
  const out: ManifoldMarket[] = [];
  for (const m of json as Array<Record<string, unknown>>) {
    if (!m || typeof m.id !== "string" || typeof m.question !== "string" || typeof m.url !== "string") continue;
    if (m.isResolved === true) continue;
    if (m.token != null && m.token !== "MANA") continue;
    if (typeof m.uniqueBettorCount !== "number" || m.uniqueBettorCount < MIN_TRADERS) continue;
    if (m.outcomeType !== "BINARY" && m.outcomeType !== "MULTIPLE_CHOICE") continue;
    out.push(m as unknown as ManifoldMarket);
  }
  return out.sort((a, b) => (b.uniqueBettorCount ?? 0) - (a.uniqueBettorCount ?? 0));
}

/** The search words: the question's names, numbers and years first, then other content words; at most six. */
export function searchTerm(title: string): string {
  const text = normalizeText(title);
  const picked: string[] = [];
  const add = (w: string) => {
    const k = w.toLowerCase();
    if (!picked.some((p) => p.toLowerCase() === k) && picked.length < 6) picked.push(w);
  };
  const words = text.match(/[A-Za-z][A-Za-z'.-]*|\d[\d,.]*%?/g) ?? [];
  words.forEach((w, i) => {
    const clean = w.replace(/[.,]+$/, "");
    if (/^\d/.test(clean)) add(clean);
    else if (i > 0 && /^[A-Z]/.test(clean) && !SOFT.has(clean.toLowerCase())) add(clean);
  });
  if (picked.length < 3) {
    for (const w of words) {
      const clean = w.replace(/[.,]+$/, "");
      const lower = clean.toLowerCase();
      if (/^[a-z]/i.test(clean) && clean.length > 3 && !SOFT.has(lower) && !UP.has(lower) && !DOWN.has(lower)) add(clean);
    }
  }
  return picked.join(" ");
}

function yearOf(ms: number | undefined): number | null {
  return typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).getUTCFullYear() : null;
}

export type ManifoldPick = { market: ManifoldMarket; outcome: string; chance: number; answer?: string };

/** Binary Manifold market against our question: a chance for our "yes" outcome when the titles agree. */
export function matchBinary(question: OutsideQuestion, market: ManifoldMarket): ManifoldPick | null {
  const yes = yesLabel(question);
  if (!yes || market.outcomeType !== "BINARY" || typeof market.probability !== "number") return null;
  if (!titlesAgree(question.title, market.question, closeYear(question), yearOf(market.closeTime))) return null;
  return { market, outcome: yes, chance: market.probability };
}

/** Whether a multiple-choice market is worth fetching for its answers: its words all appear in our question. */
export function multiCandidate(question: OutsideQuestion, market: ManifoldMarket): boolean {
  if (market.outcomeType !== "MULTIPLE_CHOICE") return false;
  if (!yesLabel(question)) return titlesAgree(question.title, market.question, closeYear(question), yearOf(market.closeTime));
  const ours = features(question.title);
  const theirs = features(market.question);
  if (theirs.hard.size < 2) return false;
  for (const w of theirs.hard) if (!ours.hard.has(w)) return false;
  return true;
}

/** Multiple-choice Manifold market (with answers) against our question. */
export function matchMulti(question: OutsideQuestion, market: ManifoldMarket): ManifoldPick[] {
  const answers = (market.answers ?? []).filter(
    (a): a is { text: string; probability: number } => typeof a.text === "string" && typeof a.probability === "number" && !a.resolution,
  );
  if (!answers.length) return [];
  const yes = yesLabel(question);
  const ourYear = closeYear(question);
  const theirYear = yearOf(market.closeTime);
  if (yes) {
    const hits = answers.filter((a) => titlesAgree(question.title, `${market.question} ${a.text}`, ourYear, theirYear));
    return hits.length === 1 ? [{ market, outcome: yes, chance: hits[0].probability, answer: hits[0].text }] : [];
  }
  if (!titlesAgree(question.title, market.question, ourYear, theirYear)) return [];
  const pairs = pairOutcomes(question.outcomes.map((o) => o.label), answers.map((a) => a.text));
  return pairs.slice(0, 3).map((p) => ({
    market,
    outcome: p.ours,
    chance: answers.find((a) => a.text === p.theirs)!.probability,
    answer: p.theirs,
  }));
}

/** Turns a match into the read shown on the page. */
export function toRead(question: OutsideQuestion, pick: ManifoldPick, now: number): OutsideRead {
  const m = pick.market;
  const traders = m.uniqueBettorCount ?? 0;
  const when = m.lastBetTime ?? m.lastUpdatedTime;
  const asked = pick.answer ? `"${m.question}" (answer "${pick.answer}")` : `"${m.question}"`;
  return {
    id: "manifold",
    source: "Manifold (play-money forecasts)",
    url: m.url,
    label: pick.answer ? `Manifold traders on "${pick.answer}"` : "Manifold traders on the same question",
    value: `${pct(pick.chance)} chance of "${pick.outcome}"`,
    detail:
      `Manifold is a play-money site: ${traders} traders bet virtual currency, not real money, so this is enthusiasts' opinion with nothing real at stake. ` +
      `It asks ${asked}, which may settle under slightly different rules.` +
      gapSentence(question, pick.outcome, pick.chance),
    chance: pick.chance,
    chanceFor: pick.outcome,
    asOf: new Date(typeof when === "number" && Number.isFinite(when) ? when : now).toISOString(),
  };
}

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await politeFetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export const manifoldReader: OutsideReader = async (question, now) => {
  try {
    const term = searchTerm(question.title);
    if (features(question.title).hard.size < 2 || term.split(" ").length < 2) return [];
    const found = parseSearch(
      await getJson(`https://api.manifold.markets/v0/search-markets?term=${encodeURIComponent(term)}&limit=10&filter=open&sort=liquidity`),
    );
    const picks: ManifoldPick[] = [];
    for (const market of found) {
      const hit = matchBinary(question, market);
      if (hit) picks.push(hit);
    }
    // At most two more requests: the answers of the likeliest multiple-choice candidates.
    const multis = found.filter((m) => multiCandidate(question, m)).slice(0, 2);
    for (const candidate of multis) {
      const full = (await getJson(`https://api.manifold.markets/v0/market/${encodeURIComponent(candidate.id)}`)) as ManifoldMarket | null;
      if (!full || typeof full !== "object" || !Array.isArray(full.answers)) continue;
      picks.push(...matchMulti(question, { ...candidate, answers: full.answers }));
    }
    // One read per outcome, from the market with the most traders.
    const seen = new Set<string>();
    const reads: OutsideRead[] = [];
    for (const pick of picks.sort((a, b) => (b.market.uniqueBettorCount ?? 0) - (a.market.uniqueBettorCount ?? 0))) {
      if (seen.has(pick.outcome) || reads.length >= 3) continue;
      seen.add(pick.outcome);
      reads.push(toRead(question, pick, now));
    }
    return reads;
  } catch {
    return [];
  }
};

export default manifoldReader;
