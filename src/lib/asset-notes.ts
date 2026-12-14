// Two lines for the price tabs (assets2-c, 2026-12-14; Part 1 review items 4 and 5). Pure, display only: no figure is
// computed here beyond counting rows and reading the exchange calendar.
//   sessionLine   the Stocks tab: where the US regular session stands, from nyse-calendar.ts (holidays and half days).
//   cryptoArrival the Crypto tab: how its coins' prices arrive (live feed, or a summary the server reads).
import { HALF_DAY_CLOSE_MINUTE, OPEN_MINUTE, closeMinuteOf, isHalfDay, isSession, newYorkNow, nextSession } from "./nyse-calendar.ts";

const PRE_MINUTE = 4 * 60;
const POST_END_MINUTE = 20 * 60;

const clock = (minute: number): string => {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"} ET`;
};

const span = (mins: number): string => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
};

const weekday = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const dated = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });

/** When the next regular session opens, said plainly: "today", "tomorrow", a weekday this week, or a date. */
function opensText(today: string, next: string): string {
  const days = Math.round((Date.parse(`${next}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const when = days === 0 ? "today" : days === 1 ? "tomorrow" : days < 7 ? weekday(next) : dated(next);
  return `${when} ${clock(OPEN_MINUTE)}`;
}

/** The US session line: "US stocks: regular session · closes 4:00 PM ET (in 2 h 10 min)", "Closed until Monday 9:30 AM ET", … */
export function sessionLine(now: number): string {
  const { day, minute } = newYorkNow(now);
  const close = closeMinuteOf(day);
  if (close != null) {
    const half = isHalfDay(day) ? " (half day)" : "";
    if (minute >= OPEN_MINUTE && minute < close) return `US stocks: regular session${half} · closes ${clock(close)} (in ${span(close - minute)})`;
    if (minute >= PRE_MINUTE && minute < OPEN_MINUTE) return `US stocks: pre-market · the regular session opens ${clock(OPEN_MINUTE)} (in ${span(OPEN_MINUTE - minute)})`;
    const postEnd = close === HALF_DAY_CLOSE_MINUTE ? 17 * 60 : POST_END_MINUTE;
    if (minute >= close && minute < postEnd) return `US stocks: after hours until ${clock(postEnd)} · closed${half} at ${clock(close)}; next regular session ${opensText(day, nextSession(day))}`;
    if (minute < PRE_MINUTE) return `US stocks: closed · pre-market from ${clock(PRE_MINUTE)}, regular session ${clock(OPEN_MINUTE)}`;
  }
  const next = isSession(day) && minute < OPEN_MINUTE ? day : nextSession(day);
  const why = isSession(day) ? "" : [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()) ? " (weekend)" : " (market holiday)";
  return `US stocks: closed${why} until ${opensText(day, next)}`;
}

export type CoinRow = { kind: string; venue?: string; feed?: string };

/**
 * The Crypto tab's "how prices arrive" line, from the rows and which feeds are connected. A coin read from Kraken counts
 * as live only while Kraken's socket is up; the further exchanges are always read by the server.
 */
export function cryptoArrival(rows: readonly CoinRow[], live: { coinbase: boolean; kraken: boolean }): string {
  const coins = rows.filter((r) => r.kind === "crypto");
  if (!coins.length) return "";
  const n = (x: number) => x.toLocaleString("en-US");
  const kraken = coins.filter((r) => r.venue === "kraken").length;
  const other = coins.filter((r) => r.venue != null && r.venue !== "kraken").length;
  // A coin with a stream symbol (feed) and no venue is Yahoo's (market.functions.ts quoteWide); the rest are Coinbase's.
  const yahoo = coins.filter((r) => r.venue == null && r.feed).length;
  const coinbase = coins.length - kraken - other - yahoo;
  const parts: string[] = [];
  if (coinbase) parts.push(`${n(coinbase)} from Coinbase${live.coinbase ? "'s live feed" : " (live feed not connected: read by the server)"}`);
  if (kraken) parts.push(`${n(kraken)} from Kraken${live.kraken ? "'s live feed" : " (live feed not connected: read by the server)"}`);
  if (yahoo) parts.push(`${n(yahoo)} from Yahoo's stock-and-coin feed`);
  if (other) parts.push(`${n(other)} from other exchanges' price summaries, read by the server about once a minute`);
  return `How these ${n(coins.length)} coins are priced: ${parts.join("; ")}. A coin with no trade time from its exchange shows when the price was read ("Price read").`;
}
