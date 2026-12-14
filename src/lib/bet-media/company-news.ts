// Company news the site already keeps, for company questions on the bets boards (betsmedia4 stage B).
//
// The stock pages store each company's Yahoo company-feed headlines in kv ("sentiment-news:<SYM>",
// "cheap-growth-news:<SYM>", "explosive-news:<SYM>": title, link and time, at most 20 a key, overwritten in place). A
// bets question that names a listed company ("Broadcom revenue in Q1 2027", "Jensen out as NVIDIA CEO?") reads those
// headlines too: nothing new is fetched, nothing new is stored. The matcher (relevance.ts) still decides what is
// about the question; this file only names which stored keys to read. Pure: no database, no network.
import { EVERY_US_LISTING } from "../every-stock-data.ts";
import type { Profile } from "./relevance.ts";

/** Words a listing name carries that are not the company's name. */
const SUFFIX = /\b(the|inc|incorporated|corp|corporation|co|company|companies|holdings?|group|ltd|limited|plc|sa|s a|nv|n v|ag|se|lp|llc|class [a-z]|common stock|ordinary shares?|american depositary shares?|ads|depositary shares?|sponsored|new|international)\b/g;
export const coreName = (s: string): string =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.,'’()]/g, " ")
    .replace(SUFFIX, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

type Index = { core: Map<string, string | null>; first: Map<string, string | null> };
let INDEX: Index | null = null;
function index(): Index {
  if (INDEX) return INDEX;
  const core = new Map<string, string | null>();
  const first = new Map<string, string | null>();
  // Operating companies and their foreign shares only: a fund named after a company is not that company.
  for (const [sym, name, , type] of EVERY_US_LISTING) {
    if (type !== "s" && type !== "a") continue;
    const c = coreName(name);
    if (c.length < 3) continue;
    core.set(c, core.has(c) && core.get(c) !== sym ? null : sym);
    const w = c.split(" ")[0];
    if (w.length >= 4) first.set(w, first.has(w) && first.get(w) !== sym ? null : sym);
  }
  INDEX = { core, first };
  return INDEX;
}

/** First words that name a place, a person or an idea before a company ("Illinois", "State", "Trump"). */
const NOT_FIRST = new Set(["alabama","alaska","arizona","arkansas","california","colorado","connecticut","delaware","florida","georgia","hawaii","idaho","illinois","indiana","iowa","kansas","kentucky","louisiana","maine","maryland","massachusetts","michigan","minnesota","mississippi","missouri","montana","nebraska","nevada","hampshire","jersey","mexico","york","carolina","dakota","ohio","oklahoma","oregon","pennsylvania","rhode","tennessee","texas","utah","vermont","virginia","washington","wisconsin","wyoming","america","american","united","national","state","states","first","general","global","federal","china","japan","india","europe","trump","biden","musk","world","new","next","great"]);

/** Profile kinds a company's own news can answer; the rest (games, races, weather, prices of coins) never read it. */
const KINDS = new Set(["company-results", "stock-price", "departure", "appointment", "generic"]);
const NOT_SUBJECTS = new Set(["Sports", "Politics", "Weather", "Crypto", "Culture"]);

/**
 * The listed companies an event names, by ticker: a title name whose whole name is one listing's name ("Broadcom" →
 * AVGO), else whose first word is one listing's first word and no other's ("Cisco" → CSCO). At most three.
 */
export function companiesOf(p: Profile, subject: string): string[] {
  if (!KINDS.has(p.kind) || NOT_SUBJECTS.has(subject)) return [];
  const { core, first } = index();
  const out: string[] = [];
  for (const x of p.entities) {
    if (x.from !== "title" || x.kind === "party" || x.kind === "asset") continue;
    const c = coreName(x.name);
    if (c.length < 3) continue;
    const sym = core.get(c) ?? (c.includes(" ") || NOT_FIRST.has(c) ? null : (first.get(c) ?? null));
    if (sym && !out.includes(sym)) out.push(sym);
    if (out.length >= 3) break;
  }
  return out;
}

export const COMPANY_NEWS_PREFIXES = ["sentiment-news:", "cheap-growth-news:", "explosive-news:"] as const;
/** Headlines older than this are not read (the card's longest window is 30 days). */
export const COMPANY_NEWS_DAYS = 30;
