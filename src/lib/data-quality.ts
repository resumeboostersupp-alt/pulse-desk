// Data-quality cross-checks (owner 2026-12-06: "make sure our data is crisp"). Pure: data-quality.server.ts reads the
// sources once a day and stores the report in kv "data-quality"; the Sources tab and /api/health?detail=1 show it.
// Every finding is AMBER, never red: a disagreement between two free sources is something to look at, not an outage.
//
// 1. Cross-source agreement. Where two readers give the same number for the same day, the two are compared:
//    - coins: Coinbase's daily candle close against Yahoo's <COIN>-USD daily close (both close at 00:00 UTC);
//    - stocks: Alpaca's IEX daily bar close against Yahoo's close (IEX's last trade can differ from the consolidated
//      close by a few cents, so a real disagreement is far bigger than that);
//    - currencies: the ECB's reference rate (fixed at 14:15 Frankfurt) against Yahoo's day for the same pair. The two
//      are taken at different times of the day, so the ECB rate is compared with Yahoo's whole traded range that day:
//      the gap is how far the ECB rate falls OUTSIDE that range (0 inside it).
//    A gap over AGREE_PCT (0.5%) is flagged with the symbol and both values.
// 2. Split-adjusted history for announced splits (catalysts reader's split calendar): once a split's date has passed,
//    the daily history around it must not show the split's own jump (a 4-for-1 split as a 75% fall), which is what an
//    unadjusted series looks like.
// 3. The stale-financials count (financials-fresh.ts), carried in the same report.
import { parseYahooDaily, type CleanBar } from "./price-quality.ts";
import { FILING_LAG_DAYS } from "./financials-fresh.ts";

/** A gap between two sources above this share is flagged. */
export const AGREE_PCT = 0.005;

export type DayValue = { day: string; close: number; low?: number; high?: number };
export type AgreeRow = {
  id: string;
  label: string;
  kind: "coin" | "stock" | "fx";
  day: string;
  a: { source: string; value: number };
  b: { source: string; value: number; low?: number; high?: number };
  /** |a/b - 1|, or for currencies the distance outside b's day range. */
  gap: number;
  flagged: boolean;
};

const finitePos = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** The calendar day of a time in a time zone (Intl), "YYYY-MM-DD". */
export function dayIn(ms: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/** Coinbase /products/{id}/candles?granularity=86400 ([time, low, high, open, close, volume], newest first): day (UTC) to close. */
export function coinbaseDays(json: unknown): DayValue[] {
  if (!Array.isArray(json)) return [];
  const out: DayValue[] = [];
  for (const row of json) {
    if (!Array.isArray(row)) continue;
    const [t, l, h, , c] = row as number[];
    if (!Number.isFinite(t) || !finitePos(c)) continue;
    out.push({ day: new Date(t * 1000).toISOString().slice(0, 10), close: c, ...(finitePos(l) ? { low: l } : {}), ...(finitePos(h) ? { high: h } : {}) });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Yahoo's chart answer through the shared bad-print filter, dated in the exchange's own time zone (UTC for coins). */
export function yahooDays(raw: unknown): DayValue[] {
  const p = parseYahooDaily(raw);
  if (!p) return [];
  const tz = p.timezone ?? "UTC";
  const out = new Map<string, DayValue>();
  for (const b of p.bars as CleanBar[]) out.set(dayIn(b.t, tz), { day: dayIn(b.t, tz), close: b.c, ...(finitePos(b.l) ? { low: b.l } : {}), ...(finitePos(b.h) ? { high: b.h } : {}) });
  return [...out.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** ECB SDMX-JSON (EXR, dataonly), one or more currencies: currency to each observation's day and rate (units per euro). */
export function ecbByCurrency(json: unknown): Map<string, DayValue[]> {
  type Dim = { id?: string; values?: Array<{ id?: string }> };
  const j = json as { dataSets?: Array<{ series?: Record<string, { observations?: Record<string, unknown[]> }> }>; structure?: { dimensions?: { series?: Dim[]; observation?: Dim[] } } } | null;
  const out = new Map<string, DayValue[]>();
  const series = j?.dataSets?.[0]?.series;
  const dims = j?.structure?.dimensions?.series ?? [];
  const times = j?.structure?.dimensions?.observation?.[0]?.values ?? [];
  const curAt = dims.findIndex((d) => d.id === "CURRENCY");
  if (!series || curAt < 0) return out;
  for (const [key, ser] of Object.entries(series)) {
    const cur = dims[curAt].values?.[Number(key.split(":")[curAt])]?.id;
    if (!cur) continue;
    const rows: DayValue[] = [];
    for (const [i, v] of Object.entries(ser?.observations ?? {})) {
      const day = times[Number(i)]?.id;
      const rate = Array.isArray(v) ? v[0] : null;
      if (typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && finitePos(rate)) rows.push({ day, close: rate });
    }
    out.set(cur, rows.sort((a, b) => (a.day < b.day ? -1 : 1)));
  }
  return out;
}

/** Alpaca /v2/stocks/snapshots: each symbol's daily and previous daily bar, dated in New York. */
export function alpacaDays(json: unknown): Map<string, DayValue[]> {
  const out = new Map<string, DayValue[]>();
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  for (const [sym, raw] of Object.entries(json as Record<string, unknown>)) {
    const s = raw as { dailyBar?: { t?: unknown; c?: unknown }; prevDailyBar?: { t?: unknown; c?: unknown } } | null;
    const rows: DayValue[] = [];
    for (const bar of [s?.prevDailyBar, s?.dailyBar]) {
      const t = typeof bar?.t === "string" ? Date.parse(bar.t) : NaN;
      if (Number.isFinite(t) && finitePos(bar?.c)) rows.push({ day: dayIn(t, "America/New_York"), close: bar!.c as number });
    }
    if (rows.length) out.set(sym, rows);
  }
  return out;
}

/**
 * The newest day both sources have, before `before` (a day still trading is not compared), as one row. Null when
 * they share no such day.
 */
export function agree(args: { id: string; label: string; kind: AgreeRow["kind"]; a: { source: string; days: DayValue[] }; b: { source: string; days: DayValue[] }; before: string; threshold?: number }): AgreeRow | null {
  const bByDay = new Map(args.b.days.map((d) => [d.day, d]));
  const shared = args.a.days.filter((d) => d.day < args.before && bByDay.has(d.day)).sort((x, y) => (x.day < y.day ? 1 : -1))[0];
  if (!shared) return null;
  const b = bByDay.get(shared.day)!;
  const a = shared.close;
  let gap: number;
  if (args.kind === "fx" && finitePos(b.low) && finitePos(b.high)) {
    const lo = Math.min(b.low, b.high, b.close);
    const hi = Math.max(b.low, b.high, b.close);
    gap = a < lo ? lo / a - 1 : a > hi ? a / hi - 1 : 0;
  } else gap = Math.abs(a / b.close - 1);
  const threshold = args.threshold ?? AGREE_PCT;
  return {
    id: args.id,
    label: args.label,
    kind: args.kind,
    day: shared.day,
    a: { source: args.a.source, value: a },
    b: { source: args.b.source, value: b.close, ...(args.kind === "fx" && finitePos(b.low) && finitePos(b.high) ? { low: b.low, high: b.high } : {}) },
    gap,
    flagged: gap > threshold,
  };
}

/** The flag's words: symbol, both values, both sources, the gap. */
export function agreeText(r: AgreeRow): string {
  const f = (x: number) => (x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(4) : x.toPrecision(4));
  const range = r.b.low != null && r.b.high != null ? ` (day range ${f(r.b.low)}–${f(r.b.high)})` : "";
  return `${r.label} on ${r.day}: ${r.a.source} ${f(r.a.value)} against ${r.b.source} ${f(r.b.value)}${range}, a gap of ${(r.gap * 100).toFixed(2)}%.`;
}

// ------------------------------------------------------------------ splits

/** Nasdaq's split ratio ("4 : 1", "1-for-10", "3/2") as new shares per old share; null when it does not parse. */
export function splitRatio(text: string | null | undefined): number | null {
  const m = typeof text === "string" ? text.match(/(\d+(?:\.\d+)?)\s*(?::|-for-|for|\/)\s*(\d+(?:\.\d+)?)/i) : null;
  if (!m) return null;
  const r = Number(m[1]) / Number(m[2]);
  return Number.isFinite(r) && r > 0 && r !== 1 ? r : null;
}

export type SplitRow = { symbol: string; date: string; ratio: string; state: "adjusted" | "not adjusted" | "unclear" | "waiting"; jump: number | null; text: string };

/**
 * One split against the daily history around it. `bars` are Yahoo daily bars (oldest first, t in ms) dated in New York.
 * Adjusted: the move from the last close before the split day to the first close on or after it is under half the
 * split's own size (in log terms). Not adjusted: it is within a quarter of the split's own jump. Otherwise unclear.
 */
export function splitCheck(symbol: string, split: { date: string; ratio: string }, bars: ReadonlyArray<{ t: number; c: number }>, today: string): SplitRow {
  const r = splitRatio(split.ratio);
  const base = { symbol, date: split.date, ratio: split.ratio };
  if (!r) return { ...base, state: "unclear", jump: null, text: `${symbol}: the split ratio "${split.ratio}" could not be read.` };
  if (split.date > today) return { ...base, state: "waiting", jump: null, text: `${symbol}: splits ${split.ratio} on ${split.date}; checked after that day.` };
  const dated = bars.map((b) => ({ day: dayIn(b.t, "America/New_York"), c: b.c })).filter((b) => finitePos(b.c));
  const before = [...dated].reverse().find((b) => b.day < split.date);
  const after = dated.find((b) => b.day >= split.date);
  if (!before || !after) return { ...base, state: "waiting", jump: null, text: `${symbol}: no session on or after the ${split.date} split is in the history yet.` };
  const jump = after.c / before.c;
  const size = Math.abs(Math.log(r));
  const move = Math.log(jump);
  if (Math.abs(move) < size / 2) return { ...base, state: "adjusted", jump, text: `${symbol}: history is split-adjusted across the ${split.ratio} split on ${split.date} (${((jump - 1) * 100).toFixed(1)}% that day).` };
  if (Math.abs(move - Math.log(1 / r)) < size / 4) return { ...base, state: "not adjusted", jump, text: `${symbol}: the history is NOT split-adjusted across the ${split.ratio} split on ${split.date}: the close went from ${before.c.toFixed(2)} to ${after.c.toFixed(2)}, the split's own size.` };
  return { ...base, state: "unclear", jump, text: `${symbol}: a ${((jump - 1) * 100).toFixed(1)}% move across the ${split.ratio} split on ${split.date}, neither the split's size nor flat.` };
}

// ------------------------------------------------------------------ the report

export type QualityReport = {
  at: string;
  agreement: { rows: AgreeRow[]; notes: string[] };
  splits: { rows: SplitRow[]; notes: string[] };
  staleFinancials: { stale: number; checked: number; symbols: string[]; /** jobs1: of the stale, those within FILING_LAG_DAYS of their release. */ filingDue?: number } | null;
};

export type QualityFinding = { id: string; level: "green" | "amber"; text: string };

/** The report as amber or green findings, for the Sources tab, /api/health and the daily check. */
/**
 * The stored pause records that hold off the company-figures readers (cheap-growth.server.ts and growth-any.server.ts
 * both stop on "cheap-growth-refusal"; growth-any also on "analyst-insider-refusal"). While one is active the readers
 * do not ask again, so the stale-quarter line must not say they do (dataaudit10 B5).
 */
export const FIGURES_PAUSE_KEYS: readonly string[] = ["cheap-growth-refusal", "growth-any-refusal", "analyst-insider-refusal"];
export type PauseLite = { key: string; source: string; at: string; active: boolean };

export function judgeQuality(r: QualityReport | null, nowMs: number, pauses: readonly PauseLite[] = []): QualityFinding[] {
  if (!r) return [{ id: "quality-none", level: "amber", text: "Data-quality cross-checks: no report is stored yet (the collector writes one a day)." }];
  const out: QualityFinding[] = [];
  const age = (nowMs - Date.parse(r.at)) / 3600_000;
  if (!(age <= 36)) out.push({ id: "quality-old", level: "amber", text: `Data-quality cross-checks: the newest report is ${Number.isFinite(age) ? Math.round(age) : "–"} hours old (one is written a day).` });
  const rows = r.agreement?.rows ?? [];
  const flagged = rows.filter((x) => x.flagged);
  out.push(
    flagged.length
      ? { id: "quality-agree", level: "amber", text: `Two sources disagree by more than ${(AGREE_PCT * 100).toFixed(1)}% on ${flagged.length} of ${rows.length} numbers checked: ${flagged.map(agreeText).join(" ")}` }
      : { id: "quality-agree", level: rows.length ? "green" : "amber", text: rows.length ? `${rows.length} numbers read from two sources agree within ${(AGREE_PCT * 100).toFixed(1)}%.` : `No number could be compared across two sources in the last report.${r.agreement?.notes?.length ? ` ${r.agreement.notes.join(" ")}` : ""}` },
  );
  const splitRows = r.splits?.rows ?? [];
  const bad = splitRows.filter((x) => x.state === "not adjusted" || x.state === "unclear");
  const done = splitRows.filter((x) => x.state !== "waiting");
  out.push(
    bad.length
      ? { id: "quality-splits", level: "amber", text: `Split checks: ${bad.length} of ${done.length} passed splits need a look. ${bad.map((x) => x.text).join(" ")}` }
      : { id: "quality-splits", level: "green", text: `Split checks: ${done.length} passed split${done.length === 1 ? "" : "s"} adjusted in the history; ${splitRows.length - done.length} announced still to come.` },
  );
  const sf = r.staleFinancials;
  const held = pauses.filter((p) => p.active && FIGURES_PAUSE_KEYS.includes(p.key)).sort((a, b) => a.at.localeCompare(b.at))[0];
  if (sf) {
    // jobs1: a company still inside the filing lag (FILING_LAG_DAYS) is waiting for its 10-Q, which the SEC reader chases
    // daily; only the rest are a reader's fault (amber).
    const waiting = Math.min(sf.stale, sf.filingDue ?? 0);
    const overdue = sf.stale - waiting;
    const waitWords = waiting ? `${waiting} of them reported in the last ${FILING_LAG_DAYS} days and wait for the quarterly filing to reach the SEC (read again daily)` : "";
    out.push(
      overdue
        ? { id: "quality-financials", level: "amber", text: `${sf.stale} of ${sf.checked} companies show a quarter older than their last earnings report (${held ? `the figures readers are paused: ${held.source}, since ${held.at.slice(0, 10)}; they stay old until a person clears the pause` : "the readers ask again daily until the new quarter appears"})${waitWords ? `; ${waitWords}, ${overdue} are past that` : ""}: ${sf.symbols.slice(0, 20).join(", ")}${sf.symbols.length > 20 ? ", …" : ""}.` }
        : sf.stale
          ? { id: "quality-financials", level: "green", text: `${sf.stale} of ${sf.checked} companies show a quarter older than their last earnings report; all ${waitWords}.` }
          : { id: "quality-financials", level: "green", text: `All ${sf.checked} companies with a known last report show its quarter or a newer one.` },
    );
  }
  return out;
}
