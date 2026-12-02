// The source watch: turns the connection check and the collectors' own refusal records into a short list of what
// needs a person. Pure; the reading and storing is in source-watch.server.ts. A source is an ALARM when it has been
// not answering or refusing for a day or more, or when a collector has held itself off a source for a day or more.
// Anything newer, and any key not set, is listed as WATCH and raises no alarm.
import type { ConnReport, ConnState } from "./connections.ts";

export type SourceHistory = Record<string, { name: string; state: ConnState; since: string; lastOk: string | null }>;
export const ALARM_HOURS = 24;
/** A hold a collector never lifts by itself is lifted here after this long, so the source gets one more try a week. */
export const RETRY_DAYS = 7;
const HOUR = 3600_000;

const group = (s: ConnState) => (s === "ok" ? "ok" : s === "down" || s === "refusing" || s === "cooling off" ? "trouble" : s);

/** Carries each source's "since" forward while it stays in the same kind of state, and remembers when it last answered. */
export function updateHistory(prev: SourceHistory, report: ConnReport): SourceHistory {
  const next: SourceHistory = {};
  for (const r of report.results) {
    const was = prev[r.id];
    const same = was && group(was.state) === group(r.state);
    next[r.id] = { name: r.name, state: r.state, since: same ? was.since : r.at, lastOk: r.state === "ok" ? r.at : was?.lastOk ?? null };
  }
  return next;
}

/** The collectors' own refusal records in the kv table. "day": the collector tries again a day later by itself. "manual": it never does. */
export const PAUSE_KEYS: Record<string, { source: string; rule: "day" | "manual" }> = {
  "short-interest-pause": { source: "FINRA short interest", rule: "manual" },
  "analyst-insider-refusal": { source: "Nasdaq analyst forecasts, insider trades and analysts' targets", rule: "manual" },
  "cheap-growth-refusal": { source: "Nasdaq company figures (Under $10 business notes)", rule: "manual" },
  "cheap-refusal": { source: "The Under $10 price reader", rule: "day" },
  "sec-pause": { source: "SEC company filings", rule: "day" },
  "options-alpaca-pause": { source: "Alpaca option chains", rule: "day" },
  "options-refusals": { source: "Option chain readers (Cboe, OCC)", rule: "day" },
  "picks-refusal": { source: "Yahoo prices for the Picks page", rule: "day" },
  "model-portfolio-refusal": { source: "Yahoo prices for the model portfolio", rule: "day" },
  "exploder-forward-refusal": { source: "Yahoo prices for the sharp-rise record", rule: "day" },
  "price-target-refusal": { source: "Yahoo prices for the price target", rule: "day" },
  "weather-forward-refusals": { source: "Weather forecast readers", rule: "day" },
  "exchange-refusals": { source: "Kalshi and Polymarket readers", rule: "day" },
};

/** The newest time found anywhere in a stored record (ISO strings, or epoch milliseconds under a time-like name). */
export function newestTime(value: unknown, depth = 0): number | null {
  if (depth > 4 || value == null) return null;
  if (typeof value === "string") {
    const t = /^\d{4}-\d{2}-\d{2}T/.test(value) ? Date.parse(value) : NaN;
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value === "number") return value > 1.5e12 && value < 4e12 ? value : null;
  if (typeof value !== "object") return null;
  let best: number | null = null;
  for (const v of Array.isArray(value) ? value : Object.values(value as Record<string, unknown>)) {
    const t = newestTime(v, depth + 1);
    if (t != null && (best == null || t > best)) best = t;
  }
  return best;
}

export type Pause = { key: string; source: string; rule: "day" | "manual"; at: string; hours: number; active: boolean; retry: boolean };

/** Which stored refusal records are holding a source off now, and which are old enough to lift for one more try. */
export function readPauses(rows: Array<{ key: string; value: unknown; at: string | null }>, now: number): Pause[] {
  const out: Pause[] = [];
  for (const row of rows) {
    const def = PAUSE_KEYS[row.key];
    if (!def) continue;
    const empty = row.value == null || (typeof row.value === "object" && Object.keys(row.value as object).length === 0);
    if (empty) continue;
    const t = newestTime(row.value) ?? (row.at ? Date.parse(row.at) : NaN);
    if (!Number.isFinite(t)) continue;
    const hours = (now - t) / HOUR;
    const active = def.rule === "manual" ? true : hours < 24;
    out.push({ key: row.key, source: def.source, rule: def.rule, at: new Date(t).toISOString(), hours, active, retry: def.rule === "manual" && hours >= RETRY_DAYS * 24 });
  }
  return out;
}

export type WatchItem = { id: string; name: string; text: string };
export type SourceWatch = { at: string; ok: boolean; counts: { total: number; ok: number; trouble: number; needsKey: number; notProbed: number }; alarms: WatchItem[]; watch: WatchItem[]; lifted: string[] };

const span = (hours: number) => (hours < 1 ? "under an hour" : hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`);
const WORD: Partial<Record<ConnState, string>> = { down: "has not answered", refusing: "has refused requests", "cooling off": "has been left alone after a refusal" };

/** What a reader last stored, for sources the connection check does not probe. `hours` null: nothing stored yet. */
export type Stored = { id: string; name: string; hours: number | null; limitHours: number };

export function judgeSources(history: SourceHistory, pauses: Pause[], now: number, lifted: string[] = [], stored: Stored[] = []): SourceWatch {
  const alarms: WatchItem[] = [], watch: WatchItem[] = [];
  const counts = { total: 0, ok: 0, trouble: 0, needsKey: 0, notProbed: 0 };
  for (const [id, h] of Object.entries(history)) {
    counts.total++;
    const g = group(h.state);
    if (g === "ok") counts.ok++;
    else if (g === "needs key") {
      counts.needsKey++;
      watch.push({ id, name: h.name, text: `${h.name} is waiting for a key to be set on the host.` });
    } else if (g === "trouble") {
      counts.trouble++;
      const hours = (now - Date.parse(h.since)) / HOUR;
      const last = h.lastOk ? `It last answered ${h.lastOk.slice(0, 16).replace("T", " ")} UTC.` : "It has not answered since this watch began.";
      const text = `${h.name} ${WORD[h.state] ?? "is in trouble"} for ${span(hours)}. ${last}`;
      (hours >= ALARM_HOURS ? alarms : watch).push({ id, name: h.name, text });
    } else counts.notProbed++;
  }
  for (const p of pauses) {
    if (!p.active) continue;
    const text = p.rule === "manual"
      ? `${p.source}: the reader stopped itself after a refusal ${span(p.hours)} ago and does not start again by itself. It is given one more try ${RETRY_DAYS} days after the refusal.`
      : `${p.source}: the reader stopped itself after a refusal ${span(p.hours)} ago and tries again a day after it.`;
    (p.rule === "manual" && p.hours >= ALARM_HOURS ? alarms : watch).push({ id: p.key, name: p.source, text });
  }
  for (const s of stored) {
    if (s.hours == null) watch.push({ id: `stored-${s.id}`, name: s.name, text: `${s.name}: nothing has been stored yet.` });
    else if (s.hours > s.limitHours) alarms.push({ id: `stored-${s.id}`, name: s.name, text: `${s.name}: nothing new has been stored for ${span(s.hours)} (it should be no more than ${span(s.limitHours)}).` });
  }
  return { at: new Date(now).toISOString(), ok: alarms.length === 0, counts, alarms, watch, lifted };
}
