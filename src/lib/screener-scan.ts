// Scanning coverage (screener4, 2026-12-20; owner, verbatim: "can we make sure were scanning as many stocks as we can
// for buying opportunities. lets also upgrade our scanning capabilities"). Pure parts; the server half is
// screener-scan.server.ts.
//
// S1  WHY NO READING. Every row of the Screener without a BUY / NOT A BUY reading is counted under exactly one named
//     reason (whyNoReading), in this order: in the $1B+ scan but not read; a stale close; no free daily history; history
//     not asked yet; stored history ending before the newest close; too few closes because the listing is young (with
//     the session it reaches 210); too few closes because it trades on fewer sessions than the calendar has; 210 closes
//     or more and still no reading. No kind is skipped by the rule (funds and preferreds are read with it too), and
//     volume is never needed for a reading: both are said as lines of their own, never as a reason.
// S2  HISTORY GAP. A listing whose stored year holds fewer than 210 closes is asked once for two years (deepLane), in the
//     same Yahoo request shape, host and daily ceiling, and Marketstack's stored 15-year history (no request) fills the
//     closes of a short pack and the volumes of any pack (marketstackFill). A reading resting on either is outside the
//     registered forward record (2026-12-20-screener2-wide-indicator-forward reads one year of Yahoo closes) and says so.
import { keptDays, type Pack } from "./screener-every.ts";
import { screenSeries } from "./learn/price-screen.ts";
import { mayCopy } from "./sig24/trusted.ts";

export const MIN_CLOSES = 210;
/** A pack whose closes span this many calendar days or more holds a year: fewer than 210 closes then means sparse trading. */
export const YEAR_SPAN_DAYS = 357;
/** Volumes the "× usual volume" figure needs (the session's and 15 before it). */
export const VOLUME_NEEDED = 16;

export type NoReading = "scan-unread" | "stale" | "no-free-history" | "waiting" | "history-behind" | "young" | "sparse" | "rule-not-read";
export const NO_READING_ORDER: readonly NoReading[] = ["scan-unread", "stale", "no-free-history", "waiting", "history-behind", "young", "sparse", "rule-not-read"];
export const NO_READING_TEXT: Record<NoReading, string> = {
  "scan-unread": "in the $1B+ nightly scan, but the Signal card had no reading for this close",
  stale: "stale price: no close in the last 5 sessions",
  "no-free-history": "no free daily history (Yahoo does not carry the symbol; priced by Marketstack's rotation or one stored close)",
  waiting: "its first year of daily closes has not been asked yet",
  "history-behind": "stored daily history ends before the newest close",
  young: "too little history: a newer listing with under 210 closes (reads once it has 210)",
  sparse: "too little history: trades on too few sessions (under 210 closes in a year); a two-year read is asked",
  "rule-not-read": "210 closes or more, but the rule could not be read (no 3-month SPY comparison or a flat stretch)",
};

export type CoverageRow = {
  kind: string;
  day: string | null;
  verdict: number | null;
  inScan: boolean;
  bars: number;
  /** universe_bars metadata, null when the listing has no stored pack. */
  pack: { first: string; last: string; n: number; vols: number; longRead: boolean; reseed: boolean } | null;
  /** universe_names: Yahoo carries it (a spelling and fewer than three empty answers). */
  yahoo: boolean;
};

const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Why a row has no reading, or null when it has one. `weekFrom`: the session four before the last closed one. */
export function whyNoReading(r: CoverageRow, weekFrom: string): NoReading | null {
  if (r.verdict != null) return null;
  if (r.inScan) return "scan-unread";
  if (!r.day || r.day < weekFrom) return "stale";
  if (!r.pack) return r.yahoo ? "waiting" : "no-free-history";
  if (r.pack.reseed || !r.pack.longRead) return r.yahoo ? "waiting" : "no-free-history";
  if (r.pack.last < r.day) return "history-behind";
  if (r.bars >= MIN_CLOSES) return "rule-not-read";
  return dayMs(r.day) - dayMs(r.pack.first) < YEAR_SPAN_DAYS * 86_400_000 ? "young" : "sparse";
}

export type KindCount = { n: number; stock: number; adr: number; fund: number; other: number };
const kc = (): KindCount => ({ n: 0, stock: 0, adr: 0, fund: 0, other: 0 });
export type WhyNoSummary = {
  at: string;
  last: string;
  rows: number;
  read: KindCount;
  reasons: Record<NoReading, KindCount>;
  /** Young listings by when they reach 210 closes (sessions from the last close). */
  young: { within5: number; within20: number; within60: number; later: number; lastDay: string | null };
  /** Rows (outside the $1B+ scan) holding fewer than VOLUME_NEEDED sessions of volume: their "× usual volume" is not read. */
  volumeShort: number;
  /** Rows whose reading rests on more than a year of closes or on Marketstack's stored history (not in the forward record). */
  outsideRecord?: number;
};

/**
 * The breakdown. `sessionsAhead(k)`: the session k after the last close (for the young listings' dates).
 */
export function whyNoSummary(rows: readonly CoverageRow[], a: { last: string; weekFrom: string; at: string; sessionsAhead: (k: number) => string; outsideRecord?: number }): WhyNoSummary {
  const reasons = Object.fromEntries(NO_READING_ORDER.map((k) => [k, kc()])) as Record<NoReading, KindCount>;
  const read = kc();
  const young = { within5: 0, within20: 0, within60: 0, later: 0, lastDay: null as string | null };
  let volumeShort = 0;
  let maxNeed = 0;
  const add = (c: KindCount, kind: string) => {
    c.n++;
    const k = (["stock", "adr", "fund"].includes(kind) ? kind : "other") as "stock" | "adr" | "fund" | "other";
    c[k]++;
  };
  for (const r of rows) {
    if (!r.inScan && (!r.pack || r.pack.vols < VOLUME_NEEDED)) volumeShort++;
    const why = whyNoReading(r, a.weekFrom);
    if (!why) {
      add(read, r.kind);
      continue;
    }
    add(reasons[why], r.kind);
    if (why === "young") {
      const need = Math.max(1, MIN_CLOSES - r.bars);
      if (need <= 5) young.within5++;
      else if (need <= 20) young.within20++;
      else if (need <= 60) young.within60++;
      else young.later++;
      maxNeed = Math.max(maxNeed, need);
    }
  }
  if (maxNeed) young.lastDay = a.sessionsAhead(maxNeed);
  return { at: a.at, last: a.last, rows: rows.length, read, reasons, young, volumeShort, ...(a.outsideRecord != null ? { outsideRecord: a.outsideRecord } : {}) };
}

/** The breakdown in plain lines, largest reason first (Data status and /api/jobs?screener=status). */
export function whyNoLines(s: WhyNoSummary | null | undefined): string[] {
  if (!s) return [];
  const n = (x: number) => x.toLocaleString("en-US");
  const lines = [`${n(s.read.n)} of ${n(s.rows)} listings carry a BUY / NOT A BUY reading (${n(s.read.stock + s.read.adr)} stocks and ADRs, ${n(s.read.fund)} funds); ${n(s.rows - s.read.n)} do not, because:`];
  for (const k of [...NO_READING_ORDER].sort((x, y) => s.reasons[y].n - s.reasons[x].n)) {
    const c = s.reasons[k];
    if (!c.n) continue;
    lines.push(`${n(c.n)} ${NO_READING_TEXT[k]} (${n(c.stock)} stocks, ${n(c.adr)} ADRs, ${n(c.fund)} funds, ${n(c.other)} other)`);
  }
  const y = s.young;
  if (s.reasons.young.n) lines.push(`Newer listings reach 210 closes: ${n(y.within5)} within 5 sessions, ${n(y.within20)} within 20, ${n(y.within60)} within 60, ${n(y.later)} later${y.lastDay ? ` (the last about ${y.lastDay})` : ""}.`);
  lines.push("No kind is skipped: funds, ADRs and preferreds are read with the same rule as stocks. Volume is never needed for a reading.");
  if (s.volumeShort) lines.push(`${n(s.volumeShort)} listings outside the $1B+ scan hold under ${VOLUME_NEEDED} sessions of volume, so their × usual volume is not read yet (one session is added each day; Marketstack's stored history fills the names it holds).`);
  if (s.outsideRecord) lines.push(`${n(s.outsideRecord)} readings rest on more than a year of closes or on Marketstack's stored history: shown, and kept out of the registered forward record.`);
  return lines;
}

// ------------------------------------------------------------------ S2: the two-year read and Marketstack's stored history

/** The range a sparse listing is asked once. */
export const DEEP_RANGE = "2y";
/** The kv list of listings already asked two years (never asked again; at most this many kept). */
export const DEEP_DONE_KEY = "universe-deep-done";
export const DEEP_DONE_CAP = 40_000;

/** The words a reading resting on more than a year or on Marketstack carries (and the forward record leaves out). */
export const OUTSIDE_RECORD_NOTE = "Read on a longer or Marketstack history: not in the registered forward record.";

/**
 * Whether a pack's reading is outside the registered record: it holds Marketstack's closes, or its closes reach back
 * past PACK_KEEP_DAYS (a two-year read kept them because the listing trades on fewer sessions).
 */
export function outsideRecord(pack: Pack | null, keepDays = 400): boolean {
  if (!pack || !pack.d.length) return false;
  if (pack.ms && pack.ms > 0) return true;
  return dayMs(pack.d[pack.d.length - 1]) - dayMs(pack.d[0]) > (keepDays + 1) * 86_400_000;
}

/** Marketstack's stored rows for one listing, on today's share basis (split-adjusted close and volume). */
export type MsDay = { day: string; close: number; volume: number | null };
/** Split-adjusts Marketstack's unadjusted rows: each close divided by the product of later split factors, volume times it. */
export function msAdjusted(rows: ReadonlyArray<{ day: string; close: number; volume: number | null; splitFactor: number }>): MsDay[] {
  const s = [...rows].filter((r) => r.close > 0).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const out: MsDay[] = new Array(s.length);
  let k = 1;
  for (let i = s.length - 1; i >= 0; i--) {
    out[i] = { day: s[i].day, close: s[i].close / k, volume: s[i].volume != null && s[i].volume! >= 0 ? s[i].volume! * k : null };
    const f = s[i].splitFactor;
    if (Number.isFinite(f) && f > 0 && f !== 1) k *= f;
  }
  return out;
}

/**
 * tabs20 item 3 (register 2026-12-21-tabs20-history-price-screen): msAdjusted, then the price screen
 * (learn/price-screen.ts): a split applied twice before it happened is multiplied back, and placeholder closes,
 * share-basis steps and steps onto no volume are left out, so none of them reaches the Screener's stored packs.
 */
export function msScreened(rows: ReadonlyArray<{ day: string; close: number; volume: number | null; splitFactor: number }>): { days: MsDay[]; hits: number } {
  const adj = msAdjusted(rows);
  const sf = new Map(rows.map((r) => [r.day, r.splitFactor]));
  const scr = screenSeries(adj.map((r) => r.day), adj.map((r) => r.close), adj.map((r) => r.volume), adj.map((r) => sf.get(r.day) ?? 1));
  const days: MsDay[] = [];
  adj.forEach((r, i) => {
    if (scr.keep[i]) days.push({ day: r.day, close: scr.c[i], volume: scr.v?.[i] ?? r.volume });
  });
  return { days, hits: scr.hits.length };
}

/** Close agreement Marketstack's rows must show with the pack on the days both hold (median gap). */
export const MS_AGREE = 0.02;

/**
 * A pack with Marketstack's stored history: volumes onto the pack's own days where the pack has none and the two closes
 * agree within MS_AGREE that day; closes onto days the pack lacks only when the pack holds fewer than 210 closes (so a
 * listing Yahoo already reads is read on exactly its Yahoo closes). Nothing is merged when the two series disagree
 * (median gap over MS_AGREE on 20 or more shared days, or fewer than 20 shared days: not the same listing or share basis).
 * sig24: each added close is judged on its own day (mayCopy), against `third` (closes_daily) where that holds the day.
 */
export function marketstackFill(pack: Pack, ms: readonly MsDay[], third: ReadonlyMap<string, number> | null = null): { pack: Pack; volumes: number; closes: number; why: string | null } {
  const at = new Map(ms.map((r) => [r.day, r]));
  const gaps: number[] = [];
  pack.d.forEach((d, i) => {
    const r = at.get(d);
    if (r && pack.c[i] > 0) gaps.push(Math.abs(r.close / pack.c[i] - 1));
  });
  if (gaps.length < 20) return { pack, volumes: 0, closes: 0, why: `only ${gaps.length} shared days` };
  gaps.sort((a, b) => a - b);
  if (gaps[gaps.length >> 1] > MS_AGREE) return { pack, volumes: 0, closes: 0, why: "closes disagree" };
  const c = new Map(pack.d.map((d, i) => [d, pack.c[i]]));
  const v = new Map(pack.d.map((d, i) => [d, pack.v[i] ?? null]));
  let volumes = 0;
  let closes = 0;
  pack.d.forEach((d, i) => {
    const r = at.get(d);
    if (r && r.volume != null && (pack.v[i] == null) && Math.abs(r.close / pack.c[i] - 1) <= MS_AGREE) {
      v.set(d, Math.round(r.volume));
      volumes++;
    }
  });
  if (pack.d.length < MIN_CLOSES) {
    const lastDay = pack.d[pack.d.length - 1];
    const floor = new Date(dayMs(lastDay) - 800 * 86_400_000).toISOString().slice(0, 10);
    const ok = mayCopy(c, ms.filter((r) => r.day <= lastDay), third);
    // Never past the pack's newest close, never older than 800 days before it.
    for (const r of ms) {
      if (r.day > lastDay || r.day < floor || c.has(r.day) || !ok.has(r.day)) continue;
      c.set(r.day, r.close);
      v.set(r.day, r.volume == null ? null : Math.round(r.volume));
      closes++;
    }
  }
  if (!closes) return { pack: { ...pack, v: pack.d.map((d) => v.get(d) ?? null) }, volumes, closes, why: null };
  // The pack's own window rule (screener-every.ts keptDays): the newest 260 closes, within 800 days.
  const days = keptDays([...c.keys()].sort());
  const own = new Set(pack.d);
  const out: Pack = { d: days, c: days.map((d) => c.get(d)!), v: days.map((d) => v.get(d) ?? null) };
  const added = days.filter((d) => !own.has(d)).length;
  const msCount = added + (pack.ms ?? 0);
  if (msCount > 0) out.ms = msCount;
  return { pack: out, volumes, closes: added, why: null };
}

// ------------------------------------------------------------------ S4: scanning capabilities
//
// None of these is a BUY claim: each list describes what the stores show (a move, a gap, a reading that changed). A
// reading on any row is the row's own (the indicator rule's or the Signal card's), with its record where it has one.

/** "New BUY today" and "BUY dropped today": the session's BUYs against the session before's. */
export function buyChanges(today: readonly string[], before: readonly string[]): { added: string[]; dropped: string[] } {
  const t = new Set(today);
  const b = new Set(before);
  return { added: [...t].filter((s) => !b.has(s)).sort(), dropped: [...b].filter((s) => !t.has(s)).sort() };
}
/** BUY lists kept, one a session (kv screener-buy-days), newest first. */
export const BUY_DAYS_KEY = "screener-buy-days";
export const BUY_DAYS_KEEP = 15;
export type BuyDays = { days: Record<string, string[]> };
export function keepBuyDay(old: BuyDays | null, day: string, symbols: readonly string[]): BuyDays {
  const days = { ...(old?.days ?? {}), [day]: [...new Set(symbols)].sort() };
  const kept = Object.keys(days).sort().slice(-BUY_DAYS_KEEP);
  return { days: Object.fromEntries(kept.map((d) => [d, days[d]])) };
}

/** During the session: a gap at the open, a move of twice the usual day or more, or a new 52-week high carried higher. */
export type MoverFlag = "gap" | "big-move" | "breakout";
export const MOVER_TEXT: Record<MoverFlag, string> = { gap: "gapped at the open", "big-move": "moving twice its usual day or more", breakout: "at a new 52-week closing high yesterday and higher today" };
export const GAP_MIN = 0.03;
export const BIG_MOVE_UNKNOWN_USUAL = 0.05;
export type Mover = { symbol: string; prior: number; first: number; price: number; at: string; gap: number; move: number; mult: number | null; flags: MoverFlag[] };
/**
 * One listing's session from its stored board prices: `first` the first price at or after the open, `price` the
 * newest; `usual` the usual daily move (abs, from the row's own day move over its × usual move); `high52` the row's
 * prior close was its 52-week closing high.
 */
export function moverOf(a: { symbol: string; prior: number; first: number; price: number; at: string; usual: number | null; high52: boolean | null }): Mover | null {
  if (!(a.prior > 0 && a.first > 0 && a.price > 0)) return null;
  const gap = a.first / a.prior - 1;
  const move = a.price / a.prior - 1;
  const usual = a.usual != null && a.usual > 0 ? a.usual : null;
  const mult = usual ? Math.log(a.price / a.prior) / usual : null;
  const flags: MoverFlag[] = [];
  if (Math.abs(gap) >= Math.max(GAP_MIN, usual ? 2 * usual : 0)) flags.push("gap");
  if (mult != null ? Math.abs(mult) >= 2 : Math.abs(move) >= BIG_MOVE_UNKNOWN_USUAL) flags.push("big-move");
  if (a.high52 && a.price > a.prior) flags.push("breakout");
  return flags.length ? { symbol: a.symbol, prior: a.prior, first: a.first, price: a.price, at: a.at, gap, move, mult, flags } : null;
}

/** One scan's timing and coverage, judged at read time. */
export type ScanState = "ok" | "late" | "shrunk" | "waiting" | "paused";
export type ScanHealth = { id: string; name: string; state: ScanState; lastRun: string | null; took: string | null; covered: number | null; of: number | null; line: string };
/**
 * late: the scan has not stored the last closed session by `dueAt`; shrunk: it covered under `minShare` of what it
 * covered the time before (or of its list); waiting: not due yet; paused: its source refused it today (no retry).
 */
export function judgeScan(a: { id: string; name: string; day: string | null; last: string; now: number; dueAt: number | null; lastRun: string | null; tookMs?: number | null; covered: number | null; of: number | null; minShare?: number; paused?: string | null }): ScanHealth {
  const n = (x: number) => x.toLocaleString("en-US");
  const took = a.tookMs != null && a.tookMs >= 0 ? (a.tookMs >= 3600_000 ? `${(a.tookMs / 3600_000).toFixed(1)} h` : `${Math.max(1, Math.round(a.tookMs / 60_000))} min`) : null;
  const cov = a.covered != null && a.of != null ? `${n(a.covered)} of ${n(a.of)}` : a.covered != null ? n(a.covered) : null;
  const base = { id: a.id, name: a.name, lastRun: a.lastRun, took, covered: a.covered, of: a.of };
  const ran = a.lastRun ? ` Last ran ${a.lastRun.slice(0, 16).replace("T", " ")} UTC${took ? `, took ${took}` : ""}.` : "";
  if (a.paused) return { ...base, state: "paused", line: `${a.name}: paused today (${a.paused}); not asked again until tomorrow.${ran}` };
  const fresh = a.day != null && a.day >= a.last;
  if (!fresh && a.dueAt != null && a.now >= a.dueAt) return { ...base, state: "late", line: `${a.name}: LATE: the ${a.last} session was due by ${new Date(a.dueAt).toISOString().slice(11, 16)} UTC and is not stored (newest ${a.day ?? "none"}).${ran}` };
  if (!fresh) return { ...base, state: "waiting", line: `${a.name}: the ${a.last} session is not due yet${a.dueAt ? ` (due by ${new Date(a.dueAt).toISOString().slice(11, 16)} UTC)` : ""}.${ran}` };
  const share = a.covered != null && a.of ? a.covered / a.of : null;
  if (share != null && share < (a.minShare ?? 0.9)) return { ...base, state: "shrunk", line: `${a.name}: SHRUNK: covered ${cov} (${Math.round(share * 100)}%, under ${Math.round((a.minShare ?? 0.9) * 100)}%) for ${a.last}.${ran}` };
  return { ...base, state: "ok", line: `${a.name}: ${a.last} stored${cov ? `, ${cov} covered` : ""}.${ran}` };
}

// ------------------------------------------------------------------ Screener item 1: sector from the SEC's SIC code

/**
 * A company's SIC code (as its SEC filing list states it) in the site's sector names (the stock lists' own: Nasdaq's
 * sector set). Null for a code no rule places. By SIC division and the major groups that cross sectors.
 */
export function sectorOfSic(code: string | null | undefined): string | null {
  const c = Number(String(code ?? "").trim());
  if (!Number.isInteger(c) || c < 100 || c > 9999) return null;
  const g = Math.floor(c / 100);
  if (c === 6770) return "Finance"; // blank checks (SPACs)
  if (c === 6798 || g === 65) return "Real Estate";
  if (g <= 9) return "Consumer Staples";
  if (g === 12 || g === 13 || g === 29) return "Energy";
  if (g === 10 || g === 14 || g === 24 || g === 26 || g === 33) return "Basic Materials";
  if (g === 28) return c >= 2830 && c <= 2836 ? "Health Care" : c >= 2840 && c <= 2844 ? "Consumer Staples" : "Basic Materials";
  if (g >= 15 && g <= 17) return "Industrials";
  if (g === 20 || g === 21 || g === 54) return "Consumer Staples";
  if (g === 22 || g === 23 || g === 25 || g === 27 || g === 31 || g === 39) return "Consumer Discretionary";
  if (g === 30 || g === 32 || g === 34) return "Industrials";
  if (g === 35) return c >= 3570 && c <= 3579 ? "Technology" : "Industrials";
  if (g === 36) return c >= 3630 && c <= 3652 ? "Consumer Discretionary" : "Technology";
  if (g === 37) return c >= 3710 && c <= 3716 ? "Consumer Discretionary" : c === 3751 ? "Consumer Discretionary" : "Industrials";
  if (g === 38) return c >= 3840 && c <= 3851 ? "Health Care" : "Industrials";
  if (g >= 40 && g <= 47) return "Industrials";
  if (g === 48) return "Telecommunications";
  if (g === 49) return "Utilities";
  if (g === 50 || g === 51) return c === 5122 ? "Health Care" : "Consumer Discretionary";
  if (g >= 52 && g <= 59) return "Consumer Discretionary";
  if (g >= 60 && g <= 67) return "Finance";
  if (g === 73) return c >= 7370 && c <= 7379 ? "Technology" : "Industrials";
  if (g === 70 || g === 72 || g === 75 || g === 78 || g === 79 || g === 82) return "Consumer Discretionary";
  if (g === 80) return "Health Care";
  if (g === 76 || g === 81 || g === 83 || g === 86 || g === 87 || g === 89) return "Industrials";
  if (g === 99) return "Miscellaneous";
  return null;
}
