// bets13 (owner 2026-12-22: "Please continue upgrading everything"; "Find edges"): the recorder and grader of
// 2026-12-08-kalshi-dear-maker-tapes-forward, under the rules fixed before its first paper order by
// 2026-12-22-bets13-kalshi-dear-maker-recorder-rules. Pure: no database, no network. A paper order is a stored row; nothing
// here can place an order on any venue, and nothing here sizes a position or advises one.
//
// The rule, in short (the register entries are the source; this file follows them):
//   - once per New York day, at the first run at or after 14:00 New York, the open markets of each series of H9's fixed
//     list are read from Kalshi's public list; a market whose yes bid is 91-99 cents and whose close is 24 hours or more
//     away gets one paper resting buy of "yes" at that bid (one contract);
//   - each market's public tape is read once, after its close; an order is FILLED THROUGH by the first later trade
//     strictly below its price, before the close (FILLED AT, reported only: at or below);
//   - result per contract = settlement (1 or 0) - price - the maker fee in force on the fill's New York day;
//   - events weigh the same; standard errors grouped by series and New York close day; halves by close day;
//   - judged at 1,000 filled orders in 40 series-days, or on 2027-12-31 (fewer than 300 then: TOO FEW TO TELL).
import { createHash } from "node:crypto";
import { clusteredMean, type Stat } from "../bets-strategy.ts";
import { kalshiFills } from "../kalshi-fills-results.ts";

export const MAKER_ID = "2026-12-08-kalshi-dear-maker-tapes-forward";
export const MAKER_RULES_ID = "2026-12-22-bets13-kalshi-dear-maker-recorder-rules";

export const MAKER_RULE = Object.freeze({
  minBid: 0.91,
  maxBid: 0.99,
  minLeadMs: 24 * 3600_000,
  sampleHourNY: 14,
  capPerDay: 300,
  maxPagesPerSeries: 5,
  makerRate: 0.0175,
  tapeDeadlineDays: 14,
  unsettledDays: 30,
  judgeFills: 1000,
  judgeSeriesDays: 40,
  judgeOn: "2027-12-31",
  tooFew: 300,
  cryptoCloseNY: "17:00",
});

export type Category = "crypto" | "economic" | "weather";

/** H9's fixed series list (the 105 series of src/lib/kalshi-fills-results.ts, the same rule and archive as H9). */
export const H9_SERIES: ReadonlyMap<string, Category> = new Map(
  kalshiFills.series.map((s) => [s.series, s.category as Category]),
);

/** A market's series: the part of its event ticker (or, failing that, its own ticker) before the first '-'. */
export const seriesOf = (eventOrTicker: string): string => String(eventOrTicker ?? "").split("-")[0];

const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** The New York calendar day (YYYY-MM-DD), hour and minute of an instant. */
export function nyParts(ms: number): { day: string; hour: number; minute: number } {
  const p = Object.fromEntries(NY.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

/** The New York day whose sample is due now, or null: due from 14:00 New York until that day's sample is complete. */
export function sampleDay(now: number, completedDay: string | null | undefined): string | null {
  const p = nyParts(now);
  if (p.hour < MAKER_RULE.sampleHourNY) return null;
  return completedDay === p.day ? null : p.day;
}

export type ListedMarket = { ticker: string; event: string; yesBid: number | null; closeAt: number | null; status: string };

const num = (x: unknown): number | null => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) ? v : null;
};

/** One page of Kalshi's GET /markets: the markets and the next cursor ("" when none). Prices as dollars or cents. */
export function parseMarketsPage(body: unknown): { markets: ListedMarket[]; cursor: string } {
  const b = (body ?? {}) as { markets?: unknown; cursor?: unknown };
  const out: ListedMarket[] = [];
  for (const m of Array.isArray(b.markets) ? (b.markets as Array<Record<string, unknown>>) : []) {
    if (!m || typeof m.ticker !== "string" || !m.ticker) continue;
    const dollars = num(m.yes_bid_dollars);
    const cents = num(m.yes_bid);
    const yesBid = dollars != null ? dollars : cents != null ? cents / 100 : null;
    const close = typeof m.close_time === "string" ? Date.parse(m.close_time) : NaN;
    out.push({ ticker: m.ticker, event: typeof m.event_ticker === "string" ? m.event_ticker : m.ticker, yesBid, closeAt: Number.isFinite(close) ? close : null, status: String(m.status ?? "") });
  }
  return { markets: out, cursor: typeof b.cursor === "string" ? b.cursor : "" };
}

const OPEN = new Set(["active", "open"]);
const EPS = 1e-9;

/** Whether a listed market gets a paper order at a read made at `readAt` (the registered eligibility). */
export function qualifies(m: ListedMarket, readAt: number): boolean {
  const category = H9_SERIES.get(seriesOf(m.event || m.ticker));
  if (!category || !OPEN.has(m.status)) return false;
  if (m.yesBid == null || m.closeAt == null) return false;
  const cents = Math.round(m.yesBid * 100);
  if (Math.abs(m.yesBid * 100 - cents) > 1e-6) return false; // whole cents only
  if (cents < MAKER_RULE.minBid * 100 - EPS || cents > MAKER_RULE.maxBid * 100 + EPS) return false;
  if (m.closeAt - readAt < MAKER_RULE.minLeadMs) return false;
  if (category === "crypto") {
    const c = nyParts(m.closeAt);
    if (`${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")}` !== MAKER_RULE.cryptoCloseNY) return false;
  }
  return true;
}

export type PaperOrder = { ticker: string; nyDay: string; series: string; event: string; category: Category; placedAt: number; price: number; closeAt: number };

export function orderOf(m: ListedMarket, readAt: number, nyDay: string): PaperOrder {
  const series = seriesOf(m.event || m.ticker);
  return { ticker: m.ticker, nyDay, series, event: m.event, category: H9_SERIES.get(series) as Category, placedAt: readAt, price: Math.round((m.yesBid as number) * 100) / 100, closeAt: m.closeAt as number };
}

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

/** The day's cap: at most `cap` orders, those with the lowest SHA-1 of "<ticker>|<New York day>"; the rest counted. */
export function capOrders<T extends { ticker: string; nyDay: string }>(orders: readonly T[], cap: number = MAKER_RULE.capPerDay): { kept: T[]; capped: number } {
  if (orders.length <= cap) return { kept: [...orders], capped: 0 };
  const kept = [...orders].sort((a, b) => (sha1(`${a.ticker}|${a.nyDay}`) < sha1(`${b.ticker}|${b.nyDay}`) ? -1 : 1)).slice(0, cap);
  return { kept, capped: orders.length - cap };
}

export type FeeSchedule = { day: string; feeType: string; multiplier: number | null };

/** The schedule in force on a New York day: that day's stored read, else the nearest earlier one; null when none. */
export function scheduleFor(fees: readonly FeeSchedule[], day: string): FeeSchedule | null {
  let best: FeeSchedule | null = null;
  for (const f of fees) if (f.day <= day && (!best || f.day > best.day)) best = f;
  return best;
}

/**
 * The maker fee per contract at price P under a schedule: 0.0175 x max(1, multiplier) x P x (1 - P) when the series is
 * designated for maker fees (its fee type names maker fees), else 0; the higher case (0.0175 x P x (1 - P)) when no
 * schedule is stored or its fee type is not one this site can read ("assumed"). Unrounded (a paper order has no size).
 */
export function makerFee(price: number, s: FeeSchedule | null): { fee: number; assumed: boolean } {
  const base = MAKER_RULE.makerRate * price * (1 - price);
  if (!s) return { fee: base, assumed: true };
  const t = s.feeType.toLowerCase();
  if (t.includes("maker")) return { fee: base * Math.max(1, typeof s.multiplier === "number" && Number.isFinite(s.multiplier) ? s.multiplier : 1), assumed: false };
  if (t.startsWith("quadratic") || t === "fee_free" || t === "free") return { fee: 0, assumed: false };
  return { fee: base, assumed: true };
}

/** A one-contract order's fee rounded up to the cent (reported beside the judged figure, never judged). */
export const roundedFee = (fee: number) => (fee > 0 ? Math.ceil(fee * 100 - 1e-9) / 100 : 0);

export type TapeRow = { at: number; yesPrice: number };

/** The first trade strictly after placement and at or before the close that prints strictly below (through) / at or below (at) the price. */
export function fillOf(o: { placedAt: number; price: number }, closeAt: number, tape: readonly TapeRow[]): { through: number | null; at: number | null } {
  let through: number | null = null;
  let at: number | null = null;
  for (const t of tape) {
    if (!(t.at > o.placedAt) || t.at > closeAt) continue;
    if (t.yesPrice < o.price - EPS && (through == null || t.at < through)) through = t.at;
    if (t.yesPrice <= o.price + EPS && (at == null || t.at < at)) at = t.at;
  }
  return { through, at };
}

/** One order as the grader sees it after its market's tape and result are read. */
export type GradedOrder = {
  ticker: string;
  event: string;
  series: string;
  category: Category;
  nyDay: string;
  price: number;
  placedAt: number;
  /** The market's close as Kalshi gave it after the close; null while the market is open. */
  closeAt: number | null;
  tape: "waiting" | "reading" | "done" | "incomplete";
  throughAt: number | null;
  atAt: number | null;
  /** bet_results: true yes, false no, null void, undefined no row yet. */
  yes: boolean | null | undefined;
  /** The fee schedule in force on the fill's New York day (for a through fill; else the order's day). */
  schedule: FeeSchedule | null;
};

export type MakerState = "collecting" | "PASS" | "NO EDGE" | "TOO FEW TO TELL";

export type MakerStatus = {
  registerId: string;
  rulesId: string;
  state: MakerState;
  why: string;
  orders: { written: number; byCategory: Record<Category, number>; days: number; open: number; closedEarly: number };
  tapes: { waiting: number; reading: number; done: number; incomplete: number };
  filledThrough: number;
  filledAt: number;
  unfilled: number;
  unsettled: number;
  voided: number;
  feeAssumed: number;
  fillThroughRate: number | null;
  seriesDays: number;
  /** Cents a contract, after the maker fee; events weigh the same, standard errors by series and New York close day. */
  through: Stat;
  early: Stat;
  late: Stat;
  splitDay: string | null;
  /** Reported, never judged: the same with fills AT the price (the H9 measure), and with a one-contract rounded fee. */
  atPrice: Stat;
  roundedFee: Stat;
  /** The loss on wrong favourites: filled-through settled orders that lost, and their mean loss (cents). */
  wrong: { n: number; meanLossC: number | null };
};

const cents = (s: Stat): Stat => ({ ...s, mean: s.mean == null ? null : Math.round(s.mean * 10000) / 100, se: s.se == null ? null : Math.round(s.se * 10000) / 100 });

/** Events weigh the same: one row per event (the mean of its orders' results), clustered by series and New York close day. */
function eventStat(rows: ReadonlyArray<{ event: string; cluster: string; x: number }>): Stat {
  const by = new Map<string, { cluster: string; sum: number; n: number }>();
  for (const r of rows) {
    const e = by.get(r.event) ?? { cluster: r.cluster, sum: 0, n: 0 };
    e.sum += r.x;
    e.n += 1;
    by.set(r.event, e);
  }
  return clusteredMean([...by.values()].map((e) => ({ cluster: e.cluster, x: e.sum / e.n })));
}

export function makerStatus(orders: readonly GradedOrder[], now: number): MakerStatus {
  const byCategory: Record<Category, number> = { crypto: 0, economic: 0, weather: 0 };
  for (const o of orders) byCategory[o.category] += 1;
  const tapes = { waiting: 0, reading: 0, done: 0, incomplete: 0 };
  for (const o of orders) tapes[o.tape] += 1;
  const done = orders.filter((o) => o.tape === "done" && o.closeAt != null);
  const filled = done.filter((o) => o.throughAt != null);
  const day = (ms: number) => nyParts(ms).day;
  const tooLate = (o: GradedOrder) => o.closeAt != null && now - o.closeAt > MAKER_RULE.unsettledDays * 86400_000;
  const settledFilled = filled.filter((o) => o.yes === true || o.yes === false);
  const row = (o: GradedOrder, at: number | null, fee: (o: GradedOrder) => number) => ({ event: o.event, cluster: `${o.series}|${day(o.closeAt as number)}`, x: ((o.yes as boolean) ? 1 : 0) - o.price - fee(o), closeDay: day(o.closeAt as number), at });
  const feeOf = (o: GradedOrder) => makerFee(o.price, o.schedule).fee;
  const rows = settledFilled.map((o) => row(o, o.throughAt, feeOf));
  const daysSorted = rows.map((r) => r.closeDay).sort();
  const splitDay = daysSorted.length ? daysSorted[Math.floor((daysSorted.length - 1) / 2)] : null;
  const through = eventStat(rows);
  const early = eventStat(rows.filter((r) => splitDay != null && r.closeDay <= splitDay));
  const late = eventStat(rows.filter((r) => splitDay != null && r.closeDay > splitDay));
  const atRows = done.filter((o) => o.atAt != null && (o.yes === true || o.yes === false)).map((o) => row(o, o.atAt, feeOf));
  const roundRows = settledFilled.map((o) => row(o, o.throughAt, (x) => roundedFee(feeOf(x))));
  const seriesDays = new Set(rows.map((r) => r.cluster)).size;
  const lost = settledFilled.filter((o) => o.yes === false);
  const n = settledFilled.length;
  let state: MakerState = "collecting";
  let why = `${n.toLocaleString("en-US")} filled paper orders settled in ${seriesDays} series-days; judged at ${MAKER_RULE.judgeFills.toLocaleString("en-US")} in ${MAKER_RULE.judgeSeriesDays} series-days or on ${MAKER_RULE.judgeOn}.`;
  const judgeDay = Date.parse(`${MAKER_RULE.judgeOn}T00:00:00Z`);
  const due = (n >= MAKER_RULE.judgeFills && seriesDays >= MAKER_RULE.judgeSeriesDays) || now >= judgeDay;
  if (due) {
    if (n < MAKER_RULE.tooFew) {
      state = "TOO FEW TO TELL";
      why = `${n} filled paper orders by ${MAKER_RULE.judgeOn}, under ${MAKER_RULE.tooFew}.`;
    } else {
      const pass = through.mean != null && through.mean > 0 && through.se != null && through.mean >= 2 * through.se && (early.mean ?? -1) > 0 && (late.mean ?? -1) > 0;
      state = pass ? "PASS" : "NO EDGE";
      why = pass ? "Above zero by 2 standard errors over all fills and above zero in each half by date." : "Not above zero by 2 standard errors over all fills with both halves above zero.";
    }
  }
  const open = orders.filter((o) => o.closeAt == null || o.tape === "waiting" || o.tape === "reading").length;
  return {
    registerId: MAKER_ID,
    rulesId: MAKER_RULES_ID,
    state,
    why,
    orders: { written: orders.length, byCategory, days: new Set(orders.map((o) => o.nyDay)).size, open, closedEarly: done.filter((o) => (o.closeAt as number) - o.placedAt < MAKER_RULE.minLeadMs).length },
    tapes,
    filledThrough: filled.length,
    filledAt: done.filter((o) => o.atAt != null).length,
    unfilled: done.filter((o) => o.atAt == null).length,
    unsettled: filled.filter((o) => o.yes === undefined && tooLate(o)).length,
    voided: filled.filter((o) => o.yes === null).length,
    feeAssumed: settledFilled.filter((o) => makerFee(o.price, o.schedule).assumed).length,
    fillThroughRate: done.length ? Math.round((filled.length / done.length) * 1000) / 1000 : null,
    seriesDays,
    through: cents(through),
    early: cents(early),
    late: cents(late),
    splitDay,
    atPrice: cents(eventStat(atRows)),
    roundedFee: cents(eventStat(roundRows)),
    wrong: { n: lost.length, meanLossC: lost.length ? Math.round((lost.reduce((a, o) => a + o.price + feeOf(o), 0) / lost.length) * 10000) / 100 : null },
  };
}

/** What an answer may show before the test is judged: every count, and no result (algo14). The kept row holds the whole. */
export function shownStatus(s: MakerStatus): MakerStatus {
  if (s.state !== "collecting") return s;
  const bare = (x: Stat): Stat => ({ ...x, mean: null, se: null });
  return { ...s, through: bare(s.through), early: bare(s.early), late: bare(s.late), atPrice: bare(s.atPrice), roundedFee: bare(s.roundedFee), wrong: { n: 0, meanLossC: null } };
}

/** One plain line for the test ledger and the job's note (a public log): the result only once the test is judged. */
export function makerLine(s: MakerStatus): string {
  if (!s.orders.written) return "No paper order written yet: the recorder writes its first at 2 pm New York on its first day live.";
  const r = s.state === "collecting" ? "the result is read once, when the test is judged" : s.through.mean == null ? "no settled fill yet" : `${s.through.mean > 0 ? "+" : ""}${s.through.mean}¢ a contract after the maker fee${s.through.se != null ? ` (SE ${s.through.se})` : ""}`;
  return `${s.orders.written.toLocaleString("en-US")} paper orders on ${s.orders.days} days; ${s.filledThrough} filled through, ${s.filledAt} filled at the price, ${s.unfilled} unfilled; ${r}. ${s.state === "collecting" ? "Collecting" : s.state}: ${s.why}`;
}
