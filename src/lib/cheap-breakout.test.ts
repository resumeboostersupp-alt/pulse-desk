// Tests for the "Under $10" breakout checklist (cheap-breakout.ts, cheap-breakout.server.ts) and the 5-day FINRA
// reads it added to the cheap context collector. Fixtures only; every outside read is a fake. Nothing touches a network.
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  breakoutDigest,
  cheapGates,
  explodeBar,
  explodeSince,
  finraWanted,
  keepFinraDays,
  maxWords,
  nextFinraDay,
  setupsLine,
  shortFive,
  WARNINGS,
  type BreakoutDigest,
  type FinraDay,
} from "./cheap-breakout.ts";
import { previousSession } from "./nyse-calendar.ts";
import { contextRow, type ContextRow } from "./cheap-context.ts";
import { CONTEXT_KEY, collectCheapContext } from "./cheap-context.server.ts";
import { loadCheapBreakout } from "./cheap-breakout.server.ts";
import type { Reading } from "./short-interest.ts";

/** `n` weekdays ending Friday 2026-12-04. */
function weekdays(n: number): string[] {
  const out: string[] = [];
  for (let d = Date.parse("2026-12-04T00:00:00Z"); out.length < n; d -= 86400_000) {
    const w = new Date(d).getUTCDay();
    if (w !== 0 && w !== 6) out.unshift(new Date(d).toISOString().slice(0, 10));
  }
  return out;
}
const ts = (day: string) => Date.parse(`${day}T14:30:00Z`) / 1000;

function chartJson(days: string[], closes: number[], vols: number[], opens?: number[]) {
  return {
    chart: {
      result: [
        {
          meta: { fullExchangeName: "NasdaqCM" },
          timestamp: days.map(ts),
          indicators: { quote: [{ open: opens ?? closes, high: closes.map((c) => c * 1.01), low: closes.map((c) => c * 0.99), close: closes, volume: vols }] },
        },
      ],
    },
  };
}

/** A quiet stock (alternating ±1%) for 270 sessions, then a 40% day on 5x volume that opened 20% up. */
function jumpy() {
  const days = weekdays(271);
  const closes: number[] = [];
  let c = 3;
  for (let i = 0; i < 270; i++) {
    c *= i % 2 ? 1.01 : 0.99;
    closes.push(c);
  }
  closes.push(c * 1.4);
  const vols = closes.map((_, i) => (i === 270 ? 5e6 : 1e6));
  const opens = closes.map((x, i) => (i === 270 ? closes[269] * 1.2 : x));
  return { days, closes, vols, opens };
}

test("explodeBar: mean + 3 sample SD of the 60 returns before; null without 61 earlier bars", () => {
  const close = [100];
  for (let i = 1; i <= 61; i++) close.push(close[i - 1] * (i % 2 ? 1.02 : 0.98));
  assert.equal(explodeBar(close, 60), null);
  const bar = explodeBar(close, 61)!;
  const rets = close.slice(1, 61).map((x, i) => x / close[i] - 1);
  const mean = rets.reduce((a, b) => a + b, 0) / 60;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / 59);
  assert.ok(Math.abs(bar - (mean + 3 * sd)) < 1e-12);
});

test("breakoutDigest: rules from the breakout test's own functions, the newest bar's volume and gap, daily bars kept", () => {
  const j = jumpy();
  const d = breakoutDigest(chartJson(j.days, j.closes, j.vols, j.opens))!;
  assert.equal(d.day, "2026-12-04");
  assert.equal(d.bars, 271);
  assert.ok(Math.abs(d.rvol! - 5) < 1e-9, "5x the 50-session average");
  assert.ok(Math.abs(d.gap! - 0.2) < 1e-9);
  assert.ok(Math.abs(d.ret1! - 0.4) < 1e-9);
  assert.equal(d.flags.rvol2, true);
  assert.equal(d.flags.gapOnVolume, true);
  assert.equal(d.fired.rvol2, "2026-12-04");
  assert.equal(d.flags.trendTemplate, undefined, "ranked rules are not read here");
  assert.equal(d.max21?.day, "2026-12-04");
  assert.equal(d.daily.length, 30);
  assert.equal(d.daily[29][0], "2026-12-04");
  assert.ok(d.daily[29][2]! > 0 && d.daily[29][2]! < 0.1, "a quiet stock's bar is a few percent");
  assert.match(maxWords(d)!, /\+40\.0% on 2026-12-04/);
  assert.equal(breakoutDigest({ chart: { result: [] } }), null);
  assert.equal(breakoutDigest(null), null);
  // A short history reads what it can and leaves the rest out, never NaN.
  const s = breakoutDigest(chartJson(j.days.slice(-10), j.closes.slice(-10), j.vols.slice(-10)))!;
  assert.equal(s.rvol, null);
  assert.ok(s.daily.every((x) => x[2] === null));
  assert.ok(!JSON.stringify(s).includes("NaN"));
});

test("explodeSince: EXPLODE_1D and EXPLODE_RUN after the flag day only", () => {
  const j = jumpy();
  const d = breakoutDigest(chartJson(j.days, j.closes, j.vols, j.opens))!;
  const flagDay = d.daily[25][0];
  const o = explodeSince(d.daily, flagDay);
  assert.equal(o.status, "read");
  assert.equal(o.sessions, 4);
  assert.equal(o.oneDay?.day, "2026-12-04");
  assert.equal(o.run, null, "40% is short of the 50% run");
  // A run: +60% across three sessions after the flag day.
  const daily: BreakoutDigest["daily"] = [["2026-12-01", 2, 0.5], ["2026-12-02", 2.4, 0.5], ["2026-12-03", 2.8, 0.5], ["2026-12-04", 3.2, 0.5]];
  const r = explodeSince(daily, "2026-12-01");
  assert.deepEqual(r.run, { from: "2026-12-01", to: "2026-12-04", ret: 3.2 / 2 - 1 });
  assert.equal(r.oneDay, null, "no day reached its 50% bar");
  // A run that started before the flag day does not count.
  assert.equal(explodeSince(daily, "2026-12-02").run, null);
  assert.equal(explodeSince(null, "2026-12-01").status, "no chart");
  assert.equal(explodeSince(daily, "2026-11-01").status, "not covered");
});

test("FINRA 5-day helpers: the list's session first, holidays skipped, a weighted average across the files", () => {
  const want = finraWanted("2026-12-01", previousSession);
  assert.deepEqual(want, ["2026-12-01", "2026-11-30", "2026-11-27", "2026-11-25", "2026-11-24"], "Thanksgiving 11-26 and the weekend are not sessions");
  assert.equal(nextFinraDay(want, []), "2026-12-01");
  const days: FinraDay[] = [{ day: "2026-12-01", v: { AAA: [60, 100] } }, { day: "2026-11-30", v: null }, { day: "2026-10-01", v: { AAA: [1, 1] } }];
  const kept = keepFinraDays(days, want);
  assert.deepEqual(kept.map((d) => d.day), ["2026-12-01", "2026-11-30"]);
  assert.equal(nextFinraDay(want, kept), "2026-11-27");
  const five = shortFive("AAA", [...kept, { day: "2026-11-27", v: { AAA: [20, 300] } }])!;
  assert.ok(Math.abs(five.share - 80 / 400) < 1e-12);
  assert.equal(five.files, 2);
  assert.deepEqual([five.from, five.to], ["2026-11-27", "2026-12-01"]);
  assert.equal(shortFive("ZZZ", kept), null);
});

const TESTS = { lean: "Not passed any test yet.", rvol2: "Tested on history: no edge.", gapOnVolume: "Tested on history: no edge." };

test("cheapGates: lit, unlit and not read; every missing figure reads '–'", () => {
  const empty = cheapGates({ ctx: null, dtc: null, short5: null, digest: null, lean: null, tests: TESTS, today: "2026-12-05" });
  assert.deepEqual(empty.map((g) => [g.id, g.lit, g.read]), [["fuel", 0, 0], ["spark", 0, 0], ["confirm", 0, 0]]);
  for (const g of empty) for (const i of g.items) {
    assert.equal(i.value, "–", i.key);
    assert.equal(i.lit, null);
    assert.ok(i.test.length > 10 && i.source.length > 5);
  }
  const ctx: ContextRow = contextRow("AAA", undefined, { day: "2026-12-04", shares: { AAA: 0.62 } }, { sector: null, industry: null, capM: 150 }, null, "2026-12-05");
  ctx.filings = { exchange: "Nasdaq", eightK90: 2, lastEightK: { form: "8-K", date: "2026-12-01", url: null, items: ["2.02", "9.01"] }, listingNotice: null, offerings: [{ form: "424B5", date: "2026-10-01", url: null }], offerings365: 1, form4s91: 0 };
  const j = jumpy();
  const digest = breakoutDigest(chartJson(j.days, j.closes, j.vols, j.opens));
  const gates = cheapGates({
    ctx,
    dtc: { date: "2026-11-14", daysToCover: 6.2, short: 1e6, adv: 2e5, change: 0.1, firstSeen: "2026-11-25T01:00:00Z" },
    short5: { share: 0.48, files: 3, from: "2026-12-02", to: "2026-12-04" },
    digest,
    lean: { day: "2026-12-04", callShare: 0.75, word: "leans calls" },
    tests: TESTS,
    today: "2026-12-05",
  });
  const item = (k: string) => gates.flatMap((g) => g.items).find((i) => i.key === k)!;
  assert.equal(item("dtc").lit, true);
  assert.equal(item("dtc").value, "6.2 days");
  assert.match(item("dtc").source, /settled 2026-11-14, first read here 2026-11-25/);
  assert.equal(item("short5").lit, false, "48% is under the 50% line");
  assert.equal(item("short5").value, "48% (3 of 5 files)");
  assert.equal(item("calls").lit, true);
  assert.equal(item("small").lit, true, "$150M from the list build");
  assert.equal(item("8k").lit, true);
  assert.match(item("8k").value, /results, item 2\.02/);
  assert.equal(item("offering").lit, false, "October is outside 14 days");
  assert.equal(item("notice").value, "none in a year");
  assert.equal(item("rvol").lit, true);
  assert.equal(item("gap").lit, true);
  assert.deepEqual(gates.map((g) => [g.lit, g.read]), [[3, 4], [1, 3], [2, 2]]);
  assert.ok(!/NaN|undefined|null/.test(JSON.stringify(gates.map((g) => g.items.map((i) => [i.label, i.value, i.test, i.source])))));
  // Without the 5-day files, the single day's figure stands in and says so.
  const one = cheapGates({ ctx, dtc: null, short5: null, digest: null, lean: null, tests: TESTS, today: "2026-12-05" });
  assert.equal(one[0].items[1].value, "62% (1 day)");
});

test("the warnings say the doc's base rates in plain words; the setups line is built from statuses", () => {
  const text = WARNINGS.join(" ");
  assert.match(text, /shorted stocks have usually fallen/);
  assert.match(text, /following month/);
  assert.match(text, /1\.6% a month/);
  assert.match(text, /7 sessions/);
  const line = setupsLine([
    { id: "highTightFlag", label: "High tight flag breakout", state: "pass", beatAverage: false },
    { id: "rvol2", label: "Relative volume 2x", state: "no-edge", beatAverage: false },
  ]);
  assert.match(line, /Of the 2 chart rules read here, High tight flag breakout came before/);
  assert.match(line, /it did not beat the average return/);
  assert.match(setupsLine([]), /not been tested/);
});

// ------------------------------------------------------------------ server: the collector's FINRA reads and the loader, on PGLite

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(),
      due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never as (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<Record<string, unknown>>>;
  return sql;
}

const NOW = Date.parse("2026-12-05T15:00:00Z");

async function seed(sql: Awaited<ReturnType<typeof memory>>) {
  const put = (kind: string, subject: string, slot: string, detail: unknown) =>
    sql`insert into estimates (kind, subject, slot, due_at, detail) values (${kind}, ${subject}, ${slot}, now(), ${JSON.stringify(detail)}::jsonb)`;
  await put("cheap-base", "group", "2026-12-04", { day: "2026-12-04", members: [["AAA", 3], ["BBB", 5]], counted: { A: [], B: [] } });
  await put("cheap-a", "AAA", "2026-12-04", { close: 3, rank: 1, name: "AAA Inc", ret20: 0.1, volumeMultiple: 2 });
  await put("cheap-b", "BBB", "2026-12-04", { close: 5, rank: 1, name: "BBB Inc", ret20: 0.1, volumeMultiple: 2 });
}

function fakeFetch(asked: string[]) {
  const j = jumpy();
  return (async (input: string | URL) => {
    const url = String(input);
    asked.push(url);
    if (url.includes("CNMSshvol20261203")) return new Response("", { status: 403 });
    if (url.includes("cdn.finra.org")) {
      const d = url.match(/(\d{8})\.txt$/)![1];
      return new Response(`Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market\n${d}|AAA|600|0|1000|Q\n${d}|BBB|100|0|1000|Q\n2\n`, { status: 200, headers: { "content-type": "text/plain" } });
    }
    if (url.includes("finance.yahoo.com")) return new Response(JSON.stringify(chartJson(j.days, j.closes, j.vols, j.opens)), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("nope", { status: 500 });
  }) as typeof fetch;
}

test("collector: one FINRA file a run at most hourly, the list's session first, a missing older file recorded; charts carry the digest", async () => {
  const sql = await memory();
  await seed(sql);
  const asked: string[] = [];
  const run = (at: number) => collectCheapContext(sql as never, at + 25_000, at, { sql: sql as never, fetch: fakeFetch(asked), clock: () => at });
  const n1 = await run(NOW);
  assert.match(n1, /FINRA 2026-12-04: 2 stocks/);
  assert.deepEqual(asked.filter((u) => u.includes("finra")).map((u) => u.slice(-12)), ["20261204.txt"]);
  // Ten minutes later: nothing more from FINRA.
  await run(NOW + 600_000);
  assert.equal(asked.filter((u) => u.includes("finra")).length, 1);
  // An hour later: the newest missing older session; it has no file and is recorded.
  const n3 = await run(NOW + 3600_000);
  assert.match(n3, /FINRA has no file for 2026-12-03/);
  const n4 = await run(NOW + 2 * 3600_000);
  assert.match(n4, /FINRA 2026-12-02: 2 stocks/);
  assert.deepEqual(asked.filter((u) => u.includes("finra")).map((u) => u.slice(-12)), ["20261204.txt", "20261203.txt", "20261202.txt"]);
  const stored = (await sql`select value from kv where key = ${CONTEXT_KEY}`)[0].value as { finra: { day: string }; finraDays: FinraDay[]; symbols: Record<string, { breakout?: { data: BreakoutDigest | null } }> };
  assert.equal(stored.finra.day, "2026-12-04", "the single-day figure stays the list's session");
  assert.deepEqual(stored.finraDays.map((d) => [d.day, d.v == null]), [["2026-12-04", false], ["2026-12-03", true], ["2026-12-02", false]]);
  assert.deepEqual(stored.finraDays[0].v, { AAA: [600, 1000], BBB: [100, 1000] });
  assert.equal(stored.symbols.AAA.breakout?.data?.flags.rvol2, true);

  // The loader: store only, with a fake short-interest reader.
  const readings = async (syms: string[]) => {
    assert.deepEqual(syms, ["AAA", "BBB"]);
    const r: Reading = { symbol: "AAA", name: "AAA Inc", date: "2026-11-14", short: 1e6, previous: 9e5, change: 0.11, adv: 2e5, daysToCover: 5, daysToCoverBefore: null, previousDate: null, split: false, revised: false, firstSeen: "2026-11-25T01:00:00.000Z" };
    return new Map([["AAA", r]]);
  };
  const view = await loadCheapBreakout({ sql: sql as never, readings });
  assert.equal(view.rows.AAA.dtc?.daysToCover, 5);
  assert.equal(view.rows.BBB.dtc, null);
  assert.ok(Math.abs(view.rows.AAA.short5!.share - 0.6) < 1e-12);
  assert.equal(view.rows.AAA.short5!.files, 2);
  assert.equal(view.rows.AAA.digest?.day, "2026-12-04");
  assert.equal(view.siDate, "2026-11-14");
  assert.deepEqual(view.finraDays, [{ day: "2026-12-04", read: true }, { day: "2026-12-03", read: false }, { day: "2026-12-02", read: true }]);
  assert.ok(view.rules.find((r) => r.id === "highTightFlag"));
  assert.ok(view.setupsLine.length > 20);
  // A refusing short-interest reader leaves the column at "–", not a failed page.
  const v2 = await loadCheapBreakout({ sql: sql as never, readings: async () => { throw new Error("no"); } });
  assert.equal(v2.rows.AAA.dtc, null);
});
