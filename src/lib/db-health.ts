// The daily check's "Database" section (owner 2026-12-07: "upgrade our database to make sure it's always healthy").
// Pure: db-health.server.ts reads the facts in one batch of catalog reads (sizes, row estimates, dead rows, index use,
// statements, connections, kv families) and this judges them, green, amber or red, each with a plain reason.
//
// Red is kept for what needs the owner now (the route answers 503 and GitHub emails): storage nearly full where the cap
// is known, connections nearly used up, a connection stuck inside a transaction, or a table more than half dead rows.
// Everything else that is worth a look is amber.
import { ruleForFamily, STORE_RULES } from "./retention.ts";

export type TableStat = {
  table: string;
  totalBytes: number;
  /** pg_class.reltuples: the planner's estimate, never a count(*). -1 or null when never analysed. */
  rowsEst: number | null;
  live: number;
  dead: number;
  seqScan: number;
  seqRead: number;
  idxScan: number;
  modSinceAnalyze: number;
  lastVacuum: string | null;
  lastAnalyze: string | null;
};
export type IndexStat = { table: string; index: string; bytes: number; scans: number };
export type StatementStat = { query: string; calls: number; meanMs: number; totalMs: number };
export type KvFamilyRow = { family: string; keys: number; bytes: number; oldest: string | null };
export type OldestRow = { store: string; oldest: string | null };
/** One day's sizes, kept so the next day's check can say how fast each table grows. */
export type SizeSnapshot = { day: string; at: number; total: number | null; tables: Record<string, number>; families: Record<string, number>; tempBytes?: number | null; /** Full-table reads so far per table, to count the day's own. */ seq?: Record<string, number> };
export type UpkeepRecord = { at: number; note: string; deleted: Record<string, number>; analyzed: Array<{ table: string; modified: number; ms: number }> };

export type DbFacts = {
  now: number;
  sizeBytes: number | null;
  /** The plan's storage cap in bytes when the site can know it; null: size is reported only. */
  capBytes: number | null;
  tables: TableStat[];
  /** Indexes never used since the statistics began (unique and primary keys left out: they enforce, not speed). */
  unusedIndexes: IndexStat[];
  /** null: pg_stat_statements is not enabled. */
  statements: StatementStat[] | null;
  connections: { open: number | null; max: number | null; idleInTx: number };
  tempBytes: number | null;
  kv: KvFamilyRow[];
  expiredLocks: number | null;
  oldest: OldestRow[];
  /** The newest kept snapshot from an earlier UTC day; null on the first day. */
  previous: SizeSnapshot | null;
  upkeep: UpkeepRecord | null;
  /** Set when the read itself failed: the section then says so and nothing else. */
  error?: string | null;
};

export type DbLevel = "green" | "amber" | "red";
export type DbItem = { id: string; level: DbLevel; text: string };

// ------------------------------------------------------------------ limits

/** A table growing faster than this share a day is amber (only tables of at least GROWTH_MIN_BYTES: small ones are noise). */
export const GROWTH_AMBER = 0.05;
export const GROWTH_MIN_BYTES = 5_000_000;
/** Dead rows above this share of a table (with at least DEAD_MIN of them) are amber; above DEAD_RED red. */
export const DEAD_AMBER = 0.2;
export const DEAD_RED = 0.5;
export const DEAD_MIN = 10_000;
/** Storage, where the cap is known: amber above, red above. */
export const CAP_AMBER = 0.8;
export const CAP_RED = 0.95;
/** Open connections against the server's limit: amber above, red above. */
export const CONN_AMBER = 0.7;
export const CONN_RED = 0.9;
/** A table whose statistics are this stale with at least STALE_MOD_SHARE of its rows changed: amber. */
export const STALE_ANALYZE_DAYS = 3;
export const STALE_MOD_SHARE = 0.1;
/** An unused index this big is amber (it costs every write and holds space). */
export const UNUSED_INDEX_BYTES = 1_000_000;
/** A table read end to end this often, averaging this many rows a read: amber (a hot query lacks an index). */
export const SEQ_HEAVY_MIN_ROWS = 50_000;
export const SEQ_HEAVY_SHARE = 0.5;
/** Full reads a day (since the kept day) that make a big table seq-heavy; without a kept day, this many in all. */
export const SEQ_HEAVY_PER_DAY = 200;
export const SEQ_HEAVY_TOTAL = 1_000;
/** A statement averaging over this, across at least STATEMENT_MIN_CALLS calls: amber. */
export const SLOW_STATEMENT_MS = 1_000;
export const STATEMENT_MIN_CALLS = 5;
/** Upkeep not run for this long: amber. */
export const UPKEEP_STALE_HOURS = 48;
/** kv families: a family with no rule that gained more than this share of keys in a day (and at least FAMILY_MIN_GAIN). */
export const FAMILY_GROWTH = 0.2;
export const FAMILY_MIN_GAIN = 50;

// ------------------------------------------------------------------ helpers

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
export function bytesText(b: number | null | undefined): string {
  if (b == null || !Number.isFinite(b)) return "–";
  if (b >= 1e9) return `${(b / 1e9).toFixed(2)} GB`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(1)} MB`;
  if (b >= 1e3) return `${Math.round(b / 1e3)} kB`;
  return `${Math.round(b)} B`;
}
const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;
const daysSince = (iso: string | null, now: number) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? (now - t) / 86400_000 : null;
};

/** The family a kv key belongs to: its text up to and including the first ":", else "(single keys)". */
export function kvFamilyOf(key: string): string {
  const i = typeof key === "string" ? key.indexOf(":") : -1;
  return i > 0 ? key.slice(0, i + 1) : "(single keys)";
}

/** Groups kv keys into families (count, bytes, oldest write). The server does the same in SQL (KV_FAMILY_SQL). */
export function kvFamilies(rows: Array<{ key: string; bytes: number; at: string | null }>): KvFamilyRow[] {
  const out = new Map<string, KvFamilyRow>();
  for (const r of rows) {
    const f = kvFamilyOf(r.key);
    const cur = out.get(f) ?? { family: f, keys: 0, bytes: 0, oldest: null };
    cur.keys += 1;
    cur.bytes += Number.isFinite(r.bytes) ? r.bytes : 0;
    if (r.at && (!cur.oldest || Date.parse(r.at) < Date.parse(cur.oldest))) cur.oldest = r.at;
    out.set(f, cur);
  }
  return [...out.values()].sort((a, b) => b.bytes - a.bytes || a.family.localeCompare(b.family));
}

/** Per-day growth of a size between two snapshots, as a share; null when there is no earlier figure or under ~half a day apart. */
export function dailyGrowth(now: number, nowBytes: number | null, then: number | null | undefined, thenAt: number): number | null {
  if (nowBytes == null || then == null || !(then > 0)) return null;
  const days = (now - thenAt) / 86400_000;
  if (!(days >= 0.5)) return null;
  return (nowBytes - then) / then / days;
}

/** The snapshot to keep for tomorrow's growth figures. */
export function snapshotOf(f: DbFacts): SizeSnapshot {
  return {
    day: new Date(f.now).toISOString().slice(0, 10),
    at: f.now,
    total: f.sizeBytes,
    tables: Object.fromEntries(f.tables.map((t) => [t.table, t.totalBytes])),
    families: Object.fromEntries(f.kv.map((k) => [k.family, k.keys])),
    tempBytes: f.tempBytes,
    seq: Object.fromEntries(f.tables.map((t) => [t.table, t.seqScan])),
  };
}

/** Keeps at most `keep` daily snapshots, one per UTC day (the newest of a day wins), newest last. */
export function keepSnapshots(list: SizeSnapshot[] | null | undefined, next: SizeSnapshot, keep = 14): SizeSnapshot[] {
  const prior = (Array.isArray(list) ? list : []).filter((s) => s && typeof s.day === "string" && s.day !== next.day);
  return [...prior, next].sort((a, b) => a.day.localeCompare(b.day)).slice(-keep);
}

/** The newest kept snapshot from an earlier UTC day than `now`. */
export function previousSnapshot(list: SizeSnapshot[] | null | undefined, now: number): SizeSnapshot | null {
  const today = new Date(now).toISOString().slice(0, 10);
  const prior = (Array.isArray(list) ? list : []).filter((s) => s && typeof s.day === "string" && s.day < today && Number.isFinite(s.at));
  return prior.sort((a, b) => a.day.localeCompare(b.day)).pop() ?? null;
}

/** The facts when the read itself failed: the section then says so and nothing else. */
export function emptyDbFacts(now: number, error: string, capBytes: number | null = null): DbFacts {
  return { now, sizeBytes: null, capBytes, tables: [], unusedIndexes: [], statements: null, connections: { open: null, max: null, idleInTx: 0 }, tempBytes: null, kv: [], expiredLocks: null, oldest: [], previous: null, upkeep: null, error };
}

// ------------------------------------------------------------------ the judgement

export function judgeDb(f: DbFacts): DbItem[] {
  const items: DbItem[] = [];
  const add = (id: string, level: DbLevel, text: string) => items.push({ id, level, text });
  if (f.error) {
    add("db-read", "amber", `The database's own statistics could not be read: ${f.error}`);
    return items;
  }

  // Size, against the plan's cap where it is known, and its growth since the last kept day.
  const growth = f.previous ? dailyGrowth(f.now, f.sizeBytes, f.previous.total, f.previous.at) : null;
  // A percentage of an early, small size reads like runaway growth (dataaudit2 M12: "+29% a day" was mostly one-off
  // loads against the only kept day); the bytes a day are said beside it.
  const bytesDay = (nowB: number | null, thenB: number | null | undefined) => (f.previous && nowB != null && thenB != null && f.now - f.previous.at >= 43_200_000 ? (nowB - thenB) / ((f.now - f.previous.at) / 86400_000) : null);
  const perDayText = (b: number | null) => (b == null ? "" : ` (${b >= 0 ? "+" : "−"}${bytesText(Math.abs(b))} a day)`);
  const growthText = growth == null ? "growth: no earlier day kept yet" : `${growth >= 0 ? "+" : ""}${pct(growth)} a day since ${f.previous!.day}${perDayText(bytesDay(f.sizeBytes, f.previous!.total))}`;
  if (f.sizeBytes == null) add("db-size", "amber", "The database's size could not be read.");
  else if (f.capBytes && f.capBytes > 0) {
    const share = f.sizeBytes / f.capBytes;
    add("db-size", share > CAP_RED ? "red" : share > CAP_AMBER ? "amber" : "green", `The database is ${bytesText(f.sizeBytes)}, ${pct(share)} of the plan's ${bytesText(f.capBytes)} (${growthText})${share > CAP_AMBER ? `: over ${pct(share > CAP_RED ? CAP_RED : CAP_AMBER)} of the storage cap` : ""}.`);
  } else {
    const fast = growth != null && growth > GROWTH_AMBER;
    add("db-size", fast ? "amber" : "green", `The database is ${bytesText(f.sizeBytes)} (${growthText}; the plan's storage cap is not visible to the site, so size only)${fast ? `: growing more than ${pct(GROWTH_AMBER)} a day` : ""}.`);
  }

  // The biggest tables, with the planner's row estimate (never a count) and growth.
  const top = [...f.tables].sort((a, b) => b.totalBytes - a.totalBytes).slice(0, 6);
  if (top.length) add("db-tables", "green", `Biggest tables: ${top.map((t) => `${t.table} ${bytesText(t.totalBytes)}${t.rowsEst != null && t.rowsEst >= 0 ? ` (~${fmt(t.rowsEst)} rows)` : ""}`).join(", ")}.`);
  if (f.previous) {
    const fast = f.tables
      .filter((t) => t.totalBytes >= GROWTH_MIN_BYTES)
      .map((t) => ({ t, g: dailyGrowth(f.now, t.totalBytes, f.previous!.tables[t.table], f.previous!.at) }))
      .filter((x): x is { t: TableStat; g: number } => x.g != null && x.g > GROWTH_AMBER)
      .sort((a, b) => b.g - a.g);
    if (fast.length) add("db-growth", "amber", `Growing more than ${pct(GROWTH_AMBER)} a day: ${fast.map((x) => `${x.t.table} +${pct(x.g)} a day (${(() => { const b = bytesDay(x.t.totalBytes, f.previous!.tables[x.t.table]); return b == null ? "" : `+${bytesText(b)} a day, `; })()}now ${bytesText(x.t.totalBytes)})`).join(", ")}.`);
    else add("db-growth", "green", `No table of ${bytesText(GROWTH_MIN_BYTES)} or more grew over ${pct(GROWTH_AMBER)} a day since ${f.previous.day}.`);
  }

  // Dead rows, and how long since each table was cleaned and its statistics refreshed.
  const deadOf = (t: TableStat) => t.dead / Math.max(1, t.live + t.dead);
  const dead = f.tables.filter((t) => t.dead >= DEAD_MIN && deadOf(t) > DEAD_AMBER).sort((a, b) => deadOf(b) - deadOf(a));
  const worstDead = [...f.tables].sort((a, b) => deadOf(b) - deadOf(a))[0];
  if (dead.length) {
    const red = dead.some((t) => deadOf(t) > DEAD_RED);
    add("db-dead", red ? "red" : "amber", `Dead rows over ${pct(red ? DEAD_RED : DEAD_AMBER)}: ${dead.map((t) => `${t.table} ${pct(deadOf(t))} (${fmt(t.dead)}; last cleaned ${t.lastVacuum ? t.lastVacuum.slice(0, 16).replace("T", " ") : "never"})`).join(", ")}. Autovacuum should clear these; if it stays, the table is rewritten faster than it is cleaned.`);
  } else add("db-dead", "green", `Dead rows are low: the worst is ${worstDead ? `${worstDead.table} at ${pct(deadOf(worstDead))}` : "–"} (limit ${pct(DEAD_AMBER)}).`);
  const stale = f.tables.filter((t) => {
    const age = daysSince(t.lastAnalyze, f.now);
    const rows = Math.max(t.live, t.rowsEst ?? 0, 1);
    return t.modSinceAnalyze >= 1000 && t.modSinceAnalyze / rows > STALE_MOD_SHARE && (age == null || age > STALE_ANALYZE_DAYS);
  });
  if (stale.length) add("db-analyze", "amber", `Statistics stale (over ${STALE_ANALYZE_DAYS} days and ${pct(STALE_MOD_SHARE)} of rows changed since): ${stale.map((t) => `${t.table} (${fmt(t.modSinceAnalyze)} changed)`).join(", ")}. The db upkeep step re-analyses these.`);

  // Indexes: unused ones that cost writes, and big tables read end to end.
  const unused = f.unusedIndexes.filter((i) => i.bytes >= UNUSED_INDEX_BYTES);
  if (unused.length) add("db-unused-index", "amber", `Indexes never used since the statistics began: ${unused.map((i) => `${i.index} on ${i.table} (${bytesText(i.bytes)})`).join(", ")}. Each costs every write; drop only after a full week of statistics shows no use.`);
  const seqDays = f.previous?.seq ? Math.max(0.5, (f.now - f.previous.at) / 86400_000) : null;
  const seqHeavy = f.tables.flatMap((t) => {
    const rows = Math.max(t.live, t.rowsEst ?? 0);
    const perRead = t.seqScan > 0 ? t.seqRead / t.seqScan : 0;
    if (!(rows >= SEQ_HEAVY_MIN_ROWS && perRead >= rows * SEQ_HEAVY_SHARE)) return [];
    const before = f.previous?.seq?.[t.table];
    if (seqDays != null && before != null) {
      const perDay = Math.max(0, t.seqScan - before) / seqDays;
      return perDay >= SEQ_HEAVY_PER_DAY ? [`${t.table} (${fmt(perDay)} full reads a day since ${f.previous!.day}, ~${fmt(perRead)} rows each)`] : [];
    }
    return t.seqScan >= SEQ_HEAVY_TOTAL ? [`${t.table} (${fmt(t.seqScan)} full reads since the statistics began, ~${fmt(perRead)} rows each, against ${fmt(t.idxScan)} index reads)`] : [];
  });
  if (seqHeavy.length) add("db-seq", "amber", `Big tables often read end to end: ${seqHeavy.join(", ")}. A hot query there lacks a usable index.`);
  else add("db-seq", "green", "No big table is mostly read end to end.");

  // Statements.
  if (f.statements == null) add("db-statements", "green", "Slowest statements: not enabled (pg_stat_statements is not installed).");
  else {
    const slow = f.statements.filter((s) => s.calls >= STATEMENT_MIN_CALLS && s.meanMs > SLOW_STATEMENT_MS).sort((a, b) => b.meanMs - a.meanMs);
    const listed = (slow.length ? slow : [...f.statements].sort((a, b) => b.totalMs - a.totalMs)).slice(0, 3);
    const text = listed.map((s) => `${fmt(s.meanMs)} ms × ${fmt(s.calls)}: ${s.query.replace(/\s+/g, " ").slice(0, 80)}`).join("; ");
    add("db-statements", slow.length ? "amber" : "green", slow.length ? `Statements averaging over ${fmt(SLOW_STATEMENT_MS)} ms: ${text}.` : `No statement averages over ${fmt(SLOW_STATEMENT_MS)} ms${text ? `; the most time: ${text}` : ""}.`);
  }

  // Connections.
  const { open, max, idleInTx } = f.connections;
  const share = open != null && max ? open / max : null;
  if (idleInTx > 0) add("db-connections", "red", `${idleInTx} connection(s) idle inside a transaction (they hold locks and block cleaning); ${open ?? "–"} open of ${max ?? "–"}.`);
  else if (share == null) add("db-connections", "amber", "Open connections could not be read.");
  else add("db-connections", share > CONN_RED ? "red" : share > CONN_AMBER ? "amber" : "green", `${fmt(open!)} connections open of the server's limit of ${fmt(max!)} (${pct(share)}).`);

  // Temporary files (sorts that spilled to disk), when the growth is known.
  if (f.tempBytes != null && f.previous?.tempBytes != null) {
    const days = Math.max(0.5, (f.now - f.previous.at) / 86400_000);
    const perDay = Math.max(0, f.tempBytes - f.previous.tempBytes) / days;
    add("db-temp", perDay > 5e9 ? "amber" : "green", `Sorts spilled ${bytesText(perDay)} a day to temporary files since ${f.previous.day}${perDay > 5e9 ? " (over 5 GB a day: a big sort or hash needs more memory or an index)" : ""}.`);
  }

  // kv: families by count and bytes, each with its rule; a family growing with no rule is amber.
  if (f.kv.length) {
    const keys = f.kv.reduce((s, k) => s + k.keys, 0);
    const bytes = f.kv.reduce((s, k) => s + k.bytes, 0);
    const top3 = f.kv.slice(0, 4).map((k) => `${k.family} ${fmt(k.keys)} keys ${bytesText(k.bytes)}`).join(", ");
    add("db-kv", "green", `kv holds ${fmt(keys)} keys, ${bytesText(bytes)}, in ${fmt(f.kv.length)} families; biggest: ${top3}.`);
    if (f.previous) {
      const growing = f.kv.filter((k) => {
        if (k.family === "(single keys)" || ruleForFamily(k.family)) return false;
        const before = f.previous!.families[k.family] ?? 0;
        return k.keys - before >= FAMILY_MIN_GAIN && (before === 0 || (k.keys - before) / before > FAMILY_GROWTH);
      });
      if (growing.length) add("db-kv-growth", "amber", `kv families growing with no keep or expiry rule (retention.ts): ${growing.map((k) => `${k.family} ${fmt(f.previous!.families[k.family] ?? 0)} → ${fmt(k.keys)} keys`).join(", ")}.`);
    }
  }
  if (f.expiredLocks != null) add("db-locks", f.expiredLocks > 50 ? "amber" : "green", `${fmt(f.expiredLocks)} expired page-lock row(s) waiting for upkeep to remove them.`);

  // Oldest row per retention rule (KEEP: these only say how far back each store reaches).
  const reach = f.oldest.filter((o) => o.oldest).map((o) => `${o.store} from ${String(o.oldest).slice(0, 10)}`);
  if (reach.length) add("db-reach", "green", `Kept stores reach back: ${reach.join(", ")} (every store is kept; see retention.ts).`);

  // Upkeep.
  const upAge = f.upkeep ? (f.now - f.upkeep.at) / 3600_000 : null;
  if (upAge == null) add("db-upkeep", "amber", "The collector's db upkeep step has not run yet.");
  else add("db-upkeep", upAge > UPKEEP_STALE_HOURS ? "amber" : "green", `db upkeep last ran ${upAge < 1 ? "under an hour" : `${Math.round(upAge)} h`} ago: ${f.upkeep!.note}`);
  return items;
}

/** Store names whose oldest row the section reports, with the column read (each has an index on it). */
export const OLDEST_COLUMNS: Record<string, string> = Object.fromEntries(
  STORE_RULES.filter((r) => r.kind === "table").map((r) => [r.store, r.store === "screen_days" ? "day" : r.store === "estimates" ? "made_at" : "at"]),
);

/** dataaudit8 H4: db upkeep vacuums at most one table a run, only one this small (a plain VACUUM, never FULL). */
export const VACUUM_MAX_HEAP_BYTES = 64 * 1024 * 1024;
/** ...and only one not cleaned (by autovacuum or by hand) within this long. */
export const VACUUM_AFTER_MS = 60 * 60_000;

/**
 * The table db upkeep vacuums this run (dataaudit8 H4: universe_names held 51% dead rows at the daily check, two minutes
 * after a cleaning, because its nightly price copy rewrites most rows; autovacuum only comes back at its own scale). The
 * most-dead table over DEAD_AMBER with at least DEAD_MIN dead rows, heap under VACUUM_MAX_HEAP_BYTES, not cleaned within
 * VACUUM_AFTER_MS; null when none. Pure: tested in dataaudit8.test.ts.
 */
export function pickVacuum(rows: ReadonlyArray<{ table: string; live: number; dead: number; heapBytes: number | null; lastVacuum: string | null }>, nowMs: number): string | null {
  const share = (r: { live: number; dead: number }) => r.dead / Math.max(1, r.live + r.dead);
  const ok = rows.filter((r) => {
    if (!/^[a-z_][a-z0-9_]*$/.test(r.table)) return false;
    if (r.dead < DEAD_MIN || share(r) <= DEAD_AMBER) return false;
    if (r.heapBytes == null || r.heapBytes > VACUUM_MAX_HEAP_BYTES) return false;
    const last = r.lastVacuum ? Date.parse(r.lastVacuum) : NaN;
    return !(Number.isFinite(last) && nowMs - last < VACUUM_AFTER_MS);
  });
  ok.sort((a, b) => share(b) - share(a) || (a.table < b.table ? -1 : 1));
  return ok[0]?.table ?? null;
}
