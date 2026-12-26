// models9 (prediction models round 9 of 40, 2026-12-26; focus G1): our own chance on Kalshi's yearly global temperature
// question (series KXGTEMP), register 2026-12-26-models9-gtemp-ytd-forward, version gtemp-ytd-v1. Before, the card said
// "No finished global temperature for this year is wired in" although NASA GISTEMP (feed:s4-gistemp) and Copernicus
// ERA5 daily (feed:s4-era5-daily) were already kept. This turns the two kept copies into the year's figure so far, an
// estimate of the months NASA has not published yet, and a chance per contract. It speaks only when the contract's own
// rule names NASA (GISS / GISTEMP) as its first source. The exchange price is never read. Pure. Not advice.
import { normCdf } from "../harness.ts";

/** Frozen with the register entry (2026-12-26-models9-gtemp-ytd-forward); any change is a new version. */
export const GTEMP_V1 = Object.freeze({
  version: "gtemp-ytd-v1",
  /** Complete months before the year's first missing month used for the ERA5 -> GISTEMP offset. */
  offsetMonths: 24,
  minOffsetMonths: 12,
  /** ERA5 days a complete offset month needs. */
  fullMonthDays: 28,
  /** ERA5 days of a missing month needed to estimate it from its own days. */
  minMonthDays: 7,
  /** sd (C) of the unobserved part of a month around the observed part's mean. */
  restSd: 0.15,
  /** sd (C) of NASA's revisions and two-decimal rounding of the year's figure. */
  revisionSd: 0.02,
  minKnownMonths: 9,
  /** Days of ERA5 averaged for a missing month with too few of its own days. */
  recentDays: 30,
  clip: [0.005, 0.995] as const,
});

export type GistempMonth = { month: string; value: number };
export type Era5Anomaly = { date: string; anomaly: number };
export type GtempMarket = {
  ticker?: string;
  title?: string;
  yes_sub_title?: string;
  rules_primary?: string;
  rules_secondary?: string;
  strike_type?: string | null;
  floor_strike?: number | null;
  cap_strike?: number | null;
};

/** The year's figure, computed once per card. */
export type GtempYear = {
  year: number;
  ytd: number;
  sd: number;
  known: number;
  /** Mean of the months NASA has published (C against 1951-1980). */
  knownMean: number;
  /** Estimates of the months not yet published, in month order. */
  estimates: Array<{ month: string; value: number; days: number }>;
  record: { year: number; value: number } | null;
  offset: number;
  offsetSd: number;
  offsetN: number;
  era5Last: string | null;
};

export type GtempFields =
  | { oursGtemp: number; gtempYtd: number; gtempSd: number; gtempLine: number; gtempRecordYear: number | null; gtempMonths: number; gtempEra5Last: string | null; gtempOffset: number; gtempVersion: string }
  | { oursGtemp: null; gtempWhy: string; gtempVersion: string };

const r4 = (x: number) => Math.round(x * 10000) / 10000;
const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

/** The year an event ticker names: KXGTEMP-26 -> 2026, KXGTEMP-2027 -> 2027; null when it names none. */
export function gtempYear(eventId: string): number | null {
  const m = String(eventId ?? "").match(/-(\d{4}|\d{2})(?:-|$)/);
  if (!m) return null;
  const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  return y >= 1990 && y <= 2100 ? y : null;
}

const SOURCES: Array<[string, RegExp]> = [
  ["NASA", /\b(NASA|GISS|GISTEMP)\b/i],
  ["NOAA", /\b(NOAA|NCEI|National Centers for Environmental Information)\b/i],
  ["Copernicus", /\b(Copernicus|ERA5|C3S|ECMWF)\b/i],
  ["Berkeley Earth", /\bBerkeley Earth\b/i],
  ["HadCRUT", /\b(HadCRUT|Met Office)\b/i],
  ["WMO", /\b(WMO|World Meteorological Organi[sz]ation)\b/i],
  ["JMA", /\b(JMA|Japan Meteorological Agency)\b/i],
];

/** The first source a rule names (rules_primary, then rules_secondary), or null when it names none of the known ones. */
export function firstSource(m: Pick<GtempMarket, "rules_primary" | "rules_secondary">): string | null {
  for (const text of [m.rules_primary, m.rules_secondary]) {
    if (typeof text !== "string" || !text) continue;
    let best: [string, number] | null = null;
    for (const [name, re] of SOURCES) {
      const at = text.search(re);
      if (at >= 0 && (best == null || at < best[1])) best = [name, at];
    }
    if (best) return best[0];
  }
  return null;
}

/** What a contract asks: the record, or above / below a strike (C). Null when it is neither. */
export function contractLine(m: GtempMarket): { kind: "record" } | { kind: "above" | "below"; strike: number } | null {
  if (m.strike_type === "greater" && Number.isFinite(m.floor_strike)) return { kind: "above", strike: Number(m.floor_strike) };
  if (m.strike_type === "less" && Number.isFinite(m.cap_strike)) return { kind: "below", strike: Number(m.cap_strike) };
  if (m.strike_type && m.strike_type !== "custom" && m.strike_type !== "structured") return null;
  const text = [m.title, m.yes_sub_title, m.rules_primary].filter((x) => typeof x === "string").join(" ");
  return /\b(hottest|warmest)\b/i.test(text) ? { kind: "record" } : null;
}

/**
 * The year's GISTEMP figure from the kept copies known at `now` (ms): the published months, the missing ones from ERA5
 * days plus the mean GISTEMP-minus-ERA5 offset of the previous 24 complete months. A string says why it cannot be made.
 */
export function gtempYearFigure(year: number, gistemp: readonly GistempMonth[], era5: readonly Era5Anomaly[], now: number, P = GTEMP_V1): GtempYear | string {
  if (!gistemp.length) return "no kept GISTEMP copy";
  if (!era5.length) return "no kept ERA5 copy";
  const today = new Date(now).toISOString().slice(0, 10);
  const g = new Map<string, number>();
  for (const r of gistemp) if (/^\d{4}-\d{2}/.test(r.month) && Number.isFinite(r.value)) g.set(r.month.slice(0, 7), r.value);
  const days = era5.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.date <= today && Number.isFinite(d.anomaly)).sort((a, b) => a.date.localeCompare(b.date));
  if (!days.length) return "no ERA5 day kept before the write";
  const byMonth = new Map<string, number[]>();
  for (const d of days) {
    const k = d.date.slice(0, 7);
    const list = byMonth.get(k) ?? [];
    list.push(d.anomaly);
    byMonth.set(k, list);
  }
  const knownVals: number[] = [];
  const missing: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const v = g.get(ym(year, m));
    if (v == null) missing.push(m);
    else knownVals.push(v);
  }
  if (knownVals.length < P.minKnownMonths) return `only ${knownVals.length} of ${year}'s months are published by NASA`;
  // The offset: the 24 complete months before the year's first missing month (or before next January).
  const firstMissing = missing.length ? missing[0] : 13;
  const offs: number[] = [];
  let y = year;
  let m = firstMissing - 1;
  for (let i = 0; i < 120 && offs.length < P.offsetMonths; i++) {
    if (m < 1) {
      y -= 1;
      m = 12;
    }
    const gv = g.get(ym(y, m));
    const ev = byMonth.get(ym(y, m));
    if (gv != null && ev && ev.length >= P.fullMonthDays) offs.push(gv - mean(ev));
    m -= 1;
  }
  if (offs.length < P.minOffsetMonths) return `only ${offs.length} months hold both series (${P.minOffsetMonths} needed)`;
  const o = mean(offs);
  const s = Math.sqrt(offs.reduce((acc, x) => acc + (x - o) ** 2, 0) / (offs.length - 1));
  const lastDay = days[days.length - 1].date;
  const recent = days.filter((d) => Date.parse(d.date) > now - P.recentDays * 86400000).map((d) => d.anomaly);
  const estimates: GtempYear["estimates"] = [];
  let varSum = 0;
  for (const mm of missing) {
    const own = byMonth.get(ym(year, mm)) ?? [];
    const D = daysIn(year, mm);
    if (own.length >= P.minMonthDays) {
      estimates.push({ month: ym(year, mm), value: mean(own) + o, days: own.length });
      varSum += s * s + ((D - own.length) / D) ** 2 * P.restSd ** 2;
    } else {
      if (!recent.length) return `no ERA5 day in the last ${P.recentDays} days before the write`;
      estimates.push({ month: ym(year, mm), value: mean(recent) + o, days: own.length });
      varSum += s * s + P.restSd ** 2;
    }
  }
  const ytd = (knownVals.reduce((a, x) => a + x, 0) + estimates.reduce((a, e) => a + e.value, 0)) / 12;
  const sd = Math.sqrt(varSum / 144 + P.revisionSd ** 2);
  // The record: the highest twelve-month mean of an earlier year with all twelve months kept.
  let record: GtempYear["record"] = null;
  const years = new Set([...g.keys()].map((k) => Number(k.slice(0, 4))));
  for (const yy of years) {
    if (yy >= year) continue;
    const vals: number[] = [];
    for (let k = 1; k <= 12; k++) {
      const v = g.get(ym(yy, k));
      if (v != null) vals.push(v);
    }
    if (vals.length === 12 && (record == null || mean(vals) > record.value)) record = { year: yy, value: mean(vals) };
  }
  return { year, ytd, sd, known: knownVals.length, knownMean: mean(knownVals), estimates, record, offset: o, offsetSd: s, offsetN: offs.length, era5Last: lastDay };
}

/** One contract's ledger fields under gtemp-ytd-v1. */
export function gtempFields(m: GtempMarket, fig: GtempYear | string, P = GTEMP_V1): GtempFields {
  const silent = (why: string): GtempFields => ({ oursGtemp: null, gtempWhy: why, gtempVersion: P.version });
  const source = firstSource(m);
  if (source == null) return silent("the rule names no settlement source");
  if (source !== "NASA") return silent(`the rule names ${source} first; only NASA GISTEMP is kept`);
  const line = contractLine(m);
  if (!line) return silent("neither a record question nor an above/below strike");
  if (typeof fig === "string") return silent(fig);
  let target: number;
  let z: number;
  if (line.kind === "record") {
    if (!fig.record) return silent("no complete earlier year is kept");
    target = fig.record.value;
    z = (fig.ytd - target) / fig.sd;
  } else {
    target = line.strike;
    z = line.kind === "above" ? (fig.ytd - target) / fig.sd : (target - fig.ytd) / fig.sd;
  }
  const p = Math.min(P.clip[1], Math.max(P.clip[0], normCdf(z)));
  return {
    oursGtemp: r4(p),
    gtempYtd: r4(fig.ytd),
    gtempSd: r4(fig.sd),
    gtempLine: r4(target),
    gtempRecordYear: line.kind === "record" ? (fig.record?.year ?? null) : null,
    gtempMonths: fig.known,
    gtempEra5Last: fig.era5Last,
    gtempOffset: r4(fig.offset),
    gtempVersion: P.version,
  };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const c2 = (x: number) => `${x >= 0 ? "+" : "-"}${Math.abs(x).toFixed(2)}°C`;

/** The card's own line: the stored figures in words, labelled an estimate. No chance, no price. */
export function gtempLine(fig: GtempYear | string): string {
  if (typeof fig === "string") return `Our year-to-date reading cannot be made: ${fig}. The percent is only the crowd.`;
  const through = MONTHS[fig.known - 1];
  const parts = [`NASA GISTEMP: January to ${through} ${fig.year} averaged ${c2(fig.knownMean)} against 1951-1980`];
  if (fig.record) parts.push(`the warmest full year kept is ${fig.record.year} at ${c2(fig.record.value)}`);
  let text = `${parts.join("; ")}.`;
  if (fig.estimates.length) {
    const e = fig.estimates.map((x) => `${MONTHS[Number(x.month.slice(5, 7)) - 1]} near ${c2(x.value)}${x.days ? ` (Copernicus ERA5, ${x.days} days through ${fig.era5Last})` : " (recent ERA5 days)"}`).join(", ");
    text += ` Estimate, not NASA's figure: ${e}, which would put ${fig.year} near ${c2(fig.ytd)} (give or take ${(2 * fig.sd).toFixed(2)}°C).`;
  } else {
    text += ` All twelve months are published: ${fig.year} averaged ${c2(fig.ytd)}.`;
  }
  return text;
}
