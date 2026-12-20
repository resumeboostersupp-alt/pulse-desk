import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DATASETS, judgeDataset, lateAt, OPS_TABLES, sessionLag, stateAtRead, statusSentence, type Dataset } from "./registry.ts";

const MIGRATIONS = new URL("../../../migrations/", import.meta.url);

function migrationTables(): string[] {
  const out = new Set<string>();
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql"))) {
    const text = readFileSync(new URL(f, MIGRATIONS), "utf8").replace(/--.*$/gm, "");
    for (const m of text.matchAll(/create table (?:if not exists )?([a-z_0-9]+)/gi)) out.add(m[1].toLowerCase());
  }
  return [...out].sort();
}

test("every table a migration creates is a dataset or a named bookkeeping table", () => {
  const covered = new Set([...DATASETS.flatMap((d) => d.tables), ...Object.keys(OPS_TABLES)]);
  const missing = migrationTables().filter((t) => !covered.has(t));
  assert.deepEqual(missing, [], "a new table has no registry row: add it to DATASETS (or OPS_TABLES with a reason)");
});

test("no table belongs to two rows, and every named table exists", () => {
  const all = [...DATASETS.flatMap((d) => d.tables), ...Object.keys(OPS_TABLES)];
  assert.deepEqual(all.filter((t, i) => all.indexOf(t) !== i), []);
  const real = new Set(migrationTables());
  assert.deepEqual(all.filter((t) => !real.has(t)), []);
});

test("ids are unique and every probe is a single read-only select", () => {
  const ids = DATASETS.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const d of DATASETS) {
    for (const q of [d.newest, d.coverage?.sql, ...(d.validity ?? []).map((v) => v.sql)].filter((x): x is string => !!x)) {
      assert.match(q, /^select /, `${d.id}: ${q}`);
      assert.doesNotMatch(q, /;|\b(insert|update|delete|drop|alter|truncate|grant|create)\b/i, `${d.id}: a probe must only read`);
    }
  }
});

const hours = (h: number): Dataset => ({ id: "x", name: "X", what: "", tables: [], newest: "select 1", rule: { kind: "hours", hours: h }, usedBy: "", source: "" });
const sessions = (n: number): Dataset => ({ ...hours(1), rule: { kind: "sessions", sessions: n } });
// Monday 2026-12-14, 15:00 UTC (10:00 New York): the last closed session is Friday 12-11.
const MON = Date.parse("2026-12-14T15:00:00Z");

test("an hours rule: fresh, late, then stopped past three times the limit", () => {
  const at = (h: number) => new Date(MON - h * 3600_000).toISOString();
  assert.equal(judgeDataset(hours(2), { newest: at(1) }, MON).state, "fresh");
  assert.equal(judgeDataset(hours(2), { newest: at(3) }, MON).state, "late");
  assert.equal(judgeDataset(hours(2), { newest: at(7) }, MON).state, "stopped");
  assert.match(judgeDataset(hours(36), { newest: at(120) }, MON).text, /5 days ago \(limit 36 hours\)/);
});

test("a sessions rule counts market sessions, so a weekend is not late", () => {
  assert.equal(sessionLag("2026-12-11", MON), 0, "Friday's session is the newest closed one on Monday morning");
  assert.equal(judgeDataset(sessions(1), { newest: "2026-12-11" }, MON).state, "fresh");
  assert.equal(judgeDataset(sessions(1), { newest: "2026-12-10" }, MON).state, "fresh");
  assert.equal(judgeDataset(sessions(1), { newest: "2026-12-09" }, MON).state, "late");
  assert.equal(judgeDataset(sessions(1), { newest: "2026-12-04" }, MON).state, "stopped");
  // Tuesday after a full Monday session: Monday is now owed.
  assert.equal(sessionLag("2026-12-11", Date.parse("2026-12-15T15:00:00Z")), 1);
});

test("empty, waiting, unread and validity findings", () => {
  assert.equal(judgeDataset(hours(2), { newest: null }, MON).state, "empty");
  assert.equal(judgeDataset({ ...hours(2), waiting: "a key" }, { newest: null }, MON).state, "waiting");
  assert.equal(judgeDataset(hours(2), { newest: null, error: "relation does not exist" }, MON).state, "unread");
  const j = judgeDataset(hours(2), { newest: new Date(MON).toISOString(), findings: [{ id: "a", level: "red", text: "bad rows", bad: 3 }, { id: "b", level: "amber", text: "fine", bad: 0 }] }, MON);
  assert.deepEqual(j.findings, [{ id: "a", level: "red", text: "3 bad rows" }]);
  assert.match(statusSentence([j]), /1 datasets: 1 fresh.*1 validity finding\./);
});

test("tabs13: the time a dataset turns late agrees with the judgement on each side of it", () => {
  assert.equal(lateAt({ kind: "hours", hours: 2 }, "2026-12-14T10:00:00.000Z"), "2026-12-14T12:00:00.000Z");
  assert.equal(lateAt({ kind: "none", why: "x" }, "2026-12-14T10:00:00.000Z"), null);
  assert.equal(lateAt({ kind: "hours", hours: 2 }, null), null);
  // Newest Friday 2026-12-11, one session allowed: late once Tuesday 2026-12-15's session has closed and settled.
  const due = lateAt({ kind: "sessions", sessions: 1 }, "2026-12-11");
  assert.equal(due, "2026-12-15T23:00:00.000Z");
  const t = Date.parse(due!);
  assert.equal(judgeDataset(sessions(1), { newest: "2026-12-11" }, t - 60_000).state, "fresh");
  assert.equal(judgeDataset(sessions(1), { newest: "2026-12-11" }, t + 60_000).state, "late");
  const h = Date.parse(lateAt({ kind: "hours", hours: 2 }, "2026-12-14T10:00:00.000Z")!);
  assert.equal(judgeDataset(hours(2), { newest: "2026-12-14T10:00:00.000Z" }, h - 60_000).state, "fresh");
  assert.equal(judgeDataset(hours(2), { newest: "2026-12-14T10:00:00.000Z" }, h + 60_000).state, "late");
});

test("tabs17: a row checked fresh an hour ago that has passed its limit since reads late when the page reads it", () => {
  // Checked at 11:30 with the newest row from 10:00 (fresh under a 2-hour rule); the page is read at 12:20.
  const newest = "2026-12-14T10:00:00.000Z";
  const read = Date.parse("2026-12-14T12:20:00Z");
  assert.equal(stateAtRead(hours(2), "fresh", newest, read), "late");
  assert.equal(stateAtRead(hours(2), "fresh", newest, Date.parse("2026-12-14T16:30:00Z")), "stopped");
  assert.equal(stateAtRead(hours(2), "fresh", newest, Date.parse("2026-12-14T11:50:00Z")), "fresh");
  // Never moved back, and states the check alone can know are kept.
  assert.equal(stateAtRead(hours(2), "late", "2026-12-14T12:00:00.000Z", Date.parse("2026-12-14T12:30:00Z")), "late");
  for (const s of ["waiting", "empty", "unread"] as const) assert.equal(stateAtRead(hours(2), s, newest, read), s);
  assert.equal(stateAtRead({ ...hours(2), rule: { kind: "none", why: "x" } }, "fresh", newest, read), "fresh");
  // A weekend does not make a sessions row late.
  assert.equal(stateAtRead(sessions(1), "fresh", "2026-12-11", Date.parse("2026-12-13T18:00:00Z")), "fresh");
});
