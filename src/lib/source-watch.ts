// The source watch: turns the connection check and the collectors' own refusal records into a short list of what
// needs a person. Pure; the reading and storing is in source-watch.server.ts. A source is an ALARM when it has been
// not answering or refusing for a day or more, when it has been in trouble on at least half of its checks over the
// last day (a source that keeps flapping), when a collector has held itself off a source for a day or more and will
// not start again by itself, or when a reader that pauses itself for a day has done so on 3 of the last 5 days.
// Anything newer, and any key not set, is listed as WATCH and raises no alarm.
import { gatedHost, gateWords, OWNER_PAUSE_WORDS } from "./ingest/refused-hosts.ts";
import { heldWords, nasdaqHeldPause, NASDAQ_HOST } from "./audit17/nasdaq-held.ts";
import { CONNECTIONS, type ConnReport, type ConnState } from "./connections.ts";

export type SourceHistoryEntry = {
  name: string;
  state: ConnState;
  /** When the current run of probed results of one kind (answering, or in trouble) began. */
  since: string;
  lastOk: string | null;
  /** The state of the last check that actually probed the source. "not probed" and "needs key" never replace it. */
  probed?: ConnState;
  /** Probed checks in the last day, as [time, 1 in trouble / 0 answering]; kept only while one of them is trouble. */
  recent?: Array<[string, 0 | 1]>;
};
export type SourceHistory = Record<string, SourceHistoryEntry>;
export const ALARM_HOURS = 24;
/** A hold a collector never lifts by itself is lifted here after this long, so the source gets one more try a week. */
export const RETRY_DAYS = 7;
/** A flapping source: at least this many probed checks over at least FLAP_SPAN_HOURS, at least FLAP_SHARE in trouble. */
export const FLAP_MIN_CHECKS = 8;
export const FLAP_SPAN_HOURS = 20;
export const FLAP_SHARE = 0.5;
/** This many answering checks in a row, newest first, end a flapping alarm (jobs1). */
export const FLAP_RECOVERED = 3;
/** A day-rule pause set again on this many of the last RECUR_DAYS days needs a person. */
export const RECUR_TIMES = 3;
export const RECUR_DAYS = 5;
const HOUR = 3600_000;

type Group = "ok" | "trouble" | "needs key" | "not probed";
const group = (s: ConnState): Group => (s === "ok" ? "ok" : s === "down" || s === "refusing" || s === "cooling off" ? "trouble" : s);
/** Results that say nothing about whether the source answers: no request was sent. */
const unprobed = (g: Group) => g === "not probed" || g === "needs key";

/**
 * Carries each source's "since" forward while it stays in the same kind of state, and remembers when it last answered.
 * A check that sent no request ("not probed": the Kalshi queue was busy; "needs key") neither starts nor ends a spell,
 * so a source that is down, then skipped once, then down again keeps its first "since".
 */
export function updateHistory(prev: SourceHistory, report: ConnReport): SourceHistory {
  const next: SourceHistory = {};
  for (const r of report.results) {
    const was = prev[r.id];
    const g = group(r.state);
    if (unprobed(g)) {
      next[r.id] = was ? { ...was, name: r.name, state: r.state } : { name: r.name, state: r.state, since: r.at, lastOk: null };
      continue;
    }
    const before = was ? group(was.probed ?? was.state) : null;
    const same = before === g;
    const recent = addRecent(was?.recent, r.at, g === "trouble" ? 1 : 0);
    next[r.id] = { name: r.name, state: r.state, since: same && was ? was.since : r.at, lastOk: r.state === "ok" ? r.at : was?.lastOk ?? null, probed: r.state, ...(recent ? { recent } : {}) };
  }
  return next;
}

/** Adds one probed check to the last day's list; a reused result (same time) is not counted twice. */
function addRecent(list: SourceHistoryEntry["recent"], at: string, trouble: 0 | 1): SourceHistoryEntry["recent"] {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return list;
  const kept = (Array.isArray(list) ? list : []).filter(([x]) => {
    const tx = Date.parse(x);
    return Number.isFinite(tx) && t - tx < ALARM_HOURS * HOUR && tx !== t;
  });
  const out: Array<[string, 0 | 1]> = [...kept, [at, trouble]];
  // An all-answering day cannot raise an alarm, so nothing is kept for it.
  return out.some(([, x]) => x === 1) ? out : undefined;
}

/** How a source has done over the last day of probed checks: null when there are too few, or too short a span, to say. */
export function flapping(h: SourceHistoryEntry, now: number): { checks: number; trouble: number } | null {
  const rows = (h.recent ?? []).map(([at, x]) => [Date.parse(at), x] as const).filter(([t]) => Number.isFinite(t) && now - t < ALARM_HOURS * HOUR && t <= now);
  if (rows.length < FLAP_MIN_CHECKS) return null;
  const oldest = Math.min(...rows.map(([t]) => t));
  if (now - oldest < FLAP_SPAN_HOURS * HOUR) return null;
  // jobs1 (2026-12-20): a source whose newest FLAP_RECOVERED checks all answered is mended, not flapping. VoteHub moved
  // host on 12-19 (the old one answered 410) and stayed an alarm for a further day on the checks before the move.
  const newest = [...rows].sort((a, b) => b[0] - a[0]).slice(0, FLAP_RECOVERED);
  if (newest.length === FLAP_RECOVERED && newest.every(([, x]) => x === 0)) return null;
  const trouble = rows.filter(([, x]) => x === 1).length;
  return trouble / rows.length >= FLAP_SHARE ? { checks: rows.length, trouble } : null;
}

/**
 * The collectors' own refusal records in the kv table. "day": the collector tries again a day later by itself.
 * "manual": it never does. `connections` names the CONNECTIONS ids on the hosts the reader is held off, so a source can
 * be shown as answering the check while a reader of it is paused. `field`: only that part of the stored value is the
 * pause (the halts reader keeps its pause inside its wider state record). A record may also carry its own `rule` and
 * `until`; when it does, those win over this table.
 */
/**
 * Refusals the site has accepted for good: these hosts refuse this deployment, and the house rule is never to retry a
 * refusal through another client or host. They are listed on the watch (amber) with the reason, never as alarms, so a
 * permanent and known "no" does not keep the daily check red and hide new problems. Connection ids, then hosts.
 */
export const ACCEPTED_REFUSALS: Record<string, string> = {
  "fred-csv": "FRED's public files have not answered this deployment since the watch began; the site reads the same series from other sources.",
  "tennis-abstract": "Tennis Abstract refuses this deployment; tennis Elo is shown as unavailable.",
  "cboe-csv": "Cboe's file host refused this site before, and answers the readers it already had, which the owner keeps (2026-12-29). A new refusal stops them; option chains come from other readers.",
  // Feeds round 2 (2026-12-08): three hosts that refuse this deployment, accepted for good and no longer asked.
  "aaa-gas": "AAA's gas price page has refused this deployment (403) since 2026-12-05; gas questions show EIA's weekly average instead, labelled as a different survey from the one they settle on.",
  globenewswire: "GlobeNewswire refused the news pipeline (403) on 2026-12-07; company releases still come from PR Newswire and the regulators' feeds.",
  "ftc-rss": "ftc.gov answers every automated request, its robots.txt included, with a blank 'Page Not Found' (since 2026-12-07); its documented feed address is unchanged, so there is no new feed to move to. FTC rules still reach the site through the Federal Register.",
};
export const ACCEPTED_REFUSED_HOSTS: ReadonlySet<string> = new Set(["cdn.cboe.com", "fred.stlouisfed.org", "tennisabstract.com", "gasprices.aaa.com", "www.globenewswire.com", "www.ftc.gov"]);

/** A host-keyed refusal record without the hosts whose refusal is accepted for good. Other values pass through. */
export function withoutAcceptedHosts(value: unknown): unknown {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return value;
  const keys = Object.keys(value as object);
  if (!keys.some((k) => ACCEPTED_REFUSED_HOSTS.has(k))) return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([k]) => !ACCEPTED_REFUSED_HOSTS.has(k)));
}

/**
 * `hosts`: a host-keyed record counts only its keys that match (the exchanges' shared refusal record once picked up
 * every host any reader on the same server had been refused by, feeds round 2 2026-12-08). `untilDays`: a hold
 * with no end of its own ends this many days after it began (the reader keeps the same rule), so a weekly retry is
 * shown as "starts again by itself", not as a hold that needs a person.
 */
export type PauseDef = { source: string; rule: "day" | "manual"; connections: string[]; field?: string; hosts?: RegExp; untilDays?: number; /** e2e12: a hold the owner decided to keep: never lifted for one more try, listed with these words, not an alarm. */ held?: string; /** dataaudit8 H2: a feed list read host by host: a hold on some of its hosts is a by-design wait for this watch's one more try (RETRY_DAYS), watched with that day, not an alarm. */ waitsForRetry?: true };
export const PAUSE_KEYS: Record<string, PauseDef> = {
  "short-interest-pause": { source: "FINRA short interest", rule: "manual", connections: ["finra-short-interest"] },
  "analyst-insider-refusal": { source: "Nasdaq analyst forecasts, insider trades and analysts' targets", rule: "manual", connections: ["nasdaq", "nasdaq-analyst-insider"] },
  "cheap-growth-refusal": { source: "Nasdaq company figures (Under $10 business notes)", rule: "manual", connections: ["nasdaq", "nasdaq-analyst-insider"] },
  "catalysts-refusal": { source: "Nasdaq upcoming catalysts (earnings dates, dividends, splits, IPOs)", rule: "manual", connections: ["nasdaq", "nasdaq-analyst-insider"] },
  "options-flow-nasdaq-refusal": { source: "Nasdaq option chains (big and unusual calls)", rule: "manual", connections: ["nasdaq", "nasdaq-option-chain"] },
  "cheap-refusal": { source: "The Under $10 price reader", rule: "day", connections: ["yahoo-chart"] },
  "sec-pause": { source: "SEC company filings", rule: "day", connections: ["sec-data", "sec-efts"] },
  "options-alpaca-pause": { source: "Alpaca option chains", rule: "day", connections: ["alpaca-options"] },
  // Both readers write the refused host down and never ask it again until a person clears the key
  // (options-activity.server.ts, weather-forward.server.ts), so they are manual, not day.
  "options-refusals": { source: "Option chain readers (Cboe, OCC)", rule: "manual", connections: ["occ", "cboe-csv", "yahoo-chart"] },
  "picks-refusal": { source: "Yahoo prices for the Picks page", rule: "day", connections: ["yahoo-chart"] },
  "model-portfolio-refusal": { source: "Yahoo prices for the model portfolio", rule: "day", connections: ["yahoo-chart"] },
  "exploder-forward-refusal": { source: "Yahoo prices for the sharp-rise record", rule: "day", connections: ["yahoo-chart"] },
  "price-target-refusal": { source: "Yahoo prices for the price target", rule: "day", connections: ["yahoo-chart"] },
  "factor-tilt-refusal": { source: "Yahoo prices for the factor tilts (picker chips)", rule: "day", connections: ["yahoo-chart"] },
  "weather-forward-refusals": { source: "Weather forecast readers", rule: "manual", connections: ["nws", "open-meteo"] },
  // e2e12 (2026-12-27): the climate-report store (climate-days.server.ts) writes a refused host here and never asks it
  // again by itself. Unlisted until then, it held every station's reports off api.weather.gov from 2026-12-22 unseen.
  // weak47 (owner 2026-12-29: "i want nothing paused we need all data"): the store asks api.weather.gov again by itself
  // after a short wait (climate-days.server.ts), so this watch need not lift it; any other host in the record stays held.
  // The rain stations' month so far still adds ACIS's days (register 2026-12-27-e2e12-climate-store-acis-feed).
  "climate-days:refused": { source: "Weather Service climate reports (the weather desk's own store)", rule: "manual", connections: ["nws", "ncei", "acis"], held: "api.weather.gov is asked again by itself after a short wait (an hour, doubling to a day while it refuses), any other host only once a person clears it; the rain stations' month so far is filled from ACIS (the NOAA regional climate centers)" },
  // Only the exchanges' own hosts count: the record was also catching other hosts' refusals (see PauseDef.hosts).
  "exchange-refusals": { source: "Kalshi and Polymarket readers", rule: "day", connections: ["kalshi", "polymarket-gamma"], hosts: /(^|\.)(kalshi|polymarket)\.com$/i },
  "data-quality-refusals": { source: "Data-quality cross-checks (Yahoo, Coinbase, ECB, Alpaca)", rule: "day", connections: ["yahoo-chart", "coinbase", "ecb", "alpaca"] },
  "halts-state": { source: "Trading halts reader and the daily symbol files (Nasdaq Trader)", rule: "manual", connections: ["nasdaqtrader-halts"], field: "paused" },
  "squeeze-nyse-refusal": { source: "NYSE Reg SHO threshold lists (squeeze evidence)", rule: "day", connections: ["nyse-regsho"] },
  // The news pipeline (news-pipeline.server.ts): host-keyed; a refused host is never asked again until a person clears it.
  "news-sources-refusals": { source: "News pipeline feeds (press releases, regulators, markets and crypto news)", rule: "manual", waitsForRetry: true, connections: ["globenewswire", "prnewswire", "fda-rss", "ftc-rss", "doj-rss", "war-contracts", "nasa-rss", "federal-register", "ecb-press", "bis-press", "rba-media", "boj-news", "snb-press", "cfpb-news", "newswire-ca", "ema-medicines", "ukgov-regulators", "nasdaq-rss", "benzinga", "cnbc", "coindesk", "theblock", "decrypt"] },
  // The event cards' general-news feeds (bet-media/media.server.ts): host-keyed; a refused host is never asked again until a person clears it.
  "bet-news-refusals": { source: "Event-card news feeds (What the media is saying)", rule: "manual", waitsForRetry: true, connections: ["whitehouse-rss", "fed-press-rss", "speaker-rss", "cdc-newsroom-rss", "cftc-press-rss", "boe-news-rss", "yahoo-sports-rss", "globalvoices-rss", "pew-research-rss", "ballotpedia-news-rss", "emerson-polls-rss"] },
  // Crypto developer activity (crypto-dev.server.ts): host-keyed; a refused host is not asked again for a day.
  "crypto-dev-refusals": { source: "Crypto developer activity (GitHub and npm)", rule: "day", connections: ["github-api", "npm-downloads"] },
  // The Commodities supply-shock watch (supply-shock.server.ts): host-keyed; a refusal stops its Google News searches.
  // GovInfo (govinfo.server.ts): a refusal pauses the reader for a day and it starts again by itself.
  "govinfo-refusal": { source: "GovInfo (Federal Register, public laws)", rule: "day", connections: ["govinfo"] },
  // The one Google News reader's pause (outside/google-news.ts, weak48): it names its own end; a bot check has none.
  "google-news-state": { source: "Google News search", rule: "manual", connections: ["google-news"], field: "hold" },
  // The AAA gas reader (outside/gas-prices.ts): host-keyed; AAA's refusal is accepted for good (ACCEPTED_REFUSED_HOSTS).
  "aaa-gas-refusal": { source: "AAA gas price reader", rule: "manual", connections: ["aaa-gas"] },
};

/** The newest time found anywhere in a stored record (ISO strings, or epoch milliseconds under a time-like name). */
export function newestTime(value: unknown, depth = 0, skip: ReadonlySet<string> = new Set()): number | null {
  if (depth > 4 || value == null) return null;
  if (typeof value === "string") {
    const t = /^\d{4}-\d{2}-\d{2}T/.test(value) ? Date.parse(value) : NaN;
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value === "number") return value > 1.5e12 && value < 4e12 ? value : null;
  if (typeof value !== "object") return null;
  let best: number | null = null;
  const entries = Array.isArray(value) ? value.map((v) => ["", v] as const) : Object.entries(value as Record<string, unknown>);
  for (const [k, v] of entries) {
    if (skip.has(k)) continue;
    const t = newestTime(v, depth + 1, skip);
    if (t != null && (best == null || t > best)) best = t;
  }
  return best;
}

/** Fields that say when a pause ENDS, not when it began. */
const END_KEYS = new Set(["until", "retryAt"]);

/** The latest end time named anywhere in a record (an `until` or `retryAt` field), or null. */
function endTime(value: unknown, depth = 0): number | null {
  if (depth > 4 || value == null || typeof value !== "object") return null;
  let best: number | null = null;
  const entries = Array.isArray(value) ? value.map((v) => ["", v] as const) : Object.entries(value as Record<string, unknown>);
  for (const [k, v] of entries) {
    const t = END_KEYS.has(k) ? newestTime(v, depth + 1) : endTime(v, depth + 1);
    if (t != null && (best == null || t > best)) best = t;
  }
  return best;
}

/** When a pause began and when it ends (null: no end is named). The start never reads a future `until`. */
export function pauseTimes(value: unknown): { at: number | null; until: number | null } {
  return { at: newestTime(value, 0, END_KEYS), until: endTime(value) };
}

/** The hosts a per-host record names as its keys ("api.nasdaq.com": {...}); empty when its keys are not hosts. */
function hostKeys(value: unknown): string[] {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.keys(value).filter((k) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(k));
}

export type Pause = {
  key: string;
  source: string;
  rule: "day" | "manual";
  /** When the pause began (ISO). */
  at: string;
  /** When the record says it ends (ISO), or null. */
  until: string | null;
  /** Hours since it began, never negative. */
  hours: number;
  active: boolean;
  retry: boolean;
  /** CONNECTIONS ids held off by it. */
  connections: string[];
  /** The hosts a host-keyed record holds off (accepted refusals left out); empty when the record is not host-keyed. */
  hosts?: string[];
  /** Every host this pause holds off is on the refused-host gate (ingest/refused-hosts.ts): never lifted, never an alarm. */
  gated?: boolean;
  /** PauseDef.waitsForRetry, carried (dataaudit8 H2). */
  waitsForRetry?: boolean;
};

/**
 * Which stored refusal records are holding a source off now, and which are old enough to lift for one more try.
 * `hostOf` maps a connection id to its host, so a record keyed by host holds off only the connections on those hosts.
 */
export function readPauses(rows: Array<{ key: string; value: unknown; at: string | null }>, now: number, hostOf: (id: string) => string | undefined = () => undefined): Pause[] {
  const out: Pause[] = [];
  for (const row of rows) {
    const def = PAUSE_KEYS[row.key];
    if (!def) continue;
    const value = onlyHosts(withoutAcceptedHosts(def.field ? (row.value != null && typeof row.value === "object" ? (row.value as Record<string, unknown>)[def.field] : undefined) : row.value), def.hosts);
    const empty = value == null || value === false || (typeof value === "object" && Object.keys(value as object).length === 0);
    if (empty) continue;
    const own = value as { rule?: unknown };
    const rule = own && typeof own === "object" && (own.rule === "day" || own.rule === "manual") ? own.rule : def.rule;
    const times = pauseTimes(value);
    const start = times.at ?? (row.at ? Date.parse(row.at) : NaN);
    if (!Number.isFinite(start)) continue;
    if (times.until == null && def.untilDays != null) times.until = start + def.untilDays * 24 * HOUR;
    const hours = Math.max(0, (now - start) / HOUR);
    // A named end decides on its own: past it, the reader asks again by itself.
    const active = times.until != null ? times.until > now : rule === "manual" ? true : hours < 24;
    const hosts = hostKeys(value);
    const connections = hosts.length ? def.connections.filter((id) => { const h = hostOf(id); return h == null || hosts.includes(h); }) : def.connections;
    // A hold on a gated host is never lifted for "one more try": the gate would stop the request anyway, and a refused
    // host is not asked again until the owner clears it (feeds round 4).
    const heldHosts = hosts.length ? hosts : [...new Set(connections.map((id) => hostOf(id)).filter((h): h is string => !!h))];
    const gated = heldHosts.length > 0 && heldHosts.every((h) => gatedHost(h) != null);
    out.push({
      ...(gated ? { gated: true } : {}),
      ...(def.waitsForRetry && hosts.length ? { waitsForRetry: true } : {}),
      key: row.key,
      source: def.source,
      rule,
      at: new Date(start).toISOString(),
      until: times.until != null ? new Date(times.until).toISOString() : null,
      hours,
      active,
      retry: !gated && !def.held && rule === "manual" && times.until == null && hours >= RETRY_DAYS * 24,
      connections,
      hosts,
    });
  }
  return out;
}

/** A host-keyed record cut to the hosts a pause key counts (PauseDef.hosts). Other values pass through. */
export function onlyHosts(value: unknown, re: RegExp | undefined): unknown {
  if (!re || value == null || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([k]) => re.test(k)));
}

/** UTC dates on which each pause key was seen set (its start date), kept for two weeks: the recurring-pause alarm. */
export type PauseDays = Record<string, string[]>;

export function updatePauseDays(prev: PauseDays, pauses: Pause[], now: number): PauseDays {
  const cutoff = new Date(now - 14 * 24 * HOUR).toISOString().slice(0, 10);
  const next: PauseDays = {};
  for (const [k, days] of Object.entries(prev ?? {})) {
    const kept = (Array.isArray(days) ? days : []).filter((d) => typeof d === "string" && d >= cutoff);
    if (kept.length) next[k] = kept;
  }
  for (const p of pauses) {
    const day = p.at.slice(0, 10);
    if (day < cutoff) continue;
    const list = new Set(next[p.key] ?? []);
    list.add(day);
    next[p.key] = [...list].sort();
  }
  return next;
}

/** On how many of the last RECUR_DAYS UTC days (today included) a key was set. */
export function recurCount(days: string[] | undefined, now: number): number {
  const from = new Date(now - (RECUR_DAYS - 1) * 24 * HOUR).toISOString().slice(0, 10);
  return (days ?? []).filter((d) => d >= from).length;
}

export type WatchItem = { id: string; name: string; text: string };
export type WatchCounts = {
  total: number;
  /** Answering the check, with no reader of it paused. */
  ok: number;
  /** Answering the check, but a reader of the same host has paused itself. */
  pausedReader: number;
  trouble: number;
  needsKey: number;
  notProbed: number;
};
export type SourceWatch = { at: string; ok: boolean; counts: WatchCounts; alarms: WatchItem[]; watch: WatchItem[]; lifted: string[] };

const span = (hours: number) => (hours < 1 ? "under an hour" : hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`);
const utc = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
const WORD: Partial<Record<ConnState, string>> = { down: "has not answered", refusing: "has refused requests", "cooling off": "has been left alone after a refusal" };

/** What a reader last stored, for sources the connection check does not probe. `hours` null: nothing stored yet. */
export type Stored = { id: string; name: string; hours: number | null; limitHours: number; hosts?: string[] };

/** audit19: true when the connection's host is gated (ingest/refused-hosts.ts gatedHost): nothing is sent to it. */
export const gatedConnection = (id: string): boolean => {
  const host = CONNECTIONS.find((c) => c.id === id)?.host;
  return !!host && gatedHost(host) != null;
};

export function judgeSources(history: SourceHistory, pauses: Pause[], now: number, lifted: string[] = [], stored: Stored[] = [], pauseDays: PauseDays = {}): SourceWatch {
  const alarms: WatchItem[] = [], watch: WatchItem[] = [];
  const counts: WatchCounts = { total: 0, ok: 0, pausedReader: 0, trouble: 0, needsKey: 0, notProbed: 0 };
  const live = pauses.filter((p) => p.active);
  const heldBy = (id: string) => live.filter((p) => p.connections.includes(id));
  for (const [id, h] of Object.entries(history)) {
    counts.total++;
    const g = group(h.state);
    if (g === "ok") {
      if (heldBy(id).length) counts.pausedReader++;
      else counts.ok++;
    } else if (g === "needs key") {
      counts.needsKey++;
      watch.push({ id, name: h.name, text: `${h.name} is waiting for a key to be set on the host.` });
    } else if (g === "trouble") {
      counts.trouble++;
      const hours = Math.max(0, (now - Date.parse(h.since)) / HOUR);
      const last = h.lastOk ? `It last answered ${utc(h.lastOk)}.` : "It has not answered since this watch began.";
      const text = `${h.name} ${WORD[h.state] ?? "is in trouble"} for ${span(hours)}. ${last}`;
      const accepted = ACCEPTED_REFUSALS[id];
      if (accepted) watch.push({ id, name: h.name, text: `${text} Accepted, not an alarm: ${accepted}` });
      else (hours >= ALARM_HOURS ? alarms : watch).push({ id, name: h.name, text });
    } else counts.notProbed++;
    // Flapping: never a full day in one spell, yet in trouble on at least half of the last day's checks.
    // audit19: not for a connection whose host is gated (refused for good, or the owner's pause). The connection check
    // stops probing it ("not probed"), which keeps the last day's checks, so the trouble that led to the gate could
    // still raise a flapping alarm for up to a day after it (the EIA pause of 2026-12-24 had 5 days of refusals).
    if (!alarms.some((a) => a.id === id) && !ACCEPTED_REFUSALS[id] && !gatedConnection(id)) {
      const f = flapping(h, now);
      if (f) {
        const i = watch.findIndex((w) => w.id === id);
        if (i >= 0) watch.splice(i, 1);
        alarms.push({ id, name: h.name, text: `${h.name} was in trouble on ${f.trouble} of its ${f.checks} checks over the last day, without staying down for a whole day at a time.` });
      }
    }
  }
  for (const p of live) {
    const answering = p.connections.map((id) => history[id]).filter((h): h is SourceHistoryEntry => h != null && group(h.state) === "ok").map((h) => h.name);
    const also = answering.length ? ` The connection check still finds ${answering.join(" and ")} answering, so the stop is this reader's own.` : "";
    const times = recurCount(pauseDays[p.key], now);
    // A host-keyed record holds off only the hosts it names; the reader's other hosts keep being read.
    const who = p.hosts?.length ? ` (${p.hosts.join(", ")} only; its other hosts are still read)` : "";
    if (p.gated) {
      // Paused by us: the host refused this site and is on the gate, so nothing is sent to it. Amber, never an alarm.
      // dataaudit8 H1: retired by rule, a note, nothing for a person to do.
      // audit18: a pause whose hosts are all the owner's (EIA, 2026-12-24) is named as the owner's pause, not a refusal.
      // audit18 (owner 2026-12-24 "keep holding"): a Nasdaq hold reads held, as the Record and Catalysts tabs say.
      if (nasdaqHeldPause(p)) watch.push({ id: p.key, name: p.source, text: `${p.source}${who}: ${heldWords("", NASDAQ_HOST)} (owner 2026-12-24: keep holding). No request is made to it by any route until the owner clears it.` });
      else if ((p.hosts?.length ?? 0) > 0 && p.hosts!.every((h) => gatedHost(h)?.ownerPause)) watch.push({ id: p.key, name: p.source, text: `${p.source}${who}: ${OWNER_PAUSE_WORDS}. No request is made to ${p.hosts!.join(", ")} by any route until the owner lifts the pause.` });
      else watch.push({ id: p.key, name: p.source, text: `${p.source}${who}: retired by rule. The host refused this site ${span(p.hours)} ago and is on the refused list, so no request is made to it by any route.` });
      continue;
    }
    const held = PAUSE_KEYS[p.key]?.held;
    if (held) {
      watch.push({ id: p.key, name: p.source, text: `${p.source}${who}: stopped after a refusal ${span(p.hours)} ago, ${held}.${also}` });
      continue;
    }
    const base = p.until
      ? `${p.source}${who}: the reader stopped itself after a refusal ${span(p.hours)} ago and starts again by itself after ${utc(p.until)}.`
      : p.rule === "manual"
        ? `${p.source}${who}: the reader stopped itself after a refusal ${span(p.hours)} ago and does not start again by itself. It is given one more try ${RETRY_DAYS} days after the refusal.`
        : `${p.source}${who}: the reader stopped itself after a refusal ${span(p.hours)} ago and tries again a day after it.`;
    const recurring = p.rule === "day" && times >= RECUR_TIMES;
    const text = `${base}${recurring ? ` It has stopped itself on ${times} of the last ${RECUR_DAYS} days.` : ""}${also}`;
    // dataaudit8 H2: a hold on some hosts of a feed list (PauseDef.waitsForRetry) waits for its own retry, RETRY_DAYS
    // after the refusal, lifted by this watch: a by-design wait, watched with that day, not an alarm.
    const retryAt = Date.parse(p.at) + RETRY_DAYS * 24 * HOUR;
    const ownRetry = !!p.waitsForRetry && p.rule === "manual" && !p.until && (p.hosts?.length ?? 0) > 0 && Number.isFinite(retryAt);
    if (ownRetry) {
      watch.push({ id: p.key, name: p.source, text: `${p.source}${who}: held after a refusal ${span(p.hours)} ago; one more try on ${utc(new Date(retryAt).toISOString())}, ${RETRY_DAYS} days after the refusal, by itself.${also}` });
      continue;
    }
    const alarm = recurring || (p.rule === "manual" && !p.until && p.hours >= ALARM_HOURS);
    (alarm ? alarms : watch).push({ id: p.key, name: p.source, text });
  }
  for (const s of stored) {
    // Every host behind the store is on the refused-host gate: nothing is asked, so nothing new can be stored until the
    // owner clears it. A listed owner decision, never an alarm (as a pause on a gated host above).
    const gated = (s.hosts ?? []).length > 0 && (s.hosts ?? []).every((h) => gatedHost(h) != null);
    if (s.hours == null) watch.push({ id: `stored-${s.id}`, name: s.name, text: `${s.name}: nothing has been stored yet.` });
    else if (s.hours > s.limitHours && gated) watch.push({ id: `stored-${s.id}`, name: s.name, text: `${s.name}: nothing new has been stored for ${span(s.hours)}: its source (${(s.hosts ?? []).join(", ")}) ${gateWords(s.hosts ?? [], "refused this site and is on the refused list")}, so it is not asked until the owner clears it.` });
    else if (s.hours > s.limitHours) alarms.push({ id: `stored-${s.id}`, name: s.name, text: `${s.name}: nothing new has been stored for ${span(s.hours)} (it should be no more than ${span(s.limitHours)}).` });
  }
  return { at: new Date(now).toISOString(), ok: alarms.length === 0, counts, alarms, watch, lifted };
}

/** The counts sentence the Sources tab and the daily job show. Any missing figure reads "–". */
export function countsSentence(c: Partial<WatchCounts> | null | undefined): string {
  if (!c) return "";
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const s = (x: number | null) => (x == null ? "–" : String(x));
  const total = n(c.total), ok = n(c.ok), paused = n(c.pausedReader) ?? 0, trouble = n(c.trouble), key = n(c.needsKey), notProbed = n(c.notProbed);
  const probed = total != null && key != null && notProbed != null ? total - key - notProbed : null;
  const pausedPart = paused ? `, ${paused} answering but with a reader of it paused` : "";
  return `Of ${s(total)} sources: ${s(probed)} probed (${s(ok)} answering${pausedPart}, ${s(trouble)} not answering or refusing), ${s(notProbed)} not probed, ${s(key)} waiting for a key.`;
}

/**
 * The max-age rule for every kept-copy feed a tab shows (kv "feed:<name>", written by loadFeed when a tab opens or the
 * collector refreshes it): how many hours a stored copy may go without new figures before the daily check calls it
 * stale (amber). Sized from each source's own cadence with room for a weekend: fast market feeds 2 days, sources
 * refreshed every few hours 3 days, daily releases 4 days, weekly releases 10 days, monthly 40 days. Every feed key in
 * the code must have a rule here: feed-max-age.test.ts walks the source files and fails on one without.
 */
const H48 = 48, H72 = 72, D4 = 96, D10 = 240, D40 = 960;
export const FEED_MAX_AGE_HOURS: Record<string, number> = {
  // fast market feeds (minutes to an hour)
  "feed:bitfinex-margin": H48, "feed:bybit-positioning": H48, "feed:deribit-big-trades": H48, "feed:deribit-options-summary": H48, "feed:deribit-vol": H48,
  "feed:hf-trending": H48, "feed:hyperliquid-funding": H48, "feed:live-now-intraday": H48, "feed:coin-supply": H48, "feed:coin-deribit-funding7d": H48, "feed:polymarket-closed": H48, "feed:polymarket-big-trades": H48, "feed:kraken-futures": H48, "feed:mempool-network": H48,
  "feed:noaa-tides": H48, "feed:nws-afd": H48, "feed:nws-alerts": H48, "feed:okx-positioning": H48,
  "feed:polymarket-history": H48, "feed:sweep-paprika": H48, "feed:sweep-poly-politics": H48,
  "feed:sweep2-deribit-basis": H48, "feed:sweep2-okx-liq": H48,
  "feed:fed-path": H48, "feed:news-moves": H48, "feed:news-board": H48, "feed:politics-history": H48,
  // every few hours
  "feed:commod-curve": H72, "feed:commod-prices": H72, "feed:commod-sensitivity": H72, "feed:cpc-outlooks": H72, "feed:nhc-two": H72,
  "feed:sweep-kraken-oi": H72, "feed:sweep-okx-putcall": H72, "feed:sweep2-house-floor": H72, "feed:tftc-etf-flows": H72,
  "feed:sweep2-llama-defi": H72, "feed:sweep2-llama-stables": H72, "feed:openfda": H72,
  "feed:crypto-mood-fng": H48, "feed:crypto-mood-flows": H72, "feed:coin-drivers-fng": H72, "feed:coin-drivers-stables": H72, "feed:coin-drivers-macro": H72, "feed:coin-eth-supply": H72,
  "feed:macro-fin-curve": H72,
  // daily releases (weekends and holidays allowed)
  "feed:chicagofed": D4, "feed:commod-real-yields": D4, "feed:commod-season": D4, "feed:nyfed-swaps": D4,
  "feed:sweep-dts-taxes": D4, "feed:sweep3-fdic": D4, "feed:sweep-eia930": D4, "feed:sweep-regsho": D4, "feed:sweep-treasury-fx": D4,
  "feed:sweep2-interest": D4, "feed:sweep2-snow": D4, "feed:sweep2-trials": D4, "feed:catalysts5-trials": D4, "feed:sweep2-usaspending": D4,
  "feed:sweep2-tele": D4, "feed:sweep-bls-extras": D4, "feed:census-currentdata": D4,
  // Sources round 3 (2026-12-08): read every 6-24 h by the collector; CDC NHSN is weekly.
  "feed:deribit-oi-days": H48, "feed:bitfinex-oi-days": H48, "feed:nbm-text": H48, "feed:bls-dates-fred": H72,
  "feed:atlanta-mpt": H72, "feed:crates-io-days": H72, "feed:coingecko-community": H72, "feed:cdc-nhsn-resp": D10,
  "feed:econ-calendar": D4, "feed:listed-directory": D4, "feed:votehub-polls": H72, "feed:cfbd": D4, "feed:tmdb-films": D4, "feed:nass-crops": D10,
  "feed:macro-tsy-curve": D4, "feed:macro-rate-usd": D4, "feed:macro-rate-chf": D4, "feed:macro-rate-nok": D4, "feed:macro-rate-sek": D4, "feed:macro-rate-aud": D4,
  // weekly releases
  "feed:commod-cftc": D10, "feed:commod-eia-gas": D10, "feed:commod-eia-petroleum": D10, "feed:commod-petroleum-fred": D10, "feed:commod-eia-days": D10, "feed:eia-weekly": D10,
  "feed:sweep-cftc-mm": D10, "feed:sweep-cpc-nino": D10, "feed:sweep-h10": D10, "feed:sweep-nyfed-pd": D10,
  "feed:sweep-usdm": D10, "feed:sweep2-tff": D10, "feed:cdc-nwss": D10, "feed:finra-otc-weekly": D10,
  "feed:sweep-qbr": D10, "feed:epoch-models": D10, "feed:macro-cftc-tff": D10,
  // monthly releases
  "feed:commod-wasde": D40, "feed:sweep2-umich": D40,
  // Commodities round 2 (2026-12-07): World Bank Pink Sheet and FAO Food Price Index, each read once a month
  "feed:commod-pink": D40, "feed:commod-fao": D40,
  // USDA cash prices (2026-12-07): daily livestock reports read every 12 hours on weekdays; the Friday read stands over
  // a weekend, so four days
  "feed:commod-cash": D4,
  // Fed and money markets, and the factor returns (2026-12-07): New York Fed daily rates, Board weekly releases, the
  // Ken French library rebuilt monthly
  "feed:fed-nyfed-money": D4, "feed:fed-board-h41-h8": D10, "feed:french-factors": D40,
  // global macro, 2026-12-07: OECD and JODI refreshed daily at most (monthly data), PortWatch every 12 hours (weekly data)
  "feed:oecd-macro": D4, "feed:imf-portwatch": D4, "feed:jodi-oil": D4,
  // the picker chips' factor tilts, 2026-12-07: one cycle a day (collector step "factor tilts")
  "feed:factor-tilts": D4,
  // squeeze-v2 evidence (2026-12-07): threshold lists and 20 sessions of FINRA short-sale volume, read each session
  "feed:squeeze-threshold": D4, "feed:squeeze-shortvol": D4,
  // sentiment gauges (2026-12-07): Yahoo's Cboe indexes every 6 hours, the NY Fed SCE workbook daily (monthly data),
  // Mastodon tag counts every 12 hours a tag
  "feed:sentiment-vix": H72, "feed:sentiment-sce": D40, "feed:sentiment-mastodon": H72,
  // the news pipeline's four groups (2026-12-07): a group's row moves when any of its feeds read something
  "feed:news-press": H72, "feed:news-markets": H72, "feed:news-crypto": H48, "feed:news-regulator": D4,
  // the Commodities supply-shock watch (2026-12-07): moves on any run that read headlines (searches every 6 hours a topic)
  "feed:commod-shock-news": H48,
  // NFL role news (2026-12-07): moves on any run that read headlines (the CBS sitemap every 30 minutes)
  "feed:nfl-role-news": H48,
  // NFL injury section (2026-12-08): the newer of the usage table (read every 12 hours) and the reserve list (every 20
  // hours), so three days without either means both stopped
  "feed:nfl-injury": H72,
  // algo2: the learning engine's nightly run (written once a UTC night from 00:30Z while the switch is on).
  "feed:algo-engine": 36,
  // Sources round 4 (2026-12-09): each at a few times its read cadence; weekly and monthly files get their own span.
  "feed:s4-bdl-games": 72,
  "feed:s4-bdl-tier": 504,
  "feed:s4-synoptic-obs": 24,
  "feed:s4-cfbd-ref": 72,
  "feed:s4-gold-api": 24,
  "feed:s4-eia-retail": 192,
  "feed:s4-gistemp": 840,
  "feed:s4-era5-daily": 72,
  "feed:s4-funding-deribit": 48,
  "feed:s4-funding-hyperliquid": 48,
  "feed:s4-funding-kraken": 48,
  "feed:s4-nbm-nbp": 36,
  // sources2 (2026-12-14): Senate roll-call votes, read every 12 hours; three days without a read means it stopped
  "feed:s2-senate-votes": 72,
  // sources2 round 2 (2026-12-19): Coin Metrics on-chain figures, read once a day; three days without a read means it stopped
  "feed:s2-coinmetrics": 72,
  // House roll-call votes, walked every 6 hours; two days without a read means it stopped
  "feed:s2-house-votes": 48,
  "feed:s4-owm-forecast": 48,
  "feed:s4-weatherapi-forecast": 48,
  "feed:s4-vc-forecast": 48,
  "feed:s4-marketstack-eod": 96,
  // Unlock round (2026-12-09): a few times each read cadence. The three forecasts whose terms limit storage are
  // dropped after 24 hours by the job's purge, so their own limit here is only ever met by a live reader.
  "feed:s4-tomorrow-forecast": 48,
  "feed:s4-xweather-forecast": 48,
  "feed:s4-msf-games": 48,
  "feed:s4-msf-injuries": 72,
  "feed:s4-gridiron-players": 96,
  "feed:s4-massive-minutes": 96,
  "feed:s4-eodhd-eod": 96,
  "feed:s4-apininjas-nfl": 72,
  "feed:s4-thesportsdb-events": 96,
  // Sources round 5 (2026-12-20): a few times each read cadence (6 h, 3 h, 3 h, 2 h).
  "feed:s5-openfigi": 48,
  "feed:s5-firms": 24,
  "feed:s5-openaq": 24,
  "feed:s5-courtlistener": 24,
  // Free sources round 1 (2026-12-24): a few times each read cadence (12 h, 2 h, a day, 3 h).
  "feed:s1-cflmi": 72,
  "feed:s1-sleeper-trending": 24,
  "feed:s1-sleeper-players": 72,
  "feed:s1-rocketlaunch": 24,
  // Free sources round 2 (2026-12-25): MOS every 6 hours; a day and a half is four missed reads.
  "feed:s2-mos": 36,
  // bp5 (2026-12-26): the blend's station bulletin once a UTC day; two days is one missed read.
  "feed:bp5-nbm": 48,
  // algo6 (2026-12-28): rain and wind every six hours; a day is four missed reads.
  "feed:algo6-air": 24,
  // algo8 (2026-12-28): run times every two hours; a day is the rule's floor.
  "feed:algo8-runs": 24,
  // src21 (2026-12-28): BEA from FRED and Canada's rate from the BIS, every 12 hours; three days is five missed reads.
  "feed:bea-fred": H72, "feed:bis-canada": H72,
  // sent1 (2026-12-30): a day for posts, comments and speeches (the rule's floor).
  "feed:voices-mastodon": 24, "feed:voices-lemmy": 24, "feed:voices-speeches": 24, "feed:voices-writing": 48,
  // sent7 (2027-01-01): once a day; three days is three missed reads.
  "feed:managers-ec": H72,
  // src22 (2026-12-30): a day for the six-hourly station forecasts (the service keeps two days of files), three for the CFTC.
  "feed:src22-dwd-stations": 24, "feed:src22-cftc-history": H72,
  // etherscan1 (2026-12-20): gas and supply every 30 minutes, stablecoin mints every 3 hours (a day: the rule floor).
  "feed:s5-etherscan-chain": 24,
  "feed:s5-etherscan-stables": 24,
  // politicians' trades (2026-12-07): the House index is read daily but reports arrive in bursts, so three days; the
  // members and seats file daily, ten days before it is called stale
  "feed:congress-house-index": H72, "feed:congress-legislators": D10,
  // model sources (2026-12-07): World Bank and Our World in Data yearly figures read weekly; the SEC history collector
  // writes its heartbeat each run that reads companies (several a day), so four days means it has stopped
  "feed:model-worldbank": D40, "feed:model-owid": D40, "feed:sec-history": D4,
  // Other sports tab (2026-12-07): the NHL's schedule week with scores, read at most every 30 minutes; two days;
  // the empty off-season week is still stored, so a quiet week does not read as stale
  "feed:sports-nhl": H48,
  // crypto developer activity (2026-12-07): the collector reads a few repositories each run and every repository's
  // commit weeks every 3 days, so four days without anything new means it has stopped
  "feed:crypto-dev": D4,
  // GovInfo (2026-12-07): read every 2 hours on New York weekdays, so a weekend leaves it about 58 hours old
  "feed:govinfo": D4,
};

/** A feed key's max age in hours: its rule, or null when it has none (the test fails on that). */
export const feedMaxAgeHours = (key: string): number | null => FEED_MAX_AGE_HOURS[key] ?? null;
