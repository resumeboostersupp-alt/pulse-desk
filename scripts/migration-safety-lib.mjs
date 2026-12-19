// @ts-check
// Migration safety (enterprise1, 2026-12-19; standing rule "additive migrations only"). Every migration file numbered
// FIRST_CHECKED or later is read before it can reach the deploy (scripts/migrate.mjs applies each file in ONE
// transaction during `npm run build`, against the live database, with the site serving):
//   - refused outright: anything that removes or renames what is there (DROP ..., ALTER ... DROP, TRUNCATE, DELETE
//     FROM, RENAME, a column's TYPE change), because the data is kept by rule and a running build still reads it;
//   - refused on a table the file did not create (an existing table, possibly large, read and written by the
//     collector while the migration holds its lock): a plain CREATE INDEX (it blocks every write until built), SET NOT
//     NULL and ADD CONSTRAINT without NOT VALID (full scans under an exclusive lock), a column whose default is
//     volatile or GENERATED ... STORED (rewrites the table), VACUUM FULL, CLUSTER, REINDEX, LOCK TABLE;
//   - refused always: CREATE INDEX CONCURRENTLY and other statements that cannot run inside a transaction (the apply
//     would fail mid-deploy).
// A statement the author has weighed can be let through by a comment in the same file naming the rule and the table
// with a reason, e.g. `-- migration-safety: allow index on bets: 40k rows, about 1 s`, so the exception is in the
// diff for review. Pure; the CLI is scripts/migration-safety.mjs.

/** Files before this number were written before the check and are not re-judged (they ran long ago). */
export const FIRST_CHECKED = 261;

/** Removes comments, string literals and dollar-quoted bodies (a function's body may say DELETE; that is not DDL). */
export function stripSql(sql) {
  let out = "";
  let i = 0;
  const s = String(sql);
  while (i < s.length) {
    const c = s[i];
    const n = s[i + 1];
    if (c === "-" && n === "-") {
      const e = s.indexOf("\n", i);
      i = e < 0 ? s.length : e;
    } else if (c === "/" && n === "*") {
      const e = s.indexOf("*/", i + 2);
      i = e < 0 ? s.length : e + 2;
      out += " ";
    } else if (c === "'") {
      let j = i + 1;
      while (j < s.length && !(s[j] === "'" && s[j + 1] !== "'")) j += s[j] === "'" ? 2 : 1;
      i = j + 1;
      out += "''";
    } else if (c === "$") {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(s.slice(i));
      if (m) {
        const e = s.indexOf(m[0], i + m[0].length);
        i = e < 0 ? s.length : e + m[0].length;
        out += "$$";
      } else {
        out += c;
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Statements, whitespace collapsed, upper-cased for matching. */
export const statements = (sql) =>
  stripSql(sql)
    .split(";")
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter(Boolean);

const ident = String.raw`(?:"[^"]+"|[A-Za-z_][\w$]*)(?:\.(?:"[^"]+"|[A-Za-z_][\w$]*))?`;
/** "public"."Bets" -> bets; public.bets -> bets. */
export const tableName = (raw) =>
  String(raw ?? "")
    .split(".")
    .pop()
    .replace(/"/g, "")
    .toLowerCase();

/** Tables a file creates (their locks hold nothing anyone else is waiting on). */
export function createdTables(stmts) {
  const out = new Set();
  const re = new RegExp(String.raw`^CREATE (?:UNLOGGED |TEMP(?:ORARY)? )?TABLE (?:IF NOT EXISTS )?(${ident})`, "i");
  for (const st of stmts) {
    const m = re.exec(st);
    if (m) out.add(tableName(m[1]));
  }
  return out;
}

/** The `-- migration-safety: allow <rule> on <table>: <reason>` lines of a file. */
export function allowances(sql) {
  const out = [];
  for (const m of String(sql).matchAll(/--\s*migration-safety:\s*allow\s+([a-z-]+)\s+on\s+([\w."]+|\*)\s*:\s*(.+)$/gim)) {
    out.push({ rule: m[1].toLowerCase(), table: m[2] === "*" ? "*" : tableName(m[2]), reason: m[3].trim() });
  }
  return out;
}

const VOLATILE = /\b(?:RANDOM|GEN_RANDOM_UUID|UUID_GENERATE_V[14]|CLOCK_TIMESTAMP|TIMEOFDAY|NEXTVAL)\s*\(/i;
const ALTER_TABLE = new RegExp(String.raw`^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(${ident})`, "i");

/**
 * The findings for one statement. `created`: tables this file creates.
 * @returns {Array<{ rule: string, table: string, text: string }>}
 */
export function judgeStatement(st, created) {
  const out = [];
  const add = (rule, table, text) => out.push({ rule, table: table || "*", text });
  const alter = ALTER_TABLE.exec(st);
  const at = alter ? tableName(alter[1]) : "";
  const existing = (t) => !!t && !created.has(t);

  // Removing or renaming what is there.
  if (/^DROP\b/i.test(st)) add("drop", tableName(/^DROP (?:MATERIALIZED VIEW|FOREIGN TABLE|[A-Z]+) (?:CONCURRENTLY )?(?:IF EXISTS )?([\w."]+)/i.exec(st)?.[1]) || "*", "DROP removes what is there (migrations are additive only)");
  if (alter && /\bDROP\b/i.test(st)) add("drop", at, "ALTER TABLE ... DROP removes a column, constraint or default (migrations are additive only)");
  if (/^TRUNCATE\b/i.test(st)) add("truncate", tableName(/^TRUNCATE (?:TABLE )?(?:ONLY )?([\w."]+)/i.exec(st)?.[1]), "TRUNCATE deletes every row (data is kept by rule)");
  if (/^DELETE FROM\b/i.test(st)) add("delete", tableName(/^DELETE FROM (?:ONLY )?([\w."]+)/i.exec(st)?.[1]), "DELETE in a migration removes data (data is kept by rule)");
  if (/^ALTER \w+(?: \w+)? .*\bRENAME\b/i.test(st)) add("rename", at || "*", "RENAME breaks the build still serving, which reads the old name");
  if (alter && /\bALTER (?:COLUMN )?[\w"]+ (?:SET DATA )?TYPE\b/i.test(st)) add("type", at, "changing a column's type rewrites the table under an exclusive lock and can break readers");

  // Long locks on a table the file did not create.
  const idx = new RegExp(String.raw`^CREATE (?:UNIQUE )?INDEX (CONCURRENTLY )?(?:IF NOT EXISTS )?(?:${ident} )?ON (?:ONLY )?(${ident})`, "i").exec(st);
  if (idx && idx[1]) add("concurrently", tableName(idx[2]), "CREATE INDEX CONCURRENTLY cannot run inside a transaction, and scripts/migrate.mjs applies each file in one");
  else if (idx && existing(tableName(idx[2]))) add("index", tableName(idx[2]), "a plain CREATE INDEX on an existing table blocks every write to it until the index is built");
  if (alter && existing(at)) {
    if (/\bSET NOT NULL\b/i.test(st)) add("not-null", at, "SET NOT NULL scans the whole table under an exclusive lock");
    if (/\bADD (?:CONSTRAINT [\w"]+ )?(?:CHECK|FOREIGN KEY|UNIQUE|PRIMARY KEY|EXCLUDE)\b/i.test(st) && !/\bNOT VALID\b/i.test(st)) add("constraint", at, "ADD CONSTRAINT without NOT VALID scans (or indexes) the whole table under a lock");
    if (/\bADD (?:COLUMN )?/i.test(st) && (/\bGENERATED ALWAYS AS\b.*\bSTORED\b/i.test(st) || (/\bDEFAULT\b/i.test(st) && VOLATILE.test(st)))) add("rewrite", at, "a column with a volatile default or GENERATED ... STORED rewrites the whole table");
  }
  if (/^VACUUM\b/i.test(st)) add("concurrently", "*", "VACUUM cannot run inside a transaction");
  if (/^(?:CLUSTER|REINDEX)\b/i.test(st)) {
    if (/\bCONCURRENTLY\b/i.test(st)) add("concurrently", "*", "REINDEX CONCURRENTLY cannot run inside a transaction");
    else add("lock", "*", "CLUSTER / REINDEX lock the table for the whole rebuild");
  }
  if (/^LOCK\b/i.test(st)) add("lock", tableName(/^LOCK (?:TABLE )?(?:ONLY )?([\w."]+)/i.exec(st)?.[1]), "LOCK TABLE in a migration blocks the site's readers or writers");
  if (/^(?:CREATE|DROP) DATABASE\b|^ALTER SYSTEM\b/i.test(st)) add("concurrently", "*", "cannot run inside a transaction");
  return out;
}

/** Rules a comment can never let through (they fail mid-deploy whatever the reason). */
const NEVER_ALLOWED = new Set(["concurrently"]);

/**
 * Judges one migration file.
 * @param {string} name e.g. "0261_x.sql"
 * @param {string} sql
 * @returns {{ checked: boolean, refused: Array<{ rule: string, table: string, text: string, statement: string }>, allowed: Array<{ rule: string, table: string, reason: string }> }}
 */
export function judgeMigration(name, sql) {
  const num = Number(/^(\d+)/.exec(name)?.[1] ?? NaN);
  if (!Number.isFinite(num) || num < FIRST_CHECKED) return { checked: false, refused: [], allowed: [] };
  const stmts = statements(sql);
  const created = createdTables(stmts);
  const allow = allowances(sql);
  const refused = [];
  const allowed = [];
  for (const st of stmts) {
    for (const f of judgeStatement(st, created)) {
      const a = NEVER_ALLOWED.has(f.rule) ? null : allow.find((x) => x.rule === f.rule && (x.table === "*" || x.table === f.table) && x.reason.length >= 10);
      if (a) allowed.push({ rule: f.rule, table: f.table, reason: a.reason });
      else refused.push({ ...f, statement: st.slice(0, 160) });
    }
  }
  return { checked: true, refused, allowed };
}
