// src6 (free sources round 6 of 10, 2026-12-26; register 2026-12-26-src6-props-exam-injury-site-read): the props gate's
// exam weeks' injury lists, read by the site's own code instead of by hand (models8's scripts/props-exam-injuries.mjs).
//
// WHAT IS READ: nflverse's injuries_<season>.csv.gz on github.com (the file and host the NFL desk's core loader already
// reads every 6 hours), streamed through politeFetch (one at a time per host, a 30-second limit, no retry after a
// refusal). Only from the collector's "nfl injury" step, at most once every 20 hours, and only when kv props-gate-frozen
// exists and the read starts after its frozenAt, the switch kv src6-exam-injuries is on, and a completed exam week
// (13 to 18) is not yet kept: one read a week in practice. A 403, 418, 429 or 451, or a web page where the file was
// asked for, sets the shared github.com pause (kv nfl-injury-reserve pausedAt, read by every nflverse reader) and never
// switches host or client.
// WHAT IS KEPT: kv props-exam-injuries, append-only (exam-injuries.ts mergeRead). Nothing else is written.
//
// Routes (src/routes/api/jobs.ts, patches/src6-jobs.patch; cron secret, database window):
//   mode=src6-exam-injuries&dry=1   one read, nothing stored: what the step would add, and weeks 13 to 15 against the
//                                   committed lists when the caller passes them
//   mode=src6-exam-injuries-on|off  the switch
//   mode=src6-exam-injuries-check   read only: the store, the switch and the due rule; no request
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test runs this file; the site's loaders are lazy.
import type { Sql } from "../db.ts";
import type { FetchLike } from "../nfl-data.server.ts";
import { dueRead, emptyStore, examSink, mergeRead, unionDoc, differingTeamWeeks, completeWeeks, EXAM_INJ_KEY, EXAM_INJ_REGISTER_ID, EXAM_INJ_SWITCH, EXAM_SEASON, type DeskWeek, type ExamDoc, type ExamStore, type FileRead } from "./exam-injuries.ts";

const NFLVERSE_BASE = "https://github.com/nflverse/nflverse-data/releases/download";
export const examInjuriesUrl = (season: number) => `${NFLVERSE_BASE}/injuries/injuries_${season}.csv.gz`;
const RESERVE_KEY = "nfl-injury-reserve";

const asObj = (v: unknown): Record<string, unknown> | null => {
  try {
    const o = typeof v === "string" ? JSON.parse(v) : v;
    return o && typeof o === "object" ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
async function kvGet(sql: Sql, key: string): Promise<Record<string, unknown> | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
    return row ? asObj(row.value) : null;
  } catch {
    return null;
  }
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}

const politeDefault: FetchLike = async (url, init) => (await import("../polite-fetch.ts")).politeFetch(url, { headers: init?.headers, signal: init?.signal ?? null, timeoutMs: 30_000 });

type State = { frozenAt: string | null; switchOn: boolean; desk: DeskWeek | null; store: ExamStore | null; paused: boolean };

async function state(sql: Sql, now: number): Promise<State> {
  const frozen = await kvGet(sql, "props-gate-frozen");
  const sw = await kvGet(sql, EXAM_INJ_SWITCH);
  const core = await kvGet(sql, "nfl-desk-core");
  const data = core?.data && typeof core.data === "object" ? (core.data as Record<string, unknown>) : null;
  const desk: DeskWeek | null = data && Number.isInteger(data.season) && Number.isInteger(data.week) ? { season: Number(data.season), week: Number(data.week), lastPlayedWeek: data.lastPlayedWeek == null ? null : Number(data.lastPlayedWeek) } : null;
  const store = (await kvGet(sql, EXAM_INJ_KEY)) as ExamStore | null;
  const { githubPaused } = await import("../nfl-injury.server.ts");
  return { frozenAt: typeof frozen?.frozenAt === "string" ? frozen.frozenAt : null, switchOn: sw?.on === true, desk, store: store && Array.isArray(store.weeks) ? store : null, paused: await githubPaused(sql, now) };
}

/** One streamed read of the season's injuries file. Throws NflRefused on a refusal or a web page. */
export async function readExamFile(fetchImpl: FetchLike, season = EXAM_SEASON): Promise<{ read: FileRead; lastModified: string | null; status: "ok" | "missing" }> {
  const { streamCsv } = await import("../nfl-data.server.ts");
  let lastModified: string | null = null;
  const capture: FetchLike = async (u, i) => {
    const r = await fetchImpl(u, i);
    lastModified = r.headers.get("last-modified");
    return r;
  };
  const read: FileRead = { rowsByWeek: {}, lists: {} };
  const status = await streamCsv(capture, examInjuriesUrl(season), examSink(read, season), AbortSignal.timeout(30_000));
  return { read, lastModified, status };
}

export type ExamInjDeps = { now?: number; fetch?: FetchLike };

/** The collector's read (from the "nfl injury" step). Never throws; returns a short note, or null when nothing was due. */
export async function refreshExamInjuries(sql: Sql, deps: ExamInjDeps = {}): Promise<string | null> {
  const now = deps.now ?? Date.now();
  try {
    // The switch first: while it is off (the state until the dry read passes) a turn costs one kv read.
    if ((await kvGet(sql, EXAM_INJ_SWITCH))?.on !== true) return null;
    const st = await state(sql, now);
    const due = dueRead({ now, ...st });
    if (!due.due) return null;
    const store: ExamStore = st.store ?? emptyStore(st.frozenAt!);
    store.triedAt = now;
    const { NflRefused } = await import("../nfl-data.server.ts");
    try {
      const got = await readExamFile(deps.fetch ?? politeDefault);
      if (got.status === "missing") {
        store.note = "no injuries file for the season";
        await kvSet(sql, EXAM_INJ_KEY, store);
        return "exam injury report: no file for the season";
      }
      const m = mergeRead(store, got.read, due.weeks, new Date(now).toISOString(), got.lastModified);
      m.store.note = m.absent.length ? `weeks ${m.absent.join(", ")} not in the file yet` : undefined;
      await kvSet(sql, EXAM_INJ_KEY, m.store);
      const diff = Object.entries(m.differs).map(([w, n]) => `week ${w}: ${n} team-weeks differ (kept list unchanged)`);
      return `exam injury report: added ${m.added.length ? `weeks ${m.added.join(", ")}` : "no week"}${m.absent.length ? `; weeks ${m.absent.join(", ")} not in the file yet` : ""}${diff.length ? `; ${diff.join("; ")}` : ""}`;
    } catch (e) {
      if (e instanceof NflRefused) {
        const r = (await kvGet(sql, RESERVE_KEY)) ?? {};
        await kvSet(sql, RESERVE_KEY, { ...r, pausedAt: now, status: e.status });
        store.note = `github.com refused (${e.status})`;
        await kvSet(sql, EXAM_INJ_KEY, store);
        return `exam injury report: github.com refused (${e.status}); paused for a day`;
      }
      await kvSet(sql, EXAM_INJ_KEY, store);
      return `exam injury report not read: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
    }
  } catch (e) {
    return `exam injury report failed: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
  }
}

const countsOf = (lists: Record<string, unknown[]>, w: number) => {
  const ks = Object.keys(lists).filter((k) => Number(k.split("|")[0]) === w);
  return { teamWeeks: ks.length, players: ks.reduce((s, k) => s + lists[k].length, 0) };
};

/**
 * The dry route: one read, nothing stored. Refuses before the freeze. Prints what the step would add, the rows by week,
 * and, with the committed document, weeks 13 to 15 compared (team-weeks differing; the register's pass is at most 2).
 */
export async function src6ExamInjuriesDry(sql: Sql, opts: ExamInjDeps & { committed?: ExamDoc } = {}): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now();
  const st = await state(sql, now);
  const base = { registerId: EXAM_INJ_REGISTER_ID, dry: true, stored: "nothing" };
  if (!st.frozenAt || !(now > Date.parse(st.frozenAt))) return { ok: false, ...base, refused: "the props gate is not frozen yet: no exam week's report is read before the freeze" };
  if (st.paused) return { ok: false, ...base, refused: "github.com is paused after a refusal" };
  const { NflRefused } = await import("../nfl-data.server.ts");
  try {
    const got = await readExamFile(opts.fetch ?? politeDefault);
    if (got.status === "missing") return { ok: false, ...base, file: "missing (404)" };
    const complete = completeWeeks(st.desk);
    const m = mergeRead(st.store ?? emptyStore(st.frozenAt), got.read, complete, new Date(now).toISOString(), got.lastModified);
    const compared = opts.committed
      ? Object.fromEntries(opts.committed.weeks.map((w) => [String(w), { committed: countsOf(opts.committed!.lists, w), site: countsOf(got.read.lists, w), teamWeeksDiffering: (got.read.rowsByWeek[String(w)] ?? 0) > 0 ? differingTeamWeeks(opts.committed!.lists, got.read.lists, w) : null }]))
      : null;
    const differing = compared ? Object.values(compared).reduce((s, c) => s + (c.teamWeeksDiffering ?? 0), 0) : null;
    return {
      ok: true,
      ...base,
      file: { status: 200, lastModified: got.lastModified, rowsByWeek: got.read.rowsByWeek },
      desk: st.desk,
      completeWeeks: complete,
      wouldAdd: m.added.map((w) => ({ week: w, ...countsOf(m.store.lists, w) })),
      notInFileYet: m.absent,
      keptDiffering: m.differs,
      committedCompared: compared,
      verdict: differing == null ? "no committed lists passed: weeks not compared" : differing <= 2 ? `passes: ${differing} team-weeks differ from the committed weeks (at most 2 allowed)` : `does not pass: ${differing} team-weeks differ; leave the switch off`,
      switchOn: st.switchOn,
    };
  } catch (e) {
    if (e instanceof NflRefused) return { ok: false, ...base, refused: `github.com refused (${e.status}): nothing more is asked; the shared pause is the collector's` };
    return { ok: false, ...base, error: e instanceof Error ? e.message.slice(0, 160) : "unknown" };
  }
}

export async function setExamInjuries(sql: Sql, on: boolean): Promise<{ ok: true; on: boolean }> {
  await kvSet(sql, EXAM_INJ_SWITCH, { on, at: new Date().toISOString(), registerId: EXAM_INJ_REGISTER_ID });
  return { ok: true, on };
}

/** Read only: the store, the switch, the due rule and, with the committed document, the union the exam reader uses. */
export async function src6ExamInjuriesCheck(sql: Sql, opts: { now?: number; committed?: ExamDoc } = {}): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now();
  const st = await state(sql, now);
  const due = dueRead({ now, ...st });
  const s = st.store;
  const union = opts.committed ? unionDoc(opts.committed, s) : null;
  return {
    ok: true,
    registerId: EXAM_INJ_REGISTER_ID,
    switchOn: st.switchOn,
    frozenAt: st.frozenAt,
    desk: st.desk,
    completeWeeks: completeWeeks(st.desk),
    due: due.due ? { due: true, weeks: due.weeks } : { due: false, why: due.why },
    stored: s ? { weeks: s.weeks, reads: s.reads, byWeek: Object.fromEntries(s.weeks.map((w) => [String(w), countsOf(s.lists, w)])), differs: s.differs ?? null, triedAt: s.triedAt ? new Date(s.triedAt).toISOString() : null, note: s.note ?? null } : null,
    union: union ? { weeks: union.weeks, fromSite: union.fromSite, bothDiffer: union.bothDiffer } : null,
  };
}

/** The Props page's line (store only). */
export async function loadExamInjuryLine(sql: Sql) {
  const { examInjuryLine } = await import("./exam-injuries.ts");
  return examInjuryLine(await kvGet(sql, EXAM_INJ_KEY));
}
