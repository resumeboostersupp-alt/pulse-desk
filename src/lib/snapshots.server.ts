// Point-in-time snapshots (datafound stage B; migration 0088). Several stores are overwritten in place, so what the
// site knew on a past day is lost: the next earnings date per company, the newest short-interest report, the futures
// curve, fund flows, the listing master's status flags (deficient, delinquent, bankrupt). A history test needs what
// was known then. keepSnapshot() stores a new row only when the content changed (by hash), so each row is the content
// as known from its known_at until the next row. The collector step "snapshots" copies the stores in SNAPSHOT_SOURCES
// from kv, once a pass, no outside request.
import { createHash } from "node:crypto";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** A body larger than this is not kept (a guard on the table's size; the sources below are far smaller). */
export const MAX_SNAPSHOT_BYTES = 1_500_000;

export type SnapshotSource = { dataset: string; why: string; read: (sql: Sql) => Promise<{ key: string; body: unknown } | null> };

const kvValue = async (sql: Sql, key: string): Promise<unknown> => {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? (typeof row.value === "string" ? JSON.parse(row.value) : row.value) : null;
};
const kvWhole = (dataset: string, key: string, why: string): SnapshotSource => ({ dataset, why, read: async (sql) => ({ key, body: await kvValue(sql, key) }) });

export const SNAPSHOT_SOURCES: readonly SnapshotSource[] = [
  kvWhole("earnings-calendar", "catalysts-calendar", "the next earnings date per company; the store keeps the next date only"),
  kvWhole("futures-curve", "feed:commod-curve", "the futures curve; past curve shapes cannot be rebuilt for free"),
  kvWhole("etf-flows", "feed:tftc-etf-flows", "bitcoin fund flows as first shown (one of three sources: M6)"),
  kvWhole("treasury-curve", "feed:macro-tsy-curve", "the Treasury curve as read"),
  {
    dataset: "short-interest",
    why: "the newest FINRA short-interest report as first read (the store keeps about six reports)",
    read: async (sql) => {
      const [row] = await sql<{ key: string; value: unknown }>`select key, value from kv where key like 'short-interest:%' order by key desc limit 1`;
      return row ? { key: row.key, body: typeof row.value === "string" ? JSON.parse(row.value) : row.value } : null;
    },
  },
  {
    dataset: "listing-flags",
    why: "the listing master's status flags (when-issued, deficient, delinquent, bankrupt); the master keeps today's only",
    read: async (sql) => {
      const v = (await kvValue(sql, "feed:listed-directory")) as { flags?: Record<string, string> } | null;
      return v?.flags ? { key: "flags", body: v.flags } : null;
    },
  },
];

export const bodyHash = (body: unknown): string => createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 32);

/** Stores the body when it differs from the newest kept for (dataset, key). Returns whether a row was written. */
export async function keepSnapshot(sql: Sql, dataset: string, key: string, body: unknown, knownAt: string = new Date().toISOString()): Promise<"kept" | "unchanged" | "too big" | "empty"> {
  if (body == null) return "empty";
  const text = JSON.stringify(body);
  if (text.length > MAX_SNAPSHOT_BYTES) return "too big";
  const hash = bodyHash(body);
  const [last] = await sql<{ body_hash: string }>`select body_hash from snapshots where dataset = ${dataset} and key = ${key} order by known_at desc limit 1`;
  if (last?.body_hash === hash) return "unchanged";
  await sql`insert into snapshots (dataset, key, known_at, body_hash, bytes, body) values (${dataset}, ${key}, ${knownAt}::timestamptz, ${hash}, ${text.length}, ${text}::jsonb) on conflict do nothing`;
  return "kept";
}

/** The body as known at a time (the newest row at or before it), or null. */
export async function snapshotAt<T = unknown>(sql: Sql, dataset: string, key: string, at: string): Promise<{ knownAt: string; body: T } | null> {
  const [row] = await sql<{ known_at: unknown; body: unknown }>`select known_at, body from snapshots where dataset = ${dataset} and key = ${key} and known_at <= ${at}::timestamptz order by known_at desc limit 1`;
  if (!row) return null;
  return { knownAt: row.known_at instanceof Date ? row.known_at.toISOString() : String(row.known_at), body: (typeof row.body === "string" ? JSON.parse(row.body) : row.body) as T };
}

/** The collector step "snapshots": every source, inside the deadline. */
export async function runSnapshots(sql: Sql, until: number, sources: readonly SnapshotSource[] = SNAPSHOT_SOURCES): Promise<string> {
  const kept: string[] = [];
  let same = 0;
  const other: string[] = [];
  for (const s of sources) {
    if (until - Date.now() < 2_000) {
      other.push(`${s.dataset} waits`);
      continue;
    }
    try {
      const got = await s.read(sql);
      const r = got ? await keepSnapshot(sql, s.dataset, got.key, got.body) : "empty";
      if (r === "kept") kept.push(s.dataset);
      else if (r === "unchanged") same++;
      else other.push(`${s.dataset} ${r}`);
    } catch (e) {
      other.push(`${s.dataset} not read (${(e instanceof Error ? e.message : String(e)).slice(0, 60)})`);
    }
  }
  return `snapshots: ${kept.length} kept${kept.length ? ` (${kept.join(", ")})` : ""}, ${same} unchanged${other.length ? `; ${other.join(", ")}` : ""}`;
}
