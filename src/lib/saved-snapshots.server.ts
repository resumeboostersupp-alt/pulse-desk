// snapdb (2026-12-14): the saved copies kept in the database (table saved_snapshots, migration 0185) instead of being
// committed to the repository by GitHub jobs. Each such commit redeployed the whole site on Vercel, and open tabs then
// asked for the previous build's code chunks ("The site was updated: reload"); it also moved main under the release
// flow. Now the jobs call the site's job route and nothing is committed:
//
//   under-10, explosive   GET /api/jobs?mode=save-snapshot&part=<part> (under-10-snapshot.yml, explosive-snapshot.yml):
//                         the site reads the part live (as /api/snapshot does), else the collector's kv kept copy, and
//                         stores it here when it is newer and its content changed.
//   macro                 POST /api/jobs?snapshot=macro (macro.yml): the runner reads FRED (the host cannot) and sends
//                         {takenAt, series}; stored here on the same rule.
//   nfl-season            POST /api/jobs?snapshot=nfl-season (nfl-season.yml, nfl2 2026-12-20): the runner builds the
//                         season's box scores from nflverse (scripts/nfl-build.mjs --json) and sends the record
//                         {year, builtAt, games, ...}; stored here on the same rule (its time is builtAt).
//
// Readers: /api/snapshot?part=<p>&saved=1 answers the newest of this table and the kv kept copy (the page's saved
// copy, saved-copy-fetch.ts, falls back to the committed public/snapshots/<p>.json when that does not answer);
// macroCopy() answers the newer of this table's macro copy and the committed src/lib/macro-snapshot.ts. The committed
// files are never deleted: they are the fallback when the database does not answer, and the back-history.
import { createHash } from "node:crypto";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type SnapshotPart = "under-10" | "explosive" | "macro" | "nfl-season";
export const SNAPSHOT_PARTS: SnapshotPart[] = ["under-10", "explosive", "macro", "nfl-season"];
export const isSnapshotPart = (v: unknown): v is SnapshotPart => typeof v === "string" && (SNAPSHOT_PARTS as string[]).includes(v);

/** The field holding a stored body's own time: savedAt for the boards, takenAt for the macro readings, builtAt for the NFL season. */
const stampKey = (part: SnapshotPart): "savedAt" | "takenAt" | "builtAt" => (part === "macro" ? "takenAt" : part === "nfl-season" ? "builtAt" : "savedAt");
const stampOf = (part: SnapshotPart, body: Record<string, unknown>): unknown => body[stampKey(part)];

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Why a copy of this part may not be stored (null: it may). An empty read never replaces a good copy. */
export function checkSnapshot(part: SnapshotPart, body: unknown): string | null {
  if (!obj(body)) return "not an object";
  const stamp = stampOf(part, body);
  if (typeof stamp !== "string" || !Number.isFinite(Date.parse(stamp))) return `no valid time (${stampKey(part)})`;
  if (part === "nfl-season") return checkNflSeason(body);
  if (part === "under-10") {
    const board = body.board as { day?: unknown } | undefined;
    const growth = body.growth as { lists?: unknown } | undefined;
    if (!obj(board) || !board.day) return "the price lists have no day";
    if (!obj(growth) || !Array.isArray(growth.lists) || !growth.lists.length) return "the growth lists are empty";
    return null;
  }
  if (part === "explosive") {
    const board = body.board as { rows?: unknown } | undefined;
    return obj(board) && Array.isArray(board.rows) && board.rows.length ? null : "the board has no rows";
  }
  const series = body.series;
  if (!obj(series) || !Object.keys(series).length) return "no series";
  for (const [id, points] of Object.entries(series)) {
    if (!Array.isArray(points) || !points.every((p) => obj(p) && typeof p.d === "string" && typeof p.v === "number" && Number.isFinite(p.v))) return `series ${id} is not a list of {d, v}`;
  }
  return null;
}

/**
 * Why an NFL season record may not be stored (null: it may): a year, a list of finished games each with an id, a week,
 * both teams and both scores, and the position table. A build that read nothing never replaces a good copy.
 */
export function checkNflSeason(body: Record<string, unknown>): string | null {
  if (typeof body.year !== "number" || !Number.isInteger(body.year)) return "no year";
  const games = body.games;
  if (!Array.isArray(games) || !games.length) return "no games";
  for (const g of games) {
    if (!obj(g) || typeof g.id !== "string" || typeof g.week !== "number" || typeof g.home !== "string" || typeof g.away !== "string" || typeof g.homePts !== "number" || typeof g.awayPts !== "number" || !Array.isArray(g.lines)) return "a game is missing its id, week, teams, score or lines";
  }
  if (!obj(body.pos) || !obj(body.rosterTeam)) return "no position or team table";
  if (typeof body.throughWeek !== "number") return "no throughWeek";
  return null;
}

/** The content hash, without the copy's own time (the live read stamps every answer with the time it was read). */
export function snapshotHash(part: SnapshotPart, body: Record<string, unknown>): string {
  const { savedAt: _s, takenAt: _t, from: _f, ...kept } = body;
  void _s;
  void _t;
  void _f;
  // The season record's builtAt is its own time (each build stamps it); the other parts keep any builtAt they carry.
  const rest = part === "nfl-season" ? Object.fromEntries(Object.entries(kept).filter(([k]) => k !== "builtAt")) : kept;
  return createHash("sha256").update(part).update(JSON.stringify(rest)).digest("hex");
}

/**
 * tabs30: `nothingNew` marks a valid copy that stored nothing because the newest stored one is as new or the same;
 * `storedAt` and `ageHours` say how old the copy the pages now read is, and `stale` that it is past its part's rhythm
 * (macro: two days; its runner keeps the old time when any FRED series did not answer, so "nothing new" can last).
 */
export type StoreResult = { part: SnapshotPart; stored: boolean; why: string; savedAt: string | null; source?: string; nothingNew?: boolean; storedAt?: string; ageHours?: number; stale?: boolean };
/** How old the newest stored copy of a part may be before a run that stores nothing says it is stale. */
export const STALE_HOURS: Partial<Record<SnapshotPart, number>> = { macro: 48 };

/** Stores one copy when it is valid, newer than the newest stored copy and its content changed. Counts only. */
export async function storeSnapshot(sql: Sql, part: SnapshotPart, body: unknown, source: string): Promise<StoreResult> {
  const bad = checkSnapshot(part, body);
  if (bad) return { part, stored: false, why: `not stored: ${bad}`, savedAt: null, source };
  const copy = body as Record<string, unknown>;
  const savedAt = new Date(Date.parse(String(stampOf(part, copy)))).toISOString();
  const hash = snapshotHash(part, copy);
  const [newest] = await sql<{ saved_at: string | Date; hash: string }>`select saved_at, hash from saved_snapshots where part = ${part} order by saved_at desc limit 1`;
  const storedMs = newest ? Date.parse(String(newest.saved_at instanceof Date ? newest.saved_at.toISOString() : newest.saved_at)) : NaN;
  const age = () => {
    const ageHours = Math.round(((Date.now() - storedMs) / 3_600_000) * 10) / 10;
    const limit = STALE_HOURS[part];
    return { nothingNew: true, storedAt: new Date(storedMs).toISOString(), ageHours, stale: limit != null && ageHours > limit };
  };
  if (newest && storedMs >= Date.parse(savedAt)) {
    const a = age();
    const sameTime = storedMs === Date.parse(savedAt);
    // tabs30: this used to read "older than the stored copy" and the job passed, for days on end, storing nothing.
    const why = `nothing new stored: this copy is ${sameTime ? "stamped with the stored copy's own time" : "older than the stored copy"}${part === "macro" && sameTime ? " (the runner keeps the old time when any series did not answer)" : ""}; the pages read the copy from ${a.storedAt}, ${a.ageHours} h old${a.stale ? `, past its ${STALE_HOURS[part]} h rhythm` : ""}`;
    return { part, stored: false, why, savedAt, source, ...a };
  }
  if (newest && newest.hash === hash) {
    const a = age();
    return { part, stored: false, why: `nothing new stored: unchanged since the stored copy (stored ${a.storedAt}, ${a.ageHours} h ago)`, savedAt, source, ...a };
  }
  await sql`insert into saved_snapshots (part, saved_at, source, hash, body) values (${part}, ${savedAt}, ${source}, ${hash}, ${JSON.stringify(copy)}::jsonb)`;
  return { part, stored: true, why: "stored", savedAt, source };
}

const asJson = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);

/** The newest stored copy of a part, its time written back as savedAt (boards) or takenAt (macro); null when none. */
export async function readNewestSnapshot(sql: Sql, part: SnapshotPart): Promise<Record<string, unknown> | null> {
  const [row] = await sql<{ saved_at: string | Date; body: unknown }>`select saved_at, body from saved_snapshots where part = ${part} order by saved_at desc limit 1`;
  if (!row) return null;
  const body = asJson(row.body);
  if (!obj(body)) return null;
  const at = row.saved_at instanceof Date ? row.saved_at.toISOString() : new Date(Date.parse(String(row.saved_at))).toISOString();
  return { ...body, [stampKey(part)]: at };
}

/** The page's saved copy of a board: the newer of the stored copy and the collector's kv kept copy, saying which. */
export async function newestSavedCopy(sql: Sql, part: "under-10" | "explosive"): Promise<(Record<string, unknown> & { savedAt: string; from: string }) | null> {
  const { readSavedCopy } = await import("./data-status/run.server.ts");
  const [stored, kept] = await Promise.all([readNewestSnapshot(sql, part).catch(() => null), readSavedCopy(sql, part).catch(() => null)]);
  const ok = (c: Record<string, unknown> | null) => !!c && !checkSnapshot(part, c);
  const t = (c: Record<string, unknown> | null) => (c ? Date.parse(String(c.savedAt)) : -Infinity);
  const pick = ok(stored) && (!ok(kept) || t(stored) >= t(kept)) ? { c: stored!, from: "saved copy" } : ok(kept) ? { c: kept!, from: "kept copy" } : null;
  return pick ? { ...pick.c, savedAt: String(pick.c.savedAt), from: pick.from } : null;
}

/** The job route's save of one board: the live read, else the collector's kv kept copy. */
export async function runSaveSnapshot(sql: Sql, part: "under-10" | "explosive", deps?: { readLive?: (p: "under-10" | "explosive") => Promise<Record<string, unknown> | null> }): Promise<StoreResult> {
  const run = await import("./data-status/run.server.ts");
  const readLive = deps?.readLive ?? run.readLivePart;
  let live: Record<string, unknown> | null = null;
  let note = "";
  try {
    live = await readLive(part);
    if (!live) note = "the live read was empty";
  } catch (e) {
    note = `the live read failed (${e instanceof Error ? e.message.slice(0, 120) : "error"})`;
  }
  if (live) return storeSnapshot(sql, part, live, "live");
  const kept = await run.readSavedCopy(sql, part).catch(() => null);
  if (!kept) return { part, stored: false, why: `no good copy to save: ${note}, and no kept copy`, savedAt: null, source: "kept copy" };
  const r = await storeSnapshot(sql, part, kept, "kept copy");
  return { ...r, why: `${r.why} (${note})` };
}

// ---------------------------------------------------------------- the macro readings

export type MacroCopy = { takenAt: string; series: Record<string, Array<{ d: string; v: number }>> };
export type MacroRead = MacroCopy & { from: "database" | "file" };

/** The newer of the committed file and the database copy; a malformed database copy never wins. */
export function newerMacro(file: MacroCopy, db: MacroCopy | null): MacroRead {
  if (db && !checkSnapshot("macro", db) && Date.parse(db.takenAt) > Date.parse(file.takenAt)) return { ...db, from: "database" };
  return { ...file, from: "file" };
}

const MACRO_CACHE_MS = 10 * 60_000;
let macroCache: { at: number; read: MacroRead } | null = null;

/** The macro readings for a page or a check: the database copy when it is newer than the file built into the site. */
export async function macroCopy(opts: { sql?: Sql; now?: number } = {}): Promise<MacroRead> {
  const now = opts.now ?? Date.now();
  if (!opts.sql && macroCache && now - macroCache.at < MACRO_CACHE_MS) return macroCache.read;
  const { macroSnapshot } = await import("./macro-snapshot.ts");
  let db: MacroCopy | null = null;
  try {
    const sql = opts.sql ?? (await (await import("./db.ts")).getSql());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), 4_000)));
    db = (await Promise.race([readNewestSnapshot(sql, "macro").finally(() => clearTimeout(timer)), timeout])) as MacroCopy | null;
  } catch {
    db = null;
  }
  const read = newerMacro(macroSnapshot as MacroCopy, db);
  if (!opts.sql) macroCache = { at: now, read };
  return read;
}
