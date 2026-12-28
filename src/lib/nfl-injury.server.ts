// NFL injury news and who gains: the page view, the collector step and the grading of the forward record
// 2026-12-08-nfl-injury-benefit-forward (version inj-v1). The pure parts are in nfl-injury.ts.
//
// WHAT IS READ, AND HOW OFTEN (github.com only, nflverse release files; the host the NFL desk already reads):
//   injury report      no request of its own: the NFL desk's core loader (nfl-data.server.ts, kv "nfl-desk-core") reads
//                      nflverse's injuries file at most every 6 hours; nflverse rewrites it once a day near 07:00 UTC
//                      (release asset times checked 2026-12-08), so a faster read would only fetch the same file.
//   usage table        no request of its own: the player-usage loader (nflverse-usage.server.ts) stores every team's
//                      game-by-game usage under kv "nfl-injury-history" when it reads (at most every 12 hours).
//   reserve list       roster_weekly_<season>.csv.gz (about 0.6 MB), at most once every 20 hours, streamed; only the
//                      newest week's reserve rows are kept (kv "nfl-injury-reserve").
//   last season        stats_player_week and snap_counts of last season, read ONCE (they no longer change) and kept as
//                      the same game-by-game table (kv "nfl-injury-history-<season>"); a failed read waits a day.
// Every request goes through politeFetch (one at a time per host, a time limit, never a retry after a refusal). A 403,
// 418, 429 or 451, or a web page where a data file was asked for, pauses github.com for a day for this step, the NFL
// desk's core loader and the player-usage loader (each checks the others' pause), and never switches host or client.
//
// THE RECORD: each collector turn (at most once every 55 minutes) writes every listed starter's case for games kicking
// off 1 hour to 7 days ahead into the estimates table, kind "nfl-injury-benefit"; a row is rewritten by later turns
// until one hour before kickoff and never after. STEP "grade nfl injury" grades rows from 36 hours after kickoff once
// the stored usage table has the week (snap counts included); 21 days after the game a row still missing is ungraded.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test runs this file; the site's loaders are lazy.
import type { Sql } from "./db.ts";
import { buildBoard, caseRows, gradeCase, isReserveCode, mergeTrail, tally, INJ_KIND, INJ_REGISTER_ID, type CaseDetail, type CaseRow, type Graded, type GradedRow, type InjuryTally, type Reserve, type TeamInjuries, type Trail } from "./nfl-injury.ts";
import type { NflCore, RowSink } from "./nfl-data.ts";
import type { UsageHistory } from "./outside/nflverse-history.ts";

export const HISTORY_KEY = "nfl-injury-history";
export const lastKey = (season: number) => `nfl-injury-history-${season}`;
export const RESERVE_KEY = "nfl-injury-reserve";
export const TRAIL_KEY = "nfl-injury-trail";
export const TURN_KEY = "nfl-injury-turn";
export const HEARTBEAT_KEY = "feed:nfl-injury";
const CORE_KEY = "nfl-desk-core";
const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const RESERVE_EVERY_MS = 20 * HOUR;
export const PAUSE_MS = DAY;
const NFLVERSE_BASE = "https://github.com/nflverse/nflverse-data/releases/download";
export const rosterUrl = (season: number) => `${NFLVERSE_BASE}/weekly_rosters/roster_weekly_${season}.csv.gz`;
const UA = "PulseDesk/1.0 (personal research)";

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
    return row ? asJson<T>(row.value) : null;
  } catch {
    return null;
  }
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}

type ReserveStore = { at?: number; season?: number; week?: number; rows?: Reserve[]; triedAt?: number; pausedAt?: number; status?: number };
type LastStore = { at?: number; history?: UsageHistory | null; triedAt?: number; missing?: boolean };
type HistoryStore = { at?: number; history?: UsageHistory };
type CoreStore = { at?: number; data?: NflCore | null; pausedAt?: number; preKickoff?: { at: number; changed: number | null } };
type TrailStore = { readAt?: number; trail: Trail };

/** Whether github.com is paused by this step, the NFL desk's core loader or the player-usage loader. */
export async function githubPaused(sql: Sql, now: number): Promise<boolean> {
  for (const key of [RESERVE_KEY, CORE_KEY, "nflverse-usage"]) {
    const v = await kvGet<{ pausedAt?: number }>(sql, key);
    if (v?.pausedAt != null && now - v.pausedAt < PAUSE_MS) return true;
  }
  return false;
}

const politeDefault: FetchLike = async (url, init) => (await import("./polite-fetch.ts")).politeFetch(url, { headers: init?.headers, signal: init?.signal ?? null, timeoutMs: 30_000 });

/** The weekly roster file's reserve rows of its newest week (IR, IR designated to return, PUP, NFI, illness). */
export function reserveSink(into: { week: number; rows: Reserve[] }): RowSink {
  return (col) => {
    const c = { week: col("week"), team: col("team"), id: col("gsis_id"), name: col("full_name"), pos: col("position"), status: col("status"), code: col("status_description_abbr") };
    return (r) => {
      const week = Number(r[c.week]);
      if (!Number.isInteger(week)) return;
      if (week > into.week) {
        into.week = week;
        into.rows = [];
      }
      if (week < into.week) return;
      const code = r[c.code] ?? "";
      if (r[c.status] !== "RES" || !isReserveCode(code)) return;
      into.rows.push({ id: r[c.id] ?? "", name: r[c.name] ?? "", team: r[c.team] ?? "", pos: r[c.pos] ?? "", code });
    };
  };
}

/** Reads the reserve list when 20 hours have passed. Returns a short note, or null when nothing was due. */
export async function refreshReserve(sql: Sql, season: number, now: number, fetchImpl: FetchLike = politeDefault): Promise<string | null> {
  const store: ReserveStore = (await kvGet<ReserveStore>(sql, RESERVE_KEY)) ?? {};
  if (store.at != null && store.season === season && now - store.at < RESERVE_EVERY_MS) return null;
  if (store.triedAt != null && now - store.triedAt < HOUR) return null;
  if (await githubPaused(sql, now)) return "reserve list waits: github.com is paused after a refusal";
  store.triedAt = now;
  const { streamCsv, NflRefused } = await import("./nfl-data.server.ts");
  const got = { week: 0, rows: [] as Reserve[] };
  try {
    const signal = AbortSignal.timeout(30_000);
    const res = await streamCsv(fetchImpl, rosterUrl(season), reserveSink(got), signal);
    if (res === "missing") {
      await kvSet(sql, RESERVE_KEY, store);
      return "reserve list: no roster file for this season yet";
    }
    Object.assign(store, { at: now, season, week: got.week, rows: got.rows });
    delete store.pausedAt;
    await kvSet(sql, RESERVE_KEY, store);
    return `reserve list week ${got.week}: ${got.rows.length} players`;
  } catch (e) {
    if (e instanceof NflRefused) {
      store.pausedAt = now;
      store.status = e.status;
      await kvSet(sql, RESERVE_KEY, store);
      return `reserve list paused for a day: ${e.host} refused (${e.status})`;
    }
    await kvSet(sql, RESERVE_KEY, store);
    return `reserve list not read: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
  }
}

/** Last season's game-by-game table, read once. Returns a note, or null when nothing was due. */
export async function refreshLastSeason(sql: Sql, season: number, now: number, fetchImpl: FetchLike = politeDefault): Promise<string | null> {
  const key = lastKey(season - 1);
  const store: LastStore = (await kvGet<LastStore>(sql, key)) ?? {};
  if (store.history || store.missing) return null;
  if (store.triedAt != null && now - store.triedAt < DAY) return null;
  if (await githubPaused(sql, now)) return "last season's table waits: github.com is paused after a refusal";
  store.triedAt = now;
  await kvSet(sql, key, store);
  const { readUsageHistory, NflverseRefused } = await import("./outside/nflverse-usage.ts");
  try {
    const history = await readUsageHistory(season - 1, { fetch: fetchImpl, budgetMs: 25_000 });
    if (!history) {
      store.missing = true;
      await kvSet(sql, key, store);
      return `last season's table: no ${season - 1} files`;
    }
    store.history = history;
    store.at = now;
    await kvSet(sql, key, store);
    return `last season's table stored (${Object.keys(history.teams).length} teams)`;
  } catch (e) {
    if (e instanceof NflverseRefused) {
      const r: ReserveStore = (await kvGet<ReserveStore>(sql, RESERVE_KEY)) ?? {};
      r.pausedAt = now;
      r.status = e.status;
      await kvSet(sql, RESERVE_KEY, r);
      return `last season's table: github.com refused (${e.status}); paused for a day`;
    }
    return `last season's table not read: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
  }
}

// ---------------------------------------------------------------- the board from the store

export type Stored = {
  core: NflCore | null;
  coreAt: number | null;
  /**
   * models2 (2026-12-25-models2-injury-report-pre-kickoff-read): when the stored report was read and by which read; the
   * game day's extra read counts only when it found the file (changed is not null) after the core's own read.
   */
  reportRead: { kind: "core" | "pre-kickoff"; at: number } | null;
  history: UsageHistory | null;
  historyAt: number | null;
  last: UsageHistory | null;
  reserve: ReserveStore;
  trail: TrailStore;
};

export function reportReadOf(core: CoreStore | null): Stored["reportRead"] {
  const pre = core?.preKickoff;
  if (pre && pre.changed != null && (core?.at == null || pre.at > core.at)) return { kind: "pre-kickoff", at: pre.at };
  return core?.at != null ? { kind: "core", at: core.at } : null;
}

export async function readStored(sql: Sql, season: number | null = null): Promise<Stored> {
  const core = await kvGet<CoreStore>(sql, CORE_KEY);
  const s = season ?? core?.data?.season ?? null;
  const hist = await kvGet<HistoryStore>(sql, HISTORY_KEY);
  const last = s != null ? await kvGet<LastStore>(sql, lastKey(s - 1)) : null;
  return {
    core: core?.data ?? null,
    coreAt: core?.at ?? null,
    reportRead: reportReadOf(core),
    history: hist?.history ?? null,
    historyAt: hist?.at ?? null,
    last: last?.history ?? null,
    reserve: (await kvGet<ReserveStore>(sql, RESERVE_KEY)) ?? {},
    trail: (await kvGet<TrailStore>(sql, TRAIL_KEY)) ?? { trail: {} },
  };
}

export function boardOf(st: Stored, headlines: Parameters<typeof buildBoard>[0]["headlines"] = []): TeamInjuries[] {
  const core = st.core;
  if (!core) return [];
  return buildBoard({
    season: core.season,
    week: core.week,
    games: core.matchups.map((m) => ({ id: m.id, home: m.home.team, away: m.away.team, kickoff: m.kickoff, played: m.played })),
    report: core.report ?? core.teams.flatMap((t) => t.injuries),
    reserve: st.reserve.season === core.season ? st.reserve.rows ?? [] : [],
    chart: core.chart,
    history: st.history,
    last: st.last,
    trail: st.trail.trail,
    headlines,
  });
}

// ---------------------------------------------------------------- the collector step

async function upsert(sql: Sql, rows: CaseRow[], now: number): Promise<number> {
  let written = 0;
  for (let i = 0; i < rows.length; i += 40) {
    const chunk = rows.slice(i, i + 40);
    const values = chunk.map((_, r) => `($${r * 4 + 1},$${r * 4 + 2},'case',$${r * 4 + 3}::timestamptz,null,$${r * 4 + 4}::jsonb)`).join(",");
    const params = [...chunk.flatMap((u) => [INJ_KIND, u.subject, u.dueAt, JSON.stringify(u.detail)]), new Date(now).toISOString()];
    const at = `$${chunk.length * 4 + 1}::timestamptz`;
    // A case is frozen from one hour before kickoff: later turns leave it as it was.
    const res = await sql.query<{ id: number }>(
      `insert into estimates (kind, subject, slot, due_at, quoted, detail) values ${values}
       on conflict (kind, subject, slot) do update set detail = excluded.detail, due_at = excluded.due_at, made_at = ${at}
       where estimates.graded_at is null and (estimates.detail->>'kickoff')::timestamptz > ${at} + interval '1 hour'
       returning id`,
      params,
    );
    written += res.length;
  }
  return written;
}

/** until: the collector's deadline for this step; each of the step's own reads starts only with room for its time limit. */
export type InjuryDeps = { now?: number; fetch?: FetchLike; force?: boolean; usage?: () => Promise<unknown>; until?: number };

/** One collector step. Never throws; returns a short note. */
export async function collectNflInjury(sql: Sql, deps: InjuryDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  try {
    if (!deps.force) {
      const turn = await sql.query(`insert into kv (key, value, at) values ('${TURN_KEY}', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - interval '55 minutes' returning key`);
      if (!turn.length) return "nfl injury waits its turn";
    }
    const notes: string[] = [];
    let st = await readStored(sql);
    const core = st.core;
    if (!core) return "nfl injury waits for the NFL desk's figures (kv nfl-desk-core)";
    // The usage table comes with the player-usage loader's read (its own 12-hour cadence and pause).
    const room = (ms: number) => deps.until == null || deps.until - Date.now() > ms;
    if ((!st.history || st.history.season !== core.season || st.historyAt == null || now - st.historyAt > 13 * HOUR) && room(28_000)) {
      const run = deps.usage ?? (async () => (await import("@/lib/nflverse-usage.server")).loadNflverseUsage(now, { sql, budgetMs: 25_000, refresh: !st.history }));
      await run().catch(() => null);
      st = await readStored(sql, core.season);
      notes.push(st.history ? `usage table through week ${st.history.throughWeek}` : "usage table not stored yet");
    }
    const r = room(33_000) ? await refreshReserve(sql, core.season, now, deps.fetch) : null;
    if (r) notes.push(r);
    const l = room(28_000) ? await refreshLastSeason(sql, core.season, now, deps.fetch) : null;
    if (l) notes.push(l);
    // src6 (register 2026-12-26-src6-props-exam-injury-site-read): the props gate's exam weeks' injury lists, one read
    // a completed week, after the freeze and with its switch on (src6/exam-injuries.server.ts); append-only.
    const x = room(33_000) ? await (await import("./src6/exam-injuries.server.ts")).refreshExamInjuries(sql, { now, fetch: deps.fetch }) : null;
    if (x) notes.push(x);
    st = await readStored(sql, core.season);
    // The practice trail: one step per player and New York day, from each new read of the injury report.
    const readAt = st.reportRead?.at ?? st.coreAt;
    if (core.report && readAt != null && st.trail.readAt !== readAt) {
      const changed = mergeTrail(st.trail.trail, core.report, readAt);
      st.trail.readAt = readAt;
      await kvSet(sql, TRAIL_KEY, st.trail);
      if (changed) notes.push("practice trail updated");
      // bp9: the same read's practice and game status words kept for good (store only, nfl_practice_status).
      try {
        const kept = await (await import("./bp9/practice.server.ts")).writePractice(sql, core.season, core.report, readAt);
        if (kept.added) notes.push(`practice status: ${kept.added} new`);
      } catch {
        notes.push("practice status not kept this time");
      }
    }
    const board = boardOf(st);
    const read = st.reportRead ? { kind: st.reportRead.kind, at: new Date(st.reportRead.at).toISOString() } : null;
    const rows = caseRows(board, core.season, core.week, st.history?.season === core.season ? st.history.throughWeek : null, now).map((r) => (read ? { ...r, detail: { ...r.detail, reportRead: read } } : r));
    const written = rows.length ? await upsert(sql, rows, now) : 0;
    // models3 (register 2026-12-25-models3-props-injury-late-forward): weak4's Props injury rule written once more
    // after the game day's pre-kickoff read, before each game's one-hour freeze (store only; silent without the read).
    const late = await (await import("./models3/props-late.server.ts")).writePropsLate(sql, { now });
    if (late) notes.push(late);
    // models5 (register 2026-12-25-models5-props-injury-team-week-forward): the same write with the week being played
    // read per team (inj-props-late-v2, its own kind); inj-props-late-v1 above is unchanged.
    const late2 = await (await import("./models5/late.server.ts")).writePropsLateV2(sql, { now });
    if (late2) notes.push(late2);
    // The heartbeat is the newest of the two reads this section depends on (usage table, reserve list), not this run.
    const fresh = Math.max(st.historyAt ?? 0, st.reserve.at ?? 0);
    if (fresh > 0) await kvSet(sql, HEARTBEAT_KEY, { at: new Date(fresh).toISOString() });
    const listed = board.reduce((a, t) => a + t.cases.length, 0);
    return `nfl injury week ${core.week}: ${listed} starter cases on the board, wrote ${written} of ${rows.length} due${notes.length ? `; ${notes.join("; ")}` : ""}`;
  } catch (e) {
    return `nfl injury failed: ${e instanceof Error ? e.message.slice(0, 140) : "unknown"}`;
  }
}

// ---------------------------------------------------------------- grading

/** Grades due rows from the stored usage table (no outside request). Never throws. */
export async function gradeNflInjury(sql: Sql, now: number = Date.now()): Promise<string> {
  try {
    const open = await sql<{ id: number; due_at: string; detail: unknown }>`
      select id, due_at::text as due_at, detail from estimates
      where kind = ${INJ_KIND} and graded_at is null and due_at < ${new Date(now).toISOString()}::timestamptz
      order by due_at limit 200`;
    // models3: the late Props injury rows take their ticker's graded crowd row's result (store only, one statement).
    const late = (await (await import("./models3/props-late.server.ts")).gradePropsLate(sql, now)) + (await (await import("./models5/late.server.ts")).gradePropsLateV2(sql, now));
    if (!open.length) return `grade nfl injury: nothing due${late}`;
    const hist = (await kvGet<HistoryStore>(sql, HISTORY_KEY))?.history ?? null;
    let graded = 0;
    for (const row of open) {
      const d = asJson<CaseDetail>(row.detail);
      const g = gradeCase(d, hist, now, Date.parse(row.due_at));
      if (!g) continue;
      const hit = g.kind === "case" && g.d != null ? g.d > 0 : null;
      await sql`update estimates set graded_at = ${new Date(now).toISOString()}::timestamptz, hit = ${hit}, outcome = ${JSON.stringify(g)}::jsonb where id = ${row.id}`;
      graded++;
    }
    return `grade nfl injury: ${graded} graded of ${open.length} due${late}`;
  } catch (e) {
    return `grade nfl injury failed: ${e instanceof Error ? e.message.slice(0, 140) : "unknown"}`;
  }
}

/** The record's rows, with who read the injury report behind each: models2's extra read before the day's first kickoff, or the usual one. */
export async function injuryRows(sql: Sql): Promise<Array<GradedRow & { late: boolean }>> {
  const rows = await sql<{ detail: unknown; outcome: unknown; graded_at: string | null }>`select detail, outcome, graded_at::text as graded_at from estimates where kind = ${INJ_KIND}`;
  return rows.map((r) => {
    const d = asJson<CaseDetail>(r.detail);
    return { week: d.week, status: d.starter.status || "–", pos: d.starter.pos, basis: d.basis, graded: r.graded_at ? asJson<Graded>(r.outcome) : null, late: d.reportRead?.kind === "pre-kickoff" };
  });
}

/** inj-v1's tally. algo11: without models2's rows, which its entry (2026-12-25-models2-injury-report-pre-kickoff-read) takes out of this cell. */
export async function injuryTally(sql: Sql, now: number = Date.now()): Promise<InjuryTally> {
  return tally((await injuryRows(sql).catch(() => [])).filter((r) => !r.late), now);
}

// ---------------------------------------------------------------- the page view

export type InjuryView = {
  registerId: string;
  season: number | null;
  week: number | null;
  teams: TeamInjuries[];
  coreReadAt: string | null;
  historyReadAt: string | null;
  historyThrough: number | null;
  snapWeek: number | null;
  reserveReadAt: string | null;
  reserveWeek: number | null;
  lastSeason: boolean;
  paused: boolean;
  tally: InjuryTally;
};

/** The NFL tab's injury section. Reads the site's own store only; asks no host. */
export async function loadInjuryView(sql: Sql, now: number = Date.now()): Promise<InjuryView> {
  const st = await readStored(sql);
  const { readRoleItems } = await import("./nfl-role-news.server.ts");
  const items = await readRoleItems(sql, now).catch(() => []);
  const headlines = items.filter((i) => now - Date.parse(i.published) <= 7 * DAY).map((i) => ({ title: i.title, url: i.url, outlet: i.outlet, published: i.published, key: i.key, team: i.team }));
  const iso = (t: number | null | undefined) => (t != null ? new Date(t).toISOString() : null);
  const season = st.core?.season ?? null;
  return {
    registerId: INJ_REGISTER_ID,
    season,
    week: st.core?.week ?? null,
    teams: boardOf(st, headlines),
    coreReadAt: iso(st.coreAt),
    historyReadAt: iso(st.historyAt),
    historyThrough: st.history && st.history.season === season ? st.history.throughWeek : null,
    snapWeek: st.history && st.history.season === season ? st.history.snapWeek : null,
    reserveReadAt: iso(st.reserve.at),
    reserveWeek: st.reserve.season === season ? st.reserve.week ?? null : null,
    lastSeason: !!st.last,
    paused: await githubPaused(sql, now),
    tally: await injuryTally(sql, now),
  };
}
