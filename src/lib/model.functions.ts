import { createServerFn } from "@tanstack/react-start";
import type { SourceRecord } from "@/lib/outside-observe.server";

export type { CalibrationBand, GroupedFigure, SourceRecord } from "@/lib/outside-observe.server";

/** Every outside source's track record so far: descriptive measurement, not a registered test. */
export type ModelRecord = { sources: SourceRecord[]; asOf: string };

/** The track record of every outside source, or null when the database or its table is not there. */
export const loadModelRecord = createServerFn({ method: "GET" }).handler(async (): Promise<ModelRecord | null> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { sourceRecord } = await import("@/lib/outside-observe.server");
    const sql = await getSql();
    return { sources: await sourceRecord(sql), asOf: new Date().toISOString() };
  } catch {
    return null;
  }
});

/**
 * One registered test, for display. The verdict is read from the test's own results file (its pass flags), never
 * typed in here; a test whose results file is not mapped below, or whose file names another register id, shows
 * "see results file".
 */
export type RegisteredTest = {
  id: string;
  /** The day it was registered, YYYY-MM-DD. */
  date: string;
  /** The claim's first sentence, as registered. */
  claim: string;
  /** The whole claim, as registered (for a folded-away "more"). */
  claimFull: string;
  verdict: "passed" | "did not pass" | "see results file";
  /** The results file's own words for its verdict, when it writes one. */
  said: string | null;
  /** The generated file the verdict was read from, when one is mapped. */
  resultsFile: string | null;
};

/** pass null: the file alone cannot settle the register's pass rule, so the test shows "see results file". */
type Outcome = { registerId: string; pass: boolean | null; said?: string | null };
type Source = { file: string; read: () => Promise<Outcome> };

const words = (...xs: Array<string | null | undefined>) => xs.filter((x): x is string => typeof x === "string" && x.length > 0).join(" ") || null;

/**
 * Register id → the generated results file that scores it, and which of its fields carry the pass. Where a test has
 * several parts, the field the register's pass rule names is used; "any part passed" only where the rule says one
 * part is enough. Tests that are forward records (their results are in the database) or whose files are not
 * generated yet are left out, and show "see results file".
 */
const RESULTS: Record<string, Source> = {
  "2026-11-30-published-signals": { file: "src/lib/signal-results.ts", read: async () => { const r = (await import("@/lib/signal-results")).signalResults; return { registerId: r.registerId, pass: r.usable.length > 0 }; } },
  "2026-11-30-likelier-side": { file: "src/lib/bets-backtest.ts", read: async () => { const r = (await import("@/lib/bets-backtest")).betsBacktest; return { registerId: r.registerId, pass: r.paid.length > 0 }; } },
  "2026-11-30-fund-entry-exit": { file: "src/lib/fund-timing-results.ts", read: async () => { const r = (await import("@/lib/fund-timing-results")).fundTiming; return { registerId: r.registerId, pass: r.pullback.pass || r.dailyPass || r.stopPass }; } },
  // Its rule needs ORIGINAL HOLDS (not in this file) AND a repeat of REPEATED or PARTLY: "not repeated" alone settles
  // it as not passed; any other repeat verdict cannot be settled from this file.
  "2026-11-30-pullback-corrected": { file: "src/lib/pullback-repeat-results.ts", read: async () => { const r = (await import("@/lib/pullback-repeat-results")).pullbackRepeat; return { registerId: r.registerId, pass: r.verdict === "not repeated" ? false : null, said: r.verdict }; } },
  "2026-12-01-short-horizon-signals": { file: "src/lib/short-signal-results.ts", read: async () => { const r = (await import("@/lib/short-signal-results")).shortSignalResults; return { registerId: r.registerId, pass: r.usable.length > 0 }; } },
  "2026-12-01-bet-trend-attention": { file: "src/lib/bet-trend-results.ts", read: async () => { const r = (await import("@/lib/bet-trend-results")).betTrend; return { registerId: r.registerId, pass: r.passed.length > 0 }; } },
  "2026-12-01-better-than-price": { file: "src/lib/calibration-results.ts", read: async () => { const r = (await import("@/lib/calibration-results")).calibration; return { registerId: r.registerId, pass: r.polymarket.passed.length + r.kalshi.passed.length > 0 }; } },
  "2026-12-01-polymarket-shrink": { file: "src/lib/shrink-results.ts", read: async () => { const r = (await import("@/lib/shrink-results")).shrinkResults; return { registerId: r.registerId, pass: r.pass }; } },
  "2026-12-01-polymarket-cheap-yes": { file: "src/lib/cheap-yes-results.ts", read: async () => { const r = (await import("@/lib/cheap-yes-results")).cheapYes; return { registerId: r.registerId, pass: r.pass }; } },
  "2026-12-01-field-coherence": { file: "src/lib/field-coherence-results.ts", read: async () => { const r = (await import("@/lib/field-coherence-results")).fieldCoherence; return { registerId: r.registerId, pass: r.pass }; } },
  "2026-12-01-turn-of-month": { file: "src/lib/turn-of-month-results.ts", read: async () => { const r = (await import("@/lib/turn-of-month-results")).turnOfMonth; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
  "2026-12-01-derisking-matched-risk": { file: "src/lib/matched-risk-results.ts", read: async () => { const r = (await import("@/lib/matched-risk-results")).matchedRisk; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
  "2026-12-01-lowvar-alpha": { file: "src/lib/lowvar-results.ts", read: async () => { const r = (await import("@/lib/lowvar-results")).lowvar; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
  "2026-12-01-accuracy-audit": { file: "src/lib/accuracy-results.ts", read: async () => { const r = (await import("@/lib/accuracy-results")).accuracy; return { registerId: r.registerId, pass: [...r.polymarket.corrections, ...r.kalshi.corrections].some((c) => c.pass) }; } },
  "2026-12-01-below-line-swing": { file: "src/lib/below-line-swing-results.ts", read: async () => { const r = (await import("@/lib/below-line-swing-results")).belowLineSwing; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
  "2026-12-01-check-flip-chance": { file: "src/lib/flip-chance-results.ts", read: async () => { const r = (await import("@/lib/flip-chance-results")).flipChance; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
  "2026-12-01-volshare-episodes": { file: "src/lib/volshare-results.ts", read: async () => { const r = (await import("@/lib/volshare-results")).volShare; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
  "2026-12-01-cut-winners": { file: "src/lib/cut-winners-results.ts", read: async () => { const r = (await import("@/lib/cut-winners-results")).cutWinners; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
  "2026-12-01-deep-break-exit": { file: "src/lib/deep-break-results.ts", read: async () => { const r = (await import("@/lib/deep-break-results")).deepBreak; return { registerId: r.registerId, pass: r.pass, said: r.verdictText ?? r.verdict }; } },
  "2026-12-01-trend-age": { file: "src/lib/trend-age-results.ts", read: async () => { const r = (await import("@/lib/trend-age-results")).trendAge; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
  "2026-12-01-ten-month-fresh-markets": { file: "src/lib/fresh-markets-results.ts", read: async () => { const r = (await import("@/lib/fresh-markets-results")).freshMarkets; return { registerId: r.registerId, pass: r.pass }; } },
  "2026-12-01-century-trend-yearly": { file: "src/lib/century-trend-results.ts", read: async () => { const r = (await import("@/lib/century-trend-results")).centuryTrend; return { registerId: r.registerId, pass: r.pass }; } },
  "2026-12-01-walkforward-family": { file: "src/lib/walkforward-results.ts", read: async () => { const r = (await import("@/lib/walkforward-results")).walkforward; return { registerId: r.registerId, pass: r.pass }; } },
  "2026-12-02-kalshi-longshot-fills": { file: "src/lib/kalshi-fills-results.ts", read: async () => { const r = (await import("@/lib/kalshi-fills-results")).kalshiFills; return { registerId: r.registerId, pass: r.armA.pass || r.armB.pass, said: words(r.armA.verdict && `(A) ${r.armA.verdict}`, r.armB.verdict && `(B) ${r.armB.verdict}`) }; } },
  "2026-12-02-weather-bias-correction": { file: "src/lib/weather-bias-results.ts", read: async () => { const r = (await import("@/lib/weather-bias-results")).weatherBias; return { registerId: r.registerId, pass: r.pass, said: r.verdict }; } },
};

/** The first sentence of a claim (the whole claim when it has one sentence). */
export function firstSentence(claim: string): string {
  const s = (claim ?? "").trim();
  const m = s.match(/^(.+?[.?!])(?:\s|$)/);
  return m ? m[1] : s;
}

/** The register's entries with each one's verdict from its results file, newest last as the register keeps them. */
export async function registeredTests(): Promise<RegisteredTest[]> {
  // Read at build time (the bundler inlines the file as text); only on the server, so pages do not carry it.
  const raw = (await import("../../research/register.json?raw")).default as string;
  const entries = ((JSON.parse(raw) as { entries?: Array<{ id?: unknown; registered?: unknown; claim?: unknown }> }).entries ?? []).filter((e) => typeof e?.id === "string");
  return Promise.all(
    entries.map(async (e): Promise<RegisteredTest> => {
      const id = String(e.id);
      const claimFull = typeof e.claim === "string" ? e.claim : "";
      const base = { id, date: typeof e.registered === "string" ? e.registered : "", claim: firstSentence(claimFull), claimFull };
      const src = RESULTS[id];
      if (!src) return { ...base, verdict: "see results file", said: null, resultsFile: null };
      try {
        const out = await src.read();
        // A file that names another test is not this test's result.
        if (out.registerId !== id) return { ...base, verdict: "see results file", said: null, resultsFile: src.file };
        if (out.pass == null) return { ...base, verdict: "see results file", said: out.said ?? null, resultsFile: src.file };
        return { ...base, verdict: out.pass ? "passed" : "did not pass", said: out.said ?? null, resultsFile: src.file };
      } catch {
        return { ...base, verdict: "see results file", said: null, resultsFile: src.file };
      }
    }),
  );
}

/** Every registered test, its one-line claim and its verdict from its results file; null if the register cannot be read. */
export const loadRegister = createServerFn({ method: "GET" }).handler(async (): Promise<RegisteredTest[] | null> => {
  try {
    return await registeredTests();
  } catch {
    return null;
  }
});
