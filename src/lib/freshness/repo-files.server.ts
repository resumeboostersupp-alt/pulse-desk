// The repo-built files' stamps and their newest saved snapshots (pipeline4; pure judging in repo-files.ts). Run with
// the nightly reconciliation (GET /api/collect?only=reconcile), which keeps the result in kv "repo-files:v1" so Data
// status and /api/health read one row instead of loading the big data modules on a page view.
import { REPO_FILES, judgeRepoFile, type RepoJudged } from "./repo-files.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const REPO_FILES_KEY = "repo-files:v1";

/** Each file's own stamp: when it was built (or, for the holiday lists, the earliest last day any list covers). */
export const STAMPS: Readonly<Record<string, () => Promise<string | null>>> = {
  universe: async () => (await import("../universe-data.ts")).universe.builtAt,
  "cheap-universe": async () => (await import("../cheap-universe-data.ts")).cheapUniverse.builtAt,
  "listed-directory": async () => (await import("../listed-directory-data.ts")).listedDirectory.builtAt,
  "every-stock": async () => (await import("../every-stock-data.ts")).EVERY_STOCK_READ_AT,
  "more-coins": async () => (await import("../more-coins-data.ts")).MORE_COINS_READ_AT,
  "venue-coins": async () => (await import("../venue-coins-data.ts")).VENUE_COINS_READ_AT,
  "world-listings": async () => (await import("../world-listings-data.ts")).WORLD_LISTINGS_READ_AT,
  "world-holidays": async () => {
    const lists = Object.values((await import("../world-holidays-data.ts")).WORLD_HOLIDAY_LISTS);
    return lists.length ? lists.map((l) => l.through).sort()[0] : null;
  },
  "catalyst-size": async () => (await import("../catalyst-size-data.ts")).catalystSizeHistory.asOf,
  "nfl-season": async () => (await import("../nfl-season.ts")).nflSeason.builtAt ?? null,
  macro: async () => (await import("../macro-snapshot.ts")).macroSnapshot.takenAt,
};

/**
 * fresh1: what an `expires` file waits on (repo-files.ts judgeRepoFile). The holiday lists: the earliest-ending list
 * whose calendar answered the builder's last read without the next year, i.e. its exchange has not published it.
 */
export const WAITING: Readonly<Record<string, (now: number) => Promise<{ what: string; checked: string } | null>>> = {
  "world-holidays": async (now) => {
    const { WORLD_HOLIDAY_LISTS } = await import("../world-holidays-data.ts");
    const { WORLD_EXCHANGES } = await import("../world-exchanges.ts");
    const soon = new Date(now + 60 * 86_400_000).toISOString().slice(0, 10);
    const ending = Object.entries(WORLD_HOLIDAY_LISTS).filter(([, l]) => l.through < soon && l.checked).sort((a, b) => (a[1].through < b[1].through ? -1 : 1));
    if (!ending.length) return null;
    const [code, l] = ending[0];
    const next = Number(l.through.slice(0, 4)) + 1;
    return { what: `${WORLD_EXCHANGES[code]?.exchange ?? code} has not yet published its ${next} trading holidays`, checked: l.checked as string };
  },
};

export type RepoFilesView = { at: string; files: RepoJudged[] };

/** Judges every repo-built file now; a stamp that cannot be read is "unread", never a failure. */
export async function checkRepoFiles(sql: Sql, now: number = Date.now()): Promise<RepoFilesView> {
  const parts = REPO_FILES.map((f) => f.snapshot).filter((p): p is string => !!p);
  const snaps = new Map<string, string>();
  if (parts.length) {
    const rows = await sql.query<{ part: string; at: string }>(`select part, to_char(max(saved_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from saved_snapshots where part = any($1::text[]) group by part`, [parts]).catch(() => [] as Array<{ part: string; at: string }>);
    for (const r of rows) snaps.set(r.part, new Date(String(r.at)).toISOString());
  }
  const files: RepoJudged[] = [];
  for (const f of REPO_FILES) {
    const stamp = await (STAMPS[f.id] ?? (async () => null))().catch(() => null);
    const waiting = await (WAITING[f.id] ?? (async () => null))(now).catch(() => null);
    files.push(judgeRepoFile(f, { file: stamp, snapshot: f.snapshot ? (snaps.get(f.snapshot) ?? null) : null, waiting }, now));
  }
  return { at: new Date(now).toISOString(), files };
}

export async function runRepoFiles(sql: Sql, now: number = Date.now()): Promise<RepoFilesView> {
  const v = await checkRepoFiles(sql, now);
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [REPO_FILES_KEY, JSON.stringify(v)]);
  return v;
}

export async function loadRepoFiles(sql: Sql): Promise<RepoFilesView | null> {
  const rows = await sql.query<{ value: unknown }>(`select value from kv where key = $1`, [REPO_FILES_KEY]).catch(() => [] as Array<{ value: unknown }>);
  const v = rows[0]?.value;
  return (typeof v === "string" ? JSON.parse(v) : v) as RepoFilesView | null;
}
