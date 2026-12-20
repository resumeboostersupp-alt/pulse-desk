// The site lock end to end against an in-memory Postgres (PGlite) with the site's kv table: locked pages and server
// functions, the sign-in form, revocation by removal or a changed code, the rate limit, and the machine routes.
//
//   node --experimental-strip-types --test src/lib/family/gate.test.ts
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { readAccessConfig, parseFamilyAccess, personForCode } from "./access.server.ts";
import { familyGate, ROBOTS_TXT } from "./gate.server.ts";
import { COOKIE_NAME, signSession, verifySession } from "./session.server.ts";
import { safeNext } from "./guard.server.ts";

const SECRET = "s".repeat(40);
const DAD = "abcd-efgh-ijkl-mnop-qrst";
const MUM = "zyxw-vuts-rqpo-nmlk-jihg";
const ORIGIN = "https://desk.example";

function env(access = `dad:${DAD},mum:${MUM}`, extra: Record<string, string> = {}): Record<string, string> {
  return { NODE_ENV: "production", FAMILY_ACCESS: access, AUTH_SECRET: SECRET, CRON_SECRET: "cron-secret-1", ...extra };
}

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of ["0003_kv.sql", "0021_family_connections.sql"]) await pg.exec(readFileSync(new URL(f, root), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0]!;
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const db = await memoryDb();

async function gate(request: Request, e: Record<string, string> = env()) {
  return familyGate(request, { config: readAccessConfig(e), sql: async () => db, env: e });
}

function req(path: string, init: RequestInit & { cookie?: string } = {}) {
  const headers = new Headers(init.headers);
  headers.set("host", "desk.example");
  if (init.cookie) headers.set("cookie", `${COOKIE_NAME}=${init.cookie}`);
  return new Request(`${ORIGIN}${path}`, { ...init, headers });
}

function cookieFor(name: string, e = env()) {
  const config = readAccessConfig(e);
  const person = config.people!.find((p) => p.name === name)!;
  return signSession(config, person);
}

test("FAMILY_ACCESS parsing drops short codes, bad names and duplicates", () => {
  const { people, dropped } = parseFamilyAccess(`Dad:${DAD}, mum:short, :${MUM}, gran:${DAD}, kid:${MUM}`);
  assert.deepEqual(people.map((p) => p.name), ["dad", "kid"]);
  assert.equal(dropped, 3);
  const config = readAccessConfig(env());
  assert.equal(personForCode(config, "ABCD EFGH IJKL MNOP QRST")?.name, "dad");
  assert.equal(personForCode(config, "abcd-efgh-ijkl-mnop-qrsx"), null);
  assert.equal(personForCode(config, ""), null);
});

test("a locked page redirects to /login and a locked server function gets 401", async () => {
  const page = await gate(req("/?tab=cheap"));
  assert.ok("response" in page);
  assert.equal(page.response.status, 302);
  assert.equal(page.response.headers.get("location"), "/login?next=%2F%3Ftab%3Dcheap");
  const fn = await gate(req("/_serverFn/abc123?payload=x"));
  assert.ok("response" in fn);
  assert.equal(fn.response.status, 401);
  const fnPost = await gate(req("/_serverFn/abc123", { method: "POST", body: "{}" }));
  assert.ok("response" in fnPost && fnPost.response.status === 401);
});

test("a valid cookie passes pages and server functions", async () => {
  const c = cookieFor("dad");
  const page = await gate(req("/", { cookie: c }));
  assert.deepEqual(page, { pass: true, gated: true });
  const fn = await gate(req("/_serverFn/abc", { method: "POST", cookie: c }));
  assert.deepEqual(fn, { pass: true, gated: true });
});

test("a forged, removed or re-coded person is refused on the next request", async () => {
  const c = cookieFor("mum");
  assert.ok("pass" in (await gate(req("/", { cookie: c }))));
  // Removed from the list.
  const removed = await gate(req("/", { cookie: c }), env(`dad:${DAD}`));
  assert.ok("response" in removed && removed.response.status === 302);
  // Same name, new code.
  const recoded = await gate(req("/", { cookie: c }), env(`dad:${DAD},mum:brand-new-code-for-mum`));
  assert.ok("response" in recoded && recoded.response.status === 302);
  // A new AUTH_SECRET ends every cookie.
  const rekeyed = await gate(req("/", { cookie: c }), env(undefined, { AUTH_SECRET: "t".repeat(40) }));
  assert.ok("response" in rekeyed);
  // A tampered cookie.
  const [body, sig] = c.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), n: "dad" })).toString("base64url");
  assert.ok("response" in (await gate(req("/", { cookie: `${forged}.${sig}` }))));
  // Expired after 30 days.
  const config = readAccessConfig(env());
  assert.equal(verifySession(config, c, Date.now() + 31 * 86400_000), null);
  assert.equal(verifySession(config, c)?.name, "mum");
});

test("sign-in: wrong code 401, right code sets a Secure HttpOnly SameSite cookie, cross-site post refused", async () => {
  const form = (code: string, headers: Record<string, string> = { origin: ORIGIN }) =>
    req("/login", { method: "POST", body: new URLSearchParams({ code, next: "/?tab=bets" }).toString(), headers: { "content-type": "application/x-www-form-urlencoded", "x-real-ip": "10.0.0.1", ...headers } });
  const wrong = await gate(form("nope-nope-nope-nope"));
  assert.ok("response" in wrong && wrong.response.status === 401);
  const cross = await gate(form(DAD, { origin: "https://evil.example" }));
  assert.ok("response" in cross && cross.response.status === 403);
  const ok = await gate(form(DAD));
  assert.ok("response" in ok);
  assert.equal(ok.response.status, 303);
  assert.equal(ok.response.headers.get("location"), "/?tab=bets");
  const cookie = ok.response.headers.get("set-cookie") ?? "";
  for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", `Max-Age=${30 * 86400}`, `${COOKIE_NAME}=`]) assert.ok(cookie.includes(part), part);
  const token = cookie.split(";")[0]!.split("=").slice(1).join("=");
  assert.ok("pass" in (await gate(req("/", { cookie: token }))));
});

test("wrong codes are rate-limited per address (10 per 15 minutes), even for the right code after that", async () => {
  const form = (code: string) =>
    req("/login", { method: "POST", body: new URLSearchParams({ code }).toString(), headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN, "x-real-ip": "10.9.9.9" } });
  for (let i = 0; i < 10; i++) {
    const r = await gate(form(`wrong-code-number-${i}`));
    assert.ok("response" in r && r.response.status === 401);
  }
  const blocked = await gate(form(DAD));
  assert.ok("response" in blocked && blocked.response.status === 429);
  // Another address is unaffected.
  const other = await gate(req("/login", { method: "POST", body: new URLSearchParams({ code: DAD }).toString(), headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN, "x-real-ip": "10.9.9.10" } }));
  assert.ok("response" in other && other.response.status === 303);
});

test("machine routes still pass with their own auth; status detail needs the cron bearer or a cookie", async () => {
  for (const path of ["/api/collect", "/api/collect?only=bets", "/api/jobs?lane=grade", "/api/health/daily", "/api/tick", "/api/mcp", "/api/health", "/api/sources?quiet=1"]) {
    assert.deepEqual(await gate(req(path, { headers: { authorization: "Bearer cron-secret-1" } })), { pass: true, gated: false }, path);
  }
  const detail = await gate(req("/api/health?detail=1"));
  assert.ok("response" in detail && detail.response.status === 401);
  assert.deepEqual(await gate(req("/api/health?detail=1", { headers: { authorization: "Bearer cron-secret-1" } })), { pass: true, gated: false });
  assert.deepEqual(await gate(req("/api/sources?detail=1", { cookie: cookieFor("dad") })), { pass: true, gated: true });
  // reach (bet 2): the private feed checks its own token; the worker's alert read needs the family cookie.
  assert.deepEqual(await gate(req("/api/alerts-feed?k=whatever")), { pass: true, gated: false });
  const pushRead = await gate(req("/api/push-alerts"));
  assert.ok("response" in pushRead && pushRead.response.status === 401);
  assert.deepEqual(await gate(req("/api/push-alerts", { cookie: cookieFor("dad") })), { pass: true, gated: true });
  // Any other /api route is locked.
  const other = await gate(req("/api/anything-else"));
  assert.ok("response" in other && other.response.status === 401);
});

test("not set up: the site is public (owner 2026-12-05); setting both values turns the lock on", async () => {
  const none = { NODE_ENV: "production", CRON_SECRET: "x" } as Record<string, string>;
  assert.deepEqual(await gate(req("/"), none), { pass: true, gated: false });
  assert.deepEqual(await gate(req("/_serverFn/abc"), none), { pass: true, gated: false });
  assert.deepEqual(await gate(req("/api/collect"), none), { pass: true, gated: false });
  const who = await gate(req("/family/whoami"), none);
  assert.ok("response" in who && who.response.status === 200);
  assert.deepEqual(await who.response.json(), { name: null });
  // A short AUTH_SECRET counts as not set up, so the site stays public.
  assert.deepEqual(await gate(req("/"), env(undefined, { AUTH_SECRET: "short" })), { pass: true, gated: false });
  // With both values set, a page without a cookie is sent to sign in.
  const on = await gate(req("/"), env());
  assert.ok("response" in on && on.response.status === 302);
});

test("robots.txt disallows everything; static files and sign-out behave", async () => {
  const r = await gate(req("/robots.txt"));
  assert.ok("response" in r);
  assert.equal(await r.response.text(), ROBOTS_TXT);
  assert.equal(r.response.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.deepEqual(await gate(req("/assets/index-abc.js")), { pass: true, gated: false });
  assert.deepEqual(await gate(req("/sw.js?build=abc1234")), { pass: true, gated: false }, "the service worker's script is never a redirect (nextlevel)");
  const out = await gate(req("/logout", { method: "POST", headers: { origin: ORIGIN } }));
  assert.ok("response" in out && /Max-Age=0/.test(out.response.headers.get("set-cookie") ?? ""));
  const getOut = await gate(req("/logout"));
  assert.ok("response" in getOut && getOut.response.status === 405);
  const who = await gate(req("/family/whoami", { cookie: cookieFor("dad") }));
  assert.ok("response" in who);
  assert.deepEqual(await who.response.json(), { name: "dad" });
});

test("next= never leads off the site", () => {
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/login?next=//x", "/%0d%0aSet-Cookie:x", "\n/"]) {
    const n = safeNext(bad);
    assert.ok(n === "/" || (n.startsWith("/") && !n.startsWith("//")), bad);
  }
  assert.equal(safeNext("/?tab=cheap"), "/?tab=cheap");
});

test("Vercel Web Analytics' script and beacon pass the gate (owner 2026-12-14)", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("./gate.server.ts", import.meta.url), "utf8");
  assert.match(src, /path\.startsWith\("\/_vercel\/"\)/);
});
