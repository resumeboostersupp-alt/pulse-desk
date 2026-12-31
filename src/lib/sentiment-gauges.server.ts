// Market-wide sentiment gauges: readers, the collector step and the dashboard loader (pure parts in
// src/lib/sentiment-gauges.ts). Every feed goes through the shared kv loader (feed-cache.server.ts): a kept copy is
// served while fresh, a host that answers 403, 418, 429 or 451 is paused for a day and never switched, and a failed
// read keeps the last figures with a note.
//
// NEW READS (2026-12-07; each host's robots.txt and terms checked first, see SOURCE_DECISIONS):
//   feed:sentiment-vix        Yahoo daily closes of ^VIX ^VIX3M ^VIX9D ^SKEW ^VVIX for 4 years (query1.finance.yahoo.com,
//                             the host the site already reads for charts): 5 requests, every 90 minutes.
//   feed:sentiment-sce        New York Fed Survey of Consumer Expectations workbook (www.newyorkfed.org, already read for
//                             the Nowcast): one 1.3 MB request a day at most; only the "Stock Prices" sheet is kept.
//   feed:sentiment-mastodon   mastodon.social public tag timelines: counts of posts in the last 24 hours for a fixed tag
//                             list, at most 6 tags a read, 1 s apart, every 12 hours a tag. No post text is stored.
// STORE ONLY (no request): kv "sentiment-putcall" (total puts / calls per OCC day, from estimates kind 'options-day'),
// kv "sentiment-gauge-snapshots" (one row a UTC day of every gauge and breadth, so put/call and breadth build history).
// REUSED READERS (same keys and readers as their tabs): feed:coin-drivers-fng (alternative.me), feed:sweep2-umich,
// feed:coin-drivers-stables (DefiLlama), feed:deribit-vol (Deribit), feed:macro-cftc-tff (CFTC), kv live-now-breadth.
import { pctPlace } from "./ordinal.ts";
import type { Sql } from "@/lib/db";
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { accelOf, type Accel } from "./attention-accel.ts";
import { GAUGES, gaugeReading, parseSceStockRows, parseYahooCloses, putCallTotal, ratioSeries, sourceRow, SOURCE_DECISIONS, type DayValue, type GaugeId, type GaugeReading, type SourceRow } from "./sentiment-gauges.ts";
import { FEED_MAX_AGE_HOURS } from "./source-watch.ts";
import { signedFixed } from "./signed-text.ts";
import { beside, keepSurvey } from "./sent5/keep.server.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const PUTCALL_KEY = "sentiment-putcall";
export const SNAPSHOT_KEY = "sentiment-gauge-snapshots";
export const VIX_SYMBOLS = ["^VIX", "^VIX3M", "^VIX9D", "^SKEW", "^VVIX"] as const;
export const SCE_URL = "https://www.newyorkfed.org/medialibrary/interactives/sce/sce/downloads/data/frbny-sce-data.xlsx";
export const MASTODON_HOST = "mastodon.social";
/** Tags read on mastodon.social (hashtags cannot carry "$"; the bare ticker or name is the convention there). */
export const MASTODON_TAGS = ["NVDA", "TSLA", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "Bitcoin", "Ethereum", "StockMarket"] as const;
const TAGS_PER_READ = 6;
const TAG_REFRESH_MS = 12 * HOUR;
const MOZ = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const iso = (ms: number) => new Date(ms).toISOString();
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

// ------------------------------------------------------------------ feeds

export type VixFamily = Record<(typeof VIX_SYMBOLS)[number], DayValue[]>;
export const yahooDailyUrl = (sym: string, now: number) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&period1=${Math.floor((now - 4 * 365 * DAY) / 1000)}&period2=${Math.floor(now / 1000)}`;

export function loadVixFamily(deps: FeedDeps = {}): Promise<FeedView<VixFamily>> {
  const now = deps.now ?? Date.now();
  return loadFeed<VixFamily>({
    // Every 90 minutes (was 6 hours; tabs upgrade 2026-12-07): at 5:40 PM ET the gauges still showed a 12:40 PM read
    // as the day's VIX. Five requests a read to the host the site already reads for charts.
    key: "feed:sentiment-vix", source: "Yahoo Finance (Cboe indexes)", refreshMs: 90 * MIN, budgetMs: 20_000,
    read: async (get) => {
      const out = {} as VixFamily;
      for (const s of VIX_SYMBOLS) out[s] = parseYahooCloses(await get(yahooDailyUrl(s, now), { headers: { "User-Agent": MOZ } }));
      return out["^VIX"].length ? out : null;
    },
  }, deps);
}

export async function loadSce(deps: FeedDeps = {}): Promise<FeedView<DayValue[]>> {
  let read: DayValue[] = [];
  const view = await loadFeed<DayValue[]>({
    key: "feed:sentiment-sce", source: "New York Fed Survey of Consumer Expectations", refreshMs: DAY, budgetMs: 30_000, timeoutMs: 28_000,
    read: async (get) => {
      const bytes = await get(SCE_URL, { as: "bytes" });
      if (!(bytes instanceof Uint8Array)) return null;
      const { xlsxSheet } = await import("./outside/activity-feeds.ts");
      const rows = parseSceStockRows(await xlsxSheet(bytes, "Stock Prices"));
      read = rows;
      return rows.length ? rows : null;
    },
  }, deps);
  // sent5: when each new month was first read, which is all we can know of its release (switch mood-days).
  if (read.length) await beside((sql) => keepSurvey(sql, read, deps.now ?? Date.now()), deps.sql);
  return view;
}

export type TagCounts = Record<string, { readAt: string; n24: number; capped: boolean; days: Array<{ day: string; n24: number }> }>;

/** Posts in the 24 hours before `now` among a tag timeline page; capped when the whole page is inside 24 hours. */
export function countTagPage(json: unknown, now: number): { n24: number; capped: boolean } | null {
  if (!Array.isArray(json)) return null;
  const times = (json as Array<{ created_at?: unknown }>).map((p) => (typeof p?.created_at === "string" ? Date.parse(p.created_at) : NaN)).filter(Number.isFinite);
  const n24 = times.filter((t) => t > now - DAY && t <= now).length;
  return { n24, capped: json.length >= 40 && n24 === json.length };
}

/** The tags due a read, oldest read first, at most TAGS_PER_READ. */
export function tagsDue(kept: TagCounts | null | undefined, now: number): string[] {
  return [...MASTODON_TAGS].map((t) => ({ t, at: kept?.[t] ? Date.parse(kept[t].readAt) : 0 })).filter((x) => now - x.at >= TAG_REFRESH_MS).sort((a, b) => a.at - b.at).slice(0, TAGS_PER_READ).map((x) => x.t);
}

export function loadMastodon(deps: FeedDeps & { pauseMs?: number } = {}): Promise<FeedView<TagCounts>> {
  const now = deps.now ?? Date.now();
  return (async () => {
    // The feed keeps every tag; a read asks only the tags due and carries the others forward.
    const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
    const [row] = await sql<{ value: unknown }>`select value from kv where key = 'feed:sentiment-mastodon'`.catch(() => []);
    const kept = row ? asJson<{ data?: TagCounts }>(row.value).data ?? null : null;
    const due = tagsDue(kept, now);
    return loadFeed<TagCounts>({
      key: "feed:sentiment-mastodon", source: "Mastodon (mastodon.social tags)", refreshMs: due.length ? 3 * HOUR : 12 * HOUR, budgetMs: 15_000,
      read: async (get) => {
        const out: TagCounts = { ...(kept ?? {}) };
        let got = 0;
        for (const tag of due) {
          const c = countTagPage(await get(`https://${MASTODON_HOST}/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40`), now);
          if (c) {
            const day = iso(now).slice(0, 10);
            const days = [...(out[tag]?.days ?? []).filter((d) => d.day !== day), { day, n24: c.n24 }].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-30);
            out[tag] = { readAt: iso(now), n24: c.n24, capped: c.capped, days };
            got++;
          }
          await sleep(deps.pauseMs ?? 1000);
        }
        return got || kept ? out : null;
      },
    }, { ...deps, sql });
  })();
}

// ------------------------------------------------------------------ store-only series

type PutCallStore = { days: Array<[string, number, number, number]> };

/** Adds total put/call for any stored OCC day not yet counted (at most `max` a run); keeps 400 days. */
export async function updatePutCall(sql: Sql, max = 40): Promise<{ added: number; kept: number }> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${PUTCALL_KEY}`;
  const store: PutCallStore = row ? asJson<PutCallStore>(row.value) : { days: [] };
  const have = new Set(store.days.map((d) => d[0]));
  const slots = (await sql<{ slot: string }>`select slot from estimates where kind = 'options-day' and subject = 'occ' order by slot desc limit 400`).map((r) => r.slot).filter((s) => !have.has(s)).slice(0, max);
  let added = 0;
  for (const slot of slots) {
    const [d] = await sql<{ detail: unknown }>`select detail from estimates where kind = 'options-day' and subject = 'occ' and slot = ${slot}`;
    const t = putCallTotal(asJson<{ v?: Record<string, unknown> }>(d?.detail ?? {}).v);
    if (t.ratio == null) continue;
    store.days.push([slot, t.ratio, t.calls, t.puts]);
    added++;
  }
  store.days.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  store.days = store.days.slice(-400);
  if (added || !row) await sql`insert into kv (key, value, at) values (${PUTCALL_KEY}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { added, kept: store.days.length };
}

export type Snapshot = { day: string; at: string; g: Partial<Record<GaugeId | "breadth50" | "breadthNet", number>> };

// ------------------------------------------------------------------ the dashboard

export type ExtraReading = { id: string; name: string; value: string; detail: string; asOf: string | null; source: string; page: string; status: string };
export type SentimentDashboard = {
  at: string;
  gauges: GaugeReading[];
  breadth: { day: string; above50: number | null; highs: number; lows: number; counted52: number; history: Array<[string, number]>; at: string } | null;
  extras: ExtraReading[];
  attention: Array<{ tag: string; n24: number; capped: boolean; accel: Accel; readAt: string }>;
  sources: SourceRow[];
  decisions: typeof SOURCE_DECISIONS;
  results: { headline: string; generatedAt: string; deviations: string[] } | null;
};

const fngSeries = (s: Array<[number, number]> | null | undefined): DayValue[] => (s ?? []).map(([d, v]) => [new Date(d * DAY).toISOString().slice(0, 10), v]);

async function results() {
  try {
    return (await import("./sentiment-gauges-results.ts")).sentimentGaugesResults;
  } catch {
    return null;
  }
}

/** Every gauge from the store and the feeds (feeds read only when their kept copy is stale). Display only. */
export async function readSentimentDashboard(sql: Sql, deps: FeedDeps = {}): Promise<SentimentDashboard> {
  const now = deps.now ?? Date.now();
  const d = { ...deps, sql };
  const [{ loadFngHistory, loadStablesChart }, { loadUmich }, { loadDeribitVol }, { loadTff }, { breadthKept }] = await Promise.all([
    import("./crypto-drivers.server.ts"),
    import("./free-sweep-2.server.ts"),
    import("./crypto-derivatives.server.ts"),
    import("./macro-markets.server.ts"),
    import("./live-now.server.ts"),
  ]);
  const [vix, sce, masto, fng, umich, stables, dvol, tff, res] = await Promise.all([
    safeFeed(loadVixFamily(d), "Yahoo Finance (Cboe indexes)"),
    safeFeed(loadSce(d), "New York Fed Survey of Consumer Expectations"),
    safeFeed(loadMastodon(d), "Mastodon (mastodon.social tags)"),
    safeFeed(loadFngHistory(d), "alternative.me"),
    safeFeed(loadUmich(d), "University of Michigan Surveys of Consumers"),
    safeFeed(loadStablesChart(d), "DefiLlama"),
    safeFeed(loadDeribitVol(d), "Deribit"),
    safeFeed(loadTff(d), "CFTC Traders in Financial Futures"),
    results(),
  ]);
  const [pcRow] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${PUTCALL_KEY}`.catch(() => []);
  const pc = pcRow ? asJson<PutCallStore>(pcRow.value) : null;
  const breadth = await breadthKept(sql, now).catch(() => null);
  const [snapRow] = await sql<{ value: unknown }>`select value from kv where key = ${SNAPSHOT_KEY}`.catch(() => []);
  const snaps = snapRow ? asJson<Snapshot[]>(snapRow.value) : [];

  const v = vix.data;
  const series: Record<GaugeId, { s: DayValue[] | null; readAt: string | null; note: string | null }> = {
    vix: { s: v?.["^VIX"] ?? null, readAt: vix.readAt, note: vix.note },
    "vix-term": { s: v ? ratioSeries(v["^VIX"], v["^VIX3M"]) : null, readAt: vix.readAt, note: vix.note },
    "vix9d-ratio": { s: v ? ratioSeries(v["^VIX9D"], v["^VIX"]) : null, readAt: vix.readAt, note: vix.note },
    skew: { s: v?.["^SKEW"] ?? null, readAt: vix.readAt, note: vix.note },
    vvix: { s: v?.["^VVIX"] ?? null, readAt: vix.readAt, note: vix.note },
    putcall: { s: pc ? pc.days.map((x) => [x[0], x[1]] as DayValue) : null, readAt: pcRow?.at ? new Date(pcRow.at).toISOString() : null, note: pc ? null : "Not computed yet: the collector adds each OCC day the Options tab stores." },
    "crypto-fng": { s: fngSeries(fng.data), readAt: fng.readAt, note: fng.note },
    // Michigan: the full monthly history kept with the test, then the reader's newest months.
    umich: { s: mergeMonthly(res?.umichHistory ?? [], (umich.data?.months ?? []).filter((m) => m.sentiment != null).map((m) => [m.month, m.sentiment as number] as DayValue)), readAt: umich.readAt, note: umich.note },
    "sce-stocks": { s: sce.data ?? (res?.sceHistory as DayValue[] | undefined) ?? null, readAt: sce.readAt, note: sce.note },
  };
  const gauges = GAUGES.map((g) => gaugeReading(g.id, series[g.id].s, series[g.id].readAt, res, series[g.id].note, g.cadence === "monthly" ? 120 : 500, now));

  const extras: ExtraReading[] = [];
  const st = stables.data;
  if (st?.length) {
    const last = st[st.length - 1], ago = st.find(([day]) => day >= last[0] - 30);
    extras.push({ id: "stables", name: "Stablecoin supply, 30-day change", value: ago ? `${((last[1] / ago[1] - 1) * 100).toFixed(1)}%` : "–", detail: `$${(last[1] / 1e9).toFixed(1)} billion in dollar stablecoins. Rising supply is often read as cash waiting to buy crypto.`, asOf: new Date(last[0] * DAY).toISOString().slice(0, 10), source: "DefiLlama", page: "https://defillama.com/stablecoins", status: "Untested here as a sentiment gauge (the crypto drivers test used it: see the Crypto tab)." });
  }
  for (const r of dvol.data ?? []) {
    extras.push({ id: `dvol-${r.coin}`, name: `${r.coin} implied volatility (DVOL)`, value: r.dvol != null ? r.dvol.toFixed(1) : "–", detail: `30-day range ${r.dvolLow?.toFixed(1) ?? "–"} to ${r.dvolHigh?.toFixed(1) ?? "–"}; ${r.premium != null ? `${signedFixed(r.premium, 1)} over realised` : "realised –"}.`, asOf: dvol.readAt?.slice(0, 10) ?? null, source: "Deribit", page: "https://www.deribit.com/statistics/BTC/volatility-index", status: "Untested — shown as context, not used in any score." });
  }
  const es = (tff.data ?? []).find((r) => r.code === "13874A");
  if (es) extras.push({ id: "cot-es", name: "Hedge funds in S&P 500 futures (CFTC)", value: es.levPercentile != null ? `${pctPlace(es.levPercentile)} percentile` : "–", detail: `Leveraged funds net ${es.levNet.toLocaleString("en-US")} contracts (counted ${es.date}), against the ${es.weeks} weeks read.`, asOf: es.date, source: "CFTC Traders in Financial Futures", page: "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm", status: "Untested — shown as context, not used in any score." });

  const breadthHistory = snaps.filter((s) => s.g.breadth50 != null).map((s) => [s.day, s.g.breadth50 as number] as [string, number]);
  const attention = Object.entries(masto.data ?? {}).map(([tag, c]) => ({ tag, n24: c.n24, capped: c.capped, accel: accelOf(c.days, c.readAt.slice(0, 10), c.n24), readAt: c.readAt })).sort((a, b) => (b.accel.z ?? -99) - (a.accel.z ?? -99));

  const row = (id: string, name: string, host: string, licence: string, view: { readAt: string | null; note: string | null; off?: string | null } | null, rows: number | null, refreshHours: number, maxAge: string | number) =>
    sourceRow({ id, name, host, licence, readAt: view?.readAt ?? null, rows, refreshHours, maxAgeHours: typeof maxAge === "number" ? maxAge : FEED_MAX_AGE_HOURS[maxAge] ?? refreshHours * 4, note: view?.note ?? null, off: view?.off ?? null, now });
  const sources: SourceRow[] = [
    row("sentiment-vix", "Cboe VIX family (via Yahoo)", "query1.finance.yahoo.com", "Index values with attribution", vix, v ? v["^VIX"].length : null, 6, "feed:sentiment-vix"),
    row("sentiment-putcall", "OCC put/call (from stored OCC days)", "store", "OCC public volume report", { readAt: series.putcall.readAt, note: null }, pc?.days.length ?? null, 24, 96),
    row("sentiment-sce", "NY Fed Survey of Consumer Expectations", "www.newyorkfed.org", "Royalty-free with attribution", sce, sce.data?.length ?? null, 24, "feed:sentiment-sce"),
    row("sentiment-mastodon", "Mastodon tag counts", MASTODON_HOST, "Public API; counts only, no post text kept", masto, masto.data ? Object.keys(masto.data).length : null, 12, "feed:sentiment-mastodon"),
    row("coin-drivers-fng", "Crypto Fear & Greed", "api.alternative.me", "Free API with attribution", fng, fng.data?.length ?? null, 6, "feed:coin-drivers-fng"),
    row("sweep2-umich", "Michigan consumer sentiment", "www.sca.isr.umich.edu", "Published tables; reuse needs written consent", umich, umich.data?.months.length ?? null, 12, "feed:sweep2-umich"),
    row("coin-drivers-stables", "Stablecoin supply", "stablecoins.llama.fi", "Keyless API; republishing needs permission", stables, stables.data?.length ?? null, 12, "feed:coin-drivers-stables"),
    row("deribit-vol", "Deribit DVOL", "www.deribit.com", "Public API", dvol, dvol.data?.length ?? null, 0.25, "feed:deribit-vol"),
    row("macro-cftc-tff", "CFTC positioning", "publicreporting.cftc.gov", "US government data", tff, tff.data?.length ?? null, 12, "feed:macro-cftc-tff"),
    row("live-now-breadth", "Breadth (stored universe)", "store", "The site's own nightly scan", breadth ? { readAt: breadth.at, note: null } : null, breadth?.stocks ?? null, 1, 96),
  ];
  return {
    at: iso(now),
    gauges,
    breadth: breadth ? { day: breadth.day, above50: breadth.above50, highs: breadth.highs, lows: breadth.lows, counted52: breadth.counted52, history: breadthHistory, at: breadth.at } : null,
    extras,
    attention,
    sources,
    decisions: SOURCE_DECISIONS,
    results: res ? { headline: res.headline, generatedAt: res.generatedAt, deviations: res.deviations } : null,
  };
}

/** Monthly rows merged by month, later rows winning. */
export function mergeMonthly(...lists: ReadonlyArray<readonly DayValue[]>): DayValue[] {
  const m = new Map<string, number>();
  for (const l of lists) for (const [k, v] of l) if (Number.isFinite(v)) m.set(k, v);
  return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

// ------------------------------------------------------------------ the collector step

/**
 * "sentiment gauges": adds new OCC days to the put/call series, refreshes the new feeds when stale (inside the run's
 * budget), and writes today's snapshot of every gauge and breadth (one row a UTC day, 400 kept).
 */
export async function collectSentimentGauges(sql: Sql, opts: { now?: number; budgetMs?: number; deps?: FeedDeps } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const until = Date.now() + (opts.budgetMs ?? 20_000);
  const notes: string[] = [];
  const pc = await updatePutCall(sql).catch(() => null);
  notes.push(pc ? `put/call ${pc.added} added (${pc.kept} days)` : "put/call not updated");
  if (Date.now() >= until) return `sentiment gauges: ${notes.join("; ")}; out of time`;
  const dash = await readSentimentDashboard(sql, { ...(opts.deps ?? {}), now }).catch(() => null);
  if (!dash) return `sentiment gauges: ${notes.join("; ")}; dashboard read failed`;
  const day = iso(now).slice(0, 10);
  const g: Snapshot["g"] = {};
  for (const x of dash.gauges) if (x.value != null) g[x.id] = x.value;
  if (dash.breadth?.above50 != null) g.breadth50 = dash.breadth.above50;
  if (dash.breadth && dash.breadth.counted52 > 0) g.breadthNet = (dash.breadth.highs - dash.breadth.lows) / dash.breadth.counted52;
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SNAPSHOT_KEY}`;
  const snaps = row ? asJson<Snapshot[]>(row.value) : [];
  const next = [...snaps.filter((s) => s.day !== day), { day, at: iso(now), g }].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-400);
  await sql`insert into kv (key, value, at) values (${SNAPSHOT_KEY}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const bad = dash.sources.filter((s) => s.status === "red" || s.status === "amber").map((s) => `${s.name} ${s.status}`);
  notes.push(`snapshot ${day} (${Object.keys(g).length} gauges)`);
  if (bad.length) notes.push(`attention: ${bad.join(", ")}`);
  return `sentiment gauges: ${notes.join("; ")}`;
}

export async function loadSentimentDashboard(): Promise<SentimentDashboard> {
  const { getSql } = await import("@/lib/db");
  return readSentimentDashboard(await getSql());
}
