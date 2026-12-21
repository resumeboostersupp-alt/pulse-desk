// US Treasury auction results and announced auctions, from the Treasury's own open data service (Fiscal Data,
// api.fiscaldata.treasury.gov, dataset "Treasury Securities Auctions Data", no key): for each sale of bills, notes
// and bonds, the term, the auction day, the highest yield or rate accepted, how many dollars were bid for each dollar
// sold, the amount offered and sold, and who bought it.
//
// ONE request: the newest 100 rows, only the columns used here (the full row has 114 columns and is four times the
// size). Response shape, read 2026-12-02:
//   { data: [ { record_date, cusip, security_type: "Bill" | "Note" | "Bond", security_term: "9-Year 10-Month",
//       original_security_term: "10-Year", auction_date: "2026-10-07", issue_date, maturity_date, announcemt_date,
//       high_yield: "5.3000", high_discnt_rate: "null", high_investment_rate: "null", high_discnt_margin: "null",
//       bid_to_cover_ratio: "2.770000", offering_amt: "39000000000", total_accepted: "39926321900",
//       comp_accepted, indirect_bidder_accepted, primary_dealer_accepted, direct_bidder_accepted,
//       reopening: "Yes" | "No", floating_rate, inflation_index_security, cash_management_bill_cmb,
//       closing_time_comp: "01:00 PM" } ], meta: {...}, links: {...} }
// Every value is a string, and a missing one is the string "null". A row with an announcement but no result yet
// carries "null" in every result column. On 2026-12-02 the newest auction day in the dataset was 2026-10-22, weeks
// behind the calendar: an auction that is announced, past its day and still without a result is therefore listed
// as "result not in the data yet", never as upcoming.
//
// Display only. A published fact, never this site's forecast; nothing here is tested as a signal.

export const AUCTIONS_PAGE = "https://fiscaldata.treasury.gov/datasets/treasury-securities-auctions-data/";
const FIELDS = [
  "record_date", "cusip", "security_type", "security_term", "original_security_term", "auction_date", "issue_date", "maturity_date", "announcemt_date",
  "high_yield", "high_discnt_rate", "high_investment_rate", "high_discnt_margin", "bid_to_cover_ratio", "offering_amt", "total_accepted", "comp_accepted",
  "indirect_bidder_accepted", "primary_dealer_accepted", "direct_bidder_accepted", "reopening", "floating_rate", "inflation_index_security", "cash_management_bill_cmb", "closing_time_comp",
];
export const AUCTIONS_URL = `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/auctions_query?fields=${FIELDS.join(",")}&sort=-auction_date&page%5Bsize%5D=100`;

export type AuctionKind = "bill" | "note" | "bond";
/** What the "rate" of a sale is: a yield (notes and bonds), a discount rate (bills) or a margin over an index (floating-rate notes). */
export type RateKind = "yield" | "discount" | "margin";

export type Auction = {
  kind: AuctionKind;
  /** The term as the Treasury names this sale: "13-Week", "10-Year". For a reopened note or bond, the original term. */
  term: string;
  /** For a reopened note or bond, the time actually left to run ("9-Year 10-Month"); null otherwise. */
  remaining: string | null;
  /** "tips" pays interest on top of inflation; "frn" pays a rate that floats; "cmb" is a one-off cash management bill. */
  flavour: "tips" | "frn" | "cmb" | null;
  reopening: boolean;
  auctionDate: string;
  issueDate: string | null;
  announcedDate: string | null;
  /** When competitive bidding closes, New York time, as the Treasury writes it ("01:00 PM"). */
  closes: string | null;
  rateKind: RateKind | null;
  /** The highest yield, discount rate or margin accepted, in percent. */
  rate: number | null;
  /** Bills only: the discount rate restated as a yearly yield ("investment rate"), in percent. */
  investmentRate: number | null;
  bidToCover: number | null;
  /** Dollars. */
  offered: number | null;
  accepted: number | null;
  /** Shares of the competitive amount sold, in percent. */
  indirectShare: number | null;
  dealerShare: number | null;
  directShare: number | null;
  hasResult: boolean;
  /** pipeline9: set when the result is TreasuryDirect's, the dataset's own having not arrived. */
  via?: "TreasuryDirect";
};

/** What is used of a TreasuryDirect sale as the Rates part keeps it (rates-feeds.ts TdAuction). */
export type DirectSale = { security: string; type: string; auctionDate: string | null; issueDate: string | null; offeringBn: number | null; high: number | null; highLabel: "yield" | "rate" | "margin" | null; investmentRate: number | null; bidToCover: number | null; indirectShare: number | null; reopening: boolean };

/**
 * pipeline9: the dataset's newest result was 2026-10-15 on 2026-12-21, while TreasuryDirect's own list, already kept for
 * the Rates part, held that week's sales. A sale the dataset has no result for takes TreasuryDirect's; a result the
 * dataset holds is never replaced. The amount sold and the dealer and direct shares are not kept there and stay empty.
 */
export function withDirectSales(rows: readonly Auction[], direct: readonly DirectSale[]): Auction[] {
  const out = [...rows];
  for (const d of direct) {
    const m = /^(.+?) (Bill|Note|Bond)\b/i.exec(d.security);
    if (!m || !d.auctionDate || d.high == null || d.highLabel == null) continue;
    const kind = m[2].toLowerCase() as AuctionKind;
    const flavour: Auction["flavour"] = / FRN\b/.test(d.security) ? "frn" : / TIPS\b/.test(d.security) ? "tips" : /cash management/.test(d.security) ? "cmb" : null;
    const at = out.findIndex((a) => a.kind === kind && a.auctionDate === d.auctionDate && (a.remaining ?? a.term) === m[1] && a.flavour === flavour);
    if (at >= 0 && out[at].hasResult) continue;
    const base: Auction = at >= 0 ? out[at] : { kind, term: m[1], remaining: null, flavour, reopening: d.reopening, auctionDate: d.auctionDate, issueDate: d.issueDate, announcedDate: null, closes: null, rateKind: null, rate: null, investmentRate: null, bidToCover: null, offered: d.offeringBn != null ? d.offeringBn * 1e9 : null, accepted: null, indirectShare: null, dealerShare: null, directShare: null, hasResult: false };
    const row: Auction = { ...base, rateKind: d.highLabel === "rate" ? "discount" : d.highLabel, rate: d.high, investmentRate: kind === "bill" ? d.investmentRate : null, bidToCover: d.bidToCover, indirectShare: d.indirectShare != null ? d.indirectShare * 100 : null, hasResult: true, via: "TreasuryDirect" };
    if (at >= 0) out[at] = row;
    else out.push(row);
  }
  return out;
}

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || t.toLowerCase() === "null") return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim() : null);
const dayOf = (v: unknown): string | null => {
  const t = text(v);
  return t && /^\d{4}-\d{2}-\d{2}$/.test(t) && Number.isFinite(Date.parse(`${t}T00:00:00Z`)) ? t : null;
};
const yes = (v: unknown) => typeof v === "string" && v.trim().toLowerCase() === "yes";

/** Every bill, note and bond sale in a Fiscal Data response, newest auction day first. Null on a shape this does not recognise. */
export function parseAuctions(json: unknown): Auction[] | null {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return null;
  const out: Auction[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const type = text(r.security_type)?.toLowerCase();
    const kind: AuctionKind | null = type === "bill" ? "bill" : type === "note" ? "note" : type === "bond" ? "bond" : null;
    const auctionDate = dayOf(r.auction_date);
    const sold = text(r.security_term);
    if (!kind || !auctionDate || !sold) continue;
    const original = text(r.original_security_term);
    const reopening = yes(r.reopening);
    // A bill is known by the time it has left to run; a note or bond by the term it was first sold with.
    const term = kind === "bill" ? sold : (original ?? sold);
    const flavour: Auction["flavour"] = yes(r.floating_rate) ? "frn" : yes(r.inflation_index_security) ? "tips" : yes(r.cash_management_bill_cmb) ? "cmb" : null;
    const highYield = num(r.high_yield);
    const discount = num(r.high_discnt_rate);
    const margin = num(r.high_discnt_margin);
    let rateKind: RateKind | null = null;
    let rate: number | null = null;
    if (flavour === "frn" && margin != null) [rateKind, rate] = ["margin", margin];
    else if (kind === "bill" && discount != null) [rateKind, rate] = ["discount", discount];
    else if (highYield != null) [rateKind, rate] = ["yield", highYield];
    else if (discount != null) [rateKind, rate] = ["discount", discount];
    const indirect = num(r.indirect_bidder_accepted);
    const dealer = num(r.primary_dealer_accepted);
    const direct = num(r.direct_bidder_accepted);
    // The three kinds of competitive bidder add up to the competitive amount sold; that sum is the base when all
    // three are published, else the Treasury's own competitive total.
    const base = indirect != null && dealer != null && direct != null ? indirect + dealer + direct : num(r.comp_accepted);
    const share = (v: number | null) => (v != null && base != null && base > 0 && v >= 0 && v <= base ? (v / base) * 100 : null);
    const bidToCover = num(r.bid_to_cover_ratio);
    const accepted = num(r.total_accepted);
    out.push({
      kind,
      term,
      remaining: kind !== "bill" && original && original !== sold ? sold : null,
      flavour,
      reopening,
      auctionDate,
      issueDate: dayOf(r.issue_date),
      announcedDate: dayOf(r.announcemt_date),
      closes: text(r.closing_time_comp),
      rateKind,
      rate,
      investmentRate: kind === "bill" ? num(r.high_investment_rate) : null,
      bidToCover: bidToCover != null && bidToCover > 0 ? bidToCover : null,
      offered: num(r.offering_amt),
      accepted,
      indirectShare: share(indirect),
      dealerShare: share(dealer),
      directShare: share(direct),
      hasResult: (bidToCover != null && bidToCover > 0) || accepted != null || rate != null,
    });
  }
  out.sort((a, b) => b.auctionDate.localeCompare(a.auctionDate) || a.kind.localeCompare(b.kind) || a.term.localeCompare(b.term));
  return out.length ? out : null;
}

export type AuctionsView = {
  page: string;
  /** The newest and oldest auction day among the results shown. */
  newest: string | null;
  oldest: string | null;
  /** Sales with a published result, newest first. */
  bills: Auction[];
  notes: Auction[];
  bonds: Auction[];
  /** Announced, auction day today or later, soonest first. */
  upcoming: Auction[];
  /** Announced, auction day already past, result not in the data yet: the dataset is running behind. Newest first. */
  awaiting: Auction[];
};

export const SHOW = { bills: 6, notes: 6, bonds: 4, upcoming: 10, awaiting: 6 } as const;

/** The newest results of each kind and the announced sales still to come. `today` is YYYY-MM-DD. Null when there is nothing to show. */
export function auctionsView(rows: Auction[], today: string): AuctionsView | null {
  const sorted = [...rows].sort((a, b) => b.auctionDate.localeCompare(a.auctionDate));
  const done = sorted.filter((a) => a.hasResult);
  const open = sorted.filter((a) => !a.hasResult);
  const bills = done.filter((a) => a.kind === "bill").slice(0, SHOW.bills);
  const notes = done.filter((a) => a.kind === "note").slice(0, SHOW.notes);
  const bonds = done.filter((a) => a.kind === "bond").slice(0, SHOW.bonds);
  const upcoming = open.filter((a) => a.auctionDate >= today).reverse().slice(0, SHOW.upcoming);
  const awaiting = open.filter((a) => a.auctionDate < today).slice(0, SHOW.awaiting);
  const shown = [...bills, ...notes, ...bonds].map((a) => a.auctionDate).sort();
  if (!shown.length && !upcoming.length && !awaiting.length) return null;
  return { page: AUCTIONS_PAGE, newest: shown.at(-1) ?? null, oldest: shown[0] ?? null, bills, notes, bonds, upcoming, awaiting };
}

/** One request. Never throws: `status` is the HTTP status (0 when the request itself failed) and `rows` is null unless it was read. */
export async function fetchAuctions(_now: number = Date.now(), fetcher: typeof fetch = fetch): Promise<{ status: number; rows: Auction[] | null }> {
  try {
    const res = await fetcher(AUCTIONS_URL, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return { status: res.status, rows: null };
    return { status: 200, rows: parseAuctions(await res.json()) };
  } catch {
    return { status: 0, rows: null };
  }
}
