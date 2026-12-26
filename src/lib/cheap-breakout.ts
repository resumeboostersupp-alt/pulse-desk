// The "Under $10" page's breakout checklist: the chart detectors from breakout-rules.ts read on each listed stock,
// the owner's "fuel / spark / confirmation" gates, the 5-day FINRA short-sale share, and the EXPLODE_1D / EXPLODE_RUN
// outcomes of the flags still running. Pure: no network, no database, no clock.
//
// DISPLAY ONLY. Nothing here feeds the registered cheap lists (2026-12-02-cheap-stock-jump), the growth lists
// (2026-12-02-cheap-growth-forward), the breakout tests (2026-12-05-breakout-rules-history / -forward), their flag
// rules, grading or verdicts. Each gate item carries its own test status; none of the gates, alone or together, has
// been tested as a sign of where a price goes. The detectors are THE functions the breakout test called, so a rule's
// status shown here is the status of exactly what is read here.
//
// Definitions (the owner's research doc, 2026-12-05, "Explosive Moves"):
//   EXPLODE_1D   a daily return at or above the mean + 3 standard deviations of the 60 daily returns before it.
//   EXPLODE_RUN  a close at least 50% above an earlier close at most 5 sessions before it.
import {
  finishDay,
  lastFire,
  parseYahooBars,
  readDay,
  RULE,
  type DayRaw,
  type EventId,
  type RuleId,
  type Stage,
} from "./breakout-rules.ts";
import type { ContextRow } from "./cheap-context.ts";
import { signedFixed } from "./signed-text.ts";
import { correctionSentence } from "./sig1/correction.ts";

/** The chart rules' registered history test (src/lib/breakout-results.ts). */
export const BREAKOUT_HISTORY_ID = "2026-12-05-breakout-rules-history";

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const DAY_MS = 86400_000;
const daysApart = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export const EXPLODE = { sdLookback: 60, sdMultiple: 3, run: 0.5, runSessions: 5 } as const;
/** Daily bars kept per stock for the running flags' outcomes: 20 sessions of a flag's window, its flag day, and spare. */
export const DAILY_KEPT = 30;

// ------------------------------------------------------------------ the chart digest (made in the collector)

/** The rules read here: the breakout test's rules that need no cross-section rank and no earnings calendar. */
export const CHECK_RULES: readonly RuleId[] = ["highTightFlag", "vcp", "flatBase", "cupHandle", "ascTriangle", "stage2Start", "donchian20", "donchian55", "atrExpansion", "pocketPivot", "rvol2", "gapOnVolume", "accumulation"];

export type BreakoutDigest = {
  /** The newest bar read and its close. */
  day: string;
  close: number;
  bars: number;
  stage: Stage | null;
  /** Each rule over the last 5 sessions (events) or on the newest bar (states): true, false, or absent when it could not be read. */
  flags: Partial<Record<RuleId, boolean>>;
  /** The most recent day each event fired in the last 5 sessions. */
  fired: Partial<Record<RuleId, string>>;
  /** Bases forming on the newest bar (no breakout yet). */
  setups: Partial<Record<"vcp" | "flatBase" | "cupHandle" | "highTightFlag" | "ascTriangle", boolean>>;
  /** Newest bar: volume over the 50-session average; open against the prior close; the day's return. */
  rvol: number | null;
  gap: number | null;
  ret1: number | null;
  /** The largest one-day return in the last 21 sessions, and its day (the "MAX" figure). */
  max21: { day: string; ret: number } | null;
  /** The last DAILY_KEPT bars, oldest first: [day, close, the EXPLODE_1D bar for that day's return or null]. */
  daily: Array<[string, number, number | null]>;
};

/** Mean + 3 SD (sample) of the 60 daily returns before bar t. Null without 61 earlier bars. */
export function explodeBar(close: readonly number[], t: number): number | null {
  const n = EXPLODE.sdLookback;
  if (t - n - 1 < 0) return null;
  let s = 0;
  let s2 = 0;
  for (let i = t - n; i < t; i++) {
    const r = close[i] / close[i - 1] - 1;
    if (!ok(r)) return null;
    s += r;
    s2 += r * r;
  }
  const mean = s / n;
  const v = (s2 - n * mean * mean) / (n - 1);
  return mean + EXPLODE.sdMultiple * Math.sqrt(Math.max(0, v));
}

/**
 * The Yahoo chart answer (already fetched for the context) to the digest. Null when it is not the known shape.
 * audit26 (register 2026-12-26-audit26-squeeze-under10-chart-for-session): with `through` (the last session settled when
 * the chart was read), a bar of a later session (one still trading) is left out, so the newest bar is a finished one.
 */
export function breakoutDigest(json: unknown, through?: string): BreakoutDigest | null {
  const b = parseYahooBars(json, "equity", through);
  if (!b || b.close.length < 2) return null;
  const t = b.close.length - 1;
  const window: DayRaw[] = [];
  for (let k = Math.max(1, t - RULE.eventWindow + 1); k <= t; k++) window.push(readDay(b, k, "equity", null));
  const read = finishDay(window, { rs: null, r63: null, r126: null }, "equity", false);
  const flags: BreakoutDigest["flags"] = {};
  const fired: BreakoutDigest["fired"] = {};
  for (const id of CHECK_RULES) {
    const v = read[id];
    if (v == null) continue;
    flags[id] = v;
    if (v && id !== "accumulation") {
      const f = lastFire(window, id as EventId);
      if (f) fired[id] = f.day;
    }
  }
  const last = window[window.length - 1];
  const setups: BreakoutDigest["setups"] = {};
  for (const [k, v] of Object.entries(last.setups)) if (v != null) setups[k as keyof BreakoutDigest["setups"]] = v;
  let max21: BreakoutDigest["max21"] = null;
  for (let i = Math.max(1, t - 20); i <= t; i++) {
    const r = b.close[i] / b.close[i - 1] - 1;
    if (ok(r) && (!max21 || r > max21.ret)) max21 = { day: b.days[i], ret: r };
  }
  const daily: BreakoutDigest["daily"] = [];
  for (let i = Math.max(0, t - DAILY_KEPT + 1); i <= t; i++) {
    const bar = explodeBar(b.close, i);
    daily.push([b.days[i], b.close[i], bar == null ? null : Math.round(bar * 1e5) / 1e5]);
  }
  return {
    day: b.days[t],
    close: b.close[t],
    bars: b.close.length,
    stage: last.stage,
    flags,
    fired,
    setups,
    rvol: last.rvol,
    gap: b.close[t - 1] > 0 ? b.open[t] / b.close[t - 1] - 1 : null,
    ret1: b.close[t] / b.close[t - 1] - 1,
    max21,
    daily,
  };
}

// ------------------------------------------------------------------ EXPLODE outcomes of a running flag

export type ExplodeSoFar = {
  /** "read": the chart covers the flag day; "no chart": none stored; "not covered": the stored bars do not reach back to the flag day. */
  status: "read" | "no chart" | "not covered";
  /** The newest bar looked at, and the sessions after the flag day it covers. */
  through: string | null;
  sessions: number;
  /** The first day after the flag day whose return reached its EXPLODE_1D bar. */
  oneDay: { day: string; ret: number; bar: number } | null;
  /** The first close at least 50% above a close (on or after the flag day) at most 5 sessions earlier. */
  run: { from: string; to: string; ret: number } | null;
};

/** EXPLODE_1D and EXPLODE_RUN after `flagDay`, from a digest's daily bars (split-adjusted closes). */
export function explodeSince(daily: BreakoutDigest["daily"] | null | undefined, flagDay: string): ExplodeSoFar {
  if (!daily || !daily.length) return { status: "no chart", through: null, sessions: 0, oneDay: null, run: null };
  const k = daily.findIndex((d) => d[0] === flagDay);
  if (k < 0) return { status: "not covered", through: daily[daily.length - 1][0], sessions: 0, oneDay: null, run: null };
  let oneDay: ExplodeSoFar["oneDay"] = null;
  for (let i = k + 1; i < daily.length && !oneDay; i++) {
    const bar = daily[i][2];
    const r = daily[i][1] / daily[i - 1][1] - 1;
    if (bar != null && ok(r) && r >= bar) oneDay = { day: daily[i][0], ret: r, bar };
  }
  let run: ExplodeSoFar["run"] = null;
  for (let j = k + 1; j < daily.length && !run; j++) {
    for (let i = Math.max(k, j - EXPLODE.runSessions); i < j; i++) {
      const r = daily[j][1] / daily[i][1] - 1;
      if (ok(r) && r >= EXPLODE.run) {
        run = { from: daily[i][0], to: daily[j][0], ret: r };
        break;
      }
    }
  }
  return { status: "read", through: daily[daily.length - 1][0], sessions: daily.length - 1 - k, oneDay, run };
}

// ------------------------------------------------------------------ the 5-day FINRA short-sale share

/** One stored FINRA file, cut to the page's stocks: symbol → [short sales, total volume]; null when FINRA had no file. */
export type FinraDay = { day: string; v: Record<string, [number, number]> | null };
export const SHORT_DAYS = 5;

/** The list's session and the four sessions before it: the files the 5-day average is made of. `prev` gives the session before a day. */
export function finraWanted(latest: string, prev: (day: string) => string): string[] {
  const out = [latest];
  while (out.length < SHORT_DAYS) out.push(prev(out[out.length - 1]));
  return out;
}

/** The next file to ask for: the list's session first, then the newest missing older one. Null when all are stored. */
export function nextFinraDay(wanted: readonly string[], stored: readonly FinraDay[] | undefined): string | null {
  const have = new Set((stored ?? []).map((d) => d.day));
  return wanted.find((d) => !have.has(d)) ?? null;
}

/** Keeps the wanted days only, newest first. */
export function keepFinraDays(days: readonly FinraDay[], wanted: readonly string[]): FinraDay[] {
  const want = new Set(wanted);
  const seen = new Set<string>();
  return [...days].filter((d) => want.has(d.day) && !seen.has(d.day) && seen.add(d.day)).sort((a, b) => b.day.localeCompare(a.day));
}

export type ShortFive = { share: number; files: number; from: string; to: string };

/** Short sales over total volume across the stored files (volume-weighted). Null when the stock is in none of them. */
export function shortFive(symbol: string, days: readonly FinraDay[] | undefined): ShortFive | null {
  let s = 0;
  let t = 0;
  const used: string[] = [];
  for (const d of days ?? []) {
    const r = d.v?.[symbol];
    if (!r || !ok(r[0]) || !ok(r[1]) || r[1] <= 0) continue;
    s += r[0];
    t += r[1];
    used.push(d.day);
  }
  if (!t) return null;
  used.sort();
  return { share: s / t, files: used.length, from: used[0], to: used[used.length - 1] };
}

// ------------------------------------------------------------------ fuel, spark, confirmation

/** The fixed lines a gate item is "lit" at. Display lines, chosen 2026-12-05; none is a tested threshold. */
export const GATE = {
  /** Days to cover: the breakout radar's own "crowded short" line. */
  dtc: RULE.crowdedShortDays,
  /** Short-sale share (5-day): the page's own "high" line. About half is common. */
  shortShare: 0.5,
  /** Call share of the day's option contracts: the Options tab's "leans calls" line. */
  callShare: 0.7,
  /** Market value under this is "small" (a practitioner convention for thin supply). */
  smallCap: 300e6,
  /** A filing in the last 14 days counts as a dated spark. */
  catalystDays: 14,
  /** Relative volume and gap: the breakout rules' own lines (rvol2; gapOnVolume's 10% gap). */
  rvol: RULE.rvolMin,
  gap: RULE.epGap,
} as const;

/** A: peer-reviewed, large sample. B: working paper or vendor study with data and method. C: practitioner convention. Our own test status outranks the grade. */
export type Grade = "A" | "B" | "C";

export type GateItem = {
  key: string;
  label: string;
  value: string;
  /** true: past its line; false: read and not past it; null: not read ("–"). */
  lit: boolean | null;
  grade: Grade;
  /** The site's own test status, in plain words. */
  test: string;
  /** Where the figure comes from and as of when. */
  source: string;
};

export type Gate = { id: "fuel" | "spark" | "confirm"; title: string; blurb: string; items: GateItem[]; lit: number; read: number };

/** The short-interest figures the loader hands over (FINRA consolidated short interest, the newest complete report). */
export type DtcRead = { date: string; daysToCover: number | null; short: number; adv: number | null; change: number | null; firstSeen: string };

export type GateInput = {
  ctx: ContextRow | null;
  dtc: DtcRead | null;
  short5: ShortFive | null;
  digest: BreakoutDigest | null;
  /** The options lean on the newest stored OCC day (from the shared reader or the page's own read). */
  lean: { day: string | null; callShare: number | null; word: string } | null;
  /** Test status words for the call lean, and for the relative-volume and gap rules (from the registered results). */
  tests: { lean: string; rvol2: string; gapOnVolume: string };
  today: string;
};

const pct0 = (x: number) => `${Math.round(x * 100)}%`;
const signed1 = (x: number) => `${signedFixed(x * 100, 1)}%`;
const money = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(0)}M` : `$${Math.round(x / 1e3)}K`);

const NOT_TESTED = "Not tested here.";

/** The three gates for one stock. Every missing figure reads "–" and counts as not read. */
export function cheapGates(g: GateInput): Gate[] {
  const c = g.ctx;
  const fuel: GateItem[] = [
    {
      key: "dtc",
      label: `Days to cover ${GATE.dtc} or more`,
      value: g.dtc?.daysToCover != null ? `${g.dtc.daysToCover.toFixed(1)} days` : "–",
      lit: g.dtc?.daysToCover != null ? g.dtc.daysToCover >= GATE.dtc : null,
      grade: "A",
      test: `${NOT_TESTED} Published studies find heavily shorted stocks have usually done WORSE afterwards, so this is fuel that more often burns the other way.`,
      source: g.dtc ? `FINRA short interest settled ${g.dtc.date}, first read here ${g.dtc.firstSeen.slice(0, 10)} (the report is used only from the day it was published and read).` : "No FINRA short-interest report read for this stock yet.",
    },
    {
      key: "short5",
      label: `Short-sale share ${pct0(GATE.shortShare)} or more, 5 sessions`,
      value: g.short5 ? `${pct0(g.short5.share)}${g.short5.files < SHORT_DAYS ? ` (${g.short5.files} of ${SHORT_DAYS} files)` : ""}` : c?.shortShare != null ? `${pct0(c.shortShare)} (1 day)` : "–",
      lit: g.short5 ? g.short5.share >= GATE.shortShare : c?.shortShare != null ? c.shortShare >= GATE.shortShare : null,
      grade: "B",
      test: `${NOT_TESTED} About half of off-exchange volume is short sales on an ordinary day (market makers filling orders); it is not shares held short.`,
      source: g.short5 ? `FINRA daily short-sale volume files ${g.short5.from === g.short5.to ? g.short5.from : `${g.short5.from} to ${g.short5.to}`}.` : c?.shortDay ? `FINRA daily short-sale volume file ${c.shortDay}.` : "Not in FINRA's files read so far.",
    },
    {
      key: "calls",
      label: `Options ${pct0(GATE.callShare)} or more calls`,
      value: g.lean?.callShare != null ? `${pct0(g.lean.callShare)} calls` : g.lean?.word ? g.lean.word : "–",
      lit: g.lean?.callShare != null ? g.lean.callShare >= GATE.callShare : null,
      grade: "B",
      test: g.tests.lean,
      source: g.lean?.day ? `OCC daily option volume, ${g.lean.day} (contracts; OCC does not say who bought or whether a trade opened a position).` : "No stored OCC day for this stock.",
    },
    {
      key: "small",
      label: `Market value under ${money(GATE.smallCap)}`,
      value: c?.marketCap != null ? money(c.marketCap) : "–",
      lit: c?.marketCap != null ? c.marketCap < GATE.smallCap : null,
      grade: "C",
      test: `${NOT_TESTED} A convention for thin supply; the free float itself is not read.`,
      source: c?.marketCapBasis === "shares × close" ? "Shares on file with the SEC × the newest close." : c?.marketCapBasis === "list build" ? "The cheap list's build figure (2026-12-02)." : "Not known.",
    },
  ];

  const recent = (date: string | null | undefined) => !!date && daysApart(date, g.today) >= 0 && daysApart(date, g.today) <= GATE.catalystDays;
  const f = c?.filings ?? null;
  const eightK = f?.lastEightK ?? null;
  const offer = f?.offerings[0] ?? null;
  const notice = f?.listingNotice ?? null;
  const results = eightK && eightK.items.includes("2.02");
  const spark: GateItem[] = [
    {
      key: "8k",
      label: `An 8-K in the last ${GATE.catalystDays} days`,
      value: eightK ? `${eightK.date}${results ? " (results, item 2.02)" : eightK.items.length ? ` (items ${eightK.items.join(", ")})` : ""}` : "–",
      lit: f ? recent(eightK?.date) : null,
      grade: "C",
      test: `${NOT_TESTED} A dated event is what turns fuel into a move in the doc's account; whether it does here is unmeasured.`,
      source: f ? "The company's filing list at the SEC." : "The SEC filing list has not been read for this stock.",
    },
    {
      key: "offering",
      label: `An offering paper in the last ${GATE.catalystDays} days`,
      value: offer ? `${offer.form}, ${offer.date}` : f ? "none in a year" : "–",
      lit: f ? recent(offer?.date) : null,
      grade: "A",
      test: `${NOT_TESTED} A sale of new shares adds supply; studies find prices usually fall around offerings. A warning more than a spark.`,
      source: f ? "S-1, S-3, F-1, F-3 and 424B prospectuses on the SEC filing list." : "Not read.",
    },
    {
      key: "notice",
      label: `A listing notice in the last ${GATE.catalystDays} days`,
      value: notice ? notice.date : f ? "none in a year" : "–",
      lit: f ? recent(notice?.date) : null,
      grade: "C",
      test: `${NOT_TESTED} Usually a minimum bid price warning, often followed by a reverse split.`,
      source: f ? "8-K item 3.01 on the SEC filing list." : "Not read.",
    },
  ];

  const d = g.digest;
  const confirm: GateItem[] = [
    {
      key: "rvol",
      label: `Volume ${GATE.rvol}x its 50-session average`,
      value: d?.rvol != null ? `${d.rvol.toFixed(1)}x on ${d.day}` : "–",
      lit: d?.rvol != null ? d.rvol >= GATE.rvol : null,
      grade: "C",
      test: g.tests.rvol2,
      source: d ? `Yahoo daily bars to ${d.day}.` : "No chart read yet.",
    },
    {
      key: "gap",
      label: `Opened ${pct0(GATE.gap)} or more above the prior close`,
      value: d?.gap != null ? `${signed1(d.gap)} on ${d.day}` : "–",
      lit: d?.gap != null ? d.gap >= GATE.gap : null,
      grade: "C",
      test: g.tests.gapOnVolume,
      source: d ? `Yahoo daily bars to ${d.day} (the open against the close before).` : "No chart read yet.",
    },
  ];

  const tally = (items: GateItem[]) => ({ lit: items.filter((i) => i.lit === true).length, read: items.filter((i) => i.lit != null).length });
  return [
    { id: "fuel", title: "Fuel", blurb: "Forced or price-insensitive buying into thin supply: shorts who may have to buy back, call buyers whose dealers hedge, few shares.", items: fuel, ...tally(fuel) },
    { id: "spark", title: "Spark", blurb: "A dated event on file.", items: spark, ...tally(spark) },
    { id: "confirm", title: "Confirmation", blurb: "The tape: heavy volume and a gap on the newest bar.", items: confirm, ...tally(confirm) },
  ];
}

/** The base-rate warnings from the owner's research doc, in plain words, shown above every gate. */
export const WARNINGS: readonly string[] = [
  "Heavily shorted stocks have usually fallen afterwards, not squeezed. A high days-to-cover is more often a warning than fuel.",
  "Stocks with an extreme one-day jump have tended to do worse over the following month (the \"MAX\" effect).",
  "Lists of the day's biggest winners have lagged the market by about 1.6% a month. This checklist runs on a list of movers, so that applies here too.",
  "The average short squeeze fades within about 7 sessions.",
  "Setups are fuel, not timers: most never ignite, and a gate being lit is not a forecast.",
];

/** The biggest one-day rise in the last 21 sessions, as a fact with the MAX warning beside it. Null when none rose. */
export function maxWords(d: BreakoutDigest | null): string | null {
  if (!d?.max21 || !(d.max21.ret > 0)) return null;
  return `Biggest one-day rise in the last 21 sessions: ${signed1(d.max21.ret)} on ${d.max21.day}. The bigger that figure, the more such stocks have tended to lag the next month.`;
}

/** One line on what the breakout history test found, built from the registered results' statuses (never typed in). */
export function setupsLine(rules: ReadonlyArray<{ id: string; label: string; state: string; beatAverage: boolean }>): string {
  const passed = rules.filter((r) => r.state === "pass");
  const tested = rules.filter((r) => r.state !== "not-read" && r.state !== "untested").length;
  if (!tested) return "The chart rules have not been tested on history yet.";
  if (!passed.length) return `Of the ${tested} chart rules read here, none came before sharp rises more often than stocks that swing as hard, on history.`;
  const beat = passed.filter((r) => r.beatAverage);
  return `Of the ${tested} chart rules read here, ${passed.map((r) => r.label).join(" and ")} came before sharp rises more often than stocks that swing as hard, on history; ${beat.length === passed.length ? "it also beat the average return" : beat.length ? `only ${beat.map((r) => r.label).join(" and ")} also beat the average return` : passed.length === 1 ? "it did not beat the average return" : "none of them beat the average return"}.${correctionSentence(BREAKOUT_HISTORY_ID)} The rest did not pass.`;
}
