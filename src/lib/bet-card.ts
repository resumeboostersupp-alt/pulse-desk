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
export const short = (x: number): string => {
  // e2e1: each unit is chosen after rounding, so 999,600 reads "1.0M", not "1000K", and 9,960 reads "10K", not "10.0K".
  const tenthsK = Math.round(x / 100) / 10;
  if (Math.round(x / 1e3) >= 1000) return `${(Math.round(x / 1e5) / 10).toFixed(1)}M`;
  if (tenthsK >= 10) return `${Math.round(x / 1e3)}K`;
  if (Math.round(x) >= 1000) return `${tenthsK.toFixed(1)}K`;
  return `${Math.round(x)}`;
};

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
export const parseStamp = (raw: string): number => {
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

/** datacheck1: a stored row older than this is past its list's rhythm by more than a lap, and says why. */
export const QUIET_AFTER_MS = 2 * 3600_000;

/**
 * datacheck1 (bets12 at 18:30Z on 2026-12-22: Polymarket's oldest open row 2,877 minutes old): why a stored row is
 * older than the half hour its list is re-read in, or null. Polymarket's list re-reads only the 600 events most traded
 * in the last day each refresh (bets.server.ts polymarketBets), so a quieter question keeps its last read, two days
 * old and more; Kalshi's list comes round in parts, so a row waits for its part. The age itself is the row's ReadAt.
 */
export function quietWords(venue: string, at: string | null | undefined, now = Date.now()): { text: string; title: string } | null {
  if (!at) return null;
  const t = parseStamp(at);
  if (!Number.isFinite(t) || now - t < QUIET_AFTER_MS) return null;
  return venue === "polymarket"
    ? { text: "quiet: not re-read", title: "Each half hour the site re-reads only Polymarket's 600 most traded events; this quieter question keeps the price read at the time shown until it is among them again. Press it for the live quote." }
    : { text: "waiting for its part of the list", title: "Kalshi's list of every open market is re-read in parts, a few hours a lap; this row keeps the price read at the time shown until its part comes round. Press it for the live quote." };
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
  /** bets4 (market coverage): how many stored markets the board read, and whether that was its cap. */
  read?: number;
  capped?: boolean;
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
    {
      key: "open",
      label: "Open markets",
      value: open.toLocaleString("en-US"),
      sub: board.capped && board.read ? `${board.subjects.length} subjects · read capped at ${board.read.toLocaleString("en-US")}` : `${board.subjects.length} subjects`,
      title: board.capped && board.read ? `Open markets in the stored list, every subject. The board reads at most ${board.read.toLocaleString("en-US")} stored markets (most traded first), and it reached that cap: the least traded markets past it are not on the board, though the question list still searches them.` : "Open markets in the stored list, every subject",
    },
    { key: "closing", label: "Closing in 24h", value: sumFilter(board, "closing").toLocaleString("en-US"), title: "Open markets whose closing time is in the next 24 hours" },
    { key: "both", label: "On both exchanges", value: sumFilter(board, "matched").toLocaleString("en-US"), title: "Markets whose question and outcome match one on the other exchange word for word (the rules are not compared)" },
    { key: "mover", label: "Biggest mover today", value: moved ? `${moved.text} pts` : "–", sub: mover ? rowLabel(mover) : undefined, title: moved ? moved.title : "No market moved two points or more on $500 or more of trading" },
    { key: "volume", label: "Most traded today", value: top ? `$${short(top.dollarsDay)}` : "–", sub: top ? rowLabel(top) : undefined, title: "Dollars traded in the last 24 hours (Kalshi contracts valued at the price)" },
    { key: "age", label: "Stored list read", value: age ? age.replace(/^read /, "") : "–", title: "When the newest market in the stored list was read; the list is re-read every half hour" },
  ];
}

// ------------------------------------------------------------------ liquidity and spread context (bets4)

/**
 * The depth word's rule, stated once so the title and the test read the same figures. Deep: a two-sided quote within
 * 2 cents with $1,000 or more resting at the best bid and at the best ask. Thin: one side missing, a spread over
 * 5 cents, or under $100 resting on either side. Fair: everything between. Without the sizes, never "deep".
 */
export const LIQ_RULE = { deepSpread: 0.02, deepDollars: 1000, thinSpread: 0.05, thinDollars: 100 } as const;

export type LiquidityWords = { depth: "deep" | "fair" | "thin"; spread: string; resting: string | null; title: string };

/** Cents: one decimal when the tenth is not zero ("0.5¢"), whole cents otherwise. */
const centsText = (x: number) => {
  const c = Math.round(x * 1000) / 10;
  return `${Number.isInteger(c) ? c.toFixed(0) : c.toFixed(1)}¢`;
};

/**
 * How easy the shown price is to trade at, from the stored or hot quote: the spread (and after fees when the server
 * worked it out), the money resting at the best bid and ask (size x price: a contract or share pays $1), and a depth
 * word by LIQ_RULE. null with no quote at all. Context only: it says nothing about which side is right.
 */
export function liquidityWords(q: { bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; spreadAfterFees: number | null }): LiquidityWords | null {
  const ok = (x: number | null) => (x != null && Number.isFinite(x) && x > 0 && x < 1 ? x : null);
  const bid = ok(q.bid);
  const ask = ok(q.ask);
  if (bid == null && ask == null) return null;
  const sized = (size: number | null, price: number | null) => (size != null && Number.isFinite(size) && size > 0 && price != null ? size * price : null);
  const atBid = sized(q.bidSize, bid);
  const atAsk = sized(q.askSize, ask);
  const title = `How easy this price is to trade at, from the quote shown. Deep: a spread of ${centsText(LIQ_RULE.deepSpread)} or less with $1,000 or more resting at the best bid and at the best ask. Thin: one side missing, a spread over ${centsText(LIQ_RULE.thinSpread)}, or under $${LIQ_RULE.thinDollars} resting on either side. Fair: between. Resting money is the size at the best price times the price (each contract or share pays $1). Context only; it does not say which side is right.`;
  const resting = atBid != null || atAsk != null ? `${atBid != null ? `$${short(atBid)}` : "–"} bid / ${atAsk != null ? `$${short(atAsk)}` : "–"} ask resting` : null;
  if (bid == null || ask == null || ask < bid) return { depth: "thin", spread: bid == null ? "no bid" : ask == null ? "no ask" : "crossed quote", resting, title };
  const gap = ask - bid;
  const after = q.spreadAfterFees != null && Number.isFinite(q.spreadAfterFees) && q.spreadAfterFees > gap + 1e-9 ? ` (${centsText(q.spreadAfterFees)} after fees)` : "";
  const small = (x: number | null, bar: number) => x != null && x < bar;
  const depth: LiquidityWords["depth"] =
    gap > LIQ_RULE.thinSpread + 1e-9 || small(atBid, LIQ_RULE.thinDollars) || small(atAsk, LIQ_RULE.thinDollars)
      ? "thin"
      : gap <= LIQ_RULE.deepSpread + 1e-9 && atBid != null && atAsk != null && atBid >= LIQ_RULE.deepDollars && atAsk >= LIQ_RULE.deepDollars
        ? "deep"
        : "fair";
  return { depth, spread: `spread ${centsText(gap)}${after}`, resting, title };
}

// ------------------------------------------------------------------ the coverage mood per bet (bets4, on sentiment4)

export type MoodChipIn = { word: string; n: number; label: string };
/** The registered forward test behind the coverage mood (sentiment4); the chip's title and link name it. */
export const MOOD_TEST_ID = "2026-12-14-sentiment4-bet-leadlag";
export type MoodChip = { text: string; tone: Tone; title: string };

/**
 * The stored coverage mood of a bet's event (sentiment4's bet_mood, toward its first outcome) as a small chip for the
 * board rows: which way the matched stories lean and how many. null when there is no lean to report ("none", "thin").
 * Always untested: the title names the registered test that has not been judged.
 */
export function moodChip(m: MoodChipIn | null | undefined, registerId: string): MoodChip | null {
  if (!m || !Number.isFinite(m.n) || m.n <= 0) return null;
  const stories = `${m.n} ${m.n === 1 ? "story" : "stories"}`;
  const label = m.label || "Yes";
  let text: string;
  let tone: Tone = "flat";
  if (m.word === "leans yes") {
    text = `news leans ${label}`;
    tone = "up";
  } else if (m.word === "leans no") {
    text = label === "Yes" ? "news leans No" : `news leans against ${label}`;
    tone = "down";
  } else if (m.word === "split") text = "news split";
  else if (m.word === "reporting") text = "news reporting, no lean";
  else return null;
  return {
    text: `${text} · ${stories}`,
    tone,
    title: `What the matched news coverage of this question says toward ${label}, counted by the site's stance rules over the stories in its window (sentiment4). Context only, not tested: whether this mood says anything the price does not is a registered test that has not been judged (${registerId}). Open the question for the stories.`,
  };
}
