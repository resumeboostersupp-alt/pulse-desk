// cause2 (2026-12-30-cause2-when-the-move-began): one stock-day's minute prices turned into the few numbers the study keeps.
// The rules are the register's; a second program in another language (scripts/cause2-second.py) was written from the entry,
// not from this file. Bars go in and are dropped: nothing here gives a price back. Pure.
//
// A minute is called by x: minutes since midnight New York time on the day itself, and the same less 1,440 on the evening
// before (16:00 is -480). What falls between 20:00 and 4:00, on a weekend or a holiday is 0: nothing trades then.
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { nyClock } from "../halts.ts";
import { closeMinuteOf } from "../nyse-calendar.ts";

export const RULE = Object.freeze({ quarter: 0.25, least: 0.05, hold: 3, thin: 60, thinHalf: 30, burstTimes: 10, burstLeast: 50_000, burstOver: 5, auction: 5, hour: 60, evening: 240, start: 240, open: 570, noTrade: 15 });
export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number; vw: number };
export type M = { x: number; o: number; h: number; l: number; c: number; vw: number; usd: number };
/** The papers of the window: the moment the SEC took each in. */
export type Papers = { results: number | null; news: number | null };

/** No number: not there, or nobody could act. */
export const NONE = -32768;
export const CLOCKS = ["20:00", "7:00", "8:00", "9:30", "open", "+1", "+5", "+15", "+30", "+60", "12:00"] as const;
export const ENTRIES = ["20:00", "7:00", "8:00", "open", "+1", "+5", "+15", "+30", "+60", "12:00"] as const;
export const AFTER_PAPER = [1, 5, 15, 60] as const;
export const KINDS = ["results", "news"] as const;
/** What a stock-day's first number says. */
export const STATUS = { ok: 0, noBars: 1, noPriceBefore: 2, noTradeThatDay: 3 } as const;
/** The columns, in order. Changes are logs over P0 times 10,000; shares and ranges are parts of 10,000; the rest are minutes. */
export const COLS: readonly string[] = [
  "status", "g", "outRange", "outX", "money", "evening", "early", "regular", "openX", "prevX",
  ...CLOCKS.flatMap((k) => [`g@${k}`, `money@${k}`]),
  ...ENTRIES.flatMap((k) => [`in@${k}`, `inX@${k}`, `inRange@${k}`, `spy@${k}`]),
  "lastStart", "beforeLast", "firstHold", "beforeFirst", "burst",
  ...KINDS.flatMap((p) => [`${p}X`, `${p}Before`, ...AFTER_PAPER.flatMap((k) => [`${p}G+${k}`, `${p}In+${k}`, `${p}InX+${k}`, `${p}InRange+${k}`, `${p}Spy+${k}`])]),
];
export const at = Object.freeze(Object.fromEntries(COLS.map((c, i) => [c, i]))) as Readonly<Record<string, number>>;

const closeX = (day: string): number => closeMinuteOf(day) ?? 960;
/** Where a moment stands beside the day. Null outside the window from the session before's midnight to the day's. */
export function xOf(ms: number, from: string, to: string): number | null {
  const c = nyClock(ms);
  if (c.day === from) return c.minutes - 1440 >= closeX(from) - 1440 + RULE.evening ? 0 : c.minutes - 1440;
  if (c.day === to) return c.minutes < RULE.start ? 0 : c.minutes;
  return c.day > from && c.day < to ? 0 : null;
}
/** The window's bars as minutes, oldest first; a bar that is no price is dropped. */
export function minutesOf(bars: readonly Bar[], from: string, to: string): M[] {
  const out: M[] = [], a = closeX(from) - 1440 - RULE.hour, z = closeX(to);
  for (const b of bars) {
    const c = nyClock(b.t), x = c.day === from ? c.minutes - 1440 : c.day === to ? c.minutes : null;
    if (x === null || x < a || x >= z || !(b.c > 0) || !(b.o > 0) || !(b.h >= b.l) || !(b.l > 0)) continue;
    const vw = b.vw > 0 ? b.vw : b.c;
    out.push({ x, o: b.o, h: b.h, l: b.l, c: b.c, vw, usd: vw * Math.max(0, b.v || 0) });
  }
  return out.sort((p, q) => p.x - q.x);
}
const int = (v: number): number => (Number.isFinite(v) ? Math.max(-32767, Math.min(32767, Math.round(v))) : NONE);
const bp = (v: number): number => int(v * 10_000);
/** The last minute that is over by T, or null. */
const lastBy = (m: readonly M[], T: number): M | null => { let r: M | null = null; for (const b of m) { if (b.x >= T) break; r = b; } return r; };
/** The first minute that begins a minute or more after T. While the market is open it must come within 15 minutes. */
export function entryAt(m: readonly M[], T: number, close: number): M | null {
  const b = m.find((q) => q.x >= T + 1);
  return !b || b.x >= close || (T >= RULE.open && b.x > T + RULE.noTrade) ? null : b;
}

/** The start of a move, by both rules. Null where the day moved under 5% or no minute qualifies. */
export function began(m: readonly M[], p0: number, g: number, before: number) {
  const none = { last: NONE, beforeLast: NONE, first: NONE, beforeFirst: NONE };
  if (!(Math.abs(Math.exp(g) - 1) >= RULE.least - 1e-12) || !m.length) return none;
  const side = Math.sign(g), line = Math.abs(g) * RULE.quarter, ok = m.map((b) => side * Math.log(b.vw / p0) >= line - 1e-12), prev = (i: number) => (i > 0 ? m[i - 1].x : before);
  let i = m.length; while (i > 0 && ok[i - 1]) i--;
  let j = 0; while (j + RULE.hold <= m.length && !(ok[j] && ok[j + 1] && ok[j + 2])) j++;
  const f = j + RULE.hold <= m.length;
  return { last: i < m.length ? m[i].x : NONE, beforeLast: i < m.length ? prev(i) : NONE, first: f ? m[j].x : NONE, beforeFirst: f ? prev(j) : NONE };
}
/** The first minute at which the last five minutes' money is ten times the usual. */
export function burstAt(hour: readonly M[], m: readonly M[], from: number): number {
  const usual = hour.reduce((s, b) => s + b.usd, 0) / (RULE.hour / RULE.burstOver), line = Math.max(RULE.burstLeast, RULE.burstTimes * usual), q = m.filter((b) => b.x >= from + RULE.auction);
  for (let i = 0; i < q.length; i++) { let s = 0; for (let k = i; k >= 0 && q[k].x > q[i].x - RULE.burstOver; k--) s += q[k].usd; if (s >= line) return q[i].x; }
  return NONE;
}

/** One stock-day. `spy` are SPY's minutes of the same window. */
export function numbersOf(bars: readonly Bar[], spy: readonly M[], from: string, to: string, papers: Papers): number[] {
  const out = new Array<number>(COLS.length).fill(NONE), put = (k: string, v: number) => { out[at[k]] = v; }, px = closeX(from) - 1440, zc = closeX(to);
  const all = minutesOf(bars, from, to), hour = all.filter((b) => b.x < px), m = all.filter((b) => b.x >= px), day = m.filter((b) => b.x >= RULE.open);
  const no = (s: number) => { put("status", s); return out; };
  if (!all.length) return no(STATUS.noBars);
  if (!hour.length) return no(STATUS.noPriceBefore);
  if (!day.length) return no(STATUS.noTradeThatDay);
  const p0 = hour[hour.length - 1].c, last = day[day.length - 1], g = Math.log(last.c / p0), rel = (v: number) => bp(Math.log(v / p0)), range = (b: M) => bp((b.h - b.l) / b.vw);
  const paid = m.filter((b) => b.x >= px + RULE.auction), money = paid.reduce((s, b) => s + b.usd, 0), by = (T: number) => { const b = lastBy(m, T); return b ? rel(b.c) : 0; }, share = (T: number) => (money > 0 ? int((10_000 * paid.reduce((s, b) => s + (b.x < T ? b.usd : 0), 0)) / money) : NONE);
  const spyLast = spy.length ? spy[spy.length - 1].c : Number.NaN, toClose = (x: number) => { const b = lastBy(spy, x + 1); return b ? bp(Math.log(spyLast / b.vw)) : NONE; };
  put("status", STATUS.ok); put("g", bp(g)); put("outRange", range(last)); put("outX", last.x); put("money", money > 0 ? int(1000 * Math.log(money)) : NONE);
  put("evening", m.filter((b) => b.x < 0).length); put("early", m.filter((b) => b.x >= 0 && b.x < RULE.open).length); put("regular", day.length); put("openX", day[0].x); put("prevX", hour[hour.length - 1].x);
  // "open" is the stock's own first trade, which can come late
  const T: Record<string, number> = { "20:00": px + RULE.evening, "7:00": 420, "8:00": 480, "9:30": RULE.open, open: day[0].x, "+1": RULE.open + 1, "+5": RULE.open + 5, "+15": RULE.open + 15, "+30": RULE.open + 30, "+60": RULE.open + 60, "12:00": 720 };
  for (const k of CLOCKS) { put(`g@${k}`, k === "open" ? rel(day[0].o) : by(T[k])); put(`money@${k}`, k === "open" ? share(RULE.open) : share(T[k])); }
  for (const k of ENTRIES) { const b = entryAt(m, T[k], zc); if (b) { put(`in@${k}`, rel(b.vw)); put(`inX@${k}`, b.x); put(`inRange@${k}`, range(b)); put(`spy@${k}`, toClose(b.x)); } }
  const w = began(m, p0, g, hour[hour.length - 1].x);
  put("lastStart", w.last); put("beforeLast", w.beforeLast); put("firstHold", w.first); put("beforeFirst", w.beforeFirst); put("burst", burstAt(hour, m, px));
  for (const p of KINDS) {
    const ms = papers[p], x = ms == null ? null : xOf(ms, from, to);
    if (x === null || x < px || x >= zc) continue;
    put(`${p}X`, x); put(`${p}Before`, by(x));
    for (const k of AFTER_PAPER) { const t = (x === 0 ? RULE.start : x) + k; if (t >= zc) continue; put(`${p}G+${k}`, by(t)); const b = entryAt(m, t, zc); if (b) { put(`${p}In+${k}`, rel(b.vw)); put(`${p}InX+${k}`, b.x); put(`${p}InRange+${k}`, range(b)); put(`${p}Spy+${k}`, toClose(b.x)); } }
  }
  return out;
}
/** Too thin to say when a move began. */
export const tooThin = (regular: number, to: string): boolean => regular < (closeX(to) < 960 ? RULE.thinHalf : RULE.thin);

// ---------------------------------------------------------------- the form they are kept in: column after column, two bytes a number
export function pack(rows: readonly number[][]): Buffer {
  const b = Buffer.alloc(rows.length * COLS.length * 2);
  COLS.forEach((_, c) => rows.forEach((r, i) => b.writeInt16LE(r[c], (c * rows.length + i) * 2)));
  return deflateRawSync(b, { level: 9 });
}
export function unpack(body: Uint8Array, n: number): number[][] {
  const b = inflateRawSync(body);
  if (b.length !== n * COLS.length * 2) throw new Error("a pack of another version");
  return Array.from({ length: n }, (_, i) => COLS.map((_c, c) => b.readInt16LE((c * n + i) * 2)));
}
