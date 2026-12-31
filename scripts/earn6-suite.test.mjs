// earn6's TypeScript tests (2026-12-30: trends in company documents), run from the scripts/**/*.test.mjs part of
// package.json's "test" script; each file in its own node --test child with no-real-fetch.mjs, as scripts/fund1-suite.test.mjs.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { lotOf, passagesOf, readLabels } from "./earn6-corpus.mjs";
import { companies, differences, readOne } from "./earn6-count.mjs";
import { END, madeCompanies, writeMade } from "./earn6-made.mjs";
import { SUBJECTS } from "../src/lib/trends/words.ts";
import { turnResults } from "../src/lib/trends/turn-results.ts";

export const SUITE = ["src/lib/trends/trends.test.ts", "src/lib/trends/store.server.test.ts"];
const root = fileURLToPath(new URL("..", import.meta.url)), guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));
// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;
for (const file of SUITE) {
  test(`company documents suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("made-up companies: two programs written apart agree on every reading and every turn, and find each turn put in", () => {
  const dir = mkdtempSync(join(tmpdir(), "earn6-")); writeMade(dir);
  const first = Object.fromEntries([...companies(dir)].map(([cik, c]) => [cik, readOne(c)]));
  execFileSync("python3", ["-I", join(root, "scripts/earn6-second.py"), dir, join(dir, "second.json")]);
  const d = differences(first, JSON.parse(readFileSync(join(dir, "second.json"), "utf8")));
  assert.deepEqual(d.differences, []); assert.equal(d.companies, madeCompanies().length); assert.ok(d.readings > 500); assert.ok(d.turns >= madeCompanies().reduce((n, c) => n + Object.values(c.truth).flat().length / 3, 0));
  for (const c of madeCompanies()) for (const [key, want] of Object.entries(c.truth)) {
    const got = first[c.cik][key].turns;
    assert.deepEqual(got.map((t) => [t[0], t[1]]), want.map((t) => [t[0], END(t[1])]), `${c.note} (${key})`);
    want.forEach((t, i) => { if (t[2]) assert.equal(got[i][3], t[2], c.note); });
  }
});
test("the kept counts say what the page may say: the two programs agreed, and what is listed turns back less than chance", () => {
  assert.equal(turnResults.check.differences, 0); assert.equal(turnResults.check.companies, 200);
  for (const k of ["sales", "margin", "shares"]) assert.ok(turnResults.readings[k].backIn100 < turnResults.readings[k].chanceBackIn100, k);
  for (const k of ["cash", "debt"]) assert.ok(turnResults.readings[k].backIn100 >= turnResults.readings[k].chanceBackIn100, `${k} is not listed`);
});
test("the corpus: 300 by lot, at most two of a company, none of a closed year, the same lot each time, and no label off the sheet", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "earn6-")), "parts"); mkdirSync(dir);
  const reports = Array.from({ length: 900 }, (_, i) => ({ a: `made-${i}`, cik: String(i % 450), form: "10-K", filed: i % 9 === 8 ? "2024-02-01" : "2026-02-01", passages: [["talk", SUBJECTS[i % 8], "said", `sentence ${i}`], ["risk", null, "new", "a new risk"], ["talk", null, "lot", `other ${i}`]] }));
  writeFileSync(join(dir, "a.json"), JSON.stringify({ next: null, reports }));
  const all = passagesOf(dir), lot = lotOf(all), by = new Map(all.map((p) => [p.id, p])), ids = [...lot.work, ...lot.aside];
  assert.equal(lot.work.length, 150); assert.equal(lot.aside.length, 150); assert.equal(new Set(ids).size, 300); assert.deepEqual(lot.short, {}); assert.deepEqual(lotOf([...all].reverse()), lot);
  assert.ok(!all.some((p) => Number(p.id.slice(5).split("#")[0]) % 9 === 8)); const n = {}, of = {}; for (const id of ids) { const p = by.get(id); n[p.cik] = (n[p.cik] ?? 0) + 1; of[p.subject ?? "none"] = (of[p.subject ?? "none"] ?? 0) + 1; }
  assert.ok(Object.values(n).every((k) => k <= 2)); assert.equal(of.none, 60); for (const s of SUBJECTS) assert.equal(of[s], 30);
  assert.ok(!ids.some((id) => by.get(id).how === "new" && by.get(id).subject == null)); assert.ok(lotOf(all.slice(0, 90)).short.demand > 0);
  assert.deepEqual(readLabels({ read: { a: ["supply", "demand"], b: [] } }, ["a", "b"]), { a: ["demand", "supply"], b: [] }); for (const read of [{}, { a: ["growth"] }, { a: [], b: [] }]) assert.throws(() => readLabels({ read }, ["a"]));
});
