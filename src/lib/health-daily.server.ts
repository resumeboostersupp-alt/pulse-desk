// Gathers the daily health check's facts from the database and the files built into the site, judges them
// (health-daily.ts), and keeps the result in kv "daily-health" and a 90-day summary in kv "daily-health-log".
//
// NO OUTSIDE REQUEST. Every fact is read from the database or from files in the build. The tabs' loaders are called
// inside withoutOutside (no-outside.ts), so a loader that would read live data is refused before anything is sent and
// is reported as such. Nothing is collected, graded or deleted here; the only writes are the two kv rows above and the
// Database section's daily size snapshot (kv "db-health-sizes", db-health.server.ts).
//
// Imports of the app's own modules are lazy and can be replaced (Deps), so health-daily.server.test.ts can run the
// whole check under plain Node against PGlite with fakes for everything built by the bundler.
import { FEED_MAX_AGE_HOURS } from "./source-watch.ts";
import type { Sql } from "./db.ts";
import { appendLog, feedStoreAt, judgeDaily, poisonIn, redSince, type DailyFacts, type DailyHealth, type DailyLogEntry, type FeedFacts, type KindFacts, type ResultFile, type TabSmoke } from "./health-daily.ts";
import { lastClosedSession } from "./nyse-calendar.ts";
import type { PriceKind } from "./feed-freshness.ts";
import { PAUSE_KEYS, readPauses, type SourceWatch } from "./source-watch.ts";
import { CONNECTIONS } from "./connections.ts";

// dataaudit8 H1: the host of each connection, so a hold on a gated host is known as one here as in the source watch.
const HOST_OF = new Map(CONNECTIONS.map((c) => [c.id, c.host]));
import { withoutOutside } from "./no-outside.ts";

export const DAILY_KEY = "daily-health";
export const DAILY_LOG_KEY = "daily-health-log";
/** Each tab loader's own limit, and all of them together: the route must end well inside the host's 300 s. */
export const TAB_MS = 20_000;
export const TABS_MS = 150_000;

/** One tab's loader, called with outside requests refused. Answers what the tab would show. */
export type TabLoader = { id: string; name: string; load: (sql: Sql) => Promise<unknown> };

export type Deps = {
  /** The register's entries, as research/register.json holds them. */
  register: () => Promise<Array<{ id: string; [k: string]: unknown }>>;
  /** The ledger: register id → its results file, read through the shared word lists. */
  ledger: () => Promise<{ ids: string[]; verdictOf: (id: string, entries: Array<{ id: string }>) => Promise<{ verdict: string; file: string | null }> }>;
  /** A results file's module, for its generatedAt. */
  openFile: (file: string) => Promise<Record<string, unknown> | null>;
  macroTakenAt: () => Promise<string | null>;
  universeSize: () => Promise<number | null>;
  lastFullMonth: (now: Date) => string;
  /** Names of the sign-up keys that are set on the host (never their values). */
  keysSet: () => string[];
  tickMs: number;
  tabs: TabLoader[];
  /** All tab loaders together; TABS_MS when not given. */
  tabsMs?: number;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const numOr = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

async function kvGet<T>(sql: Sql, key: string): Promise<{ value: T; ageHours: number | null } | null> {
  const [row] = await sql<{ value: unknown; age: number | null }>`select value, extract(epoch from (now() - at)) / 3600 as age from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), ageHours: numOr(row.age) } : null;
}

async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** A query that may fail on its own (a table not there yet) without stopping the check. */
/**
 * Estimates rows a grader closes on purpose, with no grading owed (green1, 2026-12-19; read from each grader):
 *  - an earlier daily row of the same event, closed when its last row before the event is graded (c4-explode, c5-cal:
 *    outcome {"ungraded": "superseded by a later row before the report|event"});
 *  - an after-hours snapshot slot kept for the page only (after-hours-snap: outcome {"notGraded": ...});
 *  - an NFL injury row that turned out not to be a case of the test (he played, not a new absence, team did not
 *    play) or a quarterback row the test leaves out (nfl-injury-benefit: outcome {"kind": "not a case" | "qb"}).
 * They used to count as "voided", which turned four healthy records red (39 of 39, 68 of 90, 122 of 215, 55 of 55).
 */
export const FORWARD_CLOSED_BY_DESIGN = `(coalesce(outcome->>'ungraded', '') like 'superseded%' or outcome ? 'notGraded' or coalesce(outcome->>'kind', '') in ('not a case', 'qb'))`;
/**
 * Rows graded with the result in the outcome, not in the hit column: an after-hours snapshot's per-stock rows
 * (outcome.rows, non-empty) and an NFL injury case where the ranking and the depth chart agree (outcome.kind "case",
 * nothing to score). These are gradings, not voids.
 */
/**
 * audit13 2026-12-23: the day records graded whole, with the result in the outcome and the hit column left empty by
 * design: the drivers record (drivers.server.ts: {n, gainBase, gainMom, ys, ps}), the Explosive board's day
 * (explosive-board.server.ts: {gradedAt, arm, panel, assets}) and the options activity base (options-activity.server.ts:
 * {n, mean, missing, rets}). Their real voids say so in the outcome ({gaveUp} past 30 days; {noPrice} with no price
 * read). Every graded day of the three was counted as voided: "drivers-day: 4 of 4 graded in the last week were
 * voided", explosive-board-day 4 of 4, opt-base 5 of 5 (daily check 2026-12-23 05:00Z).
 */
export const DAY_RECORD_KINDS = ["drivers-day", "explosive-board-day", "opt-base"] as const;
export const FORWARD_GRADED_WITHOUT_HIT = `(case when jsonb_typeof(outcome->'rows') = 'array' then jsonb_array_length(outcome->'rows') > 0 else false end or coalesce(outcome->>'kind', '') = 'case'
  or (kind in (${DAY_RECORD_KINDS.map((k) => `'${k}'`).join(", ")}) and outcome is not null and not (outcome ? 'gaveUp' or outcome ? 'noPrice')))`;

async function safe<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch {
    return fallback;
  }
}

const dateOf = (mod: Record<string, unknown> | null): string | null => {
  if (!mod) return null;
  for (const v of Object.values(mod)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      const d = o.generatedAt ?? o.ranAt ?? o.takenAt;
      if (typeof d === "string" && Number.isFinite(Date.parse(d))) return d;
    }
  }
  return null;
};

async function smoke(sql: Sql, tab: TabLoader, limitMs: number): Promise<TabSmoke> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${Math.round(limitMs / 1000)} s`)), limitMs);
  });
  const run = await withoutOutside(() => Promise.race([tab.load(sql), timeout]));
  if (timer) clearTimeout(timer);
  const ms = Date.now() - started;
  if (!run.ok) return { id: tab.id, name: tab.name, ok: false, ms, error: run.error instanceof Error ? run.error.message : "it threw", empty: false, poison: [], live: run.refused > 0 };
  const value = run.value;
  const unavailable = value && typeof value === "object" && "unavailable" in value ? (value as { unavailable?: unknown }).unavailable : null;
  if (typeof unavailable === "string" && unavailable) return { id: tab.id, name: tab.name, ok: false, ms, error: unavailable, empty: false, poison: [], live: run.refused > 0 };
  return { id: tab.id, name: tab.name, ok: true, ms, error: null, empty: value == null, poison: poisonIn(value), live: run.refused > 0 };
}

/** Reads every fact the check needs. Read-only. */
export async function gatherFacts(sql: Sql, deps: Deps, now: Date = new Date()): Promise<DailyFacts & { keysSet: string[] }> {
  const at = now.getTime();
  const session = lastClosedSession(at);

  // 1. Collector
  const [last] = await safe(() => sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) / 60 as age from collector_runs where note <> 'started'`, [{ age: null }]);
  const runs = await safe(() => sql<{ at: string; ms: number | null; ok: boolean; note: string }>`select at::text as at, ms, ok, note from collector_runs where note <> 'started' and at > now() - interval '24 hours' order by at desc limit 400`, []);
  const [started] = await safe(() => sql<{ n: number }>`select count(*)::int as n from collector_runs where note = 'started' and at > now() - interval '24 hours'`, [{ n: 0 }]);

  // 2. Stores
  const [screen] = await safe(() => sql<{ day: string | null }>`select max(day)::text as day from screen_days`, [{ day: null }]);
  const [screenN] = screen?.day ? await safe(() => sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${screen.day}::date`, [{ n: 0 }]) : [{ n: null }];
  const [crypto] = await safe(() => sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) / 60 as age from price_points where kind = 'crypto'`, [{ age: null }]);
  const [stocks] = await safe(() => sql<{ day: string | null }>`select (max(at) at time zone 'UTC')::date::text as day from price_points where kind <> 'crypto'`, [{ day: null }]);
  const [entries] = await safe(() => sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'entry' and made_at > now() - interval '5 days' and slot like ${`${session}|%`}`, [{ n: null as unknown as number }]);
  const plays = await safe(() => kvGet<{ asOf?: string }>(sql, "plays"), null);
  const spikes = await safe(() => kvGet<{ day?: string }>(sql, "spikes"), null);
  const challenge = await safe(() => kvGet<{ history?: Array<{ day?: string }> }>(sql, "challenge"), null);
  const history = Array.isArray(challenge?.value?.history) ? challenge!.value.history : [];
  const challengeDay = history.map((h) => (typeof h?.day === "string" ? h.day : "")).sort().pop() || null;

  // 3. Forward records. "Voided": graded in the last week with no hit, not counting rows written already graded, rows
  // closed by design (FORWARD_CLOSED_BY_DESIGN: no grading was owed, so they are left out of both counts) or rows
  // graded with their result kept in the outcome rather than the hit column (FORWARD_GRADED_WITHOUT_HIT).
  const recent = `graded_at > now() - interval '7 days' and graded_at > made_at + interval '1 minute' and not coalesce(${FORWARD_CLOSED_BY_DESIGN}, false)`;
  const kinds = await safe(
    () => sql.query<{ kind: string; age: number | null; overdue: number; voided7: number; graded7: number }>(
      `select kind,
        extract(epoch from (now() - max(made_at))) / 3600 as age,
        count(*) filter (where graded_at is null and due_at < now() - interval '3 days')::int as overdue,
        count(*) filter (where ${recent} and hit is null and not coalesce(${FORWARD_GRADED_WITHOUT_HIT}, false))::int as voided7,
        count(*) filter (where ${recent})::int as graded7
      from estimates group by kind order by kind`,
      [],
    ),
    [],
  );
  const forward: KindFacts[] = kinds.map((k) => ({ kind: k.kind, newestAgeHours: numOr(k.age), overdue: Number(k.overdue) || 0, voided7: Number(k.voided7) || 0, graded7: Number(k.graded7) || 0 }));

  // 4. Sources
  const watch = await safe(() => kvGet<SourceWatch>(sql, "source-watch"), null);
  const pauseRows = await safe(() => sql<{ key: string; value: unknown; at: string | null }>`select key, value, at::text as at from kv where key = any(${Object.keys(PAUSE_KEYS)}::text[])`, []);
  const pauses = readPauses(pauseRows.map((r) => ({ ...r, value: asJson<unknown>(r.value) })), at, (id) => HOST_OF.get(id));
  const before = await safe(() => kvGet<{ keysSet?: unknown }>(sql, DAILY_KEY), null);
  const keysSetBefore = Array.isArray(before?.value?.keysSet) ? (before!.value.keysSet as unknown[]).filter((k): k is string => typeof k === "string") : null;
  const keysSet = deps.keysSet();

  // 5. Results and copy
  const entriesList = await safe(() => deps.register(), []);
  const ledger = await deps.ledger();
  const files: ResultFile[] = [];
  for (const id of ledger.ids) {
    const out = await safe(() => ledger.verdictOf(id, entriesList), { verdict: "see results file", file: null });
    const generatedAt = out.file ? dateOf(await safe(() => deps.openFile(out.file as string), null)) : null;
    files.push({ registerId: id, file: out.file, generatedAt, verdict: out.verdict });
  }

  // 5b. Price feeds (feed audit 2026-12-05): the newest stored board read with each quote's trade time, the options
  // collector's last write, and the kept-copy feeds' last figures. Read-only, from kv.
  const boardRows = await safe(() => sql<{ key: string; value: unknown }>`select key, value from kv where key like 'board-quotes:v1:%'`, []);
  let board: FeedFacts["board"] = null;
  for (const r of boardRows) {
    const v = asJson<{ at?: unknown; rows?: unknown }>(r.value);
    const atMs = typeof v?.at === "number" && Number.isFinite(v.at) ? v.at : null;
    if (atMs == null || !Array.isArray(v?.rows) || (board && board.at >= atMs)) continue;
    const rows = (v.rows as Array<Record<string, unknown>>).flatMap((q) =>
      q && typeof q.id === "string" && (q.kind === "equity" || q.kind === "crypto" || q.kind === "fx" || q.kind === "futures")
        ? [{ id: q.id, symbol: typeof q.symbol === "string" ? q.symbol : q.id, kind: q.kind as PriceKind, asOf: typeof q.asOf === "number" && Number.isFinite(q.asOf) && q.asOf > 0 ? q.asOf : null }]
        : [],
    );
    board = { at: atMs, rows };
  }
  const [options] = await safe(() => sql<{ at: number | null }>`select extract(epoch from at) * 1000 as at from kv where key = 'options-chains'`, [{ at: null }]);
  const storeRows = await safe(() => sql<{ key: string; value: unknown }>`select key, value from kv where key like 'feed:%'`, []);
  const stores = storeRows.map((r) => {
    const v = asJson<{ at?: unknown; pausedAt?: unknown; builtAt?: unknown }>(r.value);
    const atMs = feedStoreAt(v);
    const pausedAt = typeof v?.pausedAt === "number" && Number.isFinite(v.pausedAt) ? v.pausedAt : null;
    const limitHours = FEED_MAX_AGE_HOURS[r.key];
    return { key: r.key, at: atMs, paused: pausedAt != null && at - pausedAt < 86400_000, ...(limitHours ? { limitHours } : {}) };
  });
  const feeds: FeedFacts = { board, optionsAt: numOr(options?.at), stores };

  // 6. Tabs, one at a time, each with its own time limit, all inside TABS_MS so the route ends well inside the host's
  // limit. A tab not reached in time is listed as not checked (amber), never as passed.
  const tabs: TabSmoke[] = [];
  const tabsEnd = Date.now() + (deps.tabsMs ?? TABS_MS);
  for (const tab of deps.tabs) {
    const left = tabsEnd - Date.now();
    if (left < 2_000) {
      tabs.push({ id: tab.id, name: tab.name, ok: true, ms: 0, error: null, empty: true, poison: [], live: false, skipped: true });
      continue;
    }
    tabs.push(await smoke(sql, tab, Math.min(TAB_MS, left)));
  }

  return {
    now: at,
    collector: { lastFinishedAgeMin: numOr(last?.age), runs: runs.map((r) => ({ at: r.at, ms: numOr(r.ms), ok: !!r.ok, note: String(r.note ?? "") })), started: Number(started?.n) || 0, tickMs: deps.tickMs },
    stores: {
      screenDay: screen?.day ?? null,
      screenCount: numOr(screenN?.n),
      universe: await safe(() => deps.universeSize(), null),
      cryptoAgeMin: numOr(crypto?.age),
      stockLastDay: stocks?.day ?? null,
      entriesForSession: numOr(entries?.n),
      playsAsOf: typeof plays?.value?.asOf === "string" ? plays.value.asOf : null,
      lastFullMonth: deps.lastFullMonth(now),
      hoursIntoMonth: (now.getUTCDate() - 1) * 24 + now.getUTCHours(),
      spikesDay: typeof spikes?.value?.day === "string" ? spikes.value.day : null,
      challengeDay,
      closes: await safe(async () => {
        const c = await (await import("./closes-daily.server.ts")).readStats(sql);
        return c ? { ready: c.ready, stocks: c.stocks, day: c.day } : null;
      }, null),
    },
    forward,
    sources: { watch: watch?.value ?? null, watchAgeHours: watch?.ageHours ?? null, pauses, keysSet, keysSetBefore },
    results: { files, registerIds: entriesList.map((e) => e.id), ledgerIds: ledger.ids, macroTakenAt: await safe(() => deps.macroTakenAt(), null) },
    tabs,
    feeds,
    quality: await (async () => {
      try {
        const [{ loadQualityReport }, { judgeQuality }] = await Promise.all([import("./data-quality.server.ts"), import("./data-quality.ts")]);
        return judgeQuality(await loadQualityReport(sql), Date.now(), pauses);
      } catch {
        return undefined;
      }
    })(),
    latency: await safe(async () => {
      const { readLatency } = await import("./stored-answer.server.ts");
      const { latencyDay, latencyRows } = await import("./latency.ts");
      return latencyRows(await readLatency(sql, [latencyDay(at), latencyDay(at - 86400_000)]));
    }, []),
    audit: await safe(async () => (await import("./price-audit.server.ts")).loadPriceAudit(sql), null),
    database: await (async () => {
      try {
        return await (await import("./db-health.server.ts")).readDbFacts(sql, at);
      } catch (error) {
        const { emptyDbFacts } = await import("./db-health.ts");
        return emptyDbFacts(at, error instanceof Error ? error.message : "the read failed");
      }
    })(),
    nflSeason: await safe(async () => {
      const [{ loadNflSeason }, { nflSeasonFacts }] = await Promise.all([import("./nfl-season.server.ts"), import("./nfl-season-health.ts")]);
      const season = await loadNflSeason({ sql });
      const core = await kvGet<{ data?: { matchups?: Array<{ id: string; season: number; played: boolean; kickoff: number | null }> } | null }>(sql, "nfl-desk-core");
      return nflSeasonFacts(season, Array.isArray(core?.value?.data?.matchups) ? core!.value.data!.matchups! : null);
    }, undefined),
    // fresh1: the staleness alarm from the same ages /api/health reads (tab-freshness.server.ts).
    staleness: await safe(async () => {
      const [tf, { readAgeBook }] = await Promise.all([import("./tab-freshness.ts"), import("./tab-freshness.server.ts")]);
      const alarms = tf.staleAlarms(tf.judgeTabs(await readAgeBook(sql, at)).tabs);
      return { alarms, text: tf.staleAlarmText(alarms) };
    }, null),
    // algo21: tests due within two weeks, by date or by count, that no running judge will read. Counts only.
    looksUnjudged: entriesList.length
      ? await safe(async () => {
          const [{ looksUnjudged }, { verdictState }] = await Promise.all([import("./algo21/counted.server.ts"), import("./test-ledger.ts")]);
          const open = new Set(files.filter((x) => verdictState(x.verdict) === "open").map((x) => x.registerId));
          // audit33: the tests whose day went by with no answer written down, kept for the Data status page. Never an answer itself.
          await safe(async () => (await import("./audit33/dated.server.ts")).keepPassedDays(sql, at, entriesList, (id) => open.has(id)), null);
          return looksUnjudged(sql, at, { entries: entriesList, open: (id) => open.has(id) });
        }, null)
      : null,
    keysSet,
  };
}

export type StoredDaily = DailyHealth & { keysSet: string[]; redSince: Record<string, string> };

/** Runs the whole check, stores the result and the log, and returns it. */
export async function runDailyHealth(sql: Sql, deps: Deps, now: Date = new Date()): Promise<StoredDaily> {
  const facts = await gatherFacts(sql, deps, now);
  const health = judgeDaily(facts);
  const kept = await safe(() => kvGet<DailyLogEntry[]>(sql, DAILY_LOG_KEY), null);
  const log = appendLog(kept?.value ?? [], health);
  const stored: StoredDaily = { ...health, keysSet: facts.keysSet, redSince: redSince(log, health) };
  // Today's table sizes, so tomorrow's check can say how fast each grows (one snapshot a UTC day, 14 kept).
  if (facts.database && !facts.database.error) {
    const [{ keepSizes }, { snapshotOf }] = await Promise.all([import("./db-health.server.ts"), import("./db-health.ts")]);
    await safe(() => keepSizes(sql, snapshotOf(facts.database!)), undefined);
  }
  await kvPut(sql, DAILY_KEY, stored);
  await kvPut(sql, DAILY_LOG_KEY, log);
  return stored;
}

/** The last stored result and log, read only. */
export async function loadDailyHealth(sql: Sql): Promise<{ health: StoredDaily | null; ageHours: number | null; log: DailyLogEntry[] }> {
  const h = await safe(() => kvGet<StoredDaily>(sql, DAILY_KEY), null);
  const l = await safe(() => kvGet<DailyLogEntry[]>(sql, DAILY_LOG_KEY), null);
  // The stored result re-read against today's accepted refusals (feeds round 3): no stale red for a refusal accepted since.
  const { reconcileAccepted } = await import("./health-daily.ts");
  const { PAUSE_KEYS } = await import("./source-watch.ts");
  const health = h?.value && Array.isArray(h.value.items) ? reconcileAccepted(h.value, PAUSE_KEYS) : (h?.value ?? null);
  return { health, ageHours: h?.ageHours ?? null, log: Array.isArray(l?.value) ? l!.value : [] };
}

/**
 * The real dependencies, as the deployed site has them. Bundler-only imports (register.json as text) live here, so
 * the test can pass its own. Each tab loader is the server function's own reader of stored data.
 */
export async function siteDeps(): Promise<Deps> {
  const [{ LEDGER, verdictFor }, { openResultsFile }, { TICK_MS }, { lastFullMonth }, { KEYED }, { ensureEnvAliases }] = await Promise.all([
    import("./test-ledger.ts"),
    import("./test-figures.server.ts"),
    import("./function-limits.ts"),
    import("./buy-window.ts"),
    import("./connections.ts"),
    import("./outside/env-alias.ts"),
  ]);
  const tabs: TabLoader[] = [
    { id: "record", name: "Record", load: async () => (await import("@/lib/ledger.server")).trackRecord() },
    { id: "screener", name: "Screener", load: async () => (await import("@/lib/ledger.server")).screenBoard() },
    { id: "register", name: "Model: the register of tests", load: async () => (await import("@/lib/model.functions")).registeredTests() },
    { id: "source-watch", name: "Sources: the source watch", load: async (sql) => (await import("@/lib/source-watch.server")).loadSourceWatch(sql) },
    { id: "source-history", name: "Model: each source's history", load: async (sql) => (await import("@/lib/source-watch.server")).loadSourceHistory(sql) },
    { id: "plays", name: "Plays", load: async (sql) => (await sql`select value, at::text as at from kv where key = 'plays'`)[0] ?? null },
    { id: "spikes", name: "Volume spikes", load: async (sql) => (await sql`select value, at::text as at from kv where key = 'spikes'`)[0] ?? null },
    { id: "challenge", name: "Pretend account", load: async (sql) => (await sql`select value, at::text as at from kv where key = 'challenge'`)[0] ?? null },
    { id: "cheap", name: "Under $10", load: async () => (await import("@/lib/cheap-forward.server")).loadCheapRecord() },
    { id: "picks", name: "Picks", load: async () => (await import("@/lib/picks.server")).loadPicks() },
    { id: "model-portfolio", name: "Model portfolio", load: async () => (await import("@/lib/model-portfolio.server")).loadModelPortfolio() },
    { id: "options", name: "Options", load: async () => (await import("@/lib/options-activity.server")).loadOptionsBoard() },
    { id: "cheap-growth", name: "Under $10 business notes", load: async () => (await import("@/lib/cheap-growth.server")).loadCheapGrowth() },
    { id: "analyst-insider", name: "Analyst forecasts and insider trades", load: async () => (await import("@/lib/analyst-insider.server")).loadAnalystInsider() },
    { id: "weather-forward", name: "Weather forward record", load: async () => (await import("@/lib/weather-forward.server")).loadWeatherForwardRecord() },
    { id: "bets", name: "Bets: the exchanges' lists", load: async (sql) => (await import("@/lib/bets-health.server")).betsPicture(sql) },
    { id: "props", name: "Props records", load: async (sql) => ({ book: await (await import("@/lib/props-book-line.server")).loadPropsBookView(sql), gate: await (await import("@/lib/props-gate.server")).loadPropsGateView(sql) }) },
    { id: "daily-health", name: "This check's own stored result", load: async (sql) => loadDailyHealth(sql) },
  ];
  return {
    register: async () => {
      const raw = (await import("../../research/register.json?raw")).default as string;
      return ((JSON.parse(raw) as { entries?: Array<{ id: string }> }).entries ?? []).filter((e) => typeof e?.id === "string");
    },
    ledger: async () => ({ ids: Object.keys(LEDGER), verdictOf: async (id, entries) => { const o = await verdictFor(id, entries); return { verdict: o.verdict, file: o.file }; } }),
    openFile: openResultsFile,
    macroTakenAt: async () => (await (await import("./saved-snapshots.server.ts")).macroCopy()).takenAt ?? null,
    universeSize: async () => (await import("./universe-data.ts")).universe.markets.length,
    lastFullMonth,
    keysSet: () => {
      ensureEnvAliases();
      return [...new Set(KEYED.map((k) => k.env))].filter((env) => !!process.env[env]?.trim());
    },
    tickMs: TICK_MS,
    tabs,
  };
}
