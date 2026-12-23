// The drivers forward record's arithmetic: which rows are written down, when a day falls due, and how a day is graded
// against the base rate and momentum. No network, no database.
//
//   node --experimental-strip-types --test src/lib/drivers.server.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB } from "./test-pglite.ts";
import type { FrozenFit } from "./drivers.ts";
import type { DriverInput } from "./drivers-live.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./drivers.server.ts");

const fit: FrozenFit = { beta: [0, 0], mean: [0], sd: [1], month: "2026-10", n: 10 };
// A 21-feature fit with every coefficient 0 gives exactly the intercept.
const flat = (b0: number): FrozenFit => ({ beta: [b0, ...Array(21).fill(0)], mean: Array(21).fill(0), sd: Array(21).fill(1), month: "2026-10", n: 10 });

const row = (symbol: string, at: string, kind: DriverInput["kind"] = "equity"): DriverInput =>
  ({
    symbol, name: symbol, kind, lists: ["explosive"], sector: null,
    price: { v: 10, src: "x", at }, chg: { v: 0.01, src: "x", at }, ret20: { v: 0.05, src: "x", at },
    fromHigh: null, rvol: null, above20: null, rvol2in5: null, up5: null, gap: null, dollarVol: null, highTightFlag: null,
    squeeze: null, options: null, media: null, health: null, analyst: null, supply: null, halts: null, sectorRel5: null, catalysts: [], today: at,
  }) as DriverInput;

test("the record keeps charted stocks of the day only, with each model's chance", () => {
  const view = { list: "explosive", rows: [row("AAA", "2026-12-07"), row("OLD", "2026-12-04"), row("BTC-USD", "2026-12-07", "coin")], ranks: {} } as unknown as Parameters<typeof S.recordFrom>[0];
  const rec = S.recordFrom(view, { fit: flat(0), mom: { ...fit, beta: [0, 0] }, base: 0.5 }, "2026-12-07");
  assert.deepEqual(rec.rows.map((r) => r.s), ["AAA"]);
  assert.equal(rec.rows[0].p, 0.5);
  assert.equal(rec.rows[0].m, 0.5);
  assert.equal(rec.registerId, "2026-12-07-drivers-ensemble-forward");
});

test("a day falls due after five sessions and the close of the sixth", () => {
  assert.equal(S.dueAt("2026-12-07"), "2026-12-15T21:00:00.000Z");
});

test("grading: Brier gain against the base rate and momentum, only where five closes exist", () => {
  const rec = { version: "v", registerId: "r", day: "2026-12-07", b: 0.5, fitMonth: null, rows: [{ s: "UP", close: 10, p: 0.8, m: 0.5, filled: [] }, { s: "DOWN", close: 10, p: 0.8, m: 0.5, filled: [] }, { s: "SHORT", close: 10, p: 0.8, m: 0.5, filled: [] }] };
  const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"];
  const closes = new Map([
    ["UP", { days, closes: [10, 10, 10, 10, 10, 11] }],
    ["DOWN", { days, closes: [10, 10, 10, 10, 10, 9] }],
    ["SHORT", { days: days.slice(0, 3), closes: [10, 10, 10] }],
  ]);
  const g = S.gradeRecord(rec, closes);
  assert.equal(g.n, 2);
  assert.deepEqual(g.ys, [1, 0]);
  // UP: (0.5-1)^2 - (0.8-1)^2 = 0.21; DOWN: 0.25 - 0.64 = -0.39; mean -0.09.
  assert.ok(Math.abs((g.gainBase ?? 0) + 0.09) < 1e-12);
  assert.ok(Math.abs((g.gainMom ?? 0) + 0.09) < 1e-12);
  assert.equal(S.gradeRecord({ ...rec, rows: [] }, closes).gainBase, null);
});

// tabs18 item 4: Under $10 › Drivers "20 sessions" from stored closes when neither the board nor the list gives it.
const { addDays } = await import("./nyse-calendar.ts");
const { readFileSync } = await import("node:fs");

const days = (end: string, n: number) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));

test("21 closes give the change over 20 sessions; fewer, or a stale newest close, give none", () => {
  const d = days("2026-12-18", 21);
  const pts = d.map((day, i) => ({ day, close: i === 0 ? 10 : i === 20 ? 12.5 : 11 }));
  assert.deepEqual(S.ret20FromCloses(pts, "2026-12-20"), { v: 0.25, at: "2026-12-18" });
  assert.equal(S.ret20FromCloses(pts.slice(1), "2026-12-20"), null, "20 closes are not enough");
  assert.equal(S.ret20FromCloses(pts, "2027-01-05"), null, "newest close more than 10 days old");
  assert.equal(S.ret20FromCloses(pts.map((p, i) => (i === 0 ? { ...p, close: 0 } : p)), "2026-12-20"), null);
});

const u10row = (symbol: string, ret20: DriverInput["ret20"]): DriverInput =>
  ({ symbol, name: symbol, kind: "equity", lists: ["under10"], ret20 }) as unknown as DriverInput;

test("only rows without a change are filled, from closes_daily first, keyed by the scan's spelling", async () => {
  const today = "2026-12-20";
  const d = days("2026-12-18", 25);
  const asked: string[] = [];
  const sql = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
    const q = strings.join("?");
    asked.push(q);
    const syms = vals[0] as string[];
    if (/from closes_daily/.test(q)) return Promise.resolve(syms.includes("BRK-B") ? [{ symbol: "BRK-B", d, c: d.map((_, i) => (i === 24 ? 22 : 20)) }] : []);
    if (/from screen_days_adj/.test(q)) return Promise.resolve([{ symbol: "NEWCO", d: d.slice(-5), c: [1, 1, 1, 1, 1] }, { symbol: "BRK-B", d, c: d.map(() => 999) }]);
    return Promise.resolve([]);
  }) as unknown as Parameters<typeof S.fillStoredRet20>[0];
  const rows = [u10row("BRK.B", null), u10row("HAS", { v: 0.1, src: "Under $10 list", at: today }), u10row("NEWCO", null)];
  const notes: string[] = [];
  const n = await S.fillStoredRet20(sql, rows, today, notes);
  assert.equal(n, 1);
  assert.ok(Math.abs((rows[0].ret20?.v ?? 0) - 0.1) < 1e-9, "closes_daily wins over screen_days_adj on a shared day");
  assert.equal(rows[0].ret20?.src, S.STORED_RET20_SRC);
  assert.equal(rows[0].ret20?.at, "2026-12-18");
  assert.equal(rows[1].ret20?.v, 0.1, "a list value stays");
  assert.equal(rows[2].ret20, null, "five closes: still empty");
  assert.deepEqual(notes, []);
});

test("a failed read leaves the rows as they were and says so in the notes", async () => {
  const sql = (() => Promise.reject(new Error("relation missing"))) as unknown as Parameters<typeof S.fillStoredRet20>[0];
  const rows = [u10row("AAA", null)];
  const notes: string[] = [];
  assert.equal(await S.fillStoredRet20(sql, rows, "2026-12-20", notes), 0);
  assert.equal(rows[0].ret20, null);
  assert.match(notes[0], /Stored closes/);
});

test("the Under $10 list is filled, the Explosive list (the forward record's input) is not", () => {
  const src = readFileSync(new URL("./drivers.server.ts", import.meta.url), "utf8");
  const under = src.indexOf('rows = [...syms].sort().map((s) => inputFor(s, c, ["under10"]));');
  assert.ok(under > 0);
  assert.equal(src.indexOf("await fillStoredRet20(sql, rows, c.today, c.notes);"), src.indexOf("\n", under) + 5);
  assert.equal(src.split("fillStoredRet20(sql, rows").length, 2, "called once, on the Under $10 branch only");
});
