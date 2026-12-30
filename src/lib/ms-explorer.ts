// The Marketstack explorer (msx1, owner 2026-12-19, verbatim: "I need to access all of it in the site"): every stored
// Marketstack figure browsable from Sources and from each stock page's "Marketstack facts". Pure helpers here; the
// queries are in ms-explorer.server.ts. Nothing in the explorer asks Marketstack anything: it reads the store only.
import type { Accuracy, Bar, Field } from "./marketstack.ts";
import { badRunDays, splitAdjusted } from "./marketstack.ts";
import { cutText, splitsOf, trustedCloses, type Trusted } from "./sig24/trusted.ts";
import { nextSession } from "./nyse-calendar.ts";

/** The explorer's address for one listing (the stock page's "Marketstack facts" link). */
export const explorerHref = (symbol: string): string => `/?tab=sources&v=msx&mxv=ticker&mx=${encodeURIComponent(symbol)}`;

export const MSX_PAGE_SIZES = [25, 50, 100, 200] as const;
export type MsxType = "stock" | "etf" | "index";
export type MsxQuery = { q: string; mic: string | null; country: string | null; type: MsxType | null; price: boolean | null; history: boolean | null; page: number; pageSize: number };

const yesNo = (v: unknown): boolean | null => (v === true || v === "yes" || v === "1" ? true : v === false || v === "no" || v === "0" ? false : null);

/** A search as typed or read from the address, made safe: every value bounded, unknown values dropped. */
export function cleanMsxQuery(input: Partial<Record<keyof MsxQuery, unknown>> | null | undefined): MsxQuery {
  const i = input ?? {};
  const q = String(i.q ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60);
  const mic = /^[A-Z0-9]{2,8}$/.test(String(i.mic ?? "").toUpperCase()) ? String(i.mic).toUpperCase() : null;
  const country = /^[A-Z]{2}$/.test(String(i.country ?? "").toUpperCase()) ? String(i.country).toUpperCase() : null;
  const type = i.type === "stock" || i.type === "etf" || i.type === "index" ? i.type : null;
  const size = Number(i.pageSize);
  const pageSize = (MSX_PAGE_SIZES as readonly number[]).includes(size) ? size : 50;
  const page = Math.max(1, Math.min(10_000, Math.floor(Number(i.page) || 1)));
  return { q, mic, country, type, price: yesNo(i.price), history: yesNo(i.history), page, pageSize };
}

/**
 * The words of a name search as a prefix query for Postgres's text search ("apple inc" -> "apple:* & inc:*"), read
 * through the GIN index on marketstack_tickers' names (migration 0295) instead of a scan. Letters and digits only;
 * at most five words. Null when nothing is left.
 */
export function namePrefixQuery(text: string): string | null {
  const words = String(text ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter(Boolean).slice(0, 5);
  return words.length ? words.map((w) => `${w}:*`).join(" & ") : null;
}

/** Marketstack lists index tickers on its own pseudo-exchange INDX; a fund is one the work list marks as an ETF. */
export const typeOf = (mic: string | null | undefined, etf: boolean | null | undefined): MsxType => (String(mic ?? "").toUpperCase() === "INDX" ? "index" : etf ? "etf" : "stock");

/** One chart and table row: t (ms), c (close on today's share basis), raw (the close as traded), o/h/l on c's basis, v. */
export type MsxDay = { day: string; c: number; raw: number; o: number | null; h: number | null; l: number | null; v: number | null; sf: number; dv: number };
export type MsxDropped = { from: string; to: string; sessions: number; level: number; around: number };

/**
 * The stored daily history as the explorer shows it: on today's share basis (splitAdjusted), with dataaudit11's M2
 * stretches (another listing's prices inside the series, cleanAdjusted's rule) left out, and each left-out stretch
 * named (first and last day, sessions, its level against the close kept before it), so the page can say where.
 */
export function historyView(bars: readonly Bar[], second: ReadonlyMap<string, number> | null = null): { rows: MsxDay[]; dropped: MsxDropped[]; cut: Trusted["cut"]; unsure: string | null } {
  const sorted = bars.filter((b) => b.close > 0).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const adj = splitAdjusted(sorted);
  const bad = badRunDays(adj);
  // sig24: a day the site's own daily closes hold at another price is left out as well (RTX and FTAI in 2026), and so are
  // older closes whose share basis is not the same; a large step nothing explains is named, not cut.
  const t = trustedCloses(adj.filter((r) => !bad.has(r.day)), splitsOf(sorted), second, { mark: true });
  const good = new Map(t.rows.map((r) => [r.day, r.close]));
  const wrong = new Set(t.wrong.map((r) => r.day));
  const rows: MsxDay[] = [];
  const dropped: MsxDropped[] = [];
  let run: MsxDropped | null = null;
  let lastKept: number | null = null;
  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i];
    const c = good.get(b.day) ?? adj[i].close;
    if (!good.has(b.day) && !bad.has(b.day) && !wrong.has(b.day)) continue; // before the cut: named by cutText
    if (bad.has(b.day) || wrong.has(b.day)) {
      if (!run) run = { from: b.day, to: b.day, sessions: 0, level: c, around: lastKept ?? c };
      run.to = b.day;
      run.sessions++;
      continue;
    }
    if (run) {
      dropped.push(run);
      run = null;
    }
    const k = c / b.close;
    rows.push({ day: b.day, c, raw: b.close, o: b.open != null ? b.open * k : null, h: b.high != null ? Math.max(b.high * k, c) : null, l: b.low != null ? Math.min(b.low * k, c) : null, v: b.volume != null ? b.volume / k : null, sf: b.splitFactor, dv: b.dividend });
    lastKept = c;
  }
  if (run) dropped.push(run);
  return { rows, dropped, cut: t.cut, unsure: t.unsure };
}

/** droppedNote, then what was left out or could not be confirmed before the first day shown (sig24). */
export function historyNote(h: Pick<ReturnType<typeof historyView>, "dropped" | "cut" | "unsure">): string {
  return [droppedNote(h.dropped), h.cut ? `${cutText(h.cut, "Marketstack")}.` : "", h.unsure ? `Closes before ${h.unsure} are not confirmed: the price moves there by 60% or more in one session, no stored split explains it, and no second source covers it.` : ""].filter(Boolean).join(" ");
}

/** The one line under the chart that says where stretches were left out (empty string when none were). */
export function droppedNote(dropped: readonly MsxDropped[]): string {
  if (!dropped.length) return "";
  const days = dropped.reduce((n, d) => n + d.sessions, 0);
  const list = dropped.slice(0, 4).map((d) => `${d.from === d.to ? d.from : `${d.from} to ${d.to}`} (near ${fmt(d.level)} against ${fmt(d.around)})`).join("; ");
  return `${days} session${days === 1 ? "" : "s"} in ${dropped.length} stretch${dropped.length === 1 ? "" : "es"} left out as another listing's prices: ${list}${dropped.length > 4 ? `; and ${dropped.length - 4} more` : ""}. The table and CSV leave them out too.`;
}
const fmt = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 1 ? x.toFixed(2) : x.toPrecision(3));

/**
 * The label on a figure the accuracy comparison failed (splits, dividends): shown in the explorer only, never fed
 * to another page or store, with the share that disagreed with Yahoo.
 */
export function uncheckedLabel(field: Field, accuracy: Accuracy | null): string {
  const f = accuracy?.fields[field];
  if (!f || f.rate == null) return "Marketstack's figure, not cross-checked (not compared with Yahoo yet)";
  if (f.pass) return `Marketstack's figure, checked against Yahoo (${(100 * f.rate).toFixed(1)}% disagree, within the bar)`;
  return `Marketstack's figure, not cross-checked (${(100 * f.rate).toFixed(1)}% disagree with Yahoo)`;
}

export type QueueRow = { symbol: string; scope: string; rank: number; free_daily: boolean | null; eod_day: string | null; eod_asked: string | null; hist_status: string; hist_first: string | null; hist_at: string | null };

/**
 * When Marketstack is next asked for this listing's daily row (the collector's own rules, marketstack.server.ts
 * eodLane): the most traded and the 60 foreign listings every session; the rest in turn, every `every` sessions,
 * unless a free daily source prices it; a listing that left the work list is not asked. `target`: the last finished
 * session. The 15-year history's state beside it.
 */
export function nextAsk(q: QueueRow | null, a: { dailyNames: number; every: number; target: string }): { lane: string; next: string | null; text: string } {
  if (!q) return { lane: "none", next: null, text: "Not in the work list: Marketstack is not asked for this listing's prices." };
  const asked = q.eod_asked?.slice(0, 10) ?? null;
  const hist = q.hist_status === "stored" ? `15-year history stored${q.hist_first ? ` from ${q.hist_first.slice(0, 10)}` : ""}` : q.hist_status === "todo" ? "15-year history waiting its turn" : `15-year history: ${q.hist_status}`;
  if (q.rank >= 1_000_000) return { lane: "left", next: null, text: `Left the work list: kept rows stay, no new ones are asked. ${hist}.` };
  const daily = (q.scope === "world" && q.rank === 0) || (q.scope === "us" && q.rank <= a.dailyNames);
  if (daily) {
    const next = asked && asked >= a.target ? nextSession(a.target) : a.target;
    return { lane: "daily", next, text: `Asked every session (most traded or one of the 60 foreign listings); next after the ${next} close. ${hist}.` };
  }
  if (q.free_daily) return { lane: "free", next: null, text: `A free daily source prices it, so the rotation skips it. ${hist}.` };
  let next = asked ?? a.target;
  if (asked) for (let i = 0; i < Math.max(1, a.every); i++) next = nextSession(next);
  if (next < a.target) next = a.target;
  return { lane: "rotation", next, text: `In the rotation, every ${a.every} session${a.every === 1 ? "" : "s"}${asked ? ` (last asked for ${asked})` : " (not asked yet)"}; next for the ${next} session or the first run after. ${hist}.` };
}

// ------------------------------------------------------------------ CSV
/** The most rows one CSV file holds; a longer table comes in parts (part 2, 3 ...). */
export const CSV_MAX_ROWS = 20_000;
const cell = (v: unknown): string => {
  if (v == null) return "";
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : String(v);
  // A leading = + - @ would run as a formula in a spreadsheet: quoted with a leading apostrophe.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function toCsv(cols: readonly string[], rows: ReadonlyArray<Record<string, unknown>>): string {
  return [cols.map(cell).join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}
/** A file name from its parts: letters, digits, dots and hyphens only. */
export const csvName = (...parts: Array<string | number>): string => `${parts.map((p) => String(p).replace(/[^A-Za-z0-9.\-]+/g, "-")).filter(Boolean).join("-")}.csv`;
