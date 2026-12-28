// Test-only helpers for running server modules under `node --test`: an in-memory Postgres (PGLite) with every file
// in migrations/ applied, and a resolver for the app's "@/…" imports, which the bundler maps to src/. No network.
import { registerHooks } from "node:module";
import { after } from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Sql } from "./db.ts";

const SRC = fileURLToPath(new URL("../", import.meta.url));
let hooked = false;

/**
 * Maps "@/x" to src/x.ts (or .tsx). `stubs` replaces whole modules by specifier, e.g. "@/lib/db" with a module that
 * hands out the test's own database. Registered once per process; later calls add nothing.
 */
export function aliasImports(stubs: Record<string, string> = {}): void {
  if (hooked) return;
  hooked = true;
  registerHooks({
    resolve(spec, context, next) {
      if (stubs[spec]) return { url: stubs[spec], shortCircuit: true };
      if (spec.startsWith("@/")) {
        for (const file of [`${SRC}${spec.slice(2)}.ts`, `${SRC}${spec.slice(2)}.tsx`, `${SRC}${spec.slice(2)}`]) if (existsSync(file)) return next(pathToFileURL(file).href, context);
      }
      return next(spec, context);
    },
  });
}

/** A module standing in for "@/lib/db": getSql() returns whatever the test put in globalThis.__testSql__. */
export const DB_STUB = `data:text/javascript,${encodeURIComponent("export const dbSource = 'pglite'; export async function getSql() { return globalThis.__testSql__; }")}`;

// Every database this process opened. An open PGlite keeps a timer that holds the test process about 10 s after its
// last test (231 files idled 2,446 of 4,304 s of a CI run: tabs19), so they are all closed in one after() hook on the
// root, registered when this file is first imported (a hook made inside a test would close the database when that test
// ends, before later tests that share it). A test may still close its own first: closing twice is skipped.
const opened = new Set<{ close(): Promise<void>; closed?: boolean }>();
after(async () => {
  for (const db of opened) if (!db.closed) await db.close().catch(() => {});
  opened.clear();
});

/** Closes `pg` once the file's tests end. For tests that open a PGlite themselves. */
export function closeAfter<T extends { close(): Promise<void>; closed?: boolean }>(pg: T): T {
  opened.add(pg);
  return pg;
}

/** buys6: stores a session's shown stock BUYs (kv buys6-strict-days), newest first, for a test that reads a page's BUY list. */
export async function storeShownBuys(sql: Sql, day: string, names: readonly string[], missed: Record<string, number> = {}): Promise<void> {
  const { STRICT_DAYS_KEY } = await import("./buys6/shown.ts");
  const { readStrictDays } = await import("./buys6/shown.server.ts");
  const d = { day, at: "", up: true, laggard: null, names: names.map((s) => [s, s, 10]), missed, other: [] };
  const all = [d, ...(await readStrictDays(sql)).filter((x) => x.day !== day)].sort((a, b) => (a.day < b.day ? 1 : -1));
  await sql`insert into kv (key, value, at) values (${STRICT_DAYS_KEY}, ${JSON.stringify(all)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
}

/** A fresh in-memory database with every migration applied, as the Sql the app's server code takes. */
export async function migratedDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const dir = fileURLToPath(new URL("../../migrations/", import.meta.url));
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await pg.exec(readFileSync(`${dir}${name}`, "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}
