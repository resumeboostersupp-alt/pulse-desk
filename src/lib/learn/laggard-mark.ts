// The likely-laggard warning beside a listed stock on the lists that call BUYs (buys4's owner question, yes 2026-12-27).
// Pure. The words follow the list's own state: "not proven" until its live record is judged, nothing once it failed.
/** What the mark needs of laggard.functions.ts's answer. */
export type MarkInput = { words: string | null; day: string | null; names: number; eligible: number; symbols: readonly string[]; record: string; verdict: string | null };
export type LaggardMarkText = { label: string; title: string };

/** A class share is BRK.B in one store and BRK-B in another: one spelling before two symbols are compared. */
export const oneSpelling = (s: string): string => s.toUpperCase().replace(/\./g, "-");

/** The listed names' mark, or none before the first list (January 2027) and once the live record did not pass. */
export function laggardMarks(a: MarkInput | null): ReadonlyMap<string, LaggardMarkText> {
  if (!a || !a.words || !a.day) return new Map();
  const passed = a.verdict === "passed";
  const text: LaggardMarkText = {
    label: passed ? "Likely laggard" : "Likely laggard · not proven",
    title: `${a.words}. On the ${a.day} list (${a.names} of ${a.eligible} stocks): ranked most likely to trail SPY over 120 sessions after costs. A stock on it is not shown as a BUY; any other reading here it does not change; not an order. Live record: ${a.record}.`,
  };
  return new Map(a.symbols.map((s) => [oneSpelling(s), text]));
}
