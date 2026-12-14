// signals1: each rule's own track record, read from the files the site already ships. Nothing here types a figure:
// board rules read their edge-ledger row (src/lib/edge-ledger-results.ts, built from the results files by
// scripts/edge-ledger.mjs); the trend, RSI and MACD chips read the indicator direction test
// (src/lib/indicator-direction-results.ts, register 2026-12-06-indicator-direction-baselines). A rule with no judged
// result gets `untested`, so the card says "not tested yet". Pure data; server and tests import it.
import { edgeLedger } from "../edge-ledger-results.ts";
import { indicatorDirection } from "../indicator-direction-results.ts";
import { SIGNALS_REGISTRY } from "./registry.ts";
import { INDICATOR_TEST_ID, untested, type ChipId, type RuleRecord } from "./asset-signal.ts";

const EFFECT_PCT = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;

/** The board rules the card may show (each a buy-side list), by board signal id. Bets rules are not market rules. */
export const BOARD_MARKET_RULES: readonly string[] = SIGNALS_REGISTRY.filter((s) => s.firing.kind === "board" && !s.id.startsWith("kalshi")).map((s) => (s.firing as { boardId: string }).boardId);

/** A board rule's record, from its edge-ledger row. "not yet testable" is shown as not tested yet. */
export function boardRuleRecord(boardId: string): { name: string; record: RuleRecord } | null {
  const sig = SIGNALS_REGISTRY.find((s) => s.firing.kind === "board" && (s.firing as { boardId: string }).boardId === boardId);
  if (!sig) return null;
  const row = sig.edgeRowId ? edgeLedger.rows.find((r) => r.id === sig.edgeRowId) ?? null : null;
  if (!row || row.verdict === "not yet testable") return { name: sig.name, record: untested(sig.registerIds[0], sig.horizon) };
  const e = row.effect;
  return {
    name: sig.name,
    record: {
      registerId: sig.registerIds[0],
      tested: true,
      verdict: row.verdict,
      hit: null,
      baseHit: null,
      cases: row.events,
      effect: e.mean != null ? `average ${EFFECT_PCT(e.mean)} (${e.unit})` : null,
      horizon: sig.horizon,
      judged: edgeLedger.generated.slice(0, 10),
    },
  };
}

const CHIP_MODEL: Partial<Record<ChipId, string>> = { trend: "sma200", rsi: "rsi", macd: "macd" };

/** The direction test's record for a chip (trend, RSI, MACD), or null for a chip that was never tested. */
export function chipRecord(chip: ChipId): RuleRecord | null {
  const modelId = CHIP_MODEL[chip];
  if (!modelId) return null;
  const r = indicatorDirection;
  const m = r.models.find((x) => x.id === modelId);
  if (r.status !== "scored" || !m || !m.verdict) return untested(INDICATOR_TEST_ID, "5 sessions");
  const h = m.holdout;
  return {
    registerId: INDICATOR_TEST_ID,
    tested: true,
    verdict: m.verdict === "PASS" ? "passed" : m.verdict === "VOID" ? "void (decided nothing)" : "no edge",
    hit: h.hit,
    baseHit: h.baseHit,
    cases: `${h.n.toLocaleString("en-US")} held-out stock-weeks`,
    effect: null,
    horizon: "5 trading days, up or down",
    judged: r.generatedAt ? r.generatedAt.slice(0, 10) : null,
  };
}
