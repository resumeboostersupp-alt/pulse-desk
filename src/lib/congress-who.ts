// Politicians' trades, round 3: who chose each trade, and the plain words a row is read in. Pure: no request, no
// database, no locale (every date and number is formatted by hand, so the server and the browser write the same text).
// THE LAW block in congress-trades.ts applies to everything shown from here.
//
// WHO CHOSE THE TRADE. A House Periodic Transaction Report names an owner for every row (blank = the member, SP =
// spouse, JT = joint, DC = dependent child) and may add a description, comments and the account it sits in. Some rows
// say in the filing's own words that someone else picked the trade: "independent professionally managed account",
// "Advisor Discretion Account", "Select UMA" (a unified managed account), "all investment decisions ... are delegated",
// "our broker purchased ... failed to notify me". Those rows are "managed account (member did not choose)". The rule
// only reads what the filing says: an account named after an asset manager with no such words keeps its owner label.
// The patterns were written from the descriptions, comments and account names of every row in the 2022-2026 House
// reports (text only; no price or outcome was looked at), and src/lib/congress-who.test.ts holds real examples.
import { fmtSignedPct } from "../components/ui/format.ts";
import { lookbehindRegex } from "./safe-regex.ts";

export type Who = "own" | "spouse" | "joint" | "child" | "managed";

export const WHO_LABEL: Record<Who, string> = {
  own: "member's own",
  spouse: "spouse",
  joint: "member and spouse (joint)",
  child: "dependent child",
  managed: "managed account (member did not choose)",
};

/** The order a split is shown in. */
export const WHO_ORDER: Who[] = ["own", "spouse", "joint", "child", "managed"];

/** Phrases that say someone other than the member or family picked the trade, each with the reason shown on hover. */
const MANAGED: Array<[RegExp, string]> = [
  [/\b(independent(ly)?\s+)?professional(ly)?\s+managed\b/i, "the filing says the account is professionally managed"],
  [/\bindependently\s+managed\b/i, "the filing says the portfolio is independently managed"],
  [/\bmanaged\s+(account|ira|portfolio|funds?)\b/i, "the filing names a managed account"],
  [/\b(select\s+)?uma\s+account\b|\bunified\s+managed\b/i, "the account is a unified managed account (UMA)"],
  [lookbehindRegex(String.raw`(?<!non[- ])\b(advisor|adviser)[- ]discretion|(?<!non[- ])\bdiscretionary\s+(account|authority|management)|\bfull\s+discretion\b`, "i"), "the account gives the adviser discretion"],
  [/\bportfolio\s+management\b[^>]*\baccount\b/i, "the account is a portfolio-management (discretionary) account"],
  [/\b(advisor|adviser)[- ]driven\b|\bmanager[- ]initiated\b|\b(conducted|executed|made|initiated|planned)\s+by\s+(the\s+|my\s+|our\s+|an?\s+)?(asset|account|portfolio|investment|fund|financial|wealth)\s+(manager|advisor|adviser)s?\b|\baccount\s+manager\s+conducts\b/i, "the filing says a manager or adviser made the trade"],
  [/\bdecisions\b.{0,80}\bdelegated\b|\bno\s+role\s+in\b.{0,60}\bdecisions\b|\bwithout\s+my\s+(input|direction|knowledge)\b|\bdid\s+not\s+control\s+(the\s+)?selections\b/i, "the filing says the member had no say in the decision"],
  [/\b(our|my|the|her|his)\s+(broker|advisor|adviser|financial\s+advisor|investment\s+firm)\s+(purchased|bought|sold)\b|\binvestment\s+firm\s+purchased\b|\bmiscommunication\s+with\s+my\s+financial\s+advisor\b/i, "the filing says a broker or adviser placed the trade"],
];

export type WhoInput = { owner: string; description?: string | null; comments?: string | null; subholdingOf?: string | null };

/** Who chose the trade, from the owner code and the filing's own words; `why` says which words made it "managed". */
export function whoChose(r: WhoInput): { who: Who; why: string | null } {
  const text = [r.description, r.comments, r.subholdingOf].filter(Boolean).join(" ‖ ");
  if (text) for (const [re, why] of MANAGED) if (re.test(text)) return { who: "managed", why };
  const who: Who = r.owner === "spouse" ? "spouse" : r.owner === "joint" ? "joint" : r.owner === "dependent" ? "child" : "own";
  return { who, why: null };
}

/** Self-directed, as register entry 2026-12-07-congress-self-directed-history reads it: the member, spouse or both, not managed. */
export const isSelfDirected = (who: Who) => who === "own" || who === "spouse" || who === "joint";

export type WhoSplit = Record<Who, number>;
export const emptySplit = (): WhoSplit => ({ own: 0, spouse: 0, joint: 0, child: 0, managed: 0 });

/** "member's own 120 · spouse 80 · managed account 12" (zero groups left out); "–" when empty. */
export function splitLine(s: WhoSplit): string {
  const short: Record<Who, string> = { own: "member's own", spouse: "spouse", joint: "joint", child: "child", managed: "managed account" };
  const parts = WHO_ORDER.filter((k) => s[k] > 0).map((k) => `${short[k]} ${fmtInt(s[k])}`);
  return parts.length ? parts.join(" · ") : "–";
}

// ------------------------------------------------------------------ numbers and dates, by hand

/** 1234567 -> "1,234,567". */
export function fmtInt(n: number): string {
  const s = String(Math.round(Math.abs(n)));
  return `${n < 0 ? "-" : ""}${s.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

/** 1428.5 -> "$1,428.50"; under $1 keeps four places. */
export function fmtPrice(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "–";
  const d = Math.abs(n) < 1 ? 4 : 2;
  const [i, f] = Math.abs(n).toFixed(d).split(".");
  return `${n < 0 ? "-" : ""}$${i.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${f}`;
}

/** 0.0412 -> "+4.1%". */
// The shared signed percent (true minus; a change that rounds to zero has no sign: it read "-0.0%").
export const fmtPct = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-02" -> "Nov 2" (or "Nov 2, 2024" when not in `thisYear`); "–" when not a date. */
export function fmtDay(iso: string | null | undefined, thisYear?: number | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return "–";
  const md = `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`;
  return thisYear != null && Number(m[1]) === thisYear ? md : `${md}, ${m[1]}`;
}

/** "$1,000,001 - $5,000,000" -> "$1M–$5M"; "Over $50,000,000" -> "over $50M"; else the text as written. */
export function amountShort(amount: string): string {
  const nums = [...amount.matchAll(/\$\s?([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, "")));
  const k = (n: number) => {
    const r = n % 1000 === 1 ? n - 1 : n;
    return r >= 1_000_000 ? `$${trim(r / 1_000_000)}M` : r >= 1_000 ? `$${trim(r / 1_000)}K` : `$${r}`;
  };
  if (/over/i.test(amount) && nums.length) return `over ${k(nums[0])}`;
  if (nums.length >= 2) return `${k(nums[0])}–${k(nums[1])}`;
  if (nums.length === 1) return k(nums[0]);
  return amount.trim() || "an amount not stated";
}
const trim = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1).replace(/\.0$/, ""));

// ------------------------------------------------------------------ committees

/** Short names for committees whose official names run long, and for past ones no longer in the current list. */
const SHORT: Record<string, string> = {
  HSQJ: "Jan. 6 select subcommittee",
  HSIJ: "Jan. 6 select committee",
  HSZS: "China select committee",
  HSCN: "Climate select committee",
  HSMH: "Modernization select committee",
  HSEF: "Economic Disparity select committee",
  HSVC: "Coronavirus select subcommittee",
  HSFD: "Weaponization select subcommittee",
  HSSY: "Science and Space",
  HSPW: "Transportation",
  HSGO: "Oversight",
  HSED: "Education and Workforce",
  HSHA: "House Administration",
  HLIG: "Intelligence",
  HSSO: "Ethics",
  JCSE: "Helsinki Commission",
  JSEC: "Joint Economic",
  JSLC: "Joint Library",
  JSPR: "Joint Printing",
  JSTX: "Joint Taxation",
};

/** A committee's short name: the list above, else the stored name without "House Committee on the". */
export function committeeShort(code: string, name: string): string {
  if (SHORT[code]) return SHORT[code];
  const n = name.replace(/^(House|Joint)\s+(Permanent\s+)?(Select\s+)?(Committee|Subcommittee)\s+(of Congress\s+)?on\s+(the\s+)?/i, "").replace(/^the\s+/i, "").trim();
  return n.length > 34 ? `${n.slice(0, 32).trim()}…` : n || code;
}

/** "Financial Services, Ways and Means" from full-committee seats; the full names go on hover. */
export function committeesLine(seats: ReadonlyArray<{ code: string; name: string }>): { short: string; full: string } {
  const full = seats.filter((s) => s.code.length === 4);
  return { short: full.map((s) => committeeShort(s.code, s.name)).join(", "), full: full.map((s) => s.name).join("; ") };
}

// ------------------------------------------------------------------ the sentence a row reads as

export type SentenceRow = {
  member: string;
  party: string;
  state: string;
  tx: string;
  amount: string;
  ticker: string | null;
  asset: string;
  assetType: string;
  description: string | null;
  txDate: string | null;
  disclosed: string;
  lagDays: number | null;
};

const VERB: Record<string, string> = { buy: "bought", sell: "sold", "partial sale": "sold part of a holding in", exchange: "exchanged" };

/** What was traded, in words: "NVDA shares", "NVDA call options", "a bond (US Treasury Bill)", "a fund (VOO)". */
export function assetWords(r: Pick<SentenceRow, "ticker" | "asset" | "assetType" | "description">): string {
  const t = r.ticker;
  const name = r.asset.replace(/\s+-\s+(Common Stock|Ordinary Shares|Class [A-Z] Common Stock).*$/i, "").trim();
  if (r.assetType === "option") {
    const kind = /\bput/i.test(`${r.description ?? ""} ${r.asset}`) ? "put options" : /\bcall/i.test(`${r.description ?? ""} ${r.asset}`) ? "call options" : "options";
    return t ? `${t} ${kind}` : `${kind} on ${name}`;
  }
  if (r.assetType === "stock") return t ? `${t} shares` : `shares of ${name}`;
  if (r.assetType === "fund") return t ? `a fund (${t})` : `a fund (${name})`;
  if (r.assetType === "bond") return `a bond (${name})`;
  if (r.assetType === "crypto") return `crypto (${name})`;
  return t ? `${t} (${name})` : name;
}

/** The sentence's parts, so a page can make the member and the stock clickable inside it. */
export function sentenceParts(r: SentenceRow, thisYear: number | null): { who: string; verb: string; amount: string; what: string; rest: string } {
  const on = r.txDate ? ` on ${fmtDay(r.txDate, thisYear)}` : " (trade date not given)";
  const lag = r.lagDays != null && r.lagDays >= 0 ? ` (${r.lagDays} ${r.lagDays === 1 ? "day" : "days"} later${r.lagDays > LEGAL_DAYS ? `, past the ${LEGAL_DAYS}-day limit` : ""})` : "";
  return { who: `${r.member} (${r.party}, ${r.state})`, verb: VERB[r.tx] ?? r.tx, amount: amountShort(r.amount), what: assetWords(r), rest: `${on}; made public ${fmtDay(r.disclosed, thisYear)}${lag}.` };
}

/** "Nancy Pelosi (D, CA) bought $1M–$5M of NVDA call options on Nov 2; made public Dec 1 (29 days later)." */
export function tradeSentence(r: SentenceRow, thisYear: number | null): string {
  const p = sentenceParts(r, thisYear);
  return `${p.who} ${p.verb} ${p.amount} of ${p.what}${p.rest}`;
}

/** "Since made public: +4.1%, 2.0 points better than the S&P 500." — or what is missing, plainly. */
export function sinceLine(change: number | null, vsSpy: number | null): string {
  if (change == null || !Number.isFinite(change)) return "Since made public: no price for it here.";
  const base = `Since made public: ${fmtPct(change)}`;
  if (vsSpy == null || !Number.isFinite(vsSpy)) return `${base} (the S&P 500 comparison is missing).`;
  const pts = Math.abs(vsSpy * 100).toFixed(1);
  return `${base}, ${pts} ${pts === "1.0" ? "point" : "points"} ${vsSpy >= 0 ? "better" : "worse"} than the S&P 500.`;
}

// ------------------------------------------------------------------ lateness

/** The STOCK Act's outer limit: a trade must be reported within 45 days of it (30 from notice, at most 45 from the trade). */
export const LEGAL_DAYS = 45;

/** Days past the 45-day limit (null when not late or not known). The 30-days-from-notice part is not checked. */
export const daysLate = (lagDays: number | null | undefined): number | null => (lagDays != null && lagDays > LEGAL_DAYS ? lagDays - LEGAL_DAYS : null);
