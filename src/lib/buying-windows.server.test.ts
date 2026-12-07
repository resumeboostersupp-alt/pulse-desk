// The "buying windows" collector step against an in-memory Postgres (PGLite) with every migration applied: a made-up
// board row, made-up verdicts and a made-up spark reader. Checks the forward record is written when a window opens
// (before any outcome), graded at the scheduled end against SPY, that a failed verdict opens nothing, and that a Yahoo
// refusal pauses the step for the day. No network.
//
//   node --experimental-strip-types --test src/lib/buying-windows.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { collectBuyingWindows, loadBuyingWindows, REFUSAL_KEY, CLOSES_KEY, type WindowsDeps } from "./buying-windows.server.ts";
import { FORWARD_KIND, TIER_RULE, type Series } from "./buying-windows.ts";
import { addDays, isSession } from "./nyse-calendar.ts";
import type { RegisterEntry } from "./test-ledger.ts";

const REGISTER: RegisterEntry[] = [{ id: "2026-12-05-options-lean-history" }, { id: "2026-12-02-cheap-stock-jump" }];
const PASS: Record<string, { verdict: string; parts?: { passed: string[] } | null }> = {
  "2026-12-05-options-lean-history": { verdict: "passed in part", parts: { passed: ["Leans calls most (top fifth), next 20 sessions"] } },
  "2026-12-05-breakout-rules-history": { verdict: "passed in part", parts: { passed: ["stocks: highTightFlag", "futures: trendTemplate"] } },
  "2026-12-02-cheap-stock-jump": { verdict: "passed in part", parts: { passed: ["A on history", "B on history"] } },
  "2026-12-02-rule-sweep": { verdict: "passed", parts: null },
};

/** Sessions from 2026-03-02 up to `to`, closes rising by `step` a session (the same close for a day whatever `to` is). */
function closes(to: string, _n: number, start: number, step: number): Series {
  const days: string[] = [];
  for (let d = "2026-03-02"; d <= to; d = addDays(d, 1)) if (isSession(d)) days.push(d);
  return { days, closes: days.map((_, i) => +(start * (1 + step) ** i).toFixed(4)) };
}

function deps(verdicts = PASS, opts: { refuse?: boolean; to?: string; calls?: string[][] } = {}): WindowsDeps {
  return {
    register: async () => REGISTER,
    verdict: async (id) => verdicts[id] ?? { verdict: "not yet run", parts: null },
    sectors: async () => new Map([["AAA", "Technology"], ["PNY", "Health Care"]]),
    spark: async (symbols) => {
      opts.calls?.push(symbols);
      if (opts.refuse) throw Object.assign(new Error("refused"), { status: 429 });
      const to = opts.to ?? "2026-12-07";
      return new Map(symbols.map((s) => [s, s === "SPY" ? closes(to, 200, 600, 0.001) : s === "PNY" ? closes(to, 200, 4, 0.002) : closes(to, 200, 100, 0.002)]));
    },
  };
}

const board = (at: string) => ({
  at,
  day: at.slice(0, 10),
  signals: [
    { id: "options-calls-top-fifth", name: "Options", asOf: "2026-12-07", firings: [{ symbol: "AAA", name: "Alpha", kind: "stock", detail: "" }] },
    { id: "cheap-arm-a", name: "Cheap A", asOf: "2026-12-07", firings: [{ symbol: "PNY", name: "Penny", kind: "stock", detail: "" }] },
  ],
  dropped: [],
});

async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

const AFTER_CLOSE_1207 = Date.parse("2026-12-07T22:00:00Z");

test("opens windows from the board, writes the forward record before any outcome, and grades at the scheduled end", async () => {
  const sql = await migratedDb();
  assert.equal(await collectBuyingWindows(sql, { now: AFTER_CLOSE_1207, deps: deps() }), "buying windows wait for the board");
  await kvPut(sql, "board-today", board("2026-12-07T21:50:00Z"));
  const calls: string[][] = [];
  const note = await collectBuyingWindows(sql, { now: AFTER_CLOSE_1207, deps: deps(PASS, { calls }) });
  // Tier rule v2: heavy call buying passed before costs but failed its own 0.5% after-cost check, so AAA opens nothing.
  assert.match(note, /^buying windows: 1 open, 1 opened, 0 closed, 0 graded/);
  const store = await loadBuyingWindows(sql);
  assert.ok(store);
  assert.equal(store.day, "2026-12-07");
  assert.deepEqual(store.legs.map((l) => [l.symbol, l.signalId, l.opened, l.endsOn]).sort(), [["PNY", "cheap-arm-a", "2026-12-07", "2027-01-06"]]);
  assert.ok(store.evidence["options-calls-top-fifth"].plain.startsWith("In "));
  assert.equal(store.evidence["options-calls-top-fifth"].afterCost, "failed");
  assert.match(store.signals.find((s) => s.id === "options-calls-top-fifth")?.why ?? "", /after a 0\.5% trading cost/);
  assert.ok(store.context.some((c) => c.registerId === "2026-12-05-options-lean-history" && /did not pass after a 0\.5% cost/.test(c.verdict)));
  assert.equal(store.tierRule, TIER_RULE);
  assert.equal(store.tiersId, "2026-12-07-buying-windows-tiers-forward");
  assert.ok((store.changes ?? []).length >= 3);
  assert.equal(store.tally.status, "filling in");
  assert.deepEqual(store.record?.tiers.map((c) => [c.opened, c.graded, c.status]), [[0, 0, "filling in"], [1, 0, "filling in"]]);
  const rows = await sql<{ subject: string; slot: string; quoted: number; graded_at: string | null; detail: { spyAnchor: number; baseR: number; endsOn: string; tierRule: string; tier: number; baseUp: number } }>`select subject, slot, quoted, graded_at::text, detail from estimates where kind = ${FORWARD_KIND} order by subject`;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].slot, "2026-12-07|cheap-arm-a");
  assert.equal(rows[0].graded_at, null, "written before any outcome");
  assert.ok(rows[0].detail.spyAnchor > 0 && Math.abs(rows[0].detail.baseR - (1.002 ** 20 - 1)) < 1e-3);
  // v2 fields written at opening, before any outcome: the rule, the tier and the base rate of rising above the cost.
  assert.equal(rows[0].detail.tierRule, "v2");
  assert.equal(rows[0].detail.tier, 2);
  assert.equal(rows[0].detail.baseUp, 1, "a series rising 0.2% a session rose more than 0.5% over every 20-session stretch");

  // A second run the same day with the same board asks nobody and changes nothing.
  assert.equal(await collectBuyingWindows(sql, { now: AFTER_CLOSE_1207 + 60_000, deps: deps(PASS, { calls }) }), "buying windows up to date");
  assert.equal(calls.length, 1, "one batch of closes for the session");
  // A row stored under the first tier rule is re-worked at once (no new read: the closes are kept).
  await kvPut(sql, "buying-windows", { ...(await loadBuyingWindows(sql)), tierRule: undefined });
  assert.match(await collectBuyingWindows(sql, { now: AFTER_CLOSE_1207 + 120_000, deps: deps(PASS, { calls }) }), /^buying windows: 1 open, 0 opened/);
  assert.equal((await loadBuyingWindows(sql))?.tierRule, TIER_RULE);
  assert.equal(calls.length, 1);

  // After the end: graded against SPY over the same sessions. (The cheap window ran past its zone long before; it is
  // still graded at its scheduled end, as the register says.)
  const later = Date.parse("2027-01-08T22:00:00Z");
  await kvPut(sql, "board-today", { ...board("2027-01-08T21:50:00Z"), signals: [] });
  await collectBuyingWindows(sql, { now: later, deps: deps(PASS, { to: "2027-01-08" }) });
  const graded = await sql<{ subject: string; hit: boolean | null; outcome: { r: number; spyR: number } }>`select subject, hit, outcome from estimates where kind = ${FORWARD_KIND} and graded_at is not null order by subject`;
  assert.equal(graded.length, 1);
  assert.ok(graded.every((g) => g.hit === true && g.outcome.r > g.outcome.spyR));
  const after = await loadBuyingWindows(sql);
  assert.equal(after?.tally.graded, 1);
  const t2 = after?.record?.tiers[1];
  assert.equal(t2?.graded, 1);
  assert.equal(t2?.hit, 1);
  assert.equal(t2?.base, 1);
  assert.equal(t2?.status, "too few to tell");
  assert.deepEqual(after?.history?.map((h) => [h.symbol, h.signalId, h.graded, h.r != null && h.r > 0]), [["PNY", "cheap-arm-a", true, true]]);
  assert.equal(after?.tally.status, "too few to tell");
  assert.ok(after?.legs.every((l) => l.closedOn), "every window has closed");
});

test("a failed verdict opens nothing, and the page row says why", async () => {
  const sql = await migratedDb();
  await kvPut(sql, "board-today", board("2026-12-07T21:50:00Z"));
  const failed = Object.fromEntries(Object.keys(PASS).map((k) => [k, { verdict: "did not pass", parts: null }]));
  const note = await collectBuyingWindows(sql, { now: AFTER_CLOSE_1207, deps: deps(failed) });
  assert.match(note, /0 open, 0 opened/);
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${FORWARD_KIND}`;
  assert.equal(n, 0);
  const store = await loadBuyingWindows(sql);
  assert.ok(store?.signals.every((s) => !s.on));
  assert.match(store?.signals.find((s) => s.id === "cheap-arm-a")?.why ?? "", /did not pass/);
  assert.match(store?.signals.find((s) => s.id === "options-calls-top-fifth")?.why ?? "", /after a 0\.5% trading cost/);
});

test("a Yahoo refusal is written, honoured for the day, and never retried on another host", async () => {
  const sql = await migratedDb();
  await kvPut(sql, "board-today", board("2026-12-07T21:50:00Z"));
  const calls: string[][] = [];
  const note = await collectBuyingWindows(sql, { now: AFTER_CLOSE_1207, deps: deps(PASS, { refuse: true, calls }) });
  assert.match(note, /closes paused/);
  const [ref] = await sql<{ value: { status: number; host: string } }>`select value from kv where key = ${REFUSAL_KEY}`;
  assert.equal(ref.value.status, 429);
  assert.equal(ref.value.host, "query1.finance.yahoo.com");
  assert.equal(calls.length, 1, "stopped at the first refusal");
  await kvPut(sql, "board-today", board("2026-12-07T22:10:00Z"));
  await collectBuyingWindows(sql, { now: AFTER_CLOSE_1207 + 3600_000, deps: deps(PASS, { calls }) });
  assert.equal(calls.length, 1, "not asked again within the day");
  const store = await loadBuyingWindows(sql);
  assert.ok(store?.notes.some((n) => /refusal is on record/.test(n)));
  const [kept] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${CLOSES_KEY}`;
  assert.equal(kept.n, 1);
});

test("the stage seam: a supplied Accumulation stage with a passed test opens a window without a board signal", async () => {
  const sql = await migratedDb();
  await kvPut(sql, "board-today", { at: "2026-12-07T21:50:00Z", signals: [], dropped: [] });
  const stages: WindowsDeps["stages"] = async () => [
    { symbol: "AAA", name: "Alpha", kind: "stock", sector: "Technology", stage: "Accumulation", since: "2026-12-03", registerId: "2026-12-08-stage-history", verdict: "passed", partPassed: true, effect: 0.01, against: "the same-day average stock", n: 500, strength: 2.2, horizonSessions: 10, period: "2021 to 2026" },
    { symbol: "PNY", name: "Penny", kind: "stock", sector: null, stage: "Ignition", since: "2026-12-03", registerId: "2026-12-08-stage-history", verdict: "passed", partPassed: true, effect: 0.02, against: "x", n: 500, strength: 3, horizonSessions: 10, period: "x" },
  ];
  const note = await collectBuyingWindows(sql, { now: AFTER_CLOSE_1207, deps: { ...deps(), stages } });
  assert.match(note, /1 open, 1 opened/);
  const store = await loadBuyingWindows(sql);
  assert.deepEqual(store?.legs.map((l) => [l.symbol, l.signalId, l.conditionSince]), [["AAA", "stage:Accumulation", "2026-12-03"]]);
  assert.equal(store?.signals.find((s) => s.id === "stage:Pre-breakout")?.why, "No stage evidence is supplied yet (the lifecycle stages are not built).");
});
