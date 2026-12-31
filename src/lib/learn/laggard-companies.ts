// lag1 (register 2026-12-31-lag1-laggard-lists-companies-only): who can be on a live likely-laggard list. Companies'
// shares only; every other listing is left out and counted by kind, and one whose kind is not known is left out too.
// lag2 (register 2026-12-31-lag2-laggard-lists-second-proof-of-a-company): where no SEC code is kept, revenue or the
// industry label of the site's own stock lists proves a company, except a label that funds carry too.
// Pure: the store read is in laggard-companies.server.ts.
import { blankCheckName } from "../sig12/hand.ts";

export const POOL_ID = "2026-12-31-lag1-laggard-lists-companies-only";
export const PROOF_ID = "2026-12-31-lag2-laggard-lists-second-proof-of-a-company";
/** The daily list of US securities may be this many days older than the list day. */
export const MAX_LIST_AGE_DAYS = 5;
/** Fewer stocks and depositary shares than this on the list day: the list of securities is not whole. */
export const MIN_MASTER = 3000;
/** The industry code, revenue or industry label must be known for at least this share of the listed stocks. */
export const MIN_KNOWN = 0.5;

/** Why a listing is out; "company" is in. The last four are the ways a kind is not known. */
export type Kind =
  | "company" | "fund" | "note" | "preferred" | "warrant" | "unit" | "right" | "closed-end fund" | "blank check" | "trust" | "debt paper"
  | "no industry code" | "not on the list of securities" | "unknown mark" | "nothing known";

/** How a company was known to be one. */
export type Proof = "SEC code" | "revenue" | "industry";

/**
 * What the stores hold of one listing. `code`: the SEC's industry code; `read`: its SEC filing list was read (with or
 * without a code); `industry`: the site's stock lists' label; `unit`: a unit is listed under the same name. `cik` and
 * `figures` (a kept copy of its SEC figures) only say in the counts why nothing is known.
 */
export type Known = { mark: string; name: string; code: string | null; read: boolean; revenue: boolean; industry?: string | null; unit?: boolean; cik?: boolean; figures?: boolean };

const BY_MARK: Record<string, Kind> = { f: "fund", n: "note", p: "preferred", w: "warrant", u: "unit", r: "right" };
const BY_TAIL: Record<string, Kind> = { W: "warrant", R: "right", U: "unit", P: "preferred", O: "preferred", N: "preferred", M: "preferred" };
const BY_CODE: Record<string, Kind> = { "6722": "fund", "6726": "closed-end fund", "6221": "fund", "6189": "debt paper", "6770": "blank check" };
const FUND_NAME = /\b(closed[- ]end|fund|etf|etn|bdc|business development compan(y|ies))\b/i;
const TRUST_NAME = /\broyal(i)?ty trust\b|\btrust units of beneficial interest\b/i;
/** Labels that mean a fund, a trust or a blank check. */
const labelKind = (label: string): Kind | null => (/blank check/i.test(label) ? "blank check" : /\bfunds?\b/i.test(label) ? "fund" : /\btrusts?\b/i.test(label) && !/real estate investment trust/i.test(label) ? "trust" : null);
/** Labels under which the site's lists also hold closed-end funds or lenders set up as funds: they prove nothing. */
const MIXED = new Set(["Finance: Consumer Services", "Finance Companies", "Finance/Investors Services", "Diversified Financial Services", "Investment Managers", "Investment Bankers/Brokers/Service", "Textiles", "Other Consumer Services"]);
const PAPER_NAME = /\d ?%|\bcorts\b|\bbacked tr(ust)?\b|\bcapital trust [ivx]+\b|\bseries [a-z] corporate$/i;

/** The spelling two stores can be compared by (BRK.B and BRK-B are one listing). */
export const keyOf = (symbol: string): string => String(symbol ?? "").trim().toUpperCase().replace(/\./g, "-");

/** What kind of listing it is, by the entries' rule; nothing known of it is never a company. */
export const kindOfListing = (symbol: string, k: Known | undefined): Kind => judged(symbol, k)[0];

/** The kind, and for a company what proved it. */
export function judged(symbol: string, k: Known | undefined): [kind: Kind, by?: Proof] {
  const out = excluded(symbol, k);
  if (out || !k) return [out ?? "nothing known"];
  if (k.code) return ["company", "SEC code"];
  if (k.read) return ["no industry code"];
  const label = (k.industry ?? "").trim(), bad = labelKind(label);
  if (bad) return [bad];
  if (k.revenue) return ["company", "revenue"];
  return label && !MIXED.has(label) && !k.unit ? ["company", "industry"] : ["nothing known"];
}

/** The kinds that stay out whatever else is known: by mark, symbol, name and SEC code. */
function excluded(symbol: string, k: Known | undefined): Kind | null {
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
  if (!k.code) return null;
  return BY_CODE[k.code] ?? ((k.code === "6792" || k.code === "6795") && /\btrust\b/i.test(k.name) ? "trust" : null);
}

export type Master = { /** The day the list of securities was last built. */ builtOn: string | null; /** Stocks and depositary shares it held on the list day. */ stocks: number; known: ReadonlyMap<string, Known> };
export type Pool = { companies: string[]; /** How each company came in. */ by: Record<Proof, string[]>; left: Partial<Record<Kind, string[]>>; /** Of the stocks with enough history and trading, how many have a code, revenue or a label. */ stocks: number; stocksKnown: number; /** Why no list can be made, or null. */ why: string | null };

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** The companies among a list day's candidates (enough history and trading), or in words why the source is not sound. */
export function companiesOnly(day: string, candidates: readonly string[], m: Master, minNames: number): Pool {
  const out: Pool = { companies: [], by: { "SEC code": [], revenue: [], industry: [] }, left: {}, stocks: 0, stocksKnown: 0, why: null };
  for (const s of candidates) {
    const k = m.known.get(keyOf(s)), [kind, by] = judged(s, k);
    if (k?.mark === "s" || k?.mark === "a") {
      out.stocks++;
      if (k.code || k.read || k.revenue || k.industry) out.stocksKnown++;
    }
    if (kind === "company") {
      out.companies.push(s);
      if (by) out.by[by].push(s);
    } else (out.left[kind] ??= []).push(s);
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
