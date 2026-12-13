// The scorer for the labelled fixture (data/fixtures/catalyst-id-labels.json). Pure. Scores the TYPE the text rules
// give against the hand label, per split; direction is scored only on items whose type was right and whose label
// states a direction. The frozen figures are in accuracy-results.ts; accuracy.test.ts recomputes them from the fixture
// and fails if the rules, the fixture or the figures drift apart.
import { readText } from "./rules.ts";
import type { CatalystType, Direction } from "./types.ts";

export type LabelledItem = { id: string; split: "dev" | "heldout"; source: string; lane: string; at: string; title: string; snippet: string; tickers: string[]; oldKinds: string[]; label: { cls: CatalystType | "none"; subtype: string; direction: Direction | null } };

export type TypeScore = { labelled: number; predicted: number; right: number; precision: number | null; recall: number | null };
export type SplitScore = { items: number; labelledEvents: number; accuracy: number; byType: Partial<Record<CatalystType, TypeScore>>; direction: { scored: number; right: number } };

/** The type the rules give a fixture item ("none" when they give nothing). */
export function predict(item: Pick<LabelledItem, "title" | "snippet">): { cls: CatalystType | "none"; direction: Direction } {
  const read = readText(item.title, item.snippet);
  if (read.solicitation) return { cls: "solicitation", direction: "unknown" };
  const top = read.hits[0];
  return top ? { cls: top.type, direction: top.direction } : { cls: "none", direction: "unknown" };
}

const round = (x: number) => Math.round(x * 1000) / 1000;

export function scoreSplit(items: readonly LabelledItem[], guess: (i: LabelledItem) => { cls: CatalystType | "none"; direction: Direction } = predict): SplitScore {
  const byType: Partial<Record<CatalystType, TypeScore>> = {};
  const slot = (t: CatalystType) => (byType[t] ??= { labelled: 0, predicted: 0, right: 0, precision: null, recall: null });
  let same = 0, dirScored = 0, dirRight = 0;
  for (const item of items) {
    const got = guess(item);
    const want = item.label.cls;
    if (got.cls === want) same++;
    if (want !== "none") slot(want).labelled++;
    if (got.cls !== "none") slot(got.cls).predicted++;
    if (want !== "none" && got.cls === want) {
      slot(want).right++;
      if (item.label.direction && want !== "solicitation") { dirScored++; if (got.direction === item.label.direction) dirRight++; }
    }
  }
  for (const s of Object.values(byType)) {
    s!.precision = s!.predicted ? round(s!.right / s!.predicted) : null;
    s!.recall = s!.labelled ? round(s!.right / s!.labelled) : null;
  }
  const sorted = Object.fromEntries(Object.entries(byType).sort(([a], [b]) => a.localeCompare(b))) as SplitScore["byType"];
  return { items: items.length, labelledEvents: items.filter((i) => i.label.cls !== "none").length, accuracy: round(same / Math.max(1, items.length)), byType: sorted, direction: { scored: dirScored, right: dirRight } };
}

/** The site's earlier word rules read the same way: the first stored kind, mapped to this file's types ("launch" has no type here). */
const OLD_KIND: Record<string, CatalystType | "none"> = { earnings: "earnings", guidance: "guidance", contract: "contract", fda: "fda", mna: "mna", offering: "offering", buyback: "payout", legal: "legal", exec: "mgmt", partnership: "partnership", rating: "rating", launch: "none" };
export function oldRulesGuess(item: LabelledItem): { cls: CatalystType | "none"; direction: Direction } {
  for (const k of item.oldKinds) { const t = OLD_KIND[k] ?? "none"; if (t !== "none") return { cls: t, direction: "unknown" }; }
  return { cls: "none", direction: "unknown" };
}
