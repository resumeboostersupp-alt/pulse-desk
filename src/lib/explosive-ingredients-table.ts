// The Explosive tab's ingredient table: every ingredient of an explosive move that the site has tested, with its
// verdict, effect size and n, read from each test's own generated results file (nothing typed in by hand except the
// plain-words names). Display only: this module decides nothing and changes no score.
import { exploderResults } from "./exploder-results.ts";
import { explosiveH1, explosiveH5Daily, explosiveH6, explosiveH8History } from "./explosive-results.ts";
import { breakoutResults } from "./breakout-results.ts";
import { squeezeHistory } from "./squeeze-results.ts";
import { explosiveV2Results } from "./explosive-v2-results.ts";
import { squeezeV2History } from "./squeeze-v2-results.ts";
import { catalystSizeResults } from "./catalyst-size-results.ts";
import { explosiveV3Results } from "./explosive-v3-results.ts";
import { signedFixed } from "./signed-text.ts";

export type IngredientRow = {
  /** Plain-words ingredient. */
  name: string;
  /** Which test, by register id. */
  registerId: string;
  /** "carried" = held on data its test did not fit; "failed"; "open" = inconclusive, too few or forward only. */
  state: "carried" | "failed" | "open";
  /** The test's own verdict word. */
  verdict: string;
  /** The event measured. */
  event: string;
  /** Effect size in plain words (rate vs base, lift or excess). */
  effect: string;
  n: number | null;
  /** Used by v2 (the only ingredients allowed are ones that carried out of sample). */
  inV2: boolean;
};

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);
const signed = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? "–" : `${signedFixed(x * 100, d)}%`);

export function ingredientTable(): IngredientRow[] {
  const out: IngredientRow[] = [];
  // v1: the exploder anatomy's 30 conditions (the score that carried is v1 itself).
  const ex = exploderResults;
  for (const c of ex.candidates) {
    const ck = c.check;
    out.push({
      name: `${c.label}${c.bestLabel ? ` (${c.bestLabel})` : ""}`,
      registerId: ex.registerId,
      state: c.verdict === "CONFIRMED" ? "carried" : c.verdict === "NOT REPEATED" || c.verdict === "NOT CARRIED" ? "failed" : "open",
      verdict: c.verdict,
      event: "+50% close within 60 sessions",
      effect: ck ? `${pct(ck.rate)} vs ${pct(ck.baseRate)} (lift ${ck.lift?.toFixed(2) ?? "–"})` : "did not carry from the earlier half",
      n: ck?.n ?? null,
      inV2: c.verdict === "CONFIRMED",
    });
  }
  if (ex.score) {
    out.push({
      name: "v1: the exploder score's top tenth (frozen)",
      registerId: ex.registerId,
      state: ex.score.verdict === "PASS" ? "carried" : "failed",
      verdict: ex.score.verdict,
      event: "+50% close within 60 sessions",
      effect: `${pct(ex.score.check.rate)} vs ${pct(ex.score.check.baseRate)}; collapsed 40% ${pct(ex.score.top.collapseRate)} vs ${pct(ex.score.base.collapseRate)}`,
      n: ex.score.check.n,
      inV2: true,
    });
  }
  // The four "Explosive Moves" history tests.
  for (const h of [explosiveH1, explosiveH5Daily, explosiveH6, explosiveH8History]) {
    const row0 = h.table[0];
    out.push({
      name: h.hypothesis,
      registerId: h.registerId,
      state: h.verdict === "holds" ? "carried" : h.verdict === "fails" ? "failed" : "open",
      verdict: h.verdict,
      event: h.event,
      effect: `${h.primary.label.split(" (")[0]}: ${signed(h.primary.effect)}${h.primary.t != null ? `, t ${h.primary.t}` : ""}; hit ${pct(row0?.hitRate)} vs ${pct(row0?.baseRate)}`,
      n: h.primary.n,
      inV2: false,
    });
  }
  // Breakout rules, equities (later half).
  for (const r of breakoutResults.classes.equity?.rules ?? []) {
    const h = r.halves[1];
    out.push({
      name: `Chart rule: ${r.id}`,
      registerId: breakoutResults.registerId,
      state: r.verdict === "PASS" ? "carried" : r.verdict === "NO EDGE" ? "failed" : "open",
      verdict: r.verdict,
      event: "sharp rise within 60 sessions (later half, matched on swing)",
      effect: h ? `${pct(h.rate)} vs ${pct(h.baseRate)}; matched z ${h.matchedZ?.toFixed(2) ?? "–"}` : "–",
      n: h?.n ?? null,
      inV2: false,
    });
  }
  // Squeeze-v1 setup score.
  for (const p of squeezeHistory.pairs.filter((x) => x.arm === "A")) {
    out.push({
      name: `Squeeze-v1 setup score (${p.target})`,
      registerId: squeezeHistory.registerId,
      state: p.verdict === "passed" ? "carried" : p.verdict === "did not pass" ? "failed" : "open",
      verdict: p.verdict,
      event: p.target,
      effect: `Brier gain over base ${p.gainBase.mean?.toExponential(1) ?? "–"} (t ${p.gainBase.t ?? "–"})`,
      n: p.predictions,
      inV2: false,
    });
  }
  // Squeeze-v2 (the squeeze builder's own test; shown here, not used by explosive-v2, which only has squeeze-v1 in history).
  for (const t of squeezeV2History.targets) {
    const v = String(t.verdict);
    out.push({
      name: `Squeeze-v2 setup and ignition score (${t.target})`,
      registerId: squeezeV2History.registerId,
      state: v === "passed" ? "carried" : v === "did not pass" ? "failed" : "open",
      verdict: v,
      event: t.target,
      effect: `top 20 a date ${pct(t.top20?.v2)} vs v1 ${pct(t.top20?.v1)} vs all ${pct(t.top20?.base)}; Brier gain over v1 t ${t.gainV1?.t ?? "–"}`,
      n: t.predictions,
      inV2: false,
    });
  }
  // The catalyst size score (the catalysts builder's own test): it ranks the SIZE of a report's move, not its direction.
  for (const p of catalystSizeResults.parts) {
    out.push({
      name: `Catalyst size score: ${p.label}`,
      registerId: catalystSizeResults.registerId,
      state: p.ok ? "carried" : "failed",
      verdict: String(p.verdict),
      event: "size of the earnings-report move (either direction)",
      effect: `rank correlation ${catalystSizeResults.main.rho.score.toFixed(3)} vs ${p.id === "A" ? `${catalystSizeResults.main.rho.vol.toFixed(3)} (20-day volatility)` : `${catalystSizeResults.main.rho.m8.toFixed(3)} (median past move)`}`,
      n: catalystSizeResults.main.events,
      inV2: false,
    });
  }
  // explosive-v2's new candidates, matched on v1.
  for (const ing of explosiveV2Results.ingredients) {
    for (const p of ing.perTarget) {
      const used = explosiveV2Results.targets.find((t) => t.target === p.target)?.uses.includes(ing.id) ?? false;
      out.push({
        name: `${ing.name} (v2 candidate ${ing.id})`,
        registerId: explosiveV2Results.registerId,
        state: p.verdict === "CONFIRMED" ? "carried" : p.verdict === "TOO FEW" ? "open" : "failed",
        verdict: p.verdict,
        event: p.target,
        effect: `beyond v1: ${signed(p.check.mean)} (t ${p.check.t ?? "–"}) on the check years; ${pct(p.check.rate)} vs ${pct(p.check.base)}`,
        n: p.search.n + p.check.n,
        inV2: used,
      });
    }
  }
  // Explosive round 3 (stocks), matched on v1 like v2's: plain name first, the technical name in brackets.
  for (const ing of explosiveV3Results.ingredients) {
    for (const p of ing.perTarget) {
      out.push({
        name: `${ing.name} (${ing.tech}; v3 candidate ${ing.id})`,
        registerId: explosiveV3Results.registerId,
        state: p.verdict === "CONFIRMED" ? "carried" : p.verdict === "TOO FEW" ? "open" : "failed",
        verdict: p.verdict,
        event: p.target,
        effect: `beyond v1: ${signed(p.check.mean)} (t ${p.check.t ?? "–"}) on the check years; falls 25%/10 sessions too: ${signed(ing.down.check.mean)} (t ${ing.down.check.t ?? "–"})`,
        n: p.search.n + p.check.n,
        inV2: false,
      });
    }
  }
  // Round 3's downside filters (can a filter tell rises from falls inside v1's top tenth?).
  for (const c of explosiveV3Results.downside.candidates) {
    out.push({
      name: `Downside filter: ${c.name}`,
      registerId: explosiveV3Results.downside.registerId,
      state: c.verdict === "CONFIRMED" ? "carried" : c.verdict === "TOO FEW" ? "open" : "failed",
      verdict: c.verdict,
      event: "rise share minus fall share (25% within 10 sessions), v1's top tenth",
      effect: `early years: with it ${pct(c.search.flaggedUp)} up / ${pct(c.search.flaggedDown)} down; without ${pct(c.search.unflaggedUp)} / ${pct(c.search.unflaggedDown)}`,
      n: c.search.n + c.check.n,
      inV2: false,
    });
  }
  // Coins and futures (no v1 exists for them): flagged against the rest of their class on the same day.
  for (const t of explosiveV3Results.assets.tests) {
    out.push({
      name: `${t.group === "coins" ? "Coins" : "Futures"}: ${t.name} (${t.tech})${t.side === "DIRECTION" ? ", rises minus falls" : ""}`,
      registerId: explosiveV3Results.assets.registerId,
      state: t.verdict === "PASSED" ? "carried" : t.verdict === "TOO FEW" ? "open" : "failed",
      verdict: t.verdict,
      event: t.group === "coins" ? "+25% within 10 days (coins)" : "class move within 10 sessions (commodities 7%, indexes 5%, currencies and rates 2 sd)",
      effect: `held-out: with it ${pct(t.judge.flaggedUp)} up / ${pct(t.judge.flaggedDown)} down; others ${pct(t.judge.unflaggedUp)} / ${pct(t.judge.unflaggedDown)}`,
      n: t.search.n + t.check.n + t.judge.n,
      inV2: false,
    });
  }
  // Post-earnings drift.
  {
    const p = explosiveV3Results.pead;
    out.push({
      name: "Post-earnings drift (biggest profit beats vs biggest misses)",
      registerId: p.registerId,
      state: p.verdict === "PASSED" ? "carried" : p.verdict === "TOO FEW TO TELL" ? "open" : "failed",
      verdict: p.verdict,
      event: "20-session return over SPY after the report",
      effect: `top minus bottom fifth ${signed(p.spread20.mean)} a month (t ${p.spread20.t ?? "–"}); revenue confirmation not testable`,
      n: p.events,
      inV2: false,
    });
  }
  return out;
}

/** Counts by state, for the table's caption. */
export function tableCounts(rows: readonly IngredientRow[]): { carried: number; failed: number; open: number } {
  return { carried: rows.filter((r) => r.state === "carried").length, failed: rows.filter((r) => r.state === "failed").length, open: rows.filter((r) => r.state === "open").length };
}
