// One card layout for every bet row (betsnext2, 2026-12-14; betsread2 item 3). The question list (bets.tsx), the market
// board (bet-board.tsx) and the event list (bet-value.tsx) each wrote the same facts their own way: the day's move in
// three formats, Kalshi volume in contracts on one row and dollars on another, the price's age on some rows only. The
// words come from here, so the three rows say the same thing the same way, and each rule is tested
// (betsnext2.test.ts). Display only: nothing here ranks, picks or advises.

export type Tone = "up" | "down" | "flat";
export type MoveWords = { text: string; tone: Tone; title: string };

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };

/**
 * The day's move in points of chance: one decimal under ten points, whole points above; "0" under half a point.
 * Coloured only from one point up (a smaller change is a drift, not a move). Polymarket's figure is its own day change
 * on its own price basis (dataaudit4 M7), and the title says so: it is not worked out here, and the stored figure is
 * not re-based because a registered rule reads it (best-bets).
 */
export function moveWords(venue: string, change: number | null | undefined): MoveWords | null {
  if (change == null || !Number.isFinite(change)) return null;
  const points = change * 100;
  const basis =
    venue === "polymarket"
      ? "Polymarket's own day change, on its own price basis (the middle of the quote when the spread is under 10 cents, else the last trade), as Polymarket publishes it; not worked out here."
      : `${VENUE[venue] ?? "The exchange"}'s price now less its price a day ago, from the stored list.`;
  const title = `Move over the last day, in points of chance. ${basis}`;
  if (Math.abs(points) < 0.5) return { text: "0", tone: "flat", title };
  const size = Math.abs(points);
  const shown = size < 10 ? size.toFixed(1) : size.toFixed(0);
  return { text: `${points > 0 ? "+" : "−"}${shown}`, tone: size < 1 ? "flat" : points > 0 ? "up" : "down", title };
}

/** 1.2M, 12K, 4.1K, 950: rounded half up on the shown digit (toFixed on 2.05 reads 2.0 from float noise). */
const short = (x: number) => (x >= 1e6 ? `${(Math.round(x / 1e5) / 10).toFixed(1)}M` : x >= 1e4 ? `${Math.round(x / 1e3)}K` : x >= 1e3 ? `${(Math.round(x / 100) / 10).toFixed(1)}K` : `${Math.round(x)}`);

/**
 * Trading in the last day, the same way on both exchanges. Polymarket counts dollars; Kalshi counts contracts, which are
 * shown with their rough value at the price so the two exchanges' rows can be compared.
 */
export function volumeWords(venue: string, volumeDay: number | null | undefined, price: number | null | undefined): string {
  const v = volumeDay != null && Number.isFinite(volumeDay) && volumeDay > 0 ? volumeDay : 0;
  if (!v) return "no trading in 24h";
  if (venue !== "kalshi") return `$${short(v)} in 24h`;
  const p = price != null && Number.isFinite(price) && price > 0 && price < 1 ? price : null;
  return p == null ? `${short(v)} contracts in 24h` : `${short(v)} contracts (about $${short(v * p)}) in 24h`;
}

/** The stored list writes "YYYY-MM-DD HH:MM[:SS]" in UTC with no zone (bet-value.ts utcStamp); ISO stamps pass through. */
const parseStamp = (raw: string): number => {
  const s = raw.trim();
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?$/.exec(s);
  return Date.parse(m ? `${m[1]}T${m[2]}${m[3] ?? ":00"}Z` : s);
};

/** How old the shown price is: "live", "read 12 min ago", "read 3 h ago", or the date once it is two days old. */
export function freshWords(at: string | null | undefined, now = Date.now(), live = false): string | null {
  if (live) return "live";
  if (!at) return null;
  const t = parseStamp(at);
  if (!Number.isFinite(t)) return null;
  const minutes = Math.max(0, (now - t) / 60000);
  if (minutes < 1) return "read just now";
  if (minutes < 60) return `read ${Math.round(minutes)} min ago`;
  if (minutes < 48 * 60) return `read ${Math.round(minutes / 60)} h ago`;
  return `read ${new Date(t).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })}`;
}

/**
 * A market past its closing time that is still listed: Polymarket keeps trading a question past its scheduled end until
 * it resolves; Kalshi's waits to settle. null while it is before its close (or has none).
 */
export function stateWords(venue: string, closesAt: string | null | undefined, now = Date.now()): string | null {
  if (!closesAt) return null;
  const t = parseStamp(closesAt);
  if (!Number.isFinite(t) || t > now) return null;
  return venue === "polymarket" ? "Past its end date; Polymarket has not resolved it yet" : "Past its closing time; waiting to settle";
}

// ------------------------------------------------------------------ the tab's figure row (uiux5/uiux6 KPI rows)

type KpiRowIn = { event: string; outcome: string; changeDay: number | null; dollarsDay: number; venue: string };
export type BetBoardKpiIn = {
  venue: string;
  asOf: string | null;
  subjects: ReadonlyArray<{ subject: string; n: number; filters: Record<string, number> }>;
  lead: { movers: readonly KpiRowIn[]; volume: readonly KpiRowIn[] };
};
export type BetKpi = { key: string; label: string; value: string; sub?: string; title: string };

const rowLabel = (r: { event: string; outcome: string }) => (r.outcome && r.outcome !== r.event && !r.event.endsWith(r.outcome) ? `${r.event}: ${r.outcome}` : r.event);
const sumFilter = (b: BetBoardKpiIn, f: string) => b.subjects.reduce((s, c) => s + (Number(c.filters?.[f]) || 0), 0);

/**
 * The figure row at the top of the Kalshi and Polymarket tabs, from the board the tab has already loaded: no request of
 * its own. Counts are of the stored open markets; the mover and the most traded are the board's own first rows.
 */
export function betKpis(board: BetBoardKpiIn, now = Date.now()): BetKpi[] {
  const open = board.subjects.reduce((s, c) => s + (Number(c.n) || 0), 0);
  const mover = board.lead.movers[0];
  const top = board.lead.volume[0];
  const moved = mover ? moveWords(mover.venue, mover.changeDay) : null;
  const age = freshWords(board.asOf, now);
  return [
    { key: "open", label: "Open markets", value: open.toLocaleString("en-US"), sub: `${board.subjects.length} subjects`, title: "Open markets in the stored list, every subject" },
    { key: "closing", label: "Closing in 24h", value: sumFilter(board, "closing").toLocaleString("en-US"), title: "Open markets whose closing time is in the next 24 hours" },
    { key: "both", label: "On both exchanges", value: sumFilter(board, "matched").toLocaleString("en-US"), title: "Markets whose question and outcome match one on the other exchange word for word (the rules are not compared)" },
    { key: "mover", label: "Biggest mover today", value: moved ? `${moved.text} pts` : "–", sub: mover ? rowLabel(mover) : undefined, title: moved ? moved.title : "No market moved two points or more on $500 or more of trading" },
    { key: "volume", label: "Most traded today", value: top ? `$${short(top.dollarsDay)}` : "–", sub: top ? rowLabel(top) : undefined, title: "Dollars traded in the last 24 hours (Kalshi contracts valued at the price)" },
    { key: "age", label: "Stored list read", value: age ? age.replace(/^read /, "") : "–", title: "When the newest market in the stored list was read; the list is re-read every half hour" },
  ];
}
