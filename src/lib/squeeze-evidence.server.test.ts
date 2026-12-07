// Squeeze-v2 on the server: the evidence step (NYSE threshold lists, the Nasdaq list copied from the sweep's store,
// 20 sessions of FINRA short-sale volume) with fake hosts, v2 parts and context in the watch view, the v2 forward
// record and its grader. In-memory Postgres (PGLite, every migration applied). No network.
//
//   node --experimental-strip-types --test src/lib/squeeze-evidence.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const E = await import("./squeeze-evidence.server.ts");
const S = await import("./squeeze.server.ts");
const { SI_INDEX_KEY, siDateKey } = await import("./short-interest.ts");

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value) values (${key}, ${JSON.stringify(value)}::jsonb) on conflict (key) do update set value = excluded.value`;
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => ((await sql<{ value: T }>`select value from kv where key = ${key}`)[0]?.value ?? null);
const fixture = (f: string) => readFileSync(new URL(`../../data/fixtures/regsho-threshold/${f}`, import.meta.url), "utf8");

const DAY = "2026-12-08";
const seen = Date.parse("2026-12-04T12:00:00Z") / 1000;

test("wanted sessions and the threshold merge", () => {
  // Monday 2026-12-07, 15:00 New York: the newest list due is Friday's.
  assert.deepEqual(E.wantedSessions(Date.parse("2026-12-07T20:00:00Z"), 3), ["2026-12-04", "2026-12-03", "2026-12-02"]);
  let st = { at: "", days: [] as Array<{ day: string; nasdaq: string[] | null; nyse: string[] | null; nyseMarkets: number }> };
  st = E.mergeThreshold(st, "2026-12-04", { nasdaq: ["A"] }, "t1");
  st = E.mergeThreshold(st, "2026-12-04", { nyse: ["B"], nyseMarkets: 3 }, "t2");
  assert.deepEqual(st.days, [{ day: "2026-12-04", nasdaq: ["A"], nyse: ["B"], nyseMarkets: 3 }]);
  for (let i = 1; i <= 12; i++) st = E.mergeThreshold(st, `2026-11-${String(i).padStart(2, "0")}`, { nasdaq: [] }, "t");
  assert.equal(st.days.length, E.THRESHOLD_KEEP);
  assert.equal(st.days[0].day, "2026-12-04");
});

test("the evidence step: NYSE lists (three markets), the Nasdaq list from the sweep store, one FINRA file; refusals pause", async () => {
  const sql = await migratedDb();
  await put(sql, "feed:sweep-regsho", { at: 1, data: { day: "2026-12-04", count: 2, rows: [{ symbol: "AAA" }, { symbol: "AKAN" }], added: null, dropped: null, prevDay: null } });
  await put(sql, "squeeze-watch", { rows: [{ s: "AAA" }, { s: "ASHR" }] });
  const urls: string[] = [];
  const fake = async (url: string) => {
    urls.push(url);
    if (url.includes("nyse.com")) {
      const m = new URL(url).searchParams.get("market");
      const text = m === "NYSE Arca" ? fixture("NYSEArcath20261204.txt") : fixture("NYSEth20261204.txt");
      return new Response(text, { status: 200, headers: { "content-type": "text/plain; charset=UTF-8" } });
    }
    if (url.includes("cdn.finra.org")) return new Response("Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market\n20261204|AAA|600|0|1000|B,Q,N\n20261204|ZZZ|1|0|2|Q\n3\n", { status: 200, headers: { "content-type": "text/plain" } });
    return new Response("", { status: 500 });
  };
  const now = new Date("2026-12-07T20:00:00Z");
  const msg = await E.collectSqueezeEvidence(sql, { now, fetch: fake, warmNasdaq: false, pauseMs: 0, budgetMs: 60_000 });
  assert.match(msg, /Nasdaq list 2026-12-04: 2/);
  assert.match(msg, /NYSE lists 2026-12-04/);
  assert.match(msg, /FINRA 2026-12-04: 1 of 2/);
  assert.equal(urls.filter((u) => u.includes("nyse.com")).length, 3);
  assert.ok(urls.every((u) => u.includes("selectedDate=2026-12-04") || u.includes("CNMSshvol20261204")));
  const th = await kv<{ days: Array<{ day: string; nasdaq: string[]; nyse: string[] }> }>(sql, E.THRESHOLD_KEY);
  assert.deepEqual(th!.days[0].nasdaq, ["AAA", "AKAN"]);
  assert.ok(th!.days[0].nyse.includes("ASHR"));
  const sv = await kv<{ days: Array<{ day: string; v: Record<string, [number, number]> }> }>(sql, E.SHORTVOL_KEY);
  assert.deepEqual(sv!.days[0], { day: "2026-12-04", v: { AAA: [600, 1000] } });
  // A second run within the hour asks nothing.
  urls.length = 0;
  await E.collectSqueezeEvidence(sql, { now: new Date("2026-12-07T20:10:00Z"), fetch: fake, warmNasdaq: false, pauseMs: 0, budgetMs: 60_000 });
  assert.equal(urls.length, 0);

  const sql2 = await migratedDb();
  await put(sql2, "squeeze-watch", { rows: [{ s: "AAA" }] });
  const refuse = async (url: string) => (url.includes("nyse.com") ? new Response("<html>challenge</html>", { status: 403, headers: { "content-type": "text/html" } }) : new Response("<html>x</html>", { status: 200, headers: { "content-type": "text/html" } }));
  const m2 = await E.collectSqueezeEvidence(sql2, { now, fetch: refuse, warmNasdaq: false, pauseMs: 0, budgetMs: 60_000 });
  assert.match(m2, /NYSE refused \(403\); paused a day/);
  assert.match(m2, /FINRA refused/);
  assert.ok(await kv(sql2, E.NYSE_REFUSAL_KEY));
  const ref = await kv<Record<string, unknown>>(sql2, "cheap-context-refusals");
  assert.ok(ref?.["cdn.finra.org"], "the FINRA refusal goes into the shared record");
  const m3 = await E.collectSqueezeEvidence(sql2, { now: new Date("2026-12-07T22:00:00Z"), fetch: refuse, warmNasdaq: false, pauseMs: 0, budgetMs: 60_000 });
  assert.match(m3, /NYSE lists paused/);
  assert.match(m3, /FINRA paused/);
});

async function seed(sql: Sql): Promise<void> {
  const rows: Record<string, unknown> = { AAA: [3_000_000, 2_000_000, 300_000, 10, seen, ""], BBB: [100_000, 120_000, 200_000, 0.5, seen, ""] };
  for (let i = 0; i < 30; i++) rows[`F${i}`] = [100_000, 100_000, 100_000, 1 + i / 10, seen, ""];
  const meta = (date: string) => ({ date, firstSeen: "2026-12-04T12:00:00.000Z", lastRead: "2026-12-04T12:00:00.000Z", total: 32, nextOffset: 32, complete: true, kept: 32, backfilled: false });
  await put(sql, SI_INDEX_KEY, { dates: [meta("2026-11-28"), meta("2026-11-14")], probes: {} });
  await put(sql, siDateKey("2026-11-28"), rows);
  await put(sql, siDateKey("2026-11-14"), { AAA: [2_000_000, 1_900_000, 300_000, 6, seen, ""], BBB: [120_000, 120_000, 200_000, 0.6, seen, ""] });
  const row = (s: string, sq: unknown, chg: number) => ({ s, n: `${s} Corp`, sec: "x", ind: "x", cap: 5e8, band: "under10", price: 5, chg, gap: null, rvol: 1, rvolBasis: "50d", dollarVol: 5e6, fromHigh: null, ret20: null, ex1d: false, dtc: null, siDate: "2026-11-28", siChange: null, regSho: false, earnings: null, options: null, media: null, health: null, ingredients: [], parts: 0, tested: [], lined: false, charted: true, sq });
  await put(sql, "explosive-board", {
    registerId: "x", version: "board-v1", day: DAY, builtAt: "2026-12-08T22:00:00.000Z",
    rows: [
      row("AAA", { above20: true, rvol2in5: true, up5: false, vwap: [4, 3.5, 3], v2: [true, false, true] }, 0.12),
      row("BBB", { above20: false, rvol2in5: false, up5: false, vwap: [null, null, null] }, -0.01),
    ],
  });
  await put(sql, "catalysts-next", { at: "2026-12-08T20:00:00.000Z", day: DAY, recs: {}, read: ["AAA", "BBB"], refused: false });
  await put(sql, "feed:squeeze-threshold", { at: "2026-12-08T03:00:00.000Z", days: [{ day: "2026-12-05", nasdaq: ["AAA"], nyse: [], nyseMarkets: 3 }, { day: "2026-12-04", nasdaq: ["AAA"], nyse: [], nyseMarkets: 3 }] });
  await put(sql, "feed:squeeze-shortvol", { at: "x", days: Array.from({ length: 20 }, (_, i) => ({ day: `2026-11-${String(30 - i).padStart(2, "0")}`, v: { AAA: [i < 5 ? 300 : 500, 1000] } })) });
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('halt', 'AAA', ${`${DAY}T10:31:02`}, now(), ${JSON.stringify({ code: "LUDP" })}::jsonb)`;
}

test("the watch view carries v2 parts and context; the v2 record is written from 2026-12-08 and graded", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  await seed(sql);
  const msg = await S.collectSqueezeWatch(sql, { now: new Date("2026-12-08T22:30:00Z") });
  assert.match(msg, /v2 record for 2026-12-08 written \(1 scored\)/);
  const view = await kv<import("./squeeze.server.ts").SqueezeView>(sql, S.VIEW_KEY);
  const a = view!.rows.find((r) => r.s === "AAA")!;
  assert.deepEqual(a.v2!.p, { dtc: 1, siUp: 1, siJump: 1, dtcUp: 1, catalyst: 0, above20: 1, rvol2in5: 1, up5: 0, brk20: 1, gap10: 0, up3: 1 });
  assert.equal(a.v2!.badge, "IGNITION");
  assert.equal(a.v2!.dtcBefore, 6);
  assert.equal(a.v2!.priorDate, "2026-11-14");
  assert.deepEqual(a.v2!.th, { on: true, days: 2, read: 2, newest: "2026-12-05", source: "Nasdaq Trader" });
  assert.ok(a.v2!.sv && Math.abs(a.v2!.sv.r5 - 0.3) < 1e-12 && Math.abs(a.v2!.sv.r20 - 0.45) < 1e-12);
  assert.deepEqual(a.v2!.pz, { n: 1, upDay: true, last: DAY });
  assert.equal(a.v2!.chart, "Explosive board chart");
  const b = view!.rows.find((r) => r.s === "BBB")!;
  assert.deepEqual([b.v2!.p.brk20, b.v2!.p.gap10, b.v2!.p.up3], [null, null, null], "a board built before v2 has no ignition parts");
  assert.equal(b.v2!.badge, null);
  const [rec] = await sql<{ detail: { scored: unknown[][] } }>`select detail from estimates where kind = ${S.V2_DAY_KIND}`;
  assert.deepEqual(rec.detail.scored.map((r) => [r[0], r[6]]), [["AAA", "IGNITION"]], "only stocks with every v2 part read are recorded");
  const days: string[] = [];
  for (let d = Date.parse("2026-11-01T00:00:00Z"); d <= Date.parse("2027-01-20T00:00:00Z"); d += 86400_000) {
    const wd = new Date(d).getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(new Date(d).toISOString().slice(0, 10));
  }
  const fake = async (url: string) => {
    const syms = (new URL(url).searchParams.get("symbols") ?? "").split(",");
    return new Response(JSON.stringify({ spark: { result: syms.map((x) => ({ symbol: x, response: [{ timestamp: days.map((d) => Date.parse(`${d}T21:00:00Z`) / 1000), indicators: { quote: [{ close: days.map((d) => (d > DAY ? 4.4 : 5)) }] } }] })) } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  assert.match(await S.gradeSqueezeV2(sql, { now: new Date("2026-12-20T22:00:00Z"), fetch: fake, pauseMs: 0 }), /graded 0/);
  assert.match(await S.gradeSqueezeV2(sql, { now: new Date("2027-01-13T22:00:00Z"), fetch: fake, pauseMs: 0 }), /squeeze v2 graded 1; collecting/);
  const [g] = await sql<{ outcome: { labels: Record<string, number[]> } }>`select outcome from estimates where kind = ${S.V2_DAY_KIND}`;
  assert.deepEqual(g.outcome.labels.AAA, [0, 0, 0, 1]);
  const tally = await kv<{ verdict: string; graded: number; counted: number }>(sql, S.V2_TALLY_KEY);
  assert.deepEqual([tally!.verdict, tally!.graded, tally!.counted], ["COLLECTING", 1, 0], "one stock is too few for a counted session");
  assert.equal((await S.readSqueezeView(sql)).v2tally?.verdict, "COLLECTING");
});
