// Test-only helpers for running server modules under `node --test`: an in-memory Postgres (PGLite) with every file
// in migrations/ applied, and a resolver for the app's "@/…" imports, which the bundler maps to src/. No network.
import { registerHooks } from "node:module";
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

/** A fresh in-memory database with every migration applied, as the Sql the app's server code takes. */
export async function migratedDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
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
