import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as L from "./function-limits.ts";

test("no budget can plan past the host's limit for one function", () => {
  assert.equal(L.FUNCTION_MAX_MS, L.FUNCTION_MAX_SECONDS * 1000);
  assert.ok(L.TICK_MS + L.FUNCTION_SAFETY_MS <= L.FUNCTION_MAX_MS);
  assert.ok(L.BETS_RUN_MS <= L.TICK_MS);
  // The exchanges' steps and the forward record's reading, all run back to back at their full shares, fit in one run.
  const steps = L.BETS_SHARES.refresh + L.BETS_SHARES.grade + L.BETS_SHARES.gaps + L.OUTSIDE_RUN_MS;
  // audit20: the outside marks' share is under their own ceiling.
  assert.ok(L.BETS_SHARES.outside <= L.OUTSIDE_RUN_MS);
  assert.ok(steps <= L.BETS_RUN_MS, `${steps} > ${L.BETS_RUN_MS}`);
  assert.ok(L.BETS_SHARES.gradeFloor <= L.BETS_SHARES.grade);
  // Vercel Hobby: 300 s with Fluid compute, 60 s without; anything else is refused at deploy.
  assert.ok(L.FUNCTION_MAX_SECONDS === 300 || L.FUNCTION_MAX_SECONDS <= 60);
});

test("the build reads the same constant, and Fluid compute is switched on when the limit is over 60 s", () => {
  const root = new URL("../../", import.meta.url);
  const vite = readFileSync(new URL("vite.config.ts", root), "utf8");
  assert.match(vite, /import \{ FUNCTION_MAX_SECONDS, JOB_ROUTES \} from "\.\/src\/lib\/function-limits"/);
  assert.match(vite, /maxDuration: FUNCTION_MAX_SECONDS/);
  const vercel = JSON.parse(readFileSync(new URL("vercel.json", root), "utf8"));
  if (L.FUNCTION_MAX_SECONDS > 60) assert.equal(vercel.fluid, true);
  // No per-route limit in vercel.json that could disagree with the build's.
  assert.equal(vercel.functions, undefined);
});

// tabs8 (2026-12-19): Today stayed on "Reading…" past 15 s while the collector lanes and the Marketstack job ran,
// because every route shared one Fluid function and a job held the instance's connections and event loop.
test("every route a scheduled job calls runs in its own function, never beside the pages", () => {
  const root = new URL("../../", import.meta.url);
  const vite = readFileSync(new URL("vite.config.ts", root), "utf8");
  assert.match(vite, /functionRules: Object\.fromEntries\(JOB_ROUTES\.map\(\(route\) => \[route, \{ maxDuration: FUNCTION_MAX_SECONDS \}\]\)\)/);
  // The routes the workflows and the Vercel cron call, read from their own files.
  const called = new Set<string>();
  const dir = new URL(".github/workflows/", root);
  for (const f of readdirSync(dir)) {
    const text = readFileSync(new URL(f, dir), "utf8");
    for (const m of text.matchAll(/(?:vercel\.app|\$\{?\{?\s*[A-Za-z_.]*\s*\}?\}?)(\/api\/[a-z0-9/_-]+)/g)) called.add(m[1].replace(/\/$/, ""));
  }
  const vercel = JSON.parse(readFileSync(new URL("vercel.json", root), "utf8")) as { crons?: Array<{ path: string }> };
  for (const c of vercel.crons ?? []) called.add(c.path.split("?")[0]);
  // Read by the workflows only to look, never to run work: the health answer and the fast lane's quotes stay with the pages.
  const looks = new Set(["/api/health", "/api/quotes"]);
  const jobs = new Set<string>(L.JOB_ROUTES);
  const missing = [...called].filter((p) => !looks.has(p) && !jobs.has(p));
  assert.deepEqual(missing, [], "a scheduled job's route that would share the pages' instance");
  assert.ok(called.has("/api/jobs") && called.has("/api/tick"), "the workflow files were read");
  // Each listed route is a real route file (a typo would make an empty function and leave the job beside the pages).
  for (const r of L.JOB_ROUTES) {
    const base = new URL(`src/routes${r}`, root).pathname;
    assert.ok(existsSync(`${base}.ts`) || existsSync(`${base}.tsx`), `${r} has no route file`);
  }
});
