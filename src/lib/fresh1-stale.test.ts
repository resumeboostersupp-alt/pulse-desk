// node --experimental-strip-types --test src/lib/fresh1-stale.test.ts
// fresh1 (owner 2026-12-21: "We must ensure no staleness"): the staleness alarm, the feed live-check's sample times,
// the kept copy a failed store read can no longer wipe, kept commodity curves, the holiday lists' "not yet published",
// and the answer line's session chip. Every clock is injected or relative to now, so the suite holds under clock-ahead.
import test from "node:test";
import assert from "node:assert/strict";
import { ALARM_CADENCES, judgeBlock, judgeTabs, staleAlarms, staleAlarmText, type AgeBook } from "./tab-freshness.ts";
import { judgeLive } from "./feed-live.ts";
import { loadFeed } from "./feed-cache.server.ts";
import { keepMissingCurves, type Curve } from "./outside/commodities.ts";
import { holidayGapNote } from "./world-exchanges.ts";
import { WORLD_HOLIDAY_LISTS } from "./world-holidays-data.ts";
import { REPO_FILES, judgeRepoFile } from "./freshness/repo-files.ts";
import { sessionDayOf } from "../components/ui/answer-line-text.ts";
import { judgeDaily } from "./health-daily.ts";
import { healthItems } from "./site-health.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// Tuesday 2026-12-15, 15:00 New York: US stocks open, so open-time counting equals wall time for the day's sources.
const NOW = Date.parse("2026-12-15T20:00:00Z");

test("the alarm: a timed source more than two cadences old, a close store two closes behind; once per source with its tabs", () => {
  const book: AgeBook = { now: NOW, at: new Map<string, number | null>([["bets:kalshi", NOW - 70 * MIN], ["bets:polymarket", NOW - 55 * MIN]]) };
  const k = judgeBlock({ label: "Kalshi list", kind: "bets", venue: "kalshi", cadence: 30 * MIN }, book);
  assert.equal(k.cadences, 2.3);
  assert.equal(k.level, "amber", "past one cadence and its half-cadence grace, not yet three and a half");
  const tabs = judgeTabs(book).tabs;
  const alarms = staleAlarms(tabs);
  assert.deepEqual(alarms.map((a) => a.id), ["bets:kalshi"], "Polymarket at 55 min (1.8 cadences) is late, not alarmed");
  assert.ok(alarms[0].tabs.includes("kalshi") && alarms[0].tabs.includes("bets") && alarms[0].tabs.includes("weather"));
  assert.match(alarms[0].text, /more than two cadences late/);
  assert.match(staleAlarmText(alarms), /^1 figure source is more than two cadences late: Kalshi list \(/);
  assert.equal(staleAlarmText([]), "No figure is more than two of its own cadences late.");
  assert.equal(ALARM_CADENCES, 2);
  // A once-per-close store: one close missed is late only; two are an alarm.
  const s = { label: "Today's board", kind: "kv" as const, key: "board-today", cadence: "session" as const };
  const one = judgeBlock(s, { now: NOW, at: new Map([["kv:board-today", Date.parse("2026-12-11T23:00:00Z")]]) });
  const two = judgeBlock(s, { now: NOW, at: new Map([["kv:board-today", Date.parse("2026-12-10T23:00:00Z")]]) });
  assert.equal(one.cadences, 1);
  assert.equal(two.cadences, 2);
  const tabOf = (b: typeof one) => [{ tab: "board" as const, level: b.level, blocks: [b], text: "" }];
  assert.equal(staleAlarms(tabOf(one)).length, 0);
  assert.equal(staleAlarms(tabOf(two)).length, 1);
});

test("the alarm never counts a closed market's hours: a futures curve over a weekend is not late", () => {
  // Sunday 2026-12-13 12:00 New York: CME shut since Friday 17:00.
  const sun = Date.parse("2026-12-13T17:00:00Z");
  const f = { label: "Curves", kind: "feed" as const, key: "feed:macro-fin-curve", market: "cme" as const };
  const b = judgeBlock(f, { now: sun, at: new Map([["feed:feed:macro-fin-curve", Date.parse("2026-12-11T21:30:00Z")]]), feedEveryMs: new Map([["feed:macro-fin-curve", 2 * HOUR]]) });
  assert.equal(b.level, "fresh");
  assert.ok((b.cadences ?? 0) < 1);
});

test("the alarm reaches the health report as one red item per source (not twice once the source is red) and the nightly check", () => {
  const alarm = { id: "bets:kalshi", label: "Kalshi list", cadences: 2.3, tabs: ["kalshi"], text: "Kalshi list: 2.3 cadences old (expected every 30 min), more than two cadences late." };
  const items = healthItems({ checks: [], tabFreshness: { lateSources: [{ id: "bets:kalshi", level: "amber", tabs: ["kalshi"], text: "late" }], alarms: [alarm] } } as never);
  const stale = items.filter((i) => i.id === "stale:bets:kalshi");
  assert.equal(stale.length, 1);
  assert.equal(stale[0].level, "red");
  const red = healthItems({ checks: [], tabFreshness: { lateSources: [{ id: "bets:kalshi", level: "red", tabs: ["kalshi"], text: "stale" }], alarms: [alarm] } } as never);
  assert.equal(red.filter((i) => i.id.startsWith("stale:")).length, 0, "the red late source already raised its issue");
  const facts = (staleness: unknown) => ({ now: NOW, collector: { lastFinishedAgeMin: 5, runs: [], started: 0, tickMs: 270_000 }, stores: {}, forward: [], sources: { watch: null, watchAgeHours: null, pauses: [], keysSet: [], keysSetBefore: null }, results: { files: [], registerIds: [], ledgerIds: [], macroTakenAt: null }, tabs: [], feeds: { board: null, optionsAt: null, stores: [] }, staleness }) as never;
  const pick = (h: ReturnType<typeof judgeDaily>) => h.items.find((i) => i.id === "stale-figures");
  assert.equal(pick(judgeDaily(facts({ alarms: [alarm], text: staleAlarmText([alarm]) })))?.level, "red");
  assert.equal(pick(judgeDaily(facts({ alarms: [], text: staleAlarmText([]) })))?.level, "green");
  assert.equal(pick(judgeDaily(facts(null)))?.level, "amber");
});

test("the feed live-check names when each late sample was taken", () => {
  const at1 = NOW - 5 * HOUR;
  const at2 = NOW - 2 * HOUR;
  const v = judgeLive({ v: 1, samples: [{ at: at1, late: ["feed:nws-alerts"] }, { at: at2, late: ["feed:nws-alerts", "feed:commod-cftc"] }, { at: NOW - HOUR, late: [] }] }, NOW, ["feed:nws-alerts", "feed:commod-cftc", "feed:x"]);
  const nws = v.below.find((f) => f.key === "feed:nws-alerts");
  assert.deepEqual(nws?.lateAt, [new Date(at1).toISOString(), new Date(at2).toISOString()]);
  assert.deepEqual(v.below.find((f) => f.key === "feed:commod-cftc")?.lateAt, [new Date(at2).toISOString()]);
});

test("a failed store read followed by a failed source read leaves the kept copy alone (it used to be replaced by an empty one)", async () => {
  const writes: unknown[] = [];
  let reads = 0;
  const sql = (async (strings: TemplateStringsArray, ...vals: unknown[]) => {
    if (strings.join("?").startsWith("select")) {
      reads++;
      throw new Error("statement timeout");
    }
    writes.push(vals[1]);
    return [];
  }) as never;
  const failing = (async () => new Response("", { status: 500 })) as typeof fetch;
  const spec = { key: "feed:x", source: "X", refreshMs: HOUR, read: async (get: (u: string) => Promise<unknown>) => (await get("https://example.org/x")) as unknown };
  const v = await loadFeed(spec, { sql, fetch: failing, now: Date.now() });
  assert.equal(reads, 1);
  assert.equal(v.data, null);
  assert.deepEqual(writes, [], "nothing saved over a row it could not read");
  // A good read is still saved after a failed store read.
  const ok = (async () => new Response(JSON.stringify({ a: 1 }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
  await loadFeed(spec, { sql, fetch: ok, now: Date.now() });
  assert.equal(writes.length, 1);
});

test("commodity curves: a market this read missed keeps its earlier curve, marked kept, while its prices are under six days old", () => {
  const now = Date.now();
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const curve = (d: string): Curve => ({ points: [{ symbol: "A", label: "Jan", price: 1, date: d }, { symbol: "B", label: "Feb", price: 1.1, date: d }], frontToNext: 0.1, frontToFar: 0.1, shape: "contango" });
  const out = keepMissingCurves({ CL: curve(day(now)) }, { CL: curve(day(now - 2 * DAY)), NG: curve(day(now - 2 * DAY)), ZC: curve(day(now - 9 * DAY)) }, now);
  assert.deepEqual(Object.keys(out).sort(), ["CL", "NG"]);
  assert.equal(out.CL.kept, undefined, "the fresh read wins");
  assert.equal(out.NG.kept, true);
  assert.deepEqual(keepMissingCurves({ CL: curve(day(now)) }, null, now), { CL: curve(day(now)) });
});

test("holidays not yet published: a day outside an exchange's list is said so, never guessed", () => {
  const ns = WORLD_HOLIDAY_LISTS.NS;
  assert.ok(ns, "Mumbai's list is kept");
  // The day after Mumbai's list ends, at noon in Mumbai.
  const after = Date.parse(`${ns.through}T06:30:00Z`) + DAY;
  const note = holidayGapNote("NS", after);
  assert.match(note ?? "", /^National Stock Exchange of India: holidays not yet published for \d{4}/);
  assert.equal(holidayGapNote("NS", Date.parse(`${ns.through}T06:30:00Z`)), null, "inside the list");
  assert.equal(holidayGapNote("L", after), null, "London's holidays are computed from its rules");
});

test("an expiring list waiting on its exchange is due, not stuck, while the builder asked within a week", () => {
  const file = REPO_FILES.find((f) => f.id === "world-holidays")!;
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const through = iso(now + 9 * DAY);
  assert.equal(judgeRepoFile(file, { file: through }, now).state, "stuck");
  const waiting = judgeRepoFile(file, { file: through, waiting: { what: "National Stock Exchange of India has not yet published its next trading holidays", checked: iso(now - DAY) } }, now);
  assert.equal(waiting.state, "due");
  assert.match(waiting.text, /has not yet published .* \(last asked \d{4}-\d{2}-\d{2}\), so the page marks those days "holidays not yet published"/);
  assert.equal(judgeRepoFile(file, { file: through, waiting: { what: "x", checked: iso(now - 20 * DAY) } }, now).state, "stuck", "the builder stopped asking: stuck as before");
});

test("an answer line naming a close carries the session chip", () => {
  assert.equal(sessionDayOf("the 2026-12-18 close"), "2026-12-18");
  assert.equal(sessionDayOf("Dec 18, 4:00 PM ET"), null);
  assert.equal(sessionDayOf(null), null);
});
