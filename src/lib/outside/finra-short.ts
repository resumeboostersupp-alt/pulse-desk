// FINRA daily short-sale volume: how much of each stock's off-exchange trading was short sales. Not an
// OutsideReader; a plain data function the stock and fund cards can show. Source: FINRA's public daily files, no key.
// https://cdn.finra.org/equity/regsho/daily/CNMSshvol{YYYYMMDD}.txt
// Pipe-delimited: Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market, volumes may be fractional, and the
// file ends with a bare record count. A date with no file (holiday, or not yet posted) answers 403.

/** A page a person can open describing the files. */
export const FINRA_PAGE = "https://www.finra.org/finra-data/browse-catalog/short-sale-volume-data/daily-short-sale-volume-files";

export const SHORT_VOLUME_NOTE =
  "This is short SALES volume on FINRA-reported off-exchange venues (much of it market makers hedging the orders they fill), " +
  "not short INTEREST (the shares held short), so a high share is normal and does not by itself mean traders expect a fall. " +
  "It has not been tested here as a signal.";

export type ShortDay = { short: number; total: number };

/** One file's text to symbol -> { short, total }. Pass `only` to keep just those symbols (upper case). */
export function parseShortFile(text: string, only?: Set<string>): Map<string, ShortDay> {
  const out = new Map<string, ShortDay>();
  if (typeof text !== "string") return out;
  for (const line of text.split(/\r?\n/)) {
    const f = line.split("|");
    if (f.length < 5 || !/^\d{8}$/.test(f[0])) continue;
    const sym = f[1].trim().toUpperCase();
    if (!sym || (only && !only.has(sym))) continue;
    const short = Number(f[2]);
    const total = Number(f[4]);
    if (!Number.isFinite(short) || !Number.isFinite(total) || short < 0 || total <= 0) continue;
    out.set(sym, { short, total });
  }
  return out;
}

/** New York calendar date of an instant, as YYYYMMDD. */
export function newYorkDate(t: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(t));
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
}

/**
 * The last `n` weekdays before today's New York date, newest first, as YYYYMMDD file dates. Today is left out because
 * its file is posted only in the evening. Holidays are not known here; their files simply are not found.
 */
export function lastWeekdays(n: number, now: number): string[] {
  const today = newYorkDate(now);
  let d = Date.UTC(Number(today.slice(0, 4)), Number(today.slice(4, 6)) - 1, Number(today.slice(6, 8)));
  const out: string[] = [];
  while (out.length < Math.max(0, Math.floor(n))) {
    d -= 86400000;
    const day = new Date(d).getUTCDay();
    if (day === 0 || day === 6) continue;
    out.push(new Date(d).toISOString().slice(0, 10).replace(/-/g, ""));
  }
  return out;
}

export function fileUrl(date: string): string {
  return `https://cdn.finra.org/equity/regsho/daily/CNMSshvol${date}.txt`;
}

export type SymbolShort = {
  symbol: string;
  /** One entry per session found, newest first: the share of reported volume that was short sales (0 to 1). */
  daily: Array<{ date: string; shortShare: number }>;
  /** Total short volume over total volume across those sessions (0 to 1), or null when the symbol was never found. */
  average: number | null;
  sentence: string;
};

/** Volume-weighted short share per symbol across parsed days (days newest first, dates as YYYY-MM-DD). */
export function summarise(symbols: string[], days: Array<{ date: string; rows: Map<string, ShortDay> }>): SymbolShort[] {
  return symbols.map((raw) => {
    const symbol = raw.trim().toUpperCase();
    const daily: SymbolShort["daily"] = [];
    let s = 0;
    let t = 0;
    for (const day of days) {
      const r = day.rows.get(symbol);
      if (!r) continue;
      daily.push({ date: day.date, shortShare: r.short / r.total });
      s += r.short;
      t += r.total;
    }
    const average = t > 0 ? s / t : null;
    const sentence = average === null
      ? `${symbol} was not in FINRA's short-sale volume files for these sessions.`
      : `Over the last ${daily.length} session${daily.length === 1 ? "" : "s"}, ${Math.round(average * 100)}% of ${symbol}'s ` +
        `off-exchange volume reported to FINRA was short sales (latest session ${Math.round(daily[0].shortShare * 100)}%).`;
    return { symbol, daily, average, sentence };
  });
}

export type ShortVolume = {
  /** Sessions whose files were found, newest first, YYYY-MM-DD. */
  sessions: string[];
  symbols: SymbolShort[];
  note: string;
  url: string;
  source: string;
  asOf: string;
};

/**
 * One day's whole-market file, kept in memory (apiaudit 2026-12-08): every holding's card reads the same few files,
 * and each used to download them again for its one symbol. A published file never changes, so it is kept 12 hours
 * (six days at most); a date with no file yet (403/404) is remembered for 30 minutes, then asked again.
 */
const FILE_KEEP_MS = 12 * 3600_000;
const MISSING_KEEP_MS = 30 * 60_000;
const files = new Map<string, { at: number; text: string | null; p?: Promise<string | "missing" | null> }>();

async function shortFile(date: string, now: number): Promise<string | "missing" | null> {
  const kept = files.get(date);
  if (kept?.p) return kept.p;
  if (kept && now - kept.at < (kept.text === null ? MISSING_KEEP_MS : FILE_KEEP_MS)) return kept.text ?? "missing";
  const p = (async (): Promise<string | "missing" | null> => {
    const res = await fetch(fileUrl(date), {
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "text/plain" },
      signal: AbortSignal.timeout(12000),
    });
    if (res.status === 403 || res.status === 404) {
      await res.body?.cancel().catch(() => {});
      files.set(date, { at: now, text: null });
      return "missing";
    }
    if (res.status !== 200) {
      files.delete(date);
      return null;
    }
    const text = await res.text();
    files.set(date, { at: now, text });
    for (const k of [...files.keys()].sort().slice(0, Math.max(0, files.size - 6))) files.delete(k);
    return text;
  })().catch((e) => {
    files.delete(date);
    throw e;
  });
  files.set(date, { at: now, text: null, p });
  return p;
}

/** For tests: forget the kept files. */
export function resetShortFiles(): void {
  files.clear();
}

/**
 * Short-sale share of off-exchange volume for each symbol over the last few sessions. Fetches at most 5 files, one
 * at a time; a 403/404 (holiday or not yet posted) skips that date, and two misses in a row stop early. Returns
 * null on failure or when no file was found. Never throws.
 */
export async function shortVolume(symbols: string[], days = 5, now: number = Date.now()): Promise<ShortVolume | null> {
  try {
    const wanted = new Set((symbols ?? []).map((s) => String(s).trim().toUpperCase()).filter(Boolean));
    if (wanted.size === 0) return null;
    const dates = lastWeekdays(Math.min(5, Math.max(1, Math.floor(days))), now);
    const parsed: Array<{ date: string; rows: Map<string, ShortDay> }> = [];
    let misses = 0;
    for (const date of dates) {
      const got = await shortFile(date, now);
      if (got === "missing") {
        if (++misses >= 2) break;
        continue;
      }
      if (got === null) return null;
      misses = 0;
      parsed.push({ date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`, rows: parseShortFile(got, wanted) });
    }
    if (parsed.length === 0) return null;
    return {
      sessions: parsed.map((p) => p.date),
      symbols: summarise([...wanted], parsed),
      note: SHORT_VOLUME_NOTE,
      url: FINRA_PAGE,
      source: "FINRA daily short-sale volume",
      asOf: parsed[0].date,
    };
  } catch {
    return null;
  }
}
