import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { sessionNumber } from "./bars.ts";
import * as R from "./in-falls.ts";
import * as W from "./in-falls-words.ts";
import { forgetSpy, pastFalls } from "./in-falls.server.ts";
import { OWN_FROM } from "./own-from.ts";

const F = { ...R, ...W };
/** Trading days from 2015 on: a made-up market in real sessions. */
const days: string[] = [];
for (let t = Date.UTC(2015, 0, 1); days.length < 900; t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10), y = new Date(t - 86_400_000).toISOString().slice(0, 10); if (sessionNumber(d) > sessionNumber(y)) days.push(d); }
const path = (...s: Array<[number, number]>): number[] => { const c = [100]; for (const [to, n] of s) { const a = c[c.length - 1]; for (let i = 1; i <= n; i++) c.push(a + ((to - a) * i) / n); } return c; };
const spyC = path([120, 299], [90, 40], [125, 100], [150, 200], [130, 20], [135, 60]);
const x = (c: number[], from = 0, doubts: R.Closes["doubts"] = []): R.Closes => ({ d: days.slice(from, c.length), c: c.slice(from), doubts });
const spy = x(spyC), beta = (k: number, back = 1) => spyC.map((v, t) => (t <= 299 ? 50 : t <= 339 ? 50 * (1 + k * (v / 120 - 1)) : 50 * (1 + k * (v / 120 - 1) * back)));

test("each fall, newest first: the stock over SPY's own days, and both ways back", () => {
  const r = F.inFalls(x(beta(2)), spy);
  assert.equal(r.length, 2);
  assert.equal(r[0].open, true); assert.equal(r[0].spyDays, null);
  const old = r[1];
  assert.equal(old.high, days[299]); assert.equal(old.low, days[339]);
  assert.ok(Math.abs(old.spy + 0.25) < 1e-9 && Math.abs((old.stock as number) + 0.5) < 1e-9);
  assert.equal(old.back, old.spyBack, "it is back on the day SPY is");
  assert.equal(old.days, Math.round((Date.parse(old.back as string) - Date.parse(old.low)) / 86_400_000));
});
test("a stock that never came back, one that held, and one that was not there", () => {
  const never = F.inFalls(x(spyC.map((_, t) => (t < 320 ? 50 : 20))), spy)[1];
  assert.equal(never.back, null); assert.equal(F.backWords(never), "Not yet");
  const held = F.inFalls(x(spyC.map((_, t) => 50 + t / 100)), spy)[1];
  assert.equal(held.held, true); assert.equal(F.backWords(held), "Was not lower");
  const young = F.inFalls(x(beta(1), 310), spy)[1];
  assert.equal(young.why, "not trading yet"); assert.equal(young.stock, null);
  assert.equal(F.inFalls(x(beta(1)), spy, days[305])[1].why, "not trading yet", "an earlier company's prices are not shown");
});
test("a doubtful price in the fall leaves the figure out; one on the way back leaves only the way back out; a long hole cuts what is before it", () => {
  const step = (t: number) => ({ day: days[t], kind: "step without trading" as const, ratio: 2 });
  assert.equal(F.inFalls(x(beta(1), 0, [step(320)]), spy)[1].why, "price in doubt");
  const way = F.inFalls(x(beta(1), 0, [step(380)]), spy)[1];
  assert.ok(way.stock != null && way.back == null); assert.match(F.backWords(way), /in doubt/);
  assert.equal(F.inFalls(x(beta(1), 0, [{ day: days[400], kind: "hole", sessions: 70 }]), spy)[1].why, "not trading yet");
  assert.ok(F.inFalls(x(beta(1), 0, [{ day: days[150], kind: "hole", sessions: 70 }]), spy)[1].stock != null);
});
test("the words", () => {
  assert.equal(F.longWords(1), "1 day"); assert.equal(F.longWords(148), "5 months"); assert.equal(F.longWords(731), "2 years"); assert.equal(F.longWords(900), "2.5 years");
  assert.equal(F.spanOf({ high: "2020-02-19", low: "2020-03-23" }), "February to March 2020");
  assert.equal(F.spanOf({ high: "2015-05-21", low: "2016-02-11" }), "May 2015 to February 2016");
  const r = F.inFalls(x(beta(2)), spy);
  assert.equal(F.saidOf("ABC", r), "In the one past market fall we can read, ABC fell more than SPY. It later got back to its old price.");
  assert.equal(F.saidOf("ABC", [r[1], { ...r[1], stock: -0.1, back: null, days: null }, { ...r[1], stock: -0.1, back: null, days: null, backWhy: "price in doubt" }]), "In the 3 past market falls we can read, ABC fell more than SPY once. Of the 2 whose way back is known, it got back to its old price once so far.");
  assert.equal(F.saidOf("ABC", r.filter((q) => q.open)), null);
});
test("the first days of today's companies are dates", () => {
  assert.ok(OWN_FROM.size > 200);
  for (const [s, d] of OWN_FROM) { assert.match(s, /^[A-Z.]+$/); assert.match(d, /^20\d\d-\d\d-\d\d$/); }
});
test("the server reads the stock and SPY from the store, keeps SPY, and gives no prices away", async () => {
  const pack = (symbol: string, c: number[]) => { const n = c.length, nul = c.map(() => null); return gzipSync(Buffer.from(JSON.stringify({ v: 1, symbol, d: days.slice(0, n), o: nul, h: nul, l: nul, c, a: c, vol: c.map(() => 1e6), sf: c.map(() => 1), dv: c.map(() => 0) }))); };
  const asked: string[] = [], sql = (async (q: TemplateStringsArray, ...v: unknown[]) => { asked.push(`${q[0].includes("marketstack_bars") || q.join("").includes("marketstack_bars") ? "bars" : "eod"} ${v[0]}`); if (!q.join("").includes("marketstack_bars")) return []; const c = v[0] === "SPY" ? spyC : v[0] === "AB.C" ? beta(2) : null; return c ? [{ body: pack(String(v[0]), c), last: days[c.length - 1] }] : []; }) as unknown as Sql;
  forgetSpy();
  const r = await pastFalls(sql, "ab-c");
  assert.equal(r?.symbol, "AB.C"); assert.equal(r?.rows.length, 2); assert.ok(Math.abs((r?.rows[1].stock as number) + 0.5) < 1e-6);
  assert.equal(await pastFalls(sql, "NONE"), null);
  assert.equal(asked.filter((a) => a === "bars SPY").length, 1);
  assert.ok(!JSON.stringify(r).includes("\"c\""));
  forgetSpy();
});
