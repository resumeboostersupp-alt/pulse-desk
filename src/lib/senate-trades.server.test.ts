// owneryes (2026-12-14): the Senate eFD reader end to end against an in-memory Postgres (PGlite) with every migration and
// a FAKE eFD (no request leaves the test). Made-up senators, ids and rows.
//   node --experimental-strip-types --test src/lib/senate-trades.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const S = await import("./senate-trades.server.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) await pg.exec(readFileSync(new URL(f, root), "utf8")).catch(() => undefined);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

// audit26: the reader's 45 s budget is read on the wall clock, which runs on while the Mac sleeps (one preship run took
// 1,578 s across a sleep). The tests do not test the budget, so they give one no sleep can spend.
const NO_WALL_BUDGET = 7 * 86_400_000;

const ID1 = "0a1b2c3d-1111-2222-3333-444455556666";
const ID2 = "9f8e7d6c-1111-2222-3333-444455556666";
const PTR = `<table><tbody><tr><td>1</td><td>11/03/2026</td><td>Spouse</td><td><a href="#">ZZQX</a></td><td>Zzq Example Corp</td><td>Stock</td><td>Purchase</td><td>$1,001 - $15,000</td><td>--</td></tr></tbody></table>`;

type Asked = { url: string; method: string; cookie: string | null; body: string | null };
function fakeEfd(opts: { refuseOn?: string; challengeOn?: string } = {}) {
  const asked: Asked[] = [];
  const f = async (url: string, init: RequestInit = {}) => {
    const h = (init.headers ?? {}) as Record<string, string>;
    asked.push({ url, method: init.method ?? "GET", cookie: h.Cookie ?? null, body: typeof init.body === "string" ? init.body : null });
    assert.equal(init.redirect, "manual");
    if (opts.refuseOn && url.includes(opts.refuseOn)) return new Response("no", { status: 429 });
    if (opts.challengeOn && url.includes(opts.challengeOn)) return new Response("<html>Please verify you are a human</html>", { status: 200, headers: { "content-type": "text/html" } });
    if (url.endsWith("/search/home/") && (init.method ?? "GET") === "GET") return new Response(`<form><input type="hidden" name="csrfmiddlewaretoken" value="formtok"></form>`, { status: 200, headers: { "content-type": "text/html", "set-cookie": "csrftoken=cookietok; Path=/" } });
    if (url.endsWith("/search/home/")) {
      assert.match(String(init.body), /prohibition_agreement=1/);
      return new Response("", { status: 302, headers: { location: "/search/", "set-cookie": "sessionid=sess1; Path=/" } });
    }
    if (url.endsWith("/search/report/data/")) {
      assert.match(h.Cookie ?? "", /sessionid=sess1/, "the agreement's session is sent");
      assert.equal(h["X-CSRFToken"], "cookietok");
      return new Response(JSON.stringify({ recordsTotal: 2, recordsFiltered: 2, data: [
        ["Jane", "Example", "Example, Jane (Senator)", `<a href="/search/view/ptr/${ID1}/">Periodic Transaction Report</a>`, "11/22/2026"],
        ["John", "Sample", "Sample, John (Senator)", `<a href="/search/view/paper/${ID2}/">Paper</a>`, "10/02/2026"],
      ] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes(`/search/view/ptr/${ID1}/`)) return new Response(PTR, { status: 200, headers: { "content-type": "text/html" } });
    return new Response("not found", { status: 404 });
  };
  return { f, asked };
}

test("eFD: agreement, list, the e-filed report read; paper listed and never asked; a repeat run asks for nothing new", async () => {
  const sql = await memoryDb();
  const fake = fakeEfd();
  const r = await S.runSenateJob(sql, { fetchImpl: fake.f, gapMs: 0, budgetMs: NO_WALL_BUDGET, now: Date.parse("2026-12-14T11:05:00Z") });
  assert.equal(r.ok, true, r.note);
  assert.equal(r.listed, 2);
  assert.equal(r.read, 1);
  assert.equal(r.trades, 1);
  assert.ok(!fake.asked.some((a) => a.url.includes("/paper/")), "paper filings are not asked");
  const page = await S.loadSenatePage(sql);
  assert.equal(page.trades.length, 1);
  assert.deepEqual([page.trades[0].ticker, page.trades[0].tx, page.trades[0].owner, page.trades[0].filer], ["ZZQX", "buy", "spouse", "Jane Example"]);
  assert.equal(page.papers.length, 1);
  assert.deepEqual(page.filings, { listed: 2, read: 1, pending: 0, paper: 1 });
  assert.match(fake.asked.find((a) => a.url.endsWith("/report/data/"))!.body!, /submitted_start_date=01%2F01%2F2025/);
  const again = fakeEfd();
  const r2 = await S.runSenateJob(sql, { fetchImpl: again.f, gapMs: 0, budgetMs: NO_WALL_BUDGET, now: Date.parse("2026-12-15T11:05:00Z") });
  assert.equal(r2.read, 0);
  assert.ok(!again.asked.some((a) => a.url.includes("/view/")), "a read report is not asked again");
  assert.match(again.asked.find((a) => a.url.endsWith("/report/data/"))!.body!, /submitted_start_date=11%2F30%2F2026/, "later runs list from 14 days before the last listing");
});

test("eFD: a 429 or a bot check holds the reader until a person clears it; nothing else is asked", async () => {
  for (const o of [{ refuseOn: "/report/data/" }, { challengeOn: "/report/data/" }]) {
    const sql = await memoryDb();
    const fake = fakeEfd(o);
    const r = await S.runSenateJob(sql, { fetchImpl: fake.f, gapMs: 0, budgetMs: NO_WALL_BUDGET });
    assert.equal(r.refused, true);
    assert.equal(fake.asked.filter((a) => a.url.endsWith("/report/data/")).length, 1, "stops at the first refusal");
    const later = fakeEfd();
    const r2 = await S.runSenateJob(sql, { fetchImpl: later.f, gapMs: 0, budgetMs: NO_WALL_BUDGET, now: Date.now() + 30 * 86_400_000 });
    assert.equal(r2.ran, false);
    assert.match(r2.note, /held/);
    assert.equal(later.asked.length, 0, "held: no request at all, even a month later");
    assert.match((await S.loadSenatePage(sql)).held ?? "", /held/);
  }
});
