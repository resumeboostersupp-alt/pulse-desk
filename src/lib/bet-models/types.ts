// A reference chance for a Kalshi or Polymarket bet from something OTHER than the two exchanges, and what the site
// may say about the gap between it and the price (betsmodel, owner 2026-12-08: "upgrade our modeling on how we predict
// each bet with kalshi and polymarket and try to identify potential mismatches better").
//
// Every reference carries how it was made, when its source's figure is from, the registered test that decides whether
// its mismatches may be called the site's pick, and the family's forward record so far. A family whose test has not
// passed is "untested": its gaps are shown only as mismatches to watch. Where no independent source exists (politics,
// culture, most company questions) the answer is "no independent reference": a second crowd is listed as context and
// never ranked. Pure: no database, no network.

export type Family = "crypto" | "fed" | "econ" | "weather" | "sports";
export const FAMILIES: readonly Family[] = ["crypto", "fed", "econ", "weather", "sports"];

/** One source's chance for the bet's Yes, as written beside the exchange's quote. */
export type Arm = { id: string; source: string; chance: number; asOf: string; method?: string };
/** One named input in plain words, for the "what matters most" lines. */
export type RefInput = { name: string; value: string };

export type FamilyRecord = {
  family: Family;
  testId: string;
  /** collecting: the registered judge date has not come; the figures are description and decide nothing. */
  state: "collecting" | "passed" | "no edge" | "too few to tell";
  /** The clustered t of the mean result on the flags the judge date counts; null before it. */
  judgedT: number | null;
  judgeOn: string;
  /** References written (each bet's first), and how many of those have settled. */
  refs: number;
  refsGraded: number;
  /** Mean log loss and Brier score of the reference and of the middle of the quote on the settled first references. */
  logLossRef: number | null;
  logLossMid: number | null;
  brierRef: number | null;
  brierMid: number | null;
  flags: number;
  graded: number;
  won: number;
  /** Share of graded flags whose side won, with a Wilson 95% interval, and the average cost paid (the break-even). */
  winRate: number | null;
  winLo: number | null;
  winHi: number | null;
  paid: number | null;
  /** Mean result per share after fees with a standard error clustered by close date, and per $1 staked. */
  result: number | null;
  resultSe: number | null;
  perDollar: number | null;
  dates: number;
  from: string | null;
  /** algo26, games only (register 2026-12-30-algo26-rows-after-the-start): flags left out because their stored times do not show they were written over an hour before the start, and the mean result with them in, which decides nothing. */
  aside?: { inside: number; started: number; unknown: number; withThem: number | null; withThemGraded: number };
  line: string;
};

export type Reference = {
  family: Family | null;
  /** False for "no independent reference": p, low and high are null and nothing is flagged or ranked. */
  independent: boolean;
  p: number | null;
  low: number | null;
  high: number | null;
  method: string;
  inputs: RefInput[];
  arms: Arm[];
  /** ISO time of the source's figure (the oldest arm used). */
  asOf: string | null;
  /** The registered test that decides whether this family's mismatches may be shown as the site's pick. */
  testId: string | null;
  /** The registered test of the reference's forecast skill against the price, where the recipe is the registered one. */
  skillTestId: string | null;
  status: "untested" | "passed" | "no edge" | "none";
  record: FamilyRecord | null;
  note: string;
};

export type FamilySpec = {
  family: Family;
  label: string;
  testId: string;
  skillTestId: string | null;
  related: string[];
  judgeOn: string;
  minDates: number;
  minFlags: number;
  /** Half-width floor of the range around p. */
  floor: number;
  method: string;
};

export const JUDGE_ON = "2027-06-30";
export const CLOSES_BY = "2027-06-15T23:59:59Z";
/** Flags written before this UTC day are not part of any registered record. */
export const RECORD_FROM = "2026-12-09";

export const SPECS: Record<Family, FamilySpec> = {
  crypto: {
    family: "crypto",
    label: "Coin price questions",
    testId: "2026-12-08-bm-flags-crypto-forward",
    skillTestId: "2026-12-08-sig-23-crypto-threshold-options-implied",
    related: ["2026-12-07-pm-price-ladder-history"],
    judgeOn: JUDGE_ON,
    minDates: 60,
    minFlags: 300,
    floor: 0.02,
    method: "Deribit's option chain: the chance the options market prices for the level at the question's time, with implied variance cut by 15% (options usually price more movement than comes). The site's older bell curve from past price swings failed its test and is not used.",
  },
  fed: {
    family: "fed",
    label: "Fed decisions",
    testId: "2026-12-08-bm-flags-fed-forward",
    skillTestId: "2026-12-08-sig-20-fed-futures-vs-kalshi",
    related: [],
    judgeOn: JUDGE_ON,
    minDates: 12,
    minFlags: 60,
    floor: 0.05,
    method: "Fed funds futures: the rate change priced in for the meeting's month, weighted by the days before and after the decision, read as the chance of a quarter-point step.",
  },
  econ: {
    family: "econ",
    label: "Inflation releases",
    testId: "2026-12-08-bm-flags-econ-forward",
    skillTestId: "2026-12-08-sig-22-cpi-nowcast-vs-kalshi",
    related: [],
    judgeOn: JUDGE_ON,
    minDates: 18,
    minFlags: 60,
    floor: 0.07,
    method: "Cleveland Fed inflation nowcast: the share of the nowcast's own past misses that would put the release in this range.",
  },
  weather: {
    family: "weather",
    label: "Daily temperature",
    testId: "2026-12-08-bm-flags-weather-forward",
    skillTestId: null,
    related: ["2026-12-08-sig-01-weather-prob-vs-price", "2026-12-02-weather-bias-correction"],
    judgeOn: JUDGE_ON,
    minDates: 60,
    minFlags: 300,
    floor: 0.05,
    method: "Weather models: the average of (a) a bell curve around three models' forecast corrected for the station and season and (b) the share of ensemble runs that land in the range.",
  },
  sports: {
    family: "sports",
    label: "Game winners",
    testId: "2026-12-08-bm-flags-sports-forward",
    skillTestId: null,
    related: ["2026-12-08-sig-05-sportsbook-consensus-vs-exchange", "2026-12-02-devig-method"],
    judgeOn: JUDGE_ON,
    minDates: 60,
    minFlags: 300,
    floor: 0.03,
    method: "Bookmakers' lines with the bookmaker's margin taken out: several books averaged where the site has them, one book otherwise.",
  },
};

export const NO_REFERENCE = "No independent reference: the site reads no source outside the two exchanges that prices this question, so it names no gap here.";

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
