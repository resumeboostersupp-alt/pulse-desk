// The site's one Google News reader (media5, 2026-12-14): one budget, one cache, one pause for every caller. The rules
// and the reasons are in google-news.ts. Every request to news.google.com on this site goes through googleNewsFeed.
//
// Order of a call: the cache (any caller, fresh within GN_CACHE_HOURS) -> the pause (the 2026-12-15 floor, kv
// "google-news-state", host_state) -> the budget (taken in the database BEFORE the request: the slot, the
// hour, the day, the caller's share; a database that does not answer means NO request) -> one request -> the answer
// kept for everyone, or the pause written on a refusal. Never throws. This is the only memory of a refusal by the host:
// the commodity watch and the NFL role news read it (googleHold) and keep none of their own (weak48).
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node tests run this file.
import type { Sql } from "../db.ts";
import { pauseSample } from "../audit21/pause-sample.ts";
import { MERGE_LIST_SQL } from "../ingest/stored-pauses.ts";
import { refusalOf } from "../news-pipeline.ts";
import { retryAfterMs } from "../polite-fetch.ts";
import {
  GN_CACHE_HOURS,
  GN_FEWER,
  GN_HOST,
  GN_KEEP_HOURS,
  GN_QUOTA_ID,
  GN_SHARES,
  GN_STATE_KEY,
  afterRefusal,
  capsNow,
  compactFeed,
  feedOf,
  gnKind,
  gnPeriods,
  leastGapMs,
  queryKey,
  resumesAt,
  searchUrl,
  type GnCaller,
  type GnItem,
  type GnState,
  type GnStatus,
} from "./google-news.ts";

/** `pipeline: false` skips copying answers into news_items (tests that do not load the listing files). */
export type GnDeps = { fetch?: typeof fetch; now?: number; pipeline?: boolean };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const inflight = new Map<string, Promise<Response | null>>();

async function readState(sql: Sql): Promise<GnState> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${GN_STATE_KEY}`;
  return row ? (asJson<GnState>(row.value) ?? {}) : {};
}
async function mergeState(sql: Sql, patch: GnState): Promise<void> {
  await sql`insert into kv (key, value, at) values (${GN_STATE_KEY}, ${JSON.stringify(patch)}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`;
}
async function hostPause(sql: Sql): Promise<string | null> {
  const [row] = await sql<{ until: number | null }>`select extract(epoch from paused_until)::float8 * 1000 as until from host_state where host = ${GN_HOST}`.catch(() => []);
  return row?.until != null && Number.isFinite(Number(row.until)) ? new Date(Number(row.until)).toISOString() : null;
}

/**
 * The pause the host is under now, for the steps that search through this reader; null when it may be asked. The floor of
 * 2026-12-15 is the reader's own business and is not reported here.
 */
export async function googleHold(sql: Sql, nowMs: number): Promise<{ at: string; why: string; until: string; off: boolean } | null> {
  const [state, host] = await Promise.all([readState(sql).catch(() => ({}) as GnState), hostPause(sql)]);
  const until = Math.max(state.off ? resumesAt(state) : 0, Date.parse(state.pausedUntil ?? "") || 0, Date.parse(host ?? "") || 0);
  if (nowMs >= until) return null;
  return { at: state.pausedAt ?? new Date(nowMs).toISOString(), why: state.why ?? "it refused a request", until: new Date(until).toISOString(), off: state.off === true };
}
/** That pause in a step's note. */
export const holdText = (h: { why: string; until: string; off: boolean }): string => `${GN_HOST} ${h.off ? "off until the integrator lifts it" : `paused until ${h.until.slice(0, 16).replace("T", " ")} UTC`} (${h.why})`;

const kept = (items: GnItem[], status = 200, how = "cache") => new Response(feedOf(items), { status, headers: { "content-type": "application/rss+xml; charset=utf-8", "x-google-news": how } });

type Take = { id: string; win: string; period: string; cap: number };

/**
 * Takes one search from every count, in order, each an insert-or-increment that only succeeds under its cap. When one
 * is full the ones already taken are given back. Throws when the database does not answer (the caller asks nothing).
 */
async function takeBudget(sql: Sql, caller: GnCaller, nowMs: number, state: GnState): Promise<string | null> {
  const { caps, share } = capsNow(state, nowMs);
  const p = gnPeriods(nowMs, caps.gapMinutes);
  const takes: Take[] = [
    { id: GN_QUOTA_ID, win: "slot", period: p.slot, cap: 1 },
    { id: GN_QUOTA_ID, win: "hour", period: p.hour, cap: caps.perHour },
    { id: GN_QUOTA_ID, win: "day", period: p.day, cap: caps.perDay },
    { id: `${GN_QUOTA_ID}:${caller}`, win: "day", period: p.day, cap: share(caller) },
  ];
  const done: Take[] = [];
  for (const t of takes) {
    const got = await sql<{ used: number }>`insert into api_quota (id, win, period, used, cap) values (${t.id}, ${t.win}, ${t.period}, 1, ${t.cap}) on conflict (id, win, period) do update set used = api_quota.used + 1, cap = excluded.cap, updated_at = now() where api_quota.used < excluded.cap returning used`;
    if (!got.length || t.cap <= 0) {
      for (const d of done) await sql`update api_quota set used = greatest(0, used - 1) where id = ${d.id} and win = ${d.win} and period = ${d.period}`.catch(() => undefined);
      if (got.length) await sql`update api_quota set used = greatest(0, used - 1) where id = ${t.id} and win = ${t.win} and period = ${t.period}`.catch(() => undefined);
      return t.win === "slot" ? `one search per ${caps.gapMinutes} minutes` : t.id === GN_QUOTA_ID ? `this ${t.win}'s cap of ${t.cap} is reached` : `this caller's share of ${t.cap} a day is spent`;
    }
    done.push(t);
  }
  // Slot and hour rows are only needed for the period they count.
  await sql`delete from api_quota where id = ${GN_QUOTA_ID} and win in ('slot', 'hour') and updated_at < now() - interval '5 hours'`.catch(() => undefined);
  return null;
}

async function cached(sql: Sql, key: string, nowMs: number): Promise<{ items: GnItem[]; ageH: number } | null> {
  const [row] = await sql<{ items: unknown; at: number }>`select items, extract(epoch from asked_at)::float8 * 1000 as at from google_news_cache where query_key = ${key} and status = 200`.catch(() => []);
  if (!row) return null;
  const items = asJson<GnItem[]>(row.items);
  const at = Number(row.at);
  return Array.isArray(items) && Number.isFinite(at) ? { items, ageH: (nowMs - at) / 3_600_000 } : null;
}

/**
 * A Google News search feed for `query` over the last `days`, through the shared budget, cache and pause. Resolves to
 * a Response in the shape of the host's own feed (a kept copy, or the host's answer), or null when nothing may be
 * asked now and nothing is kept (paused, over budget, or the database did not answer). A refusal comes back as the
 * host's own status and first bytes, so a caller's own refusal rule still sees it.
 */
export function googleNewsFeed(sql: Sql, caller: GnCaller, query: string, days: number, deps: GnDeps = {}): Promise<Response | null> {
  const key = queryKey(query, days);
  const running = inflight.get(key);
  // Two callers asking the same search at once share one answer.
  if (running) return running.then((r) => (r ? r.clone() : null));
  const p = ask(sql, caller, query, days, key, deps).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p.then((r) => (r ? r.clone() : null));
}

async function ask(sql: Sql, caller: GnCaller, query: string, days: number, key: string, deps: GnDeps): Promise<Response | null> {
  const nowMs = deps.now ?? Date.now();
  try {
    const hit = await cached(sql, key, nowMs);
    if (hit && hit.ageH < GN_CACHE_HOURS) return kept(hit.items);
    const stale = hit && hit.ageH < GN_KEEP_HOURS ? hit : null;
    const state = await readState(sql);
    if (nowMs < resumesAt(state, await hostPause(sql))) return stale ? kept(stale.items, 200, "stale") : null;
    if (GN_SHARES[caller] <= 0) return stale ? kept(stale.items, 200, "stale") : null;
    if (state.lastAsk && Math.abs(nowMs - Date.parse(state.lastAsk)) < leastGapMs(capsNow(state, nowMs).caps)) return stale ? kept(stale.items, 200, "stale") : null;
    const held = await takeBudget(sql, caller, nowMs, state);
    if (held) return stale ? kept(stale.items, 200, "stale") : null;
    await mergeState(sql, { lastAsk: new Date(nowMs).toISOString() });
    let res: Response;
    try {
      res = await (deps.fetch ?? fetch)(searchUrl(query, days), { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/rss+xml, application/xml" }, redirect: "manual", signal: AbortSignal.timeout(9000) });
    } catch {
      return stale ? kept(stale.items, 200, "stale") : null;
    }
    const ct = res.headers.get("content-type");
    const text = await res.text().catch(() => "");
    const challenge = res.headers.get("cf-mitigated") === "challenge";
    const said = challenge ? "answered a challenge page" : refusalOf(res.status, ct, text.slice(0, 600), "rss");
    if (said) {
      const kind = gnKind({ status: res.status, challenge, location: res.headers.get("location"), body: text.slice(0, 20_000) });
      const why = kind === "bot" && !challenge && res.status !== 451 ? `${said}, a bot check` : said;
      const sample = pauseSample(ct, text);
      const next = afterRefusal(state, nowMs, { status: res.status, why, kind, retryAfterMs: retryAfterMs(res.headers.get("retry-after"), nowMs), says: sample.sample ?? null, type: sample.type ?? null });
      await mergeState(sql, next);
      // Off: on the integrator's list, which the one gate obeys and only a release takes it from.
      if (kind === "bot") await sql.query(MERGE_LIST_SQL, [JSON.stringify({ hosts: { [GN_HOST]: { why, listedAt: next.pausedAt } } })]).catch(() => undefined);
      await sql`insert into host_state (host, paused_until, last_status, last_challenge, last_refusal_at, refusals_day, day, updated_at) values (${GN_HOST}, ${kind === "bot" ? new Date(nowMs + 86_400_000).toISOString() : next.pausedUntil}::timestamptz, ${res.status}, ${kind === "bot"}, ${new Date(nowMs).toISOString()}::timestamptz, 1, ${new Date(nowMs).toISOString().slice(0, 10)}::date, now())
        on conflict (host) do update set paused_until = greatest(host_state.paused_until, excluded.paused_until), last_status = excluded.last_status, last_challenge = excluded.last_challenge, last_refusal_at = excluded.last_refusal_at, refusals_day = case when host_state.day = excluded.day then host_state.refusals_day + 1 else 1 end, day = excluded.day, updated_at = now()`.catch(() => undefined);
      return new Response(text.slice(0, 600), { status: res.status, headers: ct ? { "content-type": ct } : {} });
    }
    await mergeState(sql, { lastStatus: res.status });
    if (res.status !== 200) return stale ? kept(stale.items, 200, "stale") : new Response("", { status: res.status });
    const items = compactFeed(text);
    await sql`insert into google_news_cache (query_key, query, asked_at, caller, status, items) values (${key}, ${query.slice(0, 500)}, ${new Date(nowMs).toISOString()}::timestamptz, ${caller}, 200, ${JSON.stringify(items)}::jsonb)
      on conflict (query_key) do update set query = excluded.query, asked_at = excluded.asked_at, caller = excluded.caller, status = excluded.status, items = excluded.items`;
    await sql`delete from google_news_cache where asked_at < ${new Date(nowMs - GN_KEEP_HOURS * 3600_000).toISOString()}::timestamptz`.catch(() => undefined);
    await mergeState(sql, { lastOk: new Date(nowMs).toISOString(), rateRun: 0, hold: null });
    if (deps.pipeline !== false) await shareWithPipeline(sql, items, nowMs).catch(() => undefined);
    return kept(items, 200, "fresh");
  } catch {
    // The database did not answer: nothing is asked.
    return null;
  }
}

/**
 * The same headlines into the news store (news_items, source "google-news"), tagged with tickers and coins by the news
 * pipeline's own rules, so stock, coin and commodity pages read what a bet or commodity search found. Stored once each.
 */
async function shareWithPipeline(sql: Sql, items: GnItem[], nowMs: number): Promise<void> {
  if (!items.length) return;
  const [{ normalise, GOOGLE_NEWS_SOURCE }, { storeRows, listingIndex }] = await Promise.all([import("../news-pipeline.ts"), import("../news-pipeline.server.ts")]);
  const { index } = await listingIndex();
  const rows = items
    .map((i) => normalise({ title: i.t, url: i.u, published: i.p, body: i.o ? `Reported by ${i.o}.` : "", feedTickers: [] }, GOOGLE_NEWS_SOURCE, index, nowMs))
    // Only rows that name a listed company or a coin: the store stays small (the DB-size amber), and an untagged
    // headline has no page to go to (the commodity watch keeps its own from the cache).
    .filter((r): r is NonNullable<typeof r> => r != null && (r.tickers.length > 0 || r.coins.length > 0));
  await storeRows(sql, rows);
}

/** The reader's state for Data status and the health page. Store only. */
export async function googleNewsStatus(sql: Sql, nowMs = Date.now()): Promise<GnStatus> {
  const p = gnPeriods(nowMs);
  const [state, host, counts, [cache]] = await Promise.all([
    readState(sql).catch(() => ({}) as GnState),
    hostPause(sql).catch(() => null),
    sql<{ id: string; win: string; used: number }>`select id, win, used from api_quota where (id = ${GN_QUOTA_ID} or id like ${`${GN_QUOTA_ID}:%`}) and ((win = 'day' and period = ${p.day}) or (win = 'hour' and period = ${p.hour}))`.catch(() => []),
    sql<{ n: number }>`select count(*)::int as n from google_news_cache where asked_at > ${new Date(nowMs - GN_CACHE_HOURS * 3600_000).toISOString()}::timestamptz`.catch(() => [{ n: 0 }]),
  ]);
  const until = resumesAt(state, host);
  const { caps, share } = capsNow(state, nowMs);
  const used = (id: string, win: string) => counts.find((c) => c.id === id && c.win === win)?.used ?? 0;
  return {
    resumesAt: new Date(until).toISOString(),
    paused: nowMs < until,
    why: nowMs < until ? (state.why ?? (until === resumesAt(null) ? "answered 429 on 2026-12-08" : null)) : null,
    refusals: state.refusals ?? 0,
    usedToday: used(GN_QUOTA_ID, "day"),
    capDay: caps.perDay,
    usedHour: used(GN_QUOTA_ID, "hour"),
    capHour: caps.perHour,
    byCaller: (Object.keys(GN_SHARES) as GnCaller[]).map((caller) => ({ caller, used: used(`${GN_QUOTA_ID}:${caller}`, "day"), share: share(caller) })),
    lastAsk: state.lastAsk ?? null,
    lastStatus: state.lastStatus ?? null,
    lastOk: state.lastOk ?? null,
    cached: Number(cache?.n ?? 0),
    off: state.off === true,
    gapMinutes: caps.gapMinutes,
    fewerUntil: caps === GN_FEWER ? (state.fewerUntil ?? null) : null,
  };
}
