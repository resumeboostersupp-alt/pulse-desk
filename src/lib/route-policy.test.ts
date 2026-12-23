// Every /api route, and how it is protected (enterprise1, 2026-12-19). The site lock is OFF unless FAMILY_ACCESS and
// AUTH_SECRET are set (src/lib/family/gate.server.ts; owner 2026-12-05), so each route has to protect itself: a route
// that runs or changes work answers only the CRON_SECRET bearer; a reading route limits outside callers. A new route
// file without a line here fails this test, so nobody adds an open owner-only route by accident.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { MACHINE_ROUTES, STATUS_ROUTES } from "./family/gate.server.ts";
import { API_INDEX } from "./api-http.ts";

type Policy =
  | "cron-secret" // runs or changes work: every handler refuses a caller without the CRON_SECRET bearer, first
  | "own-token" // a person's own token (OAuth bearer, a feed token): checked in the route, with a lockout
  | "session" // a family cookie, checked in the route
  | "limited" // reads only; outside callers rate-limited (api-http.ts limitOutside)
  | "own-limit" // takes reports from the site's own pages only, with its own per-address limit
  | "same-origin"; // answers the site's own pages only (sec-fetch-site / origin); any owner check behind CRON_SECRET

const POLICY: Record<string, Policy> = {
  "/api": "limited",
  "/api/alerts-feed": "own-token",
  "/api/bets14": "cron-secret",
  "/api/client-errors": "own-limit",
  "/api/collect": "cron-secret",
  "/api/feeds": "limited",
  "/api/figures": "limited",
  "/api/health": "limited",
  "/api/health/daily": "cron-secret",
  "/api/jobs": "cron-secret",
  "/api/mcp": "own-token",
  "/api/push-alerts": "session",
  "/api/pyth-token": "same-origin",
  "/api/quotes": "limited",
  "/api/sentiment3": "limited",
  "/api/sentiment7": "cron-secret",
  "/api/smalldeals": "limited",
  "/api/snapshot": "limited",
  "/api/sources": "limited",
  "/api/tick": "limited",
  "/api/version": "limited",
};

const ROOT = new URL("../routes/api/", import.meta.url).pathname;
function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? routeFiles(p) : n.endsWith(".ts") ? [p] : [];
  });
}
const pathOf = (file: string) => {
  const rel = relative(ROOT, file).replace(/\.ts$/, "");
  return rel === "index" ? "/api" : `/api/${rel.replace(/\/index$/, "")}`;
};
const routes = routeFiles(ROOT).map((file) => ({ file, path: pathOf(file), src: readFileSync(file, "utf8") }));

/** The text of each handler from its start to its first `await` or `return` of real work. */
function handlerHeads(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/\b(GET|POST|PUT|PATCH|DELETE):\s*(?:async\s*)?\(\{\s*request\s*\}\)\s*=>\s*\{/g)) {
    const from = (m.index ?? 0) + m[0].length;
    out.push(src.slice(from, from + 400).split(/\bawait\b/)[0]);
  }
  return out;
}

test("every /api route file has a protection policy, and every policy line has a file", () => {
  const files = new Set(routes.map((r) => r.path));
  for (const p of files) assert.ok(POLICY[p], `${p} has no line in POLICY: say how it is protected`);
  for (const p of Object.keys(POLICY)) assert.ok(files.has(p), `${p} is in POLICY but has no route file`);
});

test("owner-only routes refuse a caller without the CRON_SECRET bearer before doing anything", () => {
  for (const r of routes.filter((x) => POLICY[x.path] === "cron-secret")) {
    assert.match(r.src, /CRON_SECRET/, `${r.path} never reads CRON_SECRET`);
    const heads = handlerHeads(r.src);
    assert.ok(heads.length > 0, `${r.path}: no handler found`);
    for (const h of heads) assert.match(h, /allowed\(request\)|Bearer \$\{secret\}/, `${r.path}: a handler does work before checking the secret`);
    assert.match(r.src, /status: 401/, `${r.path} never answers 401`);
  }
});

test("owner-only routes never run without the secret in production", () => {
  for (const r of routes.filter((x) => POLICY[x.path] === "cron-secret")) {
    // Either the route refuses outright when no secret is set, or only outside production.
    assert.ok(/NODE_ENV !== "production"|NODE_ENV === "production"|!secret \|\|/.test(r.src), `${r.path}: what happens with no CRON_SECRET set is not pinned`);
  }
});

test("reading routes limit outside callers", () => {
  for (const r of routes.filter((x) => POLICY[x.path] === "limited")) assert.match(r.src, /limitOutside\(request/, `${r.path} does not call limitOutside`);
});

test("token, session and own-limit routes check their own lock", () => {
  const want: Record<string, RegExp> = { "own-token": /isBlocked|handleMcp|personForFeed/, session: /sessionFromRequest/, "own-limit": /sec-fetch-site/, "same-origin": /sec-fetch-site/ };
  for (const r of routes) {
    const re = want[POLICY[r.path]];
    if (re) assert.match(r.src, re, `${r.path} (${POLICY[r.path]})`);
  }
});

test("the Pyth token's owner check (?check=1) needs the CRON_SECRET bearer", () => {
  const src = routes.find((r) => r.path === "/api/pyth-token")?.src ?? "";
  assert.match(src, /if \(!secret \|\| request\.headers\.get\("authorization"\) !== `Bearer \$\{secret\}`\) return new Response\("Not allowed", \{ status: 401 \}\)/);
});

test("the site lock's exemptions are routes that protect themselves", () => {
  for (const p of MACHINE_ROUTES) assert.ok(["cron-secret", "own-token", "limited"].includes(POLICY[p]), `${p} is exempt from the lock but its policy is ${POLICY[p]}`);
  for (const p of STATUS_ROUTES) assert.equal(POLICY[p], "limited", p);
});

test("the /api index says CRON secret exactly for the owner-only routes it lists", () => {
  for (const e of API_INDEX) {
    if (!POLICY[e.path]) continue;
    assert.equal(e.auth === "CRON secret", POLICY[e.path] === "cron-secret", `${e.path}: index says "${e.auth}"`);
  }
});
