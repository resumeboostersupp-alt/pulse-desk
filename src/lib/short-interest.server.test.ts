// The short-interest collector run against an in-memory Postgres (PGLite, the engine the app falls back to) and a
// fake api.finra.org that answers from synthetic rows shaped like the saved CSV fixture. No network.
//
//   node --experimental-strip-types --test src/lib/short-interest.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Sql } from "./db.ts";
import { collectShortInterest } from "./short-interest.server.ts";
import { FINRA_SI_URL, PAGE_SIZE, SI_INDEX_KEY, SI_PAUSE_KEY, siDateKey, type DateRows, type SiIndex, type SiPause } from "./short-interest.ts";

const FIX = fileURLToPath(new URL("../../data/fixtures/finra-short-interest/", import.meta.url));
const HEADER = readFileSync(FIX + "post-2026-11-13.csv", "utf8").split(/\r?\n/)[0];

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

async function kv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as T) : null;
}

/** One CSV line in FINRA's column order (see the fixture's header). */
const line = (date: string, sym: string, short: number) =>
  `"${date.replace(/-/g, "")}","${sym}","${sym} Inc","A","NYSE","${short}","${Math.round(short / 2)}",,"1000000","${(short / 1e6).toFixed(2)}",,"1","1","${date}"`;

/** Rows for a date: the site's AAPL, MSFT and BRK.B (FINRA's dotted spelling) among fillers the site does not carry. */
function rowsFor(date: string, total: number, aaplShort = 5_000_000, rowDate = date): string[] {
  const out: string[] = [];
  for (let i = 0; i < total; i++) out.push(line(rowDate, `ZZ${String(i).padStart(5, "0")}`, 1000 + i));
  out[10] = line(rowDate, "AAPL", aaplShort);
  out[total - 1] = line(rowDate, "MSFT", 7_000_000);
  out[Math.floor(total / 2)] = line(rowDate, "BRK.B", 3_000_000);
  return out;
}

type Asked = { date: string; offset: number; limit: number; ua: string; accept: string };

/** A fake FINRA: `data` maps a date to its rows; other dates answer 204 (no data). */
function finra(data: Record<string, string[]>, asked: Asked[] = [], override?: (a: Asked) => Response | null): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    assert.equal(String(url), FINRA_SI_URL);
    const body = JSON.parse(String(init.body));
    const h = init.headers as Record<string, string>;
    const a: Asked = { date: body.compareFilters[0].fieldValue, offset: body.offset, limit: body.limit, ua: h["User-Agent"], accept: h.Accept };
    asked.push(a);
    const o = override?.(a);
    if (o) return o;
    const rows = data[a.date];
    if (!rows) return new Response(null, { status: 204 });
    const slice = rows.slice(a.offset, a.offset + a.limit);
    return new Response([HEADER, ...slice].join("\r\n") + "\r\n", { status: 200, headers: { "content-type": "text/plain", "record-total": String(rows.length) } });
  }) as unknown as typeof fetch;
}

const NOW = new Date("2026-12-02T21:00:00Z");
const FAST = { gapMs: 0 };

test("a run pages through the newest date, keeps only the site's stocks, then fills back older dates", async () => {
  const sql = await memoryDb();
  const asked: Asked[] = [];
  const note = await collectShortInterest(sql, NOW, finra({ "2026-11-13": rowsFor("2026-11-13", 7000), "2026-10-30": rowsFor("2026-10-30", 3000) }, asked), FAST);
  // 11-30 is too new to ask; 11-13 takes two pages; then 10-30; then older dates answer empty, up to 8 requests.
  assert.deepEqual(asked.slice(0, 3).map((a) => `${a.date}@${a.offset}`), ["2026-11-13@0", "2026-11-13@5000", "2026-10-30@0"]);
  assert.equal(asked.length, 8);
  assert.ok(asked.every((a) => a.ua === "PulseDesk/1.0" && a.accept === "text/plain" && a.limit === PAGE_SIZE));
  const rows = (await kv<DateRows>(sql, siDateKey("2026-11-13")))!;
  assert.deepEqual(Object.keys(rows).sort(), ["AAPL", "BRK-B", "MSFT"]);
  assert.equal(rows.AAPL[0], 5_000_000);
  assert.equal(rows.AAPL[4], Math.floor(NOW.getTime() / 1000));
  const index = (await kv<SiIndex>(sql, SI_INDEX_KEY))!;
  const d = index.dates.find((x) => x.date === "2026-11-13")!;
  assert.equal(d.complete, true);
  assert.equal(d.total, 7000);
  assert.equal(d.kept, 3);
  assert.ok(index.dates.find((x) => x.date === "2026-10-30")!.backfilled);
  assert.match(note, /^short interest: 8 requests; .*2026-11-13 done/);
  assert.match(note, /not out yet or none: 2026-10-15/);
});

test("a stored row keeps its first-seen time and first values when its date is read again", async () => {
  const sql = await memoryDb();
  await collectShortInterest(sql, NOW, finra({ "2026-11-13": rowsFor("2026-11-13", 100) }), FAST);
  const index = (await kv<SiIndex>(sql, SI_INDEX_KEY))!;
  // Pretend the read had stopped part way, then FINRA's numbers changed.
  const reopened = { ...index, dates: index.dates.map((x) => (x.date === "2026-11-13" ? { ...x, complete: false, nextOffset: 0 } : x)) };
  await sql`insert into kv (key, value, at) values (${SI_INDEX_KEY}, ${JSON.stringify(reopened)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  const later = new Date(NOW.getTime() + 86400_000);
  await collectShortInterest(sql, later, finra({ "2026-11-13": rowsFor("2026-11-13", 100, 9_999_999) }), FAST);
  const rows = (await kv<DateRows>(sql, siDateKey("2026-11-13")))!;
  assert.equal(rows.AAPL[0], 5_000_000);
  assert.equal(rows.AAPL[4], Math.floor(NOW.getTime() / 1000));
  const after = (await kv<SiIndex>(sql, SI_INDEX_KEY))!;
  assert.equal(after.dates.find((x) => x.date === "2026-11-13")!.firstSeen, NOW.toISOString());
});

test("a 429 pauses the host for six hours and nothing else is asked; a 403 pauses until cleared by hand", async () => {
  const sql = await memoryDb();
  const asked: Asked[] = [];
  const slow = finra({}, asked, () => new Response("", { status: 429 }));
  const note = await collectShortInterest(sql, NOW, slow, FAST);
  assert.equal(asked.length, 1);
  assert.match(note, /stopped: .*slow down/);
  const pause = (await kv<SiPause>(sql, SI_PAUSE_KEY))!;
  assert.equal(pause.status, 429);
  assert.equal(pause.until, new Date(NOW.getTime() + 6 * 3600_000).toISOString());
  assert.match(await collectShortInterest(sql, new Date(NOW.getTime() + 3600_000), slow, FAST), /paused until/);
  assert.equal(asked.length, 1);

  const sql2 = await memoryDb();
  const asked2: Asked[] = [];
  const page = finra({}, asked2, () => new Response("<!doctype html><title>Just a moment</title>", { status: 200, headers: { "content-type": "text/html" } }));
  await collectShortInterest(sql2, NOW, page, FAST);
  assert.equal((await kv<SiPause>(sql2, SI_PAUSE_KEY))!.until, null);
  assert.match(await collectShortInterest(sql2, new Date(NOW.getTime() + 30 * 86400_000), page, FAST), /until cleared by hand/);
  assert.equal(asked2.length, 1);
});

test("an answer holding rows for another date is not stored and the run stops", async () => {
  const sql = await memoryDb();
  const asked: Asked[] = [];
  // As if FINRA ignored the date filter and answered from the start of its history.
  const note = await collectShortInterest(sql, NOW, finra({ "2026-11-13": rowsFor("2026-11-13", 50, 5_000_000, "2020-04-15") }, asked), FAST);
  assert.equal(asked.length, 1);
  assert.equal(await kv(sql, siDateKey("2026-11-13")), null);
  assert.equal(await kv(sql, siDateKey("2020-04-15")), null);
  assert.match(note, /another date/);
});

test("only the newest six dates are kept; the dropped date's rows are deleted and it is not read again", async () => {
  const sql = await memoryDb();
  const dates = ["2026-11-13", "2026-10-30", "2026-10-15", "2026-09-30", "2026-09-15", "2026-08-31"];
  const data = Object.fromEntries(dates.map((d) => [d, rowsFor(d, 20)]));
  await collectShortInterest(sql, NOW, finra(data), FAST);
  let index = (await kv<SiIndex>(sql, SI_INDEX_KEY))!;
  assert.deepEqual(index.dates.map((x) => x.date).sort().reverse(), dates);
  const later = new Date("2026-12-08T12:00:00Z");
  const asked: Asked[] = [];
  await collectShortInterest(sql, later, finra({ ...data, "2026-11-30": rowsFor("2026-11-30", 20) }, asked), FAST);
  index = (await kv<SiIndex>(sql, SI_INDEX_KEY))!;
  assert.deepEqual(index.dates.map((x) => x.date).sort().reverse(), ["2026-11-30", ...dates.slice(0, 5)]);
  assert.equal(await kv(sql, siDateKey("2026-08-31")), null);
  assert.ok(await kv(sql, siDateKey("2026-11-30")));
  assert.ok(!asked.some((a) => a.date <= "2026-08-31"));
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from kv where key like 'short-interest%'`;
  assert.equal(n, 8); // six dates, the index, and the kept-list revision marker
});

test("a hanging answer is cut off inside the run budget and tried again next run", async () => {
  const sql = await memoryDb();
  const hang = ((_url: string, init: RequestInit) =>
    new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
  const t0 = Date.now();
  const note = await collectShortInterest(sql, NOW, hang, { gapMs: 0, budgetMs: 4_000 });
  assert.ok(Date.now() - t0 < 4_000, `took ${Date.now() - t0} ms`);
  assert.match(note, /one read failed, tried again next run/);
});

test("screener4: every other US listing in the Screener keeps its row from the same pages, in a key no page loads whole", async () => {
  const sql = await memoryDb();
  await sql`create table screener_rows (symbol text primary key, kind text)`;
  await sql`insert into screener_rows values ('ZZ00042', 'stock'), ('ZZ00043', 'other'), ('AAPL', 'stock')`;
  const asked: Asked[] = [];
  await collectShortInterest(sql, NOW, finra({ "2026-11-13": rowsFor("2026-11-13", 7000) }, asked), FAST);
  const { siWideKey } = await import("./short-interest.server.ts");
  assert.deepEqual(Object.keys((await kv<DateRows>(sql, siDateKey("2026-11-13")))!).sort(), ["AAPL", "BRK-B", "MSFT"], "the site's own key is unchanged");
  assert.deepEqual(Object.keys((await kv<DateRows>(sql, siWideKey("2026-11-13")))!), ["ZZ00042"], "a stock, not a preferred, and not one the site key already holds");
  assert.equal(asked.filter((a) => a.date === "2026-11-13").length, 2, "no request beyond the pages the read makes anyway");
});
