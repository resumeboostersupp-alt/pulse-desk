// The "network" block of /api/health?detail=1 (apiaudit 2026-12-08): the stored request tally per outside host for
// the last hour and the last 24 hours, the cache hit rate, this instance's own counts since it started, and a quota
// line for each keyed source (api-quotas.ts) with a watch past 80% of a limit. Detail only; never part of "ok".

import { judgeQuotas, KEYED_SOURCES, type WindowCounts } from "./api-quotas.ts";
import { flushNetMeter, netMeter } from "./net-meter.ts";
import { OWNER_PAUSE_ON, OWNER_PAUSE_WORDS, OWNER_PAUSES } from "./ingest/refused-hosts.ts";

/**
 * audit18 (weak4 W4's carried item): the hosts the owner paused (ingest/refused-hosts.ts OWNER_PAUSES), named in the
 * network block whether or not they were asked in the window. weak4 read 0 requests to both EIA hosts after the pause
 * deployed, but "paused (owner 2026-12-24)" appeared nowhere in /api/health?detail=1: a paused host drops out of the
 * tally (nothing is sent), and the gate's own count (`gated`) is this instance's only. Pure.
 */
export function ownerPausedList(gated: ReadonlyMap<string, number>, on: boolean = OWNER_PAUSE_ON): Array<{ host: string; since: string; state: string; why: string; stoppedHere: number }> {
  if (!on) return [];
  return OWNER_PAUSES.map((p) => ({ host: p.host, since: p.since, state: OWNER_PAUSE_WORDS, why: p.why, stoppedHere: gated.get(p.host) ?? 0 }));
}
/** The network block's sentence for the paused hosts, or "". */
export function pausedSentence(paused: ReadonlyArray<{ host: string }>): string {
  return paused.length ? ` ${paused.map((p) => p.host).join(" and ")}: ${OWNER_PAUSE_WORDS}, not asked by any route until the owner lifts the pause (not a refusal, not a failure).` : "";
}

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

type Row = { host: string; win: "hour" | "day" | "month"; requests: number; refusals: number; failures: number; cache_hits: number; cache_misses: number };

/** One query: each host's sums over the last hour, the last 24 hours and the calendar month (UTC). */
export const TALLY_SQL = `
  select host, w.win, sum(requests)::int as requests, sum(refusals)::int as refusals, sum(failures)::int as failures,
         sum(cache_hits)::int as cache_hits, sum(cache_misses)::int as cache_misses
  from api_tally
  join (values ('hour', now() - interval '1 hour'), ('day', now() - interval '24 hours'), ('month', date_trunc('month', now() at time zone 'utc') at time zone 'utc')) as w(win, since)
    on api_tally.hour >= date_trunc('hour', w.since)
  where api_tally.hour >= least(now() - interval '24 hours', date_trunc('month', now() at time zone 'utc') at time zone 'utc') - interval '1 hour'
  group by host, w.win`;

/**
 * The tally is kept per clock hour, so "lastHour" cannot be the last 60 minutes: it is the clock hour now running plus
 * the whole one before it (60 to 120 minutes), and "lastDay" the same way is 24 to 25 hours. Said in the block's text
 * and in `windows` so a reader does not take 2 hours of requests for 1 (graderfix 2026-12-09).
 */
export const HOUR_WINDOW_NOTE = "\"lastHour\" is the clock hour now running plus the whole one before it (60 to 120 minutes); \"lastDay\" is 24 to 25 hours.";

const rate = (hits: number, misses: number) => (hits + misses > 0 ? Math.round((hits / (hits + misses)) * 1000) / 1000 : null);

export async function networkBlock(sql: Sql) {
  const meter = netMeter();
  await flushNetMeter(sql, meter);
  let rows: Row[] = [];
  let error: string | null = null;
  try {
    rows = (await sql.query(TALLY_SQL)) as unknown as Row[];
  } catch (e) {
    error = e instanceof Error ? e.message.slice(0, 160) : "the tally could not be read";
  }
  const counts: WindowCounts = { hour: {}, day: {}, month: {} };
  const hosts = new Map<string, { host: string; hour: Omit<Row, "host" | "win">; day: Omit<Row, "host" | "win"> }>();
  const empty = () => ({ requests: 0, refusals: 0, failures: 0, cache_hits: 0, cache_misses: 0 });
  for (const r of rows) {
    counts[r.win][r.host] = Number(r.requests);
    if (r.win === "month") continue;
    let h = hosts.get(r.host);
    if (!h) hosts.set(r.host, (h = { host: r.host, hour: empty(), day: empty() }));
    h[r.win] = { requests: Number(r.requests), refusals: Number(r.refusals), failures: Number(r.failures), cache_hits: Number(r.cache_hits), cache_misses: Number(r.cache_misses) };
  }
  const callers = await topCallers(sql);
  const paused = ownerPausedList(meter.gated);
  const list = [...hosts.values()]
    .map((h) => ({ host: h.host, ...(paused.some((p) => p.host === h.host) ? { state: OWNER_PAUSE_WORDS } : {}), lastHour: { requests: h.hour.requests, refusals: h.hour.refusals, failures: h.hour.failures }, lastDay: { requests: h.day.requests, refusals: h.day.refusals, failures: h.day.failures }, cacheHitRateDay: rate(h.day.cache_hits, h.day.cache_misses), callersDay: callers[h.host] ?? [] }))
    .sort((a, b) => b.lastDay.requests - a.lastDay.requests);
  // Unlock round (2026-12-09): the owner's keys are saved under names of their own in mixed case, copied to the
  // proper names the first time any reader looks (env-alias.ts). On an instance where no reader had looked yet this
  // line said "no key set" for keys that are set (health showed it for 15 of 17 sources).
  (await import("./outside/env-alias.ts")).ensureEnvAliases();
  const quotas = judgeQuotas(counts, (env) => env.some((name) => !!process.env[name]?.trim()), meter.quotas);
  const watches = quotas.filter((q) => q.level === "amber").map((q) => q.text);
  const sum = (k: "requests" | "refusals" | "failures") => list.reduce((a, h) => a + h.lastDay[k], 0);
  return {
    text: error
      ? `The request tally could not be read: ${error}`
      : `${sum("requests").toLocaleString("en-US")} outside requests counted in the last 24 hours to ${list.length} hosts (${sum("refusals")} refused, ${sum("failures")} failed). Counts are written by the collector's calls, so they are a floor.${pausedSentence(paused)} ${HOUR_WINDOW_NOTE}`,
    level: watches.length ? "amber" : "green",
    watches,
    hosts: list,
    windows: { lastHour: "this clock hour and the one before (60 to 120 minutes)", lastDay: "24 to 25 hours" },
    quotas,
    keyedSources: KEYED_SOURCES.length,
    instance: { since: new Date(meter.startedAt).toISOString(), hosts: Object.fromEntries([...meter.instance].sort((a, b) => b[1].requests - a[1].requests).slice(0, 40)) },
    // Requests the refused-host gate stopped in this instance (never sent): host -> count (feeds round 4).
    gated: Object.fromEntries(meter.gated),
    // audit18: the owner's paused hosts, always named (a paused host sends nothing, so it is absent from `hosts`).
    paused,
  };
}

/** Each host's biggest callers over the last 24 hours (infra-b; api_tally_callers, migration 0124), at most five a host. */
export async function topCallers(sql: Sql, perHost = 5): Promise<Record<string, Array<{ caller: string; requests: number; refusals: number }>>> {
  const out: Record<string, Array<{ caller: string; requests: number; refusals: number }>> = {};
  try {
    const rows = (await sql.query(
      `select host, caller, sum(requests)::int as requests, sum(refusals)::int as refusals from api_tally_callers
       where hour >= date_trunc('hour', now() - interval '24 hours') group by host, caller order by host, requests desc`,
    )) as unknown as Array<{ host: string; caller: string; requests: number; refusals: number }>;
    for (const r of rows) {
      const list = (out[r.host] ??= []);
      if (list.length < perHost) list.push({ caller: r.caller, requests: Number(r.requests), refusals: Number(r.refusals) });
    }
  } catch {
    /* the table is not there yet (migration 0124): no callers */
  }
  return out;
}
