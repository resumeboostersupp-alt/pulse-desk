// The backup restore drill's rules (cicd3 drill (d), CI/CD audit 2 item 18, 2026-12-20). The weekly backup
// (backup.yml) had never been restored: a corrupt, truncated or schema-mismatched archive would be found only when it
// was needed. Once a month .github/workflows/backup-restore-drill.yml downloads the newest backup, decrypts it, builds
// an EMPTY database in a throwaway Postgres container on the runner from migrations/, loads every table into it and
// compares row counts with the export's own list. It never connects to the live database: isThrowawayUrl refuses any
// host but the runner's own, and the job has no DATABASE_URL secret. Pure parts here; scripts/backup-restore-drill.mjs
// runs them. Tested in backup-drill-lib.test.mjs (a real restore into PGlite).
import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";

/** The newest backup may be at most this old (weekly job, plus a dropped start the upkeep restarts). */
export const MAX_BACKUP_AGE_DAYS = 9;
/** Rows per insert. */
export const BATCH = 1000;

/** Only the runner's own Postgres (the job's service container) may be restored into. */
export function isThrowawayUrl(url) {
  try {
    const u = new URL(String(url));
    return /^postgres(ql)?:$/.test(u.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

const ident = (name) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`not a plain identifier: ${name}`);
  return `"${name}"`;
};

/** The columns a restored row may set: the table's own, minus generated ones, that the export's rows carry. */
export async function restorableColumns(query, table, sampleRow) {
  const { rows } = await query("select column_name, is_generated, generation_expression from information_schema.columns where table_schema = current_schema() and table_name = $1 order by ordinal_position", [table]);
  if (!rows.length) throw new Error(`${table} does not exist in the restored schema`);
  const keys = new Set(Object.keys(sampleRow ?? {}));
  const cols = rows.filter((r) => r.is_generated !== "ALWAYS" && r.generation_expression == null && keys.has(r.column_name)).map((r) => r.column_name);
  const unknown = [...keys].filter((k) => !rows.some((r) => r.column_name === k));
  return { cols, unknown };
}

/** One insert of a batch of exported rows (JSON objects), by column name, into the restored table (an identity column keeps the exported value). */
export function insertSql(table, cols) {
  const list = cols.map(ident).join(", ");
  return `insert into ${ident(table)} (${list}) overriding system value select ${list} from json_populate_recordset(null::${ident(table)}, $1::json)`;
}

/** Restores one table from its gzip NDJSON file; returns { lines, unknown } (unknown: exported keys the schema lacks). */
export async function restoreTable(query, table, gzPath) {
  const rl = createInterface({ input: createReadStream(gzPath).pipe(createGunzip()), crlfDelay: Infinity });
  let batch = [];
  let lines = 0;
  let plan = null;
  const flush = async () => {
    if (!batch.length) return;
    await query(insertSql(table, plan.cols), [JSON.stringify(batch)]);
    batch = [];
  };
  for await (const line of rl) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    plan ??= await restorableColumns(query, table, row);
    batch.push(row);
    lines += 1;
    if (batch.length >= BATCH) await flush();
  }
  if (plan) await flush();
  return { lines, unknown: plan?.unknown ?? [] };
}

/**
 * The drill's verdict per table and overall. list: the export's own list.json ({ tables: [{ table, rows }] }, counted
 * when the export began); got: { [table]: { lines, restored, unknown, error? } }. A table passes when every exported
 * line was restored (restored === lines) and no row is missing against the list (lines >= rows; a few more is a row
 * written while the export ran). Exported keys the current schema lacks are a failure too: a column was dropped or
 * renamed since, and those values would be lost on a real restore.
 */
export function drillVerdict(list, got, backupAt, nowMs) {
  const tables = Array.isArray(list?.tables) ? list.tables : [];
  const rows = tables.map((t) => {
    const g = got[t.table] ?? null;
    const expected = Number.isFinite(Number(t.rows)) && t.rows != null ? Number(t.rows) : null;
    const problems = [];
    if (!g) problems.push("not in the archive");
    else {
      if (g.error) problems.push(`restore failed: ${g.error}`);
      if (g.restored !== g.lines) problems.push(`${g.lines} rows exported, ${g.restored} restored`);
      if (expected == null) problems.push("the export could not count it");
      else if (g.lines < expected) problems.push(`${expected - g.lines} rows missing against the export's count of ${expected}`);
      if (g.unknown?.length) problems.push(`exported columns the schema lacks: ${g.unknown.join(", ")}`);
    }
    return { table: t.table, expected, lines: g?.lines ?? null, restored: g?.restored ?? null, ok: !problems.length, problems };
  });
  const ageDays = Number.isFinite(Date.parse(backupAt)) ? (nowMs - Date.parse(backupAt)) / 86_400_000 : null;
  const overall = [];
  if (!rows.length) overall.push("the archive's list of tables is empty or missing");
  if (ageDays == null) overall.push("the newest backup's time is unknown");
  else if (ageDays > MAX_BACKUP_AGE_DAYS) overall.push(`the newest backup is ${Math.round(ageDays)} days old (weekly expected)`);
  return { ok: !overall.length && rows.every((r) => r.ok), rows, overall, ageDays };
}

/** The run summary: one line per table and the verdict, counts only (the repository and its logs are public). */
export function drillMarkdown(v, backupRun) {
  const lines = [`# Backup restore drill: ${v.ok ? "PASSED" : "FAILED"}`, "", `Backup: ${backupRun}${v.ageDays != null ? ` (${v.ageDays.toFixed(1)} days old)` : ""}, restored into a throwaway database on the runner (never the live one).`, "", "| Table | Export's count | Rows in the archive | Rows restored | Result |", "|---|---|---|---|---|"];
  for (const r of v.rows) lines.push(`| ${r.table} | ${r.expected ?? "?"} | ${r.lines ?? "-"} | ${r.restored ?? "-"} | ${r.ok ? "ok" : r.problems.join("; ")} |`);
  if (v.overall.length) lines.push("", ...v.overall.map((o) => `- ${o}`));
  return lines.join("\n") + "\n";
}
