// Free sources, round 1 of 10 (owner 2026-12-24: "10 rounds of trying to add as many free sources as possible").
// Three keyless readers, each a ReaderSpec (ingest/reader.ts) run through runReader: one host each, polite requests
// (one at a time per host), a day's pause after any 403/418/429/451 or challenge and no retry, never another host or
// client, the last good copy kept on a failure, the shared quota taken BEFORE each request (ingest/quota.ts), and the
// rows checked before they replace the kept copy. They are asked ONLY by the collector's warm step (feeds lane, job
// "src1"); pages and the outside readers read the kept copies (storeOnly). Nothing here is a signal: each reading is
// context, in no score and no pick. Terms, limits and budgets: src1/catalog.ts; research/src1/audit.md.
//
// Requests a day: Chicago Fed 2 | Sleeper 1 (players file) + 24 (add and drop lists every 2 hours) | RocketLaunch.Live 8.
// Sleeper's and the Chicago Fed's terms allow non-commercial use only: both switch off when SITE_NONCOMMERCIAL=0.
import { FeedRefused, makeGetter, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { runReader, type ReaderOut, type ReaderSpec } from "./ingest/reader.ts";
import { SITE_NONCOMMERCIAL } from "./site-terms.ts";
import { s1ById, S1_SOURCES } from "./src1/catalog.ts";
import {
  CFLMI_CSV, CFLMI_HOST, cflmiLatest, parseCflmiTable, type CflmiMonth,
  SLEEPER_HOST, SLEEPER_PLAYERS, sleeperTrendingUrl, parseSleeperPlayers, parseSleeperTrending, nameTrends, type SleeperPlayer, type SleeperTrend, type SleeperTrendRow,
  RLL_HOST, RLL_NEXT5, parseRllNext, type RllLaunch,
} from "./src1/parse.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type S1Deps = FeedDeps & { /** Tests only: stands in for site-terms.ts SITE_NONCOMMERCIAL. */ nonCommercial?: boolean };
type View<Row> = FeedView<ReaderOut<Row>>;

export const PERSONAL_OFF = "Off: this source's terms allow non-commercial use only, and the site is marked commercial (SITE_NONCOMMERCIAL=0).";
const offFor = (id: string, deps: S1Deps): string | null => (s1ById(id)?.personal && !(deps.nonCommercial ?? SITE_NONCOMMERCIAL) ? PERSONAL_OFF : null);

/** Takes a further request of one read from the quota; false = spent (as sources5.server.ts another()). */
async function another(deps: S1Deps, quota: string, now: number): Promise<boolean> {
  if (deps.fetch || typeof process === "undefined" || !process.env?.DATABASE_URL) return true;
  const [{ getSql }, q] = await Promise.all([import("./db.ts"), import("./ingest/quota.server.ts")]);
  return (await q.takeQuota(deps.sql ?? (await getSql()), quota, now)).ok;
}
async function keptRows<Row>(spec: ReaderSpec<unknown, Row>, deps: S1Deps): Promise<Row[]> {
  if (deps.storeOnly) return [];
  return (await safeFeed(runReader({ ...spec, read: async () => null }, { ...deps, storeOnly: true }), spec.source)).data?.rows ?? [];
}

// ------------------------------------------------------------------ Chicago Fed Labor Market Indicators
export const CFLMI_SPEC = (deps: S1Deps): ReaderSpec<string, CflmiMonth> => ({
  id: "chicagofed:cflmi", key: "feed:s1-cflmi", source: "Federal Reserve Bank of Chicago (Labor Market Indicators)", host: CFLMI_HOST, lane: "feeds",
  cadenceMs: 12 * HOUR, conditional: true, quota: "cflmi", budgetMs: 12_000, timeoutMs: 9000, off: offFor("cflmi", deps),
  read: async (get) => {
    const csv = await get(CFLMI_CSV, { as: "text" });
    return typeof csv === "string" ? csv : null;
  },
  parse: (raw) => parseCflmiTable(raw),
  checks: [
    { id: "forecast", level: "reject", test: (rows) => (rows.some((r) => r.forecast != null) ? null : "no month carries an unemployment rate forecast (the table's layout may have changed)") },
    { id: "range", level: "reject", test: (rows) => (rows.every((r) => r.forecast == null || (r.forecast >= 2 && r.forecast <= 20)) ? null : "a forecast outside 2% to 20%") },
  ],
});
export const loadCflmi = (deps: S1Deps = {}): Promise<View<CflmiMonth>> => runReader(CFLMI_SPEC(deps), deps);

// ------------------------------------------------------------------ Sleeper
const SLEEPER_SOURCE = "Sleeper";
export const SLEEPER_TRENDING_SPEC = (deps: S1Deps): ReaderSpec<{ add: SleeperTrend[]; drop: SleeperTrend[] }, SleeperTrend & { kind: "add" | "drop" }> => ({
  id: "sleeper:trending", key: "feed:s1-sleeper-trending", source: SLEEPER_SOURCE, host: SLEEPER_HOST, lane: "feeds",
  cadenceMs: 2 * HOUR, quota: "sleeper", budgetMs: 12_000, timeoutMs: 8000, off: offFor("sleeper", deps),
  read: async (get, now) => {
    const add = parseSleeperTrending(await get(sleeperTrendingUrl("add")));
    if (!(await another(deps, "sleeper", now))) return add.length ? { add, drop: [] } : null;
    const drop = parseSleeperTrending(await get(sleeperTrendingUrl("drop")));
    return add.length || drop.length ? { add, drop } : null;
  },
  parse: (raw) => [...raw.add.map((t) => ({ ...t, kind: "add" as const })), ...raw.drop.map((t) => ({ ...t, kind: "drop" as const }))],
  checks: [{ id: "rows", level: "reject", test: (rows) => (rows.length ? null : "an empty list") }],
});
export const loadSleeperTrending = (deps: S1Deps = {}) => runReader(SLEEPER_TRENDING_SPEC(deps), deps);

export const SLEEPER_PLAYERS_SPEC = (deps: S1Deps, keep: () => Promise<Set<string>>): ReaderSpec<unknown, SleeperPlayer> => {
  let ids = new Set<string>();
  return {
    id: "sleeper:players", key: "feed:s1-sleeper-players", source: SLEEPER_SOURCE, host: SLEEPER_HOST, lane: "feeds",
    // Sleeper's docs: the players file "is intended only to be used once per day at most".
    cadenceMs: DAY, quota: "sleeper", budgetMs: 25_000, timeoutMs: 20_000, off: offFor("sleeper", deps),
    read: async (get) => {
      ids = await keep();
      return await get(SLEEPER_PLAYERS);
    },
    parse: (raw) => parseSleeperPlayers(raw, ids),
    checks: [{ id: "rows", level: "reject", test: (rows) => (rows.length >= 20 ? null : `only ${rows.length} players kept (the file holds thousands)`) }],
  };
};
export async function loadSleeperPlayers(deps: S1Deps = {}): Promise<View<SleeperPlayer>> {
  const keep = async () => new Set((await keptRows(SLEEPER_TRENDING_SPEC(deps) as unknown as ReaderSpec<unknown, SleeperTrend>, deps)).map((t) => t.id));
  return runReader(SLEEPER_PLAYERS_SPEC(deps, keep), deps);
}

// ------------------------------------------------------------------ RocketLaunch.Live
export const RLL_SPEC: ReaderSpec<unknown, RllLaunch> = {
  id: "rocketlaunch:next5", key: "feed:s1-rocketlaunch", source: "RocketLaunch.Live", host: RLL_HOST, lane: "feeds",
  cadenceMs: 3 * HOUR, quota: "rocketlaunch", budgetMs: 10_000, timeoutMs: 8000,
  read: async (get) => await get(RLL_NEXT5),
  parse: (raw) => parseRllNext(raw),
  checks: [{ id: "rows", level: "reject", test: (rows) => (rows.length ? null : "no launch listed") }],
};
export const loadRocketLaunch = (deps: S1Deps = {}) => runReader(RLL_SPEC, deps);

// ------------------------------------------------------------------ the collector's job (feeds lane, warm job "src1")
type Job = { name: string; /** The catalogue id the per-source switch names (src1/catalog.ts). */ id?: string; budgetMs: number; run: (d: S1Deps) => Promise<FeedView<unknown>> };
const u = <T,>(p: Promise<FeedView<T>>) => p as Promise<FeedView<unknown>>;
// The trending lists before the players file, so the file keeps the names of the players just listed.
export const S1_JOBS: readonly Job[] = [
  { name: "Chicago Fed labor indicators", id: "cflmi", budgetMs: 13_000, run: (d) => u(loadCflmi(d)) },
  { name: "Sleeper trending", id: "sleeper", budgetMs: 13_000, run: (d) => u(loadSleeperTrending(d)) },
  { name: "Sleeper players", id: "sleeper", budgetMs: 26_000, run: (d) => u(loadSleeperPlayers(d)) },
  { name: "RocketLaunch.Live", id: "rocketlaunch", budgetMs: 11_000, run: (d) => u(loadRocketLaunch(d)) },
];

/**
 * The switch (kv "src1-mode"): the readers ask nothing until the integrator has run the dry probe once and then
 * /api/jobs?mode=src1-on, so each new host's first request is the probe. mode=src1-off stops them again.
 */
export const SRC1_MODE_KEY = "src1-mode";
/**
 * The per-source switch (src2, 2026-12-25): `mode=src1-on&only=sleeper,rocketlaunch` switches on just those
 * catalogue ids, so sources whose probe was ok can read while another is fixed. With no `only`, every source is on
 * (as before). Ids not in the catalogue are dropped; a list with none left is refused.
 */
export type Src1Mode = { on: boolean; only: string[] | null };
async function src1Mode(deps: S1Deps): Promise<Src1Mode> {
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SRC1_MODE_KEY}`;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { on?: boolean; only?: unknown } | null;
    const only = Array.isArray(v?.only) ? v.only.filter((x): x is string => typeof x === "string" && s1ById(x) != null) : null;
    return { on: v?.on === true, only: only && only.length ? only : null };
  } catch {
    return { on: false, only: null };
  }
}
export async function src1On(deps: S1Deps = {}): Promise<boolean> {
  return (await src1Mode(deps)).on;
}
/** The ids switched on, or null for all of them (read only while src1On is true). */
export async function src1Only(deps: S1Deps = {}): Promise<string[] | null> {
  return (await src1Mode(deps)).only;
}
/** The `only` argument as given ("a,b"), cut to catalogue ids. Null = every source; [] = none known. Pure. */
export function parseOnly(arg: string | null | undefined): string[] | null {
  if (arg == null || !arg.trim()) return null;
  return [...new Set(arg.split(",").map((x) => x.trim().toLowerCase()).filter((x) => s1ById(x) != null))];
}
export async function setSrc1Mode(on: boolean, deps: S1Deps = {}, onlyArg: string | null = null): Promise<{ ok: boolean; on: boolean; only?: string[]; note?: string }> {
  const only = on ? parseOnly(onlyArg) : null;
  if (only && !only.length) return { ok: false, on: false, note: `no source named; known ids: ${S1_SOURCES.map((x) => x.id).join(", ")}` };
  const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
  await sql`insert into kv (key, value, at) values (${SRC1_MODE_KEY}, ${JSON.stringify({ on, ...(only ? { only } : {}), at: new Date(deps.now ?? Date.now()).toISOString() })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return only ? { ok: true, on, only } : { ok: true, on };
}

/** The round's kept-copy keys (src1/catalog.ts). */
export const S1_KEYS: readonly string[] = S1_SOURCES.flatMap((x) => x.keys);
/**
 * While switched off, each key with no data gets a marker (no data, the time, "off"), as sources4's markOff does, so
 * the feed check counts the feed as accounted for rather than late. A key that already holds data is never touched.
 */
async function markWaiting(deps: S1Deps): Promise<void> {
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const at = deps.now ?? Date.now();
    for (const key of S1_KEYS) {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
      const v = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { data?: unknown } | null) : null;
      if (v?.data != null) continue;
      await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify({ at, data: null, off: "waiting for the dry probe (src1)", every: DAY })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    }
  } catch {
    /* a convenience for the feed check only */
  }
}

/** Each reader in turn while the step's deadline leaves room for its whole budget; a fresh copy asks nothing. */
export async function warmSrc1(until: number, deps: S1Deps = {}, jobs: readonly Job[] = S1_JOBS, on: () => Promise<boolean> = () => src1On(deps), onlyIds: () => Promise<string[] | null> = () => src1Only(deps)): Promise<string> {
  if (!(await on())) {
    await markWaiting(deps);
    return "free sources round 1: off until the dry probe has answered and /api/jobs?mode=src1-on is run";
  }
  const only = await onlyIds();
  if (only) await markWaiting(deps);
  const parts: string[] = [];
  let short = false;
  for (const job of jobs) {
    if (only && job.id && !only.includes(job.id)) {
      parts.push(`${job.name} off (not switched on)`);
      continue;
    }
    const started = Date.now();
    if (until - started < job.budgetMs + 2000) {
      parts.push(`${job.name} waits its turn`);
      short = true;
      continue;
    }
    const at = deps.now ?? started;
    const v = await safeFeed(job.run(deps), job.name);
    if (v.off) parts.push(`${job.name} off`);
    else if (v.note && /turned a request down|refus/i.test(v.note)) parts.push(`${job.name} paused after a refusal`);
    else if (v.note) {
      parts.push(`${job.name} not read this time`);
      short = true;
    } else parts.push(v.readAt != null && Date.parse(v.readAt) >= at - 1000 ? `${job.name} read` : `${job.name} up to date`);
  }
  // src4 (register 2026-12-25-src4-sleeper-props-pre-kickoff-forward): the pre-kickoff Sleeper snapshot on the Props
  // lines, from the store only, right after this turn's reads (a few database rows; never an outside request).
  if (deps.sql && (!only || only.includes("sleeper")) && until - Date.now() > 3000) {
    const m = await import("./src4/sleeper-props.server.ts");
    const now = deps.now ?? Date.now();
    parts.push(`${await m.writeSleeperProps(deps.sql, { now })}${await m.gradeSleeperProps(deps.sql, now)}`);
  }
  return `free sources round 1${short ? " partial" : ""}: ${parts.join("; ")}`;
}

// ------------------------------------------------------------------ pages (kept copies only, no outside request)
type Kept<T> = { data: T | null; readAt: string | null; note: string | null; off: string | null };
const kept = <R, T>(v: View<R>, f: (rows: R[]) => T): Kept<T> => ({ data: v.data ? f(v.data.rows) : null, readAt: v.readAt, note: v.note, off: v.off });
export type Src1View = {
  labour: Kept<{ latest: CflmiMonth | null; previous: CflmiMonth | null; months: CflmiMonth[] }>;
  trending: Kept<{ add: SleeperTrendRow[]; drop: SleeperTrendRow[] }>;
  players: Kept<{ injured: number }>;
  launches: Kept<RllLaunch[]>;
};
export async function src1View(deps: S1Deps = {}): Promise<Src1View> {
  const d = { ...deps, storeOnly: true };
  const [labour, trending, players, launches] = await Promise.all([
    safeFeed(loadCflmi(d), "Chicago Fed"),
    safeFeed(loadSleeperTrending(d), SLEEPER_SOURCE),
    safeFeed(loadSleeperPlayers(d), SLEEPER_SOURCE),
    safeFeed(loadRocketLaunch(d), "RocketLaunch.Live"),
  ]);
  const people = players.data?.rows ?? [];
  return {
    labour: kept(labour, (rows) => ({ ...cflmiLatest(rows), months: rows.slice(-6) })),
    trending: kept(trending, (rows) => ({ add: nameTrends(rows.filter((r) => r.kind === "add"), people), drop: nameTrends(rows.filter((r) => r.kind === "drop"), people) })),
    players: kept(players, (rows) => ({ injured: rows.filter((r) => r.injury).length })),
    launches: kept(launches, (rows) => rows),
  };
}

/** Health: each reader's state from its kept copy. No request. */
export async function src1Health(deps: S1Deps = {}): Promise<Array<{ id: string; name: string; state: string; readAt: string | null }>> {
  const v = await src1View(deps);
  const st = (k: Kept<unknown>) => (k.off ? k.off : k.note ? k.note : k.readAt ? "read" : "not read yet");
  return [
    { id: "cflmi", name: s1ById("cflmi")!.name, state: st(v.labour), readAt: v.labour.readAt },
    { id: "sleeper", name: "Sleeper trending lists", state: st(v.trending), readAt: v.trending.readAt },
    { id: "sleeper", name: "Sleeper players file", state: st(v.players), readAt: v.players.readAt },
    { id: "rocketlaunch", name: s1ById("rocketlaunch")!.name, state: st(v.launches), readAt: v.launches.readAt },
  ];
}

// ------------------------------------------------------------------ the dry probe (cron secret, run once in a DB window)
export type ProbeLine = { id: string; host: string; url: string; outcome: string; rows: number; sample: unknown; head?: string[] };
/**
 * The first live request to each new source: one read of each address through the same polite getter the readers
 * use, parsed by the same parser, and NOTHING stored (no kv, no quota row, no store). A refusal is reported as
 * "refused <status>: stop", for the integrator to add the host to the refused list. Personal-use sources are skipped
 * while the site is marked commercial.
 */
export async function probeSrc1(deps: S1Deps = {}, onlyArg: string | null = null): Promise<{ ok: boolean; at: string; lines: ProbeLine[] }> {
  const only = parseOnly(onlyArg);
  const now = deps.now ?? Date.now();
  const get = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 15_000, Date.now() + 60_000);
  const lines: ProbeLine[] = [];
  const one = async (id: string, host: string, url: string, as: "json" | "text", parse: (raw: unknown) => unknown[], head?: (raw: string) => string[]) => {
    if (only && !only.includes(id)) return;
    if (offFor(id, deps)) return void lines.push({ id, host, url, outcome: "skipped: site marked commercial", rows: 0, sample: null });
    try {
      const raw = await get(url, { as });
      if (raw == null) return void lines.push({ id, host, url, outcome: "no answer (not 200, or timed out)", rows: 0, sample: null });
      const rows = parse(raw);
      lines.push({ id, host, url, outcome: rows.length ? "ok" : "answered, but nothing parsed (check the head)", rows: rows.length, sample: rows.slice(0, 3), ...(head && typeof raw === "string" ? { head: head(raw) } : {}) });
    } catch (e) {
      lines.push({ id, host, url, outcome: e instanceof FeedRefused ? `refused ${e.status}: stop, add ${host} to the refused list` : `error: ${String((e as Error)?.message ?? e).slice(0, 120)}`, rows: 0, sample: null });
    }
  };
  await one("cflmi", CFLMI_HOST, CFLMI_CSV, "text", (raw) => parseCflmiTable(String(raw)), (raw) => raw.split(/\r?\n/).slice(0, 3).map((l) => l.slice(0, 300)));
  await one("sleeper", SLEEPER_HOST, sleeperTrendingUrl("add"), "json", (raw) => parseSleeperTrending(raw));
  await one("rocketlaunch", RLL_HOST, RLL_NEXT5, "json", (raw) => parseRllNext(raw));
  return { ok: lines.length > 0 && lines.every((l) => l.outcome === "ok" || l.outcome.startsWith("skipped")), at: new Date(now).toISOString(), lines };
}

export { S1_SOURCES };
