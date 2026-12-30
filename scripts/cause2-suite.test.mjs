// cause2's TypeScript tests (2026-12-30), run from the scripts/**/*.test.mjs part of package.json's "test" script so its long
// line is not edited by several rounds at once. Each file runs in its own node --test child with the same NODE_OPTIONS (so
// scripts/clock-ahead.mjs applies to it too) plus scripts/no-real-fetch.mjs, so no request can leave the machine.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/cause/minute.test.ts", "src/lib/cause/minutes.server.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });

for (const file of SUITE) {
  test(`cause2 suite: ${file}`, () => {
    const r = run(process.execPath, ["--experimental-strip-types", "--test", file]);
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("made-up minutes: both programs find the known start and give the same numbers, and a changed number is caught", async () => {
  const M = await import("./cause2-made.mjs"), { at, COLS, NONE } = await import("../src/lib/cause/minute.ts"), m = M.made(3, 160), n = M.numbersFor(m), dir = mkdtempSync(join(tmpdir(), "cause2-"));
  let steps = 0;
  m.days.forEach((d, i) => { if (d.truth.kind === "none") assert.equal(n[i][at.lastStart], NONE); if (d.truth.kind === "step" && d.truth.busy >= 0.8 && n[i][0] === 0) { steps++; assert.ok(Math.abs(n[i][at.lastStart] - d.truth.start) <= 8, JSON.stringify(d.truth)); } });
  assert.ok(steps >= 10);
  const file = (name, v) => { writeFileSync(join(dir, name), JSON.stringify(v)); return join(dir, name); }, made = file("made.json", m), good = run("python3", ["-I", "scripts/cause2-second.py", "day", made, file("n.json", { cols: COLS, rows: n })]);
  assert.equal(good.status, 0, `${good.stdout}${good.stderr}`);
  const i = n.findIndex((r) => r[at.lastStart] !== NONE); n[i][at.lastStart]++;
  assert.equal(run("python3", ["-I", "scripts/cause2-second.py", "day", made, file("bad.json", { cols: COLS, rows: n })]).status, 1);
});

test("the one scoring: nothing found where nothing was put, found where it was, and it stops while days are unread", async () => {
  const S = await import("./cause2-study.mjs"), M = await import("./cause2-made.mjs"), { nextSession } = await import("../src/lib/nyse-calendar.ts"), sessions = [];
  for (const [f, z] of [["2021-01-04", "2021-12-28"], ["2025-01-02", "2025-12-26"]]) for (let d = f; d < z; ) { const e = nextSession(d); sessions.push([d, e]); d = e; }
  for (const [way, word] of [["none", "did not hold up"], ["on", "goes on"], ["back", "gives back"]]) {
    const dir = mkdtempSync(join(tmpdir(), "cause2-")); M.kept(way, 11, dir, sessions);
    const { rows } = S.load(`${dir}/parts`, `${dir}/rows.jsonl`), cells = S.judge(S.tableOf(rows), new Array(600).fill(1)); assert.equal(cells.length, 20);
    for (const c of cells) assert.ok(c.answer === word || c.answer === "too few to tell", `${way}: ${c.cell}: ${c.answer}`); assert.ok(cells.filter((c) => c.answer === word).length >= 14, way);
  }
  assert.ok(Math.abs(S.tailT(1.96, 1e6) - 0.025) < 1e-4); assert.ok(Math.abs(S.tailT(2.228, 10) - 0.025) < 1e-4);
});

test("a missing price is unknown, never a move: null, nought and nothing at all in the open, the high and the low", async () => {
  const { changesOf, UP, DOWN } = await import("./cause2-days.mjs"), lots = (o, h, l) => { const v = changesOf(o, h, l, 1 / 100), q = v && [0, ...v]; return q ? [UP.open(q), DOWN.open(q), UP.during(q), DOWN.during(q)] : null; };
  assert.deepEqual(lots(100, 101, 99), [false, false, false, false]); assert.deepEqual(lots(105, 106, 95), [true, false, true, true]); assert.deepEqual(lots(95, 101, 94), [false, true, false, true]);
  for (const none of [null, undefined, 0, NaN, -1, "105"]) for (const at of [0, 1, 2]) { const p = [105, 106, 95]; p[at] = none; assert.equal(lots(...p), null, `${none} at ${at}`); }
  assert.equal(changesOf(100, 101, 99, NaN), null);
});

test("both entries are in the register, and the days drawn hold no closed year and nothing past 1 December", () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../research/${f}`, import.meta.url), "utf8")), ids = read("register.json").entries.map((e) => e.id);
  assert.ok(ids.includes("2026-12-30-cause2-when-the-move-began")); assert.ok(ids.includes("2026-12-30-cause2-what-was-left")); assert.ok(ids.includes("2026-12-30-cause2-days-drawn-again"));
  const c = read("cause/cause2-clock.json"); assert.equal(c.all.reading, "a batch"); assert.equal(c.minuteOfHour.reduce((p, q) => p + q, 0), c.all.n);
  const d = read("cause/cause2-days.json"); assert.equal(d.stockDays, 69031); assert.equal(d.units, 4305); assert.equal(d.withdrawn.stockDays, 69575); assert.notEqual(d.sha256, d.withdrawn.sha256); assert.match(d.sha256, /^[0-9a-f]{64}$/);
});
