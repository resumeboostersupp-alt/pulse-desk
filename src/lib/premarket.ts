// The before-the-open scan. The Screener's main scan measures each finished session after its close, so until the next
// close it can only show the day before. This scan fills the morning: from 8:00 a.m. New York time until the open it
// reads each stock's last pre-market trade (Alpaca's free feed: the IEX exchange only) and compares it with the last
// stored close. A stock is flagged when that gap is at least PREMARKET_MULTIPLE times its own usual daily move, the
// same size of move the after-close scan calls unusually large.
//
// Limits, shown on the page: IEX carries a small share of pre-market trading, so many stocks have no trade to read and
// a single small trade can sit far from where the stock opens; a split or a dividend overnight looks like a gap; and
// nothing here has been tested for what happens afterwards. It is a list of what moved, not of what to buy.
export const PREMARKET_MULTIPLE = 2.5;
export const PREMARKET_MAX_ROWS = 80;
export const PREMARKET_KEY = "premarket-scan";

export type PremarketRow = { symbol: string; prevClose: number; price: number; gap: number; multiple: number; tradedAt: string };
export type PremarketScan = {
  /** New York calendar day the scan is for. */
  day: string;
  at: string;
  /** The session the closes come from. */
  closeDay: string | null;
  asked: number;
  /** How many of those had a trade this morning before the open. */
  traded: number;
  rows: PremarketRow[];
};

const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });

/** New York's calendar day, minutes since midnight and whether it is Monday to Friday, at a moment. */
export function nyClock(ms: number): { day: string; minutes: number; weekday: boolean } {
  const p = Object.fromEntries(NY.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday !== "Sat" && p.weekday !== "Sun" };
}

const OPEN = 9 * 60 + 30;
/** The scan runs on weekdays from 8:00 a.m. (when IEX starts trading) until the 9:30 open, New York time. */
export function inPremarketWindow(ms: number): boolean {
  const c = nyClock(ms);
  return c.weekday && c.minutes >= 8 * 60 && c.minutes < OPEN;
}

export type LastClose = { close: number; day: string; usual: number | null };

/**
 * quotes: last trades as read now. closes: each stock's last stored close and usual daily move. A trade counts only if
 * it happened today, New York time, before the open; a close counts only if it is from an earlier day.
 */
export function buildPremarket(quotes: ReadonlyArray<{ id: string; price: number; asOf: number | null }>, closes: ReadonlyMap<string, LastClose>, now: number, asked: number): PremarketScan {
  const today = nyClock(now).day;
  const rows: PremarketRow[] = [];
  let traded = 0;
  let closeDay: string | null = null;
  for (const q of quotes) {
    const last = closes.get(q.id);
    if (!last || !(last.close > 0) || last.day >= today || q.asOf == null || !(q.price > 0)) continue;
    const when = nyClock(q.asOf);
    if (when.day !== today || when.minutes >= OPEN) continue;
    traded++;
    if (closeDay == null || last.day > closeDay) closeDay = last.day;
    if (last.usual == null || !(last.usual > 0)) continue;
    const gap = q.price / last.close - 1;
    const multiple = Math.log(q.price / last.close) / last.usual;
    if (Math.abs(multiple) >= PREMARKET_MULTIPLE) rows.push({ symbol: q.id, prevClose: last.close, price: q.price, gap, multiple, tradedAt: new Date(q.asOf).toISOString() });
  }
  rows.sort((a, b) => Math.abs(b.multiple) - Math.abs(a.multiple) || (a.symbol < b.symbol ? -1 : 1));
  return { day: today, at: new Date(now).toISOString(), closeDay, asked, traded, rows: rows.slice(0, PREMARKET_MAX_ROWS) };
}
