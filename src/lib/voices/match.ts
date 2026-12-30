// sent1: which stocks, coins, commodities, indexes, currencies and rates an item is about, by the matchers the site already
// has (register 2026-12-30-sent1-how-a-voice-source-is-added, "matching") with the extra rules a post needs, and what the site's word rules make
// of it. Pure. Whether a kind of subject may be SHOWN from a source is decided by MATCH_CHECKED below, not here.
import { buildIndex, ENTITY_VERSION, resolve, type EntityIndex, type UniverseRow } from "../sentiment4/entities.ts";
import { COINS, MACRO, macroEntity, relevanceOf, RELEVANCE_VERSION, type AssetClass, type EntityProfile } from "../sentiment-core/relevance.ts";
import { stanceOf, STANCE_VERSION } from "../sentiment-core/stance.ts";
import { escapeRe } from "../sentiment-core/text.ts";
import { forMatcher } from "./items.ts";
import { KNOWN } from "./known-names.ts";

export type SubjectKind = "stock" | "coin" | "commodity" | "index" | "currency" | "rates";
const CLASS: Record<SubjectKind, AssetClass> = { stock: "equity", coin: "crypto", commodity: "commodity", index: "index", currency: "fx", rates: "rates" };
const KIND: Record<AssetClass, SubjectKind> = { equity: "stock", crypto: "coin", commodity: "commodity", index: "index", fx: "currency", rates: "rates" };
/** Written beside every hour's sums, so a count made by older rules is never mixed with a newer one unseen. */
export const RULES_VERSION = 2000 + ENTITY_VERSION * 100 + RELEVANCE_VERSION * 10 + STANCE_VERSION;
/** At most this many subjects an item: a post that names more is a list, not an opinion on each. */
export const SUBJECTS_MAX = 6;

/** Rows of MACRO with one subject under two symbols keep the first (Brent beside crude, Kansas wheat beside wheat, ...). */
const SAME_AS: Record<string, string> = { "BZ=F": "CL=F", "KE=F": "ZW=F", "ZM=F": "ZS=F", "ZL=F": "ZS=F", "GF=F": "LE=F" };
export type Matcher = { index: EntityIndex; coins: ReadonlySet<string>; macro: ReadonlyArray<{ id: string; kind: SubjectKind; profile: EntityProfile }>; known: ReadonlyArray<{ word: string; id: string; profile: EntityProfile }> };
export function makeMatcher(universe: readonly UniverseRow[]): Matcher {
  const coins = Object.entries(COINS).map(([symbol, [name]]) => ({ symbol, name, kind: "crypto" as const }));
  const macro = Object.entries(MACRO).filter(([id]) => !SAME_AS[id]).flatMap(([id, r]) => { const profile = macroEntity(id); return profile ? [{ id, kind: KIND[r.cls], profile }] : []; });
  const known = Object.entries(KNOWN).map(([word, id]) => ({ word, id, profile: { id, cls: "equity" as const, short: word, res: [new RegExp(`(?<![\\p{L}\\p{N}$])${escapeRe(word)}(?:['’]s)?(?![\\p{L}\\p{N}])`, "u")], not: null, beside: null } }));
  return { index: buildIndex([...universe.filter((u) => u.kind !== "crypto" && !COINS[u.symbol.toUpperCase()]), ...coins]), coins: new Set(coins.map((c) => c.symbol)), macro, known };
}

// ------------------------------------------------------------------ what a post needs beyond a headline
// Mended on the first 200 pairs (research/sent/match-first.json), as the register allows once; judged on 200 fresh ones.

const TAG = "[#$][\\p{L}\\p{N}_.]+", HEAD = 200;
const RUN_FIRST = new RegExp(`^(?:\\s*${TAG}[\\s,|·-]*){2,}`, "u"), RUN_ANY = new RegExp(`(?:#[\\p{L}\\p{N}_]+[\\s,|·-]*){3,}`, "gu"), RUN_LAST = new RegExp(`(?:\\s*#[\\p{L}\\p{N}_]+[\\s,|·-]*){2,}$`, "u"), ONE_LAST = /([.!?…:;)\]"”»])\s*#[\p{L}\p{N}_]+\s*$/u;
/** The part of a post its writer put into words: rows of tags are labels, not sentences, and only the start is read. */
export function sentencePart(words: string): string {
  const cash = (words.match(/\$[A-Z]{1,5}(?:\.[A-Z])?\b/g) ?? []).join(" ");
  const s = words.replace(RUN_ANY, " . ").replace(RUN_LAST, " ").replace(ONE_LAST, "$1").replace(RUN_FIRST, (m) => (/\$/.test(m) ? m : " ")).replace(/\s+/g, " ").trim().slice(0, HEAD);
  return forMatcher(cash && !s.includes("$") ? `${s} ${cash}` : s);
}
/** Listing forms, or every word of a name of two words or more written as a name. A lone word counts only from KNOWN. */
const GENERIC = /^(?:natural gas|quantum computing|general electric cars?|new york|first (?:bank|solar) (?:of|panel)|global (?:energy|industrial)|green energy|clean energy|consumer |american (?:airlines? flight)|real (?:brands?|estate)|public storage unit|the )/i;
function namedInPost(matched: string): boolean {
  const m = matched.replace(/['’]s$/, "");
  if (/^\$|^\(|:/.test(m)) return true;
  const w = m.split(/\s+/);
  return w.length >= 2 && !GENERIC.test(m) && w.every((x) => /^[A-Z0-9&]/.test(x) || /^(?:of|and|the|for|de)$/.test(x)) && w.some((x) => /[a-z]/.test(x));
}
/** "Available on Amazon", "send it by PayPal": the shop or the till, not the company. */
const PLACE = /(?:^|[^\p{L}])(?:on|via|at|en|por|sur|auf|bei|su|chez|per|using|through|in the|sul|op|na|em)\s+[#@]?$/iu, SHOPS = new Set(["AMZN", "GOOGL", "PYPL", "META", "SPOT", "NFLX", "WMT", "EBAY", "ETSY", "AAPL"]);
const BEGGING = /\b(?:donat\w+|mutual ?aid|venmo|cash ?app|ko-?fi|tip jar|gofundme)\b/i;
/** Of a row of "$" tickers only the first is what the post is about, unless the words name the others. */
const firstCash = (text: string): string | null => /\$([A-Z]{1,5}(?:\.[A-Z])?)\b/.exec(text)?.[1] ?? null;
function onlyPlace(id: string, text: string, matched: string): boolean {
  if (id === "PYPL" && BEGGING.test(text)) return true;
  if (!SHOPS.has(id)) return false;
  const i = text.indexOf(matched);
  return i > 0 && PLACE.test(text.slice(0, i));
}
/** A commodity's name in a post is a market only beside a market's word ("coffee" is mostly a drink). */
const MARKET = /\b(?:prices?|futures?|barrels?|bbl|ounces?|oz|spot|supply|supplies|deficits?|surplus|demand|output|production|exports?|imports?|shipments?|inventor(?:y|ies)|stockpiles?|reserves?|harvests?|crops?|tonnes?|tons?|rall(?:y|ies|ied)|traders?|trading|bull(?:s|ish)?|bear(?:s|ish)?|opec\+?|refiner(?:y|ies)|sanctions?|tariffs?|xau|xag|wti|brent|comex|nymex|markets?|per (?:pound|bushel|gallon))\b|[+-]?\d[\d.,]*\s?%|\$\s?\d/i;
const DIESEL = /\bdiesel\b|heating oil|distillates?/i, GASOLINE = /\bgasoline\b|\bpetrol\b/i;
const GAS = /\bnatural ?gas\b|\bnatgas\b|\blng\b|henry hub/i;
/** Another country's stock market is not the US one the index subject stands for. */
const ELSEWHERE = /\b(?:ngx|nigeria\w*|ibex|nikkei|topix|sensex|nifty|dax|ftse|cac ?40|kospi|hang seng|asx|tsx|jse|euro ?stoxx|stoxx|borsa|bovespa|ibovespa|psx|kse|pakistan\w*|india\w*|japan\w*|chinese|shanghai|european|uk|german|nairobi|kenya\w*|ghana\w*|bangladesh|dhaka|vietnam\w*|saudi|egypt\w*)\b/i;

export type Subject = { subject: string; tone: 1 | 0 | -1; matched: string };
export function subjectsOf(m: Matcher, words: string, lang: string | null): Subject[] {
  const text = sentencePart(words), out = new Map<string, Subject>();
  const tone = (k: SubjectKind): 1 | 0 | -1 => (lang && !lang.startsWith("en") ? 0 : ({ positive: 1, negative: -1, neutral: 0 } as const)[stanceOf(CLASS[k], text).stance]);
  const add = (k: SubjectKind, id: string, matched: string) => { const s = `${k}:${id}`; if (!out.has(s)) out.set(s, { subject: s, tone: tone(k), matched }); };
  for (const r of resolve(m.index, text)) if (r.level === "about") { if (m.coins.has(r.entity)) { if (/^[$(]|[A-Z]/.test(r.matched)) add("coin", r.entity, r.matched); } else if (namedInPost(r.matched) && !(r.matched.startsWith("$") && firstCash(text) !== r.matched.slice(1)) && !onlyPlace(r.entity, text, r.matched)) add("stock", r.entity, r.matched); }
  for (const k of m.known) if (text.includes(k.word)) { const l = relevanceOf(text, null, k.profile); if (l.level === "about" && !onlyPlace(k.id, text, l.matched ?? k.word)) add("stock", k.id, l.matched ?? k.word); }
  for (const r of m.macro) {
    const l = relevanceOf(text, null, r.profile);
    if (l.level !== "about" || (r.kind === "commodity" && !MARKET.test(text)) || (r.id === "NG=F" && !GAS.test(text)) || (r.id === "HO=F" && !DIESEL.test(text)) || (r.id === "RB=F" && !GASOLINE.test(text)) || (r.kind === "index" && ELSEWHERE.test(text))) continue;
    add(r.kind, r.id, l.matched ?? "");
  }
  return out.size > SUBJECTS_MAX ? [] : [...out.values()];
}
