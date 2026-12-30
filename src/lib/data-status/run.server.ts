// The collector's data-status steps (datafound stage A). Store only, no outside request except where a step says so.
//
//   "data status"   about once an hour: reads every dataset of the registry (registry.ts) with its own small probes,
//                   inside the step's budget, and writes one data_status row per dataset (migration 0087).
//   "daily check"   the daily health check, run here when what it last stored is over DAILY_DUE_HOURS old. It is
//                   normally run by GitHub Actions at 13:40 UTC; from 2026-12-08 to 2026-12-12 no Actions run started (a
//                   GitHub billing failure) and nothing else ran it. It sends no outside request (each tab's loader runs
//                   with outside requests refused), so it fits any lane. The SOURCE WATCH is not a collector step: its
//                   connection checks reach about 229 hosts, the exchanges among them, and the lanes' rule is one owner
//                   lane per host with the bets lane the only caller of the exchanges (jobs/lanes.ts). It stays on
//                   GitHub Actions (collect.yml every half hour, sources.yml daily); its age is a dead-man check.
//   "saved copies"  the Under $10 lists and the Explosive board kept in kv ("saved-copy:<part>") every SAVED_EVERY_HOURS,
//                   so /api/snapshot can still hand the GitHub job a good copy when a live read fails. The GitHub job
//                   now stores its copy in the database (snapdb, saved_snapshots) instead of committing; the files
//                   committed before (public/snapshots/) stay the last resort for when the database does not answer.
import { DATASETS, judgeDataset, judgeNulls, lateAt, stateAtRead, nullSql, nullWords, STATE_ACTION, STATE_WORDS, statusSentence, type DataState, type Judged, type NullShares, type Probed } from "./registry.ts";
import { DEAD_MEN, deadManChecks } from "./dead-man.ts";
import type { BudgetRow } from "./budgets.ts";
import { DEFAULT_RULE, KEEP_RULES, megabytes } from "./retention.ts";
import type { AgeCheck } from "../health.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** The data-status step runs when its newest row is at least this old. */
export const STATUS_EVERY_MIN = 55;
/** One probe's own limit. */
export const PROBE_MS = 4_000;
/** Probes run this many at a time. */
export const PROBE_PARALLEL = 4;
/** The daily check runs here when what it last stored is older than this. */
export const DAILY_DUE_HOURS = 26;
export const SAVED_EVERY_HOURS = 6;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work.finally(() => timer && clearTimeout(timer)),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what}: no answer within ${Math.round(ms / 1000)} s`)), Math.max(0, ms));
    }),
  ]);
}

const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 120);

/** Every probe of one dataset. A failed newest probe makes the dataset unread; a failed coverage or rule is left out. */
async function probe(sql: Sql, d: (typeof DATASETS)[number], until: number, nullHistory: ReadonlyArray<NullShares> = []): Promise<Probed> {
  const left = () => Math.min(PROBE_MS, until - Date.now());
  let newest: string | null;
  try {
    const [row] = await within(sql.query<{ newest: unknown }>(d.newest), left(), "newest");
    const v = row?.newest;
    newest = v == null ? null : v instanceof Date ? v.toISOString() : String(v);
  } catch (e) {
    return { newest: null, error: short(e) };
  }
  let coverage: Probed["coverage"] = null;
  if (d.coverage && until - Date.now() > 1_000) {
    try {
      const [row] = await within(sql.query<{ n: unknown; of: unknown }>(d.coverage.sql), left(), "coverage");
      coverage = { n: num(row?.n), of: num(row?.of) };
    } catch {
      coverage = null;
    }
  }
  const findings: NonNullable<Probed["findings"]> = [];
  for (const v of d.validity ?? []) {
    if (until - Date.now() < 1_000) break;
    try {
      const [row] = await within(sql.query<{ bad: unknown; which?: unknown }>(v.sql), left(), v.id);
      findings.push({ id: v.id, level: v.level ?? "red", text: row?.which ? `${v.text}: ${String(row.which).slice(0, 400)}` : v.text, bad: num(row?.bad) ?? 0 });
    } catch {
      /* a rule that cannot run says nothing; the newest probe decides whether the dataset was read */
    }
  }
  // dataaudit11 G2: the empty share of each named column in the recent rows, against the last week's checks.
  let nulls: NullShares | null = null;
  if (d.nulls && until - Date.now() > 1_000) {
    try {
      const [row] = await within(sql.query<Record<string, unknown>>(nullSql(d.nulls)), left(), "empty shares");
      const j = judgeNulls(d.nulls, row, nullHistory);
      nulls = j.shares;
      findings.push(...j.findings);
    } catch {
      nulls = null;
    }
  }
  return { newest, coverage, findings, nulls };
}

/** Each dataset's stored empty shares of the last seven days, oldest first (none before migration 0260: read through to_jsonb). */
async function nullHistoryOf(sql: Sql): Promise<Map<string, NullShares[]>> {
  const rows = await sql<{ dataset: string; s: unknown }>`select dataset, to_jsonb(d) -> 'null_shares' as s from data_status d where checked_at > now() - interval '7 days' order by checked_at`.catch(() => [] as Array<{ dataset: string; s: unknown }>);
  const out = new Map<string, NullShares[]>();
  for (const r of rows) {
    const s = asJson<NullShares | null>(r.s);
    if (!s || typeof s !== "object" || !Number.isFinite(Number(s.n))) continue;
    out.set(r.dataset, [...(out.get(r.dataset) ?? []), s]);
  }
  return out;
}

/** One pass over every dataset inside the budget; those not reached are marked unread. */
export async function checkDatasets(sql: Sql, until: number, now = Date.now()): Promise<Judged[]> {
  const out = new Map<string, Judged>();
  const queue = [...DATASETS];
  // dataaudit10 D1: the owner's switches a "waiting" row names, read once (history/switches.ts switchOn).
  const keys = [...new Set(DATASETS.map((d) => d.waitsOn).filter((k): k is string => !!k))];
  const { switchOn } = await import("../history/switches.ts");
  const on = new Set((await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`.catch(() => [])).filter((r) => switchOn(r.value)).map((r) => r.key));
  const history = DATASETS.some((d) => d.nulls) ? await nullHistoryOf(sql) : new Map<string, NullShares[]>();
  const worker = async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      const p: Probed = until - Date.now() < 1_500 ? { newest: null, error: "not reached inside the step's time" } : await probe(sql, d, until, history.get(d.id) ?? []);
      out.set(d.id, judgeDataset(d, p, now, on));
    }
  };
  await Promise.all(Array.from({ length: PROBE_PARALLEL }, worker));
  return DATASETS.map((d) => out.get(d.id)!);
}

/** The collector step "data status". */
export async function runDataStatus(sql: Sql, opts: { until: number; force?: boolean }): Promise<string> {
  if (!opts.force) {
    const [last] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(checked_at))) / 60 as age from data_status`;
    const age = num(last?.age);
    if (age != null && age < STATUS_EVERY_MIN) return `data status fresh (${Math.round(age)} min old)`;
  }
  const rows = await checkDatasets(sql, opts.until);
  // One statement, the rows as one JSON array (no driver-specific array encoding).
  const payload = rows.map((r) => ({ dataset: r.id, state: r.state, newest_at: r.newestAt, age_hours: r.ageHours, lag: r.lag, coverage_n: r.coverageN, coverage_of: r.coverageOf, findings: r.findings, null_shares: r.nulls ?? null }));
  try {
    await sql.query(
      `insert into data_status (dataset, state, newest_at, age_hours, lag, coverage_n, coverage_of, findings, null_shares)
       select dataset, state, newest_at, age_hours, lag, coverage_n, coverage_of, coalesce(findings, '[]'::jsonb), null_shares
       from jsonb_to_recordset($1::jsonb) as x(dataset text, state text, newest_at timestamptz, age_hours float8, lag int, coverage_n int, coverage_of int, findings jsonb, null_shares jsonb)`,
      [JSON.stringify(payload)],
    );
  } catch {
    // Before migration 0260 is applied: the row without its empty shares.
    await sql.query(
      `insert into data_status (dataset, state, newest_at, age_hours, lag, coverage_n, coverage_of, findings)
       select dataset, state, newest_at, age_hours, lag, coverage_n, coverage_of, coalesce(findings, '[]'::jsonb)
       from jsonb_to_recordset($1::jsonb) as x(dataset text, state text, newest_at timestamptz, age_hours float8, lag int, coverage_n int, coverage_of int, findings jsonb)`,
      [JSON.stringify(payload)],
    );
  }
  const late = rows.filter((r) => r.state === "late" || r.state === "stopped").map((r) => r.id);
  const unread = rows.filter((r) => r.state === "unread").length;
  // "late" and "stopped" are the datasets' states, not the step's: the note stays clear of the failure words
  // (collector-budget.ts FAILED_NOTE), so a late store never marks the collector's own run as failed.
  return `data status: ${rows.length} datasets checked, ${late.length} behind${late.length ? ` (${late.slice(0, 6).join(", ")}${late.length > 6 ? ", …" : ""})` : ""}${unread ? `, ${unread} not measured` : ""}`;
}

export type StatusRow = Judged & { checkedAt: string };

/** The newest row per dataset (last three days), for the Data status view. */
export async function loadDataStatus(sql: Sql): Promise<{ at: string | null; rows: StatusRow[]; changes: Array<{ dataset: string; from: string; to: string; at: string }> }> {
  const rows = await sql<{ dataset: string; checked_at: string; state: string; newest_at: string | null; age_hours: number | null; lag: number | null; coverage_n: number | null; coverage_of: number | null; findings: unknown; null_shares: unknown }>`
    select distinct on (dataset) dataset, checked_at::text as checked_at, state, newest_at::text as newest_at, age_hours, lag, coverage_n, coverage_of, findings, to_jsonb(d) -> 'null_shares' as null_shares
    from data_status d where checked_at > now() - interval '3 days' order by dataset, checked_at desc`;
  // State changes in the last week, newest first: when a store went late and when it came back.
  const changes = await sql<{ dataset: string; from: string; to: string; at: string }>`
    select dataset, prev as from, state as to, checked_at::text as at from (
      select dataset, state, checked_at, lag(state) over (partition by dataset order by checked_at) as prev
      from data_status where checked_at > now() - interval '7 days') t
    where prev is not null and prev <> state order by checked_at desc limit 40`.catch(() => []);
  const at = rows.map((r) => r.checked_at).sort().pop() ?? null;
  return {
    at,
    rows: rows.map((r) => ({
      id: r.dataset,
      state: r.state as Judged["state"],
      newestAt: r.newest_at,
      ageHours: num(r.age_hours),
      lag: num(r.lag),
      coverageN: num(r.coverage_n),
      coverageOf: num(r.coverage_of),
      findings: asJson<Judged["findings"]>(r.findings) ?? [],
      nulls: asJson<NullShares | null>(r.null_shares) ?? null,
      text: "",
      checkedAt: r.checked_at,
    })),
    changes,
  };
}

// ---------------------------------------------------------------- dead-man ages for /api/health

/** Hours since each dead-man job last wrote (null when it never has). One kv read, one data_status read. */
export async function deadManAges(sql: Sql, now = Date.now()): Promise<Record<string, number | null>> {
  const keys = DEAD_MEN.flatMap((d) => (d.kv ? [d.kv] : []));
  const rows = await sql<{ key: string; age: number | null }>`select key, extract(epoch from (now() - at)) / 3600 as age from kv where key = any(${keys}::text[])`.catch(() => [] as Array<{ key: string; age: number | null }>);
  const ages: Record<string, number | null> = {};
  for (const d of DEAD_MEN) if (d.kv) ages[d.id] = num(rows.find((r) => r.key === d.kv)?.age);
  const [status] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(checked_at))) / 3600 as age from data_status`.catch(() => [] as Array<{ age: number | null }>);
  ages["data-status-age"] = num(status?.age);
  const [stance] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) / 3600 as age from sent_runs`.catch(() => [] as Array<{ age: number | null }>);
  ages["bet-stance-age"] = num(stance?.age);
  // The macro snapshot: the newer of the database copy (snapdb, macro.yml) and the file built into the site; its own
  // stamp says when it was taken.
  try {
    const taken = Date.parse((await (await import("../saved-snapshots.server.ts")).macroCopy({ sql, now })).takenAt);
    ages["macro-snapshot-age"] = Number.isFinite(taken) ? Math.max(0, (now - taken) / 3600_000) : null;
  } catch {
    ages["macro-snapshot-age"] = null;
  }
  return ages;
}

export async function deadManBlock(sql: Sql, now = Date.now()) {
  return deadManChecks(await deadManAges(sql, now));
}

// ---------------------------------------------------------------- the daily checks as a collector step

async function kvAgeHours(sql: Sql, key: string): Promise<number | null> {
  const [row] = await sql<{ age: number | null }>`select extract(epoch from (now() - at)) / 3600 as age from kv where key = ${key}`;
  return num(row?.age);
}

const due = (age: number | null) => age == null || age > DAILY_DUE_HOURS;
const ageWord = (age: number | null) => (age == null ? "none stored" : `${Math.round(age)} h old`);

/** The idle check: the step's note when the daily check is not due, else null. One kv read. */
export async function dailyCheckIdle(sql: Sql): Promise<string | null> {
  const age = await kvAgeHours(sql, "daily-health");
  return due(age) ? null : `daily check not due (last one ${ageWord(age)})`;
}

/** The collector step "daily check": the daily health check when it is due, inside the step's deadline. */
export async function runDailyCheck(sql: Sql, until: number): Promise<string> {
  const age = await kvAgeHours(sql, "daily-health");
  if (!due(age)) return `daily check not due (last one ${ageWord(age)})`;
  const left = until - Date.now() - 15_000;
  if (left < 30_000) return "daily check waits for a run with more time";
  try {
    const server = await import("../health-daily.server.ts");
    const deps = await server.siteDeps();
    const r = await within(server.runDailyHealth(sql, { ...deps, tabsMs: Math.min(server.TABS_MS, left - 10_000) }), left, "daily check");
    return `daily check written by the collector (last one ${ageWord(age)}; ${r.level})`;
  } catch (e) {
    return `daily check not written (${short(e)})`;
  }
}

// ---------------------------------------------------------------- saved copies

export type SavedPart = "under-10" | "explosive";
export const SAVED_KEY = (part: SavedPart) => `saved-copy:${part}`;

/** The live read of one part, as /api/snapshot answers it; null when it is empty (an empty read never replaces a copy). */
export async function readLivePart(part: SavedPart): Promise<Record<string, unknown> | null> {
  if (part === "explosive") {
    const { loadExplosiveBoard } = await import("../explosive-board.server.ts");
    const load = await loadExplosiveBoard();
    return load.board?.rows?.length ? { savedAt: new Date().toISOString(), ...load } : null;
  }
  const [{ loadCheapRecord }, { loadCheapGrowth }] = await Promise.all([import("../cheap-forward.server.ts"), import("../cheap-growth.server.ts")]);
  const [board, growth] = await Promise.all([loadCheapRecord(), loadCheapGrowth()]);
  return board?.day && growth?.lists?.length ? { savedAt: new Date().toISOString(), board, growth } : null;
}

/** The kept copy of one part, or null. */
export async function readSavedCopy(sql: Sql, part: SavedPart): Promise<Record<string, unknown> | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SAVED_KEY(part)}`.catch(() => [] as Array<{ value: unknown }>);
  const v = row ? asJson<Record<string, unknown>>(row.value) : null;
  return v && typeof v === "object" ? v : null;
}

/** The collector step "saved copies": each part whose copy is SAVED_EVERY_HOURS old, inside the deadline. */
export async function runSavedCopies(sql: Sql, until: number): Promise<string> {
  const notes: string[] = [];
  for (const part of ["under-10", "explosive"] as const) {
    const age = await kvAgeHours(sql, SAVED_KEY(part));
    if (age != null && age < SAVED_EVERY_HOURS) {
      notes.push(`${part} fresh`);
      continue;
    }
    if (until - Date.now() < 8_000) {
      notes.push(`${part} waits for the next run`);
      continue;
    }
    try {
      const live = await within(readLivePart(part), until - Date.now() - 3_000, part);
      if (!live) {
        notes.push(`${part} empty (old copy kept)`);
        continue;
      }
      await sql`insert into kv (key, value, at) values (${SAVED_KEY(part)}, ${JSON.stringify(live)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
      notes.push(`${part} kept`);
    } catch (e) {
      notes.push(`${part} not read (old copy kept: ${short(e)})`);
    }
  }
  return `saved copies: ${notes.join(", ")}`;
}

// ---------------------------------------------------------------- the Data status view


export type StatusViewRow = {
  id: string;
  name: string;
  what: string;
  state: DataState;
  stateWords: string;
  action: string;
  newestAt: string | null;
  ageHours: number | null;
  lag: number | null;
  rule: string;
  coverage: string | null;
  findings: Judged["findings"];
  /** dataaudit11 G2: the empty share of each watched column in the recent rows, in words; null when not measured. */
  nulls: string | null;
  usedBy: string;
  source: string;
  waiting: string | null;
  checkedAt: string | null;
  /** tabs13: when the dataset turns late if nothing newer is stored (registry.ts lateAt); null without an age rule. */
  lateAt: string | null;
};

export type DataStatusView = {
  at: string | null;
  sentence: string;
  rows: StatusViewRow[];
  changes: Array<{ dataset: string; from: string; to: string; at: string }>;
  deadMen: AgeCheck[];
  budgets: BudgetRow[];
  lanes: boolean | null;
  unused: Array<{ name: string; usedBy: string }>;
  /** Measured size of each dataset's tables, biggest first, with its keep rule now and as proposed (retention.ts). */
  sizes: SizeRow[];
  /** The owner's switches for steps that would make new requests (history/switches.ts); off until switched on. */
  switches: Array<{ name: string; on: boolean; words: string }>;
  /** pipeline2: rows turned away at the door in the last 7 days, by store and source (ingest/door.server.ts). Null when not read. */
  quarantine: import("../ingest/door.server.ts").QuarantineSource[] | null;
  /** pipeline4: the same rows counted by the guard that turned them away ("door" for the door's own shape rules). */
  guards?: Array<{ guard: string; n: number }> | null;
  /** pipeline4: everything stuck (datasets past twice their rule, repo-built files past their cadence), red first on the page. */
  stuck?: import("../freshness/stuck.server.ts").StuckBlock | null;
  /** pipeline4: the nightly reconciliation as last kept (reconcile/reconcile.server.ts). */
  reconcile?: import("../reconcile/reconcile.ts").ReconcileView | null;
  /** pipeline4: each repo-built file's freshness as last judged (freshness/repo-files.server.ts). */
  repoFiles?: import("../freshness/repo-files.server.ts").RepoFilesView | null;
  /** pipeline3: who asked /api/health in the last day, by kind of caller and answer. */
  healthCallers: Array<{ caller: string; kind: string; n: number }> | null;
  /** pipeline3: each tab's chain source → store → page with the measured lag at each hop (freshness-chain.ts). */
  freshness: Awaited<ReturnType<typeof import("../freshness-chain.server.ts").chainView>> | null;
};

export type SizeRow = { name: string; bytes: number; size: string; projected: string | null; now: string; proposed: string };

/** Each dataset's measured size from the catalog, plus a projection for the two bar stores that are still filling. Pure over its inputs. */
export function sizeRows(tableBytes: ReadonlyMap<string, number>, fill: { marketstack?: { stored: number; target: number }; tiingo?: { stored: number; target: number } }): SizeRow[] {
  const proj = (id: string, bytes: number): string | null => {
    const f = id === "marketstack-history" ? fill.marketstack : id === "tiingo-history" ? fill.tiingo : undefined;
    return f && f.stored > 0 && f.target > f.stored ? `about ${megabytes((bytes / f.stored) * f.target)} when all ${f.target.toLocaleString("en-US")} are stored (the average so far times the target)` : null;
  };
  return DATASETS.map((d) => {
    const bytes = d.tables.reduce((a, t) => a + (tableBytes.get(t) ?? 0), 0);
    const rule = KEEP_RULES[d.id] ?? DEFAULT_RULE;
    return { name: d.name, bytes, size: megabytes(bytes), projected: proj(d.id, bytes), now: rule.now, proposed: rule.proposed };
  }).sort((a, b) => b.bytes - a.bytes);
}

async function loadSizes(sql: Sql): Promise<SizeRow[]> {
  const rows = await sql<{ t: string; b: number }>`select c.relname as t, pg_total_relation_size(c.oid)::float8 as b from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = current_schema()`;
  const fill = async (q: Promise<Array<{ s: number; t: number }>>) => q.then((r) => ({ stored: Number(r[0]?.s ?? 0), target: Number(r[0]?.t ?? 0) })).catch(() => undefined);
  const [marketstack, tiingo] = await Promise.all([
    fill(sql<{ s: number; t: number }>`select (select count(*) from marketstack_bars)::int as s, (select count(*) from marketstack_queue where hist_status in ('todo', 'stored'))::int as t`),
    fill(sql<{ s: number; t: number }>`select (select count(*) from tiingo_bars)::int as s, (select count(*) from tiingo_frame)::int as t`),
  ]);
  return sizeRows(new Map(rows.map((r) => [r.t, Number(r.b)])), { marketstack, tiingo });
}

const ruleWords = (d: (typeof DATASETS)[number]): string =>
  d.rule.kind === "sessions" ? `at most ${d.rule.sessions} market session${d.rule.sessions === 1 ? "" : "s"} behind` : d.rule.kind === "hours" ? `at most ${d.rule.hours < 48 ? `${d.rule.hours} hours` : `${Math.round(d.rule.hours / 24)} days`} old` : `no age rule: ${d.rule.why}`;

/** Everything the Data status view shows, from the store only (no outside request). */
export async function dataStatusView(sql: Sql): Promise<DataStatusView> {
  const [stored, deadMen, budgets, lanes, sizes, switches] = await Promise.all([
    loadDataStatus(sql).catch(() => ({ at: null, rows: [] as StatusRow[], changes: [] })),
    deadManBlock(sql).catch(() => [] as AgeCheck[]),
    (async () => {
      const [{ networkBlock }, { quotaCounts }, { budgetRows }] = await Promise.all([import("../net-tally.server.ts"), import("../ingest/quota.server.ts"), import("./budgets.ts")]);
      const [net, counts] = await Promise.all([networkBlock(sql).catch(() => null), quotaCounts(sql)]);
      const rows = budgetRows(net?.quotas ?? [], counts);
      // Marketstack's own line (marketstack3): used today and this month against the stop, the month's projected end
      // and the 15-year history done N of M with its ETA, from the same arithmetic the step spends by.
      const ms = rows.find((r) => r.id === "marketstack");
      if (ms) {
        const pace = await import("../marketstack.server.ts").then((m) => m.marketstackPace(sql)).catch(() => null);
        if (pace) ms.used = pace.text;
      }
      // Google News's own line (media5): paused until, used today and this hour of the caps, each caller's share.
      const gn = rows.find((r) => r.id === "google-news");
      if (gn) {
        const [{ googleNewsStatus }, { gnStatusLine }] = await Promise.all([import("../outside/google-news.server.ts"), import("../outside/google-news.ts")]);
        const st = await googleNewsStatus(sql).catch(() => null);
        if (st) {
          gn.used = gnStatusLine(st);
          gn.published = "none published; the host answered 429 on 2026-12-08 under a few hundred searches a day, and on 12-22 to the third search in 65 minutes";
          if (st.paused) gn.level = "amber";
        }
      }
      return rows;
    })().catch(() => [] as BudgetRow[]),
    // The lanes switch as jobs/run-lane.server.ts readJobsMode reads it (kv "jobs-mode"; off when not stored).
    (async () => {
      const [row] = await sql<{ lanes: unknown }>`select value->'lanes' as lanes from kv where key = 'jobs-mode'`;
      return row?.lanes === true || row?.lanes === "true";
    })().catch(() => null),
    loadSizes(sql).catch(() => [] as SizeRow[]),
    import("../history/switches.ts").then((m) => m.switchLines(sql)).catch(() => [] as DataStatusView["switches"]),
  ]);
  const quarantine = await import("../ingest/door.server.ts").then(async (m) => m.bySource(await m.quarantineCounts(sql))).catch(() => null);
  const guards = await import("../guards/guards.server.ts").then((m) => m.guardCounts(sql)).catch(() => null);
  const stuck = await import("../freshness/stuck.server.ts").then((m) => m.stuckBlock(sql)).catch(() => null);
  const reconcile = await import("../reconcile/reconcile.server.ts").then((m) => m.loadReconcile(sql)).catch(() => null);
  const repoFiles = await import("../freshness/repo-files.server.ts").then((m) => m.loadRepoFiles(sql)).catch(() => null);
  const healthCallers = await import("../health-callers.server.ts").then((m) => m.healthCallers(sql)).catch(() => null);
  const freshness = await import("../freshness-chain.server.ts").then((m) => m.chainView(sql)).catch(() => null);
  const byId = new Map(stored.rows.map((r) => [r.id, r]));
  const switchKey = new Map<string, string>(Object.values((await import("../history/switches.ts")).SWITCHES).map((w) => [w.name, w.key]));
  const switchedOn = new Set(switches.filter((w) => w.on).map((w) => switchKey.get(w.name)).filter((k): k is string => !!k));
  const rows: StatusViewRow[] = DATASETS.map((d) => {
    const r = byId.get(d.id);
    // tabs17: brought up to now, so a dataset past its limit since the hourly check reads late, not fresh.
    const state: DataState = r ? stateAtRead(d, r.state, r.newestAt ?? null, Date.now()) : "unread";
    const coverage = r && r.coverageN != null ? `${r.coverageN.toLocaleString("en-US")}${r.coverageOf != null ? ` of ${r.coverageOf.toLocaleString("en-US")}` : ""}${d.coverage ? ` (${d.coverage.of})` : ""}` : null;
    return {
      id: d.id, name: d.name, what: d.what, state, stateWords: r ? STATE_WORDS[state] : "not checked yet", action: r ? STATE_ACTION[state] : "the data-status step has not reached it yet",
      newestAt: r?.newestAt ?? null, ageHours: r?.ageHours ?? null, lag: r?.lag ?? null, rule: ruleWords(d), coverage, findings: r?.findings ?? [], nulls: nullWords(r?.nulls),
      usedBy: d.usedBy, source: d.source, waiting: d.waitsOn && switchedOn.has(d.waitsOn) ? null : (d.waiting ?? null), checkedAt: r?.checkedAt ?? null, lateAt: lateAt(d.rule, r?.newestAt ?? null),
    };
  });
  const judged = stored.rows.filter((r) => DATASETS.some((d) => d.id === r.id));
  return {
    at: stored.at,
    sentence: judged.length ? statusSentence(judged) : "No data-status check is stored yet: the collector's data-status step writes one about once an hour after the migration is applied.",
    rows,
    changes: stored.changes,
    deadMen,
    budgets,
    lanes,
    unused: DATASETS.filter((d) => /^nothing/.test(d.usedBy)).map((d) => ({ name: d.name, usedBy: d.usedBy })),
    sizes,
    switches,
    quarantine,
    guards,
    stuck,
    reconcile,
    repoFiles,
    healthCallers,
    freshness,
  };
}
