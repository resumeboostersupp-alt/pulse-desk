// "All stocks under $10" (under10all stage B, 2026-12-12; owner 2026-12-09: "make sure that you can add this to each
// stock we have that is under or goes under 10 bucks in the under 10 bucks tab"). Pure: who is on the wide list each
// session, the order the SEC step reads them in, the table's row, its filters and its counts.
//
// A SEPARATE, WIDER LIST. The Under $10 tab's registered lists (2026-12-02-cheap-growth-forward and the others) keep
// their own universe, frozen inputs, captures and forward records. Nothing here is fed into a registered arm or its
// record, no registered list is shortened, and no forward estimate is written for this list's companies (the
// revenue-continuation record, 2026-12-08-revgrowth-forward, is written from "a card's figures" in the registered
// lists' own store; widening it is an owner decision, not made here). The table says so on every row.
//
// MEMBERSHIP, once a session, from the day's listing (day-listing.server.ts dayListing: every US common stock and ADR
// with a regular-session close):
//   - closes under $10          on the list. First seen under $10 after the list began: "new under $10 since <day>".
//   - closes at $10 or more     a member stays, marked "now above $10", for ABOVE_SESSIONS sessions, then leaves.
//                               Back under $10 inside that time: on the list again, new since that day.
//   - no close that session     kept as it was; dropped after GONE_SESSIONS sessions without one (delisted or halted).
import type { CardRow, CardStatus } from "./growth-card.ts";
import { splitLikeMove } from "./day-listing.ts";

/**
 * A year's change in the filed share count, or null when it is not a change a company can make by issuing shares:
 * more than ten times the count (+1,000%), or not a finite number. Such a figure comes from a reverse split or a
 * change of units between two filings (dataaudit W2: QVCG read "+4999989600%").
 */
export function comparableShares(growth: number | null | undefined): number | null {
  return typeof growth === "number" && Number.isFinite(growth) && growth <= 10 && growth > -1 ? growth : null;
}

export const WIDE_KEY = "under10-wide";
export const WIDE_VIEW_KEY = "under10-wide-view";
export const WIDE_LIMIT = 10;
/** Sessions a member stays after it closes at $10 or more. */
export const ABOVE_SESSIONS = 20;
/** Sessions without any close before a member is dropped. */
export const GONE_SESSIONS = 20;
/** "New" means first seen under $10 within this many sessions (a trading week). */
export const NEW_SESSIONS = 5;
const KEPT_SESSIONS = 40;

export type WideQuote = { s: string; price: number; chg: number | null; vol: number | null; name: string; sec: string; chgNote?: string };

export type WideMember = {
  name: string;
  sec: string;
  /** Last close, its day change, and that session's dollar volume (close x volume on every exchange). */
  p: number;
  chg: number | null;
  /** Where the previous close came from, or why there is no day change (prev-close.ts). */
  chgNote?: string;
  dv: number | null;
  /** The session of that close. */
  day: string;
  /** First session seen under $10 since the list began; null for a stock already under $10 on the list's first day. */
  since: string | null;
  /** Set while the stock closes at $10 or more: since when, and for how many sessions. */
  above?: { since: string; sessions: number };
};

export type WideState = { started: string; day: string; at: string; sessions: string[]; members: Record<string, WideMember> };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const priced = (q: WideQuote, day: string, was: WideMember | undefined): Pick<WideMember, "name" | "sec" | "p" | "chg" | "chgNote" | "dv" | "day"> => ({
  name: q.name || was?.name || q.s,
  sec: q.sec || was?.sec || "",
  p: q.price,
  chg: q.chg,
  // Always set, so an earlier session's note never stays on a newer row.
  chgNote: q.chgNote,
  // A session read before its volume was known keeps the volume an earlier read of the same session had.
  dv: fin(q.vol) ? q.price * q.vol : was?.day === day ? was.dv : null,
  day,
});

/**
 * The list after session `day`'s listing. A second call for the same session refreshes prices and adds stocks the
 * first read did not have yet, and counts nothing twice. A session older than the stored one changes nothing.
 */
export function advanceWide(prev: WideState | null, quotes: Iterable<WideQuote>, day: string, at: string): { state: WideState; added: string[]; left: string[]; changed: boolean } {
  if (prev && day < prev.day) return { state: prev, added: [], left: [], changed: false };
  const same = !!prev && prev.day === day;
  const started = prev?.started ?? day;
  const sessions = same ? prev!.sessions : [...(prev?.sessions ?? []), day].slice(-KEPT_SESSIONS);
  const members: Record<string, WideMember> = { ...(prev?.members ?? {}) };
  const added: string[] = [];
  const left: string[] = [];
  for (const q of quotes) {
    if (!q || typeof q.s !== "string" || !fin(q.price) || !(q.price > 0)) continue;
    const was = members[q.s];
    if (q.price < WIDE_LIMIT) {
      if (!was) {
        members[q.s] = { ...priced(q, day, was), since: day === started ? null : day };
        added.push(q.s);
      } else if (was.above) {
        // Back under $10: on the list again, new since today.
        members[q.s] = { ...priced(q, day, was), since: day };
      } else members[q.s] = { ...was, ...priced(q, day, was) };
    } else if (was) {
      const above = was.above ? (same ? was.above : { since: was.above.since, sessions: was.above.sessions + 1 }) : { since: day, sessions: 1 };
      if (above.sessions > ABOVE_SESSIONS) {
        delete members[q.s];
        left.push(q.s);
      } else members[q.s] = { ...was, ...priced(q, day, was), above };
    }
  }
  // No close for GONE_SESSIONS sessions: delisted, halted or renamed.
  if (!same && sessions.length > GONE_SESSIONS) {
    const cut = sessions[sessions.length - 1 - GONE_SESSIONS];
    for (const [s, m] of Object.entries(members)) {
      if (m.day <= cut) {
        delete members[s];
        left.push(s);
      }
    }
  }
  return { state: { started, day, at, sessions, members }, added, left, changed: true };
}

/** First seen under $10 within the last NEW_SESSIONS sessions (never true for the list's first day). */
export function isNew(m: WideMember, state: Pick<WideState, "sessions">): boolean {
  if (!m.since || m.above) return false;
  const recent = state.sessions.slice(-NEW_SESSIONS);
  return recent.length > 0 && m.since >= recent[0];
}

/** The order the SEC step reads the wide list in: the most traded first (dollar volume), then by symbol. */
export function wideOrder(state: WideState | null): string[] {
  if (!state) return [];
  return Object.keys(state.members).sort((a, b) => (state.members[b].dv ?? -1) - (state.members[a].dv ?? -1) || (a < b ? -1 : 1));
}

/**
 * A Nasdaq symbol of five letters whose fifth is W, R or U, and whose four-letter root is a listed stock, is that
 * stock's warrant, right or unit (SQFTW at $0.0052, GENVR a contingent value right; dataaudit M23). The listing master
 * spells these with a suffix ("SQFT-WT"), so they were not found there and were kept as stocks.
 */
export function nasdaqSuffixKind(symbol: string, rootIsStock: (root: string) => boolean): "warrant" | "right" | "unit" | null {
  const m = /^([A-Z]{4})([WRU])$/.exec(symbol);
  if (!m || !rootIsStock(m[1])) return null;
  return m[2] === "W" ? "warrant" : m[2] === "R" ? "right" : "unit";
}

/** The reason a card has no usable quarters, short enough for a table cell: its first clause, never cut mid-word. */
export function whyShort(why: string | null | undefined): string | null {
  if (!why) return null;
  const first = why.split(/(?<=[a-z0-9)])[:.;] /i)[0].replace(/[.:;]$/, "");
  return first.length <= 90 ? first : `${first.slice(0, first.lastIndexOf(" ", 86))}…`;
}

// ------------------------------------------------------------------ the table's row

export type WideRow = {
  s: string;
  n: string;
  sec: string;
  p: number;
  chg: number | null;
  /** The stored day change was split-like (a split or a bad prior close) and is not shown. */
  chgOdd?: boolean;
  /** Where the previous close came from, or why there is no day change (prev-close.ts). */
  chgNote?: string;
  dv: number | null;
  since: string | null;
  isNew: boolean;
  /** "now above $10" since this day; null while under $10. */
  above: string | null;
  /** ok: a card with figures. none: no usable quarters (why says which). unread: not read from the SEC yet (queued). */
  st: CardStatus;
  why: string | null;
  hasRev: boolean;
  /** Latest quarter's revenue on a year earlier; null when there is no year-ago quarter. */
  yoy: number | null;
  end: string | null;
  /** The card's outlook: its words, whether a passed test backs them, the chance and the expected range with badges. */
  verdict: string | null;
  tone: "supports" | "warns" | "neutral" | null;
  firm: boolean;
  badge: "passed" | "untested" | "did not pass" | null;
  pGrow: number | null;
  lo: number | null;
  hi: number | null;
  rangeBadge: "passed" | "untested" | "did not pass" | null;
  /** The chance and the range point opposite ways (revgrowth-card.ts readingsDisagree); the card says which passed. */
  clash?: boolean;
  runway: number | null;
  noBurn: boolean;
  shares: number | null;
  /** The filed share counts are not comparable across the year (a split or a change of units): no figure is shown. */
  sharesOdd?: boolean;
  /** A usable revenue history, an outlook, and the latest report's evidence read (kept, or read and found to hold none). */
  complete: boolean;
};

export function wideRow(s: string, m: WideMember, state: Pick<WideState, "sessions">, card: { status: CardStatus; why: string | null; row: CardRow | null } | null, evidenceSettled: boolean): WideRow {
  const r = card?.row ?? null;
  const o = r?.outlook ?? null;
  const f = r?.facts ?? null;
  const next = o?.estimate?.next ?? null;
  return {
    s, n: m.name, sec: m.sec, p: m.p, chg: splitLikeMove(m.chg) ? null : m.chg, chgOdd: splitLikeMove(m.chg) || undefined, chgNote: m.chgNote, dv: m.dv, since: m.since, isNew: isNew(m, state), above: m.above?.since ?? null,
    st: card?.status ?? "unread",
    why: r ? null : card?.why ?? null,
    hasRev: !!f && f.revenue > 0,
    yoy: f && fin(f.yoy) ? f.yoy : null,
    end: f?.latestEnd ?? null,
    verdict: o?.verdict ?? null,
    tone: o?.tone ?? null,
    firm: o?.firm ?? false,
    badge: o?.badge ?? null,
    pGrow: o?.sortKey ?? null,
    lo: o?.range && next ? next[0] : null,
    hi: o?.range && next ? next[2] : null,
    rangeBadge: o?.range ? o.rangeBadge ?? null : null,
    clash: !!o?.conflict,
    runway: f?.runway ?? r?.trend?.runway?.quarters ?? null,
    noBurn: f?.noBurn ?? r?.trend?.runway?.noBurn ?? false,
    shares: comparableShares(r?.trend?.dilution?.growth ?? null),
    sharesOdd: (r?.trend?.dilution?.growth ?? null) != null && comparableShares(r?.trend?.dilution?.growth ?? null) == null ? true : undefined,
    complete: !!r && o?.cls === "ok" && evidenceSettled,
  };
}

export type WideCounts = { members: number; under: number; above: number; newThisWeek: number; withQuarters: number; complete: number; unread: number; noQuarters: number };

export function wideCounts(rows: readonly WideRow[]): WideCounts {
  const c: WideCounts = { members: rows.length, under: 0, above: 0, newThisWeek: 0, withQuarters: 0, complete: 0, unread: 0, noQuarters: 0 };
  for (const r of rows) {
    if (r.above) c.above++;
    else c.under++;
    if (r.isNew) c.newThisWeek++;
    if (r.st === "ok") c.withQuarters++;
    else if (r.st === "unread") c.unread++;
    else c.noQuarters++;
    if (r.complete) c.complete++;
  }
  return c;
}

export type WideView = { day: string; started: string; at: string; rows: WideRow[]; counts: WideCounts };

/** "1,842 names under $10 (1,203 with SEC quarters, 964 cards complete, 310 not read yet); 12 new this week; 37 now above $10". */
export function wideNote(c: WideCounts): string {
  const n = (x: number) => x.toLocaleString("en-US");
  return `wide list ${n(c.under)} under $10 (${n(c.withQuarters)} with SEC quarters, ${n(c.complete)} cards complete, ${n(c.unread)} not read yet), ${n(c.newThisWeek)} new this week, ${n(c.above)} now above $10`;
}

// ------------------------------------------------------------------ filters

export type GrowthBand = "any" | "shrinking" | "0-25" | "25-60" | "60+";
export type RunwayBand = "any" | "noBurn" | "under4" | "4plus";
export type WideFilters = { sector: string; hasRevenue: boolean; growth: GrowthBand; runway: RunwayBand; newOnly: boolean; search: string; /** Hide warrants, rights and units (u10explode2; off by default: the list is never shortened unasked). */ hideDerivatives?: boolean };

/**
 * A warrant, right or unit by Nasdaq's fifth-letter code (a four-letter root then W, R or U, e.g. SQFTW at $0.0052):
 * the listing master calls some of them common stock, so they reach the list. Marked, and hidden only by choice.
 */
export function securityKindOf(symbol: string): "warrant" | "right" | "unit" | null {
  const m = /^[A-Z]{4}([WRU])$/.exec(symbol);
  return !m ? null : m[1] === "W" ? "warrant" : m[1] === "R" ? "right" : "unit";
}
export const NO_FILTERS: WideFilters = { sector: "", hasRevenue: false, growth: "any", runway: "any", newOnly: false, search: "" };
export const GROWTH_BANDS: Array<[GrowthBand, string]> = [["any", "Any growth"], ["shrinking", "Shrinking"], ["0-25", "Up 0-25%"], ["25-60", "Up 25-60%"], ["60+", "Up 60% or more"]];
export const RUNWAY_BANDS: Array<[RunwayBand, string]> = [["any", "Any runway"], ["noBurn", "No cash burn"], ["under4", "Under 4 quarters"], ["4plus", "4 quarters or more"]];

/** The sector choice for rows with no sector on file (about half the list had none, and no choice could show them). */
export const NO_SECTOR = "(none)";

/**
 * The Next report cell. A report whose due date has passed reads "overdue", not "~2025-06-29" as if still to come
 * (rows whose filings stopped; dataaudit M23).
 */
export function reportCell(rep: { date: string; late: boolean; basis: string } | null): string {
  if (!rep) return "–";
  if (rep.late) return `overdue (due ${rep.date})`;
  return `${rep.basis === "earnings date (confirmed)" ? "" : "~"}${rep.date}`;
}

export function passesWide(r: WideRow, f: WideFilters): boolean {
  if (f.sector === NO_SECTOR ? !!r.sec : f.sector && r.sec !== f.sector) return false;
  if (f.hasRevenue && !r.hasRev) return false;
  if (f.newOnly && !r.isNew) return false;
  if (f.hideDerivatives && securityKindOf(r.s) != null) return false;
  if (f.growth !== "any") {
    if (r.yoy == null) return false;
    if (f.growth === "shrinking" ? !(r.yoy < 0) : f.growth === "0-25" ? !(r.yoy >= 0 && r.yoy < 0.25) : f.growth === "25-60" ? !(r.yoy >= 0.25 && r.yoy < 0.6) : !(r.yoy >= 0.6)) return false;
  }
  if (f.runway !== "any") {
    if (f.runway === "noBurn" ? !r.noBurn : f.runway === "under4" ? !(r.runway != null && !r.noBurn && r.runway < 4) : !(r.noBurn || (r.runway != null && r.runway >= 4))) return false;
  }
  const q = f.search.trim().toLowerCase();
  if (q && !r.s.toLowerCase().includes(q) && !r.n.toLowerCase().includes(q)) return false;
  return true;
}

// ------------------------------------------------------------------ how long the SEC step takes to cover the list

/** Days for the SEC step to read `unread` companies at `perPass` a pass, `passesPerDay` passes a day (twice an hour). */
export function daysToCover(unread: number, perPass: number, passesPerDay = 48): number {
  if (!(unread > 0) || !(perPass > 0)) return 0;
  return unread / (perPass * passesPerDay);
}
