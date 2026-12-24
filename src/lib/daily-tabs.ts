// Today, Screener, Patterns, Volume spikes and Holdings upgrades (owner 2026-12-06: "lets continue making upgrades to
// all tabs on the platform"). Pure helpers only: every figure they produce is taken from what another tab already
// computes or stores (after-hours view, squeeze watch, drivers strip, catalysts index, market boards, the stored scan),
// with its time; nothing here scores, predicts or changes a registered list. Missing inputs come back as null and the
// pages show "–" with the reason. Pure: node tests and the browser both load it.

import { closeMinuteOf, isSession, newYorkNow, nextSession, OPEN_MINUTE, previousSession, sessionsBetween } from "./nyse-calendar.ts";
import { priceAge, type PriceKind, type Freshness } from "./feed-freshness.ts";

export const UNTESTED = "Untested — shown as context, not used in any score.";
export const DASH = "–";

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

// ------------------------------------------------------------------ market session headline

export type SessionState = "pre-market" | "open" | "after hours" | "overnight" | "weekend" | "holiday";

const PRE_START = 4 * 60;
const POST_END = 20 * 60;

/**
 * Where the US stock session stands at a moment (New York time, NYSE holidays and half days included), the close the
 * digest measures "since yesterday's close" from, and the next regular open.
 */
export function sessionHeadline(ms: number): { state: SessionState; day: string; since: string; next: string; words: string } {
  const { day, minute } = newYorkNow(ms);
  const wd = new Date(`${day}T12:00:00Z`).getUTCDay();
  const close = closeMinuteOf(day);
  const session = isSession(day);
  let state: SessionState;
  if (!session) state = wd === 0 || wd === 6 ? "weekend" : "holiday";
  else if (minute >= PRE_START && minute < OPEN_MINUTE) state = "pre-market";
  else if (minute >= OPEN_MINUTE && close != null && minute < close) state = "open";
  else if (close != null && minute >= close && minute < POST_END) state = "after hours";
  else state = "overnight";
  // The close the digest counts from: today's once it has happened, else the session before.
  const since = session && close != null && minute >= close ? day : previousSession(day);
  const next = session && minute < OPEN_MINUTE ? day : nextSession(day);
  const nextWords = next === day ? "today at 09:30 ET" : `${new Date(`${next}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" })} at 09:30 ET`;
  const words =
    state === "pre-market" ? `Pre-market: US stocks trade before the open (04:00–09:30 ET). Regular session opens ${nextWords}.`
    : state === "open" ? `US market open: the regular session runs to ${close === 13 * 60 ? "13:00 ET (half day)" : "16:00 ET"}.`
    : state === "after hours" ? "After hours: the regular session has closed; extended trading runs to 20:00 ET."
    : state === "overnight" ? `US stocks are closed overnight. Index futures and coins still trade. Next open ${nextWords}.`
    : state === "weekend" ? `Weekend: US stocks are closed. Coins trade; index futures reopen Sunday 18:00 ET. Next open ${nextWords}.`
    : `Market holiday: US stocks are closed today. Next open ${nextWords}.`;
  return { state, day, since, next, words };
}

// ------------------------------------------------------------------ extended-hours movers (after-hours view rows)

export type ExtRowLike = { s: string; move: number; leg: "post" | "pre"; lastAt: number; reason?: string | null };

/** The largest extended-hours moves (either way), optionally only symbols on a list. */
export function extMovers<T extends ExtRowLike>(rows: readonly T[] | null | undefined, n = 5, only?: ReadonlySet<string> | null): T[] {
  return (rows ?? [])
    .filter((r) => finite(r.move) && (!only || only.has(r.s)))
    .sort((a, b) => Math.abs(b.move) - Math.abs(a.move) || (a.s < b.s ? -1 : 1))
    .slice(0, n);
}

// ------------------------------------------------------------------ index futures and world indexes, with session state

export type BackdropLike = { id: string; label: string; move: number | null; lastAt: number | null; basis: string };
export type BackdropLine = BackdropLike & { kind: PriceKind; state: Freshness; stateText: string };

/** The kind each backdrop symbol's own hours are judged by: futures hours for =F, coins never close, cash indexes by their exchange. */
export function backdropKind(id: string): PriceKind {
  return /-USD$/.test(id) ? "crypto" : "futures";
}

export function backdropLines(rows: readonly BackdropLike[] | null | undefined, now: number): BackdropLine[] {
  return (rows ?? []).map((r) => {
    const kind = backdropKind(r.id);
    const age = priceAge(r.lastAt, kind, now, r.id);
    return { ...r, kind, state: age.state, stateText: age.text };
  });
}

// ------------------------------------------------------------------ "new since the last board you saw"

export type SeenBoards = Record<string, string[]>;

/**
 * Symbols on today's list that were not on the newest earlier list kept in this browser. basis is that earlier day;
 * null (and fresh empty) when nothing earlier is kept, so the page says it cannot tell yet.
 */
export function newSince(day: string | null, symbols: readonly string[], seen: SeenBoards | null | undefined): { basis: string | null; fresh: string[] } {
  if (!day || !seen) return { basis: null, fresh: [] };
  const earlier = Object.keys(seen).filter((d) => d < day).sort();
  const basis = earlier.at(-1) ?? null;
  if (!basis) return { basis: null, fresh: [] };
  const before = new Set(seen[basis] ?? []);
  return { basis, fresh: symbols.filter((s) => !before.has(s)) };
}

/** The kept lists with today's added, at most `keep` days. */
export function rememberBoard(seen: SeenBoards | null | undefined, day: string | null, symbols: readonly string[], keep = 5): SeenBoards {
  const out: SeenBoards = { ...(seen ?? {}) };
  if (!day) return out;
  out[day] = [...new Set(symbols)].sort();
  for (const d of Object.keys(out).sort().slice(0, Math.max(0, Object.keys(out).length - keep))) delete out[d];
  return out;
}

/** A kept value read from localStorage text, checked; null on anything malformed. */
export function parseSeen(text: string | null | undefined): SeenBoards | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const out: SeenBoards = {};
    for (const [k, list] of Object.entries(v as Record<string, unknown>)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Array.isArray(list)) out[k] = list.filter((s): s is string => typeof s === "string");
    return out;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ prediction-market movers

export type BetLike = { venue: string; id: string; event: string; outcome: string; price: number | null; changeDay: number | null; url: string; seenAt: string | null };

/** Both exchanges' day movers merged, largest absolute day change first. */
export function betMovers<T extends BetLike>(lists: ReadonlyArray<readonly T[] | null | undefined>, n = 6): T[] {
  const seen = new Set<string>();
  const all: T[] = [];
  for (const list of lists) for (const b of list ?? []) {
    const key = `${b.venue}|${b.id}`;
    if (seen.has(key) || !finite(b.changeDay)) continue;
    seen.add(key);
    all.push(b);
  }
  return all.sort((a, b) => Math.abs(b.changeDay as number) - Math.abs(a.changeDay as number) || (a.venue + a.id < b.venue + b.id ? -1 : 1)).slice(0, n);
}

// ------------------------------------------------------------------ catalysts in the next N sessions

export type DatedLike = { date: string };

/** Items dated from `from` through the end of the `sessions`-th session after it (today counts when it is a session). */
export function withinSessions<T extends DatedLike>(list: readonly T[], from: string, sessions: number): T[] {
  let last = from;
  for (let i = 0; i < sessions; i++) last = nextSession(last);
  return list.filter((c) => c.date >= from && c.date <= last);
}

// ------------------------------------------------------------------ screener table

export type ScreenFlag = "surge" | "plunge" | "high63" | "low63";
export const FLAG_WORDS: Record<ScreenFlag, string> = { surge: "Surge", plunge: "Plunge", high63: "3-month high", low63: "3-month low" };

export type ScreenLine = {
  symbol: string;
  name: string;
  sector: string;
  /** $ millions, 0 when unknown. */
  cap: number;
  close: number;
  ret1: number;
  ret5: number | null;
  ret20: number | null;
  z: number | null;
  flags: ScreenFlag[];
  /** Extended-hours move since the close (after-hours view), null when it has none. */
  ahMove: number | null;
  /** Squeeze watch score and stage points (only stocks on its lists). */
  squeezeScore: number | null;
  squeezeWatch: boolean | null;
  stagePoints: number | null;
  /** How many independent drivers agree, and which way (drivers strip; only stocks on its lists). */
  driversAgree: number | null;
  driversDir: "bullish" | "bearish" | "mixed" | "none" | null;
  /** FINRA days to cover (newest settled date). */
  dtc: number | null;
  dtcDate: string | null;
  /** Cash pile direction and the quarter-on-quarter change. */
  pile: "growing" | "shrinking" | "flat" | null;
  pilePct: number | null;
  /** The newest quarter on file and whether a later report is known (stale). */
  quarterEnd: string | null;
  finStale: boolean | null;
  /** Sessions to the next company event and its words. */
  catalystIn: number | null;
  catalystText: string | null;
};

export type ScreenFilters = {
  flag: ScreenFlag | "any";
  /** Absolute after-hours move at least this (fraction); null = no filter. */
  minAh: number | null;
  pileGrowing: boolean;
  squeezeOnly: boolean;
  /** Days to cover at least this; null = no filter. */
  minDtc: number | null;
  /** Independent drivers agreeing at least this; null = no filter. */
  minAgree: number | null;
  /** A company event within this many sessions; null = no filter. */
  catalystWithin: number | null;
  /** Only rows whose financials have no newer report known. */
  freshFinancials: boolean;
};

export const NO_FILTERS: ScreenFilters = { flag: "any", minAh: null, pileGrowing: false, squeezeOnly: false, minDtc: null, minAgree: null, catalystWithin: null, freshFinancials: false };

export function passesScreen(r: ScreenLine, f: ScreenFilters): boolean {
  if (f.flag !== "any" && !r.flags.includes(f.flag)) return false;
  if (f.minAh != null && !(r.ahMove != null && Math.abs(r.ahMove) >= f.minAh)) return false;
  if (f.pileGrowing && r.pile !== "growing") return false;
  if (f.squeezeOnly && r.squeezeWatch !== true) return false;
  if (f.minDtc != null && !(r.dtc != null && r.dtc >= f.minDtc)) return false;
  if (f.minAgree != null && !(r.driversAgree != null && r.driversAgree >= f.minAgree)) return false;
  if (f.catalystWithin != null && !(r.catalystIn != null && r.catalystIn <= f.catalystWithin)) return false;
  if (f.freshFinancials && r.finStale !== false) return false;
  return true;
}

export type ScreenSortKey = "symbol" | "cap" | "ret1" | "ret5" | "ret20" | "z" | "ahMove" | "squeezeScore" | "driversAgree" | "dtc" | "pilePct" | "catalystIn";

/** Sorted copy; missing values always last whichever way. */
export function sortScreen(rows: readonly ScreenLine[], key: ScreenSortKey, dir: 1 | -1 = -1): ScreenLine[] {
  const val = (r: ScreenLine): number | string | null => {
    if (key === "symbol") return r.symbol;
    if (key === "z") return r.z == null ? null : Math.abs(r.z);
    if (key === "ahMove") return r.ahMove == null ? null : Math.abs(r.ahMove);
    // e2e1: a size the directory does not give comes in as 0 (screener-table.tsx), which sorted as the smallest company
    // of all instead of last; no listed company is worth nothing, so 0 or less is a missing size.
    if (key === "cap") return finite(r.cap) && r.cap > 0 ? r.cap : null;
    const v = r[key];
    return finite(v) ? v : null;
  };
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x == null && y == null) return a.symbol < b.symbol ? -1 : 1;
    if (x == null) return 1;
    if (y == null) return -1;
    if (x < y) return -dir;
    if (x > y) return dir;
    return a.symbol < b.symbol ? -1 : 1;
  });
}

/** One CSV field: quoted when it holds a comma, quote or line break; a leading = + - @ is prefixed so a sheet never runs it. */
export function csvField(v: unknown): string {
  if (v == null || (typeof v === "number" && !Number.isFinite(v))) return "";
  let s = String(v);
  if (/^[=+@]/.test(s) || (/^-/.test(s) && !/^-\d/.test(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return [header, ...rows].map((r) => r.map(csvField).join(",")).join("\n") + "\n";
}

export const SCREEN_CSV_HEADER = ["symbol", "name", "sector", "cap_musd", "close", "day_move", "move_5d", "move_20d", "times_usual_move", "flags", "after_hours_move", "squeeze_score", "squeeze_watch", "drivers_agree", "drivers_direction", "days_to_cover", "days_to_cover_date", "cash_pile", "cash_pile_qoq", "quarter_end", "newer_report_known", "sessions_to_catalyst", "catalyst"] as const;

export function screenCsvRow(r: ScreenLine): unknown[] {
  const rnd = (x: number | null, d = 4) => (x == null || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
  return [r.symbol, r.name, r.sector, r.cap || null, r.close, rnd(r.ret1), rnd(r.ret5), rnd(r.ret20), rnd(r.z, 2), r.flags.join(" "), rnd(r.ahMove), rnd(r.squeezeScore, 2), r.squeezeWatch == null ? null : r.squeezeWatch ? "yes" : "no", r.driversAgree, r.driversDir, rnd(r.dtc, 2), r.dtcDate, r.pile, rnd(r.pilePct), r.quarterEnd, r.finStale == null ? null : r.finStale ? "yes" : "no", r.catalystIn, r.catalystText];
}

export type ScreenPreset = { name: string; filters: ScreenFilters };
export const PRESETS_KEY = "pulse-desk-screener-presets";

const numOrNull = (x: unknown, lo: number, hi: number): number | null => (finite(x) && x >= lo && x <= hi ? x : null);

/** A preset list from localStorage text, every field checked; bad entries are dropped. At most 20. */
export function parsePresets(text: string | null | undefined): ScreenPreset[] {
  if (!text) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: ScreenPreset[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") continue;
    const { name, filters } = p as { name?: unknown; filters?: Record<string, unknown> };
    if (typeof name !== "string" || !name.trim() || !filters || typeof filters !== "object") continue;
    const flag = filters.flag;
    out.push({
      name: name.trim().slice(0, 40),
      filters: {
        flag: flag === "surge" || flag === "plunge" || flag === "high63" || flag === "low63" ? flag : "any",
        minAh: numOrNull(filters.minAh, 0, 10),
        pileGrowing: filters.pileGrowing === true,
        squeezeOnly: filters.squeezeOnly === true,
        minDtc: numOrNull(filters.minDtc, 0, 1000),
        minAgree: numOrNull(filters.minAgree, 0, 50),
        catalystWithin: numOrNull(filters.catalystWithin, 0, 60),
        freshFinancials: filters.freshFinancials === true,
      },
    });
    if (out.length >= 20) break;
  }
  return out;
}

// ------------------------------------------------------------------ volume spikes: stored history and follow-through

/** day -> [symbol, kinds] for every stored spike list, kept for `SPIKE_HISTORY_DAYS` days. */
export type SpikeHistory = { days: Record<string, Array<[string, string[]]>> };
export const SPIKE_HISTORY_DAYS = 400;

export function appendSpikeHistory(h: SpikeHistory | null | undefined, day: string, rows: ReadonlyArray<{ symbol: string; kinds: readonly string[] }>, keep = SPIKE_HISTORY_DAYS): SpikeHistory {
  const days: SpikeHistory["days"] = { ...(h?.days ?? {}) };
  days[day] = rows.map((r) => [r.symbol, [...r.kinds]] as [string, string[]]);
  const sorted = Object.keys(days).sort();
  for (const d of sorted.slice(0, Math.max(0, sorted.length - keep))) delete days[d];
  return { days };
}

/** The compounded return over the first `h` stored sessions after `day`; null until all `h` are stored. */
export function forwardReturn(rows: ReadonlyArray<{ day: string; ret1: number }>, day: string, h = 5): number | null {
  const after = rows.filter((r) => r.day > day && finite(r.ret1)).sort((a, b) => (a.day < b.day ? -1 : 1)).slice(0, h);
  if (after.length < h) return null;
  return after.reduce((acc, r) => acc * (1 + r.ret1), 1) - 1;
}

export type Follow = { n: number; up: number; in100: number | null; from: string | null; to: string | null };
/** Below this many graded spikes the page shows the count, not a rate. */
export const FOLLOW_MIN = 30;

/** Per kind: how many stored spikes of that kind were graded and how many were higher `h` sessions later. */
export function followThrough(entries: ReadonlyArray<{ day: string; kinds: readonly string[]; fwd: number | null }>): Record<string, Follow> {
  const out: Record<string, Follow> = {};
  for (const e of entries) {
    if (e.fwd == null || !finite(e.fwd)) continue;
    for (const k of e.kinds) {
      const f = (out[k] ??= { n: 0, up: 0, in100: null, from: null, to: null });
      f.n += 1;
      if (e.fwd > 0) f.up += 1;
      if (!f.from || e.day < f.from) f.from = e.day;
      if (!f.to || e.day > f.to) f.to = e.day;
    }
  }
  for (const f of Object.values(out)) f.in100 = f.n >= FOLLOW_MIN ? Math.round((100 * f.up) / f.n) : null;
  return out;
}

export function followWords(f: Follow | null | undefined, h = 5): string {
  if (!f || !f.n) return `No stored spike of this kind has ${h} later sessions yet.`;
  if (f.in100 == null) return `Only ${f.n} stored spike${f.n === 1 ? "" : "s"} of this kind graded so far (${f.up} rose over ${h} sessions); a rate is shown from ${FOLLOW_MIN}.`;
  return `After ${f.n} stored spikes like this (${f.from} to ${f.to}), ${f.in100} in 100 rose over the next ${h} sessions. ${UNTESTED}`;
}

// ------------------------------------------------------------------ holdings at a glance

export type GlanceRow = {
  id: string;
  symbol: string;
  name: string;
  kind: string;
  price: number | null;
  asOf: number | null;
  day: number | null;
  week: number | null;
  /** price / ten-month line - 1. */
  toLine: number | null;
  line: number | null;
  gain: number | null;
  catalystIn: number | null;
  catalystText: string | null;
};

/** The move over the last five daily bars: the newest close against the close five bars earlier. */
export function weekMove(closes: readonly number[] | null | undefined, price?: number | null): number | null {
  const c = (closes ?? []).filter((x) => finite(x) && x > 0);
  if (c.length < 6) return null;
  const now = finite(price) && price > 0 ? price : c[c.length - 1];
  return now / c[c.length - 6] - 1;
}

export function toLineOf(price: number | null | undefined, line: number | null | undefined): number | null {
  return finite(price) && price > 0 && finite(line) && line > 0 ? price / line - 1 : null;
}

export type GlanceSortKey = "symbol" | "day" | "week" | "toLine" | "gain" | "catalystIn";

export function sortGlance(rows: readonly GlanceRow[], key: GlanceSortKey, dir: 1 | -1 = -1): GlanceRow[] {
  return [...rows].sort((a, b) => {
    if (key === "symbol") return (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0) * dir;
    const x = a[key];
    const y = b[key];
    if (x == null && y == null) return a.symbol < b.symbol ? -1 : 1;
    if (x == null) return 1;
    if (y == null) return -1;
    return x === y ? (a.symbol < b.symbol ? -1 : 1) : (x < y ? -1 : 1) * dir;
  });
}

export type GlanceAlerts = { on: boolean; belowLine: boolean; dayMove: number | null; catalystWithin: number | null };
export const ALERTS_OFF: GlanceAlerts = { on: false, belowLine: true, dayMove: 0.05, catalystWithin: 2 };
export const ALERTS_KEY = "pulse-desk-holdings-alerts";

export function parseAlerts(text: string | null | undefined): GlanceAlerts {
  try {
    const v = text ? (JSON.parse(text) as Partial<GlanceAlerts>) : null;
    if (!v || typeof v !== "object") return ALERTS_OFF;
    return { on: v.on === true, belowLine: v.belowLine !== false, dayMove: numOrNull(v.dayMove, 0.005, 1), catalystWithin: numOrNull(v.catalystWithin, 0, 30) };
  } catch {
    return ALERTS_OFF;
  }
}

/** What the visitor's own alert rules flag right now; empty while alerts are off. Facts, not advice. */
export function alertHits(rows: readonly GlanceRow[], a: GlanceAlerts): Array<{ symbol: string; text: string }> {
  if (!a.on) return [];
  const out: Array<{ symbol: string; text: string }> = [];
  for (const r of rows) {
    if (a.belowLine && r.toLine != null && r.toLine < 0) out.push({ symbol: r.symbol, text: `${r.symbol} is ${(Math.abs(r.toLine) * 100).toFixed(1)}% below its ten-month line.` });
    if (a.dayMove != null && r.day != null && Math.abs(r.day) >= a.dayMove) out.push({ symbol: r.symbol, text: `${r.symbol} moved ${r.day >= 0 ? "+" : "−"}${(Math.abs(r.day) * 100).toFixed(1)}% on the day.` });
    if (a.catalystWithin != null && r.catalystIn != null && r.catalystIn <= a.catalystWithin) out.push({ symbol: r.symbol, text: `${r.symbol}: ${r.catalystText ?? "company event"} (${r.catalystIn === 0 ? "today" : `${r.catalystIn} session${r.catalystIn === 1 ? "" : "s"}`}).` });
  }
  return out;
}

// ------------------------------------------------------------------ patterns: each match's tested record

export type TestRowLike = { id: string; group: string; label: string; question: string; hits: number; n: number; rate: number | null; baseRate: number | null; verdict: string };
export type PatternEvidence = { rowId: string; label: string; question: string; in100: number | null; baseIn100: number | null; n: number; verdict: string; words: string };

/** Which scored row speaks for a pattern match: the pullback, the trend break / stretched, or the close above the 50-day. */
export function patternRowId(s: { pattern: string; stance: string; above50?: boolean }): string | null {
  if (s.pattern === "pullback") return "pullTarget";
  if (s.stance === "exit" || s.pattern === "trend-break" || s.pattern === "stretched") return "breakDrop";
  if (s.above50) return "above50";
  return null;
}

/** The repeat group's (B) result for the match's row, in N-in-100 words. Never a call. */
export function patternEvidence(s: { pattern: string; stance: string; above50?: boolean }, rows: readonly TestRowLike[]): PatternEvidence | null {
  const id = patternRowId(s);
  if (!id) return null;
  const row = rows.find((r) => r.id === id && r.group === "B") ?? rows.find((r) => r.id === id);
  if (!row) return null;
  const in100 = row.rate == null ? null : Math.round(row.rate * 100);
  const baseIn100 = row.baseRate == null ? null : Math.round(row.baseRate * 100);
  const words = in100 == null ? `${row.label}: no scored rate. Verdict: ${row.verdict}.` : `${row.label}: ${row.question.toLowerCase()} ${in100} in 100 times (${row.n.toLocaleString("en-US")} cases); any day ${baseIn100 ?? DASH} in 100. Verdict: ${row.verdict}.`;
  return { rowId: id, label: row.label, question: row.question, in100, baseIn100, n: row.n, verdict: row.verdict, words };
}

/** symbol -> daily closes (nulls and non-positive prints dropped) from one Yahoo v7 spark answer. */
export function sparkCloses(json: unknown): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const result = (json as { spark?: { result?: unknown } } | null)?.spark?.result;
  if (!Array.isArray(result)) return out;
  for (const row of result as Array<{ symbol?: unknown; response?: Array<{ indicators?: { quote?: Array<{ close?: unknown }> } }> }>) {
    if (typeof row?.symbol !== "string") continue;
    const raw = row.response?.[0]?.indicators?.quote?.[0]?.close;
    if (!Array.isArray(raw)) continue;
    const list = raw.filter((c): c is number => finite(c) && c > 0);
    if (list.length >= 2) out.set(row.symbol, list);
  }
  return out;
}

/** Sessions from `from` to a later day (0 the same day); null for a past or missing day. */
export function sessionsTo(from: string, day: string | null | undefined): number | null {
  if (!day || day < from) return null;
  return day === from ? 0 : sessionsBetween(from, day);
}
