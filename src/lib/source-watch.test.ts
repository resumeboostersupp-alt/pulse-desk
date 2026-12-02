import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeSources, newestTime, PAUSE_KEYS, readPauses, updateHistory, type SourceHistory } from "./source-watch.ts";
import type { ConnReport, ConnState } from "./connections.ts";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const report = (states: Record<string, ConnState>, at: string): ConnReport => ({
  at, fresh: true, counts: { total: 0, ok: 0, down: 0, refusing: 0, needsKey: 0, coolingOff: 0, notProbed: 0 }, keyed: [],
  results: Object.entries(states).map(([id, state]) => ({ id, name: `Source ${id}`, host: `${id}.example`, file: "x.ts", needsKey: null, keySet: null, state, ok: state === "ok", status: null, ms: null, at, note: "" })),
});

test("history: 'since' holds while a source stays in trouble, resets when it recovers, and lastOk is remembered", () => {
  let h: SourceHistory = updateHistory({}, report({ a: "ok", b: "down" }, ago(30)));
  h = updateHistory(h, report({ a: "down", b: "refusing" }, ago(20)));
  assert.equal(h.a.since, ago(20));
  assert.equal(h.a.lastOk, ago(30));
  assert.equal(h.b.since, ago(30), "down then refusing is one stretch of trouble");
  assert.equal(h.b.lastOk, null);
  h = updateHistory(h, report({ a: "down", b: "ok" }, ago(1)));
  assert.equal(h.a.since, ago(20));
  assert.equal(h.b.since, ago(1));
});

test("judge: a day of trouble is an alarm, less is only watched, a missing key never alarms", () => {
  const h: SourceHistory = {
    old: { name: "Old", state: "down", since: ago(30), lastOk: ago(31) },
    fresh: { name: "Fresh", state: "refusing", since: ago(3), lastOk: null },
    key: { name: "Keyed", state: "needs key", since: ago(900), lastOk: null },
    fine: { name: "Fine", state: "ok", since: ago(900), lastOk: ago(0) },
    quiet: { name: "Quiet", state: "not probed", since: ago(900), lastOk: null },
  };
  const v = judgeSources(h, [], NOW);
  assert.equal(v.ok, false);
  assert.deepEqual(v.alarms.map((a) => a.id), ["old"]);
  assert.match(v.alarms[0].text, /has not answered for 30 hours\. It last answered 2026-12-02 05:00 UTC/);
  assert.deepEqual(v.watch.map((a) => a.id).sort(), ["fresh", "key"]);
  assert.deepEqual(v.counts, { total: 5, ok: 1, trouble: 2, needsKey: 1, notProbed: 1 });
  assert.equal(judgeSources({ fine: h.fine, key: h.key }, [], NOW).ok, true);
});

test("pauses: a day-rule record expires by itself; a manual one alarms after a day and is lifted after a week", () => {
  const rows = [
    { key: "picks-refusal", value: { status: 429, at: ago(2) }, at: null },
    { key: "model-portfolio-refusal", value: { status: 429, at: ago(40) }, at: null },
    { key: "short-interest-pause", value: { status: 403, at: ago(50) }, at: null },
    { key: "analyst-insider-refusal", value: { host: "api.nasdaq.com", status: 403, at: ago(8 * 24) }, at: null },
    { key: "cheap-growth-refusal", value: {}, at: ago(1) },
    { key: "something-else", value: { at: ago(1) }, at: null },
  ];
  const p = readPauses(rows, NOW);
  assert.deepEqual(p.map((x) => [x.key, x.active, x.retry]), [["picks-refusal", true, false], ["model-portfolio-refusal", false, false], ["short-interest-pause", true, false], ["analyst-insider-refusal", true, true]]);
  const v = judgeSources({}, p.filter((x) => !x.retry), NOW, ["lifted one"]);
  assert.deepEqual(v.alarms.map((a) => a.id), ["short-interest-pause"]);
  assert.deepEqual(v.watch.map((a) => a.id), ["picks-refusal"]);
  assert.deepEqual(v.lifted, ["lifted one"]);
  assert.ok(Object.keys(PAUSE_KEYS).length >= 10);
});

test("newestTime: finds the newest time in nested records, ignores other numbers", () => {
  assert.equal(newestTime({ "api.nasdaq.com": { status: 403, at: ago(5) }, other: { at: ago(2) } }), NOW - 2 * 3600_000);
  assert.equal(newestTime({ until: NOW + 1000, status: 429 }), NOW + 1000);
  assert.equal(newestTime({ status: 403, n: 12 }), null);
});

test("stored: a reader that has stored nothing new past its limit is an alarm; nothing yet is only watched", () => {
  const v = judgeSources({}, [], NOW, [], [{ id: "halts", name: "Halts", hours: 130, limitHours: 100 }, { id: "si", name: "Short interest", hours: 30, limitHours: 480 }, { id: "new", name: "New", hours: null, limitHours: 100 }]);
  assert.deepEqual(v.alarms.map((a) => a.id), ["stored-halts"]);
  assert.match(v.alarms[0].text, /nothing new has been stored for 5 days \(it should be no more than 4 days\)/);
  assert.deepEqual(v.watch.map((a) => a.id), ["stored-new"]);
});
