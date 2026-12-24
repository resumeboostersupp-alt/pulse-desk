// sig7 (sig6's next-round item 7; register 2026-12-24-sig6-windows-from-registration): the Buying windows tab's
// closed-window list says which windows opened before the record began. Those (54 opened on 2026-12-04, written during
// the 2026-12-07 session) count in no signal's own line and only in the first-version tier line. Display only.

/** The record's first session (buying-windows.ts FORWARD_FROM, kept equal by the test). */
export const WINDOWS_RECORD_FROM = "2026-12-07";

export const beforeRecord = (opened: string): boolean => opened < WINDOWS_RECORD_FROM;

/** The sentence above the closed-window list, or null when every listed window opened inside the record. */
export function beforeRecordLine(rows: ReadonlyArray<{ opened: string }>): string | null {
  const n = rows.filter((r) => beforeRecord(r.opened)).length;
  if (!n) return null;
  return `${n === rows.length ? (n === 1 ? "This window" : `All ${n} of these windows`) : `${n} of these windows`} opened before the record began on 7 December 2026 (marked "before the record"): ${n === 1 ? "it counts" : "they count"} in no signal's own line, only in the first-version line.`;
}
