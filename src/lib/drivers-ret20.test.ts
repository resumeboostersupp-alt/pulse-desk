// tabs18 item 4: Under $10 › Drivers "20 sessions" from stored closes when neither the board nor the list gives it.
//   node --experimental-strip-types --test src/lib/drivers-ret20.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, DB_STUB } from "./test-pglite.ts";
import type { DriverInput } from "./drivers-live.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./drivers.server.ts");
const { addDays } = await import("./nyse-calendar.ts");

const days = (end: string, n: number) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));

test("21 closes give the change over 20 sessions; fewer, or a stale newest close, give none", () => {
  const d = days("2026-12-18", 21);
  const pts = d.map((day, i) => ({ day, close: i === 0 ? 10 : i === 20 ? 12.5 : 11 }));
  assert.deepEqual(S.ret20FromCloses(pts, "2026-12-20"), { v: 0.25, at: "2026-12-18" });
  assert.equal(S.ret20FromCloses(pts.slice(1), "2026-12-20"), null, "20 closes are not enough");
  assert.equal(S.ret20FromCloses(pts, "2027-01-05"), null, "newest close more than 10 days old");
  assert.equal(S.ret20FromCloses(pts.map((p, i) => (i === 0 ? { ...p, close: 0 } : p)), "2026-12-20"), null);
});

const row = (symbol: string, ret20: DriverInput["ret20"]): DriverInput =>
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
  const rows = [row("BRK.B", null), row("HAS", { v: 0.1, src: "Under $10 list", at: today }), row("NEWCO", null)];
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
  const rows = [row("AAA", null)];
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
