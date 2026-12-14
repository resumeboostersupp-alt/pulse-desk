// Alerts that reach a closed browser, My day and the bet tracker (nextlevel bets 2, 3, 8; owner YES 2026-12-14).
// Pure rules only: no database, no request, no crypto, so the page, the server and the tests share them.
//
// Defaults (owner's brief, changeable per person on Today > My day > "Alerts that reach you"):
//   - sent at once (push and the content-free e-mail): a watched stock whose last stored close is outside its passed
//     conformal range ("range-break"), and a tracked bet that settled or was voided ("bet-settled");
//   - every other kind goes to the private feed and My day only;
//   - quiet hours 22:00-07:00 America/New_York: nothing is pushed or e-mailed inside them; it waits until they end.
// Nothing here is a forecast, a pick, an order or a size. The range-break text names the range's test and its result.
import type { Lite } from "../catalysts.ts";

export type ReachKind = "range-break" | "bet-settled" | "board" | "move" | "sentiment" | "squeeze-watch" | "momentum-confirmed" | "after-hours-mover" | "shortage-level";
export const REACH_KINDS: readonly ReachKind[] = ["range-break", "bet-settled", "board", "move", "sentiment", "squeeze-watch", "momentum-confirmed", "after-hours-mover", "shortage-level"];
export const REACH_KIND_WORDS: Record<ReachKind, string> = {
  "range-break": "A watched stock closed outside its tested range",
  "bet-settled": "A tracked bet settled",
  board: "On today's board",
  move: "Big day move (10% or more)",
  sentiment: "Options and media flip (untested)",
  "squeeze-watch": "Squeeze watch (early warning)",
  "momentum-confirmed": "Momentum confirmed (squeeze watch)",
  "after-hours-mover": "After-hours mover",
  "shortage-level": "Commodity supply crosses Tight (untested)",
};

export type Prefs = { immediate: ReachKind[]; quietFrom: number; quietTo: number; tz: string };
export const DEFAULT_PREFS: Prefs = Object.freeze({ immediate: ["range-break", "bet-settled"], quietFrom: 22 * 60, quietTo: 7 * 60, tz: "America/New_York" }) as Prefs;
export const TIME_ZONES = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Phoenix", "America/Anchorage", "Pacific/Honolulu", "Europe/London", "Europe/Paris", "Asia/Tokyo", "Australia/Sydney", "UTC"] as const;

/** Minutes after midnight in a time zone. */
export function minutesIn(tz: string, nowMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(nowMs));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return (h % 24) * 60 + m;
}

/** Inside the quiet hours (a window may wrap midnight; from == to means never quiet). */
export function inQuiet(prefs: Prefs, nowMs: number): boolean {
  const { quietFrom: a, quietTo: b } = prefs;
  if (a === b) return false;
  const m = minutesIn(prefs.tz, nowMs);
  return a < b ? m >= a && m < b : m >= a || m < b;
}

const minuteOk = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 1439;

/** The person's settings, cleaned; anything not understood falls back to the default. */
export function cleanPrefs(raw: unknown): Prefs {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const immediate = Array.isArray(r.immediate) ? [...new Set(r.immediate.filter((k): k is ReachKind => REACH_KINDS.includes(k as ReachKind)))] : [...DEFAULT_PREFS.immediate];
  const tz = typeof r.tz === "string" && (TIME_ZONES as readonly string[]).includes(r.tz) ? r.tz : DEFAULT_PREFS.tz;
  return { immediate, quietFrom: minuteOk(r.quietFrom) ? r.quietFrom : DEFAULT_PREFS.quietFrom, quietTo: minuteOk(r.quietTo) ? r.quietTo : DEFAULT_PREFS.quietTo, tz };
}

const SYMBOL_RE = /^[A-Z0-9^][A-Z0-9.^=-]{0,19}$/;
export const MAX_WATCH = 300;

export function cleanSymbols(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const s of raw) {
    if (typeof s !== "string") continue;
    const v = s.trim().toUpperCase();
    if (SYMBOL_RE.test(v) && !out.includes(v)) out.push(v);
    if (out.length >= MAX_WATCH) break;
  }
  return out;
}

export type Side = "yes" | "no";
export type TrackedInput = { venue: "kalshi" | "polymarket"; id: string; side: Side; paid: number | null; contracts: number | null; note: string };
export const MAX_TRACKED = 200;
const BET_ID_RE = /^[A-Za-z0-9._:-]{1,120}$/;

/** A hand-entered tracked bet, or null. Only the person's own note of what they hold: no order or size fields. */
export function cleanTrackedBet(raw: unknown): TrackedInput | null {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!r) return null;
  const venue = r.venue === "kalshi" || r.venue === "polymarket" ? r.venue : null;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const side = r.side === "yes" || r.side === "no" ? r.side : null;
  if (!venue || !side || !BET_ID_RE.test(id)) return null;
  const num = (x: unknown) => (x === null || x === undefined || x === "" ? null : typeof x === "number" && Number.isFinite(x) ? x : NaN);
  const paid = num(r.paid);
  const contracts = num(r.contracts);
  if (paid !== null && !(paid >= 0 && paid <= 1)) return null;
  if (contracts !== null && !(contracts >= 0 && contracts <= 10_000_000)) return null;
  const note = typeof r.note === "string" ? r.note.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  return { venue, id, side, paid, contracts, note };
}

// ------------------------------------------------------------------ events

export type ReachEvent = { id: string; kind: ReachKind | string; symbol: string; title: string; body: string };

const money = (x: number) => (x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(2) : x.toFixed(4));

export type RangeRowLite = { symbol: string; lo5: number | null; hi5: number | null; lo20: number | null; hi20: number | null };

export const RANGE_TEST_ID = "2026-12-12-m5-conformal-stocks-history";
const RANGE_NOTE = `The range passed its test on history (register ${RANGE_TEST_ID}: about 80 in 100 closes landed inside); a close outside it is the 20 in 100. Its live record is on Track record. Information only, not advice.`;

/**
 * A watched stock whose last stored close (after the range's day) is outside its passed conformal range: the
 * 5-session range through its fifth session, the 20-session range after that, nothing after the twentieth.
 * One event per range, horizon, stock and side.
 */
export function rangeBreakEvents(args: { slot: string; h5End: string; h20End: string; rows: readonly RangeRowLite[]; closes: ReadonlyMap<string, { day: string; close: number }> }): ReachEvent[] {
  const out: ReachEvent[] = [];
  for (const r of args.rows) {
    const c = args.closes.get(r.symbol);
    if (!c || !(c.close > 0) || !(c.day > args.slot)) continue;
    const h = c.day <= args.h5End ? 5 : c.day <= args.h20End ? 20 : 0;
    if (!h) continue;
    const lo = h === 5 ? r.lo5 : r.lo20;
    const hi = h === 5 ? r.hi5 : r.hi20;
    if (lo == null || hi == null || !(hi > lo)) continue;
    const side = c.close > hi ? "above" : c.close < lo ? "below" : null;
    if (!side) continue;
    out.push({
      id: `range|${args.slot}|${h}|${r.symbol}|${side}`,
      kind: "range-break",
      symbol: r.symbol,
      title: `${r.symbol} closed ${side} its ${h}-session range`,
      body: `Close ${money(c.close)} on ${c.day}; the ${h}-session range set on ${args.slot} was ${money(lo)} to ${money(hi)}. ${RANGE_NOTE}`,
    });
  }
  return out;
}

export type TrackedLite = { venue: string; id: string; side: Side; event: string; outcome: string; paid: number | null };

/** One event per tracked bet whose result is stored (true = YES, false = NO, null = voided). */
export function settledEvents(tracked: readonly TrackedLite[], results: ReadonlyMap<string, boolean | null>): ReachEvent[] {
  const out: ReachEvent[] = [];
  for (const t of tracked) {
    const key = `${t.venue}|${t.id}`;
    if (!results.has(key)) continue;
    const yes = results.get(key);
    const name = [t.event, t.outcome].filter(Boolean).join(": ") || t.id;
    const venue = t.venue === "kalshi" ? "Kalshi" : "Polymarket";
    const held = t.side.toUpperCase();
    const title = yes == null ? `A bet you track was voided: ${name}` : `A bet you track settled ${yes ? "YES" : "NO"}: ${name}`;
    const res = yes == null ? "The exchange voided it or gave no result." : yes === (t.side === "yes") ? `You hold ${held}: it paid out.` : `You hold ${held}: it did not pay out.`;
    out.push({ id: `settled|${t.venue}|${t.id}|${t.side}`, kind: "bet-settled", symbol: "", title, body: `${venue}. ${res} As stored by Pulse Desk's grading job; check the exchange for the final word.` });
  }
  return out;
}

export type OutboxRow = { person: string; id: string; kind: string; symbol: string; title: string; body: string; immediate: boolean };

export function outboxRows(person: string, events: readonly ReachEvent[], prefs: Prefs): OutboxRow[] {
  return events.map((e) => ({ person, id: e.id.slice(0, 300), kind: e.kind, symbol: e.symbol, title: e.title.slice(0, 300), body: e.body.slice(0, 1200), immediate: (prefs.immediate as string[]).includes(e.kind) }));
}

/** The rows to push and e-mail now: immediate, not yet released, and not inside the person's quiet hours. */
export function releasable<T extends { immediate: boolean; released_at: string | null }>(rows: readonly T[], prefs: Prefs, nowMs: number): T[] {
  if (inQuiet(prefs, nowMs)) return [];
  return rows.filter((r) => r.immediate && !r.released_at);
}

// ------------------------------------------------------------------ the private feed

const xml = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

export type FeedEntry = { id: string; title: string; body: string; made_at: string; kind: string };

/** An Atom document. The feed's own address (with its token) is never written into it. */
export function atomFeed(args: { id: string; updated: string; link: string; entries: readonly FeedEntry[] }): string {
  const entries = [...args.entries].sort((a, b) => (a.made_at < b.made_at ? 1 : a.made_at > b.made_at ? -1 : 0));
  const body = entries
    .map((e) => `  <entry>\n    <id>${xml(`${args.id}:${e.id}`)}</id>\n    <title>${xml(e.title)}</title>\n    <updated>${xml(e.made_at)}</updated>\n    <category term="${xml(e.kind)}"/>\n    <link href="${xml(args.link)}"/>\n    <content type="text">${xml(e.body)}</content>\n  </entry>`)
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n  <id>${xml(args.id)}</id>\n  <title>Pulse Desk: your alerts</title>\n  <subtitle>Private. Information only, not advice; no orders are placed.</subtitle>\n  <updated>${xml(args.updated)}</updated>\n  <author><name>Pulse Desk</name></author>\n  <link href="${xml(args.link)}"/>\n${body}${body ? "\n" : ""}</feed>\n`;
}

// ------------------------------------------------------------------ My day

export type DayEvent = { kind: "earnings" | "ex-dividend" | "dividend paid" | "split" | "listing"; date: string; words: string };

/** A stock's stored company events from `today` through `days` days (kv catalysts-next). */
export function nextEventsFor(lite: Lite | undefined | null, today: string, days = 7): DayEvent[] {
  if (!lite) return [];
  const to = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
  const inside = (d: string | undefined) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today && d <= to;
  const out: DayEvent[] = [];
  if (lite.e && inside(lite.e[0])) out.push({ kind: "earnings", date: lite.e[0], words: `Earnings ${lite.e[1] === "b" ? "before the open" : lite.e[1] === "a" ? "after the close" : "(time not given)"}, ${lite.e[2] ? "confirmed" : "not confirmed"}` });
  if (inside(lite.x)) out.push({ kind: "ex-dividend", date: lite.x!, words: "Ex-dividend day" });
  if (inside(lite.p)) out.push({ kind: "dividend paid", date: lite.p!, words: "Dividend paid" });
  if (lite.s && inside(lite.s[0])) out.push({ kind: "split", date: lite.s[0], words: `Split ${lite.s[1]}` });
  if (inside(lite.i)) out.push({ kind: "listing", date: lite.i!, words: "Listing (IPO) day" });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export type BetLine = { state: "open" | "won" | "lost" | "void" | "unknown"; now: number | null; change: number | null; perContract: number | null };

/**
 * One tracked bet's figures for the side held: its price now (the stored YES price, or 1 minus it for NO), the change
 * since the last daily mark, and the person's own result per contract against their entry price (arithmetic only).
 * result: undefined = not settled, true/false = YES/NO, null = voided.
 */
export function betLine(t: { side: Side; paid: number | null; contracts: number | null }, live: { price: number | null; bid: number | null; ask: number | null } | null, markYes: number | null, result: boolean | null | undefined): BetLine {
  const held = (yes: number | null | undefined) => (typeof yes === "number" && Number.isFinite(yes) ? (t.side === "yes" ? yes : 1 - yes) : null);
  if (result === null) return { state: "void", now: null, change: null, perContract: null };
  if (result === true || result === false) {
    const pays = result === (t.side === "yes") ? 1 : 0;
    return { state: pays ? "won" : "lost", now: pays, change: null, perContract: t.paid != null ? pays - t.paid : null };
  }
  const yesNow = live ? (live.price ?? (live.bid != null && live.ask != null ? (live.bid + live.ask) / 2 : null)) : null;
  const now = held(yesNow);
  if (now == null) return { state: "unknown", now: null, change: null, perContract: null };
  const before = held(markYes);
  return { state: "open", now, change: before != null ? now - before : null, perContract: t.paid != null ? now - t.paid : null };
}
