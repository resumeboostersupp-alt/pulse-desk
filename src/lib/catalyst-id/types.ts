// The typed catalyst identifier (catalysts4, 2026-12-12): what kind of event a stored item is, which way it usually
// points, what size facts it states, and the exact words that decided it. Pure: no network, no database.
//
// WHAT IT IS NOT. A direction hint is the event's conventional sign (an approval is good news, an offering dilutes);
// it is not a forecast of the stock's move, and no registered direction test has passed (research/insights-2026-12-12).
// Accuracy is measured on a hand-labelled fixture of real stored items (data/fixtures/catalyst-id-labels.json, labelled
// before any rule was written); accuracy.ts holds the scorer and accuracy-results.ts the frozen held-out figures. A
// type with held-out precision under 0.7, or with fewer than MIN_HELDOUT held-out cases, is shown as "possible".

export type CatalystType =
  | "earnings" | "guidance" | "fda" | "trial" | "mna" | "contract" | "partnership" | "offering" | "reverse_split"
  | "payout" | "activist" | "insider" | "index" | "short_report" | "halt" | "distress" | "compliance" | "mgmt"
  | "legal" | "solicitation" | "abroad" | "pump" | "rating";

export const CATALYST_TYPES: readonly CatalystType[] = Object.freeze([
  "earnings", "guidance", "fda", "trial", "mna", "contract", "partnership", "offering", "reverse_split", "payout", "activist", "insider",
  "index", "short_report", "halt", "distress", "compliance", "mgmt", "legal", "solicitation", "abroad", "pump", "rating",
]);

/** Plain words for a chip. */
export const TYPE_WORD: Record<CatalystType, string> = {
  earnings: "Earnings report", guidance: "Guidance change", fda: "FDA decision", trial: "Trial result", mna: "Merger or acquisition",
  contract: "Contract or award", partnership: "Partnership or licence", offering: "Share offering (dilution)", reverse_split: "Reverse split",
  payout: "Buyback or dividend", activist: "Activist investor", insider: "Insider buying", index: "Index change", short_report: "Short-seller report",
  halt: "Trading halt", distress: "Going concern, bankruptcy or delisting", compliance: "Listing compliance regained", mgmt: "Management change",
  legal: "Lawsuit, probe or recall", solicitation: "Law-firm notice (not a company event)", abroad: "Approval abroad or patent",
  pump: "Crypto-treasury or AI pivot (known pump pattern)", rating: "Analyst rating change",
};

export const SUBTYPE_WORD: Record<string, string> = {
  beat: "beat estimates", miss: "missed estimates", report: "results out", echo: "reaction to results", scheduled: "date set",
  raised: "raised", cut: "cut", preannounce: "early figures", reaffirmed: "kept",
  approval: "approval", crl: "rejection letter", adcomm_for: "panel voted for", adcomm_against: "panel voted against", adcomm: "advisory panel", clearance: "device clearance",
  designation: "special status granted", submission: "application filed", recall: "recall",
  met: "met its main goal", missed: "missed its main goal", data: "data released", stopped: "trial stopped", primary_completion: "main results due",
  target: "being bought", acquirer: "buying another company", rumour: "reported talks", terminated: "deal called off", spinoff: "spin-off", merger: "merger", completed: "deal completed",
  tender_offer: "tender offer", merger_vote: "merger vote", change_of_control: "change of control",
  win: "contract won", grant: "grant", government_award: "government award", material_agreement: "material agreement", agreement_terminated: "agreement ended",
  partner: "partnership", licence: "licence deal", mou: "early-stage agreement", agreement: "agreement",
  public: "public offering", registered_direct: "registered direct", private_placement: "private placement", atm: "at-the-market programme", convertible: "convertible notes",
  warrants: "warrant exercise", overallotment: "extra shares sold", planned: "share sale planned", shelf: "shelf registration on file", prospectus: "offering prospectus",
  unregistered_sale: "unregistered share sale", withdrawn: "offering withdrawn", lockup_expiry: "lock-up ends",
  proposed: "proposed", effective: "effective",
  buyback: "buyback", special_dividend: "special dividend", dividend_increase: "dividend raised", dividend_cut: "dividend cut", regular_dividend: "regular dividend",
  thirteen_d: "13D filed", proxy_fight: "proxy fight", stake: "stake disclosed",
  cluster: "several insiders bought", form4: "insider filing",
  add: "added", drop: "removed",
  news_pending: "news pending", news_out: "news released", volatility_pause: "volatility pause", regulatory: "regulatory halt", sec_suspension: "SEC suspension",
  going_concern: "going-concern doubt", bankruptcy: "bankruptcy", listing_notice: "listing notice", delisting: "delisting", late_filing: "late filing", restatement: "restatement",
  impairment: "impairment", restructuring: "restructuring", auditor_change: "auditor change", deregistration: "deregistration",
  regained: "compliance regained", uplisting: "uplisting", halt_ended: "halt ended",
  ceo: "chief executive", cfo: "finance chief", coo: "operating chief", chair: "chair", board: "board seat", exec: "executive change", officer_change: "officer or director change",
  action: "lawsuit or probe", settlement: "settlement", law_firm: "law-firm notice",
  eu_opinion: "European opinion", foreign_approval: "approval abroad", patent: "patent",
  crypto_treasury: "crypto treasury", ai_pivot: "AI pivot",
  upgrade: "upgrade", downgrade: "downgrade", target_cut: "price target cut", target_raise: "price target raised", initiation: "coverage started",
};

export type Direction = "positive" | "negative" | "unknown";
export type Timing = "scheduled" | "surprise";
export type Confidence = "firm" | "possible";

/** Size facts stated in the item itself (dollars in USD units, percents as numbers: 12 = 12%). */
export type Magnitude = {
  dollars?: number;
  shares?: number;
  pctOfCap?: number;
  pctOfRevenue?: number;
  guidancePct?: number;
  premiumPct?: number;
  phase?: string;
  years?: number;
  /** A reverse split of 1-for-N: N. */
  ratio?: number;
};

export type Matched = { rule: string; text: string };

export type SourceKind = "filing" | "press" | "regulator" | "news" | "calendar" | "halt" | "registry";

export type IdInput =
  | { kind: "news"; id: string; title: string; snippet: string; source: string; lane: string; at: string | null; tickers: readonly string[] }
  | { kind: "filing"; symbol: string; form: string; items: readonly string[]; day: string; headline?: string | null; url?: string | null }
  | { kind: "halt"; symbol: string; code: string; day: string; at?: string | null }
  | { kind: "calendar"; symbol: string | null; calendarKind: string; title: string; date: string; detail?: string | null }
  | { kind: "fda-approval"; symbol: string | null; brand: string; sponsor: string | null; date: string; priority: boolean }
  | { kind: "fda-recall"; symbol: string | null; firm: string; product: string; reason: string; date: string }
  | { kind: "trial"; symbol: string | null; nct: string; title: string; sponsor: string; date: string; estimated: boolean; status: string }
  | { kind: "award"; symbol: string | null; id: string; recipient: string; amount: number | null; agency: string; date: string | null; description: string };

/** What the company is worth and sells, when known, so a dollar figure can be put in proportion. */
export type SizeContext = { capUsd?: number | null; revenueUsd?: number | null };

export type Identified = {
  type: CatalystType;
  subtype: string;
  direction: Direction;
  magnitude: Magnitude;
  timing: Timing;
  /** From the measured accuracy of this type (accuracy-results.ts), or "firm" when a code decides it. */
  confidence: Confidence;
  matched: Matched[];
  /** Other types the same text also matched, most specific first. */
  also: CatalystType[];
  /** A known promotional pattern: the announcement itself is the product. */
  pumpPattern: boolean;
  /** True when the type came from a reaction story ("Why is X falling?") rather than the announcement. */
  echo: boolean;
  symbol: string | null;
  day: string | null;
  sourceKind: SourceKind;
  sourceId: string;
};

/** One event after its copies are folded: the best-sourced reading and every source that carried it. */
export type CatalystEvent = Identified & { key: string; sources: Array<{ kind: SourceKind; id: string; day: string | null }> };

export const chipWord = (e: Pick<Identified, "type" | "subtype" | "confidence">): string => {
  const sub = SUBTYPE_WORD[e.subtype];
  const base = sub ? `${TYPE_WORD[e.type]}: ${sub}` : TYPE_WORD[e.type];
  return e.confidence === "possible" ? `Possible: ${base}` : base;
};
