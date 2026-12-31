// lag1 (register 2026-12-31-lag1-laggard-lists-companies-only): who can be on a live likely-laggard list. Companies'
// shares only; every other listing is left out and counted by kind, and one whose kind is not known is left out too.
// Pure: the store read is in laggard-companies.server.ts.
import { blankCheckName } from "../sig12/hand.ts";

export const POOL_ID = "2026-12-31-lag1-laggard-lists-companies-only";
/** The daily list of US securities may be this many days older than the list day. */
export const MAX_LIST_AGE_DAYS = 5;
/** Fewer stocks and depositary shares than this on the list day: the list of securities is not whole. */
export const MIN_MASTER = 3000;
/** The industry code or revenue must be known for at least this share of the listed stocks. */
export const MIN_KNOWN = 0.5;

/** Why a listing is out; "company" is in. The last four are the ways a kind is not known. */
export type Kind =
  | "company" | "fund" | "note" | "preferred" | "warrant" | "unit" | "right" | "closed-end fund" | "blank check" | "trust" | "debt paper"
  | "no industry code" | "not on the list of securities" | "unknown mark" | "nothing known";

/** What the stores hold of one listing. `code`: the SEC's industry code; `read`: its SEC filing list was read (with or without a code). */
export type Known = { mark: string; name: string; code: string | null; read: boolean; revenue: boolean };

const BY_MARK: Record<string, Kind> = { f: "fund", n: "note", p: "preferred", w: "warrant", u: "unit", r: "right" };
const BY_TAIL: Record<string, Kind> = { W: "warrant", R: "right", U: "unit", P: "preferred", O: "preferred", N: "preferred", M: "preferred" };
const BY_CODE: Record<string, Kind> = { "6722": "fund", "6726": "closed-end fund", "6221": "fund", "6189": "debt paper", "6770": "blank check" };
const FUND_NAME = /\b(closed[- ]end|fund|etf|etn|bdc|business development compan(y|ies))\b/i;
const TRUST_NAME = /\broyal(i)?ty trust\b|\btrust units of beneficial interest\b/i;
const PAPER_NAME = /\d ?%|\bcorts\b|\bbacked tr(ust)?\b|\bcapital trust [ivx]+\b|\bseries [a-z] corporate$/i;

/** The spelling two stores can be compared by (BRK.B and BRK-B are one listing). */
export const keyOf = (symbol: string): string => String(symbol ?? "").trim().toUpperCase().replace(/\./g, "-");

/** What kind of listing it is, by the entry's rule; nothing known of it is never a company. */
export function kindOfListing(symbol: string, k: Known | undefined): Kind {
  if (!k) return "not on the list of securities";
  if (BY_MARK[k.mark]) return BY_MARK[k.mark];
  if (k.mark !== "s" && k.mark !== "a") return "unknown mark";
  const s = keyOf(symbol);
  if (/^[A-Z]{5}$/.test(s) && BY_TAIL[s[4]]) return BY_TAIL[s[4]];
  if (/\bcontingent value rights?\b/i.test(k.name)) return "right";
  if (PAPER_NAME.test(k.name)) return "debt paper";
  if (FUND_NAME.test(k.name)) return "closed-end fund";
  if (blankCheckName(k.name)) return "blank check";
  if (TRUST_NAME.test(k.name)) return "trust";
  if (k.code) return BY_CODE[k.code] ?? ((k.code === "6792" || k.code === "6795") && /\btrust\b/i.test(k.name) ? "trust" : "company");
  if (k.read) return "no industry code";
  return k.revenue ? "company" : "nothing known";
}

export type Master = { /** The day the list of securities was last built. */ builtOn: string | null; /** Stocks and depositary shares it held on the list day. */ stocks: number; known: ReadonlyMap<string, Known> };
export type Pool = { companies: string[]; left: Partial<Record<Kind, string[]>>; /** Of the stocks with enough history and trading, how many have a code or revenue. */ stocks: number; stocksKnown: number; /** Why no list can be made, or null. */ why: string | null };

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** The companies among a list day's candidates (enough history and trading), or in words why the source is not sound. */
export function companiesOnly(day: string, candidates: readonly string[], m: Master, minNames: number): Pool {
  const out: Pool = { companies: [], left: {}, stocks: 0, stocksKnown: 0, why: null };
  for (const s of candidates) {
    const k = m.known.get(keyOf(s)), kind = kindOfListing(s, k);
    if (k?.mark === "s" || k?.mark === "a") {
      out.stocks++;
      if (k.code || k.read || k.revenue) out.stocksKnown++;
    }
    if (kind === "company") out.companies.push(s);
    else (out.left[kind] ??= []).push(s);
  }
  if (!m.builtOn) out.why = "our list of US securities could not be read";
  else if (days(m.builtOn, day) > MAX_LIST_AGE_DAYS) out.why = `our list of US securities was last built on ${m.builtOn}, more than ${MAX_LIST_AGE_DAYS} days before`;
  else if (m.stocks < MIN_MASTER) out.why = `our list of US securities holds only ${m.stocks} stocks for that day (at least ${MIN_MASTER} needed)`;
  else if (out.stocksKnown < out.stocks * MIN_KNOWN) out.why = `what kind of company it is is known for only ${out.stocksKnown} of ${out.stocks} stocks`;
  else if (candidates.length >= minNames && out.companies.length < minNames) out.why = `only ${out.companies.length} of ${candidates.length} names are known to be companies (at least ${minNames} needed)`;
  return out;
}

/** The counts by kind, most first. */
export const countsOf = (left: Pool["left"]): Partial<Record<Kind, number>> => Object.fromEntries(Object.entries(left).map(([k, v]) => [k, v!.length] as const).sort((a, b) => b[1] - a[1])) as Partial<Record<Kind, number>>;
