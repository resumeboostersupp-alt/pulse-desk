// Sources round 5 (owner 2026-12-20: "Yes, build them"). Four readers, each a ReaderSpec (ingest/reader.ts) run through
// runReader: one host each, polite requests, a day's pause after any 403/418/429/451 and no retry, never another host,
// the last good copy kept on a failure, the shared quota taken BEFORE each request (ingest/quota.ts), and the rows
// checked before they replace the kept copy. Readers are asked ONLY by the collector's warm step (feeds lane, job
// "sources5"); page views read the kept copies (storeOnly). Verdicts, limits and terms: sources5/catalog.ts and
// research/sources5/audit.md. Nothing here is a signal: every reading is context, feeds no score and no BUY.
//
// Keys are read from the environment at request time, travel only in that request, and are never logged, stored or
// returned. A keyed reader with no key found is OFF: no request and no database read. OpenFIGI alone reads without a
// key, at its key-less limit; a saved OPENFIGI_API_KEY only raises how many symbols a request carries.
//
// Requests a day when everything is on:
//   OpenFIGI 3 every 6 hours (12) | NASA FIRMS 1 every 3 hours (8) | OpenAQ 7 every 3 hours, 14 on a city's first read
//   (56) | CourtListener 2 every 2 hours (24, of its 125 a day)
import { keyOffText, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { runReader, type ReaderOut, type ReaderSpec } from "./ingest/reader.ts";
import { readSecret } from "./outside/keyed-sources.ts";
import { STATIONS } from "./outside/nws.ts";
import { keyHealth5, s5ById, S5_SOURCES, type KeyHealth5 } from "./sources5/catalog.ts";
import {
  OPENFIGI_HOST, OPENFIGI_URL, figiBatch, figiBody, figiNext, figiSummary, parseFigiRows, type FigiRow, type FigiSummary,
  FIRMS_HOST, firmsUrl, fireSummary, parseFirmsCsv, type City, type FireSummary,
  OPENAQ_HOST, openaqHeaders, openaqLatestUrl, openaqLocationsUrl, parseOpenaqLatest, parseOpenaqLocations,
  CL_HOST, CL_COMPANIES, CL_DAYS_BACK, clBatches, clHeaders, clSearchUrl, companyNames, parseClDockets, type Docket,
} from "./sources5/parse.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const pause = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export type S5Deps = FeedDeps & {
  env?: Record<string, string | undefined>;
  /** Tests: the pause between requests of one read. */
  gapMs?: number;
  /** Tests: OpenFIGI's symbols to explain (default: the stores' left-out US symbols). */
  symbols?: () => Promise<string[]>;
  /** Tests: the markets CourtListener's names come from (default: universe-data.ts). */
  markets?: ReadonlyArray<{ s: string; n: string; cap: number }>;
};
type View<Row> = FeedView<ReaderOut<Row>>;

const CITY_NAME: Record<string, string> = { nyc: "New York", chicago: "Chicago", miami: "Miami", austin: "Austin", la: "Los Angeles", denver: "Denver", philadelphia: "Philadelphia" };
/** The cities the weather desk follows, one point each (the first settlement station of each city). */
export const S5_CITIES: readonly City[] = STATIONS.filter((s, i) => STATIONS.findIndex((t) => t.city === s.city) === i).map((s) => ({ city: s.city, name: CITY_NAME[s.city] ?? s.name.replace(/,.*$/, ""), lat: s.lat, lon: s.lon }));

const keyOf = (id: string, deps: S5Deps): string | null => {
  for (const name of s5ById(id)?.env ?? []) {
    const real = deps.env ? Object.keys(deps.env).find((k) => k.toLowerCase() === name.toLowerCase()) ?? name : name;
    const v = readSecret(real, deps.env);
    if (v) return v;
  }
  return null;
};
/** The switched-off text: the names looked for and where to sign up. Never a value. */
export const offText5 = (id: string): string => {
  const s = s5ById(id)!;
  return `No key set: save ${s.env[0]} (also looked for: ${s.env.slice(1).join(", ") || "none"}). ${keyOffText([s.env[0]], s.signup)}`;
};
async function keptRows<Row>(spec: ReaderSpec<unknown, Row>, deps: S5Deps): Promise<Row[]> {
  if (deps.storeOnly) return [];
  return (await safeFeed(runReader({ ...spec, read: async () => null }, { ...deps, storeOnly: true }), spec.source)).data?.rows ?? [];
}
/** Takes a further request of one read from the quota; false = spent, the read stops (as sources4.server.ts another()). */
async function another(deps: S5Deps, quota: string, now: number): Promise<boolean> {
  if (deps.fetch || typeof process === "undefined" || !process.env?.DATABASE_URL) return true;
  const [{ getSql }, q] = await Promise.all([import("./db.ts"), import("./ingest/quota.server.ts")]);
  return (await q.takeQuota(deps.sql ?? (await getSql()), quota, now)).ok;
}
const sqlOf = async (deps: S5Deps): Promise<Sql> => deps.sql ?? (await (await import("./db.ts")).getSql());

// ------------------------------------------------------------------ OpenFIGI: explain the symbols the Screener leaves out
/**
 * The US symbols the price stores hold that the Screener does not list: every-stock rows with no close in 30 days,
 * and the completeness check's named examples (screener-every-state). Store reads only, at most 600 symbols.
 */
async function leftOutSymbols(deps: S5Deps): Promise<string[]> {
  const sql = await sqlOf(deps);
  const out = new Set<string>();
  try {
    const rows = await sql<{ symbol: string }>`select symbol from universe_names where venue <> 'foreign' and (price_day is null or price_day < current_date - 30) order by symbol limit 500`;
    for (const r of rows) out.add(String(r.symbol));
  } catch {
    /* a store that does not answer leaves the examples */
  }
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${"screener-every-state"}`;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { recon?: { leftOutExamples?: Record<string, string[]> } } | null;
    for (const [why, list] of Object.entries(v?.recon?.leftOutExamples ?? {})) if (why !== "foreign") for (const s of list ?? []) out.add(String(s));
  } catch {
    /* as above */
  }
  return [...out].filter((s) => /^[A-Z0-9][A-Z0-9.\-/]{0,11}$/.test(s)).slice(0, 600);
}

const FIGI_ASKS = 3;
export async function loadOpenFigi(deps: S5Deps = {}): Promise<View<FigiRow>> {
  const key = keyOf("openfigi", deps);
  const base = { id: "openfigi:left-out", key: "feed:s5-openfigi", source: "OpenFIGI", host: OPENFIGI_HOST, lane: "feeds" as const, cadenceMs: 6 * HOUR, quota: "openfigi", budgetMs: 24_000, timeoutMs: 9000, off: null };
  const old = await keptRows<FigiRow>({ ...base, read: async () => null, parse: () => [] }, deps);
  const gap = deps.gapMs ?? (key ? 500 : 2600);
  return runReader<FigiRow[], FigiRow>({
    ...base,
    read: async (get, now) => {
      const candidates = await (deps.symbols ?? (() => leftOutSymbols(deps)))();
      const per = figiBatch(!!key);
      const next = figiNext(candidates, old, per * FIGI_ASKS, now);
      if (!next.length) return old.length ? old : null;
      const at = new Date(now).toISOString();
      const got: FigiRow[] = [];
      let answered = 0;
      for (let i = 0; i < next.length; i += per) {
        if (i > 0) {
          if (!(await another(deps, "openfigi", now))) break;
          await pause(gap);
        }
        const batch = next.slice(i, i + per);
        const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json", ...(key ? { "X-OPENFIGI-APIKEY": key } : {}) };
        const json = await get(OPENFIGI_URL, { method: "POST", body: figiBody(batch), headers });
        const rows = parseFigiRows(batch, json, at);
        if (json != null && Array.isArray(json)) answered++;
        got.push(...rows);
      }
      if (!answered) return null;
      const seen = new Set(got.map((r) => r.symbol));
      const keep = new Set(candidates);
      return [...got, ...old.filter((r) => !seen.has(r.symbol) && keep.has(r.symbol))].slice(0, 2000);
    },
    parse: (raw) => raw,
  }, deps);
}

// ------------------------------------------------------------------ NASA FIRMS: fire detections, the last day
export async function loadFirms(deps: S5Deps = {}): Promise<View<FireSummary>> {
  const key = keyOf("nasa-firms", deps);
  return runReader<FireSummary, FireSummary>({
    id: "nasa-firms:conus", key: "feed:s5-firms", source: "NASA FIRMS", host: FIRMS_HOST, lane: "feeds", cadenceMs: 3 * HOUR, quota: "nasa-firms", budgetMs: 20_000, timeoutMs: 15_000,
    off: key ? null : offText5("nasa-firms"),
    read: async (get, now) => {
      const text = await get(firmsUrl(key as string), { as: "text" });
      const dets = parseFirmsCsv(text);
      return dets ? fireSummary(dets, S5_CITIES, new Date(now).toISOString()) : null;
    },
    parse: (raw) => [raw],
  }, deps);
}

// ------------------------------------------------------------------ OpenAQ: PM2.5 at the monitor nearest each followed city
export type AirRow = { city: string; name: string; station: string; provider: string | null; distanceKm: number; locationId: number; sensorId: number; pm25: number | null; measuredAt: string | null; foundAt: string; readAt: string };
export async function loadOpenAq(deps: S5Deps = {}): Promise<View<AirRow>> {
  const key = keyOf("openaq", deps);
  const base = { id: "openaq:pm25", key: "feed:s5-openaq", source: "OpenAQ", host: OPENAQ_HOST, lane: "feeds" as const, cadenceMs: 3 * HOUR, quota: "openaq", budgetMs: 24_000, timeoutMs: 6000, off: key ? null : offText5("openaq") };
  const old = key ? await keptRows<AirRow>({ ...base, read: async () => null, parse: () => [] }, deps) : [];
  const gap = deps.gapMs ?? 1100;
  return runReader<AirRow[], AirRow>({
    ...base,
    read: async (get, now) => {
      const at = new Date(now).toISOString();
      const rows: AirRow[] = [];
      let asked = 0;
      const ask = async (url: string) => {
        if (asked && !(await another(deps, "openaq", now))) return undefined;
        if (asked++) await pause(gap);
        return get(url, { headers: openaqHeaders(key as string) });
      };
      for (const c of S5_CITIES) {
        const kept = old.find((r) => r.city === c.city);
        // The nearest monitor is looked up again once a week, or when none was found.
        let mon = kept && now - Date.parse(kept.foundAt) < 7 * DAY ? { locationId: kept.locationId, sensorId: kept.sensorId, station: kept.station, provider: kept.provider, distanceKm: kept.distanceKm, foundAt: kept.foundAt } : null;
        if (!mon) {
          const json = await ask(openaqLocationsUrl(c));
          if (json === undefined) break;
          const m = parseOpenaqLocations(json, c);
          if (m) mon = { ...m, foundAt: at };
        }
        if (!mon) continue;
        const latest = await ask(openaqLatestUrl(mon.locationId));
        if (latest === undefined) break;
        const v = parseOpenaqLatest(latest, mon.sensorId);
        rows.push({ city: c.city, name: c.name, ...mon, pm25: v?.pm25 ?? null, measuredAt: v?.measuredAt ?? null, readAt: at });
      }
      if (!rows.some((r) => r.pm25 != null)) return null;
      const seen = new Set(rows.map((r) => r.city));
      return [...rows, ...old.filter((r) => !seen.has(r.city))];
    },
    parse: (raw) => raw,
  }, deps);
}

// ------------------------------------------------------------------ CourtListener: new federal dockets naming followed companies
export async function loadCourtListener(deps: S5Deps = {}): Promise<View<Docket>> {
  const key = keyOf("courtlistener", deps);
  const cadenceMs = 2 * HOUR;
  const base = { id: "courtlistener:dockets", key: "feed:s5-courtlistener", source: "CourtListener", host: CL_HOST, lane: "feeds" as const, cadenceMs, quota: "courtlistener", budgetMs: 26_000, timeoutMs: 8000, off: key ? null : offText5("courtlistener") };
  const old = key ? await keptRows<Docket>({ ...base, read: async () => null, parse: () => [] }, deps) : [];
  // 5 requests a minute: 13 seconds between the two requests of a read.
  const gap = deps.gapMs ?? 13_000;
  return runReader<Docket[], Docket>({
    ...base,
    read: async (get, now) => {
      const markets = deps.markets ?? (await import("./universe-data.ts")).universe.markets;
      const names = companyNames(markets, CL_COMPANIES);
      const from = new Date(now - CL_DAYS_BACK * DAY).toISOString().slice(0, 10);
      const at = new Date(now).toISOString();
      const got: Docket[] = [];
      let answered = 0;
      for (const [i, batch] of clBatches(names, Math.floor(now / cadenceMs)).entries()) {
        if (i > 0) {
          if (!(await another(deps, "courtlistener", now))) break;
          await pause(gap);
        }
        const json = await get(clSearchUrl(batch.map((b) => b.name), from), { headers: clHeaders(key as string) });
        if (json != null && Array.isArray((json as { results?: unknown }).results)) answered++;
        got.push(...parseClDockets(json, batch, at));
      }
      if (!answered) return null;
      // Kept for 30 days from filing; the newest first.
      const cut = new Date(now - 30 * DAY).toISOString().slice(0, 10);
      const all = new Map<string, Docket>();
      for (const d of [...got, ...old]) if (d.filed >= cut && !all.has(d.id)) all.set(d.id, d);
      return [...all.values()].sort((a, b) => b.filed.localeCompare(a.filed) || a.company.localeCompare(b.company)).slice(0, 300);
    },
    parse: (raw) => raw,
  }, deps);
}

// ------------------------------------------------------------------ the collector's job (feeds lane, warm step "sources5")
type Job = { name: string; id: string; key: string; everyMs: number; budgetMs: number; run: (d: S5Deps) => Promise<FeedView<unknown>> };
const u = <T,>(p: Promise<FeedView<T>>) => p as Promise<FeedView<unknown>>;
export const S5_JOBS: readonly Job[] = [
  { name: "OpenFIGI left-out symbols", id: "openfigi", key: "feed:s5-openfigi", everyMs: 6 * HOUR, budgetMs: 25_000, run: (d) => u(loadOpenFigi(d)) },
  { name: "NASA FIRMS fire detections", id: "nasa-firms", key: "feed:s5-firms", everyMs: 3 * HOUR, budgetMs: 21_000, run: (d) => u(loadFirms(d)) },
  { name: "OpenAQ PM2.5", id: "openaq", key: "feed:s5-openaq", everyMs: 3 * HOUR, budgetMs: 25_000, run: (d) => u(loadOpenAq(d)) },
  { name: "CourtListener dockets", id: "courtlistener", key: "feed:s5-courtlistener", everyMs: 2 * HOUR, budgetMs: 27_000, run: (d) => u(loadCourtListener(d)) },
];
const isOff = (job: Job, deps: S5Deps) => s5ById(job.id)?.verdict === "off" && keyOf(job.id, deps) == null;

/**
 * A switched-off reader has no kept copy, and the feed check would call a warmed feed with no copy late for ever. So
 * the job leaves a marker under the reader's key (no data, the time, "off"), as sources round 4 does. A key that
 * already holds data is never touched.
 */
async function markOff(job: Job, deps: S5Deps, at: number): Promise<void> {
  try {
    const sql = await sqlOf(deps);
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${job.key}`;
    const kept = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { data?: unknown }) : null;
    if (kept?.data != null) return;
    await sql`insert into kv (key, value, at) values (${job.key}, ${JSON.stringify({ at, data: null, off: "no key set", every: job.everyMs })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  } catch {
    /* a convenience for the feed check only */
  }
}

/** Runs each reader while the step's deadline leaves room for its budget. A switched-off reader is always visited (it asks nothing). */
export async function warmSources5(until: number, deps: S5Deps = {}, jobs: readonly Job[] = S5_JOBS): Promise<string> {
  const parts: string[] = [];
  let short = false;
  const on = jobs.filter((j) => !isOff(j, deps));
  const from = on.length ? Math.floor((deps.now ?? Date.now()) / (30 * MIN)) % on.length : 0;
  const ordered = [...jobs.filter((j) => isOff(j, deps)), ...on.slice(from), ...on.slice(0, from)];
  for (const job of ordered) {
    const started = Date.now();
    const off = isOff(job, deps);
    if (!off && until - started < job.budgetMs + 2000) {
      parts.push(`${job.name} waits its turn`);
      short = true;
      continue;
    }
    const at = deps.now ?? started;
    const v = await safeFeed(job.run(deps), job.name);
    if (v.off) {
      parts.push(`${job.name} off (no key)`);
      if (deps.sql || (typeof process !== "undefined" && process.env?.DATABASE_URL)) await markOff(job, deps, at);
    } else if (v.note && /turned a request down/.test(v.note)) parts.push(`${job.name} paused after a refusal`);
    else if (v.note) {
      parts.push(`${job.name} not read this time`);
      short = true;
    } else parts.push(v.readAt != null && Date.parse(v.readAt) >= at - 1000 ? `${job.name} read` : `${job.name} up to date`);
  }
  return `sources round 5${short ? " partial" : ""}: ${parts.join("; ")}`;
}

// ------------------------------------------------------------------ health and the pages (kept copies only)
export type S5Health = { keys: KeyHealth5[]; readers: Array<{ name: string; state: string; readAt: string | null }>; openfigi: (FigiSummary & { readAt: string | null }) | null };
/** Names and yes/no only. No key value, length or fragment is read into the answer. */
export async function sources5Health(deps: S5Deps = {}): Promise<S5Health> {
  const { ensureEnvAliases } = await import("./outside/env-alias.ts");
  if (!deps.env) ensureEnvAliases();
  const env = deps.env ?? (typeof process !== "undefined" ? process.env : {});
  const d = { ...deps, storeOnly: true };
  const readers: S5Health["readers"] = [];
  let figi: S5Health["openfigi"] = null;
  for (const job of S5_JOBS) {
    const v = await safeFeed(job.run(d), job.name);
    readers.push({ name: job.name, state: v.off ? "off: no key set" : v.note ? v.note : v.readAt ? "read" : "not read yet", readAt: v.readAt });
    if (job.id === "openfigi" && v.data) figi = { ...figiSummary((v.data as ReaderOut<FigiRow>).rows), readAt: v.readAt };
  }
  // etherscan1 (2026-12-20): Etherscan's two readers (their own warm job, etherscan.server.ts), from their kept copies.
  readers.push(...(await (await import("./etherscan.server.ts")).etherscanReaders({ ...d, env }).catch(() => [])));
  return { keys: keyHealth5(env, S5_SOURCES), readers, openfigi: figi };
}

export type S5Reading<T> = { data: T | null; readAt: string | null; off: string | null; note: string | null };
const reading = <Row, T>(v: View<Row>, pick: (rows: Row[]) => T | null): S5Reading<T> => ({ data: v.data ? pick(v.data.rows) : null, readAt: v.readAt, off: v.off, note: v.note });
/** What the Hazards block, the Catalysts tab and the Sources page show: kept copies only, no outside request. */
export async function sources5View(deps: S5Deps = {}) {
  const d = { ...deps, storeOnly: true };
  const [fires, air, dockets, figi] = await Promise.all([
    safeFeed(loadFirms(d), "NASA FIRMS"), safeFeed(loadOpenAq(d), "OpenAQ"), safeFeed(loadCourtListener(d), "CourtListener"), safeFeed(loadOpenFigi(d), "OpenFIGI"),
  ]);
  return {
    fires: reading(fires, (rows) => rows[0] ?? null),
    air: reading(air, (rows) => rows),
    dockets: reading(dockets, (rows) => rows),
    figi: reading(figi, (rows) => ({ ...figiSummary(rows), examples: rows.filter((r) => r.verdict === "trades").slice(0, 8).map((r) => ({ symbol: r.symbol, name: r.name, type: r.securityType })) })),
  };
}
export type Sources5View = Awaited<ReturnType<typeof sources5View>>;
