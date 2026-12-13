// Today's board, the folded "context" signals as one short table (tabs1 stage A, 2026-12-13). The board's first view
// used to be one closed fold: every signal that passed its test but showed no edge after costs sat inside it, so a
// first visit read 121 words. Now one line per signal is open above the fold: the signal, what it names today, what
// passed, and its result after costs. The full cards stay in the fold. Pure, tested in board-summary.test.ts.

export type SummarySignal = { id: string; name: string; verdictWord: string; total: number | null; firings: ReadonlyArray<{ symbol: string }>; emptyNote: string | null };
export type SummaryRow = { id: string; name: string; names: string; passed: string; afterCosts: string };

/** "AAPL, MSFT, NVDA and 9 more", "none today", or the list's own empty note. */
export function namesToday(s: SummarySignal, shown = 3): string {
  const first = s.firings.slice(0, shown).map((f) => f.symbol);
  if (!first.length) return s.emptyNote ? s.emptyNote.replace(/\.$/, "") : "none today";
  const total = s.total != null && s.total >= s.firings.length ? s.total : s.firings.length;
  const more = total - first.length;
  return more > 0 ? `${first.join(", ")} and ${more.toLocaleString("en-US")} more` : first.length === 1 ? first[0] : `${first.slice(0, -1).join(", ")} and ${first[first.length - 1]}`;
}

/** One row per signal, in the board's order; `afterCosts` is the edge ledger's word, or "not judged" when it has none. */
export function boardSummaryRows(signals: readonly SummarySignal[], afterCosts: (id: string) => string | null): SummaryRow[] {
  return signals.map((s) => ({ id: s.id, name: s.name, names: namesToday(s), passed: s.verdictWord, afterCosts: afterCosts(s.id) ?? "not judged" }));
}
