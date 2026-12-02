import { test } from "node:test";
import assert from "node:assert/strict";
import { beatChance, parseRevisions, type BeatResults } from "./earnings-beat.ts";
import { loadEarningsOutlook } from "./earnings-outlook.server.ts";
import { run, usable } from "../../scripts/backtest-earnings-beat.mjs";
import type { Surprise } from "./outside/earnings-calendar.ts";

const q = (fiscalQuarter: string, eps: number, consensus: number): Surprise => ({ fiscalQuarter, reported: "1/1/2026", eps, consensus, surprisePct: null });
const row = (eps: number | string, c: number | string) => ({ fiscalQtrEnd: "Sep 2026", dateReported: "10/1/2026", eps, consensusForecast: String(c), percentageSurprise: "1" });
const PASSED: BeatResults = { verdict: "PASS", used: 500, baseRate: 0.7, byK: [{ k: 0, n: 10, beat: 0.3 }, { k: 1, n: 30, beat: 0.5 }, { k: 2, n: 100, beat: 0.6 }, { k: 3, n: 360, beat: 0.8 }] };

test("usable: four quarters with both figures; a tie is not a beat", () => {
  assert.equal(usable([row(1, 1), row(1, 1), row(1, 1)]), null);
  assert.equal(usable([row(1, 1), row(1, ""), row(1, 1), row(1, 1)]), null);
  const u = usable([row(1.1, 1), row(1, 1), row(0.9, 1), row(2, 1)])!;
  assert.deepEqual(u.map((x: { beat: boolean }) => x.beat), [true, false, false, true]);
});

function sample(n: number, signal: boolean) {
  const rows: Record<string, { rows: unknown[] }> = {};
  for (let i = 0; i < n; i++) {
    // k changes every two companies so both alternating halves hold every record.
    const k = Math.floor(i / 2) % 4;
    const g = Math.floor(i / 8);
    // With a signal: k=3 companies beat 9 times in 10, k<=1 companies 3 in 10. Without: everyone 6 in 10 by a pattern unrelated to k.
    const y = signal ? (k === 3 ? g % 10 !== 0 : k <= 1 ? g % 10 < 3 : g % 2 === 0) : g % 5 < 3;
    rows[`S${String(i).padStart(4, "0")}`] = { rows: [row(y ? 1.1 : 0.9, 1), ...[0, 1, 2].map((j) => row(j < k ? 1.1 : 0.9, 1))] };
  }
  return { rows, refusal: null };
}

test("history test: a planted record passes, no record fails, too few gives no verdict", () => {
  const good = run(sample(800, true), { shuffles: 200, ranAt: "t" });
  assert.equal(good.verdict, "PASS");
  assert.ok(good.halves.every((h: { z: number }) => h.z >= 2));
  const flat = run(sample(800, false), { shuffles: 200, ranAt: "t" });
  assert.equal(flat.verdict, "NO EDGE", "the placebo can fail");
  assert.equal(flat.byK.length, 4);
  const few = run(sample(200, true), { shuffles: 10, ranAt: "t" });
  assert.equal(few.verdict, "TOO FEW");
  assert.equal(few.pass, false);
});

test("beatChance: record only after a pass; pooled for none-or-one; base rate otherwise", () => {
  const three = [q("Sep 2026", 2, 1), q("Jun 2026", 2, 1), q("Mar 2026", 2, 1), q("Dec 2025", 0, 1)];
  const a = beatChance(three, PASSED);
  assert.deepEqual([a.basis, a.k, a.chance, a.from], ["record", 3, 0.8, 360]);
  const one = beatChance([q("a", 2, 1), q("b", 0, 1), q("c", 0, 1)], PASSED);
  assert.equal(one.basis, "record");
  assert.ok(Math.abs((one.chance as number) - (0.3 * 10 + 0.5 * 30) / 40) < 1e-12);
  const failed = beatChance(three, { ...PASSED, verdict: "NO EDGE" });
  assert.deepEqual([failed.basis, failed.chance, failed.k], ["base rate", 0.7, 3]);
  assert.equal(beatChance(three.slice(0, 2), PASSED).basis, "base rate", "fewer than three reports");
  assert.equal(beatChance(three, { ...PASSED, byK: [{ k: 3, n: 5, beat: 1 }] }).basis, "base rate", "too few sample companies share the record");
});

test("parseRevisions and loadEarningsOutlook: built from fake answers; a refusal stops the read", async () => {
  const forecast = { data: { quarterlyForecast: { rows: [{ fiscalEnd: "Dec 2026", consensusEPSForecast: 4.86, noOfEstimates: 14, up: 1, down: 0 }] } } };
  assert.deepEqual(parseRevisions(forecast), { quarter: "Dec 2026", up: 1, down: 0, analysts: 14, consensus: 4.86 });
  assert.equal(parseRevisions({}), null);
  const surprise = { data: { earningsSurpriseTable: { rows: [row(2.05, 1.98), row(1.91, 1.88), row(1.9, 1.92), row(2.84, 2.65)] } } };
  const date = { data: { reportText: "X is expected to report earnings on 01/28/2027 after market close. The report will be for the fiscal Quarter ending Dec 2026. The consensus EPS forecast for the quarter is $2.67 based on 12 analysts." } };
  const asked: string[] = [];
  const ok = (async (url: string) => {
    asked.push(url);
    const body = url.includes("earnings-surprise") ? surprise : url.includes("earnings-date") ? date : forecast;
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  const now = new Date("2026-12-02T15:00:00Z");
  const v = await loadEarningsOutlook("tsta", now, ok, null, PASSED);
  assert.equal(v.status, "ok");
  assert.equal(asked.length, 3);
  assert.ok(asked.every((u) => u.startsWith("https://api.nasdaq.com/")));
  assert.deepEqual([v.chance?.k, v.chance?.basis, v.next?.date, v.revisions?.up, v.quarters.length], [2, "record", "2027-01-28", 1, 4]);
  let n = 0;
  const refuse = (async () => { n += 1; return new Response("no", { status: 403 }); }) as unknown as typeof fetch;
  const r = await loadEarningsOutlook("TSTB", now, refuse, null, PASSED);
  assert.equal(r.status, "paused");
  assert.equal(n, 1, "one refusal ends the read");
  const fund = (async () => new Response(JSON.stringify({ data: null }), { status: 200 })) as unknown as typeof fetch;
  assert.equal((await loadEarningsOutlook("SPY", now, fund, null, PASSED)).status, "none");
  assert.equal((await loadEarningsOutlook("BTC-USD", now, refuse, null, PASSED)).status, "none");
  assert.equal(n, 1, "not a company symbol: nothing is asked");
});
