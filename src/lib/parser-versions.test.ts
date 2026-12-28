// e2e14 item 2: a parser fix reaches the kept copies. The first test is the guard: it fails when the code behind a kept
// copy changes and nobody said whether its figures did.
//   node --experimental-strip-types --test src/lib/parser-versions.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadFeed, warmEarly } from "./feed-cache.server.ts";
import { runSections } from "./feed-store.server.ts";
import { FEED_RULES } from "./feed-classes.ts";
import { rereadJob } from "./feed-warm.server.ts";
import { BY_PARAMETER, parserPrints } from "./parser-scan.ts";
import { olderParser, parserKey, PARSERS, parserVersion } from "./parser-versions.ts";
import { rereadable, rereadDue, rereadOlderParsers, REREAD_GAP_MS } from "./parser-reread.server.ts";

const NOW = Date.UTC(2026, 11, 28, 12, 7);
const HOUR = 3600_000;
const ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const HOW = "Say which: node --experimental-strip-types scripts/parser-versions.mjs --bump <key> (its figures read differently now) or --same <key> (they do not).";

test("every kept copy is in the table and its parser is the one the table knows", () => {
  const { prints, unread } = parserPrints(ROOT);
  const changed = [...prints].filter(([k, p]) => PARSERS[k]?.[1] !== p.print).map(([k, p]) => `${k in PARSERS ? "changed" : "new"} ${k} (${p.files.join(", ")})`);
  assert.deepEqual(changed, [], `A parser behind a kept copy changed. ${HOW}`);
  assert.deepEqual(Object.keys(PARSERS).filter((k) => !prints.has(k)), [], "in the table, read by nothing");
  const count: Record<string, number> = {};
  for (const f of unread) count[f] = (count[f] ?? 0) + 1;
  assert.deepEqual(count, BY_PARAMETER, "a loader whose key could not be worked out: write the key where the spec is, or name it in parser-scan.ts SHARED");
  assert.deepEqual(FEED_RULES.filter((r) => r.cls !== "retired" && !parserKey(r.key)).map((r) => r.key), []);
});

test("the guard sees a parser change however deep, and only that: not a comment, a refresh time or a type", () => {
  const root = mkdtempSync(join(tmpdir(), "parsers-"));
  try {
    mkdirSync(join(root, "src/lib"), { recursive: true });
    const write = (over: Partial<Record<"loader" | "parser" | "helper", string>> = {}) => {
      writeFileSync(join(root, "src/lib/a.server.ts"), over.loader ?? `import { parseA } from "./a.ts";\nexport const loadA = (d) => loadFeed({ key: "feed:a", source: "A", refreshMs: 5, read: async (get) => parseA(await get("https://a.example")) }, d);`);
      writeFileSync(join(root, "src/lib/a.ts"), over.parser ?? `import { num } from "./h.ts";\nexport function parseA(x) { return num(x); }\nexport const other = 1;`);
      writeFileSync(join(root, "src/lib/h.ts"), over.helper ?? `export const num = (x: unknown) => Number(x);`);
      return parserPrints(root, []).prints.get("feed:a")!.print;
    };
    const was = write();
    assert.notEqual(write({ helper: `export const num = (x: unknown) => Number(x) / 100;` }), was, "a helper two files away");
    assert.notEqual(write({ parser: `import { num } from "./h.ts";\nexport function parseA(x) { return num(x) || null; }` }), was);
    assert.equal(write({ parser: `import { num } from "./h.ts";\n// why\nexport function parseA(x) {\n  return num(x); // said\n}\nexport const other = 2;` }), was, "comments, spacing, and code it does not use");
    assert.equal(write({ loader: `import { parseA } from "./a.ts";\nexport const loadA = (d) => loadFeed({ key: "feed:a", source: "A, renamed", refreshMs: 60, budgetMs: 9, read: async (get) => parseA(await get("https://a.example")) }, d);` }), was);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/** A kv of one table, as the loaders write it. */
function store(rows: Record<string, unknown>) {
  const kv = new Map(Object.entries(structuredClone(rows)));
  const sql = async (s: TemplateStringsArray, ...v: unknown[]) => {
    const q = s.join("?");
    if (q.startsWith("select value")) return kv.has(String(v[0])) ? [{ value: kv.get(String(v[0])) }] : [];
    if (q.startsWith("select key")) return [...kv].map(([key, value]) => ({ key, value }));
    if (q.startsWith("insert")) kv.set(String(v[0]), JSON.parse(String(v[1])));
    return [];
  };
  return { kv, sql: sql as never };
}
/** Runs with one key's parser at another version, as after a deploy that changed it. */
async function atVersion<T>(key: string, v: number, run: () => Promise<T>): Promise<T> {
  const table = PARSERS as Record<string, readonly [number, string]>;
  const had = table[key];
  table[key] = [v, "test"];
  try {
    return await run();
  } finally {
    if (had) table[key] = had;
    else delete table[key];
  }
}
const host = (body: unknown, headers: Record<string, string> = {}) => {
  const asked: Array<Record<string, string>> = [];
  const f = (async (_u: string, init?: { headers?: Record<string, string> }) => {
    asked.push(init?.headers ?? {});
    if (init?.headers?.["If-None-Match"]) return new Response(null, { status: 304 });
    return new Response(JSON.stringify(body), { headers });
  }) as unknown as typeof fetch;
  return { f, asked };
};

test("a fixed parser reaches a day-long copy on the collector's turn, not at the deploy and not on a page view", async () => {
  const key = "feed:hf-trending"; // kept warm by the collector
  const at = NOW - HOUR;
  const spec = { key, source: "S", refreshMs: 24 * HOUR, read: async (get: (u: string) => Promise<unknown>) => ({ v: Number(((await get("https://a.example/x")) as { v: number }).v) * 2 }) };
  await atVersion(key, 2, async () => {
    const { kv, sql } = store({ [key]: { at, data: { v: 1 } } }); // read before copies carried a version
    const h = host({ v: 21 });
    const deps = { sql, fetch: h.f, now: NOW };
    assert.deepEqual((await loadFeed(spec, deps)).data, { v: 1 }, "a page view shows the kept copy");
    assert.deepEqual((await warmEarly(() => loadFeed(spec, deps))).data, { v: 1 }, "and so does a run whose turn is another job's");
    assert.equal(h.asked.length, 0);
    assert.deepEqual((await rereadOlderParsers(() => loadFeed(spec, deps))).data, { v: 42 });
    assert.equal((kv.get(key) as { pv: number }).pv, 2);
    await rereadOlderParsers(() => loadFeed(spec, { ...deps, now: NOW + HOUR }));
    assert.equal(h.asked.length, 1, "asked once for the change");
  });
  // This round's own deploy: every parser is at version 1, which is what a copy without a version counts as.
  const { sql } = store({ [key]: { at, data: { v: 1 } } });
  const h = host({ v: 21 });
  await rereadOlderParsers(() => loadFeed(spec, { sql, fetch: h.f, now: NOW }));
  assert.equal(h.asked.length, 0);
});

test("'not modified' cannot keep an old parser's reading: the request after a change asks in full", async () => {
  const key = "feed:s4-gistemp";
  const spec = { key, source: "S", refreshMs: 24 * HOUR, conditional: true, read: async (get: (u: string) => Promise<unknown>) => ({ v: ((await get("https://a.example/x")) as { v: number }).v }) };
  const row = { at: NOW - 25 * HOUR, data: { v: 1 }, validators: { "https://a.example/x": { etag: '"a"', lastModified: null } } };
  const h = host({ v: 7 }, { etag: '"a"' });
  assert.deepEqual((await loadFeed(spec, { sql: store({ [key]: row }).sql, fetch: h.f, now: NOW })).data, { v: 1 }, "same version: 304 keeps it");
  await atVersion(key, 2, async () => assert.deepEqual((await loadFeed(spec, { sql: store({ [key]: row }).sql, fetch: h.f, now: NOW })).data, { v: 7 }));
});

test("the sections of feed-store carry the version too", async () => {
  const key = "rates-extra:fiscal-mts";
  const section = { mts: { id: "fiscal-mts", host: "a.example", freshMs: 12 * HOUR, read: async (get: { json: (u: string) => Promise<unknown> }) => get.json("https://a.example/x") } };
  const { kv, sql } = store({ [key]: { v: 1, at: NOW - HOUR, data: { v: 1 } } });
  const h = host({ v: 9 });
  const read = () => runSections("rates-extra", section, NOW, { sql, fetch: h.f as never });
  await atVersion(key, 2, async () => {
    assert.deepEqual((await read()).mts.data, { v: 1 });
    assert.deepEqual((await rereadOlderParsers(read)).mts.data, { v: 9 });
  });
  assert.equal((kv.get(key) as { pv: number }).pv, 2);
});

test("when a copy may be read early: half an hour after its last read, once, never while its host is paused", () => {
  const key = "feed:hf-trending";
  const copy = { at: NOW - HOUR, pv: 1 };
  assert.equal(rereadable(key, copy, NOW, 2), true);
  assert.equal(rereadable(key, copy, NOW, 1), false, "same version");
  assert.equal(rereadable(key, { ...copy, pv: 3 }, NOW, 2), false, "made by a newer server: two builds never read in turns");
  assert.equal(rereadable(key, { ...copy, at: NOW - REREAD_GAP_MS + 1 }, NOW, 2), false);
  assert.equal(rereadable(key, { ...copy, triedAt: NOW - 1 }, NOW, 2), false, "one early try");
  assert.equal(rereadable(key, { ...copy, pausedAt: NOW - 1 }, NOW, 2), false);
  assert.equal(rereadable("feed:s1-sleeper-players", copy, NOW, 2), false, "the source allows one read a day");
  assert.equal(rereadDue("feed:coin-daily:BTC", copy, NOW, 2), true, "a page's own copy: when the page asks");
  assert.equal(olderParser(key, null), false);
  assert.equal(parserKey("feed:coin-daily:BTC"), "feed:coin-daily:");
  assert.equal(parserVersion("feed:nobody"), 1);
});

test("every parser changed at once: one job a lane each run, each copy read at most once, none left out", () => {
  const rules = FEED_RULES.filter((r) => r.cls === "warmed" && !r.prefix);
  for (const lane of ["feeds", "bets", "stocks"] as const) {
    const rows = new Map(rules.map((r) => [r.key, { key: r.key, value: { at: NOW - HOUR } as Record<string, unknown> }]));
    const jobs = new Set(rules.filter((r) => r.lane === lane).map((r) => r.job));
    const seen = new Set<string>();
    let runs = 0;
    for (let now = NOW; ; now += 30 * 60_000, runs++) {
      const job = rereadJob([...rows.values()], lane, now, new Map(), () => 2);
      if (!job) break;
      assert.ok(runs < 3 * jobs.size, `${lane} never finishes`);
      seen.add(job);
      for (const r of rules) if (r.job === job && r.key !== "feed:s1-sleeper-players") rows.set(r.key, { key: r.key, value: { at: now, pv: 2 } });
    }
    assert.deepEqual([...jobs].filter((j) => !seen.has(j!)), [], lane);
  }
});
