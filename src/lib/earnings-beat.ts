// The chance a company beats analysts' profit forecast at its next report (register 2026-12-02-earnings-beat).
// Pure. The chance is a count from the tested sample: if the company's own record passed its test, the share of
// sample companies with the same record that went on to beat; if it did not, the base rate for every company.
import type { Surprise } from "./outside/earnings-calendar.ts";

export type BeatResults = {
  verdict: string;
  used: number;
  baseRate: number | null;
  byK: readonly { k: number; n: number; beat: number | null }[];
};
export type BeatChance = {
  /** 0 to 1, or null when there is no base rate to give. */
  chance: number | null;
  /** "record": from companies with the same record. "base rate": the same figure for every company. */
  basis: "record" | "base rate";
  /** Beats in the last three reports, or null when fewer than three are usable. */
  k: number | null;
  /** How many sample companies the chance was counted from. */
  from: number;
  why: string;
};

export const isBeat = (s: Surprise) => s.eps > s.consensus;

/** Nasdaq's forecast table: revisions to the next quarter's forecast over the last four weeks. Null when not that shape. */
export function parseRevisions(json: unknown): { quarter: string; up: number; down: number; analysts: number | null; consensus: number | null } | null {
  const row = (json as { data?: { quarterlyForecast?: { rows?: Array<Record<string, unknown>> } } })?.data?.quarterlyForecast?.rows?.[0];
  if (!row || typeof row.fiscalEnd !== "string") return null;
  const up = Number(row.up), down = Number(row.down), n = Number(row.noOfEstimates), c = Number(row.consensusEPSForecast);
  if (!Number.isFinite(up) || !Number.isFinite(down)) return null;
  return { quarter: row.fiscalEnd, up, down, analysts: Number.isFinite(n) ? n : null, consensus: Number.isFinite(c) && row.consensusEPSForecast !== "" && row.consensusEPSForecast != null ? c : null };
}

export type ForecastRow = { period: string; consensus: number | null; high: number | null; low: number | null; analysts: number | null; up: number | null; down: number | null };
/** Nasdaq's forecast table in full: analysts' profit forecasts for the coming quarters and years. */
export function parseForecasts(json: unknown): { quarterly: ForecastRow[]; yearly: ForecastRow[] } {
  const d = (json as { data?: Record<string, { rows?: unknown }> })?.data;
  const n = (x: unknown) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
  const rows = (t: unknown): ForecastRow[] =>
    (Array.isArray((t as { rows?: unknown })?.rows) ? ((t as { rows: Array<Record<string, unknown>> }).rows) : [])
      .filter((r) => r && typeof r.fiscalEnd === "string")
      .slice(0, 6)
      .map((r) => ({ period: r.fiscalEnd as string, consensus: n(r.consensusEPSForecast), high: n(r.highEPSForecast), low: n(r.lowEPSForecast), analysts: n(r.noOfEstimates), up: n(r.up), down: n(r.down) }));
  return { quarterly: rows(d?.quarterlyForecast), yearly: rows(d?.yearlyForecast) };
}

/** The chance for a company with these reports (newest first). */
export function beatChance(surprises: Surprise[], R: BeatResults): BeatChance {
  const three = surprises.slice(0, 3);
  const k = three.length === 3 ? three.filter(isBeat).length : null;
  const base = R.baseRate;
  if (R.verdict !== "PASS" || k == null) {
    const why =
      R.verdict === "PASS"
        ? "This company has fewer than three reports on record, so it gets the rate for all companies."
        : R.verdict === "TOO FEW"
          ? "Too few companies could be read to test whether a company's own record sharpens this, so every company gets the same rate."
          : "A company's own record of beats did not pass its test for sharpening this, so every company gets the same rate.";
    return { chance: base, basis: "base rate", k, from: R.used, why };
  }
  // The test pooled companies with no beats or one, so the chance does too.
  const group = k <= 1 ? R.byK.filter((g) => g.k <= 1) : R.byK.filter((g) => g.k === k);
  const n = group.reduce((s, g) => s + g.n, 0);
  const beats = group.reduce((s, g) => s + (g.beat ?? 0) * g.n, 0);
  if (n < 20) return { chance: base, basis: "base rate", k, from: R.used, why: "Too few companies in the sample share this record to count from, so this is the rate for all companies." };
  return { chance: beats / n, basis: "record", k, from: n, why: `Of ${n} companies in the tested sample that had beaten in ${k <= 1 ? "none or one" : k === 2 ? "two" : "all three"} of their three earlier reports, this share beat in the next one.` };
}

export const BEAT_CAVEATS = [
  "Most companies beat most quarters, because forecasts drift down before a report. A beat is the usual result, not good news in itself, and the share price often falls after one.",
  "The test behind this chance has one quarter of outcomes. Every chance shown is stored before the report and graded after it. Not advice; the same for every reader.",
] as const;
