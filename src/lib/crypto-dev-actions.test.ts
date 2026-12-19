// rt2 stage 0: the crypto developer reader on the Actions runner. The pass's checks and merge (pure), the store route's
// server half against PGLite (every migration applied), the collector standing down, and the runner script itself run
// against a fake GitHub (no network, the token never printed).
//
//   node --experimental-strip-types --test src/lib/crypto-dev-actions.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import * as A from "./crypto-dev-actions.ts";
import type { DevStore, RepoRead } from "./crypto-dev.ts";
import { ALL_REPOS, CRYPTO_PROJECTS } from "./crypto-repos.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./crypto-dev.server.ts");

const NOW = Date.parse("2026-12-19T21:05:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function wholeRepo(at: string): RepoRead {
  return {
    meta: { at, v: { stars: 1, forks: 1, watchers: 1, openIssues: 0, pushedAt: at, archived: false, defaultBranch: "main", fullName: null } },
    weeks: { at, v: Array.from({ length: 52 }, (_, k) => ({ week: iso(NOW - (52 - k) * 7 * 86400_000).slice(0, 10), total: 3 })) },
    commits: { at, v: { c84: 30, p84: 20, people: ["a"], capped: false, top: [["a", 30]] } },
    contributors: { at, v: { active: ["a"], listed: 1 } },
    search: { at, v: { prsOpened30: 1, prsMerged30: 1, issuesOpened30: 1, issuesClosed30: 0 } },
    releases: { at, v: { latest: null, last90: 0 } },
    missing: null,
  };
}
const fullPass = (at = iso(NOW - 60_000)): A.ActionsPass => ({ version: A.PASS_VERSION, startedAt: iso(NOW - 120_000), finishedAt: iso(NOW - 30_000), repos: Object.fromEntries(ALL_REPOS.map((r) => [r, wholeRepo(at)])), requests: { core: 500, search: 216 }, refused: null, stoppedLow: false });

test("a pass is checked: unknown repositories and unstamped parts are dropped; a stale or future pass is refused", () => {
  const p = fullPass() as unknown as Record<string, unknown>;
  (p.repos as Record<string, unknown>)["nobody/evil"] = wholeRepo(iso(NOW));
  ((p.repos as Record<string, Record<string, unknown>>)["bitcoin/bitcoin"]).meta = { v: 1 };
  const c = A.cleanPass(JSON.parse(JSON.stringify(p)), NOW)!;
  assert.ok(c);
  assert.equal(c.repos["nobody/evil"], undefined);
  assert.equal(c.repos["bitcoin/bitcoin"].meta, undefined);
  assert.equal(A.cleanPass({ ...fullPass(), version: "x" }, NOW), null);
  assert.equal(A.cleanPass({ ...fullPass(), startedAt: iso(NOW - 40 * 3600_000) }, NOW), null);
  assert.equal(A.cleanPass({ ...fullPass(), finishedAt: iso(NOW + 3600_000) }, NOW), null);
});

test("a full pass needs every repository's every part (commit weeks and contributors may still be counting); a refusal or a low stop is never full", () => {
  assert.ok(A.isFullPass(fullPass()));
  const p = fullPass();
  delete p.repos[ALL_REPOS[3]].search;
  assert.ok(!A.isFullPass(p));
  const q = fullPass();
  delete q.repos[ALL_REPOS[0]].weeks;
  q.repos[ALL_REPOS[0]].pending = { weeks: iso(NOW) };
  assert.ok(A.isFullPass(q), "GitHub still counting is not a gap of the pass");
  const m = fullPass();
  m.repos[ALL_REPOS[5]] = { missing: iso(NOW - 60_000) };
  assert.ok(A.isFullPass(m), "a repository GitHub says is gone is not a gap");
  assert.ok(!A.isFullPass({ ...fullPass(), refused: { host: "api.github.com", status: 403, at: iso(NOW) } }));
  assert.ok(!A.isFullPass({ ...fullPass(), stoppedLow: true }));
});

test("merging keeps the newer reading of each part, and the collector's late write keeps an Actions pass that landed meanwhile", () => {
  const old = iso(NOW - 3 * 86400_000), newer = iso(NOW - 60_000);
  const store: A.StoreWithActions = { repos: { "bitcoin/bitcoin": { ...wholeRepo(old), search: { at: iso(NOW), v: { prsOpened30: 9, prsMerged30: 9, issuesOpened30: 9, issuesClosed30: 9 } } } }, npm: {} };
  const parts = A.mergePass(store, fullPass(newer), NOW);
  assert.equal(store.repos["bitcoin/bitcoin"].search!.v.prsOpened30, 9, "a newer kept part is not overwritten");
  assert.equal(store.repos["bitcoin/bitcoin"].meta!.at, newer);
  assert.equal(parts, ALL_REPOS.length * 6 - 1);
  assert.equal(store.actions!.fullAt, fullPass().finishedAt);
  assert.ok(A.actionsFresh(store, NOW) && !A.actionsFresh(store, NOW + A.ACTIONS_FRESH_MS));
  // The collector read `mine` before the pass landed in `base`; its write keeps both.
  const mine: A.StoreWithActions = { repos: { "bitcoin/bitcoin": wholeRepo(old) }, npm: { ethers: { at: iso(NOW), v: { last28: 5, prior28: 4, end: "2026-12-18" } } } };
  const both = A.mergeStores(store, mine);
  assert.equal(both.repos["bitcoin/bitcoin"].meta!.at, newer);
  assert.equal(both.npm.ethers!.v.last28, 5);
  assert.equal(both.actions!.fullAt, store.actions!.fullAt);
});

test("coverage: a coin is whole when every part of every repository is within twice its own refresh age", () => {
  const empty = A.coverageOf({ repos: {}, npm: {} }, NOW);
  const withCode = CRYPTO_PROJECTS.filter((p) => p.repos.length).length;
  assert.deepEqual([empty.coins, empty.whole, empty.empty], [withCode, 0, withCode]);
  const store: DevStore = { repos: Object.fromEntries(ALL_REPOS.map((r) => [r, wholeRepo(iso(NOW - 3600_000))])), npm: {} };
  assert.equal(A.coverageOf(store, NOW).whole, withCode);
  store.repos["bitcoin/bitcoin"].weeks!.at = iso(NOW - 2 * 86400_000);
  const c = A.coverageOf(store, NOW);
  assert.equal(c.whole, withCode - 1);
  assert.deepEqual(c.partialCoins, ["BTC"]);
});

test("store: the pass is merged into kv, a refusal pauses GitHub for every reader, and the collector stands down while the pass is fresh", async () => {
  const db: Sql = await migratedDb();
  const r = await S.storeActionsPass(db, fullPass(), NOW);
  assert.ok(r.stored && r.full);
  assert.equal(r.coverage.whole, r.coverage.coins);
  const st = await S.actionsStatus(db, NOW);
  assert.equal(st.paused, null);
  assert.ok(st.actions?.fullAt);
  const calls: string[] = [];
  const fake = (async (u: string | URL | Request) => {
    calls.push(String(u));
    return json({ end: "2026-12-18", downloads: Array.from({ length: 84 }, () => ({ downloads: 1 })) });
  }) as typeof fetch;
  const note = await S.collectCryptoDev(db, { now: NOW + 3600_000, fetch: fake, budgetMs: 20_000, seed: false });
  assert.match(note, /GitHub read by the Actions job/);
  assert.equal(calls.filter((u) => /api\.github\.com/.test(u)).length, 0, "no unauthenticated GitHub request while the pass is fresh");
  const [row] = await db<{ value: { data: A.StoreWithActions } }>`select value from kv where key = 'feed:crypto-dev'`;
  const kept = (typeof row.value === "string" ? JSON.parse(row.value) : row.value).data as A.StoreWithActions;
  assert.equal(kept.repos["bitcoin/bitcoin"].meta!.at, fullPass().repos["bitcoin/bitcoin"].meta!.at, "the collector's write kept the pass");
  // The pass is old: the collector reads GitHub again (the fallback).
  const later: string[] = [];
  const fb = (async (u: string | URL | Request) => { later.push(String(u)); return json({}, 404); }) as typeof fetch;
  const n2 = await S.collectCryptoDev(db, { now: NOW + A.ACTIONS_FRESH_MS + 86400_000, fetch: fb, budgetMs: 20_000, seed: false });
  assert.doesNotMatch(n2, /read by the Actions job/);
  assert.ok(later.some((u) => /api\.github\.com/.test(u)));
  // A refused pass pauses GitHub.
  await S.storeActionsPass(db, { ...fullPass(), refused: { host: "api.github.com", status: 429, at: iso(NOW) } }, NOW);
  assert.equal((await S.actionsStatus(db, NOW + 60_000)).paused?.status, 429);
});

test("the runner: sends the job's token to GitHub only, paces search, stops at a refusal, never prints the token", () => {
  const dir = mkdtempSync(join(tmpdir(), "cd-actions-"));
  const pre = join(dir, "fake.mjs");
  writeFileSync(pre, `
    import { appendFileSync } from "node:fs";
    const log = ${JSON.stringify(join(dir, "calls.txt"))};
    const json = (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", ...h } });
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      const auth = (init.headers ?? {}).Authorization ?? "";
      appendFileSync(log, JSON.stringify({ url, auth: auth === "Bearer tok-SECRET-123" }) + "\\n");
      if (!url.startsWith("https://api.github.com/")) return json({}, 599);
      if (process.env.FAKE_REFUSE && url.includes("/releases")) return new Response("no", { status: 403 });
      if (url.includes("/search/")) return json({ total_count: 4 }, 200, { "x-ratelimit-remaining": "20" });
      if (url.includes("stats/commit_activity")) return json(Array.from({ length: 52 }, (_, k) => ({ week: 1735000000 + k * 604800, total: 2, days: [] })));
      if (url.includes("stats/contributors")) return json([{ author: { login: "a" }, weeks: [] }]);
      if (url.includes("/releases")) return json([]);
      if (url.includes("/commits?") && url.includes("until=")) return json([{}]);
      if (url.includes("/commits?")) return json([{ author: { login: "a" } }]);
      return json({ stargazers_count: 3, forks_count: 1, full_name: "x/y" }, 200, { "x-ratelimit-remaining": "4000" });
    };`);
  const run = (extra: Record<string, string>) => spawnSync(process.execPath, ["--experimental-strip-types", "--import", pre, new URL("../../scripts/crypto-dev-actions.mjs", import.meta.url).pathname], { cwd: dir, encoding: "utf8", timeout: 120_000, env: { PATH: process.env.PATH, DRY: "1", CD_PACE_SCALE: "0.05", ONLY: "bitcoin/bitcoin", GITHUB_TOKEN: "tok-SECRET-123", ...extra } });
  const a = run({});
  assert.equal(a.status, 0, a.stderr);
  assert.doesNotMatch(a.stdout + a.stderr, /tok-SECRET-123/);
  const calls = readFileSync(join(dir, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(calls.length >= 9 && calls.every((c) => c.url.startsWith("https://api.github.com/") && c.auth));
  const pass = JSON.parse(readFileSync(join(dir, "crypto-dev-pass.json"), "utf8"));
  for (const part of A.PARTS) assert.ok(pass.repos["bitcoin/bitcoin"][part], part);
  assert.equal(pass.repos["bitcoin/bitcoin"].search.v.prsOpened30, 4);
  writeFileSync(join(dir, "calls.txt"), "");
  const b = run({ FAKE_REFUSE: "1" });
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stdout, /GitHub answered 403, stopped/);
  const after = readFileSync(join(dir, "calls.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(after.at(-1).url.includes("/releases"), "nothing asked after the refusal");
  assert.equal(JSON.parse(readFileSync(join(dir, "crypto-dev-pass.json"), "utf8")).refused.status, 403);
});
