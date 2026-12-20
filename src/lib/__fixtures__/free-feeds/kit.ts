// Shared test kit for the free-feed loaders: an in-memory kv table (PGLite), a fake fetch that answers by URL
// pattern and records every call, and fixture reading. Used only by tests.
import { closeAfter } from "../../test-pglite.ts";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export const fixture = (name: string): unknown => JSON.parse(readFileSync(join(here, name), "utf8"));
export const fixtureText = (name: string): string => readFileSync(join(here, name), "utf8");

/** A kv table in PGLite, behind the same tagged-template surface as getSql(). */
export async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

export type Route = [RegExp, unknown | ((url: string, init?: RequestInit) => Response)];
export type Call = { url: string; method: string; body: string | null; headers: Record<string, string> };

/** A fetch that answers the first matching route: a value becomes a 200 JSON (or text) answer; a function returns its own Response. No match is a 404. */
export function fakeFetch(routes: Route[]) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : null, headers: { ...((init?.headers as Record<string, string>) ?? {}) } });
    const hit = routes.find(([re]) => re.test(url));
    if (!hit) return new Response("not found", { status: 404 });
    const v = hit[1];
    if (typeof v === "function") return (v as (u: string, i?: RequestInit) => Response)(url, init);
    return new Response(typeof v === "string" ? v : JSON.stringify(v), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetch: impl, calls };
}

export const status = (code: number) => () => new Response("", { status: code });
