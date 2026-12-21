// sentiment4 stage e: the forward event study (register 2026-12-14-sentiment4-event-study). Pure parts: which stored
// news items are events, which session each belongs to, and how a graded event set is tallied.
import { isSession, nextSession, previousSession, sessionCloseMs } from "../nyse-calendar.ts";

export const EVENTS_KIND = "sentiment4-events";
export const EVENT_RULE = Object.freeze({ firstDay: "2026-12-15", kinds: ["rating", "guidance", "legal", "fda", "contract"] as const, gapSessions: 5, horizons: [1, 5, 20] as const, cost: 0.002, minEvents: 50, minSessions: 30, passT: 2.4, judgeOn: "2027-06-30", eventsBy: "2027-05-31" });
export type EventKindS4 = (typeof EVENT_RULE.kinds)[number];
export type Band = "small" | "mid" | "large";
/** [ticker, kind, firstFetched ISO, stance +1/-1/0, band, news id] */
export type EventRow = [string, EventKindS4, string, 1 | -1 | 0, Band, string];
export type EventDay = { day: string; writtenAt: string; version: 1; events: EventRow[] };
/** car[h] by event index (null when a close is missing). */
export type EventOutcome = { gradedAt: string; car: Record<string, Array<number | null>> };

export const bandOf = (capMillions: number | null | undefined): Band | null => (capMillions == null || !(capMillions > 0) ? null : capMillions < 10_000 ? "small" : capMillions < 100_000 ? "mid" : "large");

/**
 * The session an item belongs to: the first session whose close is after the first fetch, the real NYSE close
 * (16:00 New York with daylight saving, 13:00 on a half day; amendment 2026-12-21-formulas1-sentiment4-session-close).
 * Until 2026-12-21 this used 21:00 UTC every day, which put half-day afternoons and summer 16:00-17:00 New York items
 * on a session that had already closed.
 */
export function eventSession(fetchedIso: string): string {
  const t = Date.parse(fetchedIso);
  // The UTC day is the New York day or the one after it, so the session is this day's or a later one.
  let d = new Date(t).toISOString().slice(0, 10);
  if (!isSession(d)) d = previousSession(d);
  for (let i = 0; i < 10 && t >= (sessionCloseMs(d) as number); i++) d = nextSession(d);
  return d;
}

/** The collector's window for session `day`: from the previous session's close to its own (ISO). */
export function eventWindow(day: string): { from: string; to: string } {
  return { from: new Date(sessionCloseMs(previousSession(day)) as number).toISOString(), to: new Date(sessionCloseMs(day) as number).toISOString() };
}

export type Candidate = { id: string; title: string; fetched: string; ticker: string; kinds: string[]; stance: "positive" | "negative" | "neutral"; cap: number | null };

/**
 * Events for one session from the candidates whose event session is `day`, dropping a (ticker, kind) already seen in
 * the `recent` keys (events written for the previous 5 sessions). Earliest fetch wins within the session.
 */
export function pickEvents(day: string, cands: readonly Candidate[], recent: ReadonlySet<string>): EventRow[] {
  const seen = new Set(recent);
  const out: EventRow[] = [];
  for (const c of [...cands].sort((a, b) => a.fetched.localeCompare(b.fetched) || a.id.localeCompare(b.id))) {
    if (eventSession(c.fetched) !== day) continue;
    const band = bandOf(c.cap);
    if (!band) continue;
    for (const k of EVENT_RULE.kinds) {
      if (!c.kinds.includes(k)) continue;
      const key = `${c.ticker}|${k}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([c.ticker, k, c.fetched, c.stance === "positive" ? 1 : c.stance === "negative" ? -1 : 0, band, c.id]);
    }
  }
  return out;
}

export const sessionsFrom = (day: string, n: number) => {
  let d = day;
  for (let i = 0; i < Math.abs(n); i++) d = n > 0 ? nextSession(d) : previousSession(d);
  return d;
};

/** CAR for every event of a day: (stock / stock at the close before the event session) minus the same for SPY. */
export function gradeEvents(rec: EventDay, closes: Map<string, Map<string, number>>, gradedAt: string): EventOutcome {
  const base = sessionsFrom(rec.day, -1);
  const car: Record<string, Array<number | null>> = {};
  for (const h of EVENT_RULE.horizons) {
    const end = sessionsFrom(rec.day, h - 1);
    const spy = closes.get("SPY");
    const b = spy?.get(base);
    const e = spy?.get(end);
    car[h] = rec.events.map(([t]) => {
      const s0 = closes.get(t)?.get(base);
      const s1 = closes.get(t)?.get(end);
      return s0 && s1 && b && e ? Math.round((s1 / s0 - e / b) * 100_000) / 100_000 : null;
    });
  }
  return { gradedAt, car };
}

export type EventCell = { id: string; events: number; sessions: number; meanNet: number | null; t: number | null; unsignedNeutral: number | null; verdict: "too few to tell" | "passes" | "does not pass" };

/** One cell: events filtered by `keep`, at horizon h; signed by stance, net of cost; t over session means. */
export function eventCell(id: string, days: ReadonlyArray<{ rec: EventDay; out: EventOutcome | null }>, h: 1 | 5 | 20, keep: (e: EventRow) => boolean): EventCell {
  const perSession: number[] = [];
  const neutral: number[] = [];
  let n = 0;
  for (const d of days) {
    if (!d.out) continue;
    const cars = d.out.car[h] ?? [];
    const xs: number[] = [];
    d.rec.events.forEach((e, i) => {
      const c = cars[i];
      if (c == null || !keep(e)) return;
      if (e[3] === 0) return void neutral.push(c);
      xs.push(e[3] * c - EVENT_RULE.cost);
    });
    if (xs.length) {
      n += xs.length;
      perSession.push(xs.reduce((a, b) => a + b, 0) / xs.length);
    }
  }
  const m = perSession.length ? perSession.reduce((a, b) => a + b, 0) / perSession.length : null;
  let t: number | null = null;
  if (perSession.length >= 3 && m != null) {
    const sd = Math.sqrt(perSession.reduce((a, x) => a + (x - m) ** 2, 0) / (perSession.length - 1));
    t = sd > 0 ? Math.round((m / sd) * Math.sqrt(perSession.length) * 100) / 100 : null;
  }
  const verdict: EventCell["verdict"] = n < EVENT_RULE.minEvents || perSession.length < EVENT_RULE.minSessions ? "too few to tell" : m != null && m > 0 && t != null && t >= EVENT_RULE.passT ? "passes" : "does not pass";
  const r5 = (x: number | null) => (x == null ? null : Math.round(x * 100_000) / 100_000);
  return { id, events: n, sessions: perSession.length, meanNet: r5(m), t, unsignedNeutral: r5(neutral.length ? neutral.reduce((a, b) => a + b, 0) / neutral.length : null), verdict };
}

/** Every registered cell: PRIMARY (all kinds, 5 sessions), kind x horizon, band at 5 sessions. */
export function eventTally(days: ReadonlyArray<{ rec: EventDay; out: EventOutcome | null }>): EventCell[] {
  const cells = [eventCell("PRIMARY all kinds 5", days, 5, () => true)];
  for (const k of EVENT_RULE.kinds) for (const h of EVENT_RULE.horizons) cells.push(eventCell(`${k} ${h}`, days, h, (e) => e[1] === k));
  for (const b of ["small", "mid", "large"] as const) cells.push(eventCell(`${b} 5`, days, 5, (e) => e[4] === b));
  return cells;
}
