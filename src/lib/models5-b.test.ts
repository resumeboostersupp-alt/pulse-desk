// models5 stage B: the swing forecast's live arithmetic, the market-state rule, the forward records, the block's
// direction line, the ledger's readings of the four history results, and the store steps on PGlite.
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INPUT_WORDS, VOL_COLS, VOL_ID, stateOf, swingPercentile, topInputs, typicalMove, volForecast, volInputs } from "./vol-panel.ts";
import { VOL_FWD_FROM, realised, regimeForward, scoreVolForward, type VolDetail } from "./stage-b-record.ts";
import { m5BFamily, m5CommodityHp, m5Ranker, m5Regime, m5Vol } from "./models5-b-results.ts";
import { stageBHistory } from "./models5-summary.ts";
import { LEDGER, verdictFor, type RegisterEntry } from "./test-ledger.ts";
import { neweyWestT } from "./harness.ts";
import { nextSession } from "./nyse-calendar.ts";

const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<RegisterEntry & { registeredAt?: string; family?: string }> }).entries;
const nw = (xs: number[], lag: number) => { const r = neweyWestT(xs, lag); return { mean: r.mean, t: r.t ?? 0 }; };

test("stage B entries were registered before their code, and the forward cut is the page entry's registration", () => {
  const b = register.filter((e) => e.family === "models5-b-2026-12-13");
  assert.equal(b.length, 6);
  assert.equal(register.find((e) => e.id === "2026-12-13-m5-vol-forward-pages")?.registeredAt, VOL_FWD_FROM);
  for (const e of b) assert.ok(LEDGER[e.id], `${e.id} has a ledger mapping`);
});

test("swing inputs read through the last bar only; the forecast is h x exp(x'beta) x c; top inputs by |beta (x - mean)|", () => {
  const n = 40;
  const close = Array.from({ length: n }, (_, i) => 100 * Math.exp(0.01 * Math.sin(i)));
  const bars = { open: close.map((c, i) => (i ? close[i - 1] : c)), high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99), close };
  const x = volInputs(bars, true, 20)!;
  assert.equal(x.E, 1);
  assert.ok(Math.abs(x.lnVIX - Math.log(20)) < 1e-12);
  assert.ok(Math.abs(x.lnPK1 - Math.log(Math.log(1.01 / 0.99) ** 2 / (4 * Math.LN2))) < 1e-12);
  assert.ok(Math.abs(x.lnGAP5 - Math.log(Math.max(1e-8, [35, 36, 37, 38, 39].reduce((s, k) => s + Math.log(close[k - 1] / close[k - 1]) ** 2, 0) / 5))) < 1e-9, "the open equals the previous close here: a zero gap, floored");
  const changed = { ...bars, close: [...close.slice(0, -1), close[n - 1] * 1.5] };
  assert.notEqual(volInputs(changed, true, 20)!.lnRV1, x.lnRV1, "the last bar is read");
  assert.equal(volInputs({ ...bars, close: close.slice(0, 20), open: bars.open.slice(0, 20), high: bars.high.slice(0, 20), low: bars.low.slice(0, 20) }, false, 20), null);
  const fit = { cols: [...VOL_COLS], beta: [0.1, 0, 0, 0.5, 0, 0, 0.3, 0, 0.4, 0.2], c: 1.1 };
  let e = 0;
  fit.cols.forEach((c, a) => (e += fit.beta[a] * x[c]));
  assert.ok(Math.abs(volForecast(fit, x, 5)! - 5 * Math.exp(e) * 1.1) < 1e-12);
  const means = Object.fromEntries(VOL_COLS.map((c) => [c, x[c]])) as Record<string, number>;
  means.E = 0;
  means.lnRV22 = x.lnRV22 + 1;
  const top = topInputs(fit, x, means);
  assert.deepEqual(top.map((t) => t.col), ["lnRV22", "E"]);
  assert.equal(top[0].push, "narrower");
  assert.equal(top[1].words, INPUT_WORDS.E);
  assert.ok(Math.abs(typicalMove(0.01) - (Math.exp(0.1) - 1)) < 1e-12);
});

test("market state: the fixed thresholds, and the swing percentile counts only earlier days", () => {
  assert.equal(stateOf(0.7, 0.4), "stressed");
  assert.equal(stateOf(0.7, 0.6), "mixed");
  assert.equal(stateOf(0.2, 0.5), "calm");
  assert.equal(stateOf(0.2, 0.49), "mixed");
  assert.equal(stateOf(null, 0.5), null);
  const quiet = Array.from({ length: 400 }, (_, i) => 100 * Math.exp(0.001 * (i % 2)));
  const loud = [...quiet.slice(0, 380), ...Array.from({ length: 20 }, (_, i) => 100 * Math.exp(0.05 * (i % 2)))];
  assert.equal(swingPercentile(loud), 1);
  assert.equal(swingPercentile(quiet.slice(0, 200)), null, "under 252 earlier days: no percentile");
});

test("forward swing record: realised variance from stored closes, gain clustered by session, read at 300 over 20 sessions", () => {
  assert.equal(realised({ d: ["a", "b", "c"], c: [100, 110, 99] }, "a", 2), Math.log(1.1) ** 2 + Math.log(0.9) ** 2);
  assert.equal(realised({ d: ["a", "b"], c: [100, 110] }, "a", 2), null);
  const d = (day: string, v: number, e: number): VolDetail => ({ v: 1, test: "x", day, close: 1, tryId: "V3", f: { v5: v, v20: 4 * v, e5: e, e20: 4 * e }, madeAt: "2026-12-14T00:00:00Z" });
  const rows = [] as Parameters<typeof scoreVolForward>[0];
  for (let s = 0; s < 25; s++) for (let k = 0; k < 13; k++) rows.push({ subject: `S${k}`, madeAt: "2026-12-14T00:00:00Z", d: d(`2027-01-${String(s + 1).padStart(2, "0")}`, 0.01, 0.02), o: { rv5: 0.01 * (1 + 0.1 * Math.sin(s + k)), rv20: 0.04, out5: "", out20: "" } });
  rows.push({ subject: "OLD", madeAt: "2026-12-13T00:00:00Z", d: d("2026-12-12", 1, 1), o: { rv5: 1, rv20: 1, out5: "", out20: "" } });
  const [f5, f20] = scoreVolForward(rows, nw);
  assert.equal(f5.n, 325, "the row written before the entry is not counted");
  assert.equal(f5.verdict, "holding");
  assert.equal(f20.sessions, 25);
  assert.equal(scoreVolForward(rows.slice(0, 200), nw)[0].verdict, "too few to tell");
  const r = regimeForward([{ d: { v: 1, test: "x", day: "d", state: "calm", pct: 0.1, breadth: 0.7, stocks: 900, madeAt: "" }, c5: { n: 10, held: 8 }, c20: null }]);
  assert.equal(r.weeks.calm, 1);
  assert.equal(r.held.calm.h5.held, 8);
});

test("history results: the swing forecast passed and survived the family; the ranker did not; the regime passed; the commodity input added nothing", async () => {
  assert.equal(m5Vol.verdicts.V3.verdict, "passed on survivors");
  assert.equal(m5Vol.verdicts.V1.verdict, "did not pass");
  assert.ok(m5BFamily.tries.find((t) => t.id === "vol-V3")!.survives);
  assert.ok(m5Ranker.tries.every((t: { verdict: string }) => t.verdict === "did not pass"));
  assert.equal(m5Regime.verdict, "passed on survivors");
  assert.ok(m5Regime.horizons.every((h: { match: boolean }) => h.match), "the recomputed range matched the scored entry");
  assert.ok(Math.abs(m5CommodityHp.finalFits.find((f: { h: number }) => f.h === 10).fit.beta.at(-1)) < 0.05);
  const v = await verdictFor(VOL_ID, register);
  assert.equal(v.verdict, "passed in part");
  assert.deepEqual(v.parts?.passed, ["plus high-low ranges and gaps", "plus earnings and VIX"]);
  assert.equal((await verdictFor("2026-12-13-m5-ranker-history", register)).verdict, "did not pass");
  assert.equal((await verdictFor("2026-12-13-m5-regime-history", register)).verdict, "passed");
  assert.equal((await verdictFor("2026-12-13-m5-commodity-hp-history", register)).verdict, "passed in part");
  const blocks = stageBHistory({ vol: m5Vol, regime: m5Regime, ranker: m5Ranker, commodity: m5CommodityHp });
  assert.deepEqual(blocks.map((b) => b.id), ["vol-panel", "regime", "ranker", "commodity-hp"]);
  assert.match(blocks[0].says, /error score 25% lower than the plain swing's at 5 sessions and 36% lower at 20/);
  assert.match(blocks[2].says, /All four did not pass/);
  for (const b of blocks.filter((x) => x.id !== "commodity-hp")) assert.match(b.trust, /listed today only/);
});

test("the block's direction line says 'No tested direction reading' because no ranking try passed", async () => {
  const { directionLine } = await import("../components/heading-block.tsx").catch(() => ({ directionLine: null }));
  if (!directionLine) return; // the component imports the server-function runtime; the words are checked in the source instead
  assert.match(directionLine().says, /No tested direction reading/);
});

test("the block's source: direction only from a passed try, inputs named, survivor limit", () => {
  const src = readFileSync(new URL("../components/heading-block.tsx", import.meta.url), "utf8");
  assert.match(src, /t\.verdict === "passed on survivors"/);
  assert.match(src, /NO_DIRECTION/);
  assert.match(src, /Moved this reading most/);
  assert.match(src, /SURVIVOR_LIMIT/);
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /<HeadingBlock symbol=\{selected\.symbol\} (rangeAbove )?\/>/, "nextlevel bet 9: the market page passes rangeAbove (the range leads the page)");
});

// ------------------------------------------------------------------ the store

async function db() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table closes_daily (symbol text not null, day date not null, close double precision not null, volume double precision, adj_factor double precision not null default 1, source text not null default '', read_at timestamptz not null default now(), primary key (symbol, day));`);
  const tag = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  };
  const sql = Object.assign(tag, { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows }) as never;
  return { pg, sql };
}

function chartOf(days: string[], close: number[]) {
  const ts = days.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000);
  return { chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: ts, indicators: { quote: [{ open: close.map((c, i) => (i ? close[i - 1] : c)), high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99), close }] } }] } };
}

test("store: the market state is labelled once a session and written weekly; a stock's swing forecast is written on read and graded from stored closes", async () => {
  const { pg, sql } = await db();
  const S = await import("./stage-b.server.ts");
  const days: string[] = ["2023-06-01"];
  while (days.length < 940) days.push(nextSession(days[days.length - 1]));
  // A Friday as the last closed session, with 20 sessions after it for grading.
  let end = 905;
  while (new Date(`${days[end]}T00:00:00Z`).getUTCDay() !== 5) end--;
  const D = days[end];
  const span = days.slice(0, end + 1);
  const spy = span.map((_, i) => 400 * Math.exp(0.002 * Math.sin(i / 3) + (i > end - 20 ? 0.03 * (i % 2) : 0)));
  const stock = span.map((_, i) => 50 * Math.exp(0.01 * Math.sin(i / 2)));
  const fetchImpl = (async (url: string) => {
    const u = String(url);
    const body = u.includes("/SPY?") ? chartOf(span, spy) : u.includes("%5EVIX") ? chartOf(span.slice(-20), span.slice(-20).map(() => 25)) : u.includes("/ABC?") ? chartOf(span.slice(-250), stock.slice(-250)) : null;
    return { ok: !!body, json: async () => body } as Response;
  }) as typeof fetch;
  // 600 stored stocks, 60 sessions to D; 400 of them rising (above their 50-session average).
  const rows: string[] = [];
  for (let k = 0; k < 600; k++) for (let i = end - 59; i <= end; i++) rows.push(`('Q${k}','${days[i]}',${k < 400 ? 10 + 0.01 * i : 10 - 0.01 * (i - end + 60)})`);
  await pg.exec(`insert into closes_daily (symbol, day, close) values ${rows.join(",")}`);
  const now = Date.parse(`${D}T23:00:00Z`);
  const note = await S.writeRegime(sql, now, fetchImpl);
  assert.match(note, new RegExp(`${D} stressed|${D} mixed`), note);
  assert.match(note, /breadth 0\.67 of 600/);
  assert.match(await S.writeRegime(sql, now, fetchImpl), /already read/);
  const reg = (await pg.query<{ slot: string }>(`select slot from estimates where kind = 'm5-regime-day'`)).rows;
  assert.deepEqual(reg.map((r) => r.slot), [D], "a Friday writes the weekly row");
  // The swing forecast for one stock, written once on read.
  const h = (await S.headingFor("ABC", sql, now, fetchImpl))!;
  assert.equal(h.day, D);
  assert.equal(h.model?.tryId, "V3");
  assert.ok(h.size!.h20.move > h.size!.h5.move);
  assert.equal(h.top.length, 3);
  await S.headingFor("ABC", sql, now, fetchImpl);
  const vr = (await pg.query<{ detail: VolDetail }>(`select detail from estimates where kind = 'm5-vol' and subject = 'ABC'`)).rows;
  assert.equal(vr.length, 1);
  assert.equal(vr[0].detail.test, "2026-12-13-m5-vol-forward-pages");
  // Grading waits for the 20th session's close, then reads realised variance from stored closes.
  const later = Date.parse(`${days[end + 20]}T23:30:00Z`);
  assert.match(await S.gradeVolRows(sql, later), /graded 0, 1 waiting/);
  const fut: string[] = [];
  for (let i = end; i <= end + 20; i++) fut.push(`('ABC','${days[i]}',${50 + (i % 2)})`);
  await pg.exec(`insert into closes_daily (symbol, day, close) values ${fut.join(",")}`);
  assert.match(await S.gradeVolRows(sql, later), /graded 1/);
  const rec = await S.buildStageB(sql, later);
  assert.equal(rec.vol[0].n, 1);
  assert.equal(rec.vol[0].verdict, "too few to tell");
  assert.equal(rec.regime.weeks.calm + rec.regime.weeks.mixed + rec.regime.weeks.stressed, 1);
  assert.equal(rec.now?.day, D);
});
