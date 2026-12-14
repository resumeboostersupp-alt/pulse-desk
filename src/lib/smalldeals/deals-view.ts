// Small-company deals: what the tab, the drawer and the company block show (smalldeals stage C, 2026-12-13). Pure.
//
// One stored row (small_deals, written by the "small deals" step) becomes one DealRow: the deal's kind, its numbers,
// its perks and cons as the reader wrote them, and every term with the sentence it was read from. The lists are
// sorted only by date, size and dilution: no "best deal" order exists until a registered test passes (brief). Every
// card's trust line is "Not tested yet", and any operating gain is worded as the company's claim.
import { trustFor, type Trust } from "../plain/trust.ts";
import type { PlainLine } from "../plain/say.ts";
import { dayShort } from "../plain/dates.ts";
import { BAND, BAND_WORDS } from "./band.ts";
import { financingHouse, type DealClass } from "./classify.ts";
import { filingPageUrl } from "./edgar.ts";
import { countIsBefore, type Line } from "./perks.ts";

export { BAND_WORDS };

/** The page's own reason for "Not tested yet". */
export const DEAL_TRUST_RECORD = "No test here yet says whether deals like this are followed by a rise or a fall.";
export const CLAIM_WORDS = "Any gain to the business is the company's claim. It is not tested.";

export function dealTrust(): Trust {
  return trustFor("untested", { what: "", record: DEAL_TRUST_RECORD });
}

/** The four lists (smalldeals-2): strategic investments; partnerships and new markets; financing; insiders and the rest. */
export type DealList = "strategic" | "partnership" | "financing" | "other";
export const listOf = (cls: DealClass): DealList => (cls === "strategic" ? "strategic" : cls === "commercial" ? "partnership" : cls === "financing" ? "financing" : "other");

export const CLASS_WORDS: Record<DealClass, string> = {
  strategic: "Strategic investment",
  commercial: "Partnership / new market",
  financing: "Financing, not strategic",
  insider: "Insider or large holder",
  other: "Other filing",
};

export type FormKind = "8-K" | "6-K" | "D" | "13D";
export const formKind = (form: string): FormKind | null => {
  const f = form.toUpperCase().replace(/\/A$/, "");
  return f === "8-K" ? "8-K" : f === "6-K" ? "6-K" : f === "D" ? "D" : /13D$/.test(f) ? "13D" : null;
};
export const FORM_WORDS: Record<FormKind, string> = {
  "8-K": "an 8-K (a US company's news filing)",
  "6-K": "a 6-K (a foreign company's news filing)",
  D: "a Form D (a private sale of shares)",
  "13D": "a Schedule 13D (a holder of 5% or more)",
};

/** Labels for the terms the reader looks for, in the drawer's order. */
export const TERM_LABELS: ReadonlyArray<[string, string]> = [
  ["counterparty", "Buyer or partner"],
  ["gross", "Money in"],
  ["shares", "New shares"],
  ["price", "Price a share"],
  ["premiumStated", "Premium stated"],
  ["warrants", "Warrants"],
  ["strike", "Warrant price"],
  ["prefunded", "Pre-funded warrants"],
  ["convertible", "Convertible"],
  ["preferred", "Preferred shares"],
  ["discountToMarket", "Priced off the market"],
  ["ratchet", "Price reset"],
  ["equityLine", "Equity line"],
  ["registeredDirect", "Registered direct"],
  ["atm", "At-the-market sales"],
  ["inducement", "Warrant inducement"],
  ["placementAgent", "Placement agent"],
  ["lockup", "Lock-up"],
  ["boardSeat", "Board seat"],
  ["commercial", "Partnership agreement"],
  ["exclusivity", "Exclusivity"],
  ["controlTerms", "Control terms"],
  ["relatedParty", "Related party"],
  ["strategicWords", "Strategic wording"],
  ["newMarket", "New market (company's words)"],
];

export type TermShown = { key: string; label: string; value: string; quote: string };

export type DealRow = {
  /** The deal phrase that found the filing, when the keyword search found it (owneryes 2026-12-14); null otherwise. */
  phrase?: string | null;
  accession: string;
  symbol: string;
  cik: string;
  form: string;
  kind: FormKind | null;
  filed: string;
  items: string[];
  cls: DealClass;
  list: DealList;
  confidence: "firm" | "possible";
  reasons: string[];
  counterparty: string | null;
  /** The partner's own ticker, when it is a listed company the site knows. */
  partnerSymbol: string | null;
  /** The financing house the buyer matches (owner 2026-12-13: the page may name one as "financing house"). */
  house: string | null;
  /** The financing house that placed or brokered the sale (a placement agent, a Form D sales recipient). */
  agentHouse: string | null;
  /** Money in: stated in the paper, or for a Form D the amount sold so far. */
  size: number | null;
  sizeFrom: "paper" | "Form D, sold so far" | null;
  /** dataaudit6 G12: the paper's figure is a ceiling ("up to"), not money received. */
  sizeUpTo?: boolean;
  dilution: number | null;
  dilutionWithWarrants: number | null;
  vsMarket: number | null;
  runwayAdded: number | null;
  priorClose: number | null;
  priorCloseDay: string | null;
  sector: string | null;
  benchmark: string;
  perks: Line[];
  cons: Line[];
  notStated: string[];
  claim: string | null;
  /** The new market, region or buyer in the company's own words, when the filing names one. */
  newMarket: string | null;
  terms: TermShown[];
  docs: string[];
  url: string | null;
  firstSeen: string | null;
};

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const num = (x: unknown): number | null => (fin(x) ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) ? Number(x) : null);
const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);
const obj = (x: unknown): Record<string, unknown> => {
  const v = typeof x === "string" ? (() => { try { return JSON.parse(x); } catch { return null; } })() : x;
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
};
const arr = (x: unknown): unknown[] => {
  const v = typeof x === "string" ? (() => { try { return JSON.parse(x); } catch { return null; } })() : x;
  return Array.isArray(v) ? v : [];
};
const day = (x: unknown): string | null => {
  if (x instanceof Date) return Number.isFinite(x.getTime()) ? x.toISOString().slice(0, 10) : null;
  const s = str(x);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};
const CLASSES: readonly DealClass[] = ["strategic", "financing", "insider", "commercial", "other"];

export const usdWords = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)} billion` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)} million` : x >= 1e3 ? `$${Math.round(x / 1e3)} thousand` : `$${Math.round(x)}`);
export const pctWords = (x: number) => `${Math.round(x * 1000) / 10}%`;

function termValue(key: string, v: unknown): string {
  if (v === true) return "yes";
  if (key === "gross") return fin(v) ? usdWords(v) : String(v);
  if (key === "price" || key === "strike") return fin(v) ? `$${v}` : String(v);
  if (key === "shares" || key === "warrants") return fin(v) ? Math.round(v).toLocaleString("en-US") : String(v);
  if (key === "discountToMarket") return fin(v) ? `${Math.round(v * 100)}% of a market price` : String(v);
  if (key === "premiumStated") return fin(v) ? pctWords(v) : String(v);
  return String(v);
}

const lines = (x: unknown): Line[] =>
  arr(x).flatMap((l) => {
    const o = obj(l);
    const text = str(o.text);
    return text ? [{ key: str(o.key) ?? text, text, source: (str(o.source) ?? "paper") as Line["source"], ...(str(o.quote) ? { quote: str(o.quote)! } : {}) }] : [];
  });

/** One stored small_deals row, as the database hands it back, made safe to show. Unknown shapes become nulls. */
export function rowFromDb(r: Record<string, unknown>): DealRow | null {
  const accession = str(r.accession);
  const symbol = str(r.symbol);
  const filed = day(r.filed);
  const cls = str(r.cls) as DealClass | null;
  if (!accession || !symbol || !filed || !cls || !CLASSES.includes(cls)) return null;
  const cik = str(r.cik) ?? "";
  const form = str(r.form) ?? "";
  const numbers = obj(r.numbers);
  const termsAll = obj(r.terms);
  const t = obj(termsAll.terms);
  const formD = obj(termsAll.formD);
  const counterparty = str(r.counterparty);
  const terms: TermShown[] = [];
  for (const [key, label] of TERM_LABELS) {
    const term = obj(t[key]);
    if (!("value" in term)) continue;
    terms.push({ key, label, value: termValue(key, term.value), quote: str(term.quote) ?? "" });
  }
  const stated = num(numbers.gross);
  const sold = num(formD.sold);
  const size = stated ?? (sold && sold > 0 ? sold : null);
  const agent = str(obj(t.placementAgent).value);
  const recipients = arr(formD.salesRecipients).map(str).filter((x): x is string => !!x);
  const house = financingHouse(counterparty);
  const agentHouse = financingHouse(agent) ?? recipients.map((x) => financingHouse(x)).find(Boolean) ?? null;
  return {
    accession,
    symbol,
    cik,
    form,
    kind: formKind(form),
    filed,
    items: (str(r.items) ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    cls,
    list: listOf(cls),
    confidence: str(r.confidence) === "firm" ? "firm" : "possible",
    reasons: arr(r.reasons).map(str).filter((x): x is string => !!x),
    counterparty,
    partnerSymbol: str(numbers.partnerSymbol),
    house,
    agentHouse,
    size,
    sizeFrom: stated != null ? "paper" : size != null ? "Form D, sold so far" : null,
    sizeUpTo: stated != null && obj(t.gross).upTo === true,
    // dataaudit6 G11: rows read before the fix kept a dilution measured on a share count dated after the filing.
    dilution: countIsBefore(str(obj(r.company).sharesAsOf), filed) ? num(numbers.dilution) : null,
    dilutionWithWarrants: countIsBefore(str(obj(r.company).sharesAsOf), filed) ? num(numbers.dilutionWithWarrants) : null,
    vsMarket: num(numbers.vsMarket),
    runwayAdded: num(numbers.runwayAdded),
    priorClose: num(r.prior_close),
    priorCloseDay: day(r.prior_close_day),
    sector: str(r.sector),
    benchmark: str(r.benchmark) ?? "IWM",
    perks: lines(numbers.perks),
    cons: lines(numbers.cons).filter((l) => !/^dilution/.test(l.key) || countIsBefore(str(obj(r.company).sharesAsOf), filed)),
    notStated: arr(numbers.notStated).map(str).filter((x): x is string => !!x),
    claim: str(numbers.claim),
    newMarket: str(obj(t.newMarket).value),
    terms,
    docs: arr(r.docs).map(str).filter((x): x is string => !!x),
    url: cik ? filingPageUrl(cik, accession) : null,
    firstSeen: str(r.first_seen),
  };
}

// ---------------------------------------------------------------- filters and sorts

export type PriceBand = "band" | "under1" | "1to5";
export const PRICE_BANDS: ReadonlyArray<[PriceBand, string]> = [
  ["band", BAND_WORDS],
  ["under1", "$0.01 to $1"],
  ["1to5", "$1 to $5"],
];
export type PartnerFilter = "any" | "listed" | "unlisted" | "unnamed";
export type DealFilters = {
  search: string;
  price: PriceBand;
  kind: "" | FormKind;
  /** Money in at least this much (0 = any). */
  sizeMin: number;
  /** New shares at most this share of the shares before (null = any). */
  dilutionMax: number | null;
  partner: PartnerFilter;
  firmOnly: boolean;
};
export const NO_DEAL_FILTERS: DealFilters = Object.freeze({ search: "", price: "band", kind: "", sizeMin: 0, dilutionMax: null, partner: "any", firmOnly: false }) as DealFilters;
export const SIZE_MINS: ReadonlyArray<[number, string]> = [[0, "Any size"], [1e6, "$1 million or more"], [5e6, "$5 million or more"], [25e6, "$25 million or more"]];
export const DILUTION_MAXES: ReadonlyArray<[number | null, string]> = [[null, "Any dilution"], [0.1, "New shares up to 10%"], [0.25, "Up to 25%"], [0.5, "Up to 50%"]];

export function passesDeal(r: DealRow, f: DealFilters): boolean {
  const q = f.search.trim().toUpperCase();
  if (q && !r.symbol.toUpperCase().includes(q) && !(r.counterparty ?? "").toUpperCase().includes(q)) return false;
  if (f.price !== "band") {
    // A deal with no stored close before it cannot be placed in a narrower band, so it is left out of one.
    if (r.priorClose == null) return false;
    if (f.price === "under1" && !(r.priorClose >= BAND.min && r.priorClose < 1)) return false;
    if (f.price === "1to5" && !(r.priorClose >= 1 && r.priorClose <= BAND.max)) return false;
  }
  if (f.kind && r.kind !== f.kind) return false;
  if (f.sizeMin > 0 && !(r.size != null && r.size >= f.sizeMin)) return false;
  if (f.dilutionMax != null && !(r.dilution != null && r.dilution <= f.dilutionMax)) return false;
  if (f.partner === "listed" && !r.partnerSymbol) return false;
  if (f.partner === "unlisted" && (!r.counterparty || r.partnerSymbol)) return false;
  if (f.partner === "unnamed" && r.counterparty) return false;
  if (f.firmOnly && r.confidence !== "firm") return false;
  return true;
}

/** The only orders the lists offer (brief: no ranking until a registered test passes). */
export type DealSort = "date" | "size" | "dilution";
export const DEAL_SORTS: ReadonlyArray<[DealSort, string]> = [["date", "Newest first"], ["size", "Largest money in"], ["dilution", "Most new shares"]];

/** Sorted copy, largest or newest first; rows without the figure last, then newest first. */
export function sortDeals(rows: readonly DealRow[], by: DealSort, dir: "desc" | "asc" = "desc"): DealRow[] {
  const v = (r: DealRow): number | null => (by === "date" ? Date.parse(`${r.filed}T00:00:00Z`) : by === "size" ? r.size : r.dilution);
  const sign = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = v(a);
    const y = v(b);
    if (x == null && y == null) return b.filed.localeCompare(a.filed) || a.accession.localeCompare(b.accession);
    if (x == null) return 1;
    if (y == null) return -1;
    return sign * (x - y) || b.filed.localeCompare(a.filed) || a.accession.localeCompare(b.accession);
  });
}

// ---------------------------------------------------------------- the plain line

const who = (r: DealRow) =>
  (r.counterparty ? `${r.counterparty}${r.partnerSymbol ? ` (${r.partnerSymbol})` : ""}${r.house ? ", a financing house" : ""}` : "a buyer the filing does not name") +
  (r.agentHouse && r.agentHouse !== r.house ? `, through ${r.agentHouse}, a financing house` : "");

/**
 * dataaudit7 A2: which close the deal price is compared with. The stored close can be several sessions before the
 * filing (a thin stock that did not trade), so its price and day are on the card, and a gap of more than four calendar
 * days is said in days. No day stored: the price alone.
 */
function closeBeforeWords(r: DealRow, nowMs?: number): string {
  if (r.priorClose == null || !Number.isFinite(r.priorClose)) return "";
  const price = `$${r.priorClose}`;
  if (!r.priorCloseDay) return ` (${price})`;
  const day = dayShort(r.priorCloseDay, nowMs) ?? r.priorCloseDay;
  const gap = Math.round((Date.parse(`${r.filed.slice(0, 10)}T00:00:00Z`) - Date.parse(`${r.priorCloseDay.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  return ` (${price} on ${day}${Number.isFinite(gap) && gap > 4 ? `, ${gap} days before the filing` : ""})`;
}

/** The card's three-part line: what it says, what it means, how much to trust it. */
export function plainDeal(r: DealRow, nowMs?: number): PlainLine {
  const when = dayShort(r.filed, nowMs) ?? r.filed;
  const money = r.size != null ? `${r.sizeUpTo ? "up to " : ""}${usdWords(r.size)}` : null;
  const says =
    r.cls === "strategic" ? `${r.symbol} said on ${when} that ${who(r)} will invest${money ? ` ${money}` : ""} in it.`
    : r.cls === "commercial" ? `${r.symbol} said on ${when} that it signed a partnership${r.counterparty ? ` with ${who(r)}` : ""}${r.newMarket ? `: "${r.newMarket}"` : ""}.`
    : r.cls === "financing" ? `${r.symbol} said on ${when} that it is raising${money ? ` ${money}` : " money"} from ${who(r)}.`
    : r.cls === "insider" ? `${who(r)} reported on ${when} that it holds 5% or more of ${r.symbol}.`
    : `${r.symbol} filed a sale of shares or a stake report on ${when}.`;
  const parts: string[] = [];
  if (r.dilution != null) parts.push(`New shares add ${pctWords(r.dilution)} to the shares there were before.`);
  if (r.vsMarket != null) parts.push(`The price is ${pctWords(Math.abs(r.vsMarket))} ${r.vsMarket >= 0 ? "above" : "below"} the last close before the news${closeBeforeWords(r, nowMs)}.`);
  parts.push(`The filing shows ${r.perks.length} ${r.perks.length === 1 ? "plus" : "pluses"} and ${r.cons.length} ${r.cons.length === 1 ? "minus" : "minuses"} for the company.`);
  if (r.claim) parts.push(CLAIM_WORDS);
  if (r.confidence === "possible") parts.push("The kind of deal is a best reading of the filing, not certain.");
  return { says, means: parts.join(" "), scale: null, scaleLabel: null, trust: dealTrust() };
}

// ---------------------------------------------------------------- the page's empty state and counts

/** What the reader has done so far, from its own state and the store (smalldeals-2: the page says the truth). */
export type DealsStatus = {
  mainOn: boolean;
  sampleOn: boolean;
  /** When the SEC last turned a request down, and when the site's one-day pause on every SEC reader lifts. */
  pausedAt: string | null;
  pauseLifts: string | null;
  firstRunAt: string | null;
  lastRunAt: string | null;
  lastNote: string | null;
  /** Filings read: kept as deals, and checked but not kept. */
  stored: number;
  checked: number;
  /** Band companies whose filing list is stored, of all band companies. */
  listsRead: number;
  band: number;
  /** The oldest filing day read so far, and where the year's backfill stops. */
  oldest: string | null;
  since: string;
  queued: number;
};

const at = (iso: string | null) => (iso ? `${iso.slice(0, 16).replace("T", " ")} UTC` : null);

/** The page's status lines: what is on, the SEC pause and when it lifts, when it read, how far the backfill has got. */
export function statusWords(s: DealsStatus): { title: string; lines: string[] } {
  const lines: string[] = [];
  lines.push(`The deal reader is ${s.mainOn ? "on" : "off"}. The labelling sample is ${s.sampleOn ? "on" : "off"}.`);
  if (s.pauseLifts) lines.push(`The SEC turned one request down at ${at(s.pausedAt)}. Every SEC reader on this site waits until ${at(s.pauseLifts)}, then reading goes on.`);
  lines.push(s.lastRunAt ? `First read ${at(s.firstRunAt)}. Last read ${at(s.lastRunAt)}.` : "The reader has not run yet.");
  lines.push(`${s.checked + s.stored} filings checked so far. ${s.stored} kept as deals.`);
  lines.push(`Filing lists are stored for ${s.listsRead} of ${s.band} companies in the price band.`);
  lines.push(s.oldest ? `The backfill has read back to ${s.oldest}. It goes back to ${s.since}.` : `The backfill will read back to ${s.since}, newest first.`);
  const title = s.stored > 0 ? "Where the reader is" : s.pauseLifts ? "No deals yet: SEC reads are paused for a day" : !s.mainOn ? "No deals yet: the reader is off" : "No deals yet: the reader is still working back through the year";
  return { title, lines };
}

/** The company page's one-line summary of its stored deals. */
export function companyLine(rows: readonly DealRow[]): string | null {
  if (!rows.length) return null;
  const n = (l: DealList) => rows.filter((r) => r.list === l).length;
  const parts = [n("strategic") && `${n("strategic")} strategic`, n("partnership") && `${n("partnership")} partnership`, n("financing") && `${n("financing")} financing`, n("other") && `${n("other")} other`].filter(Boolean);
  const newest = rows.reduce((a, b) => (b.filed > a ? b.filed : a), rows[0].filed);
  return `${rows.length} ${rows.length === 1 ? "deal" : "deals"} on file (${parts.join(", ")}), newest filed ${dayShort(newest) ?? newest}.`;
}

// ---------------------------------------------------------------- empty sections and the company block (smalldeals-4)

const LIST_NOUN: Record<DealList, string> = { strategic: "strategic deal", partnership: "partnership or new-market agreement", financing: "financing deal", other: "insider or other filing" };

/**
 * Why a list has no row (tabs3 leftover, 2026-12-14: the page kept the heading of an empty list and says why, instead of
 * dropping it). `shown` is the list's rows before filters; filtered lists keep their own "matches these filters" line.
 */
export function emptyListWhy(list: DealList, s: DealsStatus, rowsInList: number, filtered: boolean): string {
  if (rowsInList > 0 && filtered) return `No ${LIST_NOUN[list]} matches these filters.`;
  const reach = s.oldest ? `The reader has checked ${(s.checked + s.stored).toLocaleString("en-US")} filings back to ${s.oldest}` : "The reader has not checked a filing yet";
  if (s.stored === 0) {
    if (s.pauseLifts) return `Empty for now: no deal is stored yet, because SEC reads are paused until ${at(s.pauseLifts)}. Reading goes on after that.`;
    if (!s.mainOn) return "Empty for now: no deal is stored yet, because the deal reader is off.";
    return `Empty for now: no deal is stored yet. ${reach}; the year's backfill goes back to ${s.since}.`;
  }
  return `No ${LIST_NOUN[list]} among the ${s.stored.toLocaleString("en-US")} deals stored so far. ${reach}${s.pauseLifts ? `; SEC reads are paused until ${at(s.pauseLifts)}` : ""}.`;
}

/** What the company page knows about one company's filings, for its Deals block when no deal is stored. */
export type CompanyDealsState = {
  /** The company's price is in the band ($0.01 to $5) on the newest Under $10 list. */
  inBand: boolean;
  /** Its filing list is stored (sec_filings). */
  listRead: boolean;
  /** Its filings the reader checked and did not keep, and the oldest filing day checked. */
  checked: number;
  oldest: string | null;
  status: Pick<DealsStatus, "mainOn" | "pauseLifts" | "since">;
};

/** The block's sentence when a band company has no stored deal; null outside the band (the block stays away). */
export function companyEmptyWhy(c: CompanyDealsState): string | null {
  if (!c.inBand) return null;
  if (c.checked > 0) return `No deal on file: the reader checked ${c.checked} of its filings${c.oldest ? ` back to ${c.oldest}` : ""} and none was a share sale, a stake or a partnership.`;
  if (c.status.pauseLifts) return `No deal on file yet: SEC reads are paused until ${at(c.status.pauseLifts)}, and this company's filings have not been read.`;
  if (!c.status.mainOn) return "No deal on file yet: the deal reader is off, and this company's filings have not been read.";
  return c.listRead ? `No deal on file yet: its filing list is stored and the reader is working back to ${c.status.since}.` : `No deal on file yet: the reader has not reached this company's filing list.`;
}

// ---------------------------------------------------------------- keyword leads (owneryes, owner 2026-12-14)

export type LeadCounts = { keywordHits: number; keywordCompanies: number; newsHits: number; filingsConfirmed: number; waitingForReader: number };

/** The tab's counts line for the deal phrases: keyword hits, news hits, filings confirmed. */
export function leadCountsLine(c: LeadCounts): string {
  const f = (n: number) => n.toLocaleString("en-US");
  return `Keyword hits: ${f(c.keywordHits)} filing${c.keywordHits === 1 ? "" : "s"} at ${f(c.keywordCompanies)} compan${c.keywordCompanies === 1 ? "y" : "ies"}. News hits: ${f(c.newsHits)}. Filings confirmed as deals: ${f(c.filingsConfirmed)}.`;
}

/** Where a news row came from, in words: a company's own newsroom, or the news feed's id. */
export function leadSourceWords(source: string): string {
  const m = /^newsroom:(.+)$/.exec(source);
  return m ? `the company's own newsroom (${m[1]})` : source;
}
