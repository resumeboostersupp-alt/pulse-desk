// tabs25: "reports Dec 23" beside a call on Signals today. The stored catalyst index's next earnings date, shown only when
// it falls within the next ten days, so a reader sees that a BUY carries a report with it.
import type { EarningsRead } from "./catalysts.ts";

export const REPORT_SOON_DAYS = 10;

export function reportSoon(e: Pick<EarningsRead, "date" | "timing" | "confirmed"> | null | undefined, today: string): { word: string; title: string } | null {
  if (!e?.date || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
  const days = Math.round((Date.parse(`${e.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000);
  if (!(days >= 0 && days <= REPORT_SOON_DAYS)) return null;
  const when = days === 0 ? "today" : days === 1 ? "tomorrow" : new Date(`${e.date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return { word: `reports ${when}${e.confirmed ? "" : " (est.)"}`, title: `Next earnings ${e.date}${e.timing ? `, ${e.timing}` : ""}: ${e.confirmed ? "confirmed" : "an estimated date"}. The reading does not know what the report will say.` };
}
