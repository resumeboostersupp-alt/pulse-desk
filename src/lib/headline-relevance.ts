// Which headlines are really about a company, and whether each reads good or bad for it (owner 2026-12-07: "put
// headlines on that are actually positive or negative to a stock and make sure its ticker isn't just referenced in a
// random news article"). Pure; display only. Yahoo's per-company feed attaches articles that merely mention a ticker
// somewhere (roundups, comparisons, other companies' news), so each headline is checked against the company itself.
//
// ABOUT: the headline names the company — its cleaned name ("Cronos Group"), a distinctive first word of it ("Cronos",
// four letters or more, not an ordinary word), or its ticker written as a listing: "(CRON)", "$CRON", "NASDAQ: CRON",
// "CRON stock|shares". A bare ticker word counts only when it is four letters or more and not an English word.
// MENTION: it names the company but reads as a roundup or comparison ("and 2 other penny stocks", "top 5", "vs",
// "compared to", "stocks to watch"), or names another listed company first. UNRELATED: it does not name the company.
//
// LEAN, for headlines ABOUT the company only: the tone-v2 score (src/lib/headline-tone-v2.ts, with negation) plus fixed
// event nudges from the news pipeline's rules (src/lib/news-pipeline.ts): a share-adding offering -2, a legal matter -1,
// a contract or buyback +1. Score >= 1 reads good, <= -1 bad, else neutral. Untested, like tone v2 itself; the
// registered "with good news" list (2026-12-02-cheap-growth-forward) keeps its frozen word rule on every feed headline.
import { headlineToneV2 } from "./headline-tone-v2.ts";
import { cleanCompanyName, eventKinds, isDilutive, type EventKind } from "./news-pipeline.ts";

export type Relevance = "about" | "mention" | "unrelated";
export type HeadlineRead = {
  relevance: Relevance;
  /** Why it was judged so, in plain words. */
  why: string;
  /** Only for "about": the score, its word, and what drove it. */
  score: number | null;
  lean: "good" | "bad" | "neutral" | null;
  drivers: string[];
  kinds: EventKind[];
};

/** Common English words that are also tickers or first words of names; never matched bare. */
const ORDINARY = new Set(
  "about above after again against all also american and another any are around back based best better big bill bio blue bold boston bright build business but buy call can capital care cash center central century charge city clean clear cloud coast code come community core corp cost could data day deal digital direct does down drive each earth east easy edge eight energy enter even ever every exact express fair farm fast fire first five flow focus for form four free from front fuel full fund future general give global gold good great green grow growth harbor have health heart her here high his home hope how hub ideal impact inc income insight into its just key kind land last lead life light like line live long look made main make man many mark market mass match max may meta midwest mind mobile more most move much must national natural near net new news next nice nine north now off old one only open organic other our out over own pacific park partners peak people plan play plus point power premier prime pro protect pure quantum rapid real red regional rent rich right rise river rock royal run safe sea see select sense service set seven shift ship sign silver simple six smart solar sound south spirit sport star state steel still stock strong summit sun super sure system take target team tech ten the their them then there these they think this three time today top total tower town trade trump trans true trust two union unit united up urban us value very via view vision vital wave way west what when where which while white who why will wind with wise work world year yes you your zone".split(" "),
);

const ROUNDUP = /\b(?:and \d+ other|\d+ (?:other )?(?:stocks|penny stocks|companies|names|picks|shares)\b|(?:top|best) \d+ (?:[\w-]+ ){0,3}(?:stocks|picks|names|companies|shares|buys)\b|\d+ best|market report|stocks? to (?:watch|buy|sell|avoid)|vs\.?|versus|compared (?:to|with)|outperforming other|underperforming other|among (?:the )?\w+ stocks|movers?\b|stocks? moving|biggest (?:gainers|losers)|penny stocks)\b/i;
/** Headlines that only recap a past price move ("Missed X's 82% Gain?", "Up 6% Today Without Company News"): no news to lean on. */
const RECAP = /without (?:any )?company(?:-specific)? news|^missed\b|^caught out by|\bbefore (?:the|a|its) (?:fall|slide|drop|rally|run)\b|\bwhat (?:the )?(?:bears|bulls|holders|investors) (?:saw|got right|got wrong|missed|overlooked)\b|\bgot (?:right|wrong)\b|\bholders bought into\b|\bjumps usually stick\b/i;

/** Company-news words the tone lexicon does not carry, each worth one point (display only, untested). */
const NEWS_GOOD = /\b(?:meets?|met|hits?|achieve[sd]?)\b[^.]{0,30}\b(?:primary|key|main|secondary)\b[^.]{0,20}\bendpoints?\b|\bpositive (?:phase|topline|top-line|interim|pivotal|data|results)\b|\bregains? compliance\b|\b(?:FDA|EMA) (?:approv|clear|grant)\w*|\buplist\w*|\brecord (?:revenue|quarter|sales|backlog)\b|\bnasdaq (?:global|capital) (?:select )?market listing approval\b/i;
const NEWS_BAD = /\bnotice (?:regarding|of)\b[^.]{0,30}\b(?:delist\w*|non-?compliance|deficiency|delayed)\b|\bdelist\w*|\bgoing concern\b|\breverse (?:stock )?split\b|\b(?:misses|missed|lags?) (?:revenue |earnings )?(?:estimates|expectations)\b|\bclinical hold\b|\bcomplete response letter\b|\b(?:probe|subpoena|fraud)\b/i;

/** "(ABCD)" or "NASDAQ: ABCD" naming a listing in the headline. */
const LISTED = /\((?:(?:NASDAQ|NYSE|NYSE American|AMEX|OTC|TSX|TSXV|CSE)\s*:\s*)?([A-Z][A-Z0-9.]{0,5})\)|\b(?:NASDAQ|NYSE|AMEX|OTC)\s*:\s*([A-Z][A-Z0-9.]{0,5})\b/g;

/** Three-letter capitals that usually mean something other than a ticker in a headline. */
const AMBIGUOUS3 = new Set("WTI CEO CFO COO CTO USA GDP CPI PPI ETF IPO SEC FDA FED ECB BOE BOJ IMF OIL GAS EPS ESG NFL NBA NHL MLB EVS API AWS USD EUR GBP JPY CNY RUN ONE ALL BIG NOW CAN AND FOR THE NEW AIR BIO".split(" "));

/** Accents dropped so "Solésence" matches "Solesence". */
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The ways a headline can name the company, longest first. */
export function nameForms(symbol: string, name: string): { names: string[]; tickerRes: RegExp[] } {
  const sym = String(symbol ?? "").toUpperCase().replace(/-/g, ".");
  // Listing names carry share-class words the pipeline's cleaner does not drop ("Common Share", "Class A Common Stock").
  const clean = cleanCompanyName(String(name ?? "").replace(/\b(?:class [a-c] )?(?:common|ordinary|subordinate voting|voting|preferred) (?:shares?|stock)\b|\bclass [a-c]\b|\bADS\b|\bADR\b|\bwarrants?\b|\bunits?\b/gi, " "));
  const names = new Set<string>();
  const words = clean.split(" ").filter(Boolean);
  const first = words[0] ?? "";
  if (clean.length >= 3) names.add(clean);
  // A very short name is matched only with its corporate suffix ("NN, Inc.").
  else if (clean) names.add(`${clean}, Inc`).add(`${clean} Inc`);
  if (words.length >= 2 && first.length >= 4 && !ORDINARY.has(first.toLowerCase()) && /^[A-Z]/.test(first)) names.add(first);
  // A brand with a run of capitals at its end is also written without it ("FuboTV" -> "Fubo").
  const stem = first.replace(/(?<=[a-z])[A-Z]{2,}$/, "");
  if (stem !== first && stem.length >= 4 && !ORDINARY.has(stem.toLowerCase())) names.add(stem);
  // The first two words of a longer name ("One Stop Systems" -> "One Stop") when they are not both ordinary.
  if (words.length >= 3 && !(ORDINARY.has(words[0].toLowerCase()) && ORDINARY.has(words[1].toLowerCase()))) names.add(`${words[0]} ${words[1]}`);
  if (words.length === 1 && clean.length >= 4 && ORDINARY.has(clean.toLowerCase())) names.delete(clean);
  const t = esc(sym);
  const tickerRes = [new RegExp(`\\((?:(?:NASDAQ|Nasdaq|NasdaqGS|NasdaqGM|NasdaqCM|NYSE|NYSE American|NYSEAMERICAN|NYSEArca|AMEX|OTC|OTCQB|OTCQX)\\s*:\\s*)?${t}\\)`), new RegExp(`\\$${t}\\b`), new RegExp(`\\b(?:NASDAQ|NYSE|AMEX|OTC|TSX)\\s*:\\s*${t}\\b`), new RegExp(`\\b${t} (?:[Ss]tock|[Ss]hares)\\b`), new RegExp(`^${t}:`)];
  // A bare ticker counts when written in capitals as its own word: four letters or more, or three that are not a
  // common abbreviation (WTI is also the oil benchmark, CEO a title).
  if ((sym.length >= 4 && !ORDINARY.has(sym.toLowerCase())) || (sym.length === 3 && /^[A-Z]{3}$/.test(sym) && !AMBIGUOUS3.has(sym))) tickerRes.push(new RegExp(`(?<![A-Za-z0-9$:])${t}(?![A-Za-z0-9])`));
  return { names: [...names].sort((a, b) => b.length - a.length), tickerRes };
}

/** Text before the company's name ends a list ("IonQ, Rigetti and ") or a group of movers ("Red Cat Sinks 9%, "). */
export function inList(before: string): boolean {
  if (!before.includes(",")) return false;
  if (/(?:\band|&)\s*$/i.test(before)) return true;
  if (!/,\s*$/.test(before)) return false;
  const piece = before.replace(/,\s*$/, "").split(/[,;:]/).pop()!.trim();
  // Another company's move ("Unusual Machines Slides 7%"): three words or more with a percentage, not a bare "Down 75%".
  return piece.split(/\s+/).length >= 3 && /\d+(?:\.\d+)?%$/.test(piece);
}

const nameAt = (title: string, n: string): number => {
  const m = new RegExp(`(?:^|[^A-Za-z0-9])${esc(n)}(?:'s|’s)?(?![A-Za-z0-9])(?!\\s+(?:stocks|sector|industry|names)\\b)`, "i").exec(title);
  return m ? m.index : -1;
};

/** Relevance and lean of one headline for one company. */
export function readHeadline(titleIn: string, symbol: string, name: string): HeadlineRead {
  const title = plain(String(titleIn ?? ""));
  const { names, tickerRes } = nameForms(symbol, plain(String(name ?? "")));
  let at = -1;
  let how = "";
  for (const n of names) {
    const i = nameAt(title, n);
    if (i >= 0 && (at < 0 || i < at)) {
      at = i;
      how = `names "${n}"`;
    }
  }
  for (const re of tickerRes) {
    const m = re.exec(title);
    if (m && (at < 0 || m.index < at)) {
      at = m.index;
      how = `names the ticker (${m[0].trim()})`;
    }
  }
  const none = { score: null, lean: null, drivers: [], kinds: [] as EventKind[] };
  if (at < 0) return { relevance: "unrelated", why: `does not name ${names[0] ?? symbol} or ${symbol}`, ...none };
  if (ROUNDUP.test(title)) return { relevance: "mention", why: `${how}, but reads as a roundup or comparison`, ...none };
  // Named after a comma or "and" that follows another name: one of a list, or one of a group of movers.
  const before = title.slice(0, at);
  if (inList(before)) return { relevance: "mention", why: `${how}, but as one of a list of companies`, ...none };
  // Another listing named before this company: the story is about that one.
  const sym = String(symbol ?? "").toUpperCase();
  for (const m of title.matchAll(LISTED)) {
    const other = (m[1] ?? m[2] ?? "").toUpperCase();
    if (other && other !== sym && other !== sym.replace(/-/g, ".") && (m.index ?? 0) < at) return { relevance: "mention", why: `${how}, but names ${other} first`, ...none };
  }
  if (RECAP.test(title)) return { relevance: "about", why: `${how}; recaps a past price move, not news`, score: 0, lean: "neutral", drivers: ["price recap, no news"], kinds: [] };
  const tone = headlineToneV2(title);
  const kinds = eventKinds(title, "");
  const drivers: string[] = tone.matches.map((m) => `${m.negated ? "not " : ""}"${m.term}" ${m.weight > 0 ? "+" : ""}${m.weight}`);
  let score = tone.score;
  if (kinds.includes("offering") && isDilutive(title, "", kinds)) {
    score -= 2;
    drivers.push("share offering -2");
  }
  if (kinds.includes("legal")) {
    score -= 1;
    drivers.push("legal matter -1");
  }
  if (kinds.includes("contract")) {
    score += 1;
    drivers.push("contract +1");
  }
  const good = NEWS_GOOD.exec(title);
  if (good && !tone.matches.some((m) => m.weight > 0 && good[0].toLowerCase().includes(m.term.toLowerCase()))) {
    score += 1;
    drivers.push(`"${good[0]}" +1`);
  }
  const bad = NEWS_BAD.exec(title);
  if (bad && !kinds.includes("legal") && !tone.matches.some((m) => m.weight < 0 && bad[0].toLowerCase().includes(m.term.toLowerCase()))) {
    score -= 1;
    drivers.push(`"${bad[0]}" -1`);
  }
  if (kinds.includes("buyback")) {
    score += 1;
    drivers.push("buyback +1");
  }
  const lean = score >= 1 ? "good" : score <= -1 ? "bad" : "neutral";
  return { relevance: "about", why: how, score, lean, drivers, kinds };
}

export type HeadlineSummary = { about: number; good: number; bad: number; neutral: number; mention: number; unrelated: number };

export function summarise(reads: readonly HeadlineRead[]): HeadlineSummary {
  const s: HeadlineSummary = { about: 0, good: 0, bad: 0, neutral: 0, mention: 0, unrelated: 0 };
  for (const r of reads) {
    if (r.relevance === "about") {
      s.about++;
      if (r.lean) s[r.lean]++;
    } else s[r.relevance]++;
  }
  return s;
}

/** "2 about Cronos: 1 good, 1 bad · 3 hidden (only mention it or don't name it)". */
export function summaryWords(s: HeadlineSummary, short: string): string {
  const hidden = s.mention + s.unrelated;
  const about = s.about === 0 ? `none about ${short}` : `${s.about} about ${short}: ${[s.good ? `${s.good} good` : "", s.bad ? `${s.bad} bad` : "", s.neutral ? `${s.neutral} neutral` : ""].filter(Boolean).join(", ")}`;
  return hidden ? `${about} · ${hidden} hidden (only mention it or don't name it)` : about;
}
