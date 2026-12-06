// Free-data sweep, Under $10 tab (2026-12-06): Nasdaq's Reg SHO threshold list (www.nasdaqtrader.com, no key; the
// site already reads trading halts from the same host). A Nasdaq-listed stock goes on the list after five straight
// settlement days with large failures to deliver (10,000 shares or more and at least 0.5% of shares out); after 13
// straight days on it, brokers must close out the failed positions. The list is dominated by small companies and
// leveraged funds. One pipe-delimited file per trading day, published after the close at
// /dynamic/symdir/regsho/nasdaqth{YYYYMMDD}.txt. Shape confirmed with one live request on 2026-12-05: header
// "Symbol|Security Name|Market Category|Reg SHO Threshold Flag|Rule 3210|Filler", one row per stock, then a
// timestamp line ("20261204230009"). The list is a regulatory publication Nasdaq must post. Pure: no request here.
// Context only; not used in any score.

export const REGSHO_PAGE = "https://www.nasdaqtrader.com/trader.aspx?id=regshothreshold";
export const regShoUrl = (yyyymmdd: string) => `https://www.nasdaqtrader.com/dynamic/symdir/regsho/nasdaqth${yyyymmdd}.txt`;

const CATEGORY: Record<string, string> = { Q: "Global Select", G: "Global Market", S: "Capital Market" };

export type ThresholdRow = { symbol: string; name: string; tier: string; rule3210: boolean };
export type ThresholdList = { day: string; rows: ThresholdRow[] };

/** One day's list. Null when the header is not the one expected. Pure. */
export function parseRegSho(text: unknown, day: string): ThresholdList | null {
  if (typeof text !== "string") return null;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = (lines.shift() ?? "").split("|");
  if (head[0] !== "Symbol" || head[1] !== "Security Name" || head[3] !== "Reg SHO Threshold Flag") return null;
  const rows: ThresholdRow[] = [];
  for (const l of lines) {
    const c = l.split("|");
    if (c.length < 4 || !/^[A-Z][A-Z0-9.\-]{0,9}$/.test(c[0]) || c[3] !== "Y") continue;
    rows.push({ symbol: c[0], name: c[1].trim(), tier: CATEGORY[c[2]] ?? c[2], rule3210: c[4] === "Y" });
  }
  return { day, rows };
}

/** The last `n` weekdays before `now` (US Eastern date), newest first, as YYYYMMDD. Holidays are not known here. */
export function lastWeekdays(now: number, n = 2): string[] {
  const et = new Date(new Date(now).toLocaleString("en-US", { timeZone: "America/New_York" }));
  // Before 23:30 Eastern today's file is not out yet: start from yesterday.
  const d = new Date(Date.UTC(et.getFullYear(), et.getMonth(), et.getDate()));
  if (et.getHours() * 60 + et.getMinutes() < 23 * 60 + 30) d.setUTCDate(d.getUTCDate() - 1);
  const out: string[] = [];
  while (out.length < n) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10).replace(/-/g, ""));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out;
}

export type ThresholdView = { day: string; count: number; rows: ThresholdRow[]; added: string[] | null; dropped: string[] | null; prevDay: string | null };

/** The newest list, and what joined or left it since the day before when both were read. Pure. */
export function compareRegSho(latest: ThresholdList, prev: ThresholdList | null): ThresholdView {
  const now = new Set(latest.rows.map((r) => r.symbol));
  const before = prev ? new Set(prev.rows.map((r) => r.symbol)) : null;
  return {
    day: latest.day,
    count: latest.rows.length,
    rows: latest.rows,
    added: before ? [...now].filter((s) => !before.has(s)) : null,
    dropped: before ? [...before].filter((s) => !now.has(s)) : null,
    prevDay: prev?.day ?? null,
  };
}
