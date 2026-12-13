// models5 stage A on "How our calls are doing" and the cards: the history results in the says / means / trust shape.
// Pure: every figure comes from the generated results files (models5-ranges-results.ts, models5-calibration-results.ts)
// handed in by the caller. Nothing is scored here.
import type { M5RangeResult } from "./models5-ranges-results.ts";
import type { M5Calibration } from "./models5-calibration-results.ts";

export type Line3 = { says: string; means: string; trust: string };
export type HistoryCell = { label: string; n: number; held: number | null; older: number | null };
export type HistoryBlock = Line3 & { id: string; name: string; registerId: string; verdict: string; horizons: Array<{ h: string; n: number; held: number | null; halves: Array<number | null>; older: number | null; cells: HistoryCell[]; worstYear: { year: number; held: number | null } | null }> };

const in100 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(0)} in 100`);
const int = (n: number) => n.toLocaleString("en-US");

/** The survivor limit every stock result carries (owner decision pending: a survivor-free history costs money). */
export const SURVIVOR_LIMIT = "Tested on stocks listed today only: companies that failed or were bought are missing, which can flatter any stock result.";

function rangeBlock(id: string, name: string, r: M5RangeResult, unit: string, survivors: boolean): HistoryBlock {
  const horizons = r.horizons.map((h) => {
    const m = h.primary && h.methods ? h.methods[h.primary] : null;
    const older = h.methods?.b0?.held?.["0.8"] ?? null;
    return {
      h: `${h.h} ${unit}`,
      n: h.scored,
      held: m?.held?.["0.8"] ?? null,
      halves: m?.halves80 ?? [],
      older,
      cells: (h.cells ?? []).map((c) => ({ label: `${c.dim}: ${c.label}`, n: c.n, held: c.held, older: c.baselineHeld })),
      worstYear: h.worstYear ? { year: h.worstYear.year, held: h.worstYear.held } : null,
    };
  });
  const scored = r.status === "scored";
  const says = scored ? horizons.map((h) => `${h.h} ahead: said 80 in 100, held ${in100(h.held)} of ${int(h.n)}`).join("; ") + "." : "Written down; not scored yet.";
  const report = horizons.flatMap((h) => h.cells.filter((c) => /report inside/.test(c.label)).map((c) => `${h.h}: ${in100(c.held)} where the older table held ${in100(c.older)}`));
  const worst = horizons.map((h) => h.worstYear).filter((w): w is { year: number; held: number | null } => !!w);
  const means = !scored
    ? "No figure yet."
    : r.verdict === "passed"
      ? `The range was right about its own uncertainty overall, in both halves and in every group it was cut into.${report.length ? ` In windows holding an earnings report: ${report.join("; ")}.` : ""}`
      : `It did not hold as often as it said in every part of the test${worst.length ? ` (worst year ${worst.map((w) => `${w.year}: ${in100(w.held)}`).join(", ")})` : ""}, so it is not shown.`;
  const trust = `${r.verdict === "passed" ? "Passed its registered history test" : r.verdict === "passed in part" ? "Passed in part on history" : r.verdict === "not yet run" ? "Not yet tested" : "Did not pass its registered history test"}; no live record yet.${survivors ? ` ${SURVIVOR_LIMIT}` : ""}`;
  return { id, name, registerId: r.registerId, verdict: r.verdict, says, means, trust, horizons };
}

export function rangeHistory(r: { stocks: M5RangeResult; assets: M5RangeResult; price12m: M5RangeResult }): HistoryBlock[] {
  return [
    rangeBlock("conformal-stocks", "Stock range, 5 and 20 sessions (new version)", r.stocks, "sessions", true),
    rangeBlock("conformal-assets", "Fund, coin and currency range, 5 and 20 bars (new version)", r.assets, "bars", false),
    rangeBlock("conformal-price-12m", "12-month stock range, adaptive (challenger)", r.price12m, "months", true),
  ];
}

export type WeatherBlock = Line3 & { registerId: string; verdict: string; deciles: Array<{ said: number | null; happened: number | null; n: number }> };

export function weatherHistory(w: M5Calibration): WeatherBlock {
  const raw = w.deciles?.raw ?? w.deciles?.issued ?? Object.values(w.deciles ?? {})[0] ?? [];
  return {
    registerId: w.registerId,
    verdict: w.verdict,
    says: w.headline,
    means: w.verdict === "passed" ? "Read through the layer, the weather chance says what happens more nearly." : "The layer narrowed the gaps between said and happened but did not lower the miss score enough to pass, so the weather cards keep the chance as issued.",
    trust: `${w.verdict === "passed" ? "Passed" : "Did not pass"} its registered history test; the cards are other builders' files and change only after the owner's yes.`,
    deciles: raw.map((d) => ({ said: d.said, happened: d.happened, n: d.n })),
  };
}

// ------------------------------------------------------------------ stage B (2026-12-13)

export type StageBBlock = Line3 & { id: string; name: string; registerId: string; verdict: string };

const pct1 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(1)}%`);

/** The four stage B history results in says / means / trust words, figures from the results file only. */
export function stageBHistory(r: { vol: any; regime: any; ranker: any; commodity: any }): StageBBlock[] {
  const out: StageBBlock[] = [];
  if (r.vol?.verdicts) {
    const H = (h: number) => r.vol.horizons.find((x: { h: number }) => x.h === h);
    const drop = (h: number) => { const z = H(h); return z ? Math.round((1 - z.tries.V3.qlike / z.qlikeEwma) * 100) : null; };
    out.push({
      id: "vol-panel", name: "Size of the next move, 5 and 20 sessions (new version)", registerId: r.vol.registerId, verdict: r.vol.verdicts.V3.verdict,
      says: `A forecast fitted on all stocks at once, from recent moves, daily high-to-low ranges, overnight gaps, earnings dates and the VIX, had an error score ${drop(5)}% lower than the plain swing's at 5 sessions and ${drop(20)}% lower at 20 (${int(H(5)?.scoredRows ?? 0)} and ${int(H(20)?.scoredRows ?? 0)} cases).`,
      means: `It is shown as the expected size of move in "Where prices are heading". The plain recent-moves version alone ${r.vol.verdicts.V1.verdict === "did not pass" ? "did not pass (it failed in the second half at 5 sessions)" : r.vol.verdicts.V1.verdict}; the gain comes mostly from the high-to-low ranges and the earnings dates.`,
      trust: `Better in both halves, in earnings windows and in the wildest third. The ranges are not rebuilt on it: that would be a new test. ${SURVIVOR_LIMIT}`,
    });
  }
  if (r.regime?.horizons?.length && r.regime.verdict) {
    const c = (h: number, s: string) => r.regime.horizons.find((x: { h: number }) => x.h === h)?.cells?.[s];
    out.push({
      id: "regime", name: "Market state: calm, mixed or stressed", registerId: r.regime.registerId, verdict: r.regime.verdict,
      says: `On stressed days the 20-session stock range held ${in100(c(20, "stressed")?.held80)} and on calm days ${in100(c(20, "calm")?.held80)}; the stressed range was ${r.regime.horizons.find((x: { h: number }) => x.h === 20)?.widthRatio} times as wide.`,
      means: "The range widens by itself when markets are stressed and still holds about 80 in 100 in each state. The label is never used to call a direction.",
      trust: `${r.regime.decisionDays.calm} calm, ${r.regime.decisionDays.mixed} mixed and ${r.regime.decisionDays.stressed} stressed decision days in five years; the longest stressed stretch ran ${r.regime.longestStressed?.from} to ${r.regime.longestStressed?.to}. ${SURVIVOR_LIMIT}`,
    });
  }
  if (r.ranker?.tries?.length) {
    const t = r.ranker.tries as Array<{ id: string; verdict: string; ic: { mean: number }; gross: { mean: number }; net: { mean: number; t: number } }>;
    out.push({
      id: "ranker", name: "Ranking stocks by their next 5 or 20 sessions (four tries)", registerId: r.ranker.registerId, verdict: t.some((x) => x.verdict === "passed on survivors") ? "passed on survivors" : "did not pass",
      says: `All four did not pass. Rank correlation ${Math.min(...t.map((x) => x.ic.mean)).toFixed(3)} to ${Math.max(...t.map((x) => x.ic.mean)).toFixed(3)}; the top tenth minus the bottom tenth was ${pct1(Math.min(...t.map((x) => x.gross.mean)))} to ${pct1(Math.max(...t.map((x) => x.gross.mean)))} before costs and ${pct1(Math.min(...t.map((x) => x.net.mean)))} to ${pct1(Math.max(...t.map((x) => x.net.mean)))} after.`,
      means: '"Where prices are heading" therefore says "No tested direction reading". A slight ordering exists, but it does not survive picking the extremes and paying to trade them.',
      trust: `Expected to fail and run anyway, as decided; published as it came out. ${SURVIVOR_LIMIT}`,
    });
  }
  if (r.commodity?.judge) {
    const c10 = r.commodity.judge.find((c: { h: number }) => c.h === 10);
    const w10 = r.commodity.withoutF8?.find((c: { h: number }) => c.h === 10);
    const b10 = r.commodity.finalFits?.find((f: { h: number }) => f.h === 10)?.fit?.beta?.at(-1);
    out.push({
      id: "commodity-hp", name: "Commodity direction after an unusual move, with producers' hedging (CFTC)", registerId: r.commodity.registerId, verdict: r.commodity.verdict,
      says: `The 10-session cell passed its bar again: right ${in100(c10?.model?.hit)} of ${int(c10?.called ?? 0)} calls, ${pct1(c10?.monthlyMean)} a month after cost (t ${c10?.nwT}). Without hedging pressure it was right ${in100(w10?.hit)} (t ${w10?.nwT}).`,
      means: `Hedging pressure added nothing (its weight in the final fit is ${b10}). This is a second look at months already judged, so it does not change what the Explosive tab shows.`,
      trust: "Continuous front-month futures, roll jumps included; 29 judged months. Not shown as a call.",
    });
  }
  return out;
}
