// The Swing setups step end to end on an in-memory database with every migration applied and fake Yahoo answers:
// the close-only prefilter, the chart reads, the list, the forward record (written once), the overlap rule, grading
// from stored closes only, and a refusal. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { nextSession, previousSession } from "./nyse-calendar.ts";

aliasImports();
const { collectSwing, gradeSwing, readSwing, DAY_KIND, REFUSAL_KEY, STAGE_KEY, VIEW_KEY } = await import("./swing.server.ts");

const D = "2026-12-09";
const MARKETS = [
  { s: "AAA", n: "Gap Co", sec: "Technology" },
  { s: "BBB", n: "Quiet Co", sec: "Finance" },
  { s: "CCC", n: "Fallen Co", sec: "Health Care" },
];

function sessionsTo(day: string, n: number): string[] {
  const out: string[] = [];
  let d = day;
  for (let i = 0; i < n; i++) {
    out.unshift(d);
    d = previousSession(d);
  }
  return out;
}

/** Closes per stock for `days` (the last is D): AAA flat then +5% on D; BBB flat; CCC flat then -20% over the last 5. */
function closesFor(sym: string, days: string[]): number[] {
  return days.map((_, i) => {
    const last = days.length - 1;
    const wiggle = i % 2 ? 0.2 : -0.2;
    if (sym === "AAA") return i === last ? 105 : 100 + wiggle;
    if (sym === "CCC") return i > last - 5 ? 100 - 4 * (i - (last - 5)) : 100 + wiggle;
    return 50 + wiggle;
  });
}

function chartJson(days: string[], close: number[], opts: { gapOpen?: number; lastVolume?: number } = {}) {
  const last = days.length - 1;
  return {
    chart: {
      result: [
        {
          timestamp: days.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000),
          indicators: {
            quote: [
              {
                open: close.map((c, i) => (i === last && opts.gapOpen ? opts.gapOpen : i ? close[i - 1] : c)),
                high: close.map((c, i) => c * (i === last ? 1.001 : 1.005)),
                low: close.map((c, i) => (i === last && opts.gapOpen ? opts.gapOpen * 0.999 : c * 0.995)),
                close,
                volume: close.map((_, i) => (i === last ? (opts.lastVolume ?? 1e6) : 1e6)),
              },
            ],
          },
        },
      ],
    },
  };
}

async function seed(sql: Awaited<ReturnType<typeof migratedDb>>, days: string[]) {
  const values: string[] = [];
  for (const m of MARKETS) {
    const c = closesFor(m.s, days);
    for (const [i, day] of days.entries()) values.push(`('${m.s}', '${day}', ${c[i]}, 0, 0, 0, 0, false, false, false, false)`);
  }
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${values.join(",")}`);
}

function fakeYahoo(days: string[], asked: string[], refuse = false) {
  return async (url: string) => {
    const sym = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
    asked.push(sym);
    if (refuse && sym !== "SPY") return new Response(null, { status: 429 });
    if (sym === "SPY") return new Response(JSON.stringify(chartJson(days, days.map(() => 400))), { status: 200 });
    const tail = days.slice(-63);
    const c = closesFor(sym, days).slice(-63);
    // AAA: a real gap at the open (+4%), a strong close, 3x volume. Price $100, 1M shares: $100M a day.
    return new Response(JSON.stringify(chartJson(tail, c, sym === "AAA" ? { gapOpen: 104, lastVolume: 3e6 } : {})), { status: 200 });
  };
}

test("the nightly list reads charts only for triggered stocks, writes the record once, and grades it from the store", async () => {
  const sql = await migratedDb();
  const days = sessionsTo(D, 300);
  await seed(sql, days);
  const asked: string[] = [];
  const note = await collectSwing(sql, { now: new Date(`${D}T22:00:00Z`), fetch: fakeYahoo(days, asked), markets: MARKETS });
  assert.match(note, /3 candidates/);
  assert.deepEqual(asked.sort(), ["AAA", "CCC", "SPY"], "BBB's closes triggered nothing, so its chart was not read");
  const { view } = await readSwing(sql);
  assert.equal(view?.day, D);
  assert.equal(view?.complete, true);
  const fams = view!.candidates.map((c) => `${c.s}:${c.fam}`).sort();
  // AAA's tight range then a jump on 3x volume is also a tight-range breakout.
  assert.deepEqual(fams, ["AAA:G", "AAA:V", "CCC:M"]);
  const aaa = view!.candidates.find((c) => c.s === "AAA" && c.fam === "G")!;
  assert.ok(Math.abs(aaa.stop - (aaa.close - 2 * aaa.atr)) < 1e-9 && Math.abs(aaa.target - (aaa.close + 3 * aaa.atr)) < 1e-9);
  assert.match(aaa.why, /Opened \+4\.2% and closed \+5\.2% on 3\.0x usual volume/);
  const recs = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY_KIND}`;
  assert.equal(recs[0].n, 1);
  // A second run the same evening does nothing more.
  assert.match(await collectSwing(sql, { now: new Date(`${D}T22:30:00Z`), fetch: fakeYahoo(days, asked), markets: MARKETS }), /done for/);

  // Next session: CCC falls again (M triggers again) but its first trade is still open, so it is skipped.
  const d2 = nextSession(D);
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('AAA', '${d2}', 106, 0, 0, 0, 0, false, false, false, false), ('BBB', '${d2}', 50, 0, 0, 0, 0, false, false, false, false), ('CCC', '${d2}', 77, 0, 0, 0, 0, false, false, false, false)`);
  const n2 = await collectSwing(sql, { now: new Date(`${d2}T22:00:00Z`), fetch: fakeYahoo([...days, d2], []), markets: MARKETS });
  const v2 = (await readSwing(sql)).view!;
  assert.equal(v2.day, d2);
  assert.ok(v2.skippedOpen >= 1, n2);
  assert.ok(!v2.candidates.some((c) => c.s === "CCC" && c.fam === "M"));

  // 25 more sessions: AAA climbs to its target; CCC drifts flat (window end).
  let d = d2;
  const later: string[] = [];
  for (let i = 0; i < 25; i++) {
    d = nextSession(d);
    later.push(`('AAA', '${d}', ${106 + i}, 0, 0, 0, 0, false, false, false, false)`, `('CCC', '${d}', 77, 0, 0, 0, 0, false, false, false, false)`);
  }
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${later.join(",")}`);
  // SPY's kept closes must cover the graded days: flat at 400.
  const allDays = (await sql<{ d: string }>`select distinct day::text as d from screen_days order by d`).map((r) => String(r.d).slice(0, 10));
  await sql`update kv set value = ${JSON.stringify({ days: allDays, closes: allDays.map(() => 400) })}::jsonb where key = 'swing-spy'`;
  const g = await gradeSwing(sql, { now: new Date(`${d}T23:00:00Z`) });
  assert.match(g, /graded 1 session/);
  const load = await readSwing(sql);
  const a = load.track.find((t) => t.s === "AAA" && t.fam === "G" && t.day === D)!;
  assert.equal(a.status, "graded");
  assert.equal(a.how, "T");
  const c = load.track.find((t) => t.s === "CCC" && t.day === D)!;
  assert.equal(c.how, "W");
  assert.equal(load.tally?.graded, 3);
  assert.equal(load.tally?.families.find((f) => f.id === "G")?.status, "running");
});

test("a Yahoo refusal stops the reads, keeps the stage and is written for the other Yahoo readers", async () => {
  const sql = await migratedDb();
  const days = sessionsTo(D, 300);
  await seed(sql, days);
  const note = await collectSwing(sql, { now: new Date(`${D}T22:00:00Z`), fetch: fakeYahoo(days, [], true), markets: MARKETS });
  assert.match(note, /reads stopped: query1\.finance\.yahoo\.com refused \(429\)/);
  const [r] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${REFUSAL_KEY}`;
  assert.equal(r.n, 1);
  const [st] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${STAGE_KEY}`;
  assert.equal(st.n, 1, "the unread stocks wait in the stage");
  const [v] = await sql<{ c: boolean }>`select (value->>'complete')::boolean as c from kv where key = ${VIEW_KEY}`;
  assert.equal(v.c, false);
  // The next run honours the refusal (a day's pause) instead of asking again.
  const again = await collectSwing(sql, { now: new Date(`${D}T22:30:00Z`), fetch: async () => { throw new Error("must not be asked"); }, markets: MARKETS });
  assert.match(again, /reads paused/);
});

test("before the scan of the day is mostly stored, the step waits", async () => {
  const sql = await migratedDb();
  const days = sessionsTo(D, 30);
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${days.map((d) => `('AAA', '${d}', 10, 0, 0, 0, 0, false, false, false, false)`).join(",")}`);
  const note = await collectSwing(sql, { now: new Date(`${D}T22:00:00Z`), fetch: async () => new Response(null, { status: 500 }), markets: MARKETS });
  assert.match(note, /wait for the scan/);
});
