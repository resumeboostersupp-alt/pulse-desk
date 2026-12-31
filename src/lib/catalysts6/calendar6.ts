// catalysts6: the Catalysts tab's calendar made complete and fresh, pure (owner 2026-12-14: "Let's upgrade our
// catalysts tabs ..."). No network, no database: catalysts5/calendar.server.ts hands in the stores.
//
//   earnings     Alpha Vantage's whole 3-month calendar (one request a day, already made by the "catalysts" step), not
//                only the 45 days the list pages use.
//   ex-dividend  three stores, never Nasdaq (refused; its reader is retired by rule): Marketstack's declared ex-days
//                (shown only when Marketstack's dividend comparison has passed), else the Dividends tab's rhythm estimate
//                (an ESTIMATE from past ex-days, labelled so).
//   IPOs         the SEC's daily form index and each new filer's own filing list (ipos.server.ts): a priced IPO gives an
//                estimated lock-up end (+180 days; the prospectus states the real term), a registration declared
//                effective with no pricing yet gives "IPO may price".
//   history      each company's own past results days (8-K item 2.02) with the two-session move SIZE around each.
//   links        the last results 8-K, the newest 10-Q/10-K and the company's EDGAR list (for the reader's browser;
//                the site asks none of them).
// Size only, never a direction; no buy, sell, order or size words.
import { addDays, isSession, nextSession, tradedAfter, tradedBefore } from "../nyse-calendar.ts";
import type { RawEvent } from "../catalysts5/calendar.ts";

export const AV_HORIZON_DAYS = 92;
export const LOCKUP_DAYS = 180;
/** An effective registration with no pricing after this many days is dropped (withdrawn, delayed or missed). */
export const EFFECTIVE_FRESH_DAYS = 30;
/** Past results days shown per company. */
export const PAST_REPORTS = 8;

type CalRow = [symbol: string, timing: "b" | "a" | "-", fiscalQuarter: string | null, consensus: number | null];
type CalStore = { source?: string; readAt?: string; days: Record<string, { at: string; ok: boolean; rows: CalRow[] }> };

const TIMING: Record<string, string> = { b: "before the open", a: "after the close", "-": "time not given" };

/** Earnings days from the stored whole-market calendar for listed symbols not already dated, inside [today, until]. */
export function earningsFromStore(store: CalStore | null, today: string, until: string, have: ReadonlySet<string>, listed: (s: string) => boolean): RawEvent[] {
  const out: RawEvent[] = [];
  const seen = new Set(have);
  for (const day of Object.keys(store?.days ?? {}).sort()) {
    const d = store!.days[day];
    if (day < today || day > until || !d.ok) continue;
    for (const [s, t] of d.rows) {
      if (seen.has(s) || !listed(s)) continue;
      seen.add(s);
      out.push({ date: day, symbol: s, kind: "earnings", title: TIMING[t] ?? TIMING["-"], confidence: "estimated", source: `${store!.source ?? "earnings calendar"} (whole-market calendar, read ${String(store!.readAt ?? "").slice(0, 10) || "date not kept"})`, url: null, size: null });
    }
  }
  return out;
}

// ------------------------------------------------------------------ ex-dividend

export type DeclaredDividend = { symbol: string; exDay: string; amount: number | null; payDay: string | null; declaredDay: string | null };
export type DividendEstimate = { s: string; nextEst: string | null; freq: string; variable: boolean; lastAmt: number | null; lastDay: string | null };

const money = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "" : `$${x < 1 ? x.toFixed(3).replace(/0$/, "") : x.toFixed(2)}`);

/**
 * One ex-dividend row per company: a declared ex-day (Marketstack, gate open) wins; else the rhythm estimate of a
 * regular payer. Declared rows behind a shut gate are counted in `heldBack`, never shown.
 */
export function dividendEvents(a: { declared: readonly DeclaredDividend[]; declaredShown: boolean; estimates: readonly DividendEstimate[]; today: string; until: string }): { events: RawEvent[]; heldBack: number } {
  const events: RawEvent[] = [];
  const done = new Set<string>();
  let heldBack = 0;
  const ahead = [...a.declared].filter((d) => d.exDay >= a.today && d.exDay <= a.until).sort((x, y) => x.exDay.localeCompare(y.exDay));
  for (const d of ahead) {
    const s = d.symbol.toUpperCase();
    if (done.has(s)) continue;
    if (!a.declaredShown) { heldBack++; continue; }
    done.add(s);
    events.push({ date: d.exDay, symbol: s, kind: "ex-dividend", title: [money(d.amount) && `${money(d.amount)} a share`, d.payDay && `paid ${d.payDay}`, d.declaredDay && `declared ${d.declaredDay}`].filter(Boolean).join(", "), confidence: "declared", source: "Marketstack dividends (declared by the company), end of day", url: null });
  }
  for (const e of a.estimates) {
    const s = e.s.toUpperCase();
    if (done.has(s) || e.variable || !e.nextEst || e.nextEst < a.today || e.nextEst > a.until) continue;
    if (!/^(weekly|monthly|quarterly|twice a year|yearly)$/i.test(e.freq)) continue;
    done.add(s);
    events.push({ date: e.nextEst, symbol: s, kind: "ex-dividend", title: `${e.freq} payer; last ${money(e.lastAmt)}${e.lastDay ? ` on ${e.lastDay}` : ""}`, confidence: "estimated", source: "Dividends tab: estimate from past ex-days (the rhythm holding), not an announcement", url: null });
  }
  return { events: events.sort((x, y) => x.date.localeCompare(y.date) || x.symbol.localeCompare(y.symbol)), heldBack };
}

// ------------------------------------------------------------------ IPOs from the SEC

export type IndexRow = { form: string; company: string; cik: string; day: string; accession: string };
export const IPO_FORMS = /^(424B4|EFFECT|S-1|F-1)(\/A)?$/;
export function ipoIndexRows(rows: readonly IndexRow[]): IndexRow[] {
  return rows.filter((r) => IPO_FORMS.test(r.form.toUpperCase()));
}

export type IpoClass = { ipo: boolean; why: string; name: string | null; ticker: string | null; exchange: string | null; registration: "S-1" | "F-1" | null };

/**
 * From a company's own filing list (data.sec.gov submissions): the 424B4 on `priced` is an IPO when an S-1 or F-1 is
 * on file, no 424B4 came before it, and no annual report (10-K, 20-F, 40-F) was filed before it.
 */
export function classifyIpo(sub: unknown, priced: string): IpoClass {
  const j = sub as { name?: unknown; tickers?: unknown; exchanges?: unknown; filings?: { recent?: { form?: unknown; filingDate?: unknown } } } | null;
  const forms = Array.isArray(j?.filings?.recent?.form) ? (j!.filings!.recent!.form as unknown[]).map(String) : null;
  const dates = Array.isArray(j?.filings?.recent?.filingDate) ? (j!.filings!.recent!.filingDate as unknown[]).map(String) : null;
  const name = typeof j?.name === "string" ? j.name : null;
  const ticker = Array.isArray(j?.tickers) && j!.tickers.length ? String((j!.tickers as unknown[])[0]).toUpperCase() : null;
  const exchange = Array.isArray(j?.exchanges) && j!.exchanges.length ? String((j!.exchanges as unknown[])[0]) : null;
  if (!forms || !dates || forms.length !== dates.length) return { ipo: false, why: "the company's filing list was not read", name, ticker, exchange, registration: null };
  const list = forms.map((f, i) => ({ f: f.toUpperCase(), d: dates[i] }));
  const reg = list.find((x) => /^(S-1|F-1)(\/A)?$/.test(x.f) && x.d <= priced);
  const registration = reg ? (reg.f.startsWith("F-1") ? "F-1" : "S-1") : null;
  if (!registration) return { ipo: false, why: "no S-1 or F-1 registration on file before the prospectus", name, ticker, exchange, registration };
  if (list.some((x) => /^(10-K|20-F|40-F)(\/A)?$/.test(x.f) && x.d < priced)) return { ipo: false, why: "an annual report was filed before: an offering by a listed company", name, ticker, exchange, registration };
  if (list.some((x) => x.f === "424B4" && x.d < priced)) return { ipo: false, why: "an earlier final prospectus is on file: a later offering", name, ticker, exchange, registration };
  return { ipo: true, why: `${registration} registration, first final prospectus ${priced}`, name, ticker, exchange, registration };
}

export type IpoCompany = { cik: string; company: string; ticker: string | null; priced: string | null; effective: string | null; accession: string | null; ipo: boolean };

const archive = (cik: string, accession: string) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}/${accession}-index.htm`;

/** Lock-up ends ahead (priced IPOs) and "may price" rows (effective, no pricing yet, at most 30 days old). */
export function ipoEvents(rows: readonly IpoCompany[], today: string, until: string): RawEvent[] {
  const out: RawEvent[] = [];
  for (const r of rows) {
    if (!r.ipo) continue;
    const symbol = r.ticker ?? `CIK${Number(r.cik)}`;
    if (r.priced) {
      const end = addDays(r.priced, LOCKUP_DAYS);
      if (end >= today && end <= until) out.push({ date: end, symbol, kind: "lockup", title: `${r.company}: IPO priced ${r.priced} (final prospectus); 180 days is the usual lock-up, the prospectus states the real term`, confidence: "estimated", source: "SEC daily form index and the company's filing list", url: r.accession ? archive(r.cik, r.accession) : null });
    } else if (r.effective && r.effective >= addDays(today, -EFFECTIVE_FRESH_DAYS) && r.effective <= today) {
      let d = r.effective < today ? today : r.effective;
      if (!isSession(d)) d = nextSession(d);
      out.push({ date: d, symbol, kind: "ipo", title: `${r.company}: registration declared effective ${r.effective}; no final prospectus yet, so the IPO may price soon (or be delayed)`, confidence: "estimated", source: "SEC daily form index (EFFECT notice) and the company's filing list", url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${String(Number(r.cik)).padStart(10, "0")}` });
    }
  }
  return out;
}

// ------------------------------------------------------------------ the company's own past moves around results

export type PastMoves = { n: number; median: number | null; max: number | null; maxDay: string | null; moves: Array<{ day: string; size: number }> };

/** Close before the results day to the close after it, as a SIZE (no sign), newest first. */
export function pastMoves(reportDays: readonly string[], closes: ReadonlyArray<{ day: string; close: number }>): PastMoves {
  const by = new Map(closes.map((c) => [c.day, c.close]));
  const moves: Array<{ day: string; size: number }> = [];
  for (const d of [...new Set(reportDays)].sort().reverse()) {
    const a = by.get(tradedBefore(d)), b = by.get(tradedAfter(d));
    if (!a || !b) continue;
    moves.push({ day: d, size: Math.abs(b / a - 1) });
    if (moves.length >= PAST_REPORTS) break;
  }
  const sorted = moves.map((m) => m.size).sort((x, y) => x - y);
  const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;
  const top = moves.reduce<{ day: string; size: number } | null>((m, x) => (!m || x.size > m.size ? x : m), null);
  return { n: moves.length, median, max: top?.size ?? null, maxDay: top?.day ?? null, moves };
}

// ------------------------------------------------------------------ filing links

export type FilingRef = { form: string; items: string; filed: string; accession: string; primary_doc: string };
export type Link = { label: string; url: string };

const docUrl = (cik: string, f: FilingRef) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${f.accession.replace(/-/g, "")}/${f.primary_doc && /^[A-Za-z0-9._-]+$/.test(f.primary_doc) ? f.primary_doc : `${f.accession}-index.htm`}`;

export function filingLinks(cik: string | null, filings: readonly FilingRef[]): Link[] {
  if (!cik || !/^\d+$/.test(cik)) return [];
  const newest = [...filings].sort((a, b) => b.filed.localeCompare(a.filed));
  const out: Link[] = [];
  const results = newest.find((f) => /^8-K/.test(f.form) && /(^|,)\s*2\.02/.test(f.items));
  if (results) out.push({ label: `Last results 8-K (${results.filed})`, url: docUrl(cik, results) });
  const periodic = newest.find((f) => /^(10-Q|10-K|20-F|40-F)$/.test(f.form));
  if (periodic) out.push({ label: `Latest ${periodic.form} (${periodic.filed})`, url: docUrl(cik, periodic) });
  out.push({ label: "All SEC filings", url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${String(Number(cik)).padStart(10, "0")}&type=&dateb=&owner=include&count=40` });
  return out;
}

// ------------------------------------------------------------------ source states and the week view

export type SourceState = "read" | "read: nothing in the window" | "not read yet" | "retired by rule" | "held back behind its check" | `held: ${string}`;
/**
 * audit17 (owner 2026-12-24: keep holding the Nasdaq records): a source whose host refused the site and is gated, and
 * that the owner keeps held rather than retired, says so (`heldBy`: "held: api.nasdaq.com refused since 12-08").
 */
export function sourceState(s: { readAt: string | null; rows: number; retired: boolean; held: number; heldBy?: string | null }): SourceState {
  if (s.heldBy) return s.heldBy as `held: ${string}`;
  if (s.retired) return "retired by rule";
  if (s.rows > 0) return "read";
  if (s.held > 0) return "held back behind its check";
  return s.readAt ? "read: nothing in the window" : "not read yet";
}

export type WeekDay<R, M> = { day: string; rows: R[]; market: M[]; empty: string | null };

/** The next `sessions` trading days from `from` (inclusive when a session), company rows watch list first. */
export function weekView<R extends { date: string; symbol: string }, M extends { date: string }>(a: { rows: readonly R[]; market: readonly M[]; from: string; sessions: number; watch: ReadonlySet<string>; earningsThrough: string | null }): Array<WeekDay<R, M>> {
  const days: string[] = [];
  let d = isSession(a.from) ? a.from : nextSession(a.from);
  while (days.length < a.sessions) { days.push(d); d = nextSession(d); }
  return days.map((day) => {
    const rows = a.rows.filter((r) => r.date === day).sort((x, y) => Number(a.watch.has(y.symbol)) - Number(a.watch.has(x.symbol)));
    const market = a.market.filter((m) => m.date === day);
    const empty = rows.length ? null : a.earningsThrough && day > a.earningsThrough ? `No company date stored for this day; the earnings calendar is read only through ${a.earningsThrough}, so a report on this day may not be listed yet.` : "No company date stored for this day.";
    return { day, rows, market, empty };
  });
}

// ------------------------------------------------------------------ the weekly Marketstack "dividends ahead" read

export const DIVIDENDS_AHEAD_MAX = 100;
export const DIVIDENDS_AHEAD_DAYS = 45;

/**
 * Which payers the weekly Marketstack read asks about (one request, counted per symbol, under the 97,000 stop): regular
 * payers whose estimated next ex-day is within 45 days, largest market value first, at most 100, in Marketstack's
 * spelling (BRK-B -> BRK.B).
 */
export function dividendsAheadPick(rows: ReadonlyArray<{ s: string; nextEst: string | null; freq: string; variable: boolean; cap?: number | null }>, today: string): string[] {
  const until = addDays(today, DIVIDENDS_AHEAD_DAYS);
  return rows
    .filter((r) => !r.variable && r.freq !== "irregular" && r.nextEst && r.nextEst >= today && r.nextEst <= until)
    .sort((a, b) => (b.cap ?? -1) - (a.cap ?? -1) || a.s.localeCompare(b.s))
    .slice(0, DIVIDENDS_AHEAD_MAX)
    .map((r) => r.s.trim().toUpperCase().replace(/[-/ ]+/g, "."));
}

/** The Monday of a day's week (the weekly read's period). */
export function weekOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return addDays(day, -((d.getUTCDay() + 6) % 7));
}
