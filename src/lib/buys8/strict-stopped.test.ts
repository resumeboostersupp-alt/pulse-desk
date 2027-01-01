// buys8: the strict BUY's lists with stopped companies graded (2026-12-28-buys8-strict-buy-stopped-forward), and the
// counts of stopped names a record held. Made-up stores, no outside host.
//   node --experimental-strip-types --test src/lib/buys8/strict-stopped.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STRICT_KIND, strictLook, type StrictDetail } from "../buys1/strict.ts";
import type { Window } from "../buys7/accel.ts";
import { designOf } from "../bp7/sequential.ts";
import { costOf } from "../learn/wl-model.ts";
import { nextSession } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { migratedDb } from "../test-pglite.ts";
import { writePacks } from "../screener-every.server.ts";
import * as T from "./strict-stopped.ts";
import { countStopped, RECORDS } from "./records.ts";

const DAY = "2027-01-04", H = sessionAfter(DAY, 20);
const days = (n: number): string[] => { const out = [DAY]; while (out.length <= n) out.push(nextSession(out.at(-1)!)); return out; };
const D = (names: string[], base: string[]): StrictDetail => ({ registerId: "x", version: "strict-v1", day: DAY, marketUp: true, names: names.map((s) => [s, 100]), base: base.map((s) => [s, 100]), strong: 0, easy: 0, unread: 0 });
const W = (closes: Array<[string, number]>, laterThan: string | null = null): Window => ({ closes, adjusted: false, laterThan, splits: [] });

test("the register entry, the ledger row and the code name the same frozen design", () => {
  const e = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries.find((x: { id: string }) => x.id === T.TWIN_ID);
  const d = designOf(e);
  assert.ok(readFileSync(new URL("../test-ledger.ts", import.meta.url), "utf8").split(T.TWIN_ID).length > 2);
  assert.equal(d.checkpoints[0].date, "2028-01-31");
  assert.ok(String(e.outcome).includes(T.TWIN_KIND));
});

test("a stopped company is graded at its last close; at zero it is printed beside; a session without a name is graded", () => {
  const d = D(["LIVE", "BUST"], ["LIVE"]);
  const w = new Map([["LIVE", W([[DAY, 100], [H, 110]], H)], ["BUST", W([[DAY, 100], [sessionAfter(DAY, 3), 60]], sessionAfter(DAY, 3))]]);
  const o = T.gradeTwin(d, H, w, [100, 102])!;
  const c = costOf(100);
  assert.ok(Math.abs(o.rule.mean! - ((0.1 - 0.4) / 2 - 0.02 - c)) < 1e-12);
  assert.ok(Math.abs(o.rule.meanStoppedAtZero! - ((0.1 - 1) / 2 - 0.02 - c)) < 1e-12);
  assert.deepEqual([o.rule.n, o.rule.counts.stopped, o.rule.counts["at H"], o.unlabelled], [2, 1, 1, 0]);
  assert.equal(T.gradeTwin(d, H, w, [100, null]), null);
  assert.equal(T.gradeTwin(D([], ["LIVE"]), H, w, [100, 102])!.rule.mean, null);
  assert.equal(strictLook([o], () => 0).rows, 0, "the strict record's own block reading takes it");
  assert.equal(T.twinWaits(T.twinShare(d, H, w), 2), true);
  assert.equal(T.twinWaits(T.twinShare(d, H, w), 3), false);
});

test("in the store: the strict record's rows stay untouched, the kept closes stand in for a reused ticker, each session once", async () => {
  const { gradeTwins, twinCard } = await import("./strict-stopped.server.ts");
  const sql = await migratedDb();
  const ds = days(20);
  for (const [i, d] of ds.entries()) await sql`insert into closes_daily (symbol, day, close, adj_factor) values ('SPY', ${d}::date, ${100 + i * 0.1}, 1)`;
  await writePacks(sql, [
    { symbol: "LIVE", pack: { d: ds, c: ds.map(() => 100), v: ds.map(() => 1) } as never, longRead: null, reseed: false },
    // The ticker now belongs to another company: its own past sits under it.
    { symbol: "BUST", pack: { d: ds, c: ds.map(() => 900), v: ds.map(() => 1) } as never, longRead: null, reseed: false },
  ]);
  const mine = { d: ds.slice(0, 4), c: [100, 90, 70, 50], v: [1, 1, 1, 1], basis: "as stored", store: "pack" };
  await sql`insert into stopped_listings (symbol, left_on, page_symbol, name, kind, last_day, last_close, closes) values ('BUST', ${ds[4]}::date, 'BUST', 'Bust Inc.', 's', ${ds[3]}::date, 50, ${JSON.stringify(mine)}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, graded_at, detail) values (${STRICT_KIND}, 'stocks', ${DAY}, now(), now(), ${JSON.stringify(D(["LIVE", "BUST"], ["LIVE"]))}::jsonb)`;
  const before = JSON.stringify(await sql`select * from estimates where kind = ${STRICT_KIND}`);
  const o = { stored: sessionAfter(H, 3), until: Date.now() + 30_000 };
  assert.deepEqual(await gradeTwins(sql, { ...o, stored: ds[10] }), { graded: 0, waiting: 1 });
  assert.deepEqual(await gradeTwins(sql, o), { graded: 1, waiting: 0 });
  assert.deepEqual(await gradeTwins(sql, o), { graded: 0, waiting: 0 });
  assert.equal(JSON.stringify(await sql`select * from estimates where kind = ${STRICT_KIND}`), before);
  const [r] = await sql<{ outcome: T.TwinOutcome }>`select outcome from estimates where kind = ${T.TWIN_KIND}`;
  assert.ok(Math.abs(r.outcome.rule.mean! - (-0.25 - 0.02 - costOf(100))) < 1e-9);
  const card = await twinCard(sql);
  assert.deepEqual([card.graded, card.stopped, card.stoppedInBase], [1, 1, 0]);
  assert.doesNotMatch(JSON.stringify(card), /mean|spy|hits/, "no return before a look");
});

test("shut without warning on the planned last day: the next real session, for the names and SPY alike; once", async () => {
  const { gradeTwins } = await import("./strict-stopped.server.ts");
  const run = async (shut: string[], closed: ReadonlySet<string> | undefined, stored: string) => {
    const sql = await migratedDb(), ds = Array.from({ length: 25 }, (_, i) => (i ? sessionAfter(DAY, i) : DAY)).filter((d) => !shut.includes(d));
    for (const [i, d] of ds.entries()) await sql`insert into closes_daily (symbol, day, close, adj_factor) values ('SPY', ${d}::date, ${100 + i * 0.1}, 1)`;
    await writePacks(sql, [{ symbol: "LIVE", pack: { d: ds, c: ds.map((_, i) => 100 + i), v: ds.map(() => 1) } as never, longRead: null, reseed: false }]);
    await sql`insert into estimates (kind, subject, slot, due_at, graded_at, detail) values (${STRICT_KIND}, 'stocks', ${DAY}, now(), now(), ${JSON.stringify(D(["LIVE"], ["LIVE"]))}::jsonb)`;
    const o = { stored, until: Date.now() + 600_000, closed }, g = await gradeTwins(sql, o), again = await gradeTwins(sql, o);
    return { g, again, o: (await sql<{ outcome: T.TwinOutcome }>`select outcome from estimates where kind = ${T.TWIN_KIND}`)[0]?.outcome ?? null };
  };
  const late = sessionAfter(H, 4), next = sessionAfter(H, 1), plain = await run([], undefined, late);
  assert.deepEqual([plain.g, plain.o.horizonDay], [{ graded: 1, waiting: 0 }, H]);
  for (const closed of [new Set<string>(), new Set([sessionAfter(DAY, 9)]), new Set([next])]) assert.deepEqual((await run([], closed, late)).o, plain.o, "a closed day that is not the last one changes nothing");
  assert.deepEqual([(await run([H], new Set(), late)).g, (await run([H], new Set([H]), H)).g], [{ graded: 0, waiting: 1, shut: [H] }, { graded: 0, waiting: 1 }], "not on the list, it waits and names the day; on it, it waits for the next one's prices");
  const moved = await run([H], new Set([H]), late);
  assert.deepEqual([moved.g, moved.again, moved.o.horizonDay, moved.o.rule.counts["at H"]], [{ graded: 1, waiting: 0 }, { graded: 0, waiting: 0 }, next, 1]);
  assert.ok(Math.abs(moved.o.rule.mean! - (0.2 - 0.02 - costOf(100))) < 1e-9 && Math.abs(moved.o.spy - 0.02) < 1e-9, "20 real sessions for both");
});

test("a record's stopped names are counted, with no return; one that left before the list or after the horizon is not", async () => {
  const stopped = [{ page: "BUST", leftOn: "2027-01-08", lastDay: "2027-01-07" }];
  const at = (day: string, kind = "signals1-day") => ({ kind, day, symbol: "BUST" });
  const count = (n: Parameters<typeof countStopped>[0]) => countStopped(n, stopped, sessionAfter, "2027-06-01").find((x) => x.kind === "signals1-day")!;
  assert.deepEqual([count([at(DAY)]).named, count([at(DAY)]).noPrice, count([at(DAY)]).companies], [1, 1, ["BUST"]]);
  assert.equal(count([at("2027-01-08"), at("2026-11-02")]).named, 0);
  assert.equal(new Set(RECORDS.map((x) => x.kind)).size, RECORDS.length);
  const { stoppedCheck } = await import("./check.server.ts");
  const sql = await migratedDb();
  assert.equal(((await stoppedCheck(sql, Date.now() + 9e4)) as { ok: boolean }).ok, true, "an empty store answers");
  await sql`insert into closes_daily (symbol, day, close, adj_factor) values ('SPY', '2027-06-01', 1, 1)`;
  await sql`insert into stopped_listings (symbol, left_on, page_symbol, name, kind, last_day, last_close, ending) values ('BU.B', '2027-01-08', 'BU-B', 'Bust Inc.', 's', '2027-01-07', 5, 'bankrupt')`;
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ('signals1-day', 'stocks', ${DAY}, '2027-01-04T22:00:00Z', now(), '{"rows":[["BU-B",5],["BU-BX",1]]}'::jsonb), ('m5-vol', 'BU.B', ${DAY}, '2027-01-04T22:00:00Z', now(), '{}'::jsonb)`;
  const got = (await stoppedCheck(sql, Date.now() + 9e4)) as { records: Array<{ kind: string; named: number; noPrice: number }>; why: { endings: Record<string, number>; badShare: number | null } };
  assert.deepEqual(got.records.map((x) => [x.kind, x.named, x.noPrice]).sort(), [["m5-vol", 1, 1], ["signals1-day", 1, 1]]);
  assert.deepEqual([got.why.endings.bankrupt, got.why.badShare], [1, null]);
});
