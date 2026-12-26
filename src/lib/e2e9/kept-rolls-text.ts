// e2e9 (2026-12-26-e2e9-futures-tab-kept-rolls-direction): the Futures tab's line for a row whose closes carry earlier
// contract rolls from the Commodities tab's kept log. Pure.
import type { RollJoin } from "../tab-extras.ts";

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** "earlier rolls joined: 2026-12-21 (−4.40%)", newest first, at most three named; null without one. */
export function keptRollsText(joins: readonly RollJoin[] | null | undefined): string | null {
  const ok = (joins ?? []).filter((j) => j && typeof j.day === "string" && finite(j.gap)).sort((a, b) => b.day.localeCompare(a.day));
  if (!ok.length) return null;
  const named = ok.slice(0, 3).map((j) => `${j.day} (${j.gap >= 0 ? "+" : "−"}${Math.abs(j.gap * 100).toFixed(2)}%)`);
  return `earlier ${ok.length === 1 ? "roll" : "rolls"} joined: ${named.join(", ")}${ok.length > 3 ? ` and ${ok.length - 3} more` : ""}`;
}
