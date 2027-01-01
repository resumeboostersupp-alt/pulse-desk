// sent7 (2027-01-01; register 2027-01-01-sent7-what-professionals-say): whose currency a central bank's speech or article
// is about, what it is on by its title, and when two titles are one piece. Pure: no request, no store, no clock.
import { stanceOf } from "../sentiment-core/stance.ts";

export const SENT7_ID = "2027-01-01-sent7-what-professionals-say";
export type Topic = "rates" | "economy" | "banks" | "money" | "other";
export type Tone = "cautious" | "hopeful" | "neither";

// ------------------------------------------------------------------ which currency

export type Currency = "dollar" | "euro" | "yen" | "pound" | "franc" | "cad" | "aud";
/** The national banks of the euro area as the BIS writes them, in English or their own language. */
const EURO = /^(?:European Central Bank|Central Bank of (?:Ireland|Cyprus|Malta|Luxembourg)|(?:National )?Bank of (?:France|Italy|Spain|Portugal|Greece|Finland|Estonia|Lithuania|Latvia|Slovenia|Belgium|Slovakia|Austria)|Bulgarian National Bank|(?:Austrian|Croatian|Slovak) National Bank|National Bank of (?:Belgium|Slovakia|Austria)|(?:Deutsche )?Bundesbank|Deutsche Bundesbank|Netherlands Bank|De Nederlandsche Bank|Oesterreichische Nationalbank|Banque de France|Banca d.Italia|Banco de (?:España|Portugal))\b/;
export function currencyOf(who: string): Currency | null {
  const w = who.replace(/^the /i, "").trim();
  if (/^(?:Federal Reserve|Board of Governors)/.test(w)) return "dollar";
  if (EURO.test(w)) return "euro";
  return /^Bank of Japan\b/.test(w) ? "yen" : /^Bank of England\b/.test(w) ? "pound" : /^Swiss National Bank\b/.test(w) ? "franc" : /^Bank of Canada\b/.test(w) ? "cad" : /^Reserve Bank of Australia\b/.test(w) ? "aud" : null;
}

// ------------------------------------------------------------------ what it is on

/** The class whose word stands first in the title (three phrases go before all others); no word, other. Written on 100 titles kept apart, before the judging. */
const WORDS: ReadonlyArray<readonly [Exclude<Topic, "other">, RegExp]> = [
  ["money", /\b(?:payments?|cash|banknotes?|coins?|stablecoins?|crypto\w*|token(?:s|i[sz]\w*)?(?! investment)|cbdcs?|digital (?:euro|pound|yen|franc|dollar|currenc(?:y|ies)|money|assets?))\b/i],
  ["rates", /\b(?:\w*inflation\w*|prices?|pricing|monetary|interest rates?(?! caps?)|policy rates?|rate (?:cuts?|hikes?|decision)|r-star|phillips curve|balance sheets?|reserves|central banking|rising (?:\w+ )?costs)\b|\br\*/i],
  ["banks", /\b(?:(?<!central )(?<!reserve )banks?|(?<!central )banking|bankers?|nonbanks?|nbfis?|lend(?:s|ers?|ing)?|loans?|borrow\w*|credit|liquidity|mortgages?|overdraft|bonds?|treasur(?:y|ies)|investment funds?|hedge funds?|financial (?:markets?|stability|system|sector|frontier|inclusion|regulat\w+|services)|supervis\w+|regulat\w+|stress test\w*|capital (?:requirements?|markets?)|insur\w+|defi|equity|interest rate caps?|fraud)\b/i],
  ["economy", /\b(?:econom(?:y|ies|ics?)|macroeconom\w+|growth|labou?r|jobs?|employment|unemployment|hiring|wages?|earnings|pay|workers?|workforce|productivity|trade|tariffs?|exports?|hous(?:e|ing|ehold|eholds)|consum\w+|spending|gdp|incomes?|fiscal|public debt|business(?:es)?|firms?|compan(?:y|ies)|industr\w+|k-shaped|communit(?:y|ies)|competitiveness|demograph\w+|living standards|inequality|outlook|model forecast)\b/i],
];
const flat = (t: string): string => t.replace(/[‐‑‒–]/g, "-").replace(/[’‘]/g, "'");
export function topicOf(title: string): Topic {
  if (/\br-star\b|\bset prices\b|\bpassing them on\b/i.test(flat(title))) return "rates";
  let best: Topic = "other", at = Infinity;
  for (const [topic, re] of WORDS) { const m = re.exec(flat(title)); if (m && m.index < at) { at = m.index; best = topic; } }
  return best;
}
/** The site's own word rules on the title alone, by the table for the market as a whole. Not changed for this use. */
export function toneOf(title: string): Tone {
  const s = stanceOf("index", title).stance;
  return s === "negative" ? "cautious" : s === "positive" ? "hopeful" : "neither";
}

// ------------------------------------------------------------------ one piece once

export type Piece = { source: string; who: string; day: string; title: string; link: string };
export const SAME_WITHIN_DAYS = 45;
/** A title without marks and capitals. The speaker's name is taken out when the title is stored (voices/items.ts); the BIS gives none. */
const plainTitle = (t: string): string => flat(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const ms = (d: string): number => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
/** Earliest first; a later copy of the same bank's same words within 45 days is dropped. */
export function onePiece<T extends Piece>(rows: readonly T[]): { pieces: T[]; doubles: number } {
  const seen = new Map<string, number>(), pieces: T[] = [];
  for (const r of [...rows].sort((a, b) => a.day.localeCompare(b.day) || a.source.localeCompare(b.source))) {
    const bank = currencyOf(r.who) === "dollar" && !/New York/.test(r.who) ? "fed" : r.who.split(",")[0];
    const k = `${bank}|${plainTitle(r.title)}`, first = seen.get(k);
    if (first != null && ms(r.day) - first <= SAME_WITHIN_DAYS * 86_400_000) continue;
    seen.set(k, ms(r.day));
    pieces.push(r);
  }
  return { pieces, doubles: rows.length - pieces.length };
}
/** The ECB's feed writes "First Last: Title" for a speech or an interview; the name goes, the title stays. */
export const withoutSpeaker = (title: string): string => title.replace(/^\p{Lu}[\p{L}.'’-]+(?: (?:de|di|von|van|der|\p{Lu}[\p{L}.'’-]*)){1,4}: (?=\S)/u, "");
/** The ECB's own press feed also carries letters and releases; only what somebody said or wrote counts, known by its address. */
export const ecbSaid = (link: string): boolean => /^https:\/\/www\.ecb\.europa\.eu\/+press\/(?:key|inter|blog)\//.test(link);
