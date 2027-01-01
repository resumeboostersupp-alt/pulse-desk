// The live side of "What's pushing this stock": one stock's stored readings (DriverInput, assembled by
// drivers.server.ts from stores other readers already write) turned into the twelve engine cards, the compact strip
// the Explosive and Under $10 rows carry, the independence count, the Outlook and the "when the market may re-value"
// list. Pure, so the page and the tests share it.
//
// Leans (bullish / bearish) follow the owner's pasted taxonomy and fixed lines written here before any outcome; they
// are descriptions. Each reading carries its own tag from the register: "Tested: passed", "Tested: passed in part",
// "Tested: no edge", or "Untested — shown as context, not used in any score."
import { pctPlace } from "./ordinal.ts";
import { KIND_WORD, type Catalyst, type CatalystKind } from "./catalysts.ts";
import {
  CLUSTER_RHO,
  ENGINES,
  FEATURE_IDS,
  HISTORY_ID,
  NO_EDGE_WORDS,
  UNTESTED,
  chanceWith,
  dash,
  inHundred,
  type DriversHistory,
  type EngineId,
  type FeatureId,
  type FeatureRow,
  type Horizon,
} from "./drivers.ts";
import { readingsHistory } from "./drivers-readings-results.ts";
import type { DriversCall } from "./drivers-weighted.ts";
import { signedFixed } from "./signed-text.ts";
import { READING_TRADED } from "./tests3/round3f.ts";

// ------------------------------------------------------------------ inputs

/** A number or word with where it came from and the date it is for. */
export type Sourced<T> = { v: T; src: string; at: string | null };

export type AssetKind = "equity" | "coin" | "commodity" | "currency";

export type DriverInput = {
  symbol: string;
  name: string;
  kind: AssetKind;
  lists: Array<"explosive" | "under10">;
  sector: string | null;
  /** Daily chart (Yahoo, through the board's or the Under $10 reader). */
  price: Sourced<number> | null;
  chg: Sourced<number> | null;
  ret20: Sourced<number> | null;
  fromHigh: Sourced<number> | null;
  rvol: Sourced<number> | null;
  above20: Sourced<boolean> | null;
  rvol2in5: Sourced<boolean> | null;
  up5: Sourced<boolean> | null;
  gap: Sourced<number> | null;
  dollarVol: Sourced<number> | null;
  highTightFlag: Sourced<boolean> | null;
  /** Short squeeze watch (squeeze.server.ts, FINRA). */
  squeeze: { score: number | null; band: string | null; watch: boolean; dtc: number | null; siChange: number | null; siPctOut: number | null; siDate: string | null; regSho: boolean | null; stagesOn: number; stagesRead: number } | null;
  /** OCC call share and its percentile among the session's stocks. */
  options: { share: number | null; pct: number | null; label: string; topFifth: boolean; day: string | null } | null;
  media: { tone: string; count: number | null; attention: string | null; at: string | null } | null;
  health: { yoy: number | null; rises: number | null; steps: number | null; runway: number | null; noBurn: boolean | null; quarterEnd: string | null; newerReported: string | null; readAt: string | null; pileDirection: string | null } | null;
  /** Analyst forecasts and insider trades (api.nasdaq.com, analyst-insider reader). */
  analyst: { estimates: "up" | "down" | "same" | null; estFrom: number | null; estTo: number | null; insider: "bought" | "sold" | "none" | "even" | null; buys: number | null; sells: number | null; day: string } | null;
  /** Share count, offerings, reverse splits, going-concern and listing notices (Under $10 context store). */
  supply: { sharesGrowth: number | null; offerings365: number | null; dilution: "seen" | "none seen" | null; reverseSplit: { day: string; ratio: string; daysAgo: number } | null; concern: number | null; listingNotice: string | null; at: string | null } | null;
  halts: { count60: number; last: string | null; since: string | null } | null;
  /** Sector fund's 5-session change minus SPY's (Yahoo spark through the Live tab's reader). */
  sectorRel5: Sourced<number> | null;
  catalysts: Catalyst[];
  /** The day "today" was for the catalyst list. */
  today: string;
  /** Asset rows only: the supply-and-demand readings the Explosive tab already shows (explosive-board.ts AssetRead). */
  assetReadings?: Array<{ label: string; value: string; date: string | null; source: string; lean: -1 | 0 | 1 }>;
  /** The SEC history test's judged result (kv sec-history-results, 2026-12-07-sec-fundamentals-history), or null/absent until judged. */
  secHistory?: SecHistoryForCard | null;
};

/** What the card reads from the SEC history test (structurally the stored SecHistoryResults of sec-history.ts). */
export type SecHistoryForCard = {
  registerId: string;
  judgedAt: string;
  coverage: { companies: number; from: string | null; to: string | null };
  rules: Array<{ key: string; label: string; verdict: ReadingVerdict; horizons: Array<{ h: number; dates: number; flagged: number; gross: number | null; tGross: number | null; net: number | null; tNet: number | null }> }>;
};

/** Market-wide readings (macro.functions.ts loadMacro), shared by every row. */
export type MacroInput = Array<{ id: string; name: string; value: number; date: string; states: Array<{ id: string; label: string; on: boolean | null }> }>;

// ------------------------------------------------------------------ tags from the register

/** The per-reading history test's output (scripts/backtest-drivers-readings.mjs, 2026-12-07-drivers-readings-history). */
export type ReadingVerdict = "passed" | "passed in part" | "no edge" | "points the other way" | "too few to tell";
export type ReadingsHistory = {
  registerId: string;
  status: "scored";
  generatedAt: string;
  entrySha256: string;
  coverage: { from: string; to: string; datesUsed: number; stocks: number; splitFiles: number };
  cost: number;
  rules: Array<{
    key: string;
    reading: string;
    lean: 1 | -1;
    label: string;
    verdict: ReadingVerdict;
    horizons: Array<{ h: number; dates: number; flagged: number; gross: number | null; tGross: number | null; net: number | null; tNet: number | null; early: { from: string | null; gross: number | null; net: number | null }; late: { from: string | null; gross: number | null; net: number | null } }>;
  }>;
};

export type Tag = { word: "Tested: passed" | "Tested: passed in part" | "Tested: no edge" | "Tested: points the other way" | "Being tested" | "Context" | "Untested"; registerId: string | null; note: string };

/**
 * Readings that a register entry tested, with the verdict word that entry's results file gives (checked against the
 * ledger by drivers-live.test.ts, so a changed verdict fails the test instead of the page quietly mislabelling).
 */
export const TESTED: Readonly<Record<string, Tag>> = {
  callsTopFifth: { word: "Tested: passed", registerId: "2026-12-05-options-lean-history", note: "Leans calls most (top fifth): passed at 20 sessions on two years of history (+0.66% against the same-day average, t 4.12); not at 5 sessions." },
  putsBottomFifth: { word: "Tested: no edge", registerId: "2026-12-05-options-lean-history", note: "Leans puts most (bottom fifth): no edge at 5 or 20 sessions." },
  momentum: { word: "Tested: no edge", registerId: "2026-12-06-indicator-direction-baselines", note: "No indicator or momentum told the next five sessions' direction on large US stocks." },
  trend: { word: "Tested: no edge", registerId: "2026-12-06-indicator-direction-baselines", note: "Price against its average told nothing about the next five sessions' direction." },
  daysToCover: { word: "Tested: no edge", registerId: "2026-12-06-explosive-h1-days-to-cover", note: "Top tenth by days to cover: -0.12% against the same-day average over 10 sessions (t -0.75); more big moves both ways." },
  squeezeSetup: { word: "Tested: passed in part", registerId: "2026-12-07-squeeze-setup-history", note: "Bigger moves both ways, not direction: the setup score gave better-calibrated chances of +25%/10 sessions, +50%/20 and -10%/5, not of +10%/5." },
  rvol2: { word: "Tested: no edge", registerId: "2026-12-05-breakout-rules-history", note: "Volume twice its average: no edge on stocks in the breakout history." },
  highTightFlag: { word: "Tested: passed in part", registerId: "2026-12-05-breakout-rules-history", note: "The high tight flag passed on stocks, but did not beat the average return." },
  gapVolume: { word: "Tested: no edge", registerId: "2026-12-06-explosive-h5-gap-rvol-daily", note: "High-volume gap-ups against low-volume ones: +0.06% over 5 sessions; fails." },
  earningsWindow: { word: "Tested: passed in part", registerId: "2026-12-07-catalyst-range-coverage", note: "Earnings weeks break the weekly range more often (62% held against 83%); a direction was never tested." },
  learnedScore: { word: "Tested: no edge", registerId: "2026-12-02-picks-engine", note: "A score learned monthly from many features, 2006-2026: the top 20 returned 18.3% a year after costs (the average month × 12, not compounded) against 17.2% for the average; the bottom 20 did not trail." },
};

const untested = (note = UNTESTED): Tag => ({ word: "Untested", registerId: null, note });

// ------------------------------------------------------------------ settling each reading's label (2026-12-07)
// The owner asked for fewer "Untested" labels. Nothing is relabelled without a test behind it: a price-based reading
// takes its own verdict from 2026-12-07-drivers-readings-history; a stock reading that leans the count but has no free
// history here is written down every session by 2026-12-07-drivers-readings-forward and says "Being tested"; a reading
// that never leans the count is "Context".

export const READINGS_FORWARD_ID = "2026-12-07-drivers-readings-forward";
const pctOf = (x: number | null) => (x == null ? dash : `${signedFixed(x * 100, 2)}%`);
const VERDICT_WORD: Record<ReadingVerdict, Tag["word"] | null> = {
  passed: "Tested: passed",
  "passed in part": "Tested: passed in part",
  "no edge": "Tested: no edge",
  "points the other way": "Tested: points the other way",
  "too few to tell": null,
};

/** The history test's tag for one of its rules, with its own numbers (5 and 20 sessions, before and after cost). */
export function historyTag(ruleKey: string): Tag | null {
  const r = readingsHistory.rules.find((x) => x.key === ruleKey);
  const word = r ? VERDICT_WORD[r.verdict] : null;
  if (!r || !word) return null;
  const hz = r.horizons
    .map((h) => `${h.h} sessions: ${pctOf(h.gross)} against the same-day average before cost (t ${h.tGross ?? dash}), ${pctOf(h.net)} after a 0.5% round trip`)
    .join("; ");
  const flagged = r.horizons[0]?.flagged ?? 0;
  const other = r.verdict === "points the other way" ? " The result went against the card's lean; the lean is unchanged (a flipped rule would need its own test)." : "";
  const surv = r.key === "illiquid" || r.key === "reverseSplit" ? " Today's listings only: companies that failed or were delisted are missing, which flatters thin and split stocks." : " Today's listings only (survivorship).";
  return { word, registerId: readingsHistory.registerId, note: `${r.label}, signed by the card's lean, ${readingsHistory.coverage.from} to ${readingsHistory.coverage.to}, ${flagged.toLocaleString("en-US")} flagged stock-dates. ${hz}.${READING_TRADED[r.key] ? ` ${READING_TRADED[r.key]}` : ""}${other}${surv}` };
}

const BEING_TESTED: Tag = {
  word: "Being tested",
  registerId: READINGS_FORWARD_ID,
  note: "No free history of this reading here, so it could not be tested on the past. From the 2026-12-08 session it is written down after each close and graded 5 and 20 sessions later against the same-session average; it is judged at 60 counted sessions or on 2027-12-31. Nothing judged yet.",
};
const CONTEXT: Tag = { word: "Context", registerId: null, note: "Does not lean the count either way; shown for context only." };
const MARKET_WIDE_NOTE = "Market-wide: the same for every stock, so it is shown but never counted. Macro states were scored once for the economy page; none is used here.";

function historyRuleFor(r: Reading): string | null {
  if (r.key === "fromHigh") return r.lean > 0 ? "nearHigh" : r.lean < 0 ? "farFromHigh" : null;
  if (r.key === "up5") return "up5";
  if (r.key === "dollarVol") return r.lean < 0 ? "illiquid" : null;
  if (r.key === "sectorRel") return r.lean > 0 ? "sectorLead" : r.lean < 0 ? "sectorLag" : null;
  if (r.key === "rsplit") return r.lean < 0 ? "reverseSplit" : null;
  return null;
}

// ------------------------------------------------------------------ SEC history test (2026-12-07-sec-fundamentals-history)
// Revenue growth, no cash burn, short runway and share growth >= 20% are tested on the companies' own SEC filings, as
// filed at the time, on the server (sec-history.server.ts). Until it is judged these readings stay "Being tested"; once
// judged each takes its own verdict and numbers, the same way the price readings take theirs from historyTag.

export const SEC_HISTORY_ID = "2026-12-07-sec-fundamentals-history";

/** The SEC history rule a reading is judged by, or null. Exactly the card's leans (LINES). */
export function secRuleFor(r: Reading): string | null {
  if (r.key === "yoy") return r.lean > 0 ? "revenueGrowth" : r.lean < 0 ? "revenueFall" : null;
  if (r.key === "burn") return r.lean > 0 ? "noBurn" : null;
  if (r.key === "runway") return r.lean < 0 ? "shortRunway" : null;
  if (r.key === "shares") return r.lean < 0 ? "shareGrowth" : null;
  return null;
}

/** The SEC history test's tag for a reading, from its judged result; null when not judged or not a tested rule. */
export function secHistoryTag(r: Reading, sec: SecHistoryForCard | null | undefined): Tag | null {
  const key = secRuleFor(r);
  if (!key || !sec) return null;
  const rule = sec.rules.find((x) => x.key === key);
  const word = rule ? VERDICT_WORD[rule.verdict] : null;
  if (!rule || !word) return null;
  const hz = rule.horizons
    .map((h) => `${h.h} sessions: ${pctOf(h.gross)} against the same-date average before cost (t ${h.tGross == null ? dash : h.tGross.toFixed(1)}), ${pctOf(h.net)} after a 0.5% round trip`)
    .join("; ");
  const flagged = rule.horizons[0]?.flagged ?? 0;
  return { word, registerId: sec.registerId, note: `${rule.label}, from the companies' own SEC filings as filed at the time, month-ends ${sec.coverage.from ?? dash} to ${sec.coverage.to ?? dash}, ${sec.coverage.companies.toLocaleString("en-US")} Under $10 companies, ${flagged.toLocaleString("en-US")} flagged company-months. ${hz}. Today's listings only (survivorship).` };
}

const SEC_BEING_TESTED: Tag = {
  word: "Being tested",
  registerId: SEC_HISTORY_ID,
  note: "Being tested two ways: on history from the companies' own SEC filings (the server is gathering them; judged once 1,000 companies are covered), and going forward from the 2026-12-08 session (graded 5 and 20 sessions later). Nothing judged yet.",
};

/** Replaces an "Untested" label by the reading's own verdict, "Being tested" or "Context"; tested labels are kept. */
export function settleTag(r: Reading, engine: EngineId, kind: DriverInput["kind"], sec: SecHistoryForCard | null = null): Reading {
  if (r.tag.word !== "Untested") return r;
  if (engine === "macro" || engine === "regime") return { ...r, tag: { word: "Context", registerId: null, note: MARKET_WIDE_NOTE } };
  const rule = historyRuleFor(r);
  const h = rule ? historyTag(rule) : null;
  if (h) return { ...r, tag: h };
  const secTag = secHistoryTag(r, sec);
  if (secTag) return { ...r, tag: secTag };
  if (r.lean === 0) return { ...r, tag: CONTEXT };
  if (kind === "equity" && secRuleFor(r)) return { ...r, tag: SEC_BEING_TESTED };
  if (kind === "equity") return { ...r, tag: BEING_TESTED };
  return r;
}

// ------------------------------------------------------------------ readings and cards

export type Reading = {
  label: string;
  value: string;
  src: string;
  at: string | null;
  /** +1 a bullish force, -1 a bearish force, 0 context (owner's taxonomy, fixed lines; a description). */
  lean: -1 | 0 | 1;
  tag: Tag;
  /** The history feature this reading stands for, for the independence clusters (null: its own cluster). */
  feature: FeatureId | null;
  /** A stable key for the reading itself. */
  key: string;
};

export type EngineCard = { id: EngineId; name: string; feeds: string; applies: boolean; readings: Reading[]; missing: string[]; bull: number; bear: number; note: string | null };

const n = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
const pct = (x: number, d = 1) => `${signedFixed(x * 100, d)}%`;
const money = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(0)}K` : `$${x.toFixed(0)}`);

/** Fixed lines for the leans (written before any outcome; descriptions, never used in a score). */
export const LINES = Object.freeze({
  momentumUp: 0.1,
  momentumDown: -0.1,
  nearHigh: -0.05,
  farFromHigh: -0.5,
  rvolHot: 2,
  sectorLead: 0.01,
  revenueGrowth: 0,
  revenueFall: -0.1,
  shortRunway: 4,
  dilutionGrowth: 0.2,
  illiquid: 1e6,
  reverseSplitDays: 365,
});

function technical(d: DriverInput): Reading[] {
  const out: Reading[] = [];
  const src = d.price?.src ?? "daily chart";
  if (d.ret20) out.push({ key: "ret20", label: "20-session change", value: pct(d.ret20.v), src: d.ret20.src, at: d.ret20.at, lean: d.ret20.v >= LINES.momentumUp ? 1 : d.ret20.v <= LINES.momentumDown ? -1 : 0, tag: TESTED.momentum, feature: "ret20" });
  if (d.above20) out.push({ key: "above20", label: "Close vs its 20-session average", value: d.above20.v ? "above" : "below", src: d.above20.src, at: d.above20.at, lean: d.above20.v ? 1 : -1, tag: TESTED.trend, feature: "above20" });
  if (d.fromHigh) out.push({ key: "fromHigh", label: `From the 52-week high (${/closes/i.test(d.fromHigh.src) ? "closes" : "intraday highs"})`, value: pct(d.fromHigh.v), src: d.fromHigh.src, at: d.fromHigh.at, lean: d.fromHigh.v >= LINES.nearHigh ? 1 : d.fromHigh.v <= LINES.farFromHigh ? -1 : 0, tag: untested(), feature: "fromHigh" });
  if (d.up5?.v) out.push({ key: "up5", label: "Up 10% or more in 5 sessions", value: "yes", src: d.up5.src, at: d.up5.at, lean: 1, tag: untested(), feature: "up5" });
  if (d.highTightFlag?.v) out.push({ key: "htf", label: "High tight flag", value: "forming or fired", src: d.highTightFlag.src, at: d.highTightFlag.at, lean: 1, tag: TESTED.highTightFlag, feature: null });
  if (d.chg) out.push({ key: "chg", label: "Session change", value: pct(d.chg.v), src: d.chg.src ?? src, at: d.chg.at, lean: 0, tag: untested(), feature: "ret1" });
  return out;
}

function micro(d: DriverInput): Reading[] {
  const out: Reading[] = [];
  if (d.rvol) {
    const hot = d.rvol.v >= LINES.rvolHot;
    const up = (d.chg?.v ?? 0) >= 0;
    out.push({ key: "rvol", label: "Volume vs its 50-session average", value: `${d.rvol.v.toFixed(1)}x`, src: d.rvol.src, at: d.rvol.at, lean: hot ? (up ? 1 : -1) : 0, tag: hot ? TESTED.rvol2 : untested(), feature: "rvol" });
  }
  if (d.gap && Math.abs(d.gap.v) >= 0.04) out.push({ key: "gap", label: "Opening gap", value: pct(d.gap.v), src: d.gap.src, at: d.gap.at, lean: d.gap.v > 0 ? 1 : -1, tag: TESTED.gapVolume, feature: null });
  if (d.dollarVol) out.push({ key: "dollarVol", label: "Dollar volume a day (20 sessions)", value: money(d.dollarVol.v), src: d.dollarVol.src, at: d.dollarVol.at, lean: d.dollarVol.v < LINES.illiquid ? -1 : 0, tag: untested(), feature: "logDollarVol" });
  return out;
}

function squeezeReadings(d: DriverInput): Reading[] {
  const s = d.squeeze;
  if (!s) return [];
  const src = "FINRA short interest via the squeeze watch";
  const out: Reading[] = [];
  if (n(s.dtc)) out.push({ key: "dtc", label: "Days to cover", value: s.dtc.toFixed(1), src, at: s.siDate, lean: 0, tag: TESTED.daysToCover, feature: "dtcRank" });
  if (n(s.siChange)) out.push({ key: "siChange", label: "Short interest change since the report before", value: pct(s.siChange), src, at: s.siDate, lean: 0, tag: untested(), feature: "siRising" });
  if (n(s.siPctOut)) out.push({ key: "siPct", label: "Shares short / shares outstanding", value: `${(s.siPctOut * 100).toFixed(1)}%`, src, at: s.siDate, lean: 0, tag: untested(), feature: null });
  if (n(s.score)) out.push({ key: "squeezeScore", label: "Squeeze setup score (fuel, both ways)", value: `${s.score.toFixed(1)} of 6${s.watch ? " · on the watch" : ""}`, src: "squeeze watch (squeeze.ts)", at: s.siDate, lean: 0, tag: TESTED.squeezeSetup, feature: null });
  if (s.regSho != null) out.push({ key: "regSho", label: "Reg SHO threshold list", value: s.regSho ? "on the list" : "not on it", src: "Nasdaq Reg SHO list", at: s.siDate, lean: 0, tag: untested(), feature: null });
  return out;
}

function optionsReadings(d: DriverInput): Reading[] {
  const o = d.options;
  if (!o || o.label === dash) return [];
  const top = o.topFifth;
  const bottom = o.pct != null && o.pct <= 0.2;
  return [
    {
      key: "callShare",
      label: "Options call share (OCC volume)",
      value: `${o.label}${n(o.share) ? ` · ${Math.round(o.share * 100)}% calls` : ""}${n(o.pct) ? ` · ${pctPlace(o.pct)} pct` : ""}`,
      src: "OCC daily volume",
      at: o.day,
      lean: top ? 1 : bottom ? -1 : 0,
      tag: top ? TESTED.callsTopFifth : bottom ? TESTED.putsBottomFifth : untested(),
      feature: "callShareRank",
    },
  ];
}

function fundamentals(d: DriverInput): Reading[] {
  const h = d.health;
  if (!h) return [];
  const out: Reading[] = [];
  const src = "Nasdaq company figures";
  if (n(h.yoy)) out.push({ key: "yoy", label: "Revenue, latest quarter vs a year before", value: pct(h.yoy), src, at: h.quarterEnd, lean: h.yoy > LINES.revenueGrowth && (h.rises ?? 0) * 2 >= (h.steps ?? 0) ? 1 : h.yoy <= LINES.revenueFall ? -1 : 0, tag: untested(), feature: null });
  if (h.noBurn) out.push({ key: "burn", label: "Cash burn", value: "none", src, at: h.quarterEnd, lean: 1, tag: untested(), feature: null });
  else if (n(h.runway)) out.push({ key: "runway", label: "Cash runway at the latest burn", value: `${h.runway > 40 ? "40+" : h.runway.toFixed(1)} quarters`, src, at: h.quarterEnd, lean: h.runway < LINES.shortRunway ? -1 : 0, tag: untested(), feature: null });
  if (h.pileDirection) out.push({ key: "pile", label: "Cash pile", value: h.pileDirection, src, at: h.quarterEnd, lean: 0, tag: untested(), feature: null });
  if (h.newerReported) out.push({ key: "newer", label: "Newer quarter reported, not yet in the source", value: h.newerReported, src: "financials-fresh check", at: h.newerReported, lean: 0, tag: untested(), feature: null });
  return out;
}

function institutional(d: DriverInput): Reading[] {
  const a = d.analyst;
  if (!a) return [];
  const out: Reading[] = [];
  const src = "Nasdaq (analyst-insider reader)";
  if (a.estimates) out.push({ key: "estimates", label: "Analysts' earnings forecast, last month", value: a.estimates === "same" ? "unchanged" : `${a.estimates === "up" ? "raised" : "cut"}${n(a.estFrom) && n(a.estTo) ? ` (${a.estFrom.toFixed(2)} → ${a.estTo.toFixed(2)})` : ""}`, src, at: a.day, lean: a.estimates === "up" ? 1 : a.estimates === "down" ? -1 : 0, tag: untested(), feature: null });
  if (a.insider && a.insider !== "none") out.push({ key: "insider", label: "Insider trades listed", value: `${a.insider}${n(a.buys) || n(a.sells) ? ` (${a.buys ?? 0} buys, ${a.sells ?? 0} sells)` : ""}`, src, at: a.day, lean: a.insider === "bought" ? 1 : a.insider === "sold" ? -1 : 0, tag: untested(), feature: null });
  return out;
}

function corporate(d: DriverInput): Reading[] {
  const s = d.supply;
  const out: Reading[] = [];
  if (s) {
    const src = "stored SEC filings and share counts (Under $10 context)";
    if (s.dilution) out.push({ key: "dilution", label: "Dilution (offering papers or shares up 20% in a year)", value: s.dilution, src, at: s.at, lean: s.dilution === "seen" ? -1 : 0, tag: untested(), feature: null });
    if (n(s.sharesGrowth)) out.push({ key: "shares", label: "Share count vs a year before", value: pct(s.sharesGrowth), src, at: s.at, lean: s.sharesGrowth >= LINES.dilutionGrowth ? -1 : s.sharesGrowth < -0.02 ? 1 : 0, tag: untested(), feature: null });
    if (n(s.offerings365) && s.offerings365 > 0) out.push({ key: "offerings", label: "Offering papers in the last year", value: String(s.offerings365), src, at: s.at, lean: -1, tag: untested(), feature: null });
    if (s.reverseSplit) out.push({ key: "rsplit", label: "Reverse split", value: `${s.reverseSplit.ratio} on ${s.reverseSplit.day} (${s.reverseSplit.daysAgo} days ago)`, src: "daily chart's split events", at: s.reverseSplit.day, lean: s.reverseSplit.daysAgo <= LINES.reverseSplitDays ? -1 : 0, tag: untested(), feature: null });
    if (n(s.concern) && s.concern > 0) out.push({ key: "concern", label: "Going-concern doubt in filings", value: `${s.concern} filing${s.concern === 1 ? "" : "s"}`, src, at: s.at, lean: -1, tag: untested(), feature: null });
    if (s.listingNotice) out.push({ key: "notice", label: "Exchange listing notice (8-K item 3.01)", value: s.listingNotice, src, at: s.listingNotice, lean: -1, tag: untested(), feature: null });
  }
  if (d.halts && d.halts.count60 > 0) out.push({ key: "halts", label: "Trading halts in the last 60 days", value: `${d.halts.count60}${d.halts.last ? `, last ${d.halts.last}` : ""}`, src: "Nasdaq Trader halts (stored)", at: d.halts.last, lean: 0, tag: untested(), feature: null });
  return out;
}

function news(d: DriverInput): Reading[] {
  const m = d.media;
  if (!m || m.tone === dash) return [];
  return [{ key: "media", label: "Headline tone", value: `${m.tone}${n(m.count) ? ` (${m.count} headlines)` : ""}${m.attention && m.attention !== dash ? ` · attention ${m.attention}` : ""}`, src: "Yahoo headlines", at: m.at, lean: m.tone === "leaning good" ? 1 : m.tone === "leaning bad" ? -1 : 0, tag: untested(), feature: null }];
}

function sector(d: DriverInput): Reading[] {
  const out: Reading[] = [];
  if (d.sectorRel5) out.push({ key: "sectorRel", label: `${d.sector ?? "Sector"} fund vs SPY, 5 sessions`, value: pct(d.sectorRel5.v), src: d.sectorRel5.src, at: d.sectorRel5.at, lean: d.sectorRel5.v >= LINES.sectorLead ? 1 : d.sectorRel5.v <= -LINES.sectorLead ? -1 : 0, tag: untested(), feature: "sectorRel20" });
  return out;
}

const MACRO_LEANS: Record<string, { lean: -1 | 0 | 1; engine: "macro" | "regime" }> = {
  "yield-surge": { lean: -1, engine: "macro" },
  "yield-drop": { lean: 1, engine: "macro" },
  "credit-widening": { lean: -1, engine: "macro" },
  "credit-wide": { lean: -1, engine: "macro" },
  "curve2-inverted": { lean: 0, engine: "macro" },
  "curve3m-inverted": { lean: 0, engine: "macro" },
  "curve-steepening": { lean: 0, engine: "macro" },
  "claims-rising": { lean: -1, engine: "macro" },
  "dollar-strong": { lean: 0, engine: "macro" },
  "oil-spike": { lean: 0, engine: "macro" },
  "oil-slump": { lean: 0, engine: "macro" },
  "vix-high": { lean: -1, engine: "regime" },
  "vix-low": { lean: 1, engine: "regime" },
};

function macroReadings(m: MacroInput | null, engine: "macro" | "regime"): Reading[] {
  if (!m) return [];
  const out: Reading[] = [];
  for (const s of m) for (const st of s.states) {
    const rule = MACRO_LEANS[st.id];
    if (!rule || rule.engine !== engine || st.on !== true) continue;
    out.push({ key: `macro:${st.id}`, label: st.label, value: `${s.name} ${Number.isFinite(s.value) ? s.value.toFixed(2) : dash}`, src: s.id.includes("=") ? "Yahoo" : "FRED (or its saved copy)", at: s.date, lean: rule.lean, tag: untested("Untested — shown as context, not used in any score. Macro states were scored once for the economy page; none is used here."), feature: null });
  }
  if (engine === "regime") {
    const vix = m.find((s) => s.id === "VIXCLS");
    if (vix && !out.some((r) => r.key.startsWith("macro:vix"))) out.push({ key: "vix", label: "VIX", value: vix.value.toFixed(1), src: "FRED (or its saved copy)", at: vix.date, lean: 0, tag: untested(), feature: null });
  }
  return out;
}

const CATALYST_ENGINE: Partial<Record<CatalystKind, EngineId>> = {
  earnings: "fundamentals",
  fomc: "macro",
  cpi: "macro",
  jobs: "macro",
  ppi: "macro",
  pce: "macro",
  gdp: "macro",
  claims: "macro",
  census: "macro",
  auction: "macro",
  "options-expiry": "options",
  "quad-witching": "options",
  "index-rebalance": "institutional",
  split: "corporate",
  lockup: "corporate",
  "ex-dividend": "corporate",
  "dividend-pay": "corporate",
  "eia-petroleum": "sector",
  "eia-gas": "sector",
  wasde: "sector",
  "market-holiday": "regime",
  "half-day": "regime",
};
export const catalystEngine = (k: CatalystKind): EngineId => CATALYST_ENGINE[k] ?? "catalysts";

function catalystReadings(d: DriverInput): Reading[] {
  const company = d.catalysts.filter((c) => c.scope === "company" && c.kind !== "dividend-pay");
  return company.slice(0, 4).map((c) => {
    const days = daysBetween(d.today, c.date);
    const inside10 = c.kind === "earnings" && days >= 0 && days <= 14;
    return { key: `cat:${c.kind}:${c.date}`, label: KIND_WORD[c.kind], value: `${c.date}${c.time ? ` ${c.time}` : ""} (${c.confidence})`, src: c.source, at: c.date, lean: 0 as const, tag: inside10 ? TESTED.earningsWindow : untested(), feature: c.kind === "earnings" ? ("earnings10" as FeatureId) : null };
  });
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

const MISSING: Partial<Record<EngineId, string[]>> = {
  fundamentals: ["Estimate revisions history and margins: no free point-in-time source (sec.gov refuses this site)."],
  institutional: ["13F holdings changes: sec.gov refuses this site; only Nasdaq's insider and forecast tables are read."],
  squeeze: ["Borrow fee and utilization: paid data only.", "Short interest as a share of float: no free float figure."],
  options: ["Dealer gamma and open interest by strike: only the stock page's chain read; not on lists."],
  news: ["GDELT and reddit are refused; only Yahoo headlines are read."],
  microstructure: ["Order book, bid-ask spread and aggressive (taker) volume: paid data only."],
  macro: ["Macro surprise (actual vs consensus): no free consensus figures are read."],
};

/** The twelve cards for one stock (or asset). Coins: crypto readings are left to the crypto pages ("see crypto readings"). */
export function engineCards(d: DriverInput, macro: MacroInput | null): EngineCard[] {
  const by: Record<EngineId, Reading[]> = {
    fundamentals: fundamentals(d),
    institutional: institutional(d),
    squeeze: squeezeReadings(d),
    options: optionsReadings(d),
    technical: technical(d),
    macro: macroReadings(macro, "macro"),
    sector: sector(d),
    news: news(d),
    corporate: corporate(d),
    microstructure: micro(d),
    catalysts: catalystReadings(d),
    regime: macroReadings(macro, "regime"),
  };
  if (d.kind !== "equity" && d.assetReadings?.length) {
    by.institutional = d.assetReadings.map((r, i) => ({ key: `asset:${i}`, label: r.label, value: r.value, src: r.source, at: r.date, lean: r.lean, tag: untested(), feature: null }));
  }
  return ENGINES.map((e) => {
    const applies = d.kind === "equity" || e.coin || (d.kind !== "coin" && e.id === "institutional");
    const readings = applies ? by[e.id].map((r) => settleTag(r, e.id, d.kind, d.secHistory ?? null)) : [];
    const note = !applies ? "n/a" : d.kind === "coin" && ["technical", "options", "news"].includes(e.id) && !readings.length ? "see crypto readings" : null;
    return {
      id: e.id,
      name: e.id === "institutional" && d.kind !== "equity" ? (d.kind === "coin" ? "Flows & funding" : "Positioning & flows") : e.name,
      feeds: e.feeds,
      applies,
      readings,
      missing: applies ? (MISSING[e.id] ?? []) : [],
      bull: readings.filter((r) => r.lean > 0).length,
      bear: readings.filter((r) => r.lean < 0).length,
      note,
    };
  });
}

// ------------------------------------------------------------------ independence

export type Agreement = { bull: number; bear: number; bullClusters: string[][]; bearClusters: string[][]; direction: "bullish" | "bearish" | "mixed" | "none"; bullGroups: Reading[][]; bearGroups: Reading[][] };

/**
 * Agreeing signals counted by cluster, not by reading: readings whose history features correlate at |rho| >= 0.5 across
 * stocks (2026-12-07-drivers-ensemble-history's independence matrix) count once. A reading with no history feature is
 * its own cluster. A cluster with both leans counts for neither.
 */
const MARKET_WIDE: ReadonlySet<string> = new Set(["macro", "regime"]);

export function agreement(cards: readonly EngineCard[], clusters: ReadonlyArray<readonly FeatureId[]>): Agreement {
  const clusterOf = new Map<FeatureId, number>();
  clusters.forEach((c, i) => c.forEach((f) => clusterOf.set(f, i)));
  const groups = new Map<string, Reading[]>();
  // Market-wide engines (macro, risk and regime) read the same for every stock, so they never count as this stock's own
  // agreeing signals; they stay on their cards as context.
  for (const c of cards) for (const r of c.readings) {
    if (r.lean === 0 || MARKET_WIDE.has(c.id)) continue;
    const k = r.feature != null && clusterOf.has(r.feature) ? `c${clusterOf.get(r.feature)}` : `r:${r.key}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const bullClusters: string[][] = [];
  const bearClusters: string[][] = [];
  const bullGroups: Reading[][] = [];
  const bearGroups: Reading[][] = [];
  for (const rs of groups.values()) {
    const up = rs.some((r) => r.lean > 0);
    const down = rs.some((r) => r.lean < 0);
    if (up && !down) {
      bullClusters.push(rs.map((r) => r.label));
      bullGroups.push(rs);
    }
    if (down && !up) {
      bearClusters.push(rs.map((r) => r.label));
      bearGroups.push(rs);
    }
  }
  const bull = bullClusters.length;
  const bear = bearClusters.length;
  return { bull, bear, bullClusters, bearClusters, bullGroups, bearGroups, direction: bull === 0 && bear === 0 ? "none" : bull > bear ? "bullish" : bear > bull ? "bearish" : "mixed" };
}

// ------------------------------------------------------------------ the outlook

export type OutlookLine = { h: Horizon; tested: "passed" | "no edge" | "too few to tell" | "void" | "not run"; chance: number | null; baseRate: number | null; words: string };

/** Live features for the frozen fits, from what a row carries; everything else is filled with the training mean. */
export function liveFeatures(d: DriverInput, dtcRank: number | null, callShareRank: number | null): Partial<FeatureRow> {
  const b = (x: Sourced<boolean> | null) => (x ? (x.v ? 1 : 0) : null);
  const nextEarnings = d.catalysts.find((c) => c.kind === "earnings" && c.scope === "company");
  const daysTo = nextEarnings ? daysBetween(d.today, nextEarnings.date) : null;
  return {
    ret1: d.chg?.v ?? null,
    ret20: d.ret20?.v ?? null,
    fromHigh: d.fromHigh?.v ?? null,
    above20: b(d.above20),
    up5: b(d.up5),
    rvol: d.rvol?.v ?? null,
    rvol2in5: b(d.rvol2in5),
    logDollarVol: d.dollarVol && d.dollarVol.v > 0 ? Math.log(d.dollarVol.v) : null,
    dtcRank: dtcRank ?? (d.squeeze?.dtc != null ? null : 0.5),
    siRising: d.squeeze?.siChange != null ? (d.squeeze.siChange > 0 ? 1 : 0) : d.squeeze?.dtc != null ? null : 0,
    siMissing: d.squeeze?.dtc != null ? 0 : 1,
    callShareRank: callShareRank ?? 0.5,
    optionsMissing: callShareRank == null ? 1 : 0,
    earnings10: daysTo == null ? 0 : daysTo >= 0 && daysTo <= 14 ? 1 : 0,
  };
}

export function outlook(d: DriverInput, h: DriversHistory | null, ranks: { dtc: number | null; calls: number | null } = { dtc: null, calls: null }): OutlookLine[] {
  const horizons: Horizon[] = [1, 5, 10, 30];
  return horizons.map((hz) => {
    const r = h?.status === "scored" ? h.horizons.find((x) => x.h === hz) ?? null : null;
    if (!r) return { h: hz, tested: "not run", chance: null, baseRate: null, words: `${NO_EDGE_WORDS}: the history test has not been scored.` };
    const base = r.baseRate;
    if (r.verdict === "passed" && r.fit && d.kind === "equity") {
      const p = chanceWith(r.fit, FEATURE_IDS, liveFeatures(d, ranks.dtc, ranks.calls));
      return { h: hz, tested: "passed", chance: p, baseRate: base, words: `Calibrated chance of a higher close in ${hz} session${hz === 1 ? "" : "s"}: ${inHundred(p)} (register ${HISTORY_ID}, passed).` };
    }
    return { h: hz, tested: r.verdict, chance: null, baseRate: base, words: `${NO_EDGE_WORDS}. Stocks like this went up ${inHundred(base)} times over ${hz} session${hz === 1 ? "" : "s"} (${h!.coverage.predictedFrom} to ${h!.coverage.predictedTo}, all eligible US stocks).` };
  });
}

// ------------------------------------------------------------------ "when the market may re-value this stock"

export type Revalue = { date: string; what: string; engines: EngineId[]; source: string; confidence: string };

/** Dated catalysts in the next 30 days beside the engines each would test. Display only. */
export function revalueList(d: DriverInput, days = 30): Revalue[] {
  return d.catalysts
    .filter((c) => {
      const k = daysBetween(d.today, c.date);
      return k >= 0 && k <= days;
    })
    .map((c) => {
      const eng = catalystEngine(c.kind);
      const engines: EngineId[] = c.kind === "earnings" ? ["fundamentals", "institutional", "options"] : c.kind === "fomc" || c.kind === "cpi" ? ["macro", "regime", "sector"] : [eng];
      return { date: c.date, what: `${KIND_WORD[c.kind]}${c.scope === "company" ? "" : ` (${c.scope})`}${c.time ? `, ${c.time}` : ""}`, engines, source: c.source, confidence: c.confidence };
    });
}

// ------------------------------------------------------------------ the compact strip, filters and sorting

export type Strip = {
  symbol: string;
  bull: number;
  bear: number;
  direction: Agreement["direction"];
  nextCatalyst: { date: string; what: string; days: number } | null;
  squeezeStage: number | null;
  squeezeScore: number | null;
  dilution90: boolean | null;
  outlook5: OutlookLine | null;
  /** The weighted lean (2026-12-07-drivers-weighted-history), set by the panel; absent where not computed. */
  call?: DriversCall | null;
  /** The readings behind the counts, for the hover card: one group per independent signal (readings that move together
   *  count once), and the market-wide readings that are shown but never counted. */
  detail: { bull: Reading[][]; bear: Reading[][]; marketWide: Reading[]; mixed: Reading[][] };
};

export function stripOf(d: DriverInput, cards: readonly EngineCard[], h: DriversHistory | null): Strip {
  const ag = agreement(cards, h?.clusters ?? []);
  const own = d.catalysts.find((c) => c.scope === "company" && c.kind !== "dividend-pay" && daysBetween(d.today, c.date) >= 0) ?? d.catalysts.find((c) => daysBetween(d.today, c.date) >= 0 && ["fomc", "cpi", "jobs", "quad-witching", "options-expiry"].includes(c.kind)) ?? null;
  const offer = d.supply ? (d.supply.dilution === "seen" ? true : d.supply.dilution === "none seen" ? false : null) : null;
  return {
    symbol: d.symbol,
    bull: ag.bull,
    bear: ag.bear,
    direction: ag.direction,
    nextCatalyst: own ? { date: own.date, what: KIND_WORD[own.kind], days: daysBetween(d.today, own.date) } : null,
    squeezeStage: d.squeeze ? d.squeeze.stagesOn : null,
    squeezeScore: d.squeeze?.score ?? null,
    dilution90: offer,
    outlook5: outlook(d, h).find((o) => o.h === 5) ?? null,
    detail: { bull: ag.bullGroups, bear: ag.bearGroups, marketWide: cards.filter((c) => MARKET_WIDE.has(c.id)).flatMap((c) => c.readings.filter((r) => r.lean !== 0)), mixed: mixedGroups(cards, h?.clusters ?? []) },
  };
}

/** Clusters whose readings lean both ways: they count for neither side, and the hover card says so. */
function mixedGroups(cards: readonly EngineCard[], clusters: ReadonlyArray<readonly FeatureId[]>): Reading[][] {
  const clusterOf = new Map<FeatureId, number>();
  clusters.forEach((c, i) => c.forEach((f) => clusterOf.set(f, i)));
  const groups = new Map<string, Reading[]>();
  for (const c of cards) for (const r of c.readings) {
    if (r.lean === 0 || MARKET_WIDE.has(c.id)) continue;
    const k = r.feature != null && clusterOf.has(r.feature) ? `c${clusterOf.get(r.feature)}` : `r:${r.key}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()].filter((rs) => rs.some((r) => r.lean > 0) && rs.some((r) => r.lean < 0));
}

export type DriverFilters = { squeezeStage2: boolean; catalyst10: boolean; independent3: boolean; noDilution: boolean };
export const NO_FILTERS: DriverFilters = { squeezeStage2: false, catalyst10: false, independent3: false, noDilution: false };
export const FILTER_WORDS: Record<keyof DriverFilters, string> = {
  squeezeStage2: "Squeeze stage ≥ 2",
  catalyst10: "Catalyst within 10 days",
  independent3: "≥ 3 independent signals agree",
  noDilution: "No dilution seen (no offering filed in a year, shares up under 20%)",
};

export function passesFilters(s: Strip, f: DriverFilters): boolean {
  if (f.squeezeStage2 && !((s.squeezeStage ?? 0) >= 2)) return false;
  if (f.catalyst10 && !(s.nextCatalyst && s.nextCatalyst.days <= 10)) return false;
  if (f.independent3 && !(Math.max(s.bull, s.bear) >= 3 && s.direction !== "mixed")) return false;
  if (f.noDilution && s.dilution90 !== false) return false;
  return true;
}

export type DriverSort = "symbol" | "agree" | "bull" | "bear" | "catalyst" | "squeeze" | "price" | "ret20" | "dollarVol";
export const SORT_WORDS: Record<DriverSort, string> = {
  agree: "Independent signals agreeing",
  bull: "Bullish forces",
  bear: "Bearish forces",
  catalyst: "Next catalyst (soonest)",
  squeeze: "Squeeze score",
  price: "Price",
  ret20: "20-session change",
  dollarVol: "Dollar volume",
  symbol: "Symbol",
};

export function sortDrivers<T extends { d: DriverInput; s: Strip }>(rows: readonly T[], key: DriverSort, desc = true): T[] {
  const val = (r: T): number | string | null => {
    switch (key) {
      case "symbol":
        return r.d.symbol;
      case "agree":
        return Math.max(r.s.bull, r.s.bear) * (r.s.direction === "mixed" || r.s.direction === "none" ? 0 : 1);
      case "bull":
        return r.s.bull;
      case "bear":
        return r.s.bear;
      case "catalyst":
        return r.s.nextCatalyst ? -r.s.nextCatalyst.days : null;
      case "squeeze":
        return r.s.squeezeScore;
      case "price":
        return r.d.price?.v ?? null;
      case "ret20":
        return r.d.ret20?.v ?? null;
      case "dollarVol":
        return r.d.dollarVol?.v ?? null;
    }
  };
  const sign = desc ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x == null && y == null) return a.d.symbol.localeCompare(b.d.symbol);
    if (x == null) return 1;
    if (y == null) return -1;
    if (typeof x === "string" || typeof y === "string") return sign * String(x).localeCompare(String(y));
    return x === y ? a.d.symbol.localeCompare(b.d.symbol) : sign * (x - y);
  });
}

export { CLUSTER_RHO };
