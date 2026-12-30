// The weekly encrypted export of the tables nothing else can rebuild (infra-b, 2026-12-14). Pure: which tables, read
// by which key, and the one page query. The route (/api/jobs?backup=list|page) is backup.server.ts; the workflow
// (.github/workflows/backup.yml) pages each table to gzip NDJSON and keeps it only encrypted with the owner's
// BACKUP_PASSPHRASE secret: the repository is public, and so are its workflow artifacts.
//
// Why these: the forward records (estimates: every registered test's predictions, made before their outcome) and the
// bet history (ticks, marks, results, trades, snapshots, mark events) were collected live and cannot be read again
// from any source; screen_days is the nightly scan as it stood each session. Prices, filings and feeds can be read
// again from their sources, so they are not here. register.json is in the repository already.

export type KeyType = "text" | "date" | "timestamptz" | "bigint";
export type BackupTable = { table: string; key: ReadonlyArray<{ col: string; type: KeyType }>; /** Fewer rows a page where a row is large. */ pageMax?: number };
const k = (col: string, type: KeyType) => ({ col, type });
export const BACKUP_TABLES: readonly BackupTable[] = [
  { table: "estimates", key: [k("id", "bigint")] },
  { table: "bet_ticks", key: [k("venue", "text"), k("id", "text"), k("at", "timestamptz")] },
  { table: "bet_marks", key: [k("venue", "text"), k("id", "text"), k("day", "date")] },
  { table: "bet_results", key: [k("venue", "text"), k("id", "text")] },
  { table: "bet_trades", key: [k("venue", "text"), k("trade_id", "text")] },
  { table: "bet_snaps", key: [k("venue", "text"), k("id", "text"), k("at", "timestamptz")] },
  { table: "bet_mark_events", key: [k("venue", "text"), k("id", "text")] },
  { table: "screen_days", key: [k("symbol", "text"), k("day", "date")] },
  // buys8: what left the exchanges and when, and each one's last closes. No free source gives them back.
  { table: "listing_events", key: [k("day", "date"), k("symbol", "text"), k("event", "text")] },
  { table: "stopped_listings", key: [k("symbol", "text"), k("left_on", "date")], pageMax: 200 },
  // src22: the service keeps about two days of its files, so a stored run cannot be read again.
  { table: "station_forecasts", key: [k("station", "text"), k("run_at", "timestamptz"), k("day", "date")] },
];
export const PAGE_MAX = 5_000;

export const tableOf = (name: string | null | undefined): BackupTable | null => BACKUP_TABLES.find((t) => t.table === name) ?? null;

/**
 * One page of a table in key order, after the cursor (the last row's key values as text), as one statement and its
 * parameters. Identifiers come only from BACKUP_TABLES; every value is a parameter. Each row comes back whole as JSON.
 */
export function pageQuery(t: BackupTable, cursor: readonly string[] | null, limit: number): { text: string; params: unknown[] } {
  if (cursor && cursor.length !== t.key.length) throw new Error(`a cursor for ${t.table} has ${t.key.length} values`);
  const cols = t.key.map((c, i) => `t.${c.col}::text as k${i}`).join(", ");
  const order = t.key.map((c) => `t.${c.col}`).join(", ");
  const n = Math.max(1, Math.min(t.pageMax ?? PAGE_MAX, Math.floor(Number(limit) || PAGE_MAX)));
  if (!cursor) return { text: `select row_to_json(t)::text as j, ${cols} from ${t.table} t order by ${order} limit $1`, params: [n] };
  const tuple = t.key.length === 1 ? `t.${t.key[0].col}` : `(${order})`;
  const values = t.key.map((c, i) => `$${i + 1}::${c.type}`);
  const right = t.key.length === 1 ? values[0] : `(${values.join(", ")})`;
  return { text: `select row_to_json(t)::text as j, ${cols} from ${t.table} t where ${tuple} > ${right} order by ${order} limit $${t.key.length + 1}`, params: [...cursor, n] };
}

/** The cursor for the page after a row. */
export const cursorOf = (row: Record<string, unknown>, t: BackupTable): string[] => t.key.map((_, i) => String(row[`k${i}`]));
